import { encryptionService } from "@/src/application/services/EncryptionService";
import { localDateKey } from "@/src/application/utils/dateKey";
import {
  closeDatabase,
  db,
  reinitializeDatabase,
} from "@/src/infrastructure/database/database";
import {
  Language,
  translations,
} from "@/src/presentation/translations/translations";
import CryptoJS from "crypto-js";
import * as Crypto from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Alert, BackHandler, Platform } from "react-native";
import { IntegrityError, open, seal, SealedBlob } from "./cryptoBlob";

const DB_NAME = "simple_manager.db";
const BACKUP_EXTENSION = ".smb";

/** v4: the whole file is encrypted. v3 (old): only the key was; still importable. */
const BUNDLE_VERSION = 4;
const OLDEST_SUPPORTED_VERSION = 3;

/**
 * Work factor for turning the passphrase into a key. Higher is safer against
 * guessing but slower on the phone: PBKDF2 runs in JavaScript here and freezes
 * the app while it works. Backups store the value they used, so this can be
 * tuned later without breaking old files.
 * Measured on an Android 14 emulator running Expo Go (a dev build, so slower than
 * a release build): 50,000 rounds froze the app for ~47 s; hence 20,000.
 */
const PBKDF2_ITERATIONS = 20_000;
/** Refuse absurd values from a hostile file, which would freeze the app. */
const MIN_ACCEPTED_ITERATIONS = 1_000;
const MAX_ACCEPTED_ITERATIONS = 2_000_000;

export const MIN_BACKUP_PASSPHRASE_LENGTH = 10;

/** First 15 bytes of every SQLite file ("SQLite format 3"), in Base64. */
const SQLITE_HEADER_BASE64 = "U1FMaXRlIGZvcm1hdCAz";

interface KdfParams {
  algorithm: "PBKDF2";
  hash: "SHA256";
  iterations: number;
  salt: string;
}

interface BackupBundle {
  version: number;
  app: string;
  exportedAt: string;
  kdf: KdfParams;
  /** v4 */
  key?: SealedBlob;
  database?: SealedBlob | string;
  /** v3 (old): master key wrapped with AES-CBC, no integrity check */
  encKey?: { iv: string; ciphertext: string };
}

type BackupErrorCode = "incompatible" | "wrongPassword" | "corrupt";

class BackupError extends Error {
  constructor(public readonly code: BackupErrorCode) {
    super(`Backup error: ${code}`);
  }
}

export class DatabaseBackupService {
  constructor(private readonly iterations: number = PBKDF2_ITERATIONS) {}

  private t(lang: Language) {
    return translations[lang];
  }

