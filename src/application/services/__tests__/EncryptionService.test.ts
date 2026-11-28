/**
 * EncryptionService tests: AES-256-CBC + HMAC-SHA256 (enc_v3), with the old
 * enc_v2 and enc_v1 formats still readable.
 */
import CryptoJS from "crypto-js";
import * as SecureStore from "expo-secure-store";
import { EncryptionService } from "../EncryptionService";

const mockStore: Record<string, string> = {};

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn((key: string) => Promise.resolve(mockStore[key] ?? null)),
  setItemAsync: jest.fn((key: string, value: string) => {
    mockStore[key] = value;
    return Promise.resolve();
  }),
  deleteItemAsync: jest.fn((key: string) => {
    delete mockStore[key];
    return Promise.resolve();
  }),
}));

jest.mock("expo-crypto", () => ({
  randomUUID: jest.fn(() => "mock-uuid-1234"),
  getRandomBytesAsync: jest.fn((size: number) =>
    Promise.resolve(new Uint8Array(require("crypto").randomBytes(size))),
  ),
}));

const KEY_ALIAS = "v2.aes256gcm.master.key";

describe("EncryptionService", () => {
  let service: EncryptionService;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockStore).forEach((k) => delete mockStore[k]);
    EncryptionService.clearKeyCache();
    service = new EncryptionService();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  describe("round trip", () => {
    it("encrypts to the enc_v3 format and decrypts back", async () => {
      const encrypted = await service.encrypt("José García");

      expect(encrypted.startsWith("enc_v3:")).toBe(true);
      expect(encrypted).not.toContain("José");
      expect(await service.decrypt(encrypted)).toBe("José García");
    });

    it("uses a different IV every time", async () => {
      const a = await service.encrypt("same text");
      const b = await service.encrypt("same text");

      expect(a).not.toBe(b);
      expect(await service.decrypt(a)).toBe("same text");
      expect(await service.decrypt(b)).toBe("same text");
    });

    it("leaves empty values alone", async () => {
      expect(await service.encrypt("")).toBe("");
      expect(await service.decrypt("")).toBe("");
      expect(await service.decrypt(null)).toBe("");
      expect(await service.decrypt(undefined)).toBe("");
    });

    it("returns text that was never encrypted as it is", async () => {
      expect(await service.decrypt("plain old value")).toBe("plain old value");
    });
  });

  describe("integrity", () => {
    it("does not return garbage when the stored value was modified", async () => {
      const encrypted = await service.encrypt("secret note");
      const [iv, ciphertext, mac] = encrypted.slice("enc_v3:".length).split(".");
      const flipped = (ciphertext[0] === "A" ? "B" : "A") + ciphertext.slice(1);
      const tampered = `enc_v3:${iv}.${flipped}.${mac}`;

      // The value comes back untouched (not lost, not turned into garbage).
      expect(await service.decrypt(tampered)).toBe(tampered);
      expect(console.error).toHaveBeenCalled();
    });

    it("rejects a value sealed with a different key", async () => {
      const encrypted = await service.encrypt("secret note");

      EncryptionService.clearKeyCache();
      mockStore[KEY_ALIAS] = CryptoJS.lib.WordArray.random(32).toString(CryptoJS.enc.Base64);

      expect(await service.decrypt(encrypted)).toBe(encrypted);
    });
  });

  describe("master key", () => {
    it("creates the key only once when many encrypts start together", async () => {
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) => service.encrypt(`value ${i}`)),
      );

      expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
      for (let i = 0; i < results.length; i++) {
        expect(await service.decrypt(results[i])).toBe(`value ${i}`);
      }
    });

    it("never creates a key while decrypting", async () => {
      const encrypted = await service.encrypt("client name");
      EncryptionService.clearKeyCache();
      delete mockStore[KEY_ALIAS];
      jest.clearAllMocks();

      // The key is gone: the value must come back as it is, with no new key made.
      expect(await service.decrypt(encrypted)).toBe(encrypted);
      expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
      expect(mockStore[KEY_ALIAS]).toBeUndefined();
    });

    it("throws instead of storing plain text when encryption fails", async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Crypto = require("expo-crypto");
      Crypto.getRandomBytesAsync.mockRejectedValueOnce(new Error("no entropy"));

      await expect(service.encrypt("private")).rejects.toThrow("no entropy");
    });

    it("exports and imports the raw key", async () => {
      const encrypted = await service.encrypt("moving to a new phone");
      const raw = await service.exportRawMasterKey();

      EncryptionService.clearKeyCache();
      delete mockStore[KEY_ALIAS];
      await service.importRawMasterKey(raw);

      expect(await service.decrypt(encrypted)).toBe("moving to a new phone");
    });
  });

  describe("old formats stay readable", () => {
    it("decrypts enc_v2 data written by the previous version", async () => {
      const rawKey = await service.exportRawMasterKey();
      const key = CryptoJS.enc.Base64.parse(rawKey);
      const iv = CryptoJS.lib.WordArray.random(16);
      const encrypted = CryptoJS.AES.encrypt("Ana Pérez", key, {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      });
      const legacy = `enc_v2:${iv.toString(CryptoJS.enc.Base64)}.${encrypted.toString()}`;

      expect(await service.decrypt(legacy)).toBe("Ana Pérez");
    });

    it("decrypts enc_v1 Base64 data (ASCII)", async () => {
      const legacy = `enc_v1:${Buffer.from("legacy data", "utf8").toString("base64")}`;
      expect(await service.decrypt(legacy)).toBe("legacy data");
    });

    it("decrypts enc_v1 Base64 data (Spanish accents)", async () => {
      const legacy = `enc_v1:${Buffer.from("José García", "utf8").toString("base64")}`;
      expect(await service.decrypt(legacy)).toBe("José García");
    });
  });
});
