/**
 * Utilidades de ingesta, limpieza, validación y codificación de archivos y carpetas.
 */

const JUNK_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
const JUNK_PREFIXES = ['__macosx/', '.git/'];
const MAX_WARN_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const MIME_MAP = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  mjs: 'application/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  pdf: 'application/pdf'
};

export function guessMimeType(path, fallbackType = '') {
  if (fallbackType) return fallbackType;
  const ext = String(path).split('.').pop().toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

/**
 * Convierte un texto libre en un slug válido para URLs de GitHub Pages.
 */
export function slugify(text) {
  const normalized = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized.slice(0, 64);
}

/**
 * Formatea un tamaño en bytes a una cadena legible en español.
 */
export function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Convierte un File/Blob a Base64 sin desbordar la pila de llamadas.
 */
export async function fileToBase64(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function readAllDirectoryEntries(reader) {
  return new Promise((resolve, reject) => {
    const entries = [];
    function readNext() {
      reader.readEntries(
        (batch) => {
          if (!batch.length) {
            resolve(entries);
          } else {
            entries.push(...batch);
            readNext();
          }
        },
        (err) => reject(err)
      );
    }
    readNext();
  });
}

function fileFromEntry(entry) {
  return new Promise((resolve, reject) => {
    entry.file(resolve, reject);
  });
}

async function traverseEntry(entry, prefix = '') {
  if (entry.isFile) {
    const file = await fileFromEntry(entry);
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    return [{ path: relPath, file }];
  }
  if (entry.isDirectory) {
    const reader = entry.createReader();
    const children = await readAllDirectoryEntries(reader);
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const nested = [];
    for (const child of children) {
      const childFiles = await traverseEntry(child, nextPrefix);
      nested.push(...childFiles);
    }
    return nested;
  }
  return [];
}

/**
 * Extrae archivos y carpetas recursivamente desde un evento Drag & Drop.
 */
export async function extractFilesFromDrop(dataTransfer) {
  if (!dataTransfer) return [];

  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length > 0) {
    const collected = [];
    for (const entry of entries) {
      const files = await traverseEntry(entry, '');
      collected.push(...files);
    }
    return collected;
  }

  return Array.from(dataTransfer.files || []).map((file) => ({
    path: file.webkitRelativePath || file.name,
    file
  }));
}

function isJunkPath(relPath) {
  const lower = relPath.toLowerCase();
  const base = lower.split('/').pop();
  if (JUNK_NAMES.has(base)) return true;
  return JUNK_PREFIXES.some((prefix) => lower.startsWith(prefix) || lower.includes(`/${prefix}`));
}

function isSafeRelativePath(relPath) {
  if (!relPath || relPath.startsWith('/')) return false;
  const parts = relPath.split('/');
  return parts.every((seg) => seg && seg !== '.' && seg !== '..');
}

function stripExtension(name) {
  return name.replace(/\.[^.]+$/, '');
}

/**
 * Normaliza, limpia y valida una lista de archivos o carpetas para su publicación.
 */
export function normalizeFileList(rawEntries) {
  const warnings = [];
  const rawList = Array.from(rawEntries || [])
    .map((item) => {
      if (item instanceof File) {
        return { path: item.webkitRelativePath || item.name, file: item };
      }
      return {
        path: String(item.path || item.file?.webkitRelativePath || item.file?.name || ''),
        file: item.file
      };
    })
    .filter((item) => item.file && item.path);

  const normalizedPaths = rawList
    .map((item) => ({
      path: item.path.replace(/\\/g, '/').replace(/^\/+/, ''),
      file: item.file
    }))
    .filter((item) => !isJunkPath(item.path));

  if (normalizedPaths.length === 0) {
    return {
      files: [],
      entryFound: false,
      renamedFrom: null,
      suggestedName: '',
      totalBytes: 0,
      warnings,
      error: 'No se encontraron archivos válidos en la selección.'
    };
  }

  // Si todos los archivos vienen envueltos dentro de una misma carpeta raíz, quitar ese prefijo
  let suggestedName = '';
  const firstSegments = normalizedPaths.map((item) => {
    const parts = item.path.split('/');
    return parts.length > 1 ? parts[0] : null;
  });

  if (firstSegments.every(Boolean) && new Set(firstSegments).size === 1) {
    const rootFolder = firstSegments[0];
    suggestedName = rootFolder;
    for (const item of normalizedPaths) {
      item.path = item.path.slice(rootFolder.length + 1);
    }
  }

  // Validar rutas seguras y deduplicar conservando el último
  const deduped = new Map();
  for (const item of normalizedPaths) {
    if (!isSafeRelativePath(item.path)) {
      return {
        files: [],
        entryFound: false,
        renamedFrom: null,
        suggestedName: '',
        totalBytes: 0,
        warnings,
        error: `Ruta no válida detectada: "${item.path}".`
      };
    }
    deduped.set(item.path, item);
  }

  const files = Array.from(deduped.values()).map((item) => ({
    path: item.path,
    file: item.file,
    size: item.file.size,
    mime: guessMimeType(item.path, item.file.type)
  }));

  // Normalizar un único archivo HTML suelto a index.html para URLs limpias
  let renamedFrom = null;
  const hasRootIndex = files.some((f) => f.path.toLowerCase() === 'index.html');
  const rootHtmlFiles = files.filter((f) => !f.path.includes('/') && /\.html?$/i.test(f.path));

  if (!hasRootIndex && rootHtmlFiles.length === 1) {
    const target = rootHtmlFiles[0];
    renamedFrom = target.path;
    if (!suggestedName) {
      suggestedName = stripExtension(target.path);
    }
    target.path = 'index.html';
    target.mime = 'text/html; charset=utf-8';
  } else if (!suggestedName && files.length === 1) {
    suggestedName = stripExtension(files[0].path.split('/').pop());
  }

  const entryFound = files.some((f) => f.path === 'index.html');
  if (!entryFound) {
    warnings.push(
      'No se encontró un archivo "index.html" en la raíz. La URL principal del sitio necesita un index.html.'
    );
  }

  let totalBytes = 0;
  for (const f of files) {
    totalBytes += f.size;
    if (f.size > MAX_WARN_FILE_BYTES) {
      warnings.push(
        `El archivo "${f.path}" pesa ${formatBytes(f.size)} (> 20 MB); GitHub Pages puede rechazar archivos muy grandes.`
      );
    }
  }

  files.sort((a, b) => {
    if (a.path === 'index.html') return -1;
    if (b.path === 'index.html') return 1;
    return a.path.localeCompare(b.path);
  });

  return {
    files,
    entryFound,
    renamedFrom,
    suggestedName,
    totalBytes,
    warnings,
    error: null
  };
}
