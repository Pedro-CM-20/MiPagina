/**
 * Bóveda cifrada en navegador mediante Web Crypto API (PBKDF2 + AES-GCM 256-bit).
 * El token nunca se almacena en texto plano en localStorage.
 */

const VAULT_KEY = 'htmldrop_vault_v1';
const PBKDF2_ITERATIONS = 150000;

function assertCryptoAvailable() {
  if (typeof window === 'undefined' || !window.crypto || !window.crypto.subtle) {
    throw new Error(
      'Web Crypto no está disponible. Abre la web mediante HTTPS o http://localhost.'
    );
  }
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(pin, saltBytes, usages) {
  assertCryptoAvailable();
  const encoder = new TextEncoder();
  const pinMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(String(pin)),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    pinMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  );
}

/**
 * Indica si existe una bóveda cifrada guardada en localStorage.
 */
export function hasVault() {
  try {
    return Boolean(localStorage.getItem(VAULT_KEY));
  } catch {
    return false;
  }
}

/**
 * Elimina la bóveda cifrada almacenada en localStorage.
 */
export function clearVault() {
  try {
    localStorage.removeItem(VAULT_KEY);
  } catch {
    // Ignorar si localStorage no está accesible
  }
}

/**
 * Cifra un objeto JSON (p. ej. { token, owner, repo, branch }) con el PIN indicado.
 */
export async function encryptVault(payloadObj, pin) {
  assertCryptoAvailable();
  const cleanPin = String(pin ?? '').trim();
  if (cleanPin.length < 4) {
    throw new Error('El PIN debe tener al menos 4 caracteres.');
  }

  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(cleanPin, salt, ['encrypt']);

  const encoded = new TextEncoder().encode(JSON.stringify(payloadObj));
  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );

  const record = {
    v: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuffer))
  };

  localStorage.setItem(VAULT_KEY, JSON.stringify(record));
  return record;
}

/**
 * Descifra la bóveda almacenada usando el PIN del usuario.
 */
export async function decryptVault(pin) {
  assertCryptoAvailable();
  const raw = localStorage.getItem(VAULT_KEY);
  if (!raw) {
    throw new Error('No hay ninguna bóveda guardada en este navegador.');
  }

  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    throw new Error('La bóveda guardada está dañada. Configura el token de nuevo.');
  }

  if (!record || record.v !== 1 || !record.salt || !record.iv || !record.ct) {
    throw new Error('Formato de bóveda no válido. Configura el token de nuevo.');
  }

  const cleanPin = String(pin ?? '').trim();
  if (!cleanPin) {
    throw new Error('Introduce tu PIN para desbloquear.');
  }

  try {
    const salt = base64ToBytes(record.salt);
    const iv = base64ToBytes(record.iv);
    const ct = base64ToBytes(record.ct);
    const key = await deriveKey(cleanPin, salt, ['decrypt']);

    const plainBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ct
    );

    const text = new TextDecoder().decode(plainBuffer);
    return JSON.parse(text);
  } catch {
    throw new Error('PIN incorrecto. Inténtalo de nuevo.');
  }
}
