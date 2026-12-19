import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  applications,
  dailyLogMessages,
  dailyLogs,
  encargadoInvites,
  expenses,
  farms,
  gasoilLogs,
  productionLogs,
  pumpFuelAlerts,
  pumpSessions,
  pumpTankLogs,
  riceVarieties,
  settlementItems,
  systemMeta,
  users,
  weatherNotifications,
} from './schema.ts';
import type { AppUser } from './users.ts';
import type {
  ActivityReminder,
  ActivityReminderNotification,
  ActivityReminderStatus,
  AiAssistantChatMessage,
  AgroDataset,
  ApplicationRecord,
  CropKnowledgeItem,
  CropKnowledgeTopic,
  DailyLogConvertedItem,
  DailyLogMessage,
  DailyLogRecord,
  Expense,
  Farm,
  FarmPlot,
  FinancingCategoryRule,
  FinancingConfig,
  FinancingExpenseOverride,
  FinancingFarmSetting,
  GasoilRecord,
  IssuedReceiptRecord,
  ProductionRecord,
  PumpFuelAlertRecord,
  PumpFuelAlertType,
  PumpFuelAuditSummary,
  PumpSessionRecord,
  PumpTankEventType,
  PumpTankLogRecord,
  PumpTankYieldVerdict,
  ReceiptFormatTemplate,
  ReceiptVoucherData,
  ReminderActivityType,
  ReminderNotificationTriggerKind,
  ReminderRepeatFrequency,
  ReminderScheduleMode,
  ReminderTimeUnit,
  RiceVariety,
  SettlementItem,
  SettlementItemType,
  StageActivityRule,
  StageDuplicateCheckResult,
  StageDuplicateMatch,
  StageRuleMode,
  UserRole,
} from '../types/agro.ts';
import {
  BUILT_IN_GOSEN_TEMPLATE,
  BUILT_IN_GOSEN_TEMPLATE_ID,
} from '../utils/receiptTemplates.ts';
import {
  DEFAULT_FINANCING_CONFIG,
  ISEKI_DEFAULT_GALLONS_PER_HOUR,
  ISEKI_PUMP_BRAND,
  ISEKI_REF_GALLONS,
  ISEKI_REF_HOURS,
  evaluateTankPerformance,
} from '../utils/agroCalculations.ts';
import {
  addRepeatInterval,
  addTimeUnit,
  computeReminderTimestamps,
  formatReminderDateTime,
  formatReminderUnitLabel,
  getActivityTypeLabel,
} from '../utils/reminderSchedule.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const LATEST_AUTO_BACKUP_FILE = 'respaldo_nube_automatico.json';

function ensureBackupDir() {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
}

export function canAccessFarmRecord(user: AppUser, fincaId: string): boolean {
  if (user.role === 'admin') return true;
  if (!user.assignedFarmIds || user.assignedFarmIds.length === 0) return true;
  return user.assignedFarmIds.includes(fincaId);
}

export function parseOptionalCoordinate(
  val: unknown,
  min: number,
  max: number
): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Number(num.toFixed(6));
}

export function mapFarmRow(r: typeof farms.$inferSelect): Farm {
  return {
    id: r.id,
    nombre: r.nombre,
    propietario: r.propietario,
    encargado: r.encargado,
    direccion: r.direccion,
    telefono: r.telefono,
    areaTotalTareas: Number(r.areaTotalTareas) || 0,
    campos: Array.isArray(r.campos) ? r.campos : [],
    variedades: Array.isArray(r.variedades) ? r.variedades : [],
    etapaActual: r.etapaActual,
    fechaSiembra: r.fechaSiembra,
    fechaEstCosecha: r.fechaEstCosecha,
    porcentajeEncargado: Number(r.porcentajeEncargado) || 0,
    latitud: r.latitud !== null && r.latitud !== undefined ? Number(r.latitud) : null,
    longitud: r.longitud !== null && r.longitud !== undefined ? Number(r.longitud) : null,
    usesPump: Boolean(r.usesPump),
    pumpGallonsPerHour: Number(r.pumpGallonsPerHour) || ISEKI_DEFAULT_GALLONS_PER_HOUR,
    pumpAuditResetAt: r.pumpAuditResetAt || null,
    notas: r.notas,
    createdAt: r.createdAt,
  };
}

export function mapVarietyRow(r: typeof riceVarieties.$inferSelect): RiceVariety {
  return {
    id: r.id,
    nombre: r.nombre,
    cicloDias: Number(r.cicloDias) || 0,
    notas: r.notas || '',
    createdAt: r.createdAt,
  };
}

export function mapExpenseRow(r: typeof expenses.$inferSelect): Expense {
  return {
    id: r.id,
    fecha: r.fecha,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    campo: r.campo,
    etapa: r.etapa,
    variedad: r.variedad,
    actividad: r.actividad,
    categoria: r.categoria,
    descripcion: r.descripcion,
    proveedor: r.proveedor,
    cantidad: Number(r.cantidad) || 0,
    unidad: r.unidad,
    precioUnitario: Number(r.precioUnitario) || 0,
    importe: Number(r.importe) || 0,
    numeroFactura: r.numeroFactura,
    observaciones: r.observaciones,
    sourceMethod: (r.sourceMethod as Expense['sourceMethod']) || 'manual',
    receiptImageData: r.receiptImageData || null,
    applicationId: r.applicationId || null,
    gasoilId: r.gasoilId || null,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
  };
}

export function mapApplicationRow(
  r: typeof applications.$inferSelect
): ApplicationRecord {
  return {
    id: r.id,
    fecha: r.fecha,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    campo: r.campo,
    etapa: r.etapa,
    variedad: r.variedad,
    productoComercial: r.productoComercial,
    ingredienteActivo: r.ingredienteActivo,
    categoriaProducto: r.categoriaProducto,
    dosis: Number(r.dosis) || 0,
    unidadDosis: r.unidadDosis,
    cantidadProducto: Number(r.cantidadProducto) || 0,
    unidadProducto: r.unidadProducto,
    precioUnitarioProducto: Number(r.precioUnitarioProducto) || 0,
    costoProducto: Number(r.costoProducto) || 0,
    areaTratada: Number(r.areaTratada) || 0,
    volumenAgua: Number(r.volumenAgua) || 0,
    equipoUtilizado: r.equipoUtilizado,
    tarifaServicioPorTarea: Number(r.tarifaServicioPorTarea) || 0,
    costoServicio: Number(r.costoServicio) || 0,
    costoTotal: Number(r.costoTotal) || 0,
    observaciones: r.observaciones,
    sourceMethod: (r.sourceMethod as ApplicationRecord['sourceMethod']) || 'manual',
    productExpenseId: r.productExpenseId || null,
    serviceExpenseId: r.serviceExpenseId || null,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
  };
}

export function mapGasoilRow(r: typeof gasoilLogs.$inferSelect): GasoilRecord {
  return {
    id: r.id,
    fecha: r.fecha,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    campo: r.campo,
    etapa: r.etapa,
    equipo: r.equipo,
    horometroInicial: Number(r.horometroInicial) || 0,
    horometroFinal: Number(r.horometroFinal) || 0,
    horasTrabajadas: Number(r.horasTrabajadas) || 0,
    galonesConsumidos: Number(r.galonesConsumidos) || 0,
    precioPorGalon: Number(r.precioPorGalon) || 0,
    costoTotal: Number(r.costoTotal) || 0,
    consumoPorHora: Number(r.consumoPorHora) || 0,
    areaTareas: Number(r.areaTareas) || 0,
    costoPorTarea: Number(r.costoPorTarea) || 0,
    actividad: r.actividad,
    descontableEncargado: Boolean(r.descontableEncargado),
    observaciones: r.observaciones,
    sourceMethod: (r.sourceMethod as GasoilRecord['sourceMethod']) || 'manual',
    expenseId: r.expenseId || null,
    settlementItemId: r.settlementItemId || null,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
  };
}

export function mapProductionRow(
  r: typeof productionLogs.$inferSelect
): ProductionRecord {
  return {
    id: r.id,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    campo: r.campo,
    etapa: r.etapa,
    variedad: r.variedad,
    fechaCosecha: r.fechaCosecha,
    areaCosechada: Number(r.areaCosechada) || 0,
    quintalesProducidos: Number(r.quintalesProducidos) || 0,
    precioPorQuintal: Number(r.precioPorQuintal) || 0,
    ingresoBruto: Number(r.ingresoBruto) || 0,
    entregasFactoria: Number(r.entregasFactoria) || 0,
    montoRecuperado: Number(r.montoRecuperado) || 0,
    clienteFactoria: r.clienteFactoria,
    numeroConduce: r.numeroConduce,
    observaciones: r.observaciones,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
  };
}

export function mapSettlementRow(
  r: typeof settlementItems.$inferSelect
): SettlementItem {
  return {
    id: r.id,
    fecha: r.fecha,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    etapa: r.etapa,
    tipo: r.tipo as SettlementItemType,
    descripcion: r.descripcion,
    monto: Number(r.monto) || 0,
    referenciaId: r.referenciaId || null,
    observaciones: r.observaciones,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
  };
}

export async function getSystemMeta(key: string): Promise<string | null> {
  try {
    const rows = await db
      .select()
      .from(systemMeta)
      .where(eq(systemMeta.key, key))
      .limit(1);
    return rows[0]?.value ?? null;
  } catch (error) {
    console.error('Database query failed (getSystemMeta):', error);
    throw new Error('Error al leer la configuración del sistema.', { cause: error });
  }
}

export async function setSystemMeta(key: string, value: string): Promise<void> {
  try {
    await db
      .insert(systemMeta)
      .values({ key, value })
      .onConflictDoUpdate({
        target: systemMeta.key,
        set: { value },
      });
  } catch (error) {
    console.error('Database write failed (setSystemMeta):', error);
    throw new Error('Error al guardar la configuración del sistema.', { cause: error });
  }
}

const FINANCING_CONFIG_META_KEY = 'financing_interest_config_v1';

function sanitizeRatePct(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(100, Math.round(n * 1000) / 1000);
}

export function normalizeFinancingConfig(raw: any): FinancingConfig {
  const base: FinancingConfig = {
    enabled: Boolean(raw?.enabled ?? DEFAULT_FINANCING_CONFIG.enabled),
    defaultRatePct: sanitizeRatePct(
      raw?.defaultRatePct,
      DEFAULT_FINANCING_CONFIG.defaultRatePct
    ),
    farmSettings: {},
    categoryRules: {},
    expenseOverrides: {},
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  };

  if (raw?.farmSettings && typeof raw.farmSettings === 'object') {
    for (const [farmId, s] of Object.entries(
      raw.farmSettings as Record<string, any>
    )) {
      if (!farmId || !s || typeof s !== 'object') continue;
      const enabledVal =
        s.enabled === true ? true : s.enabled === false ? false : null;
      const rateVal =
        s.ratePct !== null && s.ratePct !== undefined && s.ratePct !== ''
          ? sanitizeRatePct(s.ratePct, base.defaultRatePct)
          : null;
      if (enabledVal !== null || rateVal !== null) {
        const entry: FinancingFarmSetting = {
          enabled: enabledVal,
          ratePct: rateVal,
        };
        base.farmSettings[farmId] = entry;
      }
    }
  }

  if (raw?.categoryRules && typeof raw.categoryRules === 'object') {
    for (const [cat, r] of Object.entries(
      raw.categoryRules as Record<string, any>
    )) {
      if (!cat || !r || typeof r !== 'object') continue;
      const exempt = Boolean(r.exempt);
      const ratePct =
        !exempt && r.ratePct !== null && r.ratePct !== undefined && r.ratePct !== ''
          ? sanitizeRatePct(r.ratePct, 0)
          : null;
      if (exempt || ratePct !== null) {
        const entry: FinancingCategoryRule = {
          exempt,
          ratePct,
          updatedAt:
            typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
        };
        base.categoryRules[cat] = entry;
      }
    }
  }

  if (raw?.expenseOverrides && typeof raw.expenseOverrides === 'object') {
    for (const [expId, o] of Object.entries(
      raw.expenseOverrides as Record<string, any>
    )) {
      if (!expId || !o || typeof o !== 'object') continue;
      const mode =
        o.mode === 'exempt' || o.mode === 'custom_rate' ? o.mode : null;
      if (!mode) continue;
      const ratePct =
        mode === 'custom_rate' &&
        o.ratePct !== null &&
        o.ratePct !== undefined &&
        o.ratePct !== ''
          ? sanitizeRatePct(o.ratePct, 0)
          : null;
      if (mode === 'custom_rate' && ratePct === null) continue;
      const entry: FinancingExpenseOverride = {
        mode,
        ratePct: mode === 'exempt' ? 0 : ratePct,
        reason: typeof o.reason === 'string' ? o.reason.trim().slice(0, 140) : '',
        updatedAt:
          typeof o.updatedAt === 'string' ? o.updatedAt : new Date().toISOString(),
      };
      base.expenseOverrides[expId] = entry;
    }
  }

  return base;
}

export async function getFinancingConfig(): Promise<FinancingConfig> {
  try {
    const raw = await getSystemMeta(FINANCING_CONFIG_META_KEY);
    if (!raw) return { ...DEFAULT_FINANCING_CONFIG, farmSettings: {}, categoryRules: {}, expenseOverrides: {} };
    return normalizeFinancingConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_FINANCING_CONFIG, farmSettings: {}, categoryRules: {}, expenseOverrides: {} };
  }
}

export async function saveFinancingConfig(
  next: Partial<FinancingConfig>
): Promise<FinancingConfig> {
  const current = await getFinancingConfig();
  const merged = normalizeFinancingConfig({
    ...current,
    ...next,
    farmSettings: next.farmSettings !== undefined ? next.farmSettings : current.farmSettings,
    categoryRules: next.categoryRules !== undefined ? next.categoryRules : current.categoryRules,
    expenseOverrides:
      next.expenseOverrides !== undefined ? next.expenseOverrides : current.expenseOverrides,
    updatedAt: new Date().toISOString(),
  });
  await setSystemMeta(FINANCING_CONFIG_META_KEY, JSON.stringify(merged));
  return merged;
}

export async function upsertFinancingExpenseOverride(
  expenseId: string,
  override: {
    mode: 'inherit' | 'exempt' | 'custom_rate';
    ratePct?: number | null;
    reason?: string;
  }
): Promise<FinancingConfig> {
  const current = await getFinancingConfig();
  const nextOverrides = { ...current.expenseOverrides };
  if (override.mode === 'inherit') {
    delete nextOverrides[expenseId];
  } else if (override.mode === 'exempt') {
    nextOverrides[expenseId] = {
      mode: 'exempt',
      ratePct: 0,
      reason: String(override.reason || '').trim().slice(0, 140),
      updatedAt: new Date().toISOString(),
    };
  } else {
    nextOverrides[expenseId] = {
      mode: 'custom_rate',
      ratePct: sanitizeRatePct(override.ratePct, current.defaultRatePct),
      reason: String(override.reason || '').trim().slice(0, 140),
      updatedAt: new Date().toISOString(),
    };
  }
  return saveFinancingConfig({ expenseOverrides: nextOverrides });
}

export async function ensureStarterFarmsIfEmpty(): Promise<void> {
  try {
    const existingFarms = await db.select({ id: farms.id }).from(farms).limit(1);
    if (existingFarms.length > 0) return;

    const initializedMeta = await db
      .select({ value: systemMeta.value })
      .from(systemMeta)
      .where(eq(systemMeta.key, 'starter_initialized'))
      .limit(1);
    if (initializedMeta[0]?.value === '1') return;

    await db.transaction(async (tx) => {
      const checkAgain = await tx.select({ id: farms.id }).from(farms).limit(1);
      if (checkAgain.length === 0) {
        const baseMs = Date.now();
        for (let i = 1; i <= 3; i++) {
          await tx
            .insert(farms)
            .values({
              id: `finca-campo-${i}`,
              nombre: '',
              propietario: '',
              encargado: '',
              direccion: '',
              telefono: '',
              areaTotalTareas: 0,
              campos: [],
              variedades: [],
              etapaActual: '',
              fechaSiembra: '',
              fechaEstCosecha: '',
              porcentajeEncargado: 0,
              latitud: null,
              longitud: null,
              usesPump: false,
              pumpGallonsPerHour: ISEKI_DEFAULT_GALLONS_PER_HOUR,
              notas: '',
              createdAt: new Date(baseMs + i).toISOString(),
            })
            .onConflictDoNothing();
        }
      }
      await tx
        .insert(systemMeta)
        .values({ key: 'demo_dismissed', value: '1' })
        .onConflictDoUpdate({ target: systemMeta.key, set: { value: '1' } });
      await tx
        .insert(systemMeta)
        .values({ key: 'starter_initialized', value: '1' })
        .onConflictDoUpdate({ target: systemMeta.key, set: { value: '1' } });
    });
  } catch (error) {
    console.error('Database initialization failed (ensureStarterFarmsIfEmpty):', error);
    throw new Error('Error al inicializar fincas iniciales.', { cause: error });
  }
}

export async function getDatasetForUser(user: AppUser): Promise<AgroDataset> {
  try {
    await ensureStarterFarmsIfEmpty();

    const allFarmRows = await db
      .select()
      .from(farms)
      .orderBy(asc(farms.createdAt));

    const userFarms = allFarmRows
      .filter((f) => canAccessFarmRecord(user, f.id))
      .map(mapFarmRow);

    const allowedIds = userFarms.map((f) => f.id);

    const varietiesRowsOnly = async () =>
      db.select().from(riceVarieties).orderBy(asc(riceVarieties.nombre));

    if (user.role === 'encargado_bitacora') {
      const varietyRows = await varietiesRowsOnly();
      const scrubbedFarms: Farm[] = userFarms.map((f) => ({
        ...f,
        porcentajeEncargado: 0,
        notas: '',
      }));
      return {
        farms: scrubbedFarms,
        expenses: [],
        applications: [],
        gasoil: [],
        production: [],
        settlementItems: [],
        varietiesCatalog: varietyRows.map(mapVarietyRow),
      };
    }

    if (allowedIds.length === 0) {
      const varietyRows = await varietiesRowsOnly();
      return {
        farms: [],
        expenses: [],
        applications: [],
        gasoil: [],
        production: [],
        settlementItems: [],
        varietiesCatalog: varietyRows.map(mapVarietyRow),
        financingConfig: await getFinancingConfig(),
      };
    }

    const [
      expenseRows,
      applicationRows,
      gasoilRows,
      productionRows,
      settlementRows,
      varietyRows,
      financingConfig,
    ] = await Promise.all([
      db
        .select()
        .from(expenses)
        .where(inArray(expenses.fincaId, allowedIds))
        .orderBy(desc(expenses.fecha), desc(expenses.createdAt)),
      db
        .select()
        .from(applications)
        .where(inArray(applications.fincaId, allowedIds))
        .orderBy(desc(applications.fecha), desc(applications.createdAt)),
      db
        .select()
        .from(gasoilLogs)
        .where(inArray(gasoilLogs.fincaId, allowedIds))
        .orderBy(desc(gasoilLogs.fecha), desc(gasoilLogs.createdAt)),
      db
        .select()
        .from(productionLogs)
        .where(inArray(productionLogs.fincaId, allowedIds))
        .orderBy(desc(productionLogs.fechaCosecha), desc(productionLogs.createdAt)),
      db
        .select()
        .from(settlementItems)
        .where(inArray(settlementItems.fincaId, allowedIds))
        .orderBy(desc(settlementItems.fecha), desc(settlementItems.createdAt)),
      varietiesRowsOnly(),
      getFinancingConfig(),
    ]);

    return {
      farms: userFarms,
      expenses: expenseRows.map(mapExpenseRow),
      applications: applicationRows.map(mapApplicationRow),
      gasoil: gasoilRows.map(mapGasoilRow),
      production: productionRows.map(mapProductionRow),
      settlementItems: settlementRows.map(mapSettlementRow),
      varietiesCatalog: varietyRows.map(mapVarietyRow),
      financingConfig,
    };
  } catch (error) {
    console.error('Database query failed (getDatasetForUser):', error);
    throw new Error('No se pudieron cargar los datos de las fincas.', { cause: error });
  }
}

export async function listFarms(): Promise<Farm[]> {
  try {
    const rows = await db.select().from(farms).orderBy(asc(farms.createdAt));
    return rows.map(mapFarmRow);
  } catch (error) {
    console.error('Database query failed (listFarms):', error);
    throw new Error('Error al consultar fincas.', { cause: error });
  }
}

export async function getFarmById(id: string): Promise<Farm | null> {
  try {
    const rows = await db.select().from(farms).where(eq(farms.id, id)).limit(1);
    return rows[0] ? mapFarmRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getFarmById):', error);
    throw new Error('Error al consultar la finca.', { cause: error });
  }
}

export async function listVarieties(): Promise<RiceVariety[]> {
  try {
    const rows = await db
      .select()
      .from(riceVarieties)
      .orderBy(asc(riceVarieties.nombre));
    return rows.map(mapVarietyRow);
  } catch (error) {
    console.error('Database query failed (listVarieties):', error);
    throw new Error('Error al consultar el catálogo de variedades.', { cause: error });
  }
}

export async function getVarietyById(id: string): Promise<RiceVariety | null> {
  try {
    const rows = await db
      .select()
      .from(riceVarieties)
      .where(eq(riceVarieties.id, id))
      .limit(1);
    return rows[0] ? mapVarietyRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getVarietyById):', error);
    throw new Error('Error al consultar la variedad.', { cause: error });
  }
}

export async function createVarietyRecord(input: {
  id: string;
  nombre: string;
  cicloDias: number;
  notas: string;
  createdAt: string;
}): Promise<RiceVariety> {
  try {
    const inserted = await db.insert(riceVarieties).values(input).returning();
    return mapVarietyRow(inserted[0]);
  } catch (error) {
    console.error('Database insert failed (createVarietyRecord):', error);
    throw new Error('Error al guardar la variedad.', { cause: error });
  }
}

export async function updateVarietyRecord(
  id: string,
  input: { nombre: string; cicloDias: number; notas: string }
): Promise<RiceVariety | null> {
  try {
    const updated = await db
      .update(riceVarieties)
      .set(input)
      .where(eq(riceVarieties.id, id))
      .returning();
    return updated[0] ? mapVarietyRow(updated[0]) : null;
  } catch (error) {
    console.error('Database update failed (updateVarietyRecord):', error);
    throw new Error('Error al actualizar la variedad.', { cause: error });
  }
}

export async function deleteVarietyRecord(id: string): Promise<void> {
  try {
    await db.delete(riceVarieties).where(eq(riceVarieties.id, id));
  } catch (error) {
    console.error('Database delete failed (deleteVarietyRecord):', error);
    throw new Error('Error al eliminar la variedad.', { cause: error });
  }
}

export async function createFarmRecord(
  input: typeof farms.$inferInsert
): Promise<Farm> {
  try {
    const inserted = await db.insert(farms).values(input).returning();
    return mapFarmRow(inserted[0]);
  } catch (error) {
    console.error('Database insert failed (createFarmRecord):', error);
    throw new Error('Error al crear la finca.', { cause: error });
  }
}

