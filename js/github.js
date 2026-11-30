/**
 * Cliente para GitHub REST API y Git Data API.
 * Realiza publicaciones, actualizaciones y borrados atómicos en un único commit.
 */

import { fileToBase64 } from './files.js';

const GITHUB_API = 'https://api.github.com';

function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToUtf8(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function ghRequest(path, token, options = {}) {
  const url = path.startsWith('http') ? path : `${GITHUB_API}${path}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(options.headers || {})
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    ...options,
    cache: 'no-store',
    headers
  });

  if (res.status === 204) return null;

  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json().catch(() => null);
  } else {
    data = await res.text().catch(() => null);
  }

  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && data.message) ||
      `Error ${res.status} en la API de GitHub.`;
    const err = new Error(translateGitHubError(res.status, msg));
    err.status = res.status;
    err.rawMessage = msg;
    throw err;
  }

  return data;
}

function translateGitHubError(status, message) {
  if (status === 401) {
    return 'Token de GitHub inválido o caducado (401). Revisa tu Fine-Grained Token.';
  }
  if (status === 403) {
    if (/rate limit/i.test(message)) {
      return 'Límite de peticiones de GitHub alcanzado temporalmente (403). Espera unos minutos.';
    }
    return `Permiso denegado por GitHub (403): ${message}. Asegúrate de dar permiso "Contents: Read and write" al token.`;
  }
  if (status === 404) {
    return 'Repositorio, rama o archivo no encontrado (404). Comprueba usuario, repositorio y rama.';
  }
  if (status === 409 || status === 422) {
    return `Conflicto al actualizar el repositorio (${status}): ${message}`;
  }
  return `GitHub API (${status}): ${message}`;
}

/**
 * Autodetecta owner y repo cuando la app corre en https://<owner>.github.io/<repo>/
 */
export function detectRepoFromLocation() {
  if (typeof window === 'undefined') {
    return { owner: '', repo: '', branch: 'main', detected: false };
  }
  const { hostname, pathname } = window.location;
  if (hostname.endsWith('.github.io')) {
    const owner = hostname.replace(/\.github\.io$/i, '');
    const segments = pathname.split('/').filter(Boolean);
    const repo = segments.length > 0 ? segments[0] : `${owner}.github.io`;
    return { owner, repo, branch: 'main', detected: true };
  }
  return { owner: '', repo: '', branch: 'main', detected: false };
}

/**
 * Construye la URL pública final para un slug publicado.
 */
export function getSiteLiveUrl(config, slug) {
  const safeSlug = encodeURIComponent(slug);
  if (config && config.owner && config.repo) {
    const owner = config.owner.trim();
    const repo = config.repo.trim();
    if (repo.toLowerCase() === `${owner.toLowerCase()}.github.io`) {
      return `https://${owner}.github.io/sites/${safeSlug}/`;
    }
    return `https://${owner}.github.io/${encodeURIComponent(repo)}/sites/${safeSlug}/`;
  }
  return new URL(`./sites/${safeSlug}/`, window.location.href).href;
}

/**
 * Verifica que el token tenga acceso de escritura al repositorio configurado.
 */
export async function verifyAccess(config, token) {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const data = await ghRequest(`/repos/${owner}/${repo}`, token);

  if (!data.permissions || !data.permissions.push) {
    throw new Error(
      'El token puede leer el repositorio, pero NO tiene permiso de escritura. Añade "Contents: Read and write".'
    );
  }

  return {
    defaultBranch: data.default_branch || 'main',
    htmlUrl: data.html_url,
    private: Boolean(data.private)
  };
}

/**
 * Lee sites/manifest.json de forma pública (para visitantes).
 */
