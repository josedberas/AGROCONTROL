import crypto from 'node:crypto';
import { desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import {
  applications,
  dailyLogMessages,
  dailyLogs,
  expenses,
  farms,
  gasoilLogs,
  productionLogs,
  pumpFuelAlerts,
  pumpSessions,
  pumpTankLogs,
  recycleBin,
  riceVarieties,
  settlementItems,
  systemMeta,
  weatherNotifications,
} from './schema.ts';
import {
  canAccessFarmRecord,
  getFinancingConfig,
  getStageActivityRules,
  saveFinancingConfig,
  setSystemMeta,
  upsertStageActivityRule,
} from './agroRepo.ts';
import {
  deleteWeatherNotificationById,
  getWeatherNotificationFullById,
  restoreWeatherNotificationFromSnapshot,
} from '../../server/weather.ts';
import type { AppUser } from './users.ts';
import type {
  FarmPlot,
  FinancingExpenseOverride,
  RecycleBinEntityType,
  RecycleBinItem,
  StageActivityRule,
} from '../types/agro.ts';

const ADMIN_ONLY_ENTITY_TYPES = new Set<RecycleBinEntityType>([
  'farm',
  'pump_session',
  'pump_fuel_alert',
  'pump_tank_log',
]);

function isValidEntityType(val: string): val is RecycleBinEntityType {
  return [
    'farm',
    'farm_plot',
    'variety',
    'expense',
    'application',
    'gasoil',
    'production',
    'settlement',
    'daily_log',
    'pump_session',
    'pump_fuel_alert',
    'pump_tank_log',
    'weather_notification',
    'stage_rule',
  ].includes(val);
}

export function canUserSeeRecycleBinItem(
  user: AppUser,
  item: { entityType: string; fincaId: string | null; deletedByUid: string }
): boolean {
  if (!isValidEntityType(item.entityType)) return false;
  if (item.fincaId && !canAccessFarmRecord(user, item.fincaId)) return false;

  if (user.role === 'admin') return true;
  if (user.role === 'encargado_bitacora') {
    return item.entityType === 'daily_log';
  }
  if (ADMIN_ONLY_ENTITY_TYPES.has(item.entityType)) {
    return false;
  }
  return user.role === 'encargado' || user.role === 'visor';
}

export function canUserRestoreRecycleBinItem(
  user: AppUser,
  item: { entityType: string; fincaId: string | null; deletedByUid: string }
): boolean {
  if (user.role === 'visor') return false;
  if (!canUserSeeRecycleBinItem(user, item)) return false;
  if (ADMIN_ONLY_ENTITY_TYPES.has(item.entityType as RecycleBinEntityType)) {
    return user.role === 'admin';
  }
  if (user.role === 'encargado_bitacora') {
    return item.entityType === 'daily_log';
  }
  return user.role === 'admin' || user.role === 'encargado';
}

export function canUserPurgeRecycleBinItem(
  user: AppUser,
  item: { entityType: string; fincaId: string | null; deletedByUid: string }
): boolean {
  if (!canUserRestoreRecycleBinItem(user, item)) return false;
  if (item.entityType === 'daily_log' && user.role !== 'admin') {
    return item.deletedByUid === user.uid;
  }
  return true;
}

export async function listRecycleBinItemsForUser(
  user: AppUser,
  entityTypeFilter?: string
): Promise<RecycleBinItem[]> {
  try {
    const rows = await db
      .select({
        id: recycleBin.id,
        entityType: recycleBin.entityType,
        entityId: recycleBin.entityId,
        fincaId: recycleBin.fincaId,
        fincaNombre: recycleBin.fincaNombre,
        title: recycleBin.title,
        summary: recycleBin.summary,
        amount: recycleBin.amount,
        recordDate: recycleBin.recordDate,
        deletedByUid: recycleBin.deletedByUid,
        deletedByName: recycleBin.deletedByName,
        deletedAt: recycleBin.deletedAt,
      })
      .from(recycleBin)
      .orderBy(desc(recycleBin.deletedAt))
      .limit(300);

    return rows
      .filter((r) => {
        if (
          entityTypeFilter &&
          entityTypeFilter !== 'all' &&
          r.entityType !== entityTypeFilter
        ) {
          return false;
        }
        return canUserSeeRecycleBinItem(user, r);
      })
      .map((r) => ({
        id: r.id,
        entityType: r.entityType as RecycleBinEntityType,
        entityId: r.entityId,
        fincaId: r.fincaId || null,
        fincaNombre: r.fincaNombre || '',
        title: r.title,
        summary: r.summary || '',
        amount:
          r.amount !== null && r.amount !== undefined ? Number(r.amount) : null,
        recordDate: r.recordDate || '',
        deletedByUid: r.deletedByUid,
        deletedByName: r.deletedByName,
        deletedAt: r.deletedAt,
        canRestore: canUserRestoreRecycleBinItem(user, r),
        canPurge: canUserPurgeRecycleBinItem(user, r),
      }));
  } catch (error) {
    console.error('Database query failed (listRecycleBinItemsForUser):', error);
    throw new Error('Error al consultar la papelera de reciclaje.', { cause: error });
  }
}

function makeBinId(): string {
  return `bin-${crypto.randomUUID().slice(0, 10)}`;
}

// =========================================================================
// ARCHIVE + DELETE HELPERS (Transactional Snapshots)
// =========================================================================

export async function archiveAndDeleteFarm(
  farmId: string,
  user: AppUser
): Promise<boolean> {
  const finCfg = await getFinancingConfig();
  return db.transaction(async (tx) => {
    const farmRows = await tx
      .select()
      .from(farms)
      .where(eq(farms.id, farmId))
      .limit(1);
    const farm = farmRows[0];
    if (!farm) return false;

    const [
      expRows,
      appRows,
      gasRows,
      prodRows,
      setRows,
      logRows,
      msgRows,
      pumpRows,
      alertRows,
      tankLogRows,
    ] = await Promise.all([
      tx.select().from(expenses).where(eq(expenses.fincaId, farmId)),
      tx.select().from(applications).where(eq(applications.fincaId, farmId)),
      tx.select().from(gasoilLogs).where(eq(gasoilLogs.fincaId, farmId)),
      tx.select().from(productionLogs).where(eq(productionLogs.fincaId, farmId)),
      tx.select().from(settlementItems).where(eq(settlementItems.fincaId, farmId)),
      tx.select().from(dailyLogs).where(eq(dailyLogs.fincaId, farmId)),
      tx.select().from(dailyLogMessages).where(eq(dailyLogMessages.fincaId, farmId)),
      tx.select().from(pumpSessions).where(eq(pumpSessions.fincaId, farmId)),
      tx.select().from(pumpFuelAlerts).where(eq(pumpFuelAlerts.fincaId, farmId)),
      tx.select().from(pumpTankLogs).where(eq(pumpTankLogs.fincaId, farmId)),
    ]);

    const expOverrides: Record<string, FinancingExpenseOverride> = {};
    for (const e of expRows) {
      if (finCfg.expenseOverrides[e.id]) {
        expOverrides[e.id] = finCfg.expenseOverrides[e.id];
      }
    }
    const farmSetting = finCfg.farmSettings[farmId] || null;
    const totalInvested = expRows.reduce((s, e) => s + (Number(e.importe) || 0), 0);
    const displayName = farm.nombre.trim() || 'Finca sin nombre';

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'farm',
      entityId: farm.id,
      fincaId: farm.id,
      fincaNombre: displayName,
      title: displayName,
      summary: `${Number(farm.areaTotalTareas) || 0} ta · ${expRows.length} gastos · ${appRows.length} aplic. · ${prodRows.length} cosechas`,
      amount: totalInvested > 0 ? totalInvested : null,
      recordDate: farm.fechaSiembra || farm.createdAt.slice(0, 10),
      payload: {
        farm,
        expenses: expRows,
        applications: appRows,
        gasoilLogs: gasRows,
        productionLogs: prodRows,
        settlementItems: setRows,
        dailyLogs: logRows,
        dailyLogMessages: msgRows,
        pumpSessions: pumpRows,
        pumpFuelAlerts: alertRows,
        pumpTankLogs: tankLogRows,
        financingFarmSetting: farmSetting,
        financingExpenseOverrides: expOverrides,
      },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    await tx.delete(farms).where(eq(farms.id, farmId));
    return true;
  });
}

export async function archiveRemovedFarmPlots(params: {
  farmId: string;
  farmName: string;
  previousPlots: FarmPlot[];
  nextPlots: FarmPlot[];
  user: AppUser;
}): Promise<number> {
  const nextIds = new Set(
    params.nextPlots.map((p) => String(p?.id || '')).filter(Boolean)
  );
  const removed = params.previousPlots.filter(
    (p) => p && p.id && !nextIds.has(String(p.id))
  );
  if (removed.length === 0) return 0;

  const now = new Date().toISOString();
  await db.insert(recycleBin).values(
    removed.map((plot) => ({
      id: makeBinId(),
      entityType: 'farm_plot',
      entityId: String(plot.id),
      fincaId: params.farmId,
      fincaNombre: params.farmName || 'Finca',
      title: plot.nombre?.trim() || 'Campo eliminado',
      summary: `${Number(plot.areaTareas) || 0} ta · ${plot.variedad || 'Sin variedad'} · ${plot.etapa || 'Sin etapa'}`,
      amount: null,
      recordDate: now.slice(0, 10),
      payload: {
        fincaId: params.farmId,
        plot,
      },
      deletedByUid: params.user.uid,
      deletedByName: params.user.name,
      deletedAt: now,
    }))
  );
  return removed.length;
}

export async function archiveAndDeleteVariety(
  varietyId: string,
  user: AppUser
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(riceVarieties)
      .where(eq(riceVarieties.id, varietyId))
      .limit(1);
    const v = rows[0];
    if (!v) return false;

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'variety',
      entityId: v.id,
      fincaId: null,
      fincaNombre: 'Catálogo general',
      title: v.nombre,
      summary: `Ciclo ${v.cicloDias} días${v.notas ? ` · ${v.notas}` : ''}`,
      amount: null,
      recordDate: v.createdAt.slice(0, 10),
      payload: { variety: v },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    await tx.delete(riceVarieties).where(eq(riceVarieties.id, varietyId));
    return true;
  });
}