export async function updateFarmRecord(
  id: string,
  oldName: string,
  input: Partial<typeof farms.$inferInsert>
): Promise<Farm | null> {
  try {
    return await db.transaction(async (tx) => {
      const updated = await tx
        .update(farms)
        .set(input)
        .where(eq(farms.id, id))
        .returning();
      if (!updated[0]) return null;

      const newName = input.nombre;
      if (newName !== undefined && newName !== oldName) {
        await tx
          .update(expenses)
          .set({ fincaNombre: newName })
          .where(eq(expenses.fincaId, id));
        await tx
          .update(applications)
          .set({ fincaNombre: newName })
          .where(eq(applications.fincaId, id));
        await tx
          .update(gasoilLogs)
          .set({ fincaNombre: newName })
          .where(eq(gasoilLogs.fincaId, id));
        await tx
          .update(productionLogs)
          .set({ fincaNombre: newName })
          .where(eq(productionLogs.fincaId, id));
        await tx
          .update(settlementItems)
          .set({ fincaNombre: newName })
          .where(eq(settlementItems.fincaId, id));
        await tx
          .update(dailyLogs)
          .set({ fincaNombre: newName })
          .where(eq(dailyLogs.fincaId, id));
        await tx
          .update(pumpSessions)
          .set({ fincaNombre: newName })
          .where(eq(pumpSessions.fincaId, id));
        await tx
          .update(pumpFuelAlerts)
          .set({ fincaNombre: newName })
          .where(eq(pumpFuelAlerts.fincaId, id));
      }
      return mapFarmRow(updated[0]);
    });
  } catch (error) {
    console.error('Database update failed (updateFarmRecord):', error);
    throw new Error('Error al actualizar la finca.', { cause: error });
  }
}

export async function deleteFarmRecord(id: string): Promise<void> {
  try {
    await db.delete(farms).where(eq(farms.id, id));
  } catch (error) {
    console.error('Database delete failed (deleteFarmRecord):', error);
    throw new Error('Error al eliminar la finca.', { cause: error });
  }
}

export async function convertFarmToPlotRecord(
  sourceFarmId: string,
  targetParentFarmId: string,
  customPlotName?: string
): Promise<Farm> {
  if (!sourceFarmId || !targetParentFarmId || sourceFarmId === targetParentFarmId) {
    throw new Error('Debes seleccionar dos fincas distintas para mover el campo.');
  }
  try {
    return await db.transaction(async (tx) => {
      const sourceRows = await tx
        .select()
        .from(farms)
        .where(eq(farms.id, sourceFarmId))
        .limit(1);
      const targetRows = await tx
        .select()
        .from(farms)
        .where(eq(farms.id, targetParentFarmId))
        .limit(1);

      if (!sourceRows[0]) {
        throw new Error('La pestaña de origen no existe.');
      }
      if (!targetRows[0]) {
        throw new Error('La finca de destino no existe.');
      }

      const source = mapFarmRow(sourceRows[0]);
      const target = mapFarmRow(targetRows[0]);
      const targetName = target.nombre || 'Finca';
      const fallbackPlotName =
        String(customPlotName || '').trim() ||
        source.nombre.trim() ||
        `Campo ${target.campos.length + 1}`;

      const plotsToAdd: FarmPlot[] =
        source.campos.length > 0
          ? source.campos.map((c, idx) => ({
              id: c.id || `c-${Date.now()}-${idx}`,
              nombre: String(c.nombre || '').trim() || `${fallbackPlotName} ${idx + 1}`,
              areaTareas: Number(c.areaTareas) || 0,
              variedad: c.variedad || source.variedades[0] || target.variedades[0] || '',
              etapa: c.etapa || source.etapaActual || target.etapaActual || '',
            }))
          : [
              {
                id: `c-${Date.now()}-${crypto.randomUUID().slice(0, 4)}`,
                nombre: fallbackPlotName,
                areaTareas: Number(source.areaTotalTareas) || 0,
                variedad: source.variedades[0] || target.variedades[0] || '',
                etapa: source.etapaActual || target.etapaActual || '',
              },
            ];

      const mergedCampos: FarmPlot[] = [...target.campos];
      for (const plot of plotsToAdd) {
        const existingIdx = mergedCampos.findIndex(
          (c) => c.nombre.trim().toLowerCase() === plot.nombre.trim().toLowerCase()
        );
        if (existingIdx >= 0) {
          mergedCampos[existingIdx] = {
            ...mergedCampos[existingIdx],
            areaTareas:
              (Number(mergedCampos[existingIdx].areaTareas) || 0) +
              (Number(plot.areaTareas) || 0),
            variedad: mergedCampos[existingIdx].variedad || plot.variedad,
            etapa: mergedCampos[existingIdx].etapa || plot.etapa,
          };
        } else {
          mergedCampos.push(plot);
        }
      }

      const addedArea = plotsToAdd.reduce((acc, p) => acc + (Number(p.areaTareas) || 0), 0);
      const sumCamposArea = mergedCampos.reduce((acc, p) => acc + (Number(p.areaTareas) || 0), 0);
      const nextAreaTotal = Math.max(
        (Number(target.areaTotalTareas) || 0) + addedArea,
        sumCamposArea
      );

      const mergedVariedades = Array.from(
        new Set([
          ...target.variedades,
          ...source.variedades,
          ...plotsToAdd.map((p) => p.variedad).filter(Boolean),
        ])
      );

      const updatedTargets = await tx
        .update(farms)
        .set({
          campos: mergedCampos,
          areaTotalTareas: nextAreaTotal,
          variedades: mergedVariedades,
          encargado: target.encargado || source.encargado || '',
          telefono: target.telefono || source.telefono || '',
          porcentajeEncargado:
            Number(target.porcentajeEncargado) > 0
              ? target.porcentajeEncargado
              : source.porcentajeEncargado,
          etapaActual: target.etapaActual || source.etapaActual || '',
          fechaSiembra: target.fechaSiembra || source.fechaSiembra || '',
          fechaEstCosecha: target.fechaEstCosecha || source.fechaEstCosecha || '',
          latitud:
            target.latitud !== null && target.latitud !== undefined
              ? target.latitud
              : source.latitud ?? null,
          longitud:
            target.longitud !== null && target.longitud !== undefined
              ? target.longitud
              : source.longitud ?? null,
          usesPump: Boolean(target.usesPump || source.usesPump),
        })
        .where(eq(farms.id, targetParentFarmId))
        .returning();

      // Move all child operational records to the parent farm and preserve plot attribution
      await tx
        .update(expenses)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
          campo: sql`CASE WHEN TRIM(${expenses.campo}) = '' THEN ${fallbackPlotName} ELSE ${expenses.campo} END`,
        })
        .where(eq(expenses.fincaId, sourceFarmId));

      await tx
        .update(applications)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
          campo: sql`CASE WHEN TRIM(${applications.campo}) = '' THEN ${fallbackPlotName} ELSE ${applications.campo} END`,
        })
        .where(eq(applications.fincaId, sourceFarmId));

      await tx
        .update(gasoilLogs)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
          campo: sql`CASE WHEN TRIM(${gasoilLogs.campo}) = '' THEN ${fallbackPlotName} ELSE ${gasoilLogs.campo} END`,
        })
        .where(eq(gasoilLogs.fincaId, sourceFarmId));

      await tx
        .update(productionLogs)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
          campo: sql`CASE WHEN TRIM(${productionLogs.campo}) = '' THEN ${fallbackPlotName} ELSE ${productionLogs.campo} END`,
        })
        .where(eq(productionLogs.fincaId, sourceFarmId));

      await tx
        .update(settlementItems)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
        })
        .where(eq(settlementItems.fincaId, sourceFarmId));

      await tx
        .update(dailyLogs)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
          campo: sql`CASE WHEN TRIM(${dailyLogs.campo}) = '' THEN ${fallbackPlotName} ELSE ${dailyLogs.campo} END`,
        })
        .where(eq(dailyLogs.fincaId, sourceFarmId));

      await tx
        .update(dailyLogMessages)
        .set({ fincaId: targetParentFarmId })
        .where(eq(dailyLogMessages.fincaId, sourceFarmId));

      await tx
        .update(pumpSessions)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
          campo: sql`CASE WHEN TRIM(${pumpSessions.campo}) = '' THEN ${fallbackPlotName} ELSE ${pumpSessions.campo} END`,
        })
        .where(eq(pumpSessions.fincaId, sourceFarmId));

      await tx
        .update(pumpFuelAlerts)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
        })
        .where(eq(pumpFuelAlerts.fincaId, sourceFarmId));

      await tx
        .update(weatherNotifications)
        .set({
          fincaId: targetParentFarmId,
          fincaNombre: targetName,
        })
        .where(eq(weatherNotifications.fincaId, sourceFarmId));

      // Remap any assignedFarmIds on users & invites referencing sourceFarmId
      const allUsers = await tx.select().from(users);
      for (const u of allUsers) {
        const list = Array.isArray(u.assignedFarmIds) ? u.assignedFarmIds : [];
        if (list.includes(sourceFarmId)) {
          const nextList = Array.from(
            new Set(list.map((fid) => (fid === sourceFarmId ? targetParentFarmId : fid)))
          );
          await tx
            .update(users)
            .set({ assignedFarmIds: nextList })
            .where(eq(users.id, u.id));
        }
      }

      const allInvites = await tx.select().from(encargadoInvites);
      for (const inv of allInvites) {
        const list = Array.isArray(inv.assignedFarmIds) ? inv.assignedFarmIds : [];
        if (list.includes(sourceFarmId)) {
          const nextList = Array.from(
            new Set(list.map((fid) => (fid === sourceFarmId ? targetParentFarmId : fid)))
          );
          await tx
            .update(encargadoInvites)
            .set({ assignedFarmIds: nextList })
            .where(eq(encargadoInvites.id, inv.id));
        }
      }

      await tx.delete(farms).where(eq(farms.id, sourceFarmId));
      return mapFarmRow(updatedTargets[0]);
    });
  } catch (error) {
    console.error('Database consolidation failed (convertFarmToPlotRecord):', error);
    throw error instanceof Error
      ? error
      : new Error('Error al mover la pestaña como campo.', { cause: error });
  }
}

export async function findDuplicateExpenseInvoice(
  numeroFactura: string,
  proveedor: string
): Promise<{ id: string; fecha: string; proveedor: string; importe: number } | null> {
  try {
    const cleanFac = String(numeroFactura || '').trim().toLowerCase();
    const cleanProv = String(proveedor || '').trim().toLowerCase();
    if (!cleanFac) return null;

    const rows = await db
      .select({
        id: expenses.id,
        fecha: expenses.fecha,
        proveedor: expenses.proveedor,
        importe: expenses.importe,
      })
      .from(expenses)
      .where(
        sql`LOWER(${expenses.numeroFactura}) = ${cleanFac} AND LOWER(${expenses.proveedor}) = ${cleanProv}`
      )
      .limit(1);

    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed (findDuplicateExpenseInvoice):', error);
    throw new Error('Error al validar factura duplicada.', { cause: error });
  }
}

export async function findOcrDuplicateExpense(params: {
  numeroFactura?: string;
  proveedor?: string;
  fecha?: string;
  total?: number;
}): Promise<{ id: string; fecha: string; importe: number; fincaNombre: string } | null> {
  try {
    const cleanFac = String(params.numeroFactura || '').trim().toLowerCase();
    const cleanProv = String(params.proveedor || '').trim().toLowerCase();
    if (cleanFac && cleanProv) {
      const likePattern = `%${cleanProv.slice(0, 15)}%`;
      const rows = await db
        .select({
          id: expenses.id,
          fecha: expenses.fecha,
          importe: expenses.importe,
          fincaNombre: expenses.fincaNombre,
        })
        .from(expenses)
        .where(
          sql`LOWER(${expenses.numeroFactura}) = ${cleanFac} AND LOWER(${expenses.proveedor}) LIKE ${likePattern}`
        )
        .limit(1);
      if (rows[0]) return rows[0];
    } else if (params.fecha && (params.total || 0) > 0 && cleanProv) {
      const likePattern = `%${cleanProv.slice(0, 15)}%`;
      const cleanDate = String(params.fecha).slice(0, 10);
      const totalNum = Number(params.total);
      const rows = await db
        .select({
          id: expenses.id,
          fecha: expenses.fecha,
          importe: expenses.importe,
          fincaNombre: expenses.fincaNombre,
        })
        .from(expenses)
        .where(
          sql`${expenses.fecha} = ${cleanDate} AND ABS(${expenses.importe} - ${totalNum}) < 1 AND LOWER(${expenses.proveedor}) LIKE ${likePattern}`
        )
        .limit(1);
      if (rows[0]) return rows[0];
    }
    return null;
  } catch (error) {
    console.error('Database query failed (findOcrDuplicateExpense):', error);
    return null;
  }
}

export async function getExpenseById(id: string): Promise<Expense | null> {
  try {
    const rows = await db
      .select()
      .from(expenses)
      .where(eq(expenses.id, id))
      .limit(1);
    return rows[0] ? mapExpenseRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getExpenseById):', error);
    throw new Error('Error al consultar el gasto.', { cause: error });
  }
}

export async function createExpenseRecord(
  input: typeof expenses.$inferInsert
): Promise<Expense> {
  try {
    const inserted = await db.insert(expenses).values(input).returning();
    return mapExpenseRow(inserted[0]);
  } catch (error) {
    console.error('Database insert failed (createExpenseRecord):', error);
    throw new Error('Error al guardar el gasto.', { cause: error });
  }
}

export async function createExpenseRecordsBatch(
  inputs: (typeof expenses.$inferInsert)[]
): Promise<Expense[]> {
  if (inputs.length === 0) return [];
  try {
    return await db.transaction(async (tx) => {
      const inserted = await tx.insert(expenses).values(inputs).returning();
      return inserted.map(mapExpenseRow);
    });
  } catch (error) {
    console.error('Database batch insert failed (createExpenseRecordsBatch):', error);
    throw new Error('Error al guardar el lote de gastos.', { cause: error });
  }
}

export async function updateExpenseRecord(
  id: string,
  input: Partial<typeof expenses.$inferInsert>
): Promise<Expense | null> {
  try {
    const updated = await db
      .update(expenses)
      .set(input)
      .where(eq(expenses.id, id))
      .returning();
    return updated[0] ? mapExpenseRow(updated[0]) : null;
  } catch (error) {
    console.error('Database update failed (updateExpenseRecord):', error);
    throw new Error('Error al actualizar el gasto.', { cause: error });
  }
}

export async function deleteExpenseRecord(id: string): Promise<void> {
  try {
    await db.delete(expenses).where(eq(expenses.id, id));
    try {
      const cfg = await getFinancingConfig();
      if (cfg.expenseOverrides[id]) {
        const nextOverrides = { ...cfg.expenseOverrides };
        delete nextOverrides[id];
        await saveFinancingConfig({ expenseOverrides: nextOverrides });
      }
    } catch {
      // non-fatal cleanup
    }
  } catch (error) {
    console.error('Database delete failed (deleteExpenseRecord):', error);
    throw new Error('Error al eliminar el gasto.', { cause: error });
  }
}

export async function getApplicationById(
  id: string
): Promise<ApplicationRecord | null> {
  try {
    const rows = await db
      .select()
      .from(applications)
      .where(eq(applications.id, id))
      .limit(1);
    return rows[0] ? mapApplicationRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getApplicationById):', error);
    throw new Error('Error al consultar la aplicación.', { cause: error });
  }
}

export async function createApplicationWithExpenses(params: {
  application: typeof applications.$inferInsert;
  productExpense?: typeof expenses.$inferInsert | null;
  serviceExpense?: typeof expenses.$inferInsert | null;
}): Promise<ApplicationRecord> {
  try {
    return await db.transaction(async (tx) => {
      if (params.productExpense) {
        await tx.insert(expenses).values(params.productExpense);
      }
      if (params.serviceExpense) {
        await tx.insert(expenses).values(params.serviceExpense);
      }
      const inserted = await tx
        .insert(applications)
        .values(params.application)
        .returning();
      return mapApplicationRow(inserted[0]);
    });
  } catch (error) {
    console.error('Database transaction failed (createApplicationWithExpenses):', error);
    throw new Error('Error al guardar la aplicación.', { cause: error });
  }
}

export async function updateApplicationWithExpenses(params: {
  id: string;
  applicationPatch: Partial<typeof applications.$inferInsert>;
  productExpenseAction:
    | { mode: 'none' }
    | { mode: 'delete'; id: string }
    | { mode: 'update'; id: string; patch: Partial<typeof expenses.$inferInsert> }
    | { mode: 'insert'; record: typeof expenses.$inferInsert };
  serviceExpenseAction:
    | { mode: 'none' }
    | { mode: 'delete'; id: string }
    | { mode: 'update'; id: string; patch: Partial<typeof expenses.$inferInsert> }
    | { mode: 'insert'; record: typeof expenses.$inferInsert };
}): Promise<ApplicationRecord | null> {
  try {
    return await db.transaction(async (tx) => {
      const pAct = params.productExpenseAction;
      if (pAct.mode === 'delete') {
        await tx.delete(expenses).where(eq(expenses.id, pAct.id));
      } else if (pAct.mode === 'update') {
        await tx.update(expenses).set(pAct.patch).where(eq(expenses.id, pAct.id));
      } else if (pAct.mode === 'insert') {
        await tx.insert(expenses).values(pAct.record);
      }

      const sAct = params.serviceExpenseAction;
      if (sAct.mode === 'delete') {
        await tx.delete(expenses).where(eq(expenses.id, sAct.id));
      } else if (sAct.mode === 'update') {
        await tx.update(expenses).set(sAct.patch).where(eq(expenses.id, sAct.id));
      } else if (sAct.mode === 'insert') {
        await tx.insert(expenses).values(sAct.record);
      }

      const updated = await tx
        .update(applications)
        .set(params.applicationPatch)
        .where(eq(applications.id, params.id))
        .returning();
      return updated[0] ? mapApplicationRow(updated[0]) : null;
    });
  } catch (error) {
    console.error('Database transaction failed (updateApplicationWithExpenses):', error);
    throw new Error('Error al actualizar la aplicación.', { cause: error });
  }
}

export async function deleteApplicationWithExpenses(existing: ApplicationRecord): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      if (existing.productExpenseId) {
        await tx.delete(expenses).where(eq(expenses.id, existing.productExpenseId));
      }
      if (existing.serviceExpenseId) {
        await tx.delete(expenses).where(eq(expenses.id, existing.serviceExpenseId));
      }
      await tx.delete(applications).where(eq(applications.id, existing.id));
    });
  } catch (error) {
    console.error('Database transaction failed (deleteApplicationWithExpenses):', error);
    throw new Error('Error al eliminar la aplicación.', { cause: error });
  }
}

export async function getGasoilById(id: string): Promise<GasoilRecord | null> {
  try {
    const rows = await db
      .select()
      .from(gasoilLogs)
      .where(eq(gasoilLogs.id, id))
      .limit(1);
    return rows[0] ? mapGasoilRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getGasoilById):', error);
    throw new Error('Error al consultar el registro de gasoil.', { cause: error });
  }
}

export async function createGasoilWithLinked(params: {
  gasoil: typeof gasoilLogs.$inferInsert;
  expense: typeof expenses.$inferInsert;
  settlementItem?: typeof settlementItems.$inferInsert | null;
}): Promise<GasoilRecord> {
  try {
    return await db.transaction(async (tx) => {
      await tx.insert(expenses).values(params.expense);
      if (params.settlementItem) {
        await tx.insert(settlementItems).values(params.settlementItem);
      }
      const inserted = await tx.insert(gasoilLogs).values(params.gasoil).returning();
      return mapGasoilRow(inserted[0]);
    });
  } catch (error) {
    console.error('Database transaction failed (createGasoilWithLinked):', error);
    throw new Error('Error al registrar el consumo de gasoil.', { cause: error });
  }
}

export async function updateGasoilWithLinked(params: {
  id: string;
  gasoilPatch: Partial<typeof gasoilLogs.$inferInsert>;
  expenseAction:
    | { mode: 'update'; id: string; patch: Partial<typeof expenses.$inferInsert> }
    | { mode: 'insert'; record: typeof expenses.$inferInsert };
  settlementAction:
    | { mode: 'none' }
    | { mode: 'delete'; id: string }
    | { mode: 'update'; id: string; patch: Partial<typeof settlementItems.$inferInsert> }
    | { mode: 'insert'; record: typeof settlementItems.$inferInsert };
}): Promise<GasoilRecord | null> {
  try {
    return await db.transaction(async (tx) => {
      const eAct = params.expenseAction;
      if (eAct.mode === 'update') {
        await tx.update(expenses).set(eAct.patch).where(eq(expenses.id, eAct.id));
      } else {
        await tx.insert(expenses).values(eAct.record);
      }

      const sAct = params.settlementAction;
      if (sAct.mode === 'delete') {
        await tx.delete(settlementItems).where(eq(settlementItems.id, sAct.id));
      } else if (sAct.mode === 'update') {
        await tx
          .update(settlementItems)
          .set(sAct.patch)
          .where(eq(settlementItems.id, sAct.id));
      } else if (sAct.mode === 'insert') {
        await tx.insert(settlementItems).values(sAct.record);
      }

      const updated = await tx
        .update(gasoilLogs)
        .set(params.gasoilPatch)
        .where(eq(gasoilLogs.id, params.id))
        .returning();
      return updated[0] ? mapGasoilRow(updated[0]) : null;
    });
  } catch (error) {
    console.error('Database transaction failed (updateGasoilWithLinked):', error);
    throw new Error('Error al actualizar el registro de gasoil.', { cause: error });
  }
}

export async function deleteGasoilWithLinked(existing: GasoilRecord): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      if (existing.expenseId) {
        await tx.delete(expenses).where(eq(expenses.id, existing.expenseId));
      }
      if (existing.settlementItemId) {
        await tx
          .delete(settlementItems)
          .where(eq(settlementItems.id, existing.settlementItemId));
      }
      await tx.delete(gasoilLogs).where(eq(gasoilLogs.id, existing.id));
    });
  } catch (error) {
    console.error('Database transaction failed (deleteGasoilWithLinked):', error);
    throw new Error('Error al eliminar el registro de gasoil.', { cause: error });
  }
}

export async function getProductionById(
  id: string
): Promise<ProductionRecord | null> {
  try {
    const rows = await db
      .select()
      .from(productionLogs)
      .where(eq(productionLogs.id, id))
      .limit(1);
    return rows[0] ? mapProductionRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getProductionById):', error);
    throw new Error('Error al consultar el registro de producción.', { cause: error });
  }
}

export async function createProductionRecord(
  input: typeof productionLogs.$inferInsert
): Promise<ProductionRecord> {
  try {
    const inserted = await db.insert(productionLogs).values(input).returning();
    return mapProductionRow(inserted[0]);
  } catch (error) {
    console.error('Database insert failed (createProductionRecord):', error);
    throw new Error('Error al registrar la producción.', { cause: error });
  }
}

export async function updateProductionRecord(
  id: string,
  input: Partial<typeof productionLogs.$inferInsert>
): Promise<ProductionRecord | null> {
  try {
    const updated = await db
      .update(productionLogs)
      .set(input)
      .where(eq(productionLogs.id, id))
      .returning();
    return updated[0] ? mapProductionRow(updated[0]) : null;
  } catch (error) {
    console.error('Database update failed (updateProductionRecord):', error);
    throw new Error('Error al actualizar la producción.', { cause: error });
  }
}

export async function deleteProductionRecord(id: string): Promise<void> {
  try {
    await db.delete(productionLogs).where(eq(productionLogs.id, id));
  } catch (error) {
    console.error('Database delete failed (deleteProductionRecord):', error);
    throw new Error('Error al eliminar el registro de producción.', { cause: error });
  }
}

export async function getSettlementById(
  id: string
): Promise<SettlementItem | null> {
  try {
    const rows = await db
      .select()
      .from(settlementItems)
      .where(eq(settlementItems.id, id))
      .limit(1);
    return rows[0] ? mapSettlementRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getSettlementById):', error);
    throw new Error('Error al consultar la liquidación.', { cause: error });
  }
}

