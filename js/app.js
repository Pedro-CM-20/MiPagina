/**
 * Controlador principal de HTMLDrop.
 */

import { initAmbientCanvas } from './ambient.js';
import { hasVault, clearVault, encryptVault, decryptVault } from './crypto.js';
import { slugify, formatBytes, extractFilesFromDrop, normalizeFileList } from './files.js';
import { buildPreviewHtml } from './preview.js';
import {
  detectRepoFromLocation,
  getSiteLiveUrl,
  verifyAccess,
  fetchPublicManifest,
  fetchManifestFromApi,
  publishSite,
  updateSiteMetadata,
  deleteSite,
  waitForPagesDeploy
} from './github.js';

const state = {
  isAdmin: false,
  token: null, // Solo vive en memoria mientras Admin está desbloqueado
  config: detectRepoFromLocation(),
  sites: [],
  selectedFiles: null, // Resultado de normalizeFileList
  editingSlug: null, // Si se actualizan archivos de un sitio existente
  slugManuallyEdited: false,
  pendingDeleteSlug: null,
  pendingEditMetaSlug: null,
  busy: false,
  deployWatcherId: 0
};

const els = {};

function cacheElements() {
  const ids = [
    'protocol-warning',
    'admin-toggle-btn',
    'admin-toggle-label',
    'public-count-badge',
    'hero-total-count',
    'hero-status-text',
    'admin-panel',
    'admin-repo-label',
    'admin-lock-btn',
    'editing-banner',
    'editing-banner-text',
    'cancel-edit-files-btn',
    'dropzone',
    'pick-files-btn',
    'pick-folder-btn',
    'file-input',
    'folder-input',
    'file-summary',
    'file-summary-stats',
    'file-summary-warnings',
    'file-list',
    'clear-files-btn',
    'upload-form',
    'site-title-input',
    'site-slug-input',
    'slug-live-preview',
    'overwrite-warning',
    'site-desc-input',
    'site-visibility-input',
    'preview-btn',
    'publish-btn',
    'publish-progress',
    'publish-progress-text',
    'publish-progress-bar',
    'deploy-banner',
    'deploy-banner-dot',
    'deploy-banner-text',
    'deploy-banner-link',
    'gallery-grid',
    'gallery-empty',
    'gallery-subtitle',
    'auth-modal',
    'close-auth-btn',
    'auth-unlock-view',
    'auth-setup-view',
    'unlock-pin-input',
    'unlock-submit-btn',
    'forget-vault-btn',
    'auth-owner-input',
    'auth-repo-input',
    'auth-branch-input',
    'auth-token-input',
    'auth-pin-input',
    'auth-session-only',
    'auth-setup-submit-btn',
    'auth-error',
    'preview-modal',
    'preview-title',
    'preview-warnings',
    'preview-desktop-btn',
    'preview-mobile-btn',
    'preview-frame',
    'close-preview-btn',
    'meta-modal',
    'meta-form',
    'meta-slug-label',
    'meta-title-input',
    'meta-desc-input',
    'meta-visibility-input',
    'close-meta-btn',
    'cancel-meta-btn',
    'delete-modal',
    'delete-site-name',
    'close-delete-btn',
    'cancel-delete-btn',
    'confirm-delete-btn',
    'toast-container'
  ];

  for (const id of ids) {
    els[id] = document.getElementById(id);
  }
}

function showToast(message, type = 'info') {
  const container = els['toast-container'];
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('toast-leaving');
    window.setTimeout(() => toast.remove(), 260);
  }, 3800);
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast('Enlace copiado al portapapeles', 'success');
  } catch {
    showToast('No se pudo copiar el enlace automáticamente.', 'error');
  }
}