export async function archiveAndDeleteExpense(
  expenseId: string,
  user: AppUser
): Promise<boolean> {
  const finCfg = await getFinancingConfig();
  const existingOverride = finCfg.expenseOverrides[expenseId] || null;

  const deleted = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(expenses)
      .where(eq(expenses.id, expenseId))
      .limit(1);
    const exp = rows[0];
    if (!exp) return false;

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'expense',
      entityId: exp.id,
      fincaId: exp.fincaId,
      fincaNombre: exp.fincaNombre || 'Finca',
      title: exp.descripcion || exp.actividad || exp.categoria,
      summary: [exp.categoria, exp.campo, exp.proveedor].filter(Boolean).join(' · '),
      amount: Number(exp.importe) || 0,
      recordDate: exp.fecha,
      payload: {
        expense: exp,
        financingOverride: existingOverride,
      },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    await tx.delete(expenses).where(eq(expenses.id, expenseId));
    return true;
  });

  if (deleted && existingOverride) {
    try {
      const nextOverrides = { ...finCfg.expenseOverrides };
      delete nextOverrides[expenseId];
      await saveFinancingConfig({ expenseOverrides: nextOverrides });
    } catch {
      // non-fatal cleanup
    }
  }
  return deleted;
}

export async function archiveAndDeleteApplication(
  applicationId: string,
  user: AppUser
): Promise<boolean> {
  const finCfg = await getFinancingConfig();
  const removedOverrideIds: string[] = [];

  const deleted = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(applications)
      .where(eq(applications.id, applicationId))
      .limit(1);
    const appRow = rows[0];
    if (!appRow) return false;

    const linkedExpenseIds = [appRow.productExpenseId, appRow.serviceExpenseId].filter(
      (x): x is string => Boolean(x)
    );
    const linkedExpenses =
      linkedExpenseIds.length > 0
        ? await tx
            .select()
            .from(expenses)
            .where(inArray(expenses.id, linkedExpenseIds))
        : [];

    const financingOverrides: Record<string, FinancingExpenseOverride> = {};
    for (const le of linkedExpenses) {
      if (finCfg.expenseOverrides[le.id]) {
        financingOverrides[le.id] = finCfg.expenseOverrides[le.id];
        removedOverrideIds.push(le.id);
      }
    }

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'application',
      entityId: appRow.id,
      fincaId: appRow.fincaId,
      fincaNombre: appRow.fincaNombre || 'Finca',
      title: appRow.productoComercial,
      summary: [
        appRow.categoriaProducto,
        appRow.campo,
        `${Number(appRow.areaTratada) || 0} ta`,
      ]
        .filter(Boolean)
        .join(' · '),
      amount: Number(appRow.costoTotal) || 0,
      recordDate: appRow.fecha,
      payload: {
        application: appRow,
        linkedExpenses,
        financingOverrides,
      },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    if (linkedExpenseIds.length > 0) {
      await tx.delete(expenses).where(inArray(expenses.id, linkedExpenseIds));
    }
    await tx.delete(applications).where(eq(applications.id, applicationId));
    return true;
  });

  if (deleted && removedOverrideIds.length > 0) {
    try {
      const nextOverrides = { ...finCfg.expenseOverrides };
      for (const oid of removedOverrideIds) delete nextOverrides[oid];
      await saveFinancingConfig({ expenseOverrides: nextOverrides });
    } catch {
      // non-fatal
    }
  }
  return deleted;
}