export async function createSettlementRecord(
  input: typeof settlementItems.$inferInsert
): Promise<SettlementItem> {
  try {
    const inserted = await db.insert(settlementItems).values(input).returning();
    return mapSettlementRow(inserted[0]);
  } catch (error) {
    console.error('Database insert failed (createSettlementRecord):', error);
    throw new Error('Error al guardar el movimiento de liquidación.', { cause: error });
  }
}

export async function updateSettlementRecord(
  id: string,
  input: Partial<typeof settlementItems.$inferInsert>
): Promise<SettlementItem | null> {
  try {
    const updated = await db
      .update(settlementItems)
      .set(input)
      .where(eq(settlementItems.id, id))
      .returning();
    return updated[0] ? mapSettlementRow(updated[0]) : null;
  } catch (error) {
    console.error('Database update failed (updateSettlementRecord):', error);
    throw new Error('Error al actualizar el movimiento de liquidación.', { cause: error });
  }
}

export async function deleteSettlementRecord(id: string): Promise<void> {
  try {
    await db.delete(settlementItems).where(eq(settlementItems.id, id));
  } catch (error) {
    console.error('Database delete failed (deleteSettlementRecord):', error);
    throw new Error('Error al eliminar el movimiento de liquidación.', { cause: error });
  }
}

export async function buildFullExportPayload() {
  try {
    await ensureStarterFarmsIfEmpty();

    const [
      farmRows,
      expenseRows,
      applicationRows,
      gasoilRows,
      productionRows,
      settlementRows,
      varietyRows,
      financingConfig,
    ] = await Promise.all([
      db.select().from(farms).orderBy(asc(farms.createdAt)),
      db.select().from(expenses).orderBy(desc(expenses.fecha)),
      db.select().from(applications).orderBy(desc(applications.fecha)),
      db.select().from(gasoilLogs).orderBy(desc(gasoilLogs.fecha)),
      db.select().from(productionLogs).orderBy(desc(productionLogs.fechaCosecha)),
      db.select().from(settlementItems).orderBy(desc(settlementItems.fecha)),
      db.select().from(riceVarieties).orderBy(asc(riceVarieties.nombre)),
      getFinancingConfig(),
    ]);

    return {
      version: '1.2',
      exportedAt: new Date().toISOString(),
      farms: farmRows.map(mapFarmRow),
      expenses: expenseRows.map(mapExpenseRow),
      applications: applicationRows.map(mapApplicationRow),
      gasoil: gasoilRows.map(mapGasoilRow),
      production: productionRows.map(mapProductionRow),
      settlementItems: settlementRows.map(mapSettlementRow),
      varietiesCatalog: varietyRows.map(mapVarietyRow),
      financingConfig,
    };
  } catch (error) {
    console.error('Database export failed (buildFullExportPayload):', error);
    throw new Error('Error al exportar la base de datos.', { cause: error });
  }
}

export async function restoreBackupPayload(b: any): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(settlementItems);
      await tx.delete(productionLogs);
      await tx.delete(gasoilLogs);
      await tx.delete(applications);
      await tx.delete(expenses);
      await tx.delete(farms);

      const now = new Date().toISOString();

      const farmValues: (typeof farms.$inferInsert)[] = (b.farms || []).map((f: any) => ({
        id: String(f.id),
        nombre: String(f.nombre ?? '').trim(),
        propietario: String(f.propietario || ''),
        encargado: String(f.encargado || ''),
        direccion: String(f.direccion || ''),
        telefono: String(f.telefono || ''),
        areaTotalTareas: Number(f.areaTotalTareas) || 0,
        campos: Array.isArray(f.campos) ? f.campos : [],
        variedades: Array.isArray(f.variedades) ? f.variedades : [],
        etapaActual: String(f.etapaActual ?? ''),
        fechaSiembra: String(f.fechaSiembra || ''),
        fechaEstCosecha: String(f.fechaEstCosecha || ''),
        porcentajeEncargado: Number(f.porcentajeEncargado ?? 0),
        latitud: parseOptionalCoordinate(f.latitud, -90, 90),
        longitud: parseOptionalCoordinate(f.longitud, -180, 180),
        usesPump: Boolean(f.usesPump),
        pumpGallonsPerHour: Number(f.pumpGallonsPerHour) || ISEKI_DEFAULT_GALLONS_PER_HOUR,
        notas: String(f.notas || ''),
        createdAt: String(f.createdAt || now),
      }));
      if (farmValues.length > 0) {
        await tx.insert(farms).values(farmValues);
      }

      const expValues: (typeof expenses.$inferInsert)[] = (b.expenses || []).map((e: any) => ({
        id: String(e.id),
        fecha: String(e.fecha),
        fincaId: String(e.fincaId),
        fincaNombre: String(e.fincaNombre || ''),
        campo: String(e.campo || ''),
        etapa: String(e.etapa || ''),
        variedad: String(e.variedad || ''),
        actividad: String(e.actividad || e.categoria || ''),
        categoria: String(e.categoria || 'Otros gastos'),
        descripcion: String(e.descripcion || ''),
        proveedor: String(e.proveedor || ''),
        cantidad: Number(e.cantidad) || 1,
        unidad: String(e.unidad || 'unidad'),
        precioUnitario: Number(e.precioUnitario) || 0,
        importe: Number(e.importe) || 0,
        numeroFactura: String(e.numeroFactura || ''),
        observaciones: String(e.observaciones || ''),
        sourceMethod: String(e.sourceMethod || 'manual'),
        receiptImageData: e.receiptImageData || null,
        applicationId: e.applicationId || null,
        gasoilId: e.gasoilId || null,
        createdBy: String(e.createdBy || 'respaldo'),
        createdAt: String(e.createdAt || now),
      }));
      if (expValues.length > 0) {
        await tx.insert(expenses).values(expValues);
      }

      const appValues: (typeof applications.$inferInsert)[] = (b.applications || []).map(
        (a: any) => ({
          id: String(a.id),
          fecha: String(a.fecha),
          fincaId: String(a.fincaId),
          fincaNombre: String(a.fincaNombre || ''),
          campo: String(a.campo || ''),
          etapa: String(a.etapa || ''),
          variedad: String(a.variedad || ''),
          productoComercial: String(a.productoComercial || ''),
          ingredienteActivo: String(a.ingredienteActivo || ''),
          categoriaProducto: String(a.categoriaProducto || 'Agroquímicos'),
          dosis: Number(a.dosis) || 0,
          unidadDosis: String(a.unidadDosis || 'cc/tarea'),
          cantidadProducto: Number(a.cantidadProducto) || 0,
          unidadProducto: String(a.unidadProducto || 'unidad'),
          precioUnitarioProducto: Number(a.precioUnitarioProducto) || 0,
          costoProducto: Number(a.costoProducto) || 0,
          areaTratada: Number(a.areaTratada) || 0,
          volumenAgua: Number(a.volumenAgua) || 0,
          equipoUtilizado: String(a.equipoUtilizado || ''),
          tarifaServicioPorTarea: Number(a.tarifaServicioPorTarea) || 0,
          costoServicio: Number(a.costoServicio) || 0,
          costoTotal: Number(a.costoTotal) || 0,
          observaciones: String(a.observaciones || ''),
          sourceMethod: String(a.sourceMethod || 'manual'),
          productExpenseId: a.productExpenseId || null,
          serviceExpenseId: a.serviceExpenseId || null,
          createdBy: String(a.createdBy || 'respaldo'),
          createdAt: String(a.createdAt || now),
        })
      );
      if (appValues.length > 0) {
        await tx.insert(applications).values(appValues);
      }

      const gasValues: (typeof gasoilLogs.$inferInsert)[] = (b.gasoil || []).map((g: any) => ({
        id: String(g.id),
        fecha: String(g.fecha),
        fincaId: String(g.fincaId),
        fincaNombre: String(g.fincaNombre || ''),
        campo: String(g.campo || ''),
        etapa: String(g.etapa || ''),
        equipo: String(g.equipo || ''),
        horometroInicial: Number(g.horometroInicial) || 0,
        horometroFinal: Number(g.horometroFinal) || 0,
        horasTrabajadas: Number(g.horasTrabajadas) || 0,
        galonesConsumidos: Number(g.galonesConsumidos) || 0,
        precioPorGalon: Number(g.precioPorGalon) || 0,
        costoTotal: Number(g.costoTotal) || 0,
        consumoPorHora: Number(g.consumoPorHora) || 0,
        areaTareas: Number(g.areaTareas) || 0,
        costoPorTarea: Number(g.costoPorTarea) || 0,
        actividad: String(g.actividad || ''),
        descontableEncargado: Boolean(g.descontableEncargado),
        observaciones: String(g.observaciones || ''),
        sourceMethod: String(g.sourceMethod || 'manual'),
        expenseId: g.expenseId || null,
        settlementItemId: g.settlementItemId || null,
        createdBy: String(g.createdBy || 'respaldo'),
        createdAt: String(g.createdAt || now),
      }));
      if (gasValues.length > 0) {
        await tx.insert(gasoilLogs).values(gasValues);
      }

      const prodValues: (typeof productionLogs.$inferInsert)[] = (b.production || []).map(
        (p: any) => ({
          id: String(p.id),
          fincaId: String(p.fincaId),
          fincaNombre: String(p.fincaNombre || ''),
          campo: String(p.campo || ''),
          etapa: String(p.etapa || ''),
          variedad: String(p.variedad || ''),
          fechaCosecha: String(p.fechaCosecha),
          areaCosechada: Number(p.areaCosechada) || 0,
          quintalesProducidos: Number(p.quintalesProducidos) || 0,
          precioPorQuintal: Number(p.precioPorQuintal) || 0,
          ingresoBruto: Number(p.ingresoBruto) || 0,
          entregasFactoria: Number(p.entregasFactoria) || 0,
          montoRecuperado: Number(p.montoRecuperado) || 0,
          clienteFactoria: String(p.clienteFactoria || ''),
          numeroConduce: String(p.numeroConduce || ''),
          observaciones: String(p.observaciones || ''),
          createdBy: String(p.createdBy || 'respaldo'),
          createdAt: String(p.createdAt || now),
        })
      );
      if (prodValues.length > 0) {
        await tx.insert(productionLogs).values(prodValues);
      }

      const setValues: (typeof settlementItems.$inferInsert)[] = (
        b.settlementItems || []
      ).map((s: any) => ({
        id: String(s.id),
        fecha: String(s.fecha),
        fincaId: String(s.fincaId),
        fincaNombre: String(s.fincaNombre || ''),
        etapa: String(s.etapa || ''),
        tipo: String(s.tipo),
        descripcion: String(s.descripcion),
        monto: Number(s.monto) || 0,
        referenciaId: s.referenciaId || null,
        observaciones: String(s.observaciones || ''),
        createdBy: String(s.createdBy || 'respaldo'),
        createdAt: String(s.createdAt || now),
      }));
      if (setValues.length > 0) {
        await tx.insert(settlementItems).values(setValues);
      }

      if (Array.isArray(b.varietiesCatalog)) {
        await tx.delete(riceVarieties);
        const varValues: (typeof riceVarieties.$inferInsert)[] = [];
        for (const v of b.varietiesCatalog) {
          const vName = String(v?.nombre || '').trim();
          const vDays = Math.round(Number(v?.cicloDias) || 0);
          if (!vName || vDays <= 0) continue;
          varValues.push({
            id: String(v.id || `var-${crypto.randomUUID().slice(0, 8)}`),
            nombre: vName,
            cicloDias: vDays,
            notas: String(v.notas || ''),
            createdAt: String(v.createdAt || now),
          });
        }
        if (varValues.length > 0) {
          await tx.insert(riceVarieties).values(varValues);
        }
      }

      const dismissedVal = farmValues.length === 0 ? '1' : '0';
      await tx
        .insert(systemMeta)
        .values({ key: 'demo_dismissed', value: dismissedVal })
        .onConflictDoUpdate({ target: systemMeta.key, set: { value: dismissedVal } });
      await tx
        .insert(systemMeta)
        .values({ key: 'starter_initialized', value: '1' })
        .onConflictDoUpdate({ target: systemMeta.key, set: { value: '1' } });
      if (b.financingConfig && typeof b.financingConfig === 'object') {
        const normalizedFin = normalizeFinancingConfig(b.financingConfig);
        await tx
          .insert(systemMeta)
          .values({
            key: FINANCING_CONFIG_META_KEY,
            value: JSON.stringify(normalizedFin),
          })
          .onConflictDoUpdate({
            target: systemMeta.key,
            set: { value: JSON.stringify(normalizedFin) },
          });
      }
    });
  } catch (error) {
    console.error('Database restore transaction failed:', error);
    throw new Error('Error al restaurar la información en la base de datos.', {
      cause: error,
    });
  }
}

export async function saveAutoCloudBackup(createCheckpoint = false): Promise<void> {
  try {
    ensureBackupDir();
    const payload = await buildFullExportPayload();
    const jsonStr = JSON.stringify(payload, null, 2);
    const latestPath = path.join(BACKUP_DIR, LATEST_AUTO_BACKUP_FILE);
    const tmpPath = path.join(BACKUP_DIR, `${LATEST_AUTO_BACKUP_FILE}.tmp`);
    fs.writeFileSync(tmpPath, jsonStr, 'utf8');
    fs.renameSync(tmpPath, latestPath);

    if (
      createCheckpoint &&
      (payload.farms.length > 0 || payload.expenses.length > 0)
    ) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const cpPath = path.join(BACKUP_DIR, `punto_control_${stamp}.json`);
      fs.writeFileSync(cpPath, jsonStr, 'utf8');

      const checkpoints = fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => f.startsWith('punto_control_') && f.endsWith('.json'))
        .sort()
        .reverse();
      for (const oldFile of checkpoints.slice(6)) {
        fs.unlinkSync(path.join(BACKUP_DIR, oldFile));
      }
    }
  } catch (err) {
    console.error('Auto backup write error:', err);
  }
}

export function getAutoCloudBackupStatus() {
  ensureBackupDir();
  const parseMeta = (fileName: string) => {
    const full = path.resolve(BACKUP_DIR, fileName);
    if (!full.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(full)) return null;
    try {
      const stat = fs.statSync(full);
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      return {
        fileName,
        updatedAt: parsed.exportedAt || stat.mtime.toISOString(),
        farmsCount: Array.isArray(parsed.farms) ? parsed.farms.length : 0,
        expensesCount: Array.isArray(parsed.expenses) ? parsed.expenses.length : 0,
        applicationsCount: Array.isArray(parsed.applications)
          ? parsed.applications.length
          : 0,
        gasoilCount: Array.isArray(parsed.gasoil) ? parsed.gasoil.length : 0,
        productionCount: Array.isArray(parsed.production)
          ? parsed.production.length
          : 0,
        sizeBytes: stat.size,
      };
    } catch {
      return null;
    }
  };

  const latest = parseMeta(LATEST_AUTO_BACKUP_FILE);
  const historyFiles = fs.existsSync(BACKUP_DIR)
    ? fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => f.startsWith('punto_control_') && f.endsWith('.json'))
        .sort()
        .reverse()
    : [];

  const history = historyFiles
    .map(parseMeta)
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    enabled: true,
    latest,
    history,
  };
}

export function readAutoCloudBackupFile(fileName?: string) {
  ensureBackupDir();
  const target =
    fileName && fileName.trim() !== ''
      ? path.basename(fileName)
      : LATEST_AUTO_BACKUP_FILE;
  const resolved = path.resolve(BACKUP_DIR, target);
  if (!resolved.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(resolved)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}

export async function resetAllDataToZero(options?: {
  skipBackup?: boolean;
}): Promise<void> {
  if (!options?.skipBackup) {
    await saveAutoCloudBackup(true);
  } else if (fs.existsSync(BACKUP_DIR)) {
    const oldCheckpoints = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('punto_control_') && f.endsWith('.json'));
    for (const file of oldCheckpoints) {
      try {
        fs.unlinkSync(path.join(BACKUP_DIR, file));
      } catch {
        // ignore
      }
    }
  }

  try {
    await db.transaction(async (tx) => {
      await tx.delete(settlementItems);
      await tx.delete(productionLogs);
      await tx.delete(gasoilLogs);
      await tx.delete(applications);
      await tx.delete(expenses);
      await tx.delete(farms);

      const baseMs = Date.now();
      for (let i = 1; i <= 3; i++) {
        await tx.insert(farms).values({
          id: `finca-campo-${i}`,
          nombre: '',
          propietario: '',
          encargado: '',
          direccion: '',
          telefono: '',
          areaTotalTareas: 0,
          campos: [],
          variedades: [],
          etapaActual: '',
          fechaSiembra: '',
          fechaEstCosecha: '',
          porcentajeEncargado: 0,
          latitud: null,
          longitud: null,
          usesPump: false,
          pumpGallonsPerHour: ISEKI_DEFAULT_GALLONS_PER_HOUR,
          notas: '',
          createdAt: new Date(baseMs + i).toISOString(),
        });
      }

      await tx
        .insert(systemMeta)
        .values({ key: 'demo_dismissed', value: '1' })
        .onConflictDoUpdate({ target: systemMeta.key, set: { value: '1' } });
      await tx
        .insert(systemMeta)
        .values({ key: 'starter_initialized', value: '1' })
        .onConflictDoUpdate({ target: systemMeta.key, set: { value: '1' } });
    });

    await saveAutoCloudBackup(false);
  } catch (error) {
    console.error('Database reset failed (resetAllDataToZero):', error);
    throw new Error('Error al reiniciar campos en cero.', { cause: error });
  }
}

export async function loadDemoData(): Promise<void> {
  await resetAllDataToZero({ skipBackup: false });
}

function toValidUserRole(role: string | null | undefined): UserRole {
  if (
    role === 'admin' ||
    role === 'encargado' ||
    role === 'encargado_bitacora' ||
    role === 'visor'
  ) {
    return role;
  }
  return 'encargado';
}

export function mapDailyLogMessageRow(
  r: typeof dailyLogMessages.$inferSelect
): DailyLogMessage {
  return {
    id: r.id,
    logId: r.logId,
    fincaId: r.fincaId,
    senderUid: r.senderUid,
    senderName: r.senderName,
    senderRole: toValidUserRole(r.senderRole),
    message: r.message,
    isReadByAdmin: Boolean(r.isReadByAdmin),
    isReadByField: Boolean(r.isReadByField),
    createdAt: r.createdAt,
  };
}

export function mapDailyLogRow(
  r: typeof dailyLogs.$inferSelect,
  messages: DailyLogMessage[] = []
): DailyLogRecord {
  return {
    id: r.id,
    fecha: r.fecha,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    campo: r.campo,
    etapa: r.etapa,
    categoriaActividad: r.categoriaActividad,
    tituloActividad: r.tituloActividad,
    mensaje: r.mensaje,
    novedades: r.novedades,
    authorUid: r.authorUid,
    authorName: r.authorName,
    authorEmail: r.authorEmail,
    authorRole: toValidUserRole(r.authorRole),
    isRead: Boolean(r.isRead),
    readBy: r.readBy || null,
    readAt: r.readAt || null,
    convertedAt: r.convertedAt || null,
    convertedBy: r.convertedBy || null,
    convertedSummary: Array.isArray(r.convertedSummary)
      ? (r.convertedSummary as DailyLogConvertedItem[])
      : [],
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    messages,
  };
}

export async function listDailyLogsForUser(
  user: AppUser,
  fincaIdFilter?: string
): Promise<DailyLogRecord[]> {
  try {
    const allFarms = await db.select({ id: farms.id }).from(farms);
    let allowedIds = allFarms
      .filter((f) => canAccessFarmRecord(user, f.id))
      .map((f) => f.id);

    if (fincaIdFilter && fincaIdFilter !== 'all') {
      if (!allowedIds.includes(fincaIdFilter)) {
        return [];
      }
      allowedIds = [fincaIdFilter];
    }

    if (allowedIds.length === 0) {
      return [];
    }

    const logRows = await db
      .select()
      .from(dailyLogs)
      .where(inArray(dailyLogs.fincaId, allowedIds))
      .orderBy(desc(dailyLogs.fecha), desc(dailyLogs.createdAt));

    if (logRows.length === 0) {
      return [];
    }

    const logIds = logRows.map((l) => l.id);
    const msgRows = await db
      .select()
      .from(dailyLogMessages)
      .where(inArray(dailyLogMessages.logId, logIds))
      .orderBy(asc(dailyLogMessages.createdAt));

    const msgsByLog = new Map<string, DailyLogMessage[]>();
    for (const m of msgRows) {
      const mapped = mapDailyLogMessageRow(m);
      const bucket = msgsByLog.get(mapped.logId) || [];
      bucket.push(mapped);
      msgsByLog.set(mapped.logId, bucket);
    }

    return logRows.map((l) => mapDailyLogRow(l, msgsByLog.get(l.id) || []));
  } catch (error) {
    console.error('Database query failed (listDailyLogsForUser):', error);
    throw new Error('Error al consultar la bitácora diaria.', { cause: error });
  }
}

export async function getDailyLogById(id: string): Promise<DailyLogRecord | null> {
  try {
    const rows = await db
      .select()
      .from(dailyLogs)
      .where(eq(dailyLogs.id, id))
      .limit(1);
    if (!rows[0]) return null;
    const msgRows = await db
      .select()
      .from(dailyLogMessages)
      .where(eq(dailyLogMessages.logId, id))
      .orderBy(asc(dailyLogMessages.createdAt));
    return mapDailyLogRow(rows[0], msgRows.map(mapDailyLogMessageRow));
  } catch (error) {
    console.error('Database query failed (getDailyLogById):', error);
    throw new Error('Error al consultar el registro de bitácora.', { cause: error });
  }
}

export async function createDailyLogRecord(
  input: typeof dailyLogs.$inferInsert
): Promise<DailyLogRecord> {
  try {
    const inserted = await db.insert(dailyLogs).values(input).returning();
    return mapDailyLogRow(inserted[0], []);
  } catch (error) {
    console.error('Database insert failed (createDailyLogRecord):', error);
    throw new Error('Error al guardar la bitácora diaria.', { cause: error });
  }
}

export async function addDailyLogMessage(params: {
  logId: string;
  fincaId: string;
  senderUid: string;
  senderName: string;
  senderRole: UserRole;
  message: string;
}): Promise<DailyLogMessage> {
  try {
    const now = new Date().toISOString();
    const isAdminSender = params.senderRole === 'admin';
    const id = `dmsg-${crypto.randomUUID().slice(0, 8)}`;

    return await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(dailyLogMessages)
        .values({
          id,
          logId: params.logId,
          fincaId: params.fincaId,
          senderUid: params.senderUid,
          senderName: params.senderName,
          senderRole: params.senderRole,
          message: params.message,
          isReadByAdmin: isAdminSender,
          isReadByField: !isAdminSender,
          createdAt: now,
        })
        .returning();

      if (isAdminSender) {
        await tx
          .update(dailyLogs)
          .set({
            updatedAt: now,
            isRead: true,
            readBy: params.senderName,
            readAt: now,
          })
          .where(eq(dailyLogs.id, params.logId));
      } else {
        await tx
          .update(dailyLogs)
          .set({
            updatedAt: now,
            isRead: false,
          })
          .where(eq(dailyLogs.id, params.logId));
      }

      return mapDailyLogMessageRow(inserted[0]);
    });
  } catch (error) {
    console.error('Database transaction failed (addDailyLogMessage):', error);
    throw new Error('Error al enviar mensaje en la bitácora.', { cause: error });
  }
}

