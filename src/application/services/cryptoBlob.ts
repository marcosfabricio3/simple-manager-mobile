import CryptoJS from "crypto-js";
import * as Crypto from "expo-crypto";

/**
 * Authenticated encryption: AES-256-CBC + HMAC-SHA256 ("encrypt-then-MAC").
 *
 * CBC alone does not notice tampering or a wrong key: it just returns garbage.
 * The MAC is checked BEFORE decrypting, so a wrong key or a modified blob is
 * always rejected with an IntegrityError.
 *
 * From one 256-bit key we derive two independent keys (one to encrypt, one to
 * sign), so the same key is never used for two jobs.
 */

export interface SealedBlob {
  /** Base64 of the 16-byte random IV. */
  iv: string;
  /** Base64 of the encrypted bytes. */
  ciphertext: string;
  /** Base64 of HMAC-SHA256 over "iv.ciphertext". */
  mac: string;
}

export class IntegrityError extends Error {
  constructor() {
    super("Integrity check failed: wrong key or modified data.");
    this.name = "IntegrityError";
  }
}

const b64 = CryptoJS.enc.Base64;
const options = { mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 };

function subKeys(key: CryptoJS.lib.WordArray) {
  return {
    enc: CryptoJS.HmacSHA256("simple-manager:enc", key),
    mac: CryptoJS.HmacSHA256("simple-manager:mac", key),
  };
}

function computeMac(iv: string, ciphertext: string, macKey: CryptoJS.lib.WordArray) {
  return CryptoJS.HmacSHA256(`${iv}.${ciphertext}`, macKey).toString(b64);
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function seal(
  plain: CryptoJS.lib.WordArray,
  key: CryptoJS.lib.WordArray,
): Promise<SealedBlob> {
  const keys = subKeys(key);
  // Random IV from expo-crypto: the random source built into CryptoJS is not reliable in React Native.
  const iv = CryptoJS.lib.WordArray.create((await Crypto.getRandomBytesAsync(16)) as any);
  const encrypted = CryptoJS.AES.encrypt(plain, keys.enc, { iv, ...options });

  const ivText = iv.toString(b64);
  const ciphertext = encrypted.ciphertext.toString(b64);
  return { iv: ivText, ciphertext, mac: computeMac(ivText, ciphertext, keys.mac) };
}

/** Throws IntegrityError if the key is wrong or the blob was modified. */
export function open(
  blob: SealedBlob,
  key: CryptoJS.lib.WordArray,
): CryptoJS.lib.WordArray {
  const keys = subKeys(key);
  if (!sameText(computeMac(blob.iv, blob.ciphertext, keys.mac), blob.mac)) {
    throw new IntegrityError();
  }
  const params = CryptoJS.lib.CipherParams.create({
    ciphertext: b64.parse(blob.ciphertext),
  });
  return CryptoJS.AES.decrypt(params, keys.enc, { iv: b64.parse(blob.iv), ...options });
}
