/**
 * Motor de vista previa instantánea en memoria para archivos HTML únicos o proyectos multiarchivo.
 * Ensambla recursos locales (CSS, JS, imágenes) para renderizarlos dentro de un iframe sandboxed.
 */

const MAX_INLINE_ASSET_BYTES = 3 * 1024 * 1024; // 3 MB por recurso en vista previa

function isExternalOrSpecialUrl(url) {
  if (!url) return true;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
  );
}

function resolveRelativePath(baseDir, ref) {
  const cleanRef = ref.split('#')[0].split('?')[0].trim();
  if (!cleanRef) return null;

  const stack = baseDir ? baseDir.split('/').filter(Boolean) : [];
  const parts = cleanRef.replace(/\\/g, '/').split('/');

  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

async function fileToDataUri(fileEntry) {
  const buffer = await fileEntry.file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  const mime = fileEntry.mime || 'application/octet-stream';
  return `data:${mime};base64,${btoa(binary)}`;
}

async function inlineCssUrls(cssText, cssPath, fileMap, warnings) {
  const baseDir = cssPath.includes('/') ? cssPath.slice(0, cssPath.lastIndexOf('/')) : '';
  const urlRegex = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi;
  const matches = [...cssText.matchAll(urlRegex)];
  if (matches.length === 0) return cssText;

  let result = '';
  let lastIndex = 0;

  for (const match of matches) {
    const [fullMatch, , rawUrl] = match;
    result += cssText.slice(lastIndex, match.index);
    lastIndex = match.index + fullMatch.length;

    if (isExternalOrSpecialUrl(rawUrl)) {
      result += fullMatch;
      continue;
    }

    const resolved = resolveRelativePath(baseDir, rawUrl);
    const asset = resolved ? fileMap.get(resolved.toLowerCase()) : null;
    if (!asset) {
      result += fullMatch;
      continue;
    }

    if (asset.size > MAX_INLINE_ASSET_BYTES) {
      warnings.push(`Vista previa: se omitió "${asset.path}" (> 3 MB en CSS).`);
      result += fullMatch;
      continue;
    }

    const dataUri = await fileToDataUri(asset);
    result += `url("${dataUri}")`;
  }

  result += cssText.slice(lastIndex);
  return result;
}

/**
 * Construye un documento HTML autocontenido para mostrar en iframe.srcdoc.
 */
export async function buildPreviewHtml(files) {
  const warnings = [];
  const fileMap = new Map();
  for (const item of files) {
    fileMap.set(item.path.toLowerCase(), item);
  }

  const entryFile =
    fileMap.get('index.html') ||
    files.find((f) => !f.path.includes('/') && /\.html?$/i.test(f.path)) ||
    files.find((f) => /\.html?$/i.test(f.path));

  if (!entryFile) {
    return {
      html: `<!DOCTYPE html><html lang="es"><body style="font-family:sans-serif;background:#0e121e;color:#f1f5f9;padding:2rem"><h2>Sin archivo HTML de entrada</h2><p>Añade un archivo <code>index.html</code> para previsualizar el proyecto.</p></body></html>`,
      warnings: ['No se encontró ningún archivo HTML para generar la vista previa.']
    };
  }

  const rawHtml = await entryFile.file.text();
  const baseDir = entryFile.path.includes('/')
    ? entryFile.path.slice(0, entryFile.path.lastIndexOf('/'))
    : '';

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // 1. Inline <link rel="stylesheet" href="...">
  const stylesheetLinks = Array.from(doc.querySelectorAll('link[rel~="stylesheet"][href]'));
  for (const link of stylesheetLinks) {
    const href = link.getAttribute('href');
    if (isExternalOrSpecialUrl(href)) continue;

    const resolved = resolveRelativePath(baseDir, href);
    const asset = resolved ? fileMap.get(resolved.toLowerCase()) : null;
    if (!asset) continue;

    if (asset.size > MAX_INLINE_ASSET_BYTES) {
      warnings.push(`Vista previa: se omitió "${asset.path}" (> 3 MB).`);
      continue;
    }

    const cssText = await asset.file.text();
    const processedCss = await inlineCssUrls(cssText, asset.path, fileMap, warnings);
    const styleEl = doc.createElement('style');
    styleEl.textContent = processedCss;
    link.replaceWith(styleEl);
  }

  // 2. Inline <script src="...">
  const scriptTags = Array.from(doc.querySelectorAll('script[src]'));
  for (const oldScript of scriptTags) {
    const src = oldScript.getAttribute('src');
    if (isExternalOrSpecialUrl(src)) continue;

    const resolved = resolveRelativePath(baseDir, src);
    const asset = resolved ? fileMap.get(resolved.toLowerCase()) : null;
    if (!asset) continue;

    if (asset.size > MAX_INLINE_ASSET_BYTES) {
      warnings.push(`Vista previa: se omitió "${asset.path}" (> 3 MB).`);
      continue;
    }

    const jsText = await asset.file.text();
    const safeJs = jsText.replace(/<\/script/gi, '<\\/script');
    const newScript = doc.createElement('script');
    const scriptType = oldScript.getAttribute('type');
    if (scriptType) {
      newScript.setAttribute('type', scriptType);
    }
    newScript.textContent = safeJs;
    oldScript.replaceWith(newScript);
  }

  // 3. Convertir recursos multimedia e iconos locales a data: URIs
  const assetSelectors = [
    { selector: 'img[src]', attr: 'src' },
    { selector: 'source[src]', attr: 'src' },
    { selector: 'link[rel~="icon"][href]', attr: 'href' },
    { selector: 'video[poster]', attr: 'poster' }
  ];

  for (const { selector, attr } of assetSelectors) {
    const elements = Array.from(doc.querySelectorAll(selector));
    for (const el of elements) {
      const ref = el.getAttribute(attr);
      if (isExternalOrSpecialUrl(ref)) continue;

      const resolved = resolveRelativePath(baseDir, ref);
      const asset = resolved ? fileMap.get(resolved.toLowerCase()) : null;
      if (!asset) continue;

      if (asset.size > MAX_INLINE_ASSET_BYTES) {
        warnings.push(`Vista previa: se omitió "${asset.path}" (> 3 MB).`);
        continue;
      }

      const dataUri = await fileToDataUri(asset);
      el.setAttribute(attr, dataUri);
    }
  }

  return {
    html: `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`,
    warnings
  };
}