export async function markDailyLogRead(
  logId: string,
  user: AppUser
): Promise<DailyLogRecord | null> {
  try {
    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
      if (user.role === 'admin') {
        await tx
          .update(dailyLogs)
          .set({
            isRead: true,
            readBy: user.name,
            readAt: now,
          })
          .where(eq(dailyLogs.id, logId));
        await tx
          .update(dailyLogMessages)
          .set({ isReadByAdmin: true })
          .where(eq(dailyLogMessages.logId, logId));
      } else {
        await tx
          .update(dailyLogMessages)
          .set({ isReadByField: true })
          .where(eq(dailyLogMessages.logId, logId));
      }
    });
    return await getDailyLogById(logId);
  } catch (error) {
    console.error('Database update failed (markDailyLogRead):', error);
    throw new Error('Error al marcar la bitácora como leída.', { cause: error });
  }
}

export async function deleteDailyLogRecord(id: string): Promise<void> {
  try {
    await db.delete(dailyLogs).where(eq(dailyLogs.id, id));
  } catch (error) {
    console.error('Database delete failed (deleteDailyLogRecord):', error);
    throw new Error('Error al eliminar la bitácora.', { cause: error });
  }
}

export async function commitDailyLogActivities(params: {
  log: DailyLogRecord;
  farm: Farm;
  user: AppUser;
  items: {
    actividad: string;
    categoria: string;
    descripcion: string;
    cantidad: number;
    unidad: string;
    precioUnitario: number;
    importe: number;
    campo?: string;
    etapa?: string;
    fecha?: string;
    observaciones?: string;
  }[];
}): Promise<{ log: DailyLogRecord | null; createdExpenses: Expense[] }> {
  try {
    const now = new Date().toISOString();
    const createdExpenses: Expense[] = [];
    const newConvertedItems: DailyLogConvertedItem[] = [];

    await db.transaction(async (tx) => {
      for (const it of params.items) {
        const expId = `exp-${crypto.randomUUID().slice(0, 8)}`;
        const qty = Number(it.cantidad) || 1;
        const unitPrice = Number(it.precioUnitario) || 0;
        const importe =
          Number(it.importe) > 0 ? Number(it.importe) : qty * unitPrice;

        const insertedExp = await tx
          .insert(expenses)
          .values({
            id: expId,
            fecha: String(it.fecha || params.log.fecha).slice(0, 10),
            fincaId: params.farm.id,
            fincaNombre: params.farm.nombre || params.log.fincaNombre,
            campo: String(it.campo ?? params.log.campo ?? '').trim(),
            etapa: String(it.etapa ?? params.log.etapa ?? params.farm.etapaActual ?? '').trim(),
            variedad: '',
            actividad: String(it.actividad || it.categoria).trim(),
            categoria: String(it.categoria || 'Otros gastos').trim(),
            descripcion: String(it.descripcion || it.actividad || 'Labor desde bitácora').trim(),
            proveedor: `Bitácora (${params.log.authorName})`,
            cantidad: qty,
            unidad: String(it.unidad || 'unidad').trim(),
            precioUnitario: unitPrice,
            importe,
            numeroFactura: '',
            observaciones: String(
              it.observaciones || `Aprobado desde bitácora diaria del ${params.log.fecha}`
            ).trim(),
            sourceMethod: 'manual',
            receiptImageData: null,
            applicationId: null,
            gasoilId: null,
            createdBy: params.user.name,
            createdAt: now,
          })
          .returning();

        createdExpenses.push(mapExpenseRow(insertedExp[0]));
        newConvertedItems.push({
          expenseId: expId,
          actividad: String(it.actividad || it.categoria).trim(),
          categoria: String(it.categoria || 'Otros gastos').trim(),
          descripcion: String(it.descripcion || it.actividad || 'Labor desde bitácora').trim(),
          cantidad: qty,
          unidad: String(it.unidad || 'unidad').trim(),
          precioUnitario: unitPrice,
          importe,
          fecha: String(it.fecha || params.log.fecha).slice(0, 10),
        });
      }

      const prevSummary = Array.isArray(params.log.convertedSummary)
        ? params.log.convertedSummary
        : [];
      const mergedSummary = [...prevSummary, ...newConvertedItems];

      await tx
        .update(dailyLogs)
        .set({
          convertedAt: now,
          convertedBy: params.user.name,
          convertedSummary: mergedSummary,
          isRead: true,
          readBy: params.user.name,
          readAt: now,
          updatedAt: now,
        })
        .where(eq(dailyLogs.id, params.log.id));

      await tx
        .update(dailyLogMessages)
        .set({ isReadByAdmin: true })
        .where(eq(dailyLogMessages.logId, params.log.id));

      const msgText = `Administración insertó ${newConvertedItems.length} ${
        newConvertedItems.length === 1 ? 'labor' : 'labores'
      } en la finca: ${newConvertedItems
        .map((c) => `${c.actividad} (${c.cantidad} ${c.unidad})`)
        .join(', ')}.`;

      await tx.insert(dailyLogMessages).values({
        id: `dmsg-${crypto.randomUUID().slice(0, 8)}`,
        logId: params.log.id,
        fincaId: params.farm.id,
        senderUid: params.user.uid,
        senderName: params.user.name,
        senderRole: 'admin',
        message: msgText,
        isReadByAdmin: true,
        isReadByField: false,
        createdAt: now,
      });
    });

    const updatedLog = await getDailyLogById(params.log.id);
    return { log: updatedLog, createdExpenses };
  } catch (error) {
    console.error('Database transaction failed (commitDailyLogActivities):', error);
    throw new Error('Error al insertar las actividades de la bitácora.', { cause: error });
  }
}

// =========================================================================
// PUMP CLOCK ("Reloj de la Bomba")
// =========================================================================

export function mapPumpSessionRow(
  r: typeof pumpSessions.$inferSelect
): PumpSessionRecord {
  return {
    id: r.id,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    campo: r.campo,
    operatorUid: r.operatorUid,
    operatorName: r.operatorName,
    status: r.status === 'completed' ? 'completed' : 'running',
    startedAt: r.startedAt,
    stoppedAt: r.stoppedAt || null,
    hoursWorked: Number(r.hoursWorked) || 0,
    gallonsPerHour: Number(r.gallonsPerHour) || 0,
    estimatedGallons: Number(r.estimatedGallons) || 0,
    notaEncendido: r.notaEncendido || '',
    notaApagado: r.notaApagado || '',
    gasoilRecordId: r.gasoilRecordId || null,
    createdAt: r.createdAt,
  };
}

export async function listPumpSessionsForUser(
  user: AppUser,
  fincaIdFilter?: string
): Promise<PumpSessionRecord[]> {
  try {
    const allFarms = await db.select({ id: farms.id }).from(farms);
    let allowedIds = allFarms
      .filter((f) => canAccessFarmRecord(user, f.id))
      .map((f) => f.id);

    if (fincaIdFilter && fincaIdFilter !== 'all') {
      if (!allowedIds.includes(fincaIdFilter)) return [];
      allowedIds = [fincaIdFilter];
    }

    if (allowedIds.length === 0) return [];

    const rows = await db
      .select()
      .from(pumpSessions)
      .where(inArray(pumpSessions.fincaId, allowedIds))
      .orderBy(desc(pumpSessions.startedAt));

    return rows.map(mapPumpSessionRow);
  } catch (error) {
    console.error('Database query failed (listPumpSessionsForUser):', error);
    throw new Error('Error al consultar el historial del reloj de bomba.', { cause: error });
  }
}

export async function getPumpSessionById(id: string): Promise<PumpSessionRecord | null> {
  try {
    const rows = await db
      .select()
      .from(pumpSessions)
      .where(eq(pumpSessions.id, id))
      .limit(1);
    return rows[0] ? mapPumpSessionRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getPumpSessionById):', error);
    throw new Error('Error al consultar la sesión de bomba.', { cause: error });
  }
}

export async function getRunningPumpSessionForFarm(
  fincaId: string
): Promise<PumpSessionRecord | null> {
  try {
    const rows = await db
      .select()
      .from(pumpSessions)
      .where(sql`${pumpSessions.fincaId} = ${fincaId} AND ${pumpSessions.status} = 'running'`)
      .limit(1);
    return rows[0] ? mapPumpSessionRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getRunningPumpSessionForFarm):', error);
    throw new Error('Error al verificar estado actual de la bomba.', { cause: error });
  }
}

export async function startPumpSession(input: {
  farm: Farm;
  user: AppUser;
  campo?: string;
  notaEncendido?: string;
}): Promise<PumpSessionRecord> {
  try {
    const now = new Date().toISOString();
    const id = `pump-${crypto.randomUUID().slice(0, 8)}`;
    const gallonsPerHour =
      Number(input.farm.pumpGallonsPerHour) > 0
        ? Number(input.farm.pumpGallonsPerHour)
        : ISEKI_DEFAULT_GALLONS_PER_HOUR;

    const inserted = await db
      .insert(pumpSessions)
      .values({
        id,
        fincaId: input.farm.id,
        fincaNombre: input.farm.nombre || 'Finca',
        campo: String(input.campo || '').trim(),
        operatorUid: input.user.uid,
        operatorName: input.user.name,
        status: 'running',
        startedAt: now,
        stoppedAt: null,
        hoursWorked: 0,
        gallonsPerHour,
        estimatedGallons: 0,
        notaEncendido: String(input.notaEncendido || '').trim(),
        notaApagado: '',
        gasoilRecordId: null,
        createdAt: now,
      })
      .returning();

    return mapPumpSessionRow(inserted[0]);
  } catch (error) {
    console.error('Database insert failed (startPumpSession):', error);
    throw new Error('Error al encender el reloj de la bomba.', { cause: error });
  }
}

export async function stopPumpSession(params: {
  session: PumpSessionRecord;
  notaApagado?: string;
}): Promise<PumpSessionRecord | null> {
  try {
    const nowMs = Date.now();
    const stoppedAt = new Date(nowMs).toISOString();
    const startMs = Date.parse(params.session.startedAt);
    const elapsedHours =
      Number.isFinite(startMs) && nowMs > startMs
        ? (nowMs - startMs) / (1000 * 60 * 60)
        : 0;
    const hoursWorked = Number(elapsedHours.toFixed(4));
    const rate =
      Number(params.session.gallonsPerHour) > 0
        ? Number(params.session.gallonsPerHour)
        : ISEKI_DEFAULT_GALLONS_PER_HOUR;
    const estimatedGallons = Number((hoursWorked * rate).toFixed(2));

    const updated = await db
      .update(pumpSessions)
      .set({
        status: 'completed',
        stoppedAt,
        hoursWorked,
        estimatedGallons,
        notaApagado: String(params.notaApagado || '').trim(),
      })
      .where(eq(pumpSessions.id, params.session.id))
      .returning();

    return updated[0] ? mapPumpSessionRow(updated[0]) : null;
  } catch (error) {
    console.error('Database update failed (stopPumpSession):', error);
    throw new Error('Error al apagar la bomba.', { cause: error });
  }
}

export async function linkPumpSessionGasoil(
  id: string,
  gasoilRecordId: string
): Promise<PumpSessionRecord | null> {
  try {
    const updated = await db
      .update(pumpSessions)
      .set({ gasoilRecordId })
      .where(eq(pumpSessions.id, id))
      .returning();
    return updated[0] ? mapPumpSessionRow(updated[0]) : null;
  } catch (error) {
    console.error('Database update failed (linkPumpSessionGasoil):', error);
    throw new Error('Error al vincular registro de gasoil.', { cause: error });
  }
}

export async function deletePumpSession(id: string): Promise<void> {
  try {
    await db.delete(pumpSessions).where(eq(pumpSessions.id, id));
  } catch (error) {
    console.error('Database delete failed (deletePumpSession):', error);
    throw new Error('Error al eliminar registro de bomba.', { cause: error });
  }
}

// =========================================================================
// PUMP GASOIL YIELD AUDIT & ADMIN DISCREPANCY ALERTS
// =========================================================================

export function mapPumpFuelAlertRow(
  r: typeof pumpFuelAlerts.$inferSelect
): PumpFuelAlertRecord {
  return {
    id: r.id,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    alertType: (r.alertType as PumpFuelAlertType) || 'underperforming',
    severity: r.severity === 'critical' ? 'critical' : 'warning',
    title: r.title,
    message: r.message,
    registeredGallons: Number(r.registeredGallons) || 0,
    pumpHours: Number(r.pumpHours) || 0,
    expectedHours: Number(r.expectedHours) || 0,
    expectedGallons: Number(r.expectedGallons) || 0,
    diffHours: Number(r.diffHours) || 0,
    diffGallons: Number(r.diffGallons) || 0,
    deviationPct: Number(r.deviationPct) || 0,
    isRead: Boolean(r.isRead),
    createdAt: r.createdAt,
  };
}

function isNonPumpEquipment(equipo: string): boolean {
  const lower = String(equipo || '').toLowerCase();
  if (!lower) return false;
  if (lower.includes('bomba') || lower.includes('motobomba')) return false;
  return (
    lower.includes('tractor') ||
    lower.includes('cosechadora') ||
    lower.includes('niveladora') ||
    lower.includes('camion') ||
    lower.includes('camión') ||
    lower.includes('rastra')
  );
}

export async function computePumpFuelAuditForFarm(
  farmInput: Farm | typeof farms.$inferSelect
): Promise<PumpFuelAuditSummary> {
  const rate =
    Number(farmInput.pumpGallonsPerHour) > 0
      ? Number(farmInput.pumpGallonsPerHour)
      : ISEKI_DEFAULT_GALLONS_PER_HOUR;
  const hoursPerGallon = Number((1 / rate).toFixed(4));
  const tank55ExpectedHours = Number((55 / rate).toFixed(2));
  const resetAt = farmInput.pumpAuditResetAt || null;
  const resetDateOnly = resetAt ? resetAt.slice(0, 10) : null;

  const [farmPumpRows, farmGasoilRows, farmExpenseRows] = await Promise.all([
    db
      .select()
      .from(pumpSessions)
      .where(eq(pumpSessions.fincaId, farmInput.id)),
    db
      .select()
      .from(gasoilLogs)
      .where(eq(gasoilLogs.fincaId, farmInput.id)),
    db
      .select()
      .from(expenses)
      .where(eq(expenses.fincaId, farmInput.id)),
  ]);

  const linkedPumpGasoilIds = new Set<string>();
  let pumpHours = 0;
  const nowMs = Date.now();

  for (const s of farmPumpRows) {
    if (s.gasoilRecordId) {
      linkedPumpGasoilIds.add(s.gasoilRecordId);
    }
    if (resetAt && s.startedAt < resetAt) continue;

    if (s.status === 'completed') {
      pumpHours += Number(s.hoursWorked) || 0;
    } else if (s.status === 'running') {
      const startMs = Date.parse(s.startedAt);
      if (Number.isFinite(startMs) && nowMs > startMs) {
        pumpHours += (nowMs - startMs) / (1000 * 60 * 60);
      }
    }
  }
  pumpHours = Number(pumpHours.toFixed(2));

  const nonPumpGasoilIds = new Set<string>();
  for (const g of farmGasoilRows) {
    if (isNonPumpEquipment(g.equipo)) {
      nonPumpGasoilIds.add(g.id);
    }
  }

  let registeredGallons = 0;
  for (const e of farmExpenseRows) {
    const catLower = String(e.categoria || '').trim().toLowerCase();
    if (catLower !== 'gasoil') continue;
    if (e.gasoilId && linkedPumpGasoilIds.has(e.gasoilId)) continue;
    if (e.gasoilId && nonPumpGasoilIds.has(e.gasoilId)) continue;
    if (resetAt) {
      if (e.createdAt && e.createdAt < resetAt) continue;
      if (!e.createdAt && resetDateOnly && e.fecha < resetDateOnly) continue;
    }
    registeredGallons += Math.max(0, Number(e.cantidad) || 0);
  }
  registeredGallons = Number(registeredGallons.toFixed(2));

  const expectedHoursFromGallons = Number((registeredGallons / rate).toFixed(2));
  const expectedGallonsFromHours = Number((pumpHours * rate).toFixed(2));
  const diffHours = Number((pumpHours - expectedHoursFromGallons).toFixed(2));
  const diffGallons = Number((registeredGallons - expectedGallonsFromHours).toFixed(2));
  const deviationPct =
    expectedHoursFromGallons > 0
      ? Number(((Math.abs(diffHours) / expectedHoursFromGallons) * 100).toFixed(1))
      : pumpHours > 0
      ? 100
      : 0;

  let status: PumpFuelAuditSummary['status'] = 'ok';
  let statusLabel = 'Rendimiento normal';
  let statusDetail =
    'El gasoil registrado coincide con las horas acumuladas en el Reloj de la Bomba.';

  if (registeredGallons === 0 && pumpHours === 0) {
    status = 'ok';
    statusLabel = 'Sin consumo registrado en el ciclo actual';
    statusDetail = `Tasa ${ISEKI_PUMP_BRAND}: ${rate.toFixed(4)} gal/h (1 gal = ${hoursPerGallon.toFixed(2)} h · Ref. ${ISEKI_REF_GALLONS} gal = ${ISEKI_REF_HOURS} h).`;
  } else if (registeredGallons > 0 && pumpHours === 0) {
    if (registeredGallons > 55) {
      status = 'underperforming';
      statusLabel = 'Alerta: Gasoil acumulado sin uso en el reloj';
      statusDetail = `Se registraron ${registeredGallons.toFixed(2)} gal (~${expectedHoursFromGallons.toFixed(2)} h esperadas), pero el reloj de bomba marca 0.00 h.`;
    } else {
      status = 'pending_hours';
      statusLabel = 'Combustible registrado · Esperando horas del reloj';
      statusDetail = `Hay ${registeredGallons.toFixed(2)} gal registrados que deben rendir ~${expectedHoursFromGallons.toFixed(2)} h (${rate.toFixed(2)} gal/h).`;
    }
  } else if (registeredGallons === 0 && pumpHours >= 1) {
    status = 'missing_gasoil';
    statusLabel = 'Alerta: Horas de bomba sin gasoil registrado';
    statusDetail = `El reloj acumula ${pumpHours.toFixed(2)} h (consumo est. ${expectedGallonsFromHours.toFixed(2)} gal) y no hay gasto de gasoil registrado en este ciclo.`;
  } else if (deviationPct >= 12 && (Math.abs(diffHours) >= 1 || Math.abs(diffGallons) >= 1.5)) {
    if (diffHours < 0) {
      status = 'underperforming';
      statusLabel = 'Alerta: Gasoil rindiendo MENOS horas de lo esperado';
      statusDetail = `Con ${registeredGallons.toFixed(2)} gal deberían lograrse ~${expectedHoursFromGallons.toFixed(2)} h, pero el reloj marca ${pumpHours.toFixed(2)} h (diferencia de ${Math.abs(diffHours).toFixed(2)} h / +${Math.abs(diffGallons).toFixed(2)} gal sin justificar).`;
    } else {
      status = 'overperforming';
      statusLabel = 'Alerta: Reloj marca MÁS horas que el gasoil registrado';
      statusDetail = `El reloj marca ${pumpHours.toFixed(2)} h (requiere ~${expectedGallonsFromHours.toFixed(2)} gal), superando los ${registeredGallons.toFixed(2)} gal registrados (~${expectedHoursFromGallons.toFixed(2)} h).`;
    }
  } else {
    status = 'ok';
    statusLabel = 'Rendimiento dentro del rango estimado';
    statusDetail = `${registeredGallons.toFixed(2)} gal registrados (~${expectedHoursFromGallons.toFixed(2)} h) frente a ${pumpHours.toFixed(2)} h reales del reloj.`;
  }

  return {
    fincaId: farmInput.id,
    fincaNombre: farmInput.nombre || 'Finca',
    gallonsPerHour: rate,
    hoursPerGallon,
    tank55ExpectedHours,
    auditResetAt: resetAt,
    registeredGallons,
    pumpHours,
    expectedHoursFromGallons,
    expectedGallonsFromHours,
    diffHours,
    diffGallons,
    deviationPct,
    status,
    statusLabel,
    statusDetail,
  };
}

export async function computeAllPumpFuelAudits(): Promise<PumpFuelAuditSummary[]> {
  try {
    const farmRows = await db
      .select()
      .from(farms)
      .where(eq(farms.usesPump, true))
      .orderBy(asc(farms.createdAt));

    const results: PumpFuelAuditSummary[] = [];
    for (const f of farmRows) {
      results.push(await computePumpFuelAuditForFarm(f));
    }
    return results;
  } catch (error) {
    console.error('Database query failed (computeAllPumpFuelAudits):', error);
    throw new Error('Error al calcular auditoría de gasoil de bomba.', { cause: error });
  }
}

export async function evaluatePumpFuelAlertForFarm(
  fincaId: string,
  triggerSource: 'gasoil_expense' | 'pump_stop' | 'manual'
): Promise<{
  audit: PumpFuelAuditSummary | null;
  newAlert: PumpFuelAlertRecord | null;
}> {
  try {
    const farmRows = await db
      .select()
      .from(farms)
      .where(eq(farms.id, fincaId))
      .limit(1);
    const farm = farmRows[0];
    if (!farm || !farm.usesPump) {
      return { audit: null, newAlert: null };
    }

    const audit = await computePumpFuelAuditForFarm(farm);

    let alertType: PumpFuelAlertType | null = null;
    if (audit.status === 'underperforming') {
      alertType =
        audit.pumpHours === 0 && audit.registeredGallons > 55
          ? 'missing_clock'
          : 'underperforming';
    } else if (audit.status === 'overperforming') {
      alertType = 'overperforming';
    } else if (audit.status === 'missing_gasoil' && triggerSource === 'pump_stop') {
      alertType = 'missing_gasoil';
    }

    if (!alertType) {
      return { audit, newAlert: null };
    }

    const dedupKey = `${fincaId}:${alertType}:${Math.round(
      audit.registeredGallons * 10
    )}:${Math.round(audit.pumpHours * 10)}`;

    const dismissedPumpKeysRaw = await getSystemMeta('dismissed_pump_fuel_dedup_keys');
    if (dismissedPumpKeysRaw) {
      try {
        const parsed = JSON.parse(dismissedPumpKeysRaw);
        if (Array.isArray(parsed) && parsed.includes(dedupKey)) {
          return { audit, newAlert: null };
        }
      } catch {
        // ignore invalid json
      }
    }

    const existingDup = await db
      .select()
      .from(pumpFuelAlerts)
      .where(eq(pumpFuelAlerts.dedupKey, dedupKey))
      .limit(1);

    if (existingDup[0]) {
      return { audit, newAlert: null };
    }

    const severity: 'critical' | 'warning' =
      audit.deviationPct >= 25 || Math.abs(audit.diffGallons) >= 15
        ? 'critical'
        : 'warning';

    const farmTitle = farm.nombre || 'Finca';
    const title =
      alertType === 'underperforming'
        ? `⚠️ Escape / Bajo rendimiento de gasoil en ${farmTitle}`
        : alertType === 'overperforming'
        ? `⚠️ Exceso de horas vs gasoil en ${farmTitle}`
        : alertType === 'missing_clock'
        ? `⚠️ Gasoil registrado sin uso de reloj en ${farmTitle}`
        : `⚠️ Horas de bomba sin gasoil registrado en ${farmTitle}`;

    const now = new Date().toISOString();
    const id = `pfuel-${crypto.randomUUID().slice(0, 8)}`;

    const inserted = await db
      .insert(pumpFuelAlerts)
      .values({
        id,
        fincaId: farm.id,
        fincaNombre: farmTitle,
        alertType,
        severity,
        title,
        message: audit.statusDetail,
        registeredGallons: audit.registeredGallons,
        pumpHours: audit.pumpHours,
        expectedHours: audit.expectedHoursFromGallons,
        expectedGallons: audit.expectedGallonsFromHours,
        diffHours: audit.diffHours,
        diffGallons: audit.diffGallons,
        deviationPct: audit.deviationPct,
        dedupKey,
        isRead: false,
        createdAt: now,
      })
      .returning();

    return {
      audit,
      newAlert: inserted[0] ? mapPumpFuelAlertRow(inserted[0]) : null,
    };
  } catch (error) {
    console.error('Failed to evaluate pump fuel alert:', error);
    return { audit: null, newAlert: null };
  }
}

