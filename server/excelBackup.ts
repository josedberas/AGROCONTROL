import fs from 'node:fs';
import path from 'node:path';
import type {
  AgroDataset,
  ExcelBackupFileMeta,
  ExcelBackupScheduleConfig,
  ExcelBackupScheduleFrequency,
} from '../src/types/agro.ts';
import {
  buildFullExportPayload,
  getSystemMeta,
  setSystemMeta,
} from '../src/db/agroRepo.ts';

const EXCEL_BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backups', 'excel');
const MANIFEST_FILE = path.join(EXCEL_BACKUP_DIR, 'manifest.json');
const SCHEDULE_META_KEY = 'excel_auto_backup_config';

function ensureExcelBackupDir() {
  if (!fs.existsSync(EXCEL_BACKUP_DIR)) {
    fs.mkdirSync(EXCEL_BACKUP_DIR, { recursive: true });
  }
}

interface StoredScheduleState {
  frequency: ExcelBackupScheduleFrequency;
  hour: number;
  retentionCount: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

const DEFAULT_SCHEDULE_STATE: StoredScheduleState = {
  frequency: 'disabled',
  hour: 2,
  retentionCount: 20,
  lastRunAt: null,
  nextRunAt: null,
};

function computeNextRunAt(
  frequency: ExcelBackupScheduleFrequency,
  hour: number,
  fromDate = new Date()
): string | null {
  if (frequency === 'disabled') return null;
  const safeHour = Math.max(0, Math.min(23, Math.round(hour)));
  const candidate = new Date(fromDate);
  candidate.setMinutes(0, 0, 0);
  candidate.setHours(safeHour);

  if (frequency === 'daily') {
    if (candidate.getTime() <= fromDate.getTime()) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate.toISOString();
  }

  // Weekly: next scheduled slot 7 days ahead if today's slot passed
  if (candidate.getTime() <= fromDate.getTime()) {
    candidate.setDate(candidate.getDate() + 7);
  }
  return candidate.toISOString();
}

async function readScheduleState(): Promise<StoredScheduleState> {
  try {
    const rawValue = await getSystemMeta(SCHEDULE_META_KEY);
    if (!rawValue) return { ...DEFAULT_SCHEDULE_STATE };
    const parsed = JSON.parse(rawValue);
    const freq: ExcelBackupScheduleFrequency =
      parsed.frequency === 'daily' || parsed.frequency === 'weekly'
        ? parsed.frequency
        : 'disabled';
    const hour = Math.max(
      0,
      Math.min(23, Number.isFinite(Number(parsed.hour)) ? Math.round(Number(parsed.hour)) : 2)
    );
    const retentionCount = Math.max(
      5,
      Math.min(
        60,
        Number.isFinite(Number(parsed.retentionCount))
          ? Math.round(Number(parsed.retentionCount))
          : 20
      )
    );
    return {
      frequency: freq,
      hour,
      retentionCount,
      lastRunAt: typeof parsed.lastRunAt === 'string' ? parsed.lastRunAt : null,
      nextRunAt: typeof parsed.nextRunAt === 'string' ? parsed.nextRunAt : null,
    };
  } catch {
    return { ...DEFAULT_SCHEDULE_STATE };
  }
}

async function writeScheduleState(state: StoredScheduleState): Promise<void> {
  await setSystemMeta(SCHEDULE_META_KEY, JSON.stringify(state));
}

function readManifestMap(): Record<string, Partial<ExcelBackupFileMeta>> {
  ensureExcelBackupDir();
  if (!fs.existsSync(MANIFEST_FILE)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeManifestMap(map: Record<string, Partial<ExcelBackupFileMeta>>) {
  ensureExcelBackupDir();
  const tmp = `${MANIFEST_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(map, null, 2), 'utf8');
  fs.renameSync(tmp, MANIFEST_FILE);
}

export function listExcelBackupHistory(): ExcelBackupFileMeta[] {
  ensureExcelBackupDir();
  const manifest = readManifestMap();
  const files = fs
    .readdirSync(EXCEL_BACKUP_DIR)
    .filter((f) => f.toLowerCase().endsWith('.xlsx'));

  const items: ExcelBackupFileMeta[] = [];
  for (const fileName of files) {
    const resolved = path.resolve(EXCEL_BACKUP_DIR, fileName);
    if (!resolved.startsWith(EXCEL_BACKUP_DIR + path.sep)) continue;
    try {
      const stat = fs.statSync(resolved);
      const meta = manifest[fileName] || {};
      items.push({
        fileName,
        createdAt: meta.createdAt || stat.mtime.toISOString(),
        sizeBytes: stat.size,
        trigger:
          meta.trigger === 'auto_daily' || meta.trigger === 'auto_weekly'
            ? meta.trigger
            : 'manual',
        farmsCount: meta.farmsCount,
        recordsCount: meta.recordsCount,
      });
    } catch {
      // skip unreadable file
    }
  }

  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return items;
}

export async function getExcelBackupStatus(): Promise<ExcelBackupScheduleConfig> {
  const state = await readScheduleState();
  return {
    frequency: state.frequency,
    hour: state.hour,
    retentionCount: state.retentionCount,
    lastRunAt: state.lastRunAt,
    nextRunAt: state.nextRunAt,
    history: listExcelBackupHistory(),
  };
}

export async function updateExcelBackupSchedule(input: {
  frequency?: ExcelBackupScheduleFrequency;
  hour?: number;
  retentionCount?: number;
}): Promise<ExcelBackupScheduleConfig> {
  const current = await readScheduleState();
  const frequency: ExcelBackupScheduleFrequency =
    input.frequency === 'daily' ||
    input.frequency === 'weekly' ||
    input.frequency === 'disabled'
      ? input.frequency
      : current.frequency;
  const hour =
    input.hour !== undefined && Number.isFinite(Number(input.hour))
      ? Math.max(0, Math.min(23, Math.round(Number(input.hour))))
      : current.hour;
  const retentionCount =
    input.retentionCount !== undefined && Number.isFinite(Number(input.retentionCount))
      ? Math.max(5, Math.min(60, Math.round(Number(input.retentionCount))))
      : current.retentionCount;

  const nextRunAt = computeNextRunAt(frequency, hour, new Date());
  const nextState: StoredScheduleState = {
    frequency,
    hour,
    retentionCount,
    lastRunAt: current.lastRunAt,
    nextRunAt,
  };
  await writeScheduleState(nextState);
  return await getExcelBackupStatus();
}

export function resolveSafeExcelBackupPath(rawFileName: string): string | null {
  ensureExcelBackupDir();
  const base = path.basename(String(rawFileName || '').trim());
  if (!base || !/^[A-Za-z0-9_.\-()]+\.xlsx$/i.test(base)) {
    return null;
  }
  const resolved = path.resolve(EXCEL_BACKUP_DIR, base);
  if (!resolved.startsWith(EXCEL_BACKUP_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}

let backupGenerationInFlight = false;

export async function generateAndSaveServerExcelBackup(
  trigger: 'manual' | 'auto_daily' | 'auto_weekly' = 'manual'
): Promise<{ file: ExcelBackupFileMeta; status: ExcelBackupScheduleConfig }> {
  if (backupGenerationInFlight) {
    throw new Error('Ya hay un respaldo Excel generándose en este momento.');
  }
  backupGenerationInFlight = true;
  try {
    ensureExcelBackupDir();
    const payload = await buildFullExportPayload();
    const dataset: AgroDataset = {
      farms: payload.farms,
      expenses: payload.expenses,
      applications: payload.applications,
      gasoil: payload.gasoil,
      production: payload.production,
      settlementItems: payload.settlementItems,
      varietiesCatalog: payload.varietiesCatalog,
    };

    const { DEFAULT_EXCEL_OPTIONS, generateAgroExcelWorkbook } = await import(
      '../src/utils/excelExport.ts'
    );

    const now = new Date();
    const { buffer, fileName: baseName } = await generateAgroExcelWorkbook(
      dataset,
      DEFAULT_EXCEL_OPTIONS,
      now
    );

    // Guarantee unique filename so previous backups are never overwritten
    let finalFileName = baseName;
    let suffixCounter = 2;
    while (fs.existsSync(path.join(EXCEL_BACKUP_DIR, finalFileName))) {
      finalFileName = baseName.replace(/\.xlsx$/i, `_v${suffixCounter}.xlsx`);
      suffixCounter += 1;
    }

    const targetPath = path.resolve(EXCEL_BACKUP_DIR, finalFileName);
    if (!targetPath.startsWith(EXCEL_BACKUP_DIR + path.sep)) {
      throw new Error('Ruta de respaldo inválida.');
    }
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(buffer));
    fs.renameSync(tmpPath, targetPath);

    const stat = fs.statSync(targetPath);
    const recordsCount =
      dataset.expenses.length +
      dataset.applications.length +
      dataset.gasoil.length +
      dataset.production.length +
      dataset.settlementItems.length;

    const meta: ExcelBackupFileMeta = {
      fileName: finalFileName,
      createdAt: now.toISOString(),
      sizeBytes: stat.size,
      trigger,
      farmsCount: dataset.farms.length,
      recordsCount,
    };

    const manifest = readManifestMap();
    manifest[finalFileName] = meta;

    // Retention cleanup of oldest .xlsx backups beyond configured retentionCount
    const state = await readScheduleState();
    const allHistory = listExcelBackupHistory();
    const sortedWithNew = [
      meta,
      ...allHistory.filter((item) => item.fileName !== finalFileName),
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    for (const oldItem of sortedWithNew.slice(state.retentionCount)) {
      const oldPath = resolveSafeExcelBackupPath(oldItem.fileName);
      if (oldPath) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // ignore
        }
      }
      delete manifest[oldItem.fileName];
    }
    writeManifestMap(manifest);

    if (trigger !== 'manual') {
      await writeScheduleState({
        ...state,
        lastRunAt: now.toISOString(),
        nextRunAt: computeNextRunAt(state.frequency, state.hour, now),
      });
    } else if (!state.lastRunAt) {
      await writeScheduleState({
        ...state,
        lastRunAt: now.toISOString(),
      });
    }

    return {
      file: meta,
      status: await getExcelBackupStatus(),
    };
  } finally {
    backupGenerationInFlight = false;
  }
}

export async function checkAndRunScheduledExcelBackup() {
  try {
    const state = await readScheduleState();
    if (state.frequency === 'disabled') return;
    const now = new Date();
    if (!state.nextRunAt) {
      await writeScheduleState({
        ...state,
        nextRunAt: computeNextRunAt(state.frequency, state.hour, now),
      });
      return;
    }
    const dueMs = new Date(state.nextRunAt).getTime();
    if (!Number.isFinite(dueMs) || now.getTime() >= dueMs) {
      const trigger =
        state.frequency === 'weekly' ? 'auto_weekly' : 'auto_daily';
      await generateAndSaveServerExcelBackup(trigger);
    }
  } catch (err) {
    console.error('Scheduled Excel backup error:', err);
  }
}