  /** Lets the screen draw the loading indicator before the heavy work freezes it. */
  private yieldToUi(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 50));
  }

  private get dbPath(): string {
    // @ts-ignore
    return `${FileSystem.documentDirectory}SQLite/${DB_NAME}`;
  }

  /** Turns a passphrase into a 256-bit key (the KEK) with PBKDF2. */
  private deriveKek(
    passphrase: string,
    salt: string,
    iterations: number,
  ): CryptoJS.lib.WordArray {
    return CryptoJS.PBKDF2(passphrase, CryptoJS.enc.Base64.parse(salt), {
      keySize: 256 / 32,
      iterations,
      hasher: CryptoJS.algo.SHA256,
    });
  }

  async exportSecureBackup(
    passphrase: string,
    language: Language,
  ): Promise<void> {
    const { backup, common } = this.t(language);

    if (passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
      Alert.alert(common.error, backup.passwordTooShort);
      return;
    }

    try {
      await this.yieldToUi();
      const fileInfo = await FileSystem.getInfoAsync(this.dbPath);
      if (!fileInfo.exists) {
        Alert.alert(common.error, backup.noDatabase);
        return;
      }

      await db.execAsync("PRAGMA wal_checkpoint(FULL);");
      const dbBase64 = await FileSystem.readAsStringAsync(this.dbPath, {
        // @ts-ignore
        encoding: FileSystem.EncodingType.Base64,
      });

      const salt = CryptoJS.lib.WordArray.create(
        (await Crypto.getRandomBytesAsync(16)) as any,
      ).toString(CryptoJS.enc.Base64);
      const kek = this.deriveKek(passphrase, salt, this.iterations);

      // The database file AND the key that opens its encrypted columns are both
      // sealed, so the file alone reveals nothing (notes, payment details, etc).
      const rawKeyBase64 = await encryptionService.exportRawMasterKey();

      const bundle: BackupBundle = {
        version: BUNDLE_VERSION,
        app: "simple-manager",
        exportedAt: new Date().toISOString(),
        kdf: {
          algorithm: "PBKDF2",
          hash: "SHA256",
          iterations: this.iterations,
          salt,
        },
        key: await seal(CryptoJS.enc.Utf8.parse(rawKeyBase64), kek),
        database: await seal(CryptoJS.enc.Base64.parse(dbBase64), kek),
      };

      const exportFileName = `simple_manager_${localDateKey(new Date())}${BACKUP_EXTENSION}`;
      // @ts-ignore
      const exportPath = `${FileSystem.cacheDirectory}${exportFileName}`;

      await FileSystem.writeAsStringAsync(exportPath, JSON.stringify(bundle), {
        // @ts-ignore
        encoding: FileSystem.EncodingType.UTF8,
      });

      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert(common.attention, backup.sharingUnavailable);
        return;
      }

      await Sharing.shareAsync(exportPath, {
        mimeType: "application/json",
        dialogTitle: backup.exportTitle,
      });
    } catch (error) {
      console.error("[DatabaseBackupService] export failed:", error);
      Alert.alert(common.error, backup.exportError);
    }
  }

  /**
   * Opens a backup file and checks everything BEFORE touching the real
   * database: password, integrity and that the content really is SQLite.
   */
  private unpack(
    bundleJson: string,
    passphrase: string,
  ): { rawKeyBase64: string; dbBase64: string } {
    let bundle: BackupBundle;
    try {
      bundle = JSON.parse(bundleJson);
    } catch {
      throw new BackupError("corrupt");
    }

    if (
      !bundle ||
      bundle.app !== "simple-manager" ||
      typeof bundle.version !== "number" ||
      bundle.version < OLDEST_SUPPORTED_VERSION ||
      bundle.version > BUNDLE_VERSION
    ) {
      throw new BackupError("incompatible");
    }

    const iterations = bundle.kdf?.iterations;
    if (
      typeof bundle.kdf?.salt !== "string" ||
      !Number.isInteger(iterations) ||
      iterations < MIN_ACCEPTED_ITERATIONS ||
      iterations > MAX_ACCEPTED_ITERATIONS
    ) {
      throw new BackupError("corrupt");
    }

    const kek = this.deriveKek(passphrase, bundle.kdf.salt, iterations);
    let rawKeyBase64: string;
    let dbBase64: string;

    if (bundle.version === 3) {
      // Old format: the key is wrapped without an integrity check, so a wrong
      // password can produce junk. The 32-byte length check catches that.
      if (!bundle.encKey || typeof bundle.database !== "string") {
        throw new BackupError("corrupt");
      }
      try {
        rawKeyBase64 = CryptoJS.AES.decrypt(bundle.encKey.ciphertext, kek, {
          iv: CryptoJS.enc.Base64.parse(bundle.encKey.iv),
          mode: CryptoJS.mode.CBC,
          padding: CryptoJS.pad.Pkcs7,
        }).toString(CryptoJS.enc.Utf8);
      } catch {
        throw new BackupError("wrongPassword");
      }
      dbBase64 = bundle.database;
    } else {
      if (!bundle.key || typeof bundle.database !== "object" || !bundle.database) {
        throw new BackupError("corrupt");
      }
      try {
        rawKeyBase64 = open(bundle.key, kek).toString(CryptoJS.enc.Utf8);
        dbBase64 = open(bundle.database, kek).toString(CryptoJS.enc.Base64);
      } catch (error) {
        // The authentication check fails for a wrong password and for a damaged file alike.
        throw new BackupError(error instanceof IntegrityError ? "wrongPassword" : "corrupt");
      }
    }

    if (!rawKeyBase64 || CryptoJS.enc.Base64.parse(rawKeyBase64).sigBytes !== 32) {
      throw new BackupError("wrongPassword");
    }
    if (!dbBase64.startsWith(SQLITE_HEADER_BASE64)) {
      throw new BackupError("corrupt");
    }

    return { rawKeyBase64, dbBase64 };
  }

  /**
   * Swaps the database file for the restored one. The current database is kept
   * as a .bak copy until the new one is confirmed healthy; any failure puts the
   * old database back, and the key is only replaced as the very last step.
   */
  private async replaceDatabase(rawKeyBase64: string, dbBase64: string): Promise<void> {
    // @ts-ignore
    const dbDirectory = `${FileSystem.documentDirectory}SQLite`;
    const tempPath = `${this.dbPath}.restore`;
    const backupPath = `${this.dbPath}.bak`;
    const sidecars = [`${this.dbPath}-wal`, `${this.dbPath}-shm`];
    const remove = (path: string) => FileSystem.deleteAsync(path, { idempotent: true });

    await FileSystem.makeDirectoryAsync(dbDirectory, { intermediates: true });
    // Written first, aside: if this fails nothing has been touched.
    await FileSystem.writeAsStringAsync(tempPath, dbBase64, {
      // @ts-ignore
      encoding: FileSystem.EncodingType.Base64,
    });

    const hadDatabase = (await FileSystem.getInfoAsync(this.dbPath)).exists;
    // Rolling back is only safe once the safety copy really exists.
    let safetyCopyReady = false;
    let originalTouched = false;
    try {
      try {
        await db.execAsync("PRAGMA wal_checkpoint(FULL);");
      } catch {
        // Nothing to checkpoint if the database is not open.
      }
      closeDatabase();

      if (hadDatabase) {
        await remove(backupPath);
        await FileSystem.copyAsync({ from: this.dbPath, to: backupPath });
        safetyCopyReady = true;
      }
      originalTouched = true;
      await Promise.all(sidecars.map(remove));
      await remove(this.dbPath);
      await FileSystem.moveAsync({ from: tempPath, to: this.dbPath });

      const reopened = reinitializeDatabase();
      const row = await reopened.getFirstAsync<Record<string, string>>(
        "PRAGMA quick_check",
      );
      if (Object.values(row ?? {})[0] !== "ok") {
        throw new Error("Restored database failed the integrity check");
      }

      await encryptionService.importRawMasterKey(rawKeyBase64);
    } catch (error) {
      // Put the previous database back so the user loses nothing. If nothing
      // was touched yet, the original is still in place and needs no repair.
      closeDatabase();
      if (originalTouched && (safetyCopyReady || !hadDatabase)) {
        await Promise.all(sidecars.map(remove));
        await remove(this.dbPath);
        if (safetyCopyReady) {
          await FileSystem.moveAsync({ from: backupPath, to: this.dbPath });
        }
      }
      reinitializeDatabase();
      throw error;
    } finally {
      await remove(tempPath);
    }

    await remove(backupPath);
  }

  async importSecureBackup(
    fileUri: string,
    passphrase: string,
    language: Language,
  ): Promise<void> {
    const { backup, common } = this.t(language);

    try {
      await this.yieldToUi();
      const bundleJson = await FileSystem.readAsStringAsync(fileUri, {
        // @ts-ignore
        encoding: FileSystem.EncodingType.UTF8,
      });

      const { rawKeyBase64, dbBase64 } = this.unpack(bundleJson, passphrase);
      await this.replaceDatabase(rawKeyBase64, dbBase64);

      Alert.alert(backup.importSuccess, backup.importSuccessMsg, [
        {
          text: common.understood,
          onPress: () => {
            if (Platform.OS === "android") BackHandler.exitApp();
          },
        },
      ]);
    } catch (error) {
      if (error instanceof BackupError) {
        if (error.code === "wrongPassword") {
          Alert.alert(backup.wrongPassword, backup.wrongPasswordMsg);
        } else if (error.code === "incompatible") {
          Alert.alert(common.attention, backup.incompatibleVersion);
        } else {
          Alert.alert(common.error, backup.importError);
        }
        return;
      }
      console.error("[DatabaseBackupService] import failed:", error);
      Alert.alert(common.error, backup.importError);
    }
  }

  async pickBackupFile(language: Language): Promise<string | null> {
    const { backup } = this.t(language);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["*/*"],
        copyToCacheDirectory: true,
      });

      if (result.canceled) return null;
      const file = result.assets[0];

      if (!file.name.endsWith(BACKUP_EXTENSION)) {
        Alert.alert(backup.invalidFileTitle, backup.invalidFileMsg);
        return null;
      }

      return file.uri;
    } catch (error) {
      console.error("[DatabaseBackupService] pick failed:", error);
      return null;
    }
  }
}