function formatDateEs(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function renderStatsAndAdminUi() {
  const publicSites = state.sites.filter((s) => s.visibility !== 'unlisted');
  const visibleSites = state.isAdmin ? state.sites : publicSites;

  if (els['public-count-badge']) {
    const count = publicSites.length;
    els['public-count-badge'].textContent = `${count} ${count === 1 ? 'página pública' : 'páginas públicas'}`;
  }

  if (els['hero-total-count']) {
    els['hero-total-count'].textContent = String(visibleSites.length);
  }

  if (els['hero-status-text']) {
    els['hero-status-text'].textContent = state.isAdmin ? 'Admin activo' : 'Solo lectura';
  }

  if (els['admin-toggle-btn'] && els['admin-toggle-label']) {
    els['admin-toggle-btn'].classList.toggle('is-unlocked', state.isAdmin);
    els['admin-toggle-label'].textContent = state.isAdmin ? 'Admin activo' : 'Admin';
  }

  if (els['admin-panel']) {
    els['admin-panel'].hidden = !state.isAdmin;
  }

  if (els['admin-repo-label']) {
    const { owner, repo, branch } = state.config;
    els['admin-repo-label'].textContent =
      owner && repo ? `${owner}/${repo} (${branch || 'main'})` : 'Repositorio sin configurar';
  }

  if (els['gallery-subtitle']) {
    els['gallery-subtitle'].textContent = state.isAdmin
      ? 'Modo administrador: ves páginas públicas y ocultas (solo con enlace).'
      : 'Páginas HTML publicadas y accesibles desde su enlace directo.';
  }
}

function createSiteCard(site) {
  const card = document.createElement('article');
  card.className = 'site-card glass-panel';
  const isUnlisted = site.visibility === 'unlisted';
  if (isUnlisted) {
    card.classList.add('is-unlisted');
  }

  const liveUrl = getSiteLiveUrl(state.config, site.slug);

  const header = document.createElement('div');
  header.className = 'site-card-header';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'site-card-title-wrap';

  const titleEl = document.createElement('h3');
  titleEl.className = 'site-card-title';
  titleEl.textContent = site.title || site.slug;

  const slugEl = document.createElement('code');
  slugEl.className = 'site-card-slug';
  slugEl.textContent = `/sites/${site.slug}/`;

  titleWrap.append(titleEl, slugEl);

  const badge = document.createElement('span');
  badge.className = `vis-badge ${isUnlisted ? 'vis-unlisted' : 'vis-public'}`;
  badge.textContent = isUnlisted ? 'Oculta · solo enlace' : 'Pública';

  header.append(titleWrap, badge);

  const descEl = document.createElement('p');
  descEl.className = 'site-card-desc';
  descEl.textContent = site.description || 'Página HTML publicada sin descripción adicional.';

  const metaRow = document.createElement('div');
  metaRow.className = 'site-card-meta';
  const fileLabel = `${site.fileCount || 1} ${(site.fileCount || 1) === 1 ? 'archivo' : 'archivos'}`;
  const sizeLabel = formatBytes(site.totalBytes || 0);
  const dateLabel = formatDateEs(site.updatedAt || site.createdAt);
  metaRow.textContent = [fileLabel, sizeLabel, dateLabel].filter(Boolean).join(' · ');

  const actions = document.createElement('div');
  actions.className = 'site-card-actions';

  const openLink = document.createElement('a');
  openLink.className = 'btn btn-primary btn-sm';
  openLink.href = liveUrl;
  openLink.target = '_blank';
  openLink.rel = 'noopener noreferrer';
  openLink.textContent = 'Abrir página ↗';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn btn-ghost btn-sm';
  copyBtn.textContent = 'Copiar enlace';
  copyBtn.addEventListener('click', () => copyToClipboard(liveUrl));

  actions.append(openLink, copyBtn);

  card.append(header, descEl, metaRow, actions);

  if (state.isAdmin) {
    const adminRow = document.createElement('div');
    adminRow.className = 'site-card-admin';

    const toggleVisBtn = document.createElement('button');
    toggleVisBtn.type = 'button';
    toggleVisBtn.className = 'btn-chip';
    toggleVisBtn.textContent = isUnlisted ? 'Hacer pública' : 'Ocultar';
    toggleVisBtn.addEventListener('click', () => handleToggleVisibility(site));

    const editMetaBtn = document.createElement('button');
    editMetaBtn.type = 'button';
    editMetaBtn.className = 'btn-chip';
    editMetaBtn.textContent = 'Editar datos';
    editMetaBtn.addEventListener('click', () => openMetaModal(site));

    const replaceFilesBtn = document.createElement('button');
    replaceFilesBtn.type = 'button';
    replaceFilesBtn.className = 'btn-chip';
    replaceFilesBtn.textContent = 'Actualizar archivos';
    replaceFilesBtn.addEventListener('click', () => startUpdatingSiteFiles(site));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-chip btn-chip-danger';
    delBtn.textContent = 'Eliminar';
    delBtn.addEventListener('click', () => openDeleteModal(site));

    adminRow.append(toggleVisBtn, editMetaBtn, replaceFilesBtn, delBtn);
    card.appendChild(adminRow);
  }

  return card;
}

function renderGallery() {
  renderStatsAndAdminUi();
  const grid = els['gallery-grid'];
  const emptyEl = els['gallery-empty'];
  if (!grid || !emptyEl) return;

  grid.innerHTML = '';
  const visibleSites = state.isAdmin
    ? state.sites
    : state.sites.filter((s) => s.visibility !== 'unlisted');

  if (visibleSites.length === 0) {
    emptyEl.hidden = false;
    return;
  }

  emptyEl.hidden = true;
  for (const site of visibleSites) {
    grid.appendChild(createSiteCard(site));
  }
}

async function loadManifest({ preferApi = false } = {}) {
  try {
    if (preferApi && state.isAdmin && state.token && state.config.owner && state.config.repo) {
      const data = await fetchManifestFromApi(state.config, state.token);
      state.sites = data.sites;
    } else {
      const data = await fetchPublicManifest();
      state.sites = data.sites;
    }
  } catch (err) {
    console.warn('Error cargando manifest:', err);
    if (preferApi) {
      try {
        const fallback = await fetchPublicManifest();
        state.sites = fallback.sites;
      } catch {
        state.sites = [];
      }
    }
  }
  renderGallery();
}

/* ==================== Bóveda Admin & Autenticación ==================== */

function setAuthError(msg) {
  const el = els['auth-error'];
  if (!el) return;
  if (!msg) {
    el.hidden = true;
    el.textContent = '';
  } else {
    el.hidden = false;
    el.textContent = msg;
  }
}

function openAuthModal({ forceSetup = false } = {}) {
  setAuthError('');
  const modal = els['auth-modal'];
  if (!modal) return;

  const showUnlock = !forceSetup && hasVault();
  els['auth-unlock-view'].hidden = !showUnlock;
  els['auth-setup-view'].hidden = showUnlock;

  if (showUnlock) {
    els['unlock-pin-input'].value = '';
    modal.hidden = false;
    window.setTimeout(() => els['unlock-pin-input'].focus(), 30);
  } else {
    els['auth-owner-input'].value = state.config.owner || '';
    els['auth-repo-input'].value = state.config.repo || '';
    els['auth-branch-input'].value = state.config.branch || 'main';
    els['auth-token-input'].value = '';
    els['auth-pin-input'].value = '';
    els['auth-session-only'].checked = false;
    modal.hidden = false;
    window.setTimeout(() => {
      if (!els['auth-owner-input'].value) {
        els['auth-owner-input'].focus();
      } else {
        els['auth-token-input'].focus();
      }
    }, 30);
  }
}

function closeAuthModal() {
  if (els['auth-modal']) {
    els['auth-modal'].hidden = true;
  }
  setAuthError('');
}

async function handleUnlockSubmit(e) {
  e.preventDefault();
  setAuthError('');
  const pin = els['unlock-pin-input'].value;
  const btn = els['unlock-submit-btn'];

  try {
    btn.disabled = true;
    btn.textContent = 'Desbloqueando...';

    const payload = await decryptVault(pin);
    const config = {
      owner: payload.owner || state.config.owner,
      repo: payload.repo || state.config.repo,
      branch: payload.branch || state.config.branch || 'main',
      detected: state.config.detected
    };

    await verifyAccess(config, payload.token);

    state.token = payload.token;
    state.config = config;
    state.isAdmin = true;

    closeAuthModal();
    await loadManifest({ preferApi: true });
    updateSlugPreview();
    showToast('Modo administrador desbloqueado', 'success');
  } catch (err) {
    setAuthError(err.message || 'No se pudo desbloquear el modo administrador.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Desbloquear';
  }
}

async function handleSetupSubmit(e) {
  e.preventDefault();
  setAuthError('');

  const owner = els['auth-owner-input'].value.trim();
  const repo = els['auth-repo-input'].value.trim();
  const branch = els['auth-branch-input'].value.trim() || 'main';
  const token = els['auth-token-input'].value.trim();
  const pin = els['auth-pin-input'].value.trim();
  const sessionOnly = els['auth-session-only'].checked;
  const btn = els['auth-setup-submit-btn'];

  if (!owner || !repo) {
    setAuthError('Indica tu usuario y el nombre del repositorio de GitHub.');
    return;
  }
  if (!token) {
    setAuthError('Pega tu Fine-Grained Personal Access Token de GitHub.');
    return;
  }
  if (!sessionOnly && pin.length < 4) {
    setAuthError('El PIN debe tener al menos 4 caracteres (o marca "Solo esta sesión").');
    return;
  }

  try {
    btn.disabled = true;
    btn.textContent = 'Verificando con GitHub...';

    const config = { owner, repo, branch, detected: state.config.detected };
    await verifyAccess(config, token);

    if (!sessionOnly) {
      await encryptVault({ token, owner, repo, branch }, pin);
    }

    state.token = token;
    state.config = config;
    state.isAdmin = true;

    closeAuthModal();
    await loadManifest({ preferApi: true });
    updateSlugPreview();
    showToast(
      sessionOnly
        ? 'Admin activado solo para esta sesión'
        : 'Token cifrado con tu PIN y Admin activado',
      'success'
    );
  } catch (err) {
    setAuthError(err.message || 'No se pudo verificar el token con GitHub.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar y entrar';
  }
}

function lockAdmin() {
  state.isAdmin = false;
  state.token = null;
  resetUploadState();
  renderGallery();
  showToast('Sesión de administrador bloqueada', 'info');
}

/* ==================== Subida, Drag & Drop y Formulario ==================== */

function updateSlugPreview() {
  const rawSlug = slugify(els['site-slug-input'].value);
  const previewSlug = rawSlug || 'mi-pagina';
  const url = getSiteLiveUrl(state.config, previewSlug);
  els['slug-live-preview'].textContent = url;

  const existing = rawSlug && state.sites.find((s) => s.slug === rawSlug);
  if (existing && state.editingSlug !== rawSlug) {
    els['overwrite-warning'].hidden = false;
    els['overwrite-warning'].textContent =
      `Ya existe "${existing.title}" en /sites/${rawSlug}/. Si publicas, se actualizarán sus archivos.`;
  } else {
    els['overwrite-warning'].hidden = true;
  }

  updateActionButtonsState();
}

function updateActionButtonsState() {
  const hasFiles = Boolean(state.selectedFiles && state.selectedFiles.files.length > 0);
  const hasTitle = Boolean(els['site-title-input'].value.trim());
  const hasSlug = Boolean(slugify(els['site-slug-input'].value));

  els['preview-btn'].disabled = !hasFiles || state.busy;
  els['publish-btn'].disabled = !hasFiles || !hasTitle || !hasSlug || state.busy;
}

function renderSelectedFilesSummary() {
  const summaryEl = els['file-summary'];
  const statsEl = els['file-summary-stats'];
  const warnEl = els['file-summary-warnings'];
  const listEl = els['file-list'];

  if (!state.selectedFiles || state.selectedFiles.files.length === 0) {
    summaryEl.hidden = true;
    listEl.innerHTML = '';
    warnEl.hidden = true;
    warnEl.innerHTML = '';
    updateActionButtonsState();
    return;
  }

  const { files, renamedFrom, totalBytes, warnings } = state.selectedFiles;
  summaryEl.hidden = false;

  const countText = `${files.length} ${files.length === 1 ? 'archivo' : 'archivos'} · ${formatBytes(totalBytes)}`;
  statsEl.textContent = renamedFrom
    ? `${countText} (${renamedFrom} → index.html)`
    : countText;

  if (warnings.length > 0) {
    warnEl.hidden = false;
    warnEl.innerHTML = '';
    for (const msg of warnings) {
      const p = document.createElement('p');
      p.textContent = msg;
      warnEl.appendChild(p);
    }
  } else {
    warnEl.hidden = true;
    warnEl.innerHTML = '';
  }

  listEl.innerHTML = '';
  const visibleLimit = 40;
  for (const item of files.slice(0, visibleLimit)) {
    const li = document.createElement('li');
    const pathSpan = document.createElement('span');
    pathSpan.className = 'file-item-path';
    pathSpan.textContent = item.path;

    const sizeSpan = document.createElement('span');
    sizeSpan.className = 'file-item-size';
    sizeSpan.textContent = formatBytes(item.size);

    li.append(pathSpan, sizeSpan);
    listEl.appendChild(li);
  }

  if (files.length > visibleLimit) {
    const extraLi = document.createElement('li');
    extraLi.className = 'file-item-extra';
    extraLi.textContent = `... y ${files.length - visibleLimit} archivos más.`;
    listEl.appendChild(extraLi);
  }

  updateActionButtonsState();
}

function handleIncomingRawFiles(rawEntries) {
  const result = normalizeFileList(rawEntries);
  if (result.error) {
    showToast(result.error, 'error');
    return;
  }

  state.selectedFiles = result;

  if (!state.editingSlug) {
    if (!els['site-title-input'].value.trim() && result.suggestedName) {
      const niceTitle = result.suggestedName.replace(/[-_]+/g, ' ').trim();
      els['site-title-input'].value = niceTitle.charAt(0).toUpperCase() + niceTitle.slice(1);
    }
    if (!state.slugManuallyEdited && result.suggestedName) {
      els['site-slug-input'].value = slugify(result.suggestedName);
    }
  }

  renderSelectedFilesSummary();
  updateSlugPreview();
}

function resetUploadState() {
  state.selectedFiles = null;
  state.editingSlug = null;
  state.slugManuallyEdited = false;

  if (els['upload-form']) {
    els['upload-form'].reset();
  }
  if (els['site-slug-input']) {
    els['site-slug-input'].readOnly = false;
  }
  if (els['editing-banner']) {
    els['editing-banner'].hidden = true;
  }
  if (els['publish-btn']) {
    els['publish-btn'].textContent = 'Publicar en GitHub';
  }
  if (els['file-input']) els['file-input'].value = '';
  if (els['folder-input']) els['folder-input'].value = '';

  renderSelectedFilesSummary();
  updateSlugPreview();
}

function startUpdatingSiteFiles(site) {
  state.editingSlug = site.slug;
  state.slugManuallyEdited = true;

  els['site-title-input'].value = site.title || site.slug;
  els['site-slug-input'].value = site.slug;
  els['site-slug-input'].readOnly = true;
  els['site-desc-input'].value = site.description || '';
  els['site-visibility-input'].value = site.visibility || 'public';

  els['editing-banner'].hidden = false;
  els['editing-banner-text'].textContent = `Actualizando archivos de "${site.title}" (/sites/${site.slug}/)`;
  els['publish-btn'].textContent = 'Actualizar en GitHub';

  updateSlugPreview();
  els['admin-panel'].scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ==================== Vista Previa en Sandbox ==================== */

async function openPreviewModal() {
  if (!state.selectedFiles || state.selectedFiles.files.length === 0) return;

  try {
    els['preview-btn'].disabled = true;
    const { html, warnings } = await buildPreviewHtml(state.selectedFiles.files);

    els['preview-title'].textContent =
      els['site-title-input'].value.trim() || 'Vista previa antes de publicar';

    if (warnings.length > 0) {
      els['preview-warnings'].hidden = false;
      els['preview-warnings'].textContent = warnings.join(' ');
    } else {
      els['preview-warnings'].hidden = true;
      els['preview-warnings'].textContent = '';
    }

    setPreviewViewport('desktop');
    els['preview-frame'].srcdoc = html;
    els['preview-modal'].hidden = false;
  } catch (err) {
    showToast(`No se pudo generar la vista previa: ${err.message}`, 'error');
  } finally {
    updateActionButtonsState();
  }
}

function setPreviewViewport(mode) {
  const frame = els['preview-frame'];
  const isMobile = mode === 'mobile';
  frame.classList.toggle('is-mobile', isMobile);
  els['preview-desktop-btn'].classList.toggle('is-active', !isMobile);
  els['preview-mobile-btn'].classList.toggle('is-active', isMobile);
}

function closePreviewModal() {
  els['preview-modal'].hidden = true;
  els['preview-frame'].srcdoc = 'about:blank';
}

/* ==================== Publicación y Monitor de Pages ==================== */

function setDeployBanner(bannerState, text, liveUrl = null) {
  const banner = els['deploy-banner'];
  const dot = els['deploy-banner-dot'];
  const textEl = els['deploy-banner-text'];
  const linkEl = els['deploy-banner-link'];

  banner.hidden = false;
  banner.className = `deploy-banner state-${bannerState}`;
  dot.className = `deploy-dot state-${bannerState}`;
  textEl.textContent = text;

  if (liveUrl) {
    linkEl.hidden = false;
    linkEl.href = liveUrl;
  } else {
    linkEl.hidden = true;
  }
}

async function handlePublishSubmit(e) {
  e.preventDefault();
  if (!state.isAdmin || !state.token) {
    openAuthModal();
    return;
  }
  if (!state.selectedFiles || state.selectedFiles.files.length === 0) {
    showToast('Selecciona al menos un archivo HTML o carpeta.', 'error');
    return;
  }

  const title = els['site-title-input'].value.trim();
  const slug = slugify(els['site-slug-input'].value);
  const description = els['site-desc-input'].value.trim();
  const visibility = els['site-visibility-input'].value === 'unlisted' ? 'unlisted' : 'public';

  if (!title || !slug) {
    showToast('El título y el slug de URL son obligatorios.', 'error');
    return;
  }

  state.busy = true;
  updateActionButtonsState();
  els['publish-progress'].hidden = false;
  els['publish-progress-bar'].style.width = '5%';

  try {
    const result = await publishSite(state.config, state.token, {
      slug,
      title,
      description,
      visibility,
      files: state.selectedFiles.files,
      onProgress: ({ step, current, total }) => {
        els['publish-progress-text'].textContent = step;
        const pct = total > 0 ? Math.max(8, Math.round((current / total) * 95)) : 50;
        els['publish-progress-bar'].style.width = `${pct}%`;
      }
    });

    els['publish-progress-bar'].style.width = '100%';
    state.sites = result.manifest.sites;
    const liveUrl = getSiteLiveUrl(state.config, slug);

    resetUploadState();
    renderGallery();
    showToast(`"${title}" guardado en GitHub`, 'success');

    const watcherId = ++state.deployWatcherId;
    setDeployBanner(
      'building',
      'Commit guardado. Esperando publicación automática de GitHub Pages (~30-60s)...',
      liveUrl
    );

    waitForPagesDeploy(
      state.config,
      state.token,
      result.commitSha,
      (statusInfo) => {
        if (watcherId !== state.deployWatcherId) return;
        setDeployBanner(statusInfo.state, statusInfo.message, liveUrl);
      },
      result.site.updatedAt
    );
  } catch (err) {
    showToast(err.message || 'Error al publicar en GitHub.', 'error');
  } finally {
    state.busy = false;
    els['publish-progress'].hidden = true;
    updateActionButtonsState();
  }
}

/* ==================== Acciones de Tarjetas Admin ==================== */

async function handleToggleVisibility(site) {
  if (state.busy || !state.token) return;
  const nextVisibility = site.visibility === 'unlisted' ? 'public' : 'unlisted';

  try {
    state.busy = true;
    showToast('Actualizando visibilidad...', 'info');
    const res = await updateSiteMetadata(state.config, state.token, site.slug, {
      visibility: nextVisibility
    });
    state.sites = res.manifest.sites;
    renderGallery();
    showToast(
      nextVisibility === 'public'
        ? `"${site.title}" ahora es visible en la galería`
        : `"${site.title}" ahora está oculta (solo con enlace)`,
      'success'
    );
  } catch (err) {
    showToast(err.message || 'No se pudo cambiar la visibilidad.', 'error');
  } finally {
    state.busy = false;
  }
}

function openMetaModal(site) {
  state.pendingEditMetaSlug = site.slug;
  els['meta-slug-label'].textContent = `/sites/${site.slug}/`;
  els['meta-title-input'].value = site.title || '';
  els['meta-desc-input'].value = site.description || '';
  els['meta-visibility-input'].value = site.visibility || 'public';
  els['meta-modal'].hidden = false;
  window.setTimeout(() => els['meta-title-input'].focus(), 30);
}

function closeMetaModal() {
  state.pendingEditMetaSlug = null;
  els['meta-modal'].hidden = true;
}

async function handleMetaSubmit(e) {
  e.preventDefault();
  const slug = state.pendingEditMetaSlug;
  if (!slug || !state.token || state.busy) return;

  const title = els['meta-title-input'].value.trim();
  const description = els['meta-desc-input'].value.trim();
  const visibility = els['meta-visibility-input'].value === 'unlisted' ? 'unlisted' : 'public';

  if (!title) {
    showToast('El título no puede estar vacío.', 'error');
    return;
  }

  try {
    state.busy = true;
    const res = await updateSiteMetadata(state.config, state.token, slug, {
      title,
      description,
      visibility
    });
    state.sites = res.manifest.sites;
    closeMetaModal();
    renderGallery();
    showToast('Datos actualizados en GitHub', 'success');
  } catch (err) {
    showToast(err.message || 'Error al actualizar los datos.', 'error');
  } finally {
    state.busy = false;
  }
}

function openDeleteModal(site) {
  state.pendingDeleteSlug = site.slug;
  els['delete-site-name'].textContent = `${site.title} (/sites/${site.slug}/)`;
  els['delete-modal'].hidden = false;
}

function closeDeleteModal() {
  state.pendingDeleteSlug = null;
  els['delete-modal'].hidden = true;
}

async function handleConfirmDelete() {
  const slug = state.pendingDeleteSlug;
  if (!slug || !state.token || state.busy) return;

  const btn = els['confirm-delete-btn'];
  try {
    state.busy = true;
    btn.disabled = true;
    btn.textContent = 'Eliminando...';

    const res = await deleteSite(state.config, state.token, slug);
    state.sites = res.manifest.sites;

    if (state.editingSlug === slug) {
      resetUploadState();
    }

    closeDeleteModal();
    renderGallery();
    showToast('Página eliminada del repositorio', 'success');
  } catch (err) {
    showToast(err.message || 'No se pudo eliminar la página.', 'error');
  } finally {
    state.busy = false;
    btn.disabled = false;
    btn.textContent = 'Sí, eliminar';
  }
}

/* ==================== Registro de Eventos ==================== */

function bindEvents() {
  els['admin-toggle-btn'].addEventListener('click', () => {
    if (state.isAdmin) {
      els['admin-panel'].scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      openAuthModal();
    }
  });

  els['admin-lock-btn'].addEventListener('click', lockAdmin);

  // Auth modal
  els['close-auth-btn'].addEventListener('click', closeAuthModal);
  els['auth-unlock-view'].addEventListener('submit', handleUnlockSubmit);
  els['auth-setup-view'].addEventListener('submit', handleSetupSubmit);
  els['forget-vault-btn'].addEventListener('click', () => {
    clearVault();
    openAuthModal({ forceSetup: true });
    showToast('Token guardado eliminado de este navegador', 'info');
  });

  // Dropzone & file pickers
  const dz = els['dropzone'];
  els['pick-files-btn'].addEventListener('click', () => els['file-input'].click());
  els['pick-folder-btn'].addEventListener('click', () => els['folder-input'].click());

  els['file-input'].addEventListener('change', (e) => {
    if (e.target.files?.length) {
      handleIncomingRawFiles(e.target.files);
    }
  });

  els['folder-input'].addEventListener('change', (e) => {
    if (e.target.files?.length) {
      handleIncomingRawFiles(e.target.files);
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dz.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dz.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    dz.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dz.classList.remove('is-dragover');
    });
  });

  dz.addEventListener('drop', async (e) => {
    try {
      const entries = await extractFilesFromDrop(e.dataTransfer);
      if (entries.length > 0) {
        handleIncomingRawFiles(entries);
      }
    } catch (err) {
      showToast(`Error al leer los archivos arrastrados: ${err.message}`, 'error');
    }
  });

  els['clear-files-btn'].addEventListener('click', () => {
    state.selectedFiles = null;
    els['file-input'].value = '';
    els['folder-input'].value = '';
    renderSelectedFilesSummary();
  });

  els['cancel-edit-files-btn'].addEventListener('click', resetUploadState);

  // Formulario de publicación
  els['site-title-input'].addEventListener('input', () => {
    if (!state.slugManuallyEdited && !state.editingSlug) {
      els['site-slug-input'].value = slugify(els['site-title-input'].value);
    }
    updateSlugPreview();
  });

  els['site-slug-input'].addEventListener('input', () => {
    state.slugManuallyEdited = true;
    const cleaned = slugify(els['site-slug-input'].value);
    if (els['site-slug-input'].value !== cleaned && !els['site-slug-input'].value.endsWith('-')) {
      els['site-slug-input'].value = cleaned;
    }
    updateSlugPreview();
  });

  els['preview-btn'].addEventListener('click', openPreviewModal);
  els['upload-form'].addEventListener('submit', handlePublishSubmit);

  // Preview modal
  els['close-preview-btn'].addEventListener('click', closePreviewModal);
  els['preview-desktop-btn'].addEventListener('click', () => setPreviewViewport('desktop'));
  els['preview-mobile-btn'].addEventListener('click', () => setPreviewViewport('mobile'));

  // Meta modal
  els['close-meta-btn'].addEventListener('click', closeMetaModal);
  els['cancel-meta-btn'].addEventListener('click', closeMetaModal);
  els['meta-form'].addEventListener('submit', handleMetaSubmit);

  // Delete modal
  els['close-delete-btn'].addEventListener('click', closeDeleteModal);
  els['cancel-delete-btn'].addEventListener('click', closeDeleteModal);
  els['confirm-delete-btn'].addEventListener('click', handleConfirmDelete);

  // Cerrar modales con clic fuera o Escape
  [els['auth-modal'], els['preview-modal'], els['meta-modal'], els['delete-modal']].forEach(
    (modal) => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          if (modal === els['preview-modal']) closePreviewModal();
          else modal.hidden = true;
        }
      });
    }
  );

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els['preview-modal'].hidden) closePreviewModal();
      else if (!els['auth-modal'].hidden) closeAuthModal();
      else if (!els['meta-modal'].hidden) closeMetaModal();
      else if (!els['delete-modal'].hidden) closeDeleteModal();
    }
  });
}

function init() {
  initAmbientCanvas('ambient-canvas');
  cacheElements();

  if (window.location.protocol === 'file:' && els['protocol-warning']) {
    els['protocol-warning'].hidden = false;
  }

  bindEvents();
  updateSlugPreview();
  loadManifest();
}

document.addEventListener('DOMContentLoaded', init);