export async function listPumpFuelAlerts(limitCount = 50): Promise<PumpFuelAlertRecord[]> {
  try {
    const rows = await db
      .select()
      .from(pumpFuelAlerts)
      .orderBy(desc(pumpFuelAlerts.createdAt))
      .limit(limitCount);
    return rows.map(mapPumpFuelAlertRow);
  } catch (error) {
    console.error('Database query failed (listPumpFuelAlerts):', error);
    throw new Error('Error al consultar alertas de gasoil de bomba.', { cause: error });
  }
}

export async function markPumpFuelAlertsRead(id?: string): Promise<void> {
  try {
    if (id) {
      await db
        .update(pumpFuelAlerts)
        .set({ isRead: true })
        .where(eq(pumpFuelAlerts.id, id));
    } else {
      await db.update(pumpFuelAlerts).set({ isRead: true });
    }
  } catch (error) {
    console.error('Database update failed (markPumpFuelAlertsRead):', error);
    throw new Error('Error al marcar alerta como leída.', { cause: error });
  }
}

export async function deletePumpFuelAlert(id: string): Promise<boolean> {
  try {
    const existing = await db
      .select({ id: pumpFuelAlerts.id, dedupKey: pumpFuelAlerts.dedupKey })
      .from(pumpFuelAlerts)
      .where(eq(pumpFuelAlerts.id, id))
      .limit(1);
    if (!existing[0]) return false;

    if (existing[0].dedupKey) {
      const raw = await getSystemMeta('dismissed_pump_fuel_dedup_keys');
      let list: string[] = [];
      try {
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          list = parsed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        list = [];
      }
      const next = Array.from(
        new Set([...list.filter((k) => k !== existing[0].dedupKey), existing[0].dedupKey])
      ).slice(-300);
      await setSystemMeta('dismissed_pump_fuel_dedup_keys', JSON.stringify(next));
    }

    await db.delete(pumpFuelAlerts).where(eq(pumpFuelAlerts.id, id));
    return true;
  } catch (error) {
    console.error('Database delete failed (deletePumpFuelAlert):', error);
    throw new Error('Error al eliminar la alerta de gasoil.', { cause: error });
  }
}

export async function resetFarmPumpAuditCycle(fincaId: string): Promise<string> {
  try {
    const now = new Date().toISOString();
    await db
      .update(farms)
      .set({ pumpAuditResetAt: now })
      .where(eq(farms.id, fincaId));
    return now;
  } catch (error) {
    console.error('Database update failed (resetFarmPumpAuditCycle):', error);
    throw new Error('Error al reiniciar ciclo de control de tanque.', { cause: error });
  }
}

// =========================================================================
// PUMP TANK REFILL & CONSUMPTION HISTORY (Iseki Yield Control & Harvest Chart)
// =========================================================================

export function mapPumpTankLogRow(
  r: typeof pumpTankLogs.$inferSelect
): PumpTankLogRecord {
  const verdictRaw = r.yieldVerdict;
  const yieldVerdict: PumpTankYieldVerdict =
    verdictRaw === 'rindio' || verdictRaw === 'no_rindio' ? verdictRaw : 'en_curso';
  const eventType: PumpTankEventType =
    r.eventType === 'tanque_gastado' ? 'tanque_gastado' : 'recarga';
  return {
    id: r.id,
    fincaId: r.fincaId,
    fincaNombre: r.fincaNombre,
    fecha: r.fecha,
    fechaFin: r.fechaFin || '',
    eventType,
    pumpBrand: r.pumpBrand || ISEKI_PUMP_BRAND,
    encargadoName: r.encargadoName,
    gallons: Number(r.gallons) || 0,
    hoursWorked: Number(r.hoursWorked) || 0,
    expectedRateGph: Number(r.expectedRateGph) || ISEKI_DEFAULT_GALLONS_PER_HOUR,
    expectedHours: Number(r.expectedHours) || 0,
    actualRateGph: Number(r.actualRateGph) || 0,
    efficiencyPct: Number(r.efficiencyPct) || 0,
    yieldVerdict,
    diffHours: Number(r.diffHours) || 0,
    diffGallons: Number(r.diffGallons) || 0,
    etapaCosecha: r.etapaCosecha || '',
    notas: r.notas || '',
    createdByUid: r.createdByUid || '',
    createdByName: r.createdByName || '',
    createdAt: r.createdAt,
  };
}

export async function listPumpTankLogs(
  fincaIdFilter?: string
): Promise<PumpTankLogRecord[]> {
  try {
    const rows =
      fincaIdFilter && fincaIdFilter !== 'all'
        ? await db
            .select()
            .from(pumpTankLogs)
            .where(eq(pumpTankLogs.fincaId, fincaIdFilter))
            .orderBy(desc(pumpTankLogs.fecha), desc(pumpTankLogs.createdAt))
        : await db
            .select()
            .from(pumpTankLogs)
            .orderBy(desc(pumpTankLogs.fecha), desc(pumpTankLogs.createdAt));
    return rows.map(mapPumpTankLogRow);
  } catch (error) {
    console.error('Database query failed (listPumpTankLogs):', error);
    throw new Error('Error al consultar historial de tanques de bomba.', { cause: error });
  }
}

export async function getPumpTankLogById(
  id: string
): Promise<PumpTankLogRecord | null> {
  try {
    const rows = await db
      .select()
      .from(pumpTankLogs)
      .where(eq(pumpTankLogs.id, id))
      .limit(1);
    return rows[0] ? mapPumpTankLogRow(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed (getPumpTankLogById):', error);
    throw new Error('Error al consultar registro de tanque.', { cause: error });
  }
}

export async function createPumpTankLog(input: {
  farm: Farm;
  eventType: PumpTankEventType;
  fecha: string;
  fechaFin?: string | null;
  encargadoName: string;
  pumpBrand?: string;
  gallons: number;
  hoursWorked: number;
  expectedRateGph?: number;
  etapaCosecha?: string;
  notas?: string;
  createdByUid: string;
  createdByName: string;
}): Promise<PumpTankLogRecord> {
  try {
    const now = new Date().toISOString();
    const id = `ptank-${crypto.randomUUID().slice(0, 8)}`;
    const rate =
      Number(input.expectedRateGph) > 0
        ? Number(input.expectedRateGph)
        : Number(input.farm.pumpGallonsPerHour) > 0
        ? Number(input.farm.pumpGallonsPerHour)
        : ISEKI_DEFAULT_GALLONS_PER_HOUR;
    const evalRes = evaluateTankPerformance({
      gallons: input.gallons,
      hoursWorked: input.hoursWorked,
      expectedRateGph: rate,
    });

    const inserted = await db
      .insert(pumpTankLogs)
      .values({
        id,
        fincaId: input.farm.id,
        fincaNombre: input.farm.nombre || 'Finca',
        eventType: input.eventType,
        fecha: input.fecha,
        fechaFin: input.fechaFin ? String(input.fechaFin).trim() : '',
        encargadoName: String(input.encargadoName || input.farm.encargado || 'Encargado').trim(),
        pumpBrand: String(input.pumpBrand || ISEKI_PUMP_BRAND).trim() || ISEKI_PUMP_BRAND,
        gallons: Number(input.gallons) || 0,
        hoursWorked: Number(input.hoursWorked) || 0,
        expectedRateGph: rate,
        expectedHours: evalRes.expectedHours,
        actualRateGph: evalRes.actualRateGph,
        efficiencyPct: evalRes.efficiencyPct,
        yieldVerdict: evalRes.yieldVerdict,
        diffHours: evalRes.diffHours,
        diffGallons: evalRes.diffGallons,
        etapaCosecha: String(input.etapaCosecha ?? input.farm.etapaActual ?? '').trim(),
        notas: String(input.notas || '').trim(),
        createdByUid: input.createdByUid,
        createdByName: input.createdByName,
        createdAt: now,
      })
      .returning();

    return mapPumpTankLogRow(inserted[0]);
  } catch (error) {
    console.error('Database insert failed (createPumpTankLog):', error);
    throw new Error('Error al registrar tanque de gasoil de la bomba.', { cause: error });
  }
}

export async function updatePumpTankLog(
  id: string,
  existing: PumpTankLogRecord,
  input: {
    eventType?: PumpTankEventType;
    fecha?: string;
    fechaFin?: string | null;
    encargadoName?: string;
    pumpBrand?: string;
    gallons?: number;
    hoursWorked?: number;
    expectedRateGph?: number;
    etapaCosecha?: string;
    notas?: string;
  }
): Promise<PumpTankLogRecord | null> {
  try {
    const gallons =
      input.gallons !== undefined ? Number(input.gallons) : existing.gallons;
    const hoursWorked =
      input.hoursWorked !== undefined ? Number(input.hoursWorked) : existing.hoursWorked;
    const expectedRateGph =
      input.expectedRateGph !== undefined && Number(input.expectedRateGph) > 0
        ? Number(input.expectedRateGph)
        : existing.expectedRateGph > 0
        ? existing.expectedRateGph
        : ISEKI_DEFAULT_GALLONS_PER_HOUR;

    const evalRes = evaluateTankPerformance({
      gallons,
      hoursWorked,
      expectedRateGph,
    });

    const updated = await db
      .update(pumpTankLogs)
      .set({
        eventType: input.eventType ?? existing.eventType,
        fecha: input.fecha !== undefined ? String(input.fecha).trim() : existing.fecha,
        fechaFin:
          input.fechaFin !== undefined
            ? input.fechaFin
              ? String(input.fechaFin).trim()
              : ''
            : existing.fechaFin,
        encargadoName:
          input.encargadoName !== undefined
            ? String(input.encargadoName).trim()
            : existing.encargadoName,
        pumpBrand:
          input.pumpBrand !== undefined
            ? String(input.pumpBrand).trim() || ISEKI_PUMP_BRAND
            : existing.pumpBrand,
        gallons,
        hoursWorked,
        expectedRateGph,
        expectedHours: evalRes.expectedHours,
        actualRateGph: evalRes.actualRateGph,
        efficiencyPct: evalRes.efficiencyPct,
        yieldVerdict: evalRes.yieldVerdict,
        diffHours: evalRes.diffHours,
        diffGallons: evalRes.diffGallons,
        etapaCosecha:
          input.etapaCosecha !== undefined
            ? String(input.etapaCosecha).trim()
            : existing.etapaCosecha,
        notas: input.notas !== undefined ? String(input.notas).trim() : existing.notas,
      })
      .where(eq(pumpTankLogs.id, id))
      .returning();

    return updated[0] ? mapPumpTankLogRow(updated[0]) : null;
  } catch (error) {
    console.error('Database update failed (updatePumpTankLog):', error);
    throw new Error('Error al actualizar registro de tanque de bomba.', { cause: error });
  }
}

// =========================================================================
// AI STAGE-FREQUENCY RULES, DUPLICATE DETECTION & CHAT HISTORY
// =========================================================================

const STAGE_RULES_META_KEY = 'ai_stage_frequency_rules_v1';
const AI_CHAT_HISTORY_KEY_PREFIX = 'ai_chat_history_v1_';

function normalizeSearchToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildDefaultStageActivityRules(): StageActivityRule[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'rule-semillas',
      label: 'Compra de Semillas',
      categoria: 'Semillas',
      keywords: ['semilla', 'semillas', 'funda de semilla', 'arroz semilla'],
      mode: 'once_per_stage',
      source: 'system_default',
      timesTriggered: 0,
      notes: 'Normalmente la semilla de una etapa se compra una sola vez al iniciar la siembra (salvo resiembra o faltante).',
      updatedAt: now,
    },
    {
      id: 'rule-arrendamiento',
      label: 'Arrendamiento / Renta de Tierra',
      categoria: 'Arrendamiento',
      keywords: ['arrendamiento', 'renta', 'alquiler de tierra', 'alquiler finca'],
      mode: 'once_per_stage',
      source: 'system_default',
      timesTriggered: 0,
      notes: 'El pago de arrendamiento de la parcela normalmente se liquida una vez por etapa o ciclo.',
      updatedAt: now,
    },
    {
      id: 'rule-arada',
      label: 'Arada / Corte de Tierra',
      categoria: 'Preparación de terreno',
      keywords: ['arada', 'arado', 'corte de tierra', 'pase de rastra', 'rastrillo'],
      mode: 'once_per_stage',
      source: 'system_default',
      timesTriggered: 0,
      notes: 'La arada o corte inicial de tierra se realiza una vez por etapa antes del fangueo.',
      updatedAt: now,
    },
    {
      id: 'rule-nivelacion',
      label: 'Nivelación de Terreno',
      categoria: 'Preparación de terreno',
      keywords: ['nivelacion', 'nivelado', 'laceria', 'laser'],
      mode: 'once_per_stage',
      source: 'system_default',
      timesTriggered: 0,
      notes: 'La nivelación de muros o piso se hace una sola vez por etapa.',
      updatedAt: now,
    },
    {
      id: 'rule-fangueo',
      label: 'Fangueo de Siembra',
      categoria: 'Preparación de terreno',
      keywords: ['fangueo', 'fango', 'batido'],
      mode: 'once_per_stage',
      source: 'system_default',
      timesTriggered: 0,
      notes: 'El fangueo final previo a la siembra ocurre una vez por etapa.',
      updatedAt: now,
    },
    {
      id: 'rule-siembra',
      label: 'Labor de Siembra / Voleo',
      categoria: 'Preparación de terreno',
      keywords: ['siembra', 'voleo de semilla', 'regada de semilla', 'regado de semilla'],
      mode: 'once_per_stage',
      source: 'system_default',
      timesTriggered: 0,
      notes: 'La labor principal de siembra se registra una vez por etapa.',
      updatedAt: now,
    },
  ];
}

export async function getStageActivityRules(): Promise<StageActivityRule[]> {
  const raw = await getSystemMeta(STAGE_RULES_META_KEY);
  if (!raw) {
    const defaults = buildDefaultStageActivityRules();
    await setSystemMeta(STAGE_RULES_META_KEY, JSON.stringify(defaults));
    return defaults;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const defaults = buildDefaultStageActivityRules();
      await setSystemMeta(STAGE_RULES_META_KEY, JSON.stringify(defaults));
      return defaults;
    }
    return parsed.map((r: any) => ({
      id: String(r.id || `rule-${crypto.randomUUID().slice(0, 8)}`),
      label: String(r.label || 'Labor').trim(),
      categoria: String(r.categoria || 'General').trim(),
      keywords: Array.isArray(r.keywords)
        ? r.keywords.map((k: any) => normalizeSearchToken(String(k || ''))).filter(Boolean)
        : [],
      mode: r.mode === 'repeatable' ? 'repeatable' : 'once_per_stage',
      source:
        r.source === 'ai_learned' || r.source === 'user_confirmed'
          ? r.source
          : 'system_default',
      timesTriggered: Number(r.timesTriggered) || 0,
      notes: String(r.notes || '').trim(),
      updatedAt: String(r.updatedAt || new Date().toISOString()),
    }));
  } catch {
    const defaults = buildDefaultStageActivityRules();
    await setSystemMeta(STAGE_RULES_META_KEY, JSON.stringify(defaults));
    return defaults;
  }
}

export async function upsertStageActivityRule(input: {
  id?: string;
  label: string;
  categoria?: string;
  keywords?: string[];
  mode: StageRuleMode;
  source?: StageActivityRule['source'];
  notes?: string;
}): Promise<{ rule: StageActivityRule; rules: StageActivityRule[] }> {
  const rules = await getStageActivityRules();
  const cleanLabel = String(input.label || '').trim();
  if (!cleanLabel) {
    throw new Error('El nombre de la labor o compra es obligatorio.');
  }
  const normLabel = normalizeSearchToken(cleanLabel);
  const cleanCat = String(input.categoria || 'General').trim() || 'General';
  const rawKeywords = Array.isArray(input.keywords) ? input.keywords : [];
  const mergedKeywords = Array.from(
    new Set(
      [normLabel, ...rawKeywords.map((k) => normalizeSearchToken(k))]
        .filter((k) => k.length >= 3)
    )
  );
  const now = new Date().toISOString();

  const existingIdx = rules.findIndex(
    (r) =>
      (input.id && r.id === input.id) ||
      normalizeSearchToken(r.label) === normLabel ||
      (r.categoria !== 'General' &&
        r.categoria !== 'Otros gastos' &&
        r.categoria !== 'Preparación de terreno' &&
        normalizeSearchToken(r.categoria) === normLabel)
  );

  let savedRule: StageActivityRule;
  if (existingIdx >= 0) {
    const prev = rules[existingIdx];
    savedRule = {
      ...prev,
      label: cleanLabel || prev.label,
      categoria: cleanCat || prev.categoria,
      keywords:
        mergedKeywords.length > 0
          ? Array.from(new Set([...prev.keywords, ...mergedKeywords]))
          : prev.keywords,
      mode: input.mode === 'repeatable' ? 'repeatable' : 'once_per_stage',
      source: input.source || prev.source || 'user_confirmed',
      notes: input.notes !== undefined ? String(input.notes).trim() : prev.notes,
      updatedAt: now,
    };
    rules[existingIdx] = savedRule;
  } else {
    savedRule = {
      id: input.id || `rule-${crypto.randomUUID().slice(0, 8)}`,
      label: cleanLabel,
      categoria: cleanCat,
      keywords: mergedKeywords.length > 0 ? mergedKeywords : [normLabel],
      mode: input.mode === 'repeatable' ? 'repeatable' : 'once_per_stage',
      source: input.source || 'user_confirmed',
      timesTriggered: 0,
      notes: String(input.notes || '').trim(),
      updatedAt: now,
    };
    rules.unshift(savedRule);
  }

  await setSystemMeta(STAGE_RULES_META_KEY, JSON.stringify(rules));
  return { rule: savedRule, rules };
}

export async function deleteStageActivityRule(id: string): Promise<StageActivityRule[]> {
  const rules = await getStageActivityRules();
  const filtered = rules.filter((r) => r.id !== id);
  await setSystemMeta(STAGE_RULES_META_KEY, JSON.stringify(filtered));
  return filtered;
}

