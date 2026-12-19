import { AgroDataset } from '../types/agro';
import {
  DEFAULT_EXCEL_OPTIONS,
  FIXED_LOCAL_BACKUP_FILENAME,
  generateAgroExcelWorkbook,
} from './excelExport';

const DB_NAME = 'agrocontrol_local_backup_db';
const DB_VERSION = 1;
const STORE_BACKUPS = 'backups';
const STORE_HANDLES = 'handles';
const BACKUP_KEY = 'backup_finca_latest';
const FILE_HANDLE_KEY = 'backup_finca_file_handle';

const LS_AUTO_CLOSE_ENABLED = 'agro_auto_backup_on_close_enabled';
const LS_LAST_DOWNLOADED_SIG = 'agro_auto_backup_last_downloaded_sig';
const LS_LAST_DOWNLOADED_AT = 'agro_auto_backup_last_downloaded_at';

export const AUTO_BACKUP_CHANGED_EVENT = 'agro-local-backup-changed';

export interface StoredLocalBackupMeta {
  fileName: string;
  signature: string;
  updatedAt: string;
  sizeBytes: number;
  summary: {
    farms: number;
    expenses: number;
    applications: number;
    gasoil: number;
    production: number;
    settlementItems: number;
  };
}

export interface StoredLocalBackup extends StoredLocalBackupMeta {
  buffer: ArrayBuffer;
}

export function computeDatasetSignature(dataset: AgroDataset): string {
  const payload = JSON.stringify({
    farms: dataset.farms || [],
    expenses: dataset.expenses || [],
    applications: dataset.applications || [],
    gasoil: dataset.gasoil || [],
    production: dataset.production || [],
    settlementItems: dataset.settlementItems || [],
    varietiesCatalog: dataset.varietiesCatalog || [],
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16)}_${payload.length}`;
}

export function getAutoBackupOnCloseEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(LS_AUTO_CLOSE_ENABLED);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoBackupOnCloseEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_AUTO_CLOSE_ENABLED, String(enabled));
    window.dispatchEvent(new CustomEvent(AUTO_BACKUP_CHANGED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function getLastDownloadedBackupSignature(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(LS_LAST_DOWNLOADED_SIG);
  } catch {
    return null;
  }
}

export function getLastDownloadedBackupAt(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(LS_LAST_DOWNLOADED_AT);
  } catch {
    return null;
  }
}

export function markBackupDownloadedNow(signature: string, isoTime = new Date().toISOString()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_LAST_DOWNLOADED_SIG, signature);
    window.localStorage.setItem(LS_LAST_DOWNLOADED_AT, isoTime);
    window.dispatchEvent(new CustomEvent(AUTO_BACKUP_CHANGED_EVENT));
  } catch {
    // ignore
  }
}

let pauseCloseBackupUntilMs = 0;
export function pauseCloseAutoBackupTemporarily(durationMs = 15000): void {
  pauseCloseBackupUntilMs = Date.now() + durationMs;
}
export function isCloseAutoBackupPaused(): boolean {
  return Date.now() < pauseCloseBackupUntilMs;
}

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible en este navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BACKUPS)) {
        db.createObjectStore(STORE_BACKUPS);
      }
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB.'));
  });
}

export async function saveLocalBackupToIndexedDb(entry: StoredLocalBackup): Promise<void> {
  const db = await openBackupDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BACKUPS, 'readwrite');
    tx.objectStore(STORE_BACKUPS).put(entry, BACKUP_KEY);
    tx.oncomplete = () => {
      db.close();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(AUTO_BACKUP_CHANGED_EVENT));
      }
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Error guardando backup local.'));
    };
  });
}

export async function loadLocalBackupFromIndexedDb(): Promise<StoredLocalBackup | null> {
  try {
    const db = await openBackupDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_BACKUPS, 'readonly');
      const req = tx.objectStore(STORE_BACKUPS).get(BACKUP_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredLocalBackup) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export function isDirectFileSystemSaveSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  );
}

export async function getLinkedBackupFileHandle(): Promise<FileSystemFileHandle | null> {
  if (!isDirectFileSystemSaveSupported()) return null;
  try {
    const db = await openBackupDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_HANDLES, 'readonly');
      const req = tx.objectStore(STORE_HANDLES).get(FILE_HANDLE_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as FileSystemFileHandle) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export async function linkFixedBackupFileHandle(): Promise<FileSystemFileHandle | null> {
  if (!isDirectFileSystemSaveSupported()) return null;
  pauseCloseAutoBackupTemporarily(20000);
  const picker = (
    window as unknown as {
      showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle>;
    }
  ).showSaveFilePicker;

  const handle = await picker({
    suggestedName: FIXED_LOCAL_BACKUP_FILENAME,
    types: [
      {
        description: 'Libro de Excel (.xlsx)',
        accept: {
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
        },
      },
    ],
  });

  const db = await openBackupDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_HANDLES, 'readwrite');
    tx.objectStore(STORE_HANDLES).put(handle, FILE_HANDLE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTO_BACKUP_CHANGED_EVENT));
  }
  return handle;
}

export async function unlinkFixedBackupFileHandle(): Promise<void> {
  try {
    const db = await openBackupDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      tx.objectStore(STORE_HANDLES).delete(FILE_HANDLE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTO_BACKUP_CHANGED_EVENT));
    }
  } catch {
    // ignore
  }
}

export async function writeBufferToLinkedBackupFile(buffer: ArrayBuffer): Promise<boolean> {
  const handle = await getLinkedBackupFileHandle();
  if (!handle) return false;
  try {
    const permHandle = handle as unknown as {
      queryPermission?: (desc: { mode: 'readwrite' }) => Promise<string>;
      requestPermission?: (desc: { mode: 'readwrite' }) => Promise<string>;
      createWritable: () => Promise<{
        write: (data: ArrayBuffer) => Promise<void>;
        close: () => Promise<void>;
      }>;
    };
    const perm = permHandle.queryPermission
      ? await permHandle.queryPermission({ mode: 'readwrite' })
      : 'granted';
    if (perm !== 'granted') return false;
    const writable = await permHandle.createWritable();
    await writable.write(buffer);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function buildFixedExcelBackup(
  dataset: AgroDataset,
  signature?: string
): Promise<StoredLocalBackup> {
  const now = new Date();
  const { buffer } = await generateAgroExcelWorkbook(
    dataset,
    {
      ...DEFAULT_EXCEL_OPTIONS,
      scopeFarmId: 'all',
      fixedFileName: FIXED_LOCAL_BACKUP_FILENAME,
    },
    now
  );
  return {
    fileName: FIXED_LOCAL_BACKUP_FILENAME,
    signature: signature || computeDatasetSignature(dataset),
    updatedAt: now.toISOString(),
    sizeBytes: buffer.byteLength,
    buffer,
    summary: {
      farms: dataset.farms.length,
      expenses: dataset.expenses.length,
      applications: dataset.applications.length,
      gasoil: dataset.gasoil.length,
      production: dataset.production.length,
      settlementItems: dataset.settlementItems.length,
    },
  };
}
