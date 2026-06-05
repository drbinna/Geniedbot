import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM encryption helpers. Key is loaded from env at startup.
 *
 * Layout of the produced blob: iv (12 bytes) || authTag (16 bytes) || ciphertext.
 */

const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;

function decodeKey(raw: string): Buffer {
  // Try hex first (64 chars), then base64.
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]+$/.test(trimmed) && trimmed.length === KEY_LEN * 2) {
    return Buffer.from(trimmed, 'hex');
  }
  try {
    const b = Buffer.from(trimmed, 'base64');
    if (b.length === KEY_LEN) return b;
  } catch {
    /* fallthrough */
  }
  // Last-resort: utf8 if it happens to be exactly 32 bytes.
  const utf = Buffer.from(trimmed, 'utf8');
  if (utf.length === KEY_LEN) return utf;
  throw new Error(
    `GENIE_ENCRYPTION_KEY must decode to ${KEY_LEN} bytes (hex/base64). Got ${utf.length} bytes.`,
  );
}

let cachedKey: Buffer | null = null;

export function loadKey(raw: string | undefined): Buffer {
  if (!raw || raw.length === 0) {
    throw new Error(
      'GENIE_ENCRYPTION_KEY is not set. Generate one with `openssl rand -hex 32`.',
    );
  }
  const key = decodeKey(raw);
  cachedKey = key;
  return key;
}

function getKey(): Buffer {
  if (!cachedKey) {
    throw new Error('encryption key not loaded — call loadKey() at startup');
  }
  return cachedKey;
}

export function encrypt(plaintext: string): Buffer {
  const key = getKey();
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]);
}

export function decrypt(blob: Buffer): string {
  const key = getKey();
  if (blob.length < IV_LEN + TAG_LEN + 1) {
    throw new Error('encrypted blob too short');
  }
  const iv = blob.subarray(0, IV_LEN);
  const tag = blob.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ct = blob.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString('utf8');
}
