/**
 * DatabaseBackupService tests. Crypto is real; the file system is a small
 * in-memory fake so we can check what is on "disk" before, during and after a
 * restore, including when something fails halfway.
 */
import CryptoJS from "crypto-js";
import * as Sharing from "expo-sharing";
import { Alert, BackHandler } from "react-native";
import { encryptionService } from "../EncryptionService";
import { DatabaseBackupService } from "../DatabaseBackupService";
import {
  closeDatabase,
  reinitializeDatabase,
} from "@/src/infrastructure/database/database";

const mockFiles: Record<string, string> = {};
const mockFs = { failCopy: false };
const mockQuickCheck = jest.fn();

jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file://mock/document/",
  cacheDirectory: "file://mock/cache/",
  EncodingType: { Base64: "base64", UTF8: "utf8" },
  getInfoAsync: jest.fn(async (path: string) => ({ exists: path in mockFiles })),
  readAsStringAsync: jest.fn(async (path: string) => {
    if (!(path in mockFiles)) throw new Error(`ENOENT ${path}`);
    return mockFiles[path];
  }),
  writeAsStringAsync: jest.fn(async (path: string, content: string) => {
    mockFiles[path] = content;
  }),
  deleteAsync: jest.fn(async (path: string) => {
    delete mockFiles[path];
  }),
  copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    if (mockFs.failCopy) throw new Error("disk full");
    mockFiles[to] = mockFiles[from];
  }),
  moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    mockFiles[to] = mockFiles[from];
    delete mockFiles[from];
  }),
  makeDirectoryAsync: jest.fn(async () => undefined),
}));

jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));
jest.mock("expo-crypto", () => ({
  getRandomBytesAsync: jest.fn((size: number) =>
    Promise.resolve(new Uint8Array(require("crypto").randomBytes(size))),
  ),
}));
jest.mock("react-native", () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: "android" },
  BackHandler: { exitApp: jest.fn() },
}));
jest.mock("@/src/infrastructure/database/database", () => ({
  db: { execAsync: jest.fn(async () => undefined) },
  closeDatabase: jest.fn(),
  reinitializeDatabase: jest.fn(() => ({ getFirstAsync: mockQuickCheck })),
}));
jest.mock("../EncryptionService", () => ({
  encryptionService: {
    exportRawMasterKey: jest.fn(),
    importRawMasterKey: jest.fn(async () => undefined),
  },
}));

const DB_PATH = "file://mock/document/SQLite/simple_manager.db";
const FAST = 1000; // PBKDF2 rounds: the real value is too slow for tests
const PASSPHRASE = "correct horse battery";

// A believable SQLite file: the real 16-byte header followed by random pages.
const sqliteBase64 = () =>
  Buffer.concat([
    Buffer.from("SQLite format 3\0", "binary"),
    require("crypto").randomBytes(5000),
  ]).toString("base64");

const rawKey = CryptoJS.lib.WordArray.random(32).toString(CryptoJS.enc.Base64);

const alertTitles = () => (Alert.alert as jest.Mock).mock.calls.map((c) => c[0]);