export async function archiveAndDeleteGasoil(
  gasoilId: string,
  user: AppUser
): Promise<boolean> {
  const finCfg = await getFinancingConfig();
  let removedExpenseOverrideId: string | null = null;

  const deleted = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(gasoilLogs)
      .where(eq(gasoilLogs.id, gasoilId))
      .limit(1);
    const gasRow = rows[0];
    if (!gasRow) return false;

    const expRow = gasRow.expenseId
      ? (
          await tx
            .select()
            .from(expenses)
            .where(eq(expenses.id, gasRow.expenseId))
            .limit(1)
        )[0] || null
      : null;

    const setRow = gasRow.settlementItemId
      ? (
          await tx
            .select()
            .from(settlementItems)
            .where(eq(settlementItems.id, gasRow.settlementItemId))
            .limit(1)
        )[0] || null
      : null;

    const linkedPumpRows = await tx
      .select({ id: pumpSessions.id })
      .from(pumpSessions)
      .where(eq(pumpSessions.gasoilRecordId, gasoilId));

    const financingOverride =
      expRow && finCfg.expenseOverrides[expRow.id]
        ? finCfg.expenseOverrides[expRow.id]
        : null;
    if (expRow && financingOverride) {
      removedExpenseOverrideId = expRow.id;
    }

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'gasoil',
      entityId: gasRow.id,
      fincaId: gasRow.fincaId,
      fincaNombre: gasRow.fincaNombre || 'Finca',
      title: `Gasoil · ${gasRow.equipo}`,
      summary: `${Number(gasRow.galonesConsumidos).toFixed(2)} gal · ${gasRow.actividad || 'Consumo'}${gasRow.campo ? ` · ${gasRow.campo}` : ''}`,
      amount: Number(gasRow.costoTotal) || 0,
      recordDate: gasRow.fecha,
      payload: {
        gasoil: gasRow,
        expense: expRow,
        settlementItem: setRow,
        linkedPumpSessionIds: linkedPumpRows.map((p) => p.id),
        financingOverride,
      },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    if (linkedPumpRows.length > 0) {
      await tx
        .update(pumpSessions)
        .set({ gasoilRecordId: null })
        .where(eq(pumpSessions.gasoilRecordId, gasoilId));
    }
    if (gasRow.expenseId) {
      await tx.delete(expenses).where(eq(expenses.id, gasRow.expenseId));
    }
    if (gasRow.settlementItemId) {
      await tx
        .delete(settlementItems)
        .where(eq(settlementItems.id, gasRow.settlementItemId));
    }
    await tx.delete(gasoilLogs).where(eq(gasoilLogs.id, gasoilId));
    return true;
  });

  if (deleted && removedExpenseOverrideId) {
    try {
      const nextOverrides = { ...finCfg.expenseOverrides };
      delete nextOverrides[removedExpenseOverrideId];
      await saveFinancingConfig({ expenseOverrides: nextOverrides });
    } catch {
      // non-fatal
    }
  }
  return deleted;
}