export async function incrementStageRuleTrigger(ruleId: string): Promise<void> {
  if (!ruleId) return;
  const rules = await getStageActivityRules();
  const idx = rules.findIndex((r) => r.id === ruleId);
  if (idx >= 0) {
    rules[idx] = {
      ...rules[idx],
      timesTriggered: (rules[idx].timesTriggered || 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    await setSystemMeta(STAGE_RULES_META_KEY, JSON.stringify(rules));
  }
}

function recordMatchesStageRule(
  rule: StageActivityRule,
  candidate: {
    categoria?: string;
    actividad?: string;
    descripcion?: string;
    productoComercial?: string;
  }
): boolean {
  const catNorm = normalizeSearchToken(candidate.categoria || '');
  const ruleCatNorm = normalizeSearchToken(rule.categoria || '');
  const textNorm = normalizeSearchToken(
    [
      candidate.categoria || '',
      candidate.actividad || '',
      candidate.descripcion || '',
      candidate.productoComercial || '',
    ].join(' ')
  );

  // Specific category match (skip broad buckets so 'Preparación de terreno' doesn't confuse arada vs nivelación)
  const broadCategories = new Set([
    'preparacion de terreno',
    'otros gastos',
    'limpieza manual',
    'aplicaciones',
    'agroquimicos',
    'fertilizantes',
    'general',
  ]);
  if (ruleCatNorm && !broadCategories.has(ruleCatNorm) && catNorm === ruleCatNorm) {
    return true;
  }

  if (!textNorm) return false;
  return rule.keywords.some((kw) => {
    const cleanKw = normalizeSearchToken(kw);
    return cleanKw.length >= 3 && textNorm.includes(cleanKw);
  });
}

function stagesMatchForDuplicate(stageA: string, stageB: string): boolean {
  const a = normalizeSearchToken(stageA);
  const b = normalizeSearchToken(stageB);
  if (!a || !b) return true;
  return a === b;
}

export async function findStageDuplicateMatches(params: {
  fincaId: string;
  etapa?: string;
  campo?: string;
  categoria?: string;
  actividad?: string;
  descripcion?: string;
  productoComercial?: string;
  excludeExpenseId?: string;
  excludeApplicationId?: string;
}): Promise<StageDuplicateCheckResult> {
  const rules = await getStageActivityRules();
  const onceRules = rules.filter((r) => r.mode === 'once_per_stage');

  const matchedRule = onceRules.find((r) =>
    recordMatchesStageRule(r, {
      categoria: params.categoria,
      actividad: params.actividad,
      descripcion: params.descripcion,
      productoComercial: params.productoComercial,
    })
  );

  if (!matchedRule) {
    return {
      hasWarning: false,
      rule: null,
      questionPrompt: '',
      matches: [],
    };
  }

  const farm = await getFarmById(params.fincaId);
  const effectiveStage = String(params.etapa || farm?.etapaActual || '').trim();

  const [farmExpenseRows, farmAppRows] = await Promise.all([
    db
      .select()
      .from(expenses)
      .where(eq(expenses.fincaId, params.fincaId))
      .orderBy(desc(expenses.fecha), desc(expenses.createdAt)),
    db
      .select()
      .from(applications)
      .where(eq(applications.fincaId, params.fincaId))
      .orderBy(desc(applications.fecha), desc(applications.createdAt)),
  ]);

  const matches: StageDuplicateMatch[] = [];

  for (const row of farmExpenseRows) {
    if (params.excludeExpenseId && row.id === params.excludeExpenseId) continue;
    if (!stagesMatchForDuplicate(row.etapa, effectiveStage)) continue;
    if (
      recordMatchesStageRule(matchedRule, {
        categoria: row.categoria,
        actividad: row.actividad,
        descripcion: row.descripcion,
      })
    ) {
      matches.push({
        recordType: 'expense',
        id: row.id,
        fecha: row.fecha,
        fincaId: row.fincaId,
        fincaNombre: row.fincaNombre || farm?.nombre || 'Finca',
        campo: row.campo || 'General',
        etapa: row.etapa || effectiveStage || 'Etapa actual',
        categoria: row.categoria,
        actividad: row.actividad || row.categoria,
        descripcion: row.descripcion || row.actividad || row.categoria,
        cantidad: Number(row.cantidad) || 0,
        unidad: row.unidad || 'unidad',
        importe: Number(row.importe) || 0,
      });
    }
  }

  for (const row of farmAppRows) {
    if (params.excludeApplicationId && row.id === params.excludeApplicationId) continue;
    if (!stagesMatchForDuplicate(row.etapa, effectiveStage)) continue;
    if (
      recordMatchesStageRule(matchedRule, {
        categoria: row.categoriaProducto,
        actividad: row.productoComercial,
        descripcion: row.observaciones,
        productoComercial: row.productoComercial,
      })
    ) {
      // Avoid double counting if already captured via linked productExpenseId
      if (row.productExpenseId && matches.some((m) => m.id === row.productExpenseId)) {
        continue;
      }
      matches.push({
        recordType: 'application',
        id: row.id,
        fecha: row.fecha,
        fincaId: row.fincaId,
        fincaNombre: row.fincaNombre || farm?.nombre || 'Finca',
        campo: row.campo || 'General',
        etapa: row.etapa || effectiveStage || 'Etapa actual',
        categoria: row.categoriaProducto,
        actividad: row.productoComercial,
        descripcion: row.productoComercial,
        cantidad: Number(row.cantidadProducto) || 0,
        unidad: row.unidadProducto || 'unidad',
        importe: Number(row.costoTotal) || 0,
      });
    }
  }

  if (matches.length === 0) {
    return {
      hasWarning: false,
      rule: matchedRule,
      questionPrompt: '',
      matches: [],
    };
  }

  const latest = matches[0];
  const amountFormatted = `RD$${Math.round(latest.importe).toLocaleString('en-US')}`;
  const qtyText =
    latest.cantidad > 0 ? `${latest.cantidad} ${latest.unidad}` : 'registro previo';
  const stageText = latest.etapa ? ` en ${latest.etapa}` : '';
  const campoText = latest.campo && latest.campo !== 'General' ? ` (${latest.campo})` : '';
  const questionPrompt =
    `Posible duplicado en ${matchedRule.label}: ya habías registrado "${latest.descripcion}" el ${latest.fecha} (${qtyText}, ${amountFormatted}) en ${latest.fincaNombre}${campoText}${stageText}. ¿No hay algún error o se está duplicando? Confirma si fue un faltante/complemento o si prefieres cancelar.`;

  return {
    hasWarning: true,
    rule: matchedRule,
    questionPrompt,
    matches: matches.slice(0, 6),
  };
}

export async function getAiChatHistory(uid: string): Promise<AiAssistantChatMessage[]> {
  const key = `${AI_CHAT_HISTORY_KEY_PREFIX}${uid}`;
  const raw = await getSystemMeta(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveAiChatHistory(
  uid: string,
  messages: AiAssistantChatMessage[]
): Promise<void> {
  const key = `${AI_CHAT_HISTORY_KEY_PREFIX}${uid}`;
  const trimmed = messages.slice(-40);
  await setSystemMeta(key, JSON.stringify(trimmed));
}

export async function clearAiChatHistory(uid: string): Promise<void> {
  const key = `${AI_CHAT_HISTORY_KEY_PREFIX}${uid}`;
  await setSystemMeta(key, JSON.stringify([]));
}

export async function getScopedAssistantDataset(user: AppUser): Promise<{
  farms: Farm[];
  expenses: Expense[];
  applications: ApplicationRecord[];
  gasoil: GasoilRecord[];
  production: ProductionRecord[];
  settlementItems: SettlementItem[];
  pumpSessions: PumpSessionRecord[];
  pumpTankLogs: PumpTankLogRecord[];
  dailyLogs: DailyLogRecord[];
  varietiesCatalog: RiceVariety[];
  financingConfig: FinancingConfig;
}> {
  const [
    farmRows,
    expRows,
    appRows,
    gasRows,
    prodRows,
    setRows,
    pumpRows,
    tankRows,
    dailyLogsList,
    varietyRows,
    financingConfig,
  ] = await Promise.all([
    db.select().from(farms).orderBy(asc(farms.nombre)),
    db.select().from(expenses).orderBy(desc(expenses.fecha), desc(expenses.createdAt)),
    db.select().from(applications).orderBy(desc(applications.fecha), desc(applications.createdAt)),
    db.select().from(gasoilLogs).orderBy(desc(gasoilLogs.fecha), desc(gasoilLogs.createdAt)),
    db.select().from(productionLogs).orderBy(desc(productionLogs.fechaCosecha), desc(productionLogs.createdAt)),
    db.select().from(settlementItems).orderBy(desc(settlementItems.fecha), desc(settlementItems.createdAt)),
    db.select().from(pumpSessions).orderBy(desc(pumpSessions.startedAt)),
    db.select().from(pumpTankLogs).orderBy(desc(pumpTankLogs.fecha), desc(pumpTankLogs.createdAt)),
    listDailyLogsForUser(user),
    db.select().from(riceVarieties).orderBy(asc(riceVarieties.nombre)),
    getFinancingConfig(),
  ]);

  const scopedFarms = farmRows.map(mapFarmRow).filter((f) => canAccessFarmRecord(user, f.id));
  const allowedIds = new Set(scopedFarms.map((f) => f.id));

  return {
    farms: scopedFarms,
    expenses: expRows.map(mapExpenseRow).filter((r) => allowedIds.has(r.fincaId)),
    applications: appRows.map(mapApplicationRow).filter((r) => allowedIds.has(r.fincaId)),
    gasoil: gasRows.map(mapGasoilRow).filter((r) => allowedIds.has(r.fincaId)),
    production: prodRows.map(mapProductionRow).filter((r) => allowedIds.has(r.fincaId)),
    settlementItems: setRows.map(mapSettlementRow).filter((r) => allowedIds.has(r.fincaId)),
    pumpSessions: pumpRows.map(mapPumpSessionRow).filter((r) => allowedIds.has(r.fincaId)),
    pumpTankLogs: tankRows.map(mapPumpTankLogRow).filter((r) => allowedIds.has(r.fincaId)),
    dailyLogs: dailyLogsList,
    varietiesCatalog: varietyRows.map(mapVarietyRow),
    financingConfig,
  };
}

// =========================================================================
// CROP MANAGEMENT KNOWLEDGE MEMORY (Automatic + User-Taught Learning)
// =========================================================================

const CROP_KNOWLEDGE_META_KEY = 'agro_crop_knowledge_memory';
const VALID_KNOWLEDGE_TOPICS: CropKnowledgeTopic[] = [
  'variedad_ciclo',
  'fertilizacion',
  'control_plagas',
  'preparacion_suelo',
  'riego_bomba',
  'cosecha_rendimiento',
  'manejo_general',
];

function sanitizeKnowledgeTopic(raw: unknown): CropKnowledgeTopic {
  const s = String(raw || '').trim();
  if (s === 'siembra_variedad') return 'variedad_ciclo';
  if (s === 'preparacion') return 'preparacion_suelo';
  if (s === 'cosecha') return 'cosecha_rendimiento';
  if (s === 'costos' || s === 'leccion_general') return 'manejo_general';
  return VALID_KNOWLEDGE_TOPICS.includes(s as CropKnowledgeTopic)
    ? (s as CropKnowledgeTopic)
    : 'manejo_general';
}

function sortCropKnowledge(items: CropKnowledgeItem[]): CropKnowledgeItem[] {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.source !== b.source) return a.source !== 'auto_dataset' ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export async function getCropKnowledgeItems(): Promise<CropKnowledgeItem[]> {
  const raw = await getSystemMeta(CROP_KNOWLEDGE_META_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list: CropKnowledgeItem[] = parsed
      .filter((x: any) => x && typeof x.title === 'string' && typeof x.summary === 'string')
      .map((x: any) => ({
        id: String(x.id || `know-${crypto.randomUUID().slice(0, 8)}`),
        topic: sanitizeKnowledgeTopic(x.topic),
        farmId: x.farmId ? String(x.farmId) : x.fincaId ? String(x.fincaId) : null,
        farmName: x.farmName
          ? String(x.farmName).trim()
          : x.fincaNombre
          ? String(x.fincaNombre).trim()
          : null,
        varietyName: x.varietyName ? String(x.varietyName).trim() : null,
        stage: x.stage
          ? String(x.stage).trim()
          : x.etapa
          ? String(x.etapa).trim()
          : null,
        title: String(x.title).trim(),
        summary: String(x.summary).trim(),
        metricsText: x.metricsText ? String(x.metricsText).trim() : '',
        keywords: Array.isArray(x.keywords)
          ? x.keywords.map((k: any) => String(k || '').trim()).filter(Boolean)
          : [],
        source:
          x.source === 'auto_dataset' || x.source === 'auto_learned'
            ? 'auto_dataset'
            : x.source === 'ai_learned'
            ? 'ai_learned'
            : 'user_taught',
        confidence: x.confidence === 'medium' ? 'medium' : 'high',
        confidenceCount: Math.max(1, Number(x.confidenceCount) || 1),
        pinned: Boolean(x.pinned),
        updatedAt: String(x.updatedAt || new Date().toISOString()),
      }));
    return sortCropKnowledge(list);
  } catch {
    return [];
  }
}

async function saveCropKnowledgeItems(items: CropKnowledgeItem[]): Promise<CropKnowledgeItem[]> {
  const sorted = sortCropKnowledge(items);
  const manual = sorted.filter((i) => i.source !== 'auto_dataset' || i.pinned);
  const auto = sorted.filter((i) => i.source === 'auto_dataset' && !i.pinned).slice(0, 30);
  const trimmed = sortCropKnowledge([...manual.slice(0, 50), ...auto]);
  await setSystemMeta(CROP_KNOWLEDGE_META_KEY, JSON.stringify(trimmed));
  return trimmed;
}

export async function upsertCropKnowledgeItem(input: {
  id?: string;
  topic?: CropKnowledgeTopic | string;
  farmId?: string | null;
  farmName?: string | null;
  varietyName?: string | null;
  stage?: string | null;
  title: string;
  summary: string;
  metricsText?: string;
  keywords?: string[];
  source?: 'auto_dataset' | 'user_taught' | 'ai_learned';
  confidence?: 'high' | 'medium';
  pinned?: boolean;
}): Promise<{ item: CropKnowledgeItem; items: CropKnowledgeItem[]; action: 'learned' | 'updated' }> {
  const existingList = await getCropKnowledgeItems();
  const now = new Date().toISOString();
  const cleanTitle = String(input.title || '').trim();
  const cleanSummary = String(input.summary || '').trim();
  const topic = sanitizeKnowledgeTopic(input.topic);
  const farmId = input.farmId ? String(input.farmId).trim() : null;
  const farmName = input.farmName ? String(input.farmName).trim() : null;
  const normKey = normalizeSearchToken(`${cleanTitle} ${farmId || 'global'} ${topic}`);

  const idx = existingList.findIndex(
    (it) =>
      (input.id && it.id === input.id) ||
      normalizeSearchToken(`${it.title} ${it.farmId || 'global'} ${it.topic}`) === normKey
  );

  const mergedKeywords = Array.from(
    new Set(
      [
        ...(input.keywords || []).map((k) => normalizeSearchToken(k)),
        ...normalizeSearchToken(cleanTitle).split(' ').filter((w) => w.length >= 3),
      ].filter(Boolean)
    )
  ).slice(0, 12);

  let saved: CropKnowledgeItem;
  let action: 'learned' | 'updated' = 'learned';

  if (idx >= 0) {
    const prev = existingList[idx];
    action = 'updated';
    saved = {
      ...prev,
      topic,
      farmId: farmId ?? prev.farmId ?? null,
      farmName: farmName ?? prev.farmName ?? null,
      varietyName:
        input.varietyName !== undefined
          ? input.varietyName
            ? String(input.varietyName).trim()
            : null
          : prev.varietyName ?? null,
      stage:
        input.stage !== undefined
          ? input.stage
            ? String(input.stage).trim()
            : null
          : prev.stage ?? null,
      title: cleanTitle || prev.title,
      summary: cleanSummary || prev.summary,
      metricsText:
        input.metricsText !== undefined ? String(input.metricsText).trim() : prev.metricsText || '',
      keywords: mergedKeywords.length > 0 ? mergedKeywords : prev.keywords,
      source:
        prev.source === 'user_taught' || input.source === 'user_taught'
          ? 'user_taught'
          : input.source === 'ai_learned' || prev.source === 'ai_learned'
          ? 'ai_learned'
          : 'auto_dataset',
      confidence: input.confidence || prev.confidence || 'high',
      confidenceCount: (prev.confidenceCount || 1) + 1,
      pinned: input.pinned !== undefined ? Boolean(input.pinned) : prev.pinned,
      updatedAt: now,
    };
    existingList[idx] = saved;
  } else {
    saved = {
      id: input.id || `know-${crypto.randomUUID().slice(0, 8)}`,
      topic,
      farmId,
      farmName,
      varietyName: input.varietyName ? String(input.varietyName).trim() : null,
      stage: input.stage ? String(input.stage).trim() : null,
      title: cleanTitle,
      summary: cleanSummary,
      metricsText: input.metricsText ? String(input.metricsText).trim() : '',
      keywords: mergedKeywords,
      source:
        input.source === 'auto_dataset'
          ? 'auto_dataset'
          : input.source === 'ai_learned'
          ? 'ai_learned'
          : 'user_taught',
      confidence: input.confidence === 'medium' ? 'medium' : 'high',
      confidenceCount: 1,
      pinned: Boolean(input.pinned),
      updatedAt: now,
    };
    existingList.unshift(saved);
  }

  const items = await saveCropKnowledgeItems(existingList);
  return { item: saved, items, action };
}

export async function deleteCropKnowledgeItem(id: string): Promise<CropKnowledgeItem[]> {
  const existing = await getCropKnowledgeItems();
  const filtered = existing.filter((i) => i.id !== id);
  return await saveCropKnowledgeItems(filtered);
}

function diffDaysSafe(startIso: string, endIso: string): number | null {
  if (!startIso || !endIso) return null;
  const s = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const e = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  return Math.round((e - s) / 86400000);
}

export async function syncAutoCropKnowledgeFromDataset(
  user: AppUser
): Promise<CropKnowledgeItem[]> {
  const [dataset, currentItems] = await Promise.all([
    getScopedAssistantDataset(user),
    getCropKnowledgeItems(),
  ]);

  const preservedManual = currentItems.filter((i) => i.source !== 'auto_dataset' || i.pinned);
  const now = new Date().toISOString();
  const autoItems: CropKnowledgeItem[] = [];

  for (const farm of dataset.farms) {
    const fExp = dataset.expenses.filter((e) => e.fincaId === farm.id);
    const fApp = dataset.applications.filter((a) => a.fincaId === farm.id);
    const fProd = dataset.production.filter((p) => p.fincaId === farm.id);
    const fTanks = dataset.pumpTankLogs.filter((t) => t.fincaId === farm.id);
    const area =
      Number(farm.areaTotalTareas) ||
      (Array.isArray(farm.campos)
        ? farm.campos.reduce((s, c) => s + (Number(c.areaTareas) || 0), 0)
        : 0);

    // 1. Variety & sowing cycle knowledge
    if (farm.variedades.length > 0 || farm.fechaSiembra) {
      const vars = farm.variedades.length > 0 ? farm.variedades.join(', ') : 'Sin variedad';
      const diasTranscurridos = farm.fechaSiembra
        ? diffDaysSafe(farm.fechaSiembra, now.slice(0, 10))
        : null;
      autoItems.push({
        id: `auto-siembra-${farm.id}`,
        topic: 'variedad_ciclo',
        farmId: farm.id,
        farmName: farm.nombre || 'Finca',
        varietyName: farm.variedades[0] || null,
        stage: farm.etapaActual || 'General',
        title: `Manejo de siembra y variedades en ${farm.nombre || 'Finca'}`,
        summary: `Variedades sembradas: ${vars}. ${
          farm.fechaSiembra ? `Fecha de siembra: ${farm.fechaSiembra}.` : ''
        } ${
          diasTranscurridos !== null && diasTranscurridos >= 0
            ? `Edad aproximada actual: ${diasTranscurridos} días.`
            : ''
        } ${
          farm.fechaEstCosecha ? `Cosecha estimada: ${farm.fechaEstCosecha}.` : ''
        }`.trim(),
        metricsText: `${area} tareas · ${farm.campos?.length || 0} campos`,
        keywords: ['siembra', 'variedad', ...farm.variedades.map((v) => normalizeSearchToken(v))],
        source: 'auto_dataset',
        confidence: 'high',
        confidenceCount: Math.max(1, farm.variedades.length),
        pinned: false,
        updatedAt: now,
      });
    }

    // 2. Fertilization & Agrochemical applications patterns
    const fertApps = fApp.filter((a) =>
      /fertiliz/i.test(`${a.categoriaProducto} ${a.productoComercial}`)
    );
    const agroApps = fApp.filter((a) =>
      !/fertiliz/i.test(`${a.categoriaProducto} ${a.productoComercial}`)
    );
    const fertExpenses = fExp.filter((e) => e.categoria === 'Fertilizantes');

    if (fertApps.length > 0 || fertExpenses.length > 0) {
      const products = Array.from(
        new Set([
          ...fertApps.map((a) => a.productoComercial),
          ...fertExpenses.map((e) => e.actividad || e.descripcion),
        ])
      )
        .filter(Boolean)
        .slice(0, 6);
      const dasList = [...fertApps, ...fertExpenses]
        .map((r) => (farm.fechaSiembra ? diffDaysSafe(farm.fechaSiembra, r.fecha) : null))
        .filter((d): d is number => d !== null && d >= 0 && d <= 160);
      const avgDas =
        dasList.length > 0
          ? Math.round(dasList.reduce((s, d) => s + d, 0) / dasList.length)
          : null;
      const totalFertCost =
        fertExpenses.reduce((s, e) => s + (Number(e.importe) || 0), 0) ||
        fertApps.reduce((s, a) => s + (Number(a.costoTotal) || 0), 0);

      autoItems.push({
        id: `auto-fert-${farm.id}`,
        topic: 'fertilizacion',
        farmId: farm.id,
        farmName: farm.nombre || 'Finca',
        stage: farm.etapaActual || 'General',
        title: `Patrón de fertilización en ${farm.nombre || 'Finca'}`,
        summary: `Insumos frecuentes: ${products.join(', ') || 'Fertilizantes registrados'}.${
          avgDas !== null
            ? ` En promedio se aplican alrededor de los ${avgDas} días después de la siembra (rango ${Math.min(
                ...dasList
              )}–${Math.max(...dasList)} días).`
            : ''
        }`,
        metricsText: `${fertApps.length + fertExpenses.length} eventos · RD$ ${Math.round(
          totalFertCost
        ).toLocaleString('en-US')}`,
        keywords: ['fertilizacion', 'abono', 'urea', ...products.map((p) => normalizeSearchToken(p))],
        source: 'auto_dataset',
        confidence: 'high',
        confidenceCount: fertApps.length + fertExpenses.length,
        pinned: false,
        updatedAt: now,
      });
    }

    if (agroApps.length > 0) {
      const prods = Array.from(new Set(agroApps.map((a) => a.productoComercial)))
        .filter(Boolean)
        .slice(0, 6);
      autoItems.push({
        id: `auto-plagas-${farm.id}`,
        topic: 'control_plagas',
        farmId: farm.id,
        farmName: farm.nombre || 'Finca',
        stage: farm.etapaActual || 'General',
        title: `Control fitosanitario y malezas en ${farm.nombre || 'Finca'}`,
        summary: `Productos aplicados en el ciclo: ${prods.join(', ')}. ${
          agroApps[0]?.dosis
            ? `Última dosis de referencia: ${agroApps[0].dosis} ${agroApps[0].unidadDosis}.`
            : ''
        }`,
        metricsText: `${agroApps.length} aplicaciones`,
        keywords: ['plagas', 'caracoles', 'ratas', 'herbicida', ...prods.map((p) => normalizeSearchToken(p))],
        source: 'auto_dataset',
        confidence: 'high',
        confidenceCount: agroApps.length,
        pinned: false,
        updatedAt: now,
      });
    }

    // 3. Land prep & recurring labor costs per tarea
    const prepExp = fExp.filter((e) => e.categoria === 'Preparación de terreno');
    if (prepExp.length > 0) {
      const prepActs = Array.from(new Set(prepExp.map((e) => e.actividad || e.descripcion)))
        .filter(Boolean)
        .slice(0, 6);
      const prepTotal = prepExp.reduce((s, e) => s + (Number(e.importe) || 0), 0);
      autoItems.push({
        id: `auto-prep-${farm.id}`,
        topic: 'preparacion_suelo',
        farmId: farm.id,
        farmName: farm.nombre || 'Finca',
        stage: 'Preparación',
        title: `Labores de preparación de terreno en ${farm.nombre || 'Finca'}`,
        summary: `Secuencia registrada: ${prepActs.join(', ')}.${
          area > 0
            ? ` Costo observado de preparación: RD$ ${Math.round(prepTotal / area).toLocaleString(
                'en-US'
              )} por tarea.`
            : ''
        }`,
        metricsText: `${prepExp.length} labores · RD$ ${Math.round(prepTotal).toLocaleString('en-US')}`,
        keywords: ['preparacion', 'arada', 'rastra', 'nivelacion', 'buey'],
        source: 'auto_dataset',
        confidence: 'high',
        confidenceCount: prepExp.length,
        pinned: false,
        updatedAt: now,
      });
    }

    // 4. Pump & fuel efficiency history
    if (farm.usesPump && fTanks.length > 0) {
      const finishedTanks = fTanks.filter((t) => t.hoursWorked > 0 && t.gallons > 0);
      if (finishedTanks.length > 0) {
        const avgEff =
          finishedTanks.reduce((s, t) => s + (Number(t.efficiencyPct) || 0), 0) /
          finishedTanks.length;
        const totalHours = finishedTanks.reduce((s, t) => s + (Number(t.hoursWorked) || 0), 0);
        const totalGal = finishedTanks.reduce((s, t) => s + (Number(t.gallons) || 0), 0);
        autoItems.push({
          id: `auto-pump-${farm.id}`,
          topic: 'riego_bomba',
          farmId: farm.id,
          farmName: farm.nombre || 'Finca',
          stage: farm.etapaActual || 'General',
          title: `Rendimiento real bomba Iseki en ${farm.nombre || 'Finca'}`,
          summary: `Promedio observado de eficiencia: ${avgEff.toFixed(
            1
          )}% frente a la referencia Iseki (44.67 h / 14.27 gal). Acumulado auditado: ${totalHours.toFixed(
            1
          )} horas con ${totalGal.toFixed(2)} galones.`,
          metricsText: `${finishedTanks.length} tanques · ${avgEff.toFixed(1)}% eficiencia`,
          keywords: ['bomba', 'iseki', 'gasoil', 'riego', 'tanque', 'eficiencia'],
          source: 'auto_dataset',
          confidence: 'high',
          confidenceCount: finishedTanks.length,
          pinned: false,
          updatedAt: now,
        });
      }
    }

    // 5. Harvest yield per tarea
    if (fProd.length > 0) {
      const totalQq = fProd.reduce((s, p) => s + (Number(p.quintalesProducidos) || 0), 0);
      const totalAreaHarv =
        fProd.reduce((s, p) => s + (Number(p.areaCosechada) || 0), 0) || area;
      const totalGross = fProd.reduce((s, p) => s + (Number(p.ingresoBruto) || 0), 0);
      const qqPerTarea = totalAreaHarv > 0 ? totalQq / totalAreaHarv : 0;
      autoItems.push({
        id: `auto-harvest-${farm.id}`,
        topic: 'cosecha_rendimiento',
        farmId: farm.id,
        farmName: farm.nombre || 'Finca',
        stage: 'Cosecha',
        title: `Rendimiento de cosecha en ${farm.nombre || 'Finca'}`,
        summary: `Producción acumulada de ${totalQq.toFixed(2)} quintales${
          qqPerTarea > 0 ? ` (${qqPerTarea.toFixed(2)} qq/tarea)` : ''
        } e ingreso bruto de RD$ ${Math.round(totalGross).toLocaleString('en-US')}.`,
        metricsText: `${totalQq.toFixed(1)} qq · ${qqPerTarea.toFixed(2)} qq/ta`,
        keywords: ['cosecha', 'quintales', 'rendimiento', 'produccion', 'factoria'],
        source: 'auto_dataset',
        confidence: 'high',
        confidenceCount: fProd.length,
        pinned: false,
        updatedAt: now,
      });
    }
  }

  // Filter out auto items whose exact id was pinned/edited into preservedManual
  const manualIds = new Set(preservedManual.map((m) => m.id));
  const combined = [
    ...preservedManual,
    ...autoItems.filter((a) => !manualIds.has(a.id)),
  ];
  return await saveCropKnowledgeItems(combined);
}

const RECEIPT_TEMPLATES_META_KEY = 'agro_receipt_templates_v1';
const RECEIPT_DEFAULT_TEMPLATE_META_KEY = 'agro_default_receipt_template_id';

function sanitizeHexColor(raw: unknown, fallback: string): string {
  const txt = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(txt)) return txt.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(txt)) return `#${txt.toUpperCase()}`;
  return fallback;
}

function normalizeCustomReceiptTemplate(
  raw: any,
  defaultId: string
): ReceiptFormatTemplate | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id || id === BUILT_IN_GOSEN_TEMPLATE_ID) return null;
  const now = new Date().toISOString();
  const basePalette = BUILT_IN_GOSEN_TEMPLATE.palette;
  const baseLayout = BUILT_IN_GOSEN_TEMPLATE.layout;
  const colsRaw = Array.isArray(raw?.layout?.columns) ? raw.layout.columns : [];
  const columns: [string, string, string, string, string] = [
    String(colsRaw[0] || baseLayout.columns[0]).trim() || baseLayout.columns[0],
    String(colsRaw[1] || baseLayout.columns[1]).trim() || baseLayout.columns[1],
    String(colsRaw[2] || baseLayout.columns[2]).trim() || baseLayout.columns[2],
    String(colsRaw[3] || baseLayout.columns[3]).trim() || baseLayout.columns[3],
    String(colsRaw[4] || baseLayout.columns[4]).trim() || baseLayout.columns[4],
  ];

  return {
    id,
    name: String(raw.name || 'Formato Personalizado').trim() || 'Formato Personalizado',
    description: String(raw.description || '').trim(),
    isBuiltIn: false,
    isDefault: id === defaultId,
    sourceImageUrl: raw.sourceImageUrl ? String(raw.sourceImageUrl) : null,
    palette: {
      primaryDarkHex: sanitizeHexColor(raw?.palette?.primaryDarkHex, basePalette.primaryDarkHex),
      headerBgHex: sanitizeHexColor(raw?.palette?.headerBgHex, basePalette.headerBgHex),
      headerTextHex: sanitizeHexColor(raw?.palette?.headerTextHex, basePalette.headerTextHex),
      totalBgHex: sanitizeHexColor(raw?.palette?.totalBgHex, basePalette.totalBgHex),
      totalTextHex: sanitizeHexColor(raw?.palette?.totalTextHex, basePalette.totalTextHex),
      metaBgHex: sanitizeHexColor(raw?.palette?.metaBgHex, basePalette.metaBgHex),
      borderHex: sanitizeHexColor(raw?.palette?.borderHex, basePalette.borderHex),
      textDarkHex: sanitizeHexColor(raw?.palette?.textDarkHex, basePalette.textDarkHex),
      mutedTextHex: sanitizeHexColor(raw?.palette?.mutedTextHex, basePalette.mutedTextHex),
    },
    layout: {
      orientation: raw?.layout?.orientation === 'portrait' ? 'portrait' : 'landscape',
      paperSize: 'letter',
      titleTemplate: String(raw?.layout?.titleTemplate || baseLayout.titleTemplate).trim(),
      subtitleTemplate: String(raw?.layout?.subtitleTemplate || baseLayout.subtitleTemplate).trim(),
      providerLabel: String(raw?.layout?.providerLabel || baseLayout.providerLabel).trim(),
      farmsLabel: String(raw?.layout?.farmsLabel || baseLayout.farmsLabel).trim(),
      terrainLabel: String(raw?.layout?.terrainLabel || baseLayout.terrainLabel).trim(),
      dateLabel: String(raw?.layout?.dateLabel || baseLayout.dateLabel).trim(),
      columns,
      totalLabel: String(raw?.layout?.totalLabel || baseLayout.totalLabel).trim(),
      leftSignatureLabel: String(raw?.layout?.leftSignatureLabel || baseLayout.leftSignatureLabel).trim(),
      rightSignatureTemplate: String(
        raw?.layout?.rightSignatureTemplate || baseLayout.rightSignatureTemplate
      ).trim(),
      showDoubleTotalBorder:
        raw?.layout?.showDoubleTotalBorder !== undefined
          ? Boolean(raw.layout.showDoubleTotalBorder)
          : baseLayout.showDoubleTotalBorder,
      showGridLines:
        raw?.layout?.showGridLines !== undefined
          ? Boolean(raw.layout.showGridLines)
          : baseLayout.showGridLines,
      currencyPrefix: String(raw?.layout?.currencyPrefix || baseLayout.currencyPrefix).trim() || 'RD$',
      showTerrainInMeta:
        raw?.layout?.showTerrainInMeta !== undefined ? Boolean(raw.layout.showTerrainInMeta) : true,
      showModalityBadgeInMeta:
        raw?.layout?.showModalityBadgeInMeta !== undefined
          ? Boolean(raw.layout.showModalityBadgeInMeta)
          : true,
    },
    createdAt: String(raw.createdAt || now),
    updatedAt: String(raw.updatedAt || now),
  };
}