describe("DatabaseBackupService", () => {
  let service: DatabaseBackupService;
  let original: string;

  /** Exports the current fake database and returns the bundle text. */
  const exportBundle = async (): Promise<string> => {
    await service.exportSecureBackup(PASSPHRASE, "en");
    const path = (Sharing.shareAsync as jest.Mock).mock.calls.at(-1)[0] as string;
    return mockFiles[path];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockFiles).forEach((k) => delete mockFiles[k]);
    mockFs.failCopy = false;
    mockQuickCheck.mockResolvedValue({ quick_check: "ok" });
    (encryptionService.exportRawMasterKey as jest.Mock).mockResolvedValue(rawKey);

    service = new DatabaseBackupService(FAST);
    original = sqliteBase64();
    mockFiles[DB_PATH] = original;
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  describe("export", () => {
    it("writes a v4 bundle where neither the database nor the key can be read", async () => {
      const bundle = await exportBundle();
      const parsed = JSON.parse(bundle);

      expect(parsed.version).toBe(4);
      expect(parsed.kdf.iterations).toBe(FAST);
      expect(bundle).not.toContain("U1FMaXRlIGZvcm1hdCAz"); // SQLite header, Base64
      expect(bundle).not.toContain(rawKey);
      expect(typeof parsed.database).toBe("object");
      expect(Sharing.shareAsync).toHaveBeenCalled();
    });

    it("refuses a passphrase shorter than 10 characters", async () => {
      await service.exportSecureBackup("short", "en");

      expect(Alert.alert).toHaveBeenCalled();
      expect(Sharing.shareAsync).not.toHaveBeenCalled();
    });

    it("tells the user when there is no database to export", async () => {
      delete mockFiles[DB_PATH];

      await service.exportSecureBackup(PASSPHRASE, "en");

      expect(alertTitles()).toContain("Error");
      expect(Sharing.shareAsync).not.toHaveBeenCalled();
    });
  });

  describe("import", () => {
    it("restores the exact database and key from an exported backup", async () => {
      const bundle = await exportBundle();
      mockFiles["file://mock/bundle.smb"] = bundle;
      mockFiles[DB_PATH] = sqliteBase64(); // the phone now holds different data

      await service.importSecureBackup("file://mock/bundle.smb", PASSPHRASE, "en");

      expect(mockFiles[DB_PATH]).toBe(original);
      expect(encryptionService.importRawMasterKey).toHaveBeenCalledWith(rawKey);
      expect(mockFiles[`${DB_PATH}.bak`]).toBeUndefined();
      expect(mockFiles[`${DB_PATH}.restore`]).toBeUndefined();
      expect(alertTitles()).toContain("Restore Successful");

      const buttons = (Alert.alert as jest.Mock).mock.calls.at(-1)[2];
      buttons[0].onPress();
      expect(BackHandler.exitApp).toHaveBeenCalled();
    });

    it("rejects a wrong password without touching anything", async () => {
      mockFiles["file://mock/bundle.smb"] = await exportBundle();
      const before = { ...mockFiles };

      await service.importSecureBackup("file://mock/bundle.smb", "not the password", "en");

      expect(alertTitles()).toContain("Incorrect password");
      expect(mockFiles).toEqual(before);
      expect(closeDatabase).not.toHaveBeenCalled();
      expect(encryptionService.importRawMasterKey).not.toHaveBeenCalled();
    });

    it("rejects a modified backup without touching anything", async () => {
      const parsed = JSON.parse(await exportBundle());
      const ct: string = parsed.database.ciphertext;
      const flipped = ct[10] === "A" ? "B" : "A";
      parsed.database.ciphertext = ct.slice(0, 10) + flipped + ct.slice(11);
      mockFiles["file://mock/bundle.smb"] = JSON.stringify(parsed);
      const before = { ...mockFiles };

      await service.importSecureBackup("file://mock/bundle.smb", PASSPHRASE, "en");

      expect(alertTitles()).not.toContain("Restore Successful");
      expect(mockFiles).toEqual(before);
      expect(closeDatabase).not.toHaveBeenCalled();
    });

    it("rejects a backup whose content is not a SQLite database", async () => {
      mockFiles[DB_PATH] = Buffer.from("this is not a database").toString("base64");
      mockFiles["file://mock/bundle.smb"] = await exportBundle();
      mockFiles[DB_PATH] = original;
      const before = { ...mockFiles };

      await service.importSecureBackup("file://mock/bundle.smb", PASSPHRASE, "en");

      expect(alertTitles()).toContain("Error");
      expect(mockFiles).toEqual(before);
      expect(closeDatabase).not.toHaveBeenCalled();
    });

    it("refuses an absurd number of PBKDF2 rounds instead of freezing the app", async () => {
      const parsed = JSON.parse(await exportBundle());
      parsed.kdf.iterations = 2_000_000_000;
      mockFiles["file://mock/bundle.smb"] = JSON.stringify(parsed);

      await service.importSecureBackup("file://mock/bundle.smb", PASSPHRASE, "en");

      expect(alertTitles()).toContain("Error");
      expect(encryptionService.importRawMasterKey).not.toHaveBeenCalled();
    });

    it("refuses files from another app or a newer version", async () => {
      const parsed = JSON.parse(await exportBundle());
      mockFiles["file://mock/other.smb"] = JSON.stringify({ ...parsed, app: "other-app" });
      mockFiles["file://mock/newer.smb"] = JSON.stringify({ ...parsed, version: 99 });

      await service.importSecureBackup("file://mock/other.smb", PASSPHRASE, "en");
      await service.importSecureBackup("file://mock/newer.smb", PASSPHRASE, "en");

      expect(alertTitles().filter((t) => t === "Attention")).toHaveLength(2);
      expect(closeDatabase).not.toHaveBeenCalled();
    });

    it("puts the old database back when the restored one fails its health check", async () => {
      mockFiles["file://mock/bundle.smb"] = await exportBundle();
      mockFiles[DB_PATH] = sqliteBase64();
      const current = mockFiles[DB_PATH];
      mockQuickCheck.mockResolvedValueOnce({ quick_check: "database disk image is malformed" });

      await service.importSecureBackup("file://mock/bundle.smb", PASSPHRASE, "en");

      expect(mockFiles[DB_PATH]).toBe(current);
      expect(mockFiles[`${DB_PATH}.bak`]).toBeUndefined();
      expect(mockFiles[`${DB_PATH}.restore`]).toBeUndefined();
      expect(encryptionService.importRawMasterKey).not.toHaveBeenCalled();
      expect(alertTitles()).not.toContain("Restore Successful");
      expect(reinitializeDatabase).toHaveBeenCalled();
    });

    it("keeps the current database when the safety copy cannot be made", async () => {
      mockFiles["file://mock/bundle.smb"] = await exportBundle();
      mockFiles[DB_PATH] = sqliteBase64();
      const current = mockFiles[DB_PATH];
      mockFs.failCopy = true;

      await service.importSecureBackup("file://mock/bundle.smb", PASSPHRASE, "en");

      expect(mockFiles[DB_PATH]).toBe(current);
      expect(encryptionService.importRawMasterKey).not.toHaveBeenCalled();
      expect(alertTitles()).toContain("Error");
    });

    it("puts the old database back when the key cannot be saved", async () => {
      mockFiles["file://mock/bundle.smb"] = await exportBundle();
      mockFiles[DB_PATH] = sqliteBase64();
      const current = mockFiles[DB_PATH];
      (encryptionService.importRawMasterKey as jest.Mock).mockRejectedValueOnce(
        new Error("secure store unavailable"),
      );

      await service.importSecureBackup("file://mock/bundle.smb", PASSPHRASE, "en");

      expect(mockFiles[DB_PATH]).toBe(current);
      expect(alertTitles()).not.toContain("Restore Successful");
    });

    it("still restores old v3 backups", async () => {
      const salt = CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Base64);
      const kek = CryptoJS.PBKDF2("old passphrase", CryptoJS.enc.Base64.parse(salt), {
        keySize: 8,
        iterations: FAST,
        hasher: CryptoJS.algo.SHA256,
      });
      const iv = CryptoJS.lib.WordArray.random(16);
      const wrapped = CryptoJS.AES.encrypt(rawKey, kek, {
        iv,
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      });
      mockFiles["file://mock/old.smb"] = JSON.stringify({
        version: 3,
        app: "simple-manager",
        exportedAt: new Date().toISOString(),
        kdf: { algorithm: "PBKDF2", hash: "SHA256", iterations: FAST, salt },
        encKey: { iv: iv.toString(CryptoJS.enc.Base64), ciphertext: wrapped.toString() },
        database: original,
      });
      mockFiles[DB_PATH] = sqliteBase64();

      await service.importSecureBackup("file://mock/old.smb", "old passphrase", "en");

      expect(mockFiles[DB_PATH]).toBe(original);
      expect(encryptionService.importRawMasterKey).toHaveBeenCalledWith(rawKey);
    });
  });
});