export async function fetchPublicManifest() {
  const res = await fetch(`./sites/manifest.json?_t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) {
    if (res.status === 404) {
      return { version: 1, sites: [] };
    }
    throw new Error(`No se pudo cargar sites/manifest.json (${res.status}).`);
  }
  const data = await res.json();
  return {
    version: data.version || 1,
    sites: Array.isArray(data.sites) ? data.sites : []
  };
}

/**
 * Lee sites/manifest.json directamente desde la API de GitHub (sin caché CDN).
 */
export async function fetchManifestFromApi(config, token, ref = null) {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const targetRef = ref || config.branch || 'main';
  const query = `?ref=${encodeURIComponent(targetRef)}`;

  try {
    const data = await ghRequest(
      `/repos/${owner}/${repo}/contents/sites/manifest.json${query}`,
      token
    );
    const decoded = base64ToUtf8(data.content);
    const parsed = JSON.parse(decoded);
    return {
      version: parsed.version || 1,
      sites: Array.isArray(parsed.sites) ? parsed.sites : []
    };
  } catch (err) {
    if (err.status === 404) {
      return { version: 1, sites: [] };
    }
    throw err;
  }
}

async function getHeadState(config, token) {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const branch = encodeURIComponent((config.branch || 'main').trim());

  const refData = await ghRequest(`/repos/${owner}/${repo}/git/ref/heads/${branch}`, token);
  const baseCommitSha = refData.object.sha;

  const commitData = await ghRequest(`/repos/${owner}/${repo}/git/commits/${baseCommitSha}`, token);
  const baseTreeSha = commitData.tree.sha;

  return { owner, repo, branch, baseCommitSha, baseTreeSha };
}

async function createBlob(owner, repo, token, base64Content) {
  const blob = await ghRequest(`/repos/${owner}/${repo}/git/blobs`, token, {
    method: 'POST',
    body: JSON.stringify({
      content: base64Content,
      encoding: 'base64'
    })
  });
  return blob.sha;
}

async function commitTreeUpdate(owner, repo, branch, token, baseCommitSha, baseTreeSha, treeItems, message) {
  const newTree = await ghRequest(`/repos/${owner}/${repo}/git/trees`, token, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: baseTreeSha,
      tree: treeItems
    })
  });

  const newCommit = await ghRequest(`/repos/${owner}/${repo}/git/commits`, token, {
    method: 'POST',
    body: JSON.stringify({
      message,
      tree: newTree.sha,
      parents: [baseCommitSha]
    })
  });

  await ghRequest(`/repos/${owner}/${repo}/git/refs/heads/${branch}`, token, {
    method: 'PATCH',
    body: JSON.stringify({
      sha: newCommit.sha,
      force: false
    })
  });

  return newCommit.sha;
}

/**
 * Publica o actualiza un sitio completo (archivos + sites/manifest.json) en un solo commit.
 */
export async function publishSite(config, token, opts) {
  const {
    slug,
    title,
    description,
    visibility,
    files,
    onProgress = () => {}
  } = opts;

  onProgress({ step: 'Preparando commit en GitHub...', current: 0, total: files.length });

  const { owner, repo, branch, baseCommitSha, baseTreeSha } = await getHeadState(config, token);

  const [recursiveTree, manifest] = await Promise.all([
    ghRequest(`/repos/${owner}/${repo}/git/trees/${baseTreeSha}?recursive=1`, token),
    fetchManifestFromApi(config, token, baseCommitSha)
  ]);

  const sitePrefix = `sites/${slug}/`;
  const newFilePaths = new Set(files.map((f) => `${sitePrefix}${f.path}`));

  // Subir archivos en lotes paralelos de 5
  const treeItems = [];
  const batchSize = 5;
  let uploadedCount = 0;

  for (let i = 0; i < files.length; i += batchSize) {
    const batch = files.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (item) => {
        const b64 = await fileToBase64(item.file);
        const sha = await createBlob(owner, repo, token, b64);
        uploadedCount += 1;
        onProgress({
          step: `Subiendo archivos (${uploadedCount}/${files.length})...`,
          current: uploadedCount,
          total: files.length
        });
        return {
          path: `${sitePrefix}${item.path}`,
          mode: '100644',
          type: 'blob',
          sha
        };
      })
    );
    treeItems.push(...results);
  }

  // Marcar para borrado archivos antiguos de ese mismo slug que ya no existan
  const existingTreeEntries = Array.isArray(recursiveTree.tree) ? recursiveTree.tree : [];
  for (const entry of existingTreeEntries) {
    if (
      entry.type === 'blob' &&
      entry.path.startsWith(sitePrefix) &&
      !newFilePaths.has(entry.path)
    ) {
      treeItems.push({
        path: entry.path,
        mode: '100644',
        type: 'blob',
        sha: null
      });
    }
  }

  // Actualizar manifest.json en el mismo commit
  const now = new Date().toISOString();
  const totalBytes = files.reduce((acc, f) => acc + (f.size || 0), 0);
  const existingIdx = manifest.sites.findIndex((s) => s.slug === slug);
  const existing = existingIdx >= 0 ? manifest.sites[existingIdx] : null;

  const siteRecord = {
    slug,
    title,
    description,
    visibility,
    fileCount: files.length,
    totalBytes,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };

  if (existingIdx >= 0) {
    manifest.sites[existingIdx] = siteRecord;
  } else {
    manifest.sites.unshift(siteRecord);
  }

  onProgress({ step: 'Guardando registro y creando commit...', current: files.length, total: files.length });

  const manifestJson = JSON.stringify({ version: 1, sites: manifest.sites }, null, 2) + '\n';
  const manifestSha = await createBlob(owner, repo, token, utf8ToBase64(manifestJson));
  treeItems.push({
    path: 'sites/manifest.json',
    mode: '100644',
    type: 'blob',
    sha: manifestSha
  });

  const actionLabel = existing ? 'Actualizar' : 'Publicar';
  const commitSha = await commitTreeUpdate(
    owner,
    repo,
    branch,
    token,
    baseCommitSha,
    baseTreeSha,
    treeItems,
    `${actionLabel} sitio "${slug}" desde HTMLDrop`
  );

  return { commitSha, manifest, site: siteRecord };
}

/**
 * Actualiza solo los metadatos (título, descripción o visibilidad) de un sitio existente.
 */
export async function updateSiteMetadata(config, token, slug, patch) {
  const { owner, repo, branch, baseCommitSha, baseTreeSha } = await getHeadState(config, token);
  const manifest = await fetchManifestFromApi(config, token, baseCommitSha);

  const idx = manifest.sites.findIndex((s) => s.slug === slug);
  if (idx < 0) {
    throw new Error(`No se encontró el sitio "${slug}" en el registro.`);
  }

  const now = new Date().toISOString();
  manifest.sites[idx] = {
    ...manifest.sites[idx],
    ...patch,
    updatedAt: now
  };

  const manifestJson = JSON.stringify({ version: 1, sites: manifest.sites }, null, 2) + '\n';
  const manifestSha = await createBlob(owner, repo, token, utf8ToBase64(manifestJson));

  const commitSha = await commitTreeUpdate(
    owner,
    repo,
    branch,
    token,
    baseCommitSha,
    baseTreeSha,
    [
      {
        path: 'sites/manifest.json',
        mode: '100644',
        type: 'blob',
        sha: manifestSha
      }
    ],
    `Actualizar metadatos de "${slug}" desde HTMLDrop`
  );

  return { commitSha, manifest, site: manifest.sites[idx] };
}

/**
 * Elimina todos los archivos de un sitio y lo quita de sites/manifest.json en un único commit.
 */
export async function deleteSite(config, token, slug) {
  const { owner, repo, branch, baseCommitSha, baseTreeSha } = await getHeadState(config, token);

  const [recursiveTree, manifest] = await Promise.all([
    ghRequest(`/repos/${owner}/${repo}/git/trees/${baseTreeSha}?recursive=1`, token),
    fetchManifestFromApi(config, token, baseCommitSha)
  ]);

  const sitePrefix = `sites/${slug}/`;
  const treeItems = [];

  for (const entry of recursiveTree.tree || []) {
    if (entry.type === 'blob' && entry.path.startsWith(sitePrefix)) {
      treeItems.push({
        path: entry.path,
        mode: '100644',
        type: 'blob',
        sha: null
      });
    }
  }

  manifest.sites = manifest.sites.filter((s) => s.slug !== slug);
  const manifestJson = JSON.stringify({ version: 1, sites: manifest.sites }, null, 2) + '\n';
  const manifestSha = await createBlob(owner, repo, token, utf8ToBase64(manifestJson));

  treeItems.push({
    path: 'sites/manifest.json',
    mode: '100644',
    type: 'blob',
    sha: manifestSha
  });

  const commitSha = await commitTreeUpdate(
    owner,
    repo,
    branch,
    token,
    baseCommitSha,
    baseTreeSha,
    treeItems,
    `Eliminar sitio "${slug}" desde HTMLDrop`
  );

  return { commitSha, manifest };
}

/**
 * Espera y notifica cuándo GitHub Pages termina de publicar el commit.
 */
export async function waitForPagesDeploy(config, token, commitSha, onStatus = () => {}, expectedUpdatedAt = null) {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const maxAttempts = 24; // ~2 minutos (cada 5s)
  const isOnGitHubPages =
    typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io');

  let useManifestFallback = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await new Promise((r) => setTimeout(r, 5000));

    if (!useManifestFallback) {
      try {
        const build = await ghRequest(`/repos/${owner}/${repo}/pages/builds/latest`, token);
        if (build && build.commit === commitSha) {
          if (build.status === 'built') {
            onStatus({ state: 'built', attempt, message: '¡En línea en GitHub Pages!' });
            return { status: 'built' };
          }
          if (build.status === 'errored') {
            const errMsg = build.error?.message || 'Error en la compilación de GitHub Pages.';
            onStatus({ state: 'errored', attempt, message: errMsg });
            return { status: 'errored', error: errMsg };
          }
        }
        onStatus({
          state: 'building',
          attempt,
          message: `Publicando en GitHub Pages... (comprobación ${attempt}/${maxAttempts})`
        });
        continue;
      } catch (err) {
        if (err.status === 403 || err.status === 404) {
          useManifestFallback = true;
          if (!isOnGitHubPages) {
            onStatus({
              state: 'queued',
              attempt,
              message: 'Commit guardado en GitHub. GitHub Pages lo publicará en ~30-60 segundos.'
            });
            return { status: 'queued' };
          }
        } else {
          // Error puntual de red: seguimos intentando
        }
      }
    }

    if (useManifestFallback && isOnGitHubPages && expectedUpdatedAt) {
      try {
        const liveManifest = await fetchPublicManifest();
        const found = liveManifest.sites.some((s) => s.updatedAt === expectedUpdatedAt);
        if (found) {
          onStatus({ state: 'built', attempt, message: '¡En línea en GitHub Pages!' });
          return { status: 'built' };
        }
      } catch {
        // Seguir esperando
      }
    }

    onStatus({
      state: 'building',
      attempt,
      message: `Esperando propagación de GitHub Pages... (${attempt}/${maxAttempts})`
    });
  }

  onStatus({
    state: 'timeout',
    attempt: maxAttempts,
    message: 'El commit ya está en GitHub; la caché de Pages puede tardar un poco más en refrescar.'
  });
  return { status: 'timeout' };
}