export async function archiveAndDeleteProduction(
  productionId: string,
  user: AppUser
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(productionLogs)
      .where(eq(productionLogs.id, productionId))
      .limit(1);
    const p = rows[0];
    if (!p) return false;

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'production',
      entityId: p.id,
      fincaId: p.fincaId,
      fincaNombre: p.fincaNombre || 'Finca',
      title: `Cosecha ${Number(p.quintalesProducidos) || 0} qq${p.variedad ? ` · ${p.variedad}` : ''}`,
      summary: [
        p.campo,
        p.clienteFactoria ? `Factoría: ${p.clienteFactoria}` : '',
        p.numeroConduce ? `Conduce ${p.numeroConduce}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      amount: Number(p.ingresoBruto) || 0,
      recordDate: p.fechaCosecha,
      payload: { production: p },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    await tx.delete(productionLogs).where(eq(productionLogs.id, productionId));
    return true;
  });
}

export async function archiveAndDeleteSettlement(
  settlementId: string,
  user: AppUser
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(settlementItems)
      .where(eq(settlementItems.id, settlementId))
      .limit(1);
    const s = rows[0];
    if (!s) return false;

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'settlement',
      entityId: s.id,
      fincaId: s.fincaId,
      fincaNombre: s.fincaNombre || 'Finca',
      title: s.descripcion,
      summary: [s.tipo, s.etapa].filter(Boolean).join(' · '),
      amount: Number(s.monto) || 0,
      recordDate: s.fecha,
      payload: { settlement: s },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    await tx.delete(settlementItems).where(eq(settlementItems.id, settlementId));
    return true;
  });
}

export async function archiveAndDeleteDailyLog(
  logId: string,
  user: AppUser
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(dailyLogs)
      .where(eq(dailyLogs.id, logId))
      .limit(1);
    const logRow = rows[0];
    if (!logRow) return false;

    const msgRows = await tx
      .select()
      .from(dailyLogMessages)
      .where(eq(dailyLogMessages.logId, logId));

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'daily_log',
      entityId: logRow.id,
      fincaId: logRow.fincaId,
      fincaNombre: logRow.fincaNombre || 'Finca',
      title: logRow.tituloActividad,
      summary: `${logRow.authorName} · ${logRow.categoriaActividad} · ${msgRows.length} msg`,
      amount: null,
      recordDate: logRow.fecha,
      payload: {
        log: logRow,
        messages: msgRows,
      },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    await tx.delete(dailyLogs).where(eq(dailyLogs.id, logId));
    return true;
  });
}

export async function archiveAndDeletePumpSession(
  sessionId: string,
  user: AppUser
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(pumpSessions)
      .where(eq(pumpSessions.id, sessionId))
      .limit(1);
    const sess = rows[0];
    if (!sess) return false;

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'pump_session',
      entityId: sess.id,
      fincaId: sess.fincaId,
      fincaNombre: sess.fincaNombre || 'Finca',
      title: `Reloj Bomba · ${sess.operatorName}`,
      summary: `${Number(sess.hoursWorked).toFixed(2)} h · ${Number(sess.estimatedGallons).toFixed(2)} gal${sess.campo ? ` · ${sess.campo}` : ''}`,
      amount: null,
      recordDate: sess.startedAt.slice(0, 10),
      payload: { session: sess },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    await tx.delete(pumpSessions).where(eq(pumpSessions.id, sessionId));
    return true;
  });
}

export async function archiveAndDeletePumpFuelAlert(
  alertId: string,
  user: AppUser
): Promise<boolean> {
  const existingRows = await db
    .select()
    .from(pumpFuelAlerts)
    .where(eq(pumpFuelAlerts.id, alertId))
    .limit(1);
  const alertRow = existingRows[0];
  if (!alertRow) return false;

  if (alertRow.dedupKey) {
    try {
      const metaRows = await db
        .select({ value: systemMeta.value })
        .from(systemMeta)
        .where(eq(systemMeta.key, 'dismissed_pump_fuel_dedup_keys'))
        .limit(1);
      const parsed = metaRows[0]?.value ? JSON.parse(metaRows[0].value) : [];
      const list = Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string')
        : [];
      const next = Array.from(
        new Set([...list.filter((k) => k !== alertRow.dedupKey), alertRow.dedupKey])
      ).slice(-300);
      await setSystemMeta('dismissed_pump_fuel_dedup_keys', JSON.stringify(next));
    } catch {
      // ignore meta parse issues
    }
  }

  await db.transaction(async (tx) => {
    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'pump_fuel_alert',
      entityId: alertRow.id,
      fincaId: alertRow.fincaId,
      fincaNombre: alertRow.fincaNombre || 'Finca',
      title: alertRow.title,
      summary: alertRow.message,
      amount: null,
      recordDate: alertRow.createdAt.slice(0, 10),
      payload: { alert: alertRow },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });
    await tx.delete(pumpFuelAlerts).where(eq(pumpFuelAlerts.id, alertId));
  });

  return true;
}

export async function archiveAndDeletePumpTankLog(
  tankLogId: string,
  user: AppUser
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(pumpTankLogs)
      .where(eq(pumpTankLogs.id, tankLogId))
      .limit(1);
    const row = rows[0];
    if (!row) return false;

    const eventLabel =
      row.eventType === 'tanque_gastado' ? 'Tanque gastado' : 'Recarga tanque';

    await tx.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'pump_tank_log',
      entityId: row.id,
      fincaId: row.fincaId,
      fincaNombre: row.fincaNombre || 'Finca',
      title: `${eventLabel} (${row.pumpBrand}) · ${row.encargadoName}`,
      summary: `${Number(row.gallons).toFixed(2)} gal · ${Number(row.hoursWorked).toFixed(2)} h · ${Number(row.efficiencyPct).toFixed(1)}% efic.`,
      amount: null,
      recordDate: row.fecha,
      payload: { tankLog: row },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });

    await tx.delete(pumpTankLogs).where(eq(pumpTankLogs.id, tankLogId));
    return true;
  });
}

export async function archiveAndDeleteWeatherNotification(
  notificationId: string,
  user: AppUser
): Promise<boolean> {
  const existing = await getWeatherNotificationFullById(notificationId);
  if (!existing) return false;

  await db.insert(recycleBin).values({
    id: makeBinId(),
    entityType: 'weather_notification',
    entityId: existing.id,
    fincaId: existing.fincaId,
    fincaNombre: existing.fincaNombre || 'Finca',
    title: existing.title,
    summary: existing.message,
    amount: null,
    recordDate: existing.targetDate || existing.createdAt.slice(0, 10),
    payload: { notification: existing },
    deletedByUid: user.uid,
    deletedByName: user.name,
    deletedAt: new Date().toISOString(),
  });

  await deleteWeatherNotificationById(notificationId);
  return true;
}

export async function archiveAndDeleteStageRule(
  ruleId: string,
  user: AppUser
): Promise<StageActivityRule[]> {
  const rules = await getStageActivityRules();
  const target = rules.find((r) => r.id === ruleId);
  if (target) {
    await db.insert(recycleBin).values({
      id: makeBinId(),
      entityType: 'stage_rule',
      entityId: target.id,
      fincaId: null,
      fincaNombre: 'Reglas IA',
      title: target.label,
      summary: `${target.categoria} · ${
        target.mode === 'once_per_stage' ? '1 vez por etapa' : 'Repetible'
      }`,
      amount: null,
      recordDate: target.updatedAt.slice(0, 10),
      payload: { rule: target },
      deletedByUid: user.uid,
      deletedByName: user.name,
      deletedAt: new Date().toISOString(),
    });
  }
  const filtered = rules.filter((r) => r.id !== ruleId);
  await setSystemMeta('ai_stage_frequency_rules_v1', JSON.stringify(filtered));
  return filtered;
}

// =========================================================================
// RESTORE & PERMANENT DELETE
// =========================================================================

export async function restoreRecycleBinItem(
  binId: string,
  user: AppUser
): Promise<{
  entityType: RecycleBinEntityType;
  broadcastEntities: string[];
  message: string;
}> {
  const rows = await db
    .select()
    .from(recycleBin)
    .where(eq(recycleBin.id, binId))
    .limit(1);
  const item = rows[0];
  if (!item) {
    throw Object.assign(new Error('Elemento no encontrado en la papelera.'), {
      statusCode: 404,
    });
  }
  if (!canUserRestoreRecycleBinItem(user, item)) {
    throw Object.assign(
      new Error('No tienes permisos para restaurar este elemento.'),
      { statusCode: 403 }
    );
  }

  const p = (item.payload || {}) as Record<string, any>;
  const entityType = item.entityType as RecycleBinEntityType;

  const ensureParentFarmExists = async (fincaId: string, farmLabel: string) => {
    const fRows = await db
      .select({ id: farms.id })
      .from(farms)
      .where(eq(farms.id, fincaId))
      .limit(1);
    if (!fRows[0]) {
      throw Object.assign(
        new Error(
          `Primero debes restaurar la finca "${farmLabel || 'correspondiente'}" desde la papelera antes de restaurar este registro.`
        ),
        { statusCode: 409 }
      );
    }
  };

  if (entityType === 'farm') {
    const farmRow = p.farm as typeof farms.$inferInsert;
    if (!farmRow || !farmRow.id) {
      throw new Error('Los datos de la finca eliminada están incompletos.');
    }

    await db.transaction(async (tx) => {
      await tx.insert(farms).values(farmRow).onConflictDoNothing();
      if (Array.isArray(p.expenses) && p.expenses.length > 0) {
        await tx.insert(expenses).values(p.expenses).onConflictDoNothing();
      }
      if (Array.isArray(p.applications) && p.applications.length > 0) {
        await tx.insert(applications).values(p.applications).onConflictDoNothing();
      }
      if (Array.isArray(p.gasoilLogs) && p.gasoilLogs.length > 0) {
        await tx.insert(gasoilLogs).values(p.gasoilLogs).onConflictDoNothing();
      }
      if (Array.isArray(p.productionLogs) && p.productionLogs.length > 0) {
        await tx.insert(productionLogs).values(p.productionLogs).onConflictDoNothing();
      }
      if (Array.isArray(p.settlementItems) && p.settlementItems.length > 0) {
        await tx.insert(settlementItems).values(p.settlementItems).onConflictDoNothing();
      }
      if (Array.isArray(p.dailyLogs) && p.dailyLogs.length > 0) {
        await tx.insert(dailyLogs).values(p.dailyLogs).onConflictDoNothing();
      }
      if (Array.isArray(p.dailyLogMessages) && p.dailyLogMessages.length > 0) {
        await tx.insert(dailyLogMessages).values(p.dailyLogMessages).onConflictDoNothing();
      }
      if (Array.isArray(p.pumpSessions) && p.pumpSessions.length > 0) {
        await tx.insert(pumpSessions).values(p.pumpSessions).onConflictDoNothing();
      }
      if (Array.isArray(p.pumpFuelAlerts) && p.pumpFuelAlerts.length > 0) {
        await tx.insert(pumpFuelAlerts).values(p.pumpFuelAlerts).onConflictDoNothing();
      }
      if (Array.isArray(p.pumpTankLogs) && p.pumpTankLogs.length > 0) {
        await tx.insert(pumpTankLogs).values(p.pumpTankLogs).onConflictDoNothing();
      }
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    if (p.financingFarmSetting || p.financingExpenseOverrides) {
      const cfg = await getFinancingConfig();
      const nextFarmSettings = { ...cfg.farmSettings };
      if (p.financingFarmSetting) {
        nextFarmSettings[farmRow.id] = p.financingFarmSetting;
      }
      const nextOverrides = {
        ...cfg.expenseOverrides,
        ...(p.financingExpenseOverrides || {}),
      };
      await saveFinancingConfig({
        farmSettings: nextFarmSettings,
        expenseOverrides: nextOverrides,
      });
    }

    return {
      entityType,
      broadcastEntities: ['all', 'recycle_bin'],
      message: `Finca "${item.title}" y todos sus registros asociados restaurados.`,
    };
  }

  if (entityType === 'farm_plot') {
    const fincaId = String(p.fincaId || item.fincaId || '');
    const plot = p.plot as FarmPlot;
    if (!fincaId || !plot) {
      throw new Error('Datos del campo incompletos.');
    }
    await ensureParentFarmExists(fincaId, item.fincaNombre);

    await db.transaction(async (tx) => {
      const fRows = await tx
        .select()
        .from(farms)
        .where(eq(farms.id, fincaId))
        .limit(1);
      const farm = fRows[0];
      if (!farm) throw new Error('Finca destino no encontrada.');
      const currCampos = Array.isArray(farm.campos) ? (farm.campos as FarmPlot[]) : [];
      const alreadyExists = currCampos.some((c) => c.id === plot.id);
      const nextCampos = alreadyExists ? currCampos : [...currCampos, plot];
      const sumCampos = nextCampos.reduce(
        (acc, c) => acc + (Number(c.areaTareas) || 0),
        0
      );
      const nextTotal = Math.max(Number(farm.areaTotalTareas) || 0, sumCampos);
      const nextVars = Array.isArray(farm.variedades) ? [...farm.variedades] : [];
      if (plot.variedad && !nextVars.includes(plot.variedad)) {
        nextVars.push(plot.variedad);
      }

      await tx
        .update(farms)
        .set({
          campos: nextCampos,
          areaTotalTareas: nextTotal,
          variedades: nextVars,
        })
        .where(eq(farms.id, fincaId));

      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    return {
      entityType,
      broadcastEntities: ['farms', 'recycle_bin'],
      message: `Campo "${item.title}" restaurado dentro de "${item.fincaNombre}".`,
    };
  }

  if (entityType === 'variety') {
    const v = p.variety as typeof riceVarieties.$inferInsert;
    if (!v || !v.id) throw new Error('Datos de variedad incompletos.');
    await db.transaction(async (tx) => {
      await tx.insert(riceVarieties).values(v).onConflictDoNothing();
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });
    return {
      entityType,
      broadcastEntities: ['varieties', 'recycle_bin'],
      message: `Variedad "${item.title}" restaurada al catálogo.`,
    };
  }

  if (entityType === 'expense') {
    const exp = p.expense as typeof expenses.$inferInsert;
    if (!exp || !exp.id) throw new Error('Datos del gasto incompletos.');
    await ensureParentFarmExists(exp.fincaId, exp.fincaNombre || item.fincaNombre);

    await db.transaction(async (tx) => {
      let cleanAppId = exp.applicationId || null;
      if (cleanAppId) {
        const appExists = await tx
          .select({ id: applications.id })
          .from(applications)
          .where(eq(applications.id, cleanAppId))
          .limit(1);
        if (!appExists[0]) cleanAppId = null;
      }
      let cleanGasId = exp.gasoilId || null;
      if (cleanGasId) {
        const gasExists = await tx
          .select({ id: gasoilLogs.id })
          .from(gasoilLogs)
          .where(eq(gasoilLogs.id, cleanGasId))
          .limit(1);
        if (!gasExists[0]) cleanGasId = null;
      }

      await tx
        .insert(expenses)
        .values({ ...exp, applicationId: cleanAppId, gasoilId: cleanGasId })
        .onConflictDoNothing();
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    if (p.financingOverride) {
      const cfg = await getFinancingConfig();
      await saveFinancingConfig({
        expenseOverrides: {
          ...cfg.expenseOverrides,
          [exp.id]: p.financingOverride,
        },
      });
    }

    return {
      entityType,
      broadcastEntities: ['expenses', 'financing', 'recycle_bin'],
      message: `Gasto "${item.title}" restaurado correctamente.`,
    };
  }

  if (entityType === 'application') {
    const appRow = p.application as typeof applications.$inferInsert;
    const linkedExps = Array.isArray(p.linkedExpenses)
      ? (p.linkedExpenses as (typeof expenses.$inferInsert)[])
      : [];
    if (!appRow || !appRow.id) throw new Error('Datos de aplicación incompletos.');
    await ensureParentFarmExists(appRow.fincaId, appRow.fincaNombre || item.fincaNombre);

    await db.transaction(async (tx) => {
      if (linkedExps.length > 0) {
        await tx.insert(expenses).values(linkedExps).onConflictDoNothing();
      }
      await tx.insert(applications).values(appRow).onConflictDoNothing();
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    if (p.financingOverrides && Object.keys(p.financingOverrides).length > 0) {
      const cfg = await getFinancingConfig();
      await saveFinancingConfig({
        expenseOverrides: {
          ...cfg.expenseOverrides,
          ...p.financingOverrides,
        },
      });
    }

    return {
      entityType,
      broadcastEntities: ['applications', 'expenses', 'financing', 'recycle_bin'],
      message: `Aplicación "${item.title}" restaurada correctamente.`,
    };
  }

  if (entityType === 'gasoil') {
    const gasRow = p.gasoil as typeof gasoilLogs.$inferInsert;
    const expRow = (p.expense as typeof expenses.$inferInsert) || null;
    const setRow = (p.settlementItem as typeof settlementItems.$inferInsert) || null;
    const pumpIds = Array.isArray(p.linkedPumpSessionIds)
      ? (p.linkedPumpSessionIds as string[])
      : [];
    if (!gasRow || !gasRow.id) throw new Error('Datos de gasoil incompletos.');
    await ensureParentFarmExists(gasRow.fincaId, gasRow.fincaNombre || item.fincaNombre);

    await db.transaction(async (tx) => {
      if (expRow) {
        await tx.insert(expenses).values(expRow).onConflictDoNothing();
      }
      if (setRow) {
        await tx.insert(settlementItems).values(setRow).onConflictDoNothing();
      }
      await tx.insert(gasoilLogs).values(gasRow).onConflictDoNothing();
      if (pumpIds.length > 0) {
        await tx
          .update(pumpSessions)
          .set({ gasoilRecordId: gasRow.id })
          .where(inArray(pumpSessions.id, pumpIds));
      }
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    if (expRow && p.financingOverride) {
      const cfg = await getFinancingConfig();
      await saveFinancingConfig({
        expenseOverrides: {
          ...cfg.expenseOverrides,
          [expRow.id]: p.financingOverride,
        },
      });
    }

    return {
      entityType,
      broadcastEntities: ['gasoil', 'expenses', 'settlement', 'pump_sessions', 'recycle_bin'],
      message: `Registro de "${item.title}" restaurado correctamente.`,
    };
  }

  if (entityType === 'production') {
    const prodRow = p.production as typeof productionLogs.$inferInsert;
    if (!prodRow || !prodRow.id) throw new Error('Datos de producción incompletos.');
    await ensureParentFarmExists(prodRow.fincaId, prodRow.fincaNombre || item.fincaNombre);

    await db.transaction(async (tx) => {
      await tx.insert(productionLogs).values(prodRow).onConflictDoNothing();
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    return {
      entityType,
      broadcastEntities: ['production', 'recycle_bin'],
      message: `Registro de cosecha "${item.title}" restaurado correctamente.`,
    };
  }

  if (entityType === 'settlement') {
    const setRow = p.settlement as typeof settlementItems.$inferInsert;
    if (!setRow || !setRow.id) throw new Error('Datos de liquidación incompletos.');
    await ensureParentFarmExists(setRow.fincaId, setRow.fincaNombre || item.fincaNombre);

    await db.transaction(async (tx) => {
      await tx.insert(settlementItems).values(setRow).onConflictDoNothing();
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    return {
      entityType,
      broadcastEntities: ['settlement', 'recycle_bin'],
      message: `Movimiento "${item.title}" restaurado en liquidación.`,
    };
  }

  if (entityType === 'daily_log') {
    const logRow = p.log as typeof dailyLogs.$inferInsert;
    const msgRows = Array.isArray(p.messages)
      ? (p.messages as (typeof dailyLogMessages.$inferInsert)[])
      : [];
    if (!logRow || !logRow.id) throw new Error('Datos de bitácora incompletos.');
    await ensureParentFarmExists(logRow.fincaId, logRow.fincaNombre || item.fincaNombre);

    await db.transaction(async (tx) => {
      await tx.insert(dailyLogs).values(logRow).onConflictDoNothing();
      if (msgRows.length > 0) {
        await tx.insert(dailyLogMessages).values(msgRows).onConflictDoNothing();
      }
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    return {
      entityType,
      broadcastEntities: ['daily_logs', 'recycle_bin'],
      message: `Bitácora "${item.title}" restaurada correctamente.`,
    };
  }

  if (entityType === 'pump_session') {
    const sess = p.session as typeof pumpSessions.$inferInsert;
    if (!sess || !sess.id) throw new Error('Datos de turno de bomba incompletos.');
    await ensureParentFarmExists(sess.fincaId, sess.fincaNombre || item.fincaNombre);

    await db.transaction(async (tx) => {
      let cleanGasId = sess.gasoilRecordId || null;
      if (cleanGasId) {
        const gRows = await tx
          .select({ id: gasoilLogs.id })
          .from(gasoilLogs)
          .where(eq(gasoilLogs.id, cleanGasId))
          .limit(1);
        if (!gRows[0]) cleanGasId = null;
      }
      await tx
        .insert(pumpSessions)
        .values({ ...sess, gasoilRecordId: cleanGasId })
        .onConflictDoNothing();
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    return {
      entityType,
      broadcastEntities: ['pump_sessions', 'recycle_bin'],
      message: `Turno de bomba "${item.title}" restaurado.`,
    };
  }

  if (entityType === 'pump_fuel_alert') {
    const alertRow = p.alert as typeof pumpFuelAlerts.$inferInsert;
    if (!alertRow || !alertRow.id) throw new Error('Datos de alerta incompletos.');
    await ensureParentFarmExists(alertRow.fincaId, alertRow.fincaNombre || item.fincaNombre);

    if (alertRow.dedupKey) {
      try {
        const metaRows = await db
          .select({ value: systemMeta.value })
          .from(systemMeta)
          .where(eq(systemMeta.key, 'dismissed_pump_fuel_dedup_keys'))
          .limit(1);
        const parsed = metaRows[0]?.value ? JSON.parse(metaRows[0].value) : [];
        if (Array.isArray(parsed)) {
          const next = parsed.filter((k) => k !== alertRow.dedupKey);
          await setSystemMeta('dismissed_pump_fuel_dedup_keys', JSON.stringify(next));
        }
      } catch {
        // non-fatal
      }
    }

    await db.transaction(async (tx) => {
      await tx.insert(pumpFuelAlerts).values(alertRow).onConflictDoNothing();
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    return {
      entityType,
      broadcastEntities: ['pump_fuel_alerts', 'recycle_bin'],
      message: `Alerta de gasoil "${item.title}" restaurada.`,
    };
  }

  if (entityType === 'pump_tank_log') {
    const tankLog = p.tankLog as typeof pumpTankLogs.$inferInsert;
    if (!tankLog || !tankLog.id) throw new Error('Datos de tanque incompletos.');
    await ensureParentFarmExists(tankLog.fincaId, tankLog.fincaNombre || item.fincaNombre);

    await db.transaction(async (tx) => {
      await tx.insert(pumpTankLogs).values(tankLog).onConflictDoNothing();
      await tx.delete(recycleBin).where(eq(recycleBin.id, binId));
    });

    return {
      entityType,
      broadcastEntities: ['pump_tanks', 'recycle_bin'],
      message: `Registro de tanque "${item.title}" restaurado.`,
    };
  }

  if (entityType === 'weather_notification') {
    const notif = p.notification as typeof weatherNotifications.$inferInsert;
    if (!notif || !notif.id) throw new Error('Datos de notificación incompletos.');
    await restoreWeatherNotificationFromSnapshot(notif);
    await db.delete(recycleBin).where(eq(recycleBin.id, binId));

    return {
      entityType,
      broadcastEntities: ['weather', 'recycle_bin'],
      message: `Notificación climática "${item.title}" restaurada.`,
    };
  }

  if (entityType === 'stage_rule') {
    const rule = p.rule as StageActivityRule;
    if (!rule || !rule.label) throw new Error('Datos de regla incompletos.');
    await upsertStageActivityRule({
      id: rule.id,
      label: rule.label,
      categoria: rule.categoria,
      keywords: rule.keywords,
      mode: rule.mode,
      source: rule.source,
      notes: rule.notes,
    });
    await db.delete(recycleBin).where(eq(recycleBin.id, binId));

    return {
      entityType,
      broadcastEntities: ['recycle_bin'],
      message: `Regla IA "${item.title}" restaurada.`,
    };
  }

  throw new Error('Tipo de elemento no soportado para restauración.');
}

export async function permanentlyDeleteRecycleBinItem(
  binId: string,
  user: AppUser
): Promise<boolean> {
  const rows = await db
    .select({
      id: recycleBin.id,
      entityType: recycleBin.entityType,
      fincaId: recycleBin.fincaId,
      deletedByUid: recycleBin.deletedByUid,
    })
    .from(recycleBin)
    .where(eq(recycleBin.id, binId))
    .limit(1);
  const item = rows[0];
  if (!item) return false;

  if (!canUserPurgeRecycleBinItem(user, item)) {
    throw Object.assign(
      new Error('No tienes permisos para eliminar definitivamente este elemento.'),
      { statusCode: 403 }
    );
  }

  await db.delete(recycleBin).where(eq(recycleBin.id, binId));
  return true;
}

export async function emptyRecycleBinForUser(
  user: AppUser,
  entityTypeFilter?: string
): Promise<number> {
  if (user.role === 'visor') {
    throw Object.assign(new Error('No tienes permisos para vaciar la papelera.'), {
      statusCode: 403,
    });
  }

  const rows = await db
    .select({
      id: recycleBin.id,
      entityType: recycleBin.entityType,
      fincaId: recycleBin.fincaId,
      deletedByUid: recycleBin.deletedByUid,
    })
    .from(recycleBin);

  const deletableIds = rows
    .filter((r) => {
      if (
        entityTypeFilter &&
        entityTypeFilter !== 'all' &&
        r.entityType !== entityTypeFilter
      ) {
        return false;
      }
      return canUserPurgeRecycleBinItem(user, r);
    })
    .map((r) => r.id);

  if (deletableIds.length === 0) return 0;

  await db.delete(recycleBin).where(inArray(recycleBin.id, deletableIds));
  return deletableIds.length;
}