export async function getReceiptTemplates(): Promise<{
  templates: ReceiptFormatTemplate[];
  defaultTemplateId: string;
}> {
  const [rawListStr, rawDefaultId] = await Promise.all([
    getSystemMeta(RECEIPT_TEMPLATES_META_KEY),
    getSystemMeta(RECEIPT_DEFAULT_TEMPLATE_META_KEY),
  ]);
  let rawList: any[] = [];
  if (rawListStr) {
    try {
      const parsed = JSON.parse(rawListStr);
      if (Array.isArray(parsed)) rawList = parsed;
    } catch {
      rawList = [];
    }
  }
  const defaultIdCandidate = String(rawDefaultId || BUILT_IN_GOSEN_TEMPLATE_ID).trim();
  const customList = rawList
    .map((item) => normalizeCustomReceiptTemplate(item, defaultIdCandidate))
    .filter((x): x is ReceiptFormatTemplate => Boolean(x));

  const hasDefaultCustom = customList.some((t) => t.id === defaultIdCandidate);
  const resolvedDefaultId = hasDefaultCustom ? defaultIdCandidate : BUILT_IN_GOSEN_TEMPLATE_ID;

  const builtIn: ReceiptFormatTemplate = {
    ...BUILT_IN_GOSEN_TEMPLATE,
    isDefault: resolvedDefaultId === BUILT_IN_GOSEN_TEMPLATE_ID,
  };
  const hydratedCustom = customList.map((t) => ({
    ...t,
    isDefault: t.id === resolvedDefaultId,
  }));

  return {
    templates: [builtIn, ...hydratedCustom],
    defaultTemplateId: resolvedDefaultId,
  };
}

export async function upsertReceiptTemplate(
  input: Partial<ReceiptFormatTemplate> & { setAsDefault?: boolean }
): Promise<{
  template: ReceiptFormatTemplate;
  templates: ReceiptFormatTemplate[];
  defaultTemplateId: string;
}> {
  const current = await getReceiptTemplates();
  const existingCustom = current.templates.filter((t) => !t.isBuiltIn);
  const now = new Date().toISOString();
  const id =
    input.id && input.id !== BUILT_IN_GOSEN_TEMPLATE_ID
      ? String(input.id).trim()
      : `tpl-${crypto.randomUUID().slice(0, 8)}`;

  const prev = existingCustom.find((t) => t.id === id);
  const nextDefaultId = input.setAsDefault ? id : current.defaultTemplateId;
  const merged = normalizeCustomReceiptTemplate(
    {
      ...prev,
      ...input,
      id,
      palette: { ...(prev?.palette || BUILT_IN_GOSEN_TEMPLATE.palette), ...(input.palette || {}) },
      layout: { ...(prev?.layout || BUILT_IN_GOSEN_TEMPLATE.layout), ...(input.layout || {}) },
      createdAt: prev?.createdAt || now,
      updatedAt: now,
    },
    nextDefaultId
  )!;

  const nextCustom = prev
    ? existingCustom.map((t) => (t.id === id ? merged : t))
    : [merged, ...existingCustom];

  await setSystemMeta(RECEIPT_TEMPLATES_META_KEY, JSON.stringify(nextCustom));
  if (input.setAsDefault) {
    await setSystemMeta(RECEIPT_DEFAULT_TEMPLATE_META_KEY, id);
  }
  const refreshed = await getReceiptTemplates();
  return {
    template: refreshed.templates.find((t) => t.id === id) || merged,
    templates: refreshed.templates,
    defaultTemplateId: refreshed.defaultTemplateId,
  };
}

export async function setDefaultReceiptTemplate(id: string): Promise<{
  templates: ReceiptFormatTemplate[];
  defaultTemplateId: string;
}> {
  const current = await getReceiptTemplates();
  const exists = current.templates.some((t) => t.id === id);
  const resolved = exists ? id : BUILT_IN_GOSEN_TEMPLATE_ID;
  await setSystemMeta(RECEIPT_DEFAULT_TEMPLATE_META_KEY, resolved);
  return getReceiptTemplates();
}

export async function deleteReceiptTemplate(id: string): Promise<{
  templates: ReceiptFormatTemplate[];
  defaultTemplateId: string;
}> {
  if (!id || id === BUILT_IN_GOSEN_TEMPLATE_ID) {
    return getReceiptTemplates();
  }
  const current = await getReceiptTemplates();
  const nextCustom = current.templates.filter((t) => !t.isBuiltIn && t.id !== id);
  await setSystemMeta(RECEIPT_TEMPLATES_META_KEY, JSON.stringify(nextCustom));
  if (current.defaultTemplateId === id) {
    await setSystemMeta(RECEIPT_DEFAULT_TEMPLATE_META_KEY, BUILT_IN_GOSEN_TEMPLATE_ID);
  }
  return getReceiptTemplates();
}

const ISSUED_RECEIPTS_META_KEY = 'agro_issued_receipts_v1';
const ISSUED_RECEIPT_SEQ_META_KEY = 'agro_receipt_seq_v1';
let receiptIssueQueue: Promise<unknown> = Promise.resolve();

export function formatUniqueReceiptCode(seq: number): string {
  const safeNum = Math.max(1, Math.floor(Number(seq) || 1));
  return `REC-${String(safeNum).padStart(4, '0')}`;
}

export function normalizeReceiptLookupToken(raw: string): string {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  const digitsMatch = clean.match(/^(?:REC-?|#)?(\d{1,8})$/);
  if (digitsMatch) {
    return formatUniqueReceiptCode(parseInt(digitsMatch[1], 10));
  }
  return clean;
}

async function readIssuedReceiptsList(): Promise<IssuedReceiptRecord[]> {
  const rawStr = await getSystemMeta(ISSUED_RECEIPTS_META_KEY);
  if (!rawStr) return [];
  try {
    const parsed = JSON.parse(rawStr);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r): r is IssuedReceiptRecord => Boolean(r && typeof r === 'object' && r.receiptNumber))
      .sort((a, b) => (b.seqNumber || 0) - (a.seqNumber || 0));
  } catch {
    return [];
  }
}

export async function getIssuedReceipts(searchQuery?: string): Promise<IssuedReceiptRecord[]> {
  const all = await readIssuedReceiptsList();
  const q = String(searchQuery || '').trim();
  if (!q) return all;

  const normalizedToken = normalizeReceiptLookupToken(q);
  const qNorm = q
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return all.filter((rec) => {
    if (rec.receiptNumber.toUpperCase() === normalizedToken) return true;
    const blob = [
      rec.receiptNumber,
      rec.proveedor,
      rec.fincasLabel,
      rec.modalidadAplicacion,
      rec.tipoTerreno,
      rec.fechaActividad,
      rec.fechaEmision,
      rec.activitiesSummary,
      rec.observaciones || '',
      ...rec.items.map((it) => `${it.description} ${it.farmName || ''}`),
    ]
      .join(' ')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return blob.includes(qNorm);
  });
}

export async function getIssuedReceiptByNumber(
  receiptNumber: string
): Promise<IssuedReceiptRecord | null> {
  const normalized = normalizeReceiptLookupToken(receiptNumber);
  if (!normalized) return null;
  const all = await readIssuedReceiptsList();
  return (
    all.find(
      (r) =>
        r.receiptNumber.toUpperCase() === normalized ||
        r.id.toUpperCase() === normalized
    ) || null
  );
}

export async function issueOrUpdateReceipt(input: {
  voucher: ReceiptVoucherData;
  templateId?: string | null;
  templateName?: string | null;
  userUid: string;
  userName: string;
}): Promise<{ receipt: IssuedReceiptRecord; isNew: boolean }> {
  const run = async (): Promise<{ receipt: IssuedReceiptRecord; isNew: boolean }> => {
    const [existingList, rawSeqStr] = await Promise.all([
      readIssuedReceiptsList(),
      getSystemMeta(ISSUED_RECEIPT_SEQ_META_KEY),
    ]);

    const highestExistingSeq = existingList.reduce(
      (max, item) => Math.max(max, Number(item.seqNumber) || 0),
      0
    );
    const storedSeq = Math.max(parseInt(String(rawSeqStr || '0'), 10) || 0, highestExistingSeq);

    const v = input.voucher;
    const requestedNumber = v.receiptNumber
      ? normalizeReceiptLookupToken(v.receiptNumber)
      : '';
    const existing =
      (requestedNumber
        ? existingList.find((r) => r.receiptNumber.toUpperCase() === requestedNumber)
        : undefined) ||
      (v.id ? existingList.find((r) => r.id === v.id) : undefined);

    const nowIso = new Date().toISOString();
    const emissionDate = nowIso.slice(0, 10);
    const normalizedItems = Array.isArray(v.items)
      ? v.items.map((it, idx) => ({
          ...it,
          refNumber: String(it.refNumber || String(idx + 1).padStart(3, '0')),
          description: String(it.description || 'Labor / Servicio agrícola').trim(),
          quantity: Number(it.quantity) || 0,
          unitPrice: Number(it.unitPrice) || 0,
          total:
            Math.round(
              ((Number(it.total) || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)) || 0) *
                100
            ) / 100,
        }))
      : [];

    const totalAmount =
      normalizedItems.length > 0
        ? Math.round(normalizedItems.reduce((s, it) => s + (Number(it.total) || 0), 0) * 100) / 100
        : Math.round((Number(v.totalAmount) || 0) * 100) / 100;

    const activitiesSummary =
      normalizedItems
        .map((it) => it.description)
        .filter(Boolean)
        .join(' • ') || String(v.modalidadAplicacion || 'Servicio agrícola');

    if (existing) {
      const updatedSnapshot: ReceiptVoucherData = {
        ...v,
        id: existing.id,
        receiptNumber: existing.receiptNumber,
        issuedAt: existing.createdAt,
        items: normalizedItems,
        totalAmount,
      };
      const updatedRecord: IssuedReceiptRecord = {
        ...existing,
        fechaActividad: String(v.fecha || existing.fechaActividad || emissionDate).slice(0, 10),
        updatedAt: nowIso,
        proveedor: String(v.proveedor || existing.proveedor || '-').trim(),
        fincasLabel: String(v.fincasLabel || existing.fincasLabel || '-').trim(),
        modalidadAplicacion: String(v.modalidadAplicacion || existing.modalidadAplicacion),
        tipoTerreno: String(v.tipoTerreno || existing.tipoTerreno || '').trim(),
        templateId: input.templateId ?? existing.templateId ?? null,
        templateName: input.templateName ?? existing.templateName ?? null,
        totalAmount,
        monedaLabel: String(v.monedaLabel || existing.monedaLabel || 'RD$'),
        activitiesSummary,
        items: normalizedItems,
        observaciones: v.observaciones ? String(v.observaciones).trim() : existing.observaciones,
        sourceRecordIds: Array.isArray(v.sourceRecordIds)
          ? v.sourceRecordIds.map(String)
          : existing.sourceRecordIds || [],
        voucherSnapshot: updatedSnapshot,
      };
      const nextList = [updatedRecord, ...existingList.filter((r) => r.id !== existing.id)];
      await setSystemMeta(ISSUED_RECEIPTS_META_KEY, JSON.stringify(nextList));
      return { receipt: updatedRecord, isNew: false };
    }

    const nextSeq = storedSeq + 1;
    const receiptNumber = formatUniqueReceiptCode(nextSeq);
    const id = `rcp-${crypto.randomUUID().slice(0, 8)}`;
    const snapshot: ReceiptVoucherData = {
      ...v,
      id,
      receiptNumber,
      issuedAt: nowIso,
      items: normalizedItems,
      totalAmount,
    };

    const newRecord: IssuedReceiptRecord = {
      id,
      receiptNumber,
      seqNumber: nextSeq,
      fechaActividad: String(v.fecha || emissionDate).slice(0, 10),
      fechaEmision: emissionDate,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdByUid: input.userUid,
      createdByName: input.userName || 'Usuario',
      proveedor: String(v.proveedor || 'Proveedor / Contratista').trim(),
      fincasLabel: String(v.fincasLabel || 'Finca').trim(),
      modalidadAplicacion: String(v.modalidadAplicacion || 'Servicio Agrícola').trim(),
      tipoTerreno: String(v.tipoTerreno || '').trim(),
      templateId: input.templateId ?? null,
      templateName: input.templateName ?? null,
      totalAmount,
      monedaLabel: String(v.monedaLabel || 'RD$'),
      activitiesSummary,
      items: normalizedItems,
      observaciones: v.observaciones ? String(v.observaciones).trim() : undefined,
      sourceRecordIds: Array.isArray(v.sourceRecordIds) ? v.sourceRecordIds.map(String) : [],
      voucherSnapshot: snapshot,
    };

    const nextList = [newRecord, ...existingList].slice(0, 1500);
    await Promise.all([
      setSystemMeta(ISSUED_RECEIPT_SEQ_META_KEY, String(nextSeq)),
      setSystemMeta(ISSUED_RECEIPTS_META_KEY, JSON.stringify(nextList)),
    ]);
    return { receipt: newRecord, isNew: true };
  };

  const task = receiptIssueQueue.then(run, run);
  receiptIssueQueue = task.then(
    () => undefined,
    () => undefined
  );
  return task;
}

// =========================================================================
// SCHEDULED ACTIVITY REMINDERS & REAL-TIME NOTIFICATIONS
// =========================================================================

const ACTIVITY_REMINDERS_META_KEY = 'agro_activity_reminders_v1';
const REMINDER_NOTIFICATIONS_META_KEY = 'agro_reminder_notifications_v1';

let remindersQueue: Promise<void> = Promise.resolve();

function withRemindersLock<T>(fn: () => Promise<T>): Promise<T> {
  const task = remindersQueue.then(fn, fn);
  remindersQueue = task.then(
    () => undefined,
    () => undefined
  );
  return task;
}

async function readStoredRemindersRaw(): Promise<ActivityReminder[]> {
  try {
    const raw = await getSystemMeta(ACTIVITY_REMINDERS_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ActivityReminder[]) : [];
  } catch {
    return [];
  }
}

async function writeStoredRemindersRaw(items: ActivityReminder[]): Promise<void> {
  await setSystemMeta(
    ACTIVITY_REMINDERS_META_KEY,
    JSON.stringify(items.slice(0, 600))
  );
}

async function readStoredReminderNotificationsRaw(): Promise<
  ActivityReminderNotification[]
> {
  try {
    const raw = await getSystemMeta(REMINDER_NOTIFICATIONS_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as ActivityReminderNotification[])
      : [];
  } catch {
    return [];
  }
}

async function writeStoredReminderNotificationsRaw(
  items: ActivityReminderNotification[]
): Promise<void> {
  await setSystemMeta(
    REMINDER_NOTIFICATIONS_META_KEY,
    JSON.stringify(items.slice(0, 350))
  );
}

function computeNextTriggerForReminder(rem: {
  status: ActivityReminderStatus;
  snoozedUntil?: string | null;
  advanceNoticeEnabled: boolean;
  advanceTriggerAt: string | null;
  advanceSentAt?: string | null;
  dueSentAt?: string | null;
  targetAt: string;
}): string | null {
  if (rem.status === 'completado' || rem.status === 'pausado') return null;
  if (rem.snoozedUntil && !Number.isNaN(new Date(rem.snoozedUntil).getTime())) {
    return rem.snoozedUntil;
  }
  if (
    rem.advanceNoticeEnabled &&
    rem.advanceTriggerAt &&
    !rem.advanceSentAt &&
    !rem.dueSentAt
  ) {
    const advMs = new Date(rem.advanceTriggerAt).getTime();
    const targetMs = new Date(rem.targetAt).getTime();
    if (!Number.isNaN(advMs) && !Number.isNaN(targetMs) && advMs < targetMs) {
      return rem.advanceTriggerAt;
    }
  }
  if (!rem.dueSentAt) {
    return rem.targetAt;
  }
  return null;
}

