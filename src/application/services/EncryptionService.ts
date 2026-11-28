import CryptoJS from "crypto-js";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { open, seal } from "./cryptoBlob";

/**
 * Do NOT rename this alias: it is where existing installs keep their key.
 * (The "aes256gcm" in the name is historical; the cipher is not GCM.)
 */
const MASTER_KEY_ALIAS = "v2.aes256gcm.master.key";

/**
 * Stored value formats. Old formats stay readable forever; only V3 is written.
 *  - V3: AES-256-CBC + HMAC-SHA256, checked before decrypting.
 *  - V2: AES-256-CBC, no integrity check (old data).
 *  - V1: Base64 only, not encrypted (oldest data).
 */
const ENC_VERSION_V3 = "enc_v3:";
const ENC_VERSION_V2 = "enc_v2:";
const ENC_VERSION_V1 = "enc_v1:";

export class EncryptionService {
  private static cachedMasterKey: string | null = null;
  // Shared in-flight work, so concurrent callers never race each other.
  private static keyLoad: Promise<string | null> | null = null;
  private static keyCreate: Promise<string> | null = null;

  /** Reads the key. Never creates one: creating on a read would orphan existing data. */
  private async readMasterKey(): Promise<string | null> {
    if (EncryptionService.cachedMasterKey) return EncryptionService.cachedMasterKey;

    EncryptionService.keyLoad ??= SecureStore.getItemAsync(MASTER_KEY_ALIAS)
      .then((key) => {
        if (key) EncryptionService.cachedMasterKey = key;
        return key;
      })
      .finally(() => {
        EncryptionService.keyLoad = null;
      });
    return EncryptionService.keyLoad;
  }

  /** Only writing data may create the key, and only once even if called in parallel. */
  private async getOrCreateMasterKey(): Promise<string> {
    const existing = await this.readMasterKey();
    if (existing) return existing;

    EncryptionService.keyCreate ??= (async () => {
      if (EncryptionService.cachedMasterKey) return EncryptionService.cachedMasterKey;
      const bytes = await Crypto.getRandomBytesAsync(32);
      const key = CryptoJS.lib.WordArray.create(bytes as any).toString(CryptoJS.enc.Base64);
      await SecureStore.setItemAsync(MASTER_KEY_ALIAS, key);
      EncryptionService.cachedMasterKey = key;
      return key;
    })().finally(() => {
      EncryptionService.keyCreate = null;
    });
    return EncryptionService.keyCreate;
  }

  private async requireMasterKey(): Promise<CryptoJS.lib.WordArray> {
    const key = await this.readMasterKey();
    if (!key) throw new Error("Master key not found");
    return CryptoJS.enc.Base64.parse(key);
  }

  /** Throws if it cannot encrypt. It never falls back to storing plain text. */
  async encrypt(text: string): Promise<string> {
    if (!text) return text;

    const key = CryptoJS.enc.Base64.parse(await this.getOrCreateMasterKey());
    const { iv, ciphertext, mac } = await seal(CryptoJS.enc.Utf8.parse(text), key);
    return `${ENC_VERSION_V3}${iv}.${ciphertext}.${mac}`;
  }

  /**
   * Returns the original text. If a value cannot be read (missing key, wrong
   * key, modified data) it is returned unchanged and the error is logged, so
   * one bad row never breaks a whole list and the stored value is not lost.
   */
  async decrypt(encryptedText: string | null | undefined): Promise<string> {
    if (!encryptedText) return "";

    try {
      if (encryptedText.startsWith(ENC_VERSION_V3)) {
        return await this.decryptV3(encryptedText.substring(ENC_VERSION_V3.length));
      }
      if (encryptedText.startsWith(ENC_VERSION_V2)) {
        return await this.decryptV2(encryptedText.substring(ENC_VERSION_V2.length));
      }
      if (encryptedText.startsWith(ENC_VERSION_V1)) {
        return CryptoJS.enc.Base64.parse(
          encryptedText.substring(ENC_VERSION_V1.length),
        ).toString(CryptoJS.enc.Utf8);
      }
    } catch (e) {
      console.error("[EncryptionService] decrypt failed:", e);
    }

    // Plain text (or unreadable data): hand it back untouched.
    return encryptedText;
  }

  private async decryptV3(payload: string): Promise<string> {
    const [iv, ciphertext, mac, ...extra] = payload.split(".");
    if (!iv || !ciphertext || !mac || extra.length > 0) {
      throw new Error("Invalid v3 format");
    }
    const bytes = open({ iv, ciphertext, mac }, await this.requireMasterKey());
    const result = bytes.toString(CryptoJS.enc.Utf8);
    if (!result) throw new Error("Decryption result is empty");
    return result;
  }

  private async decryptV2(payload: string): Promise<string> {
    const dotIdx = payload.indexOf(".");
    if (dotIdx === -1) throw new Error("Invalid v2 format");

    const decrypted = CryptoJS.AES.decrypt(
      payload.substring(dotIdx + 1),
      await this.requireMasterKey(),
      {
        iv: CryptoJS.enc.Base64.parse(payload.substring(0, dotIdx)),
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      },
    );
    const result = decrypted.toString(CryptoJS.enc.Utf8);
    if (!result) throw new Error("Decryption result is empty");
    return result;
  }

  static clearKeyCache(): void {
    EncryptionService.cachedMasterKey = null;
    EncryptionService.keyLoad = null;
    EncryptionService.keyCreate = null;
  }

  /** Used by backups. Creates the key if the app has none yet. */
  async exportRawMasterKey(): Promise<string> {
    return await this.getOrCreateMasterKey();
  }

  async importRawMasterKey(rawKeyBase64: string): Promise<void> {
    await SecureStore.setItemAsync(MASTER_KEY_ALIAS, rawKeyBase64);
    EncryptionService.clearKeyCache();
    EncryptionService.cachedMasterKey = rawKeyBase64;
  }
}

export const encryptionService = new EncryptionService();