export async function listActivityReminders(
  allowedFarmIds?: Set<string> | null
): Promise<ActivityReminder[]> {
  const list = await readStoredRemindersRaw();
  const filtered = allowedFarmIds
    ? list.filter((r) => !r.fincaId || r.fincaId === 'all' || allowedFarmIds.has(r.fincaId))
    : list;
  return filtered.sort((a, b) => {
    const ta = a.nextTriggerAt ? new Date(a.nextTriggerAt).getTime() : Number.MAX_SAFE_INTEGER;
    const tb = b.nextTriggerAt ? new Date(b.nextTriggerAt).getTime() : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export async function listReminderNotifications(
  allowedFarmIds?: Set<string> | null
): Promise<ActivityReminderNotification[]> {
  const list = await readStoredReminderNotificationsRaw();
  const filtered = allowedFarmIds
    ? list.filter((n) => !n.fincaId || n.fincaId === 'all' || allowedFarmIds.has(n.fincaId))
    : list;
  return filtered.sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
}

export interface CreateActivityReminderInput {
  fincaId: string;
  fincaNombre?: string;
  campo?: string;
  titulo: string;
  tipoActividad?: ReminderActivityType;
  producto?: string;
  notas?: string;
  scheduleMode: ReminderScheduleMode;
  baseSowingDate?: string;
  offsetFromSowingValue?: number;
  offsetFromSowingUnit?: ReminderTimeUnit;
  exactDateStr?: string;
  preferredTime?: string;
  intervalValue?: number;
  intervalUnit?: ReminderTimeUnit;
  explicitTargetAt?: string | null;
  advanceNoticeEnabled?: boolean;
  advanceNoticeValue?: number;
  advanceNoticeUnit?: ReminderTimeUnit;
  repeatFrequency?: ReminderRepeatFrequency;
  repeatInterval?: number;
}

export async function createActivityReminder(
  input: CreateActivityReminderInput,
  user: AppUser
): Promise<{
  reminder: ActivityReminder;
  generatedNotifications: ActivityReminderNotification[];
}> {
  const allFarms = await listFarms();
  const farm = allFarms.find((f) => f.id === input.fincaId) || null;
  const fincaNombre =
    String(input.fincaNombre || farm?.nombre || '').trim() ||
    (input.fincaId === 'all' ? 'Todas las fincas' : 'Finca');

  const scheduleMode: ReminderScheduleMode =
    input.scheduleMode === 'segun_siembra' || input.scheduleMode === 'en_intervalo'
      ? input.scheduleMode
      : 'fecha_exacta';

  const baseSowingDate =
    scheduleMode === 'segun_siembra'
      ? String(input.baseSowingDate || farm?.fechaSiembra || '').trim().slice(0, 10)
      : undefined;

  const now = new Date();
  const nowIso = now.toISOString();
  const advanceNoticeEnabled = Boolean(input.advanceNoticeEnabled);
  const advanceNoticeValue = Math.max(0, Number(input.advanceNoticeValue) || 0);
  const advanceNoticeUnit: ReminderTimeUnit = input.advanceNoticeUnit || 'dias';
  const repeatFrequency: ReminderRepeatFrequency = input.repeatFrequency || 'unica';
  const repeatInterval = Math.max(1, Math.round(Number(input.repeatInterval) || 1));

  const computed = computeReminderTimestamps({
    scheduleMode,
    baseSowingDate: baseSowingDate || null,
    offsetFromSowingValue: input.offsetFromSowingValue,
    offsetFromSowingUnit: input.offsetFromSowingUnit,
    exactDateStr: input.exactDateStr,
    preferredTime: input.preferredTime,
    intervalValue: input.intervalValue,
    intervalUnit: input.intervalUnit,
    explicitTargetAt: input.explicitTargetAt,
    advanceNoticeEnabled,
    advanceNoticeValue,
    advanceNoticeUnit,
    now,
  });

  const newReminder: ActivityReminder = {
    id: `rem-${crypto.randomUUID().slice(0, 10)}`,
    fincaId: input.fincaId || farm?.id || 'all',
    fincaNombre,
    campo: input.campo ? String(input.campo).trim() : undefined,
    titulo: String(input.titulo || '').trim() || getActivityTypeLabel(input.tipoActividad || 'aplicacion'),
    tipoActividad: input.tipoActividad || 'aplicacion',
    producto: input.producto ? String(input.producto).trim() : undefined,
    notas: input.notas ? String(input.notas).trim() : undefined,
    scheduleMode,
    baseSowingDate,
    offsetFromSowingValue:
      scheduleMode === 'segun_siembra'
        ? Math.max(0, Number(input.offsetFromSowingValue) || 0)
        : undefined,
    offsetFromSowingUnit:
      scheduleMode === 'segun_siembra'
        ? input.offsetFromSowingUnit || 'dias'
        : undefined,
    intervalValue:
      scheduleMode === 'en_intervalo'
        ? Math.max(1, Number(input.intervalValue) || 1)
        : undefined,
    intervalUnit:
      scheduleMode === 'en_intervalo' ? input.intervalUnit || 'horas' : undefined,
    targetAt: computed.targetAt,
    preferredTime: computed.preferredTime,
    advanceNoticeEnabled,
    advanceNoticeValue,
    advanceNoticeUnit,
    advanceTriggerAt: computed.advanceTriggerAt,
    repeatFrequency,
    repeatInterval,
    status: 'activo',
    nextTriggerAt: null,
    advanceSentAt: null,
    dueSentAt: null,
    snoozedUntil: null,
    lastTriggeredAt: null,
    completedAt: null,
    createdByUid: user.uid,
    createdByName: user.name || user.email || 'Usuario',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  newReminder.nextTriggerAt = computeNextTriggerForReminder(newReminder);

  await withRemindersLock(async () => {
    const existing = await readStoredRemindersRaw();
    await writeStoredRemindersRaw([newReminder, ...existing]);
  });

  const evalRes = await evaluateDueActivityReminders(new Date());
  const storedAfter = await readStoredRemindersRaw();
  const saved = storedAfter.find((r) => r.id === newReminder.id) || newReminder;
  const generatedNotifications = evalRes.triggeredNotifications.filter(
    (n) => n.reminderId === newReminder.id
  );
  return { reminder: saved, generatedNotifications };
}

export async function updateActivityReminder(
  id: string,
  patch: Partial<CreateActivityReminderInput> & {
    status?: ActivityReminderStatus;
    rescheduleCycle?: boolean;
  }
): Promise<ActivityReminder | null> {
  const updated = await withRemindersLock(async () => {
    const list = await readStoredRemindersRaw();
    const idx = list.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    const prev = list[idx];
    const allFarms = await listFarms();
    const targetFarmId = patch.fincaId ?? prev.fincaId;
    const farm = allFarms.find((f) => f.id === targetFarmId) || null;
    const scheduleMode = patch.scheduleMode ?? prev.scheduleMode;
    const baseSowingDate =
      scheduleMode === 'segun_siembra'
        ? String(patch.baseSowingDate ?? farm?.fechaSiembra ?? prev.baseSowingDate ?? '')
            .trim()
            .slice(0, 10)
        : undefined;

    const advanceNoticeEnabled =
      patch.advanceNoticeEnabled ?? prev.advanceNoticeEnabled;
    const advanceNoticeValue =
      patch.advanceNoticeValue !== undefined
        ? Math.max(0, Number(patch.advanceNoticeValue) || 0)
        : prev.advanceNoticeValue;
    const advanceNoticeUnit = patch.advanceNoticeUnit ?? prev.advanceNoticeUnit;

    const shouldRecomputeTiming =
      patch.scheduleMode !== undefined ||
      patch.baseSowingDate !== undefined ||
      patch.offsetFromSowingValue !== undefined ||
      patch.offsetFromSowingUnit !== undefined ||
      patch.exactDateStr !== undefined ||
      patch.preferredTime !== undefined ||
      patch.intervalValue !== undefined ||
      patch.intervalUnit !== undefined ||
      patch.explicitTargetAt !== undefined ||
      patch.advanceNoticeEnabled !== undefined ||
      patch.advanceNoticeValue !== undefined ||
      patch.advanceNoticeUnit !== undefined ||
      patch.rescheduleCycle;

    const now = new Date();
    const computed = shouldRecomputeTiming
      ? computeReminderTimestamps({
          scheduleMode,
          baseSowingDate: baseSowingDate || null,
          offsetFromSowingValue:
            patch.offsetFromSowingValue ?? prev.offsetFromSowingValue,
          offsetFromSowingUnit:
            patch.offsetFromSowingUnit ?? prev.offsetFromSowingUnit,
          exactDateStr:
            patch.exactDateStr || prev.targetAt.slice(0, 10),
          preferredTime: patch.preferredTime ?? prev.preferredTime,
          intervalValue: patch.intervalValue ?? prev.intervalValue,
          intervalUnit: patch.intervalUnit ?? prev.intervalUnit,
          explicitTargetAt: patch.explicitTargetAt,
          advanceNoticeEnabled,
          advanceNoticeValue,
          advanceNoticeUnit,
          now,
        })
      : {
          targetAt: prev.targetAt,
          advanceTriggerAt: prev.advanceTriggerAt,
          preferredTime: prev.preferredTime || '08:00',
        };

    const nextStatus: ActivityReminderStatus =
      patch.status ??
      (shouldRecomputeTiming && prev.status !== 'pausado' ? 'activo' : prev.status);

    const next: ActivityReminder = {
      ...prev,
      fincaId: targetFarmId,
      fincaNombre:
        String(patch.fincaNombre || farm?.nombre || prev.fincaNombre || '').trim() ||
        'Finca',
      campo:
        patch.campo !== undefined
          ? String(patch.campo || '').trim() || undefined
          : prev.campo,
      titulo:
        patch.titulo !== undefined
          ? String(patch.titulo || '').trim() || prev.titulo
          : prev.titulo,
      tipoActividad: patch.tipoActividad ?? prev.tipoActividad,
      producto:
        patch.producto !== undefined
          ? String(patch.producto || '').trim() || undefined
          : prev.producto,
      notas:
        patch.notas !== undefined
          ? String(patch.notas || '').trim() || undefined
          : prev.notas,
      scheduleMode,
      baseSowingDate,
      offsetFromSowingValue:
        scheduleMode === 'segun_siembra'
          ? patch.offsetFromSowingValue ?? prev.offsetFromSowingValue
          : undefined,
      offsetFromSowingUnit:
        scheduleMode === 'segun_siembra'
          ? patch.offsetFromSowingUnit ?? prev.offsetFromSowingUnit
          : undefined,
      intervalValue:
        scheduleMode === 'en_intervalo'
          ? patch.intervalValue ?? prev.intervalValue
          : undefined,
      intervalUnit:
        scheduleMode === 'en_intervalo'
          ? patch.intervalUnit ?? prev.intervalUnit
          : undefined,
      targetAt: computed.targetAt,
      preferredTime: computed.preferredTime,
      advanceNoticeEnabled,
      advanceNoticeValue,
      advanceNoticeUnit,
      advanceTriggerAt: computed.advanceTriggerAt,
      repeatFrequency: patch.repeatFrequency ?? prev.repeatFrequency,
      repeatInterval:
        patch.repeatInterval !== undefined
          ? Math.max(1, Math.round(Number(patch.repeatInterval) || 1))
          : prev.repeatInterval,
      status: nextStatus,
      advanceSentAt: shouldRecomputeTiming ? null : prev.advanceSentAt,
      dueSentAt: shouldRecomputeTiming ? null : prev.dueSentAt,
      snoozedUntil: shouldRecomputeTiming ? null : prev.snoozedUntil,
      completedAt:
        nextStatus === 'completado'
          ? prev.completedAt || now.toISOString()
          : null,
      updatedAt: now.toISOString(),
    };
    next.nextTriggerAt = computeNextTriggerForReminder(next);
    list[idx] = next;
    await writeStoredRemindersRaw(list);
    return next;
  });

  if (updated && updated.status === 'activo') {
    await evaluateDueActivityReminders(new Date());
    const fresh = await readStoredRemindersRaw();
    return fresh.find((r) => r.id === id) || updated;
  }
  return updated;
}

export async function completeActivityReminder(
  id: string
): Promise<ActivityReminder | null> {
  return withRemindersLock(async () => {
    const list = await readStoredRemindersRaw();
    const idx = list.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    const nowIso = new Date().toISOString();
    const next: ActivityReminder = {
      ...list[idx],
      status: 'completado',
      completedAt: nowIso,
      snoozedUntil: null,
      nextTriggerAt: null,
      updatedAt: nowIso,
    };
    list[idx] = next;
    await writeStoredRemindersRaw(list);

    const notifs = await readStoredReminderNotificationsRaw();
    const updatedNotifs = notifs.map((n) =>
      n.reminderId === id ? { ...n, isRead: true, isCompleted: true } : n
    );
    await writeStoredReminderNotificationsRaw(updatedNotifs);
    return next;
  });
}

export async function snoozeActivityReminder(
  id: string,
  value: number,
  unit: ReminderTimeUnit
): Promise<ActivityReminder | null> {
  return withRemindersLock(async () => {
    const list = await readStoredRemindersRaw();
    const idx = list.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    const now = new Date();
    const amount = Math.max(1, Number(value) || 15);
    const snoozeDate = addTimeUnit(now, amount, unit || 'minutos');
    const snoozeIso = snoozeDate.toISOString();
    const next: ActivityReminder = {
      ...list[idx],
      status: 'activo',
      snoozedUntil: snoozeIso,
      nextTriggerAt: snoozeIso,
      updatedAt: now.toISOString(),
    };
    list[idx] = next;
    await writeStoredRemindersRaw(list);
    return next;
  });
}

export async function deleteActivityReminder(id: string): Promise<boolean> {
  return withRemindersLock(async () => {
    const list = await readStoredRemindersRaw();
    const nextList = list.filter((r) => r.id !== id);
    if (nextList.length === list.length) return false;
    await writeStoredRemindersRaw(nextList);

    const notifs = await readStoredReminderNotificationsRaw();
    const nextNotifs = notifs.filter((n) => n.reminderId !== id);
    if (nextNotifs.length !== notifs.length) {
      await writeStoredReminderNotificationsRaw(nextNotifs);
    }
    return true;
  });
}

export async function markReminderNotificationsRead(
  id?: string,
  allowedFarmIds?: Set<string> | null
): Promise<void> {
  await withRemindersLock(async () => {
    const notifs = await readStoredReminderNotificationsRaw();
    const next = notifs.map((n) => {
      if (id) {
        return n.id === id ? { ...n, isRead: true } : n;
      }
      if (!allowedFarmIds || !n.fincaId || n.fincaId === 'all' || allowedFarmIds.has(n.fincaId)) {
        return { ...n, isRead: true };
      }
      return n;
    });
    await writeStoredReminderNotificationsRaw(next);
  });
}

export async function deleteReminderNotification(id: string): Promise<boolean> {
  return withRemindersLock(async () => {
    const notifs = await readStoredReminderNotificationsRaw();
    const next = notifs.filter((n) => n.id !== id);
    if (next.length === notifs.length) return false;
    await writeStoredReminderNotificationsRaw(next);
    return true;
  });
}

function buildReminderNotificationMessage(
  rem: ActivityReminder,
  kind: ReminderNotificationTriggerKind
): { title: string; message: string } {
  const campoStr = rem.campo ? ` (Campo: ${rem.campo})` : '';
  const productStr = rem.producto ? ` Producto: ${rem.producto}.` : '';
  const targetStr = formatReminderDateTime(rem.targetAt);
  const sowingDetail =
    rem.scheduleMode === 'segun_siembra' && rem.offsetFromSowingValue !== undefined
      ? ` Programado a los ${formatReminderUnitLabel(
          rem.offsetFromSowingValue,
          rem.offsetFromSowingUnit || 'dias'
        )} desde la siembra (${rem.baseSowingDate || 'fecha registrada'}).`
      : '';

  if (kind === 'anticipado') {
    const advLabel = formatReminderUnitLabel(
      rem.advanceNoticeValue,
      rem.advanceNoticeUnit
    );
    return {
      title: `Aviso anticipado (${advLabel} antes): ${rem.titulo}`,
      message: `Finca ${rem.fincaNombre}${campoStr}: Debes programar "${rem.titulo}" para el ${targetStr}.${sowingDetail}${productStr}${rem.notas ? ` Nota: ${rem.notas}` : ''}`,
    };
  }

  if (kind === 'pospuesto') {
    return {
      title: `Recordatorio pospuesto: ${rem.titulo}`,
      message: `Finca ${rem.fincaNombre}${campoStr}: Tienes pendiente "${rem.titulo}" (fecha objetivo ${targetStr}).${productStr}`,
    };
  }

  if (kind === 'prueba') {
    return {
      title: `Prueba de recordatorio: ${rem.titulo}`,
      message: `Finca ${rem.fincaNombre}${campoStr}: Programado para el ${targetStr}.${sowingDetail}${productStr}`,
    };
  }

  if (kind === 'recurrente') {
    return {
      title: `Recordatorio programado: ${rem.titulo}`,
      message: `Finca ${rem.fincaNombre}${campoStr}: Toca realizar "${rem.titulo}" (${targetStr}).${productStr}`,
    };
  }

  return {
    title: `Actividad programada ahora: ${rem.titulo}`,
    message: `Finca ${rem.fincaNombre}${campoStr}: Es fecha de realizar "${rem.titulo}" (${targetStr}).${sowingDetail}${productStr}`,
  };
}

export async function triggerTestReminderNotification(id: string): Promise<{
  reminder: ActivityReminder;
  notification: ActivityReminderNotification;
} | null> {
  return withRemindersLock(async () => {
    const reminders = await readStoredRemindersRaw();
    const rem = reminders.find((r) => r.id === id);
    if (!rem) return null;
    const nowIso = new Date().toISOString();
    const copy = buildReminderNotificationMessage(rem, 'prueba');
    const notification: ActivityReminderNotification = {
      id: `rnot-${crypto.randomUUID().slice(0, 10)}`,
      reminderId: rem.id,
      fincaId: rem.fincaId,
      fincaNombre: rem.fincaNombre,
      campo: rem.campo,
      tipoActividad: rem.tipoActividad,
      triggerKind: 'prueba',
      title: copy.title,
      message: copy.message,
      targetAt: rem.targetAt,
      triggeredAt: nowIso,
      isRead: false,
      isCompleted: rem.status === 'completado',
      createdAt: nowIso,
    };
    const notifs = await readStoredReminderNotificationsRaw();
    await writeStoredReminderNotificationsRaw([notification, ...notifs]);
    return { reminder: rem, notification };
  });
}

export async function evaluateDueActivityReminders(
  now = new Date()
): Promise<{
  triggeredNotifications: ActivityReminderNotification[];
  updatedCount: number;
}> {
  return withRemindersLock(async () => {
    const reminders = await readStoredRemindersRaw();
    if (reminders.length === 0) {
      return { triggeredNotifications: [], updatedCount: 0 };
    }

    const allFarms = await listFarms();
    const farmsMap = new Map(allFarms.map((f) => [f.id, f]));
    const nowMs = now.getTime();
    const nowIso = now.toISOString();

    const triggeredNotifications: ActivityReminderNotification[] = [];
    let updatedCount = 0;

    for (let i = 0; i < reminders.length; i++) {
      let rem = reminders[i];
      if (rem.status === 'completado' || rem.status === 'pausado') continue;

      // Keep sowing-based reminders synced if the farm's sowing date changed before firing
      if (
        rem.scheduleMode === 'segun_siembra' &&
        !rem.advanceSentAt &&
        !rem.dueSentAt
      ) {
        const farm = farmsMap.get(rem.fincaId);
        const liveSowing = farm?.fechaSiembra ? String(farm.fechaSiembra).slice(0, 10) : '';
        if (liveSowing && liveSowing !== rem.baseSowingDate) {
          const recomputed = computeReminderTimestamps({
            scheduleMode: 'segun_siembra',
            baseSowingDate: liveSowing,
            offsetFromSowingValue: rem.offsetFromSowingValue,
            offsetFromSowingUnit: rem.offsetFromSowingUnit,
            preferredTime: rem.preferredTime,
            advanceNoticeEnabled: rem.advanceNoticeEnabled,
            advanceNoticeValue: rem.advanceNoticeValue,
            advanceNoticeUnit: rem.advanceNoticeUnit,
            now,
          });
          rem = {
            ...rem,
            baseSowingDate: liveSowing,
            fincaNombre: farm?.nombre || rem.fincaNombre,
            targetAt: recomputed.targetAt,
            advanceTriggerAt: recomputed.advanceTriggerAt,
            updatedAt: nowIso,
          };
          rem.nextTriggerAt = computeNextTriggerForReminder(rem);
          reminders[i] = rem;
          updatedCount++;
        }
      }

      // 1) Handle snoozed reminder first
      if (rem.snoozedUntil) {
        const snoozeMs = new Date(rem.snoozedUntil).getTime();
        if (!Number.isNaN(snoozeMs) && snoozeMs <= nowMs) {
          const copy = buildReminderNotificationMessage(rem, 'pospuesto');
          triggeredNotifications.push({
            id: `rnot-${crypto.randomUUID().slice(0, 10)}`,
            reminderId: rem.id,
            fincaId: rem.fincaId,
            fincaNombre: rem.fincaNombre,
            campo: rem.campo,
            tipoActividad: rem.tipoActividad,
            triggerKind: 'pospuesto',
            title: copy.title,
            message: copy.message,
            targetAt: rem.targetAt,
            triggeredAt: nowIso,
            isRead: false,
            isCompleted: false,
            createdAt: nowIso,
          });
          rem = {
            ...rem,
            snoozedUntil: null,
            lastTriggeredAt: nowIso,
            status: rem.dueSentAt ? 'aviso_enviado' : rem.status,
            updatedAt: nowIso,
          };
          rem.nextTriggerAt = computeNextTriggerForReminder(rem);
          reminders[i] = rem;
          updatedCount++;
          continue;
        }
      }

      const targetMs = new Date(rem.targetAt).getTime();
      const advMs = rem.advanceTriggerAt
        ? new Date(rem.advanceTriggerAt).getTime()
        : NaN;

      // 2) Main scheduled time (or recurring cycle) arrived
      if (!Number.isNaN(targetMs) && targetMs <= nowMs && !rem.dueSentAt) {
        const kind: ReminderNotificationTriggerKind =
          rem.repeatFrequency !== 'unica' ? 'recurrente' : 'en_fecha';
        const copy = buildReminderNotificationMessage(rem, kind);
        triggeredNotifications.push({
          id: `rnot-${crypto.randomUUID().slice(0, 10)}`,
          reminderId: rem.id,
          fincaId: rem.fincaId,
          fincaNombre: rem.fincaNombre,
          campo: rem.campo,
          tipoActividad: rem.tipoActividad,
          triggerKind: kind,
          title: copy.title,
          message: copy.message,
          targetAt: rem.targetAt,
          triggeredAt: nowIso,
          isRead: false,
          isCompleted: false,
          createdAt: nowIso,
        });

        if (rem.repeatFrequency !== 'unica') {
          let nextTarget = addRepeatInterval(
            new Date(rem.targetAt),
            rem.repeatFrequency,
            rem.repeatInterval
          );
          let guard = 0;
          while (nextTarget.getTime() <= nowMs && guard < 120) {
            nextTarget = addRepeatInterval(
              nextTarget,
              rem.repeatFrequency,
              rem.repeatInterval
            );
            guard++;
          }
          if (nextTarget.getTime() <= nowMs) {
            nextTarget = addRepeatInterval(now, rem.repeatFrequency, rem.repeatInterval);
          }

          const recomputed = computeReminderTimestamps({
            scheduleMode: 'fecha_exacta',
            explicitTargetAt: nextTarget.toISOString(),
            preferredTime: rem.preferredTime,
            advanceNoticeEnabled: rem.advanceNoticeEnabled,
            advanceNoticeValue: rem.advanceNoticeValue,
            advanceNoticeUnit: rem.advanceNoticeUnit,
            now,
          });
          const validAdv =
            recomputed.advanceTriggerAt &&
            new Date(recomputed.advanceTriggerAt).getTime() > nowMs
              ? recomputed.advanceTriggerAt
              : null;

          rem = {
            ...rem,
            targetAt: recomputed.targetAt,
            advanceTriggerAt: validAdv,
            advanceSentAt: null,
            dueSentAt: null,
            snoozedUntil: null,
            lastTriggeredAt: nowIso,
            status: 'activo',
            updatedAt: nowIso,
          };
          rem.nextTriggerAt = computeNextTriggerForReminder(rem);
        } else {
          rem = {
            ...rem,
            advanceSentAt: rem.advanceSentAt || nowIso,
            dueSentAt: nowIso,
            snoozedUntil: null,
            lastTriggeredAt: nowIso,
            status: 'aviso_enviado',
            nextTriggerAt: null,
            updatedAt: nowIso,
          };
        }

        reminders[i] = rem;
        updatedCount++;
        continue;
      }

      // 3) Advance notice window reached (before targetAt)
      if (
        rem.advanceNoticeEnabled &&
        !Number.isNaN(advMs) &&
        advMs <= nowMs &&
        !rem.advanceSentAt &&
        !rem.dueSentAt
      ) {
        const copy = buildReminderNotificationMessage(rem, 'anticipado');
        triggeredNotifications.push({
          id: `rnot-${crypto.randomUUID().slice(0, 10)}`,
          reminderId: rem.id,
          fincaId: rem.fincaId,
          fincaNombre: rem.fincaNombre,
          campo: rem.campo,
          tipoActividad: rem.tipoActividad,
          triggerKind: 'anticipado',
          title: copy.title,
          message: copy.message,
          targetAt: rem.targetAt,
          triggeredAt: nowIso,
          isRead: false,
          isCompleted: false,
          createdAt: nowIso,
        });

        rem = {
          ...rem,
          advanceSentAt: nowIso,
          lastTriggeredAt: nowIso,
          status: 'aviso_enviado',
          updatedAt: nowIso,
        };
        rem.nextTriggerAt = computeNextTriggerForReminder(rem);
        reminders[i] = rem;
        updatedCount++;
      }
    }

    if (updatedCount > 0) {
      await writeStoredRemindersRaw(reminders);
    }
    if (triggeredNotifications.length > 0) {
      const existingNotifs = await readStoredReminderNotificationsRaw();
      await writeStoredReminderNotificationsRaw([
        ...triggeredNotifications,
        ...existingNotifs,
      ]);
    }

    return { triggeredNotifications, updatedCount };
  });
}

