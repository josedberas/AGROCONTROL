import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Response } from 'express';
import type { AuthedRequest } from './src/middleware/auth.ts';
import {
  canAccessFarm,
  clearEncargadoSessionCookie,
  issueEncargadoSessionToken,
  requireAdmin,
  requireAuth,
  requireFullOperationsAccess,
  requireWriteAccess,
  setEncargadoSessionCookie,
} from './src/middleware/auth.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  acceptEncargadoInvite,
  acceptEncargadoInviteWithCredentials,
  authenticateEncargadoCredentials,
  createEncargadoInvite,
  createInvitedUser,
  listEncargadoInvites,
  listUsers,
  revokeEncargadoInvite,
  updateUserAccount,
  validateEncargadoInviteToken,
} from './src/db/users.ts';
import {
  addDailyLogMessage,
  buildFullExportPayload,
  clearAiChatHistory,
  commitDailyLogActivities,
  computeAllPumpFuelAudits,
  completeActivityReminder,
  convertFarmToPlotRecord,
  createActivityReminder,
  createApplicationWithExpenses,
  createDailyLogRecord,
  createExpenseRecord,
  createExpenseRecordsBatch,
  createFarmRecord,
  createGasoilWithLinked,
  createProductionRecord,
  createPumpTankLog,
  createSettlementRecord,
  createVarietyRecord,
  deleteActivityReminder,
  deleteCropKnowledgeItem,
  deleteReceiptTemplate,
  deleteReminderNotification,
  evaluateDueActivityReminders,
  evaluatePumpFuelAlertForFarm,
  findDuplicateExpenseInvoice,
  findOcrDuplicateExpense,
  findStageDuplicateMatches,
  getAiChatHistory,
  getApplicationById,
  getAutoCloudBackupStatus,
  getCropKnowledgeItems,
  getDailyLogById,
  getDatasetForUser,
  getExpenseById,
  getFarmById,
  getFinancingConfig,
  getGasoilById,
  getIssuedReceiptByNumber,
  getIssuedReceipts,
  getProductionById,
  getPumpSessionById,
  getPumpTankLogById,
  getReceiptTemplates,
  getRunningPumpSessionForFarm,
  getScopedAssistantDataset,
  getSettlementById,
  getStageActivityRules,
  getSystemMeta,
  getVarietyById,
  incrementStageRuleTrigger,
  issueOrUpdateReceipt,
  linkPumpSessionGasoil,
  listActivityReminders,
  listDailyLogsForUser,
  listFarms,
  listPumpFuelAlerts,
  listPumpSessionsForUser,
  listPumpTankLogs,
  listReminderNotifications,
  listVarieties,
  loadDemoData,
  markDailyLogRead,
  markPumpFuelAlertsRead,
  markReminderNotificationsRead,
  parseOptionalCoordinate,
  readAutoCloudBackupFile,
  resetFarmPumpAuditCycle,
  restoreBackupPayload,
  saveAiChatHistory,
  saveAutoCloudBackup,
  saveFinancingConfig,
  setDefaultReceiptTemplate,
  setSystemMeta,
  snoozeActivityReminder,
  startPumpSession,
  stopPumpSession,
  syncAutoCropKnowledgeFromDataset,
  triggerTestReminderNotification,
  updateActivityReminder,
  updateApplicationWithExpenses,
  updateExpenseRecord,
  updateFarmRecord,
  updateGasoilWithLinked,
  updateProductionRecord,
  updatePumpTankLog,
  updateSettlementRecord,
  updateVarietyRecord,
  upsertCropKnowledgeItem,
  upsertFinancingExpenseOverride,
  upsertReceiptTemplate,
  upsertStageActivityRule,
} from './src/db/agroRepo.ts';
import {
  ISEKI_DEFAULT_GALLONS_PER_HOUR,
  ISEKI_PUMP_BRAND,
} from './src/utils/agroCalculations.ts';
import type {
  AiLearnedKnowledgeEvent,
  AiReasoningMode,
  CropKnowledgeTopic,
  PumpTankEventType,
} from './src/types/agro.ts';
import {
  archiveAndDeleteApplication,
  archiveAndDeleteDailyLog,
  archiveAndDeleteExpense,
  archiveAndDeleteFarm,
  archiveAndDeleteGasoil,
  archiveAndDeleteProduction,
  archiveAndDeletePumpFuelAlert,
  archiveAndDeletePumpSession,
  archiveAndDeletePumpTankLog,
  archiveAndDeleteSettlement,
  archiveAndDeleteStageRule,
  archiveAndDeleteVariety,
  archiveAndDeleteWeatherNotification,
  archiveRemovedFarmPlots,
  emptyRecycleBinForUser,
  listRecycleBinItemsForUser,
  permanentlyDeleteRecycleBinItem,
  restoreRecycleBinItem,
} from './src/db/recycleBinRepo.ts';
import type { FarmContextItem, VarietyContextItem } from './server/ai.ts';
import {
  askFarmAiAssistant,
  extractReceiptTemplateFromPhoto,
  formatFriendlyAiError,
  interpretDailyLogActivities,
  parseInvoicePhoto,
  parseVoiceOperation,
  resolveVoiceModificationPlan,
  synthesizeSpeechWav,
  transcribeAudioBuffer,
} from './server/ai.ts';
import type { WeatherAlertMessage, WeatherAlertType } from './server/weather.ts';
import {
  createTestWeatherNotification,
  geocodeLocationQuery,
  getFarmWeatherAndEvaluateAlerts,
  getMapsServerApiKey,
  getWeatherAlertSettings,
  getWeatherNotificationById,
  isValidCoordinates,
  listWeatherNotifications,
  markWeatherNotificationsReadByFarms,
  markWeatherNotificationsReadById,
  updateWeatherAlertSettings,
} from './server/weather.ts';
import {
  checkAndRunScheduledExcelBackup,
  generateAndSaveServerExcelBackup,
  getExcelBackupStatus,
  resolveSafeExcelBackupPath,
  updateExcelBackupSchedule,
} from './server/excelBackup.ts';

const app = express();
const PORT =
  Number(process.env.DEFAULT_APP_PORT) ||
  (process.env.NODE_ENV === 'production' ? Number(process.env.PORT) || 3000 : 3000);

app.use(express.json({ limit: '15mb' }));

// SSE clients for real-time multi-device sync
interface SseClient {
  id: string;
  role: string;
  res: Response;
}
const sseClients = new Map<string, SseClient>();

function broadcastChange(
  entity: string,
  meta?: {
    adminOnly?: boolean;
    eventKind?: string;
    senderUid?: string;
    senderName?: string;
    fincaId?: string;
    fincaNombre?: string;
    title?: string;
    preview?: string;
  }
) {
  void saveAutoCloudBackup(
    entity === 'farms' || entity === 'production' || entity === 'all'
  );
  const payload = JSON.stringify({
    type: 'data_changed',
    entity,
    timestamp: new Date().toISOString(),
    ...(meta ? { meta } : {}),
  });
  for (const client of sseClients.values()) {
    if (meta?.adminOnly && client.role !== 'admin') {
      continue;
    }
    try {
      client.res.write(`data: ${payload}\n\n`);
    } catch {
      sseClients.delete(client.id);
    }
  }
}

async function checkPumpFuelAfterMutation(
  fincaId: string,
  triggerSource: 'gasoil_expense' | 'pump_stop' | 'manual'
) {
  try {
    const { newAlert } = await evaluatePumpFuelAlertForFarm(fincaId, triggerSource);
    if (newAlert) {
      broadcastChange('pump_fuel_alerts', {
        adminOnly: true,
        eventKind: 'pump_fuel_alert',
        fincaId: newAlert.fincaId,
        fincaNombre: newAlert.fincaNombre,
        title: newAlert.title,
        preview: newAlert.message,
      });
    }
    return newAlert;
  } catch {
    return null;
  }
}

let lastScheduledBackupCheckMs = 0;
function maybeRunScheduledExcelBackupLazily() {
  const now = Date.now();
  if (now - lastScheduledBackupCheckMs < 10 * 60 * 1000) return;
  lastScheduledBackupCheckMs = now;
  void checkAndRunScheduledExcelBackup();
}

async function getFarmContextList(user: NonNullable<AuthedRequest['user']>): Promise<FarmContextItem[]> {
  const rows = await listFarms();
  return rows
    .filter((r) => canAccessFarm(user, r.id))
    .map((r) => ({
      id: r.id,
      nombre: r.nombre,
      encargado: r.encargado,
      etapaActual: r.etapaActual,
      areaTotalTareas: Number(r.areaTotalTareas) || 0,
      campos: Array.isArray(r.campos) ? r.campos : [],
      variedades: Array.isArray(r.variedades) ? r.variedades : [],
    }));
}

async function getVarietyContextList(): Promise<VarietyContextItem[]> {
  const rows = await listVarieties();
  return rows.map((r) => ({
    id: r.id,
    nombre: r.nombre,
    cicloDias: Number(r.cicloDias) || 0,
  }));
}

async function resolveServerEstimatedHarvestDate(
  fechaSiembra: string,
  variedades: string[],
  explicitEst: string
): Promise<string> {
  const cleanEst = String(explicitEst || '').trim();
  if (cleanEst) return cleanEst;
  const cleanSiembra = String(fechaSiembra || '').trim();
  if (!cleanSiembra) return '';
  const match = cleanSiembra.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';

  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[-_/.,]+/g, ' ')
      .replace(/\s+/g, '')
      .trim();

  const catalog = await getVarietyContextList();
  for (const vName of variedades) {
    const k = norm(vName);
    if (!k) continue;
    const hit = catalog.find((c) => norm(c.nombre) === k);
    if (hit && hit.cicloDias > 0) {
      const dt = new Date(
        Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      );
      if (!Number.isNaN(dt.getTime())) {
        dt.setUTCDate(dt.getUTCDate() + Math.round(hit.cicloDias));
        return dt.toISOString().slice(0, 10);
      }
    }
  }
  return '';
}

// =========================================================================
// AUTH ROUTES (Firebase Auth + Credential Session for Encargados + Cloud SQL)
// =========================================================================

const authAttemptTracker = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(key: string, maxAttempts = 15, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const existing = authAttemptTracker.get(key);
  if (!existing || existing.resetAt <= now) {
    authAttemptTracker.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxAttempts) {
    return false;
  }
  existing.count += 1;
  return true;
}

app.post('/api/auth/encargado-login', async (req, res) => {
  const { identifier, password } = req.body || {};
  const cleanId = String(identifier || '').trim().toLowerCase();
  const ipKey = String(req.ip || req.headers['x-forwarded-for'] || 'unknown');
  if (!checkAuthRateLimit(`login:${ipKey}:${cleanId}`, 12, 10 * 60 * 1000)) {
    return res.status(429).json({
      error: 'Demasiados intentos seguidos. Espera unos minutos e intenta de nuevo.',
    });
  }
  if (!cleanId || typeof password !== 'string' || !password) {
    return res.status(400).json({
      error: 'Ingresa tu teléfono/usuario y contraseña.',
    });
  }
  try {
    const user = await authenticateEncargadoCredentials({
      identifier: cleanId,
      password,
    });
    if (!user) {
      return res.status(401).json({
        error: 'Usuario o contraseña incorrectos, o tu cuenta fue desactivada.',
      });
    }
    const token = issueEncargadoSessionToken(user);
    setEncargadoSessionCookie(req, res, token);
    res.json({ token, user });
  } catch (err: any) {
    res.status(500).json({
      error: err?.message || 'Error al iniciar sesión de encargado.',
    });
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearEncargadoSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({
    user: req.user,
    ...(req.refreshedEncToken ? { sessionToken: req.refreshedEncToken } : {}),
  });
});

// =========================================================================
// SSE STREAM FOR MULTI-DEVICE SYNC
// =========================================================================

app.get('/api/events', requireAuth, (req: AuthedRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const clientId = crypto.randomUUID();
  sseClients.set(clientId, {
    id: clientId,
    role: req.user?.role || 'encargado',
    res,
  });
  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(clientId);
  });
});

// =========================================================================
// FULL DATASET SNAPSHOT
// =========================================================================

app.get('/api/dataset', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const dataset = await getDatasetForUser(req.user!);
    maybeRunScheduledExcelBackupLazily();
    res.json(dataset);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar los datos.' });
  }
});

// =========================================================================
// FARMS CRUD
// =========================================================================

app.post('/api/farms', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Solo los administradores pueden crear fincas.' });
  }
  try {
    const b = req.body || {};
    const id = `finca-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const campos = Array.isArray(b.campos) ? b.campos : [];
    const variedades = Array.isArray(b.variedades) ? b.variedades : [];
    const rawNombre = String(b.nombre ?? '').trim();
    const labelParsed = rawNombre.match(
      /(?:\(\s*)?(\d+(?:[.,]\d+)?)\s*(?:tareas?|ta)\b(?:\s*\))?/i
    );
    const labelTareas =
      labelParsed && Number(labelParsed[1].replace(',', '.')) > 0
        ? Math.round(Number(labelParsed[1].replace(',', '.')) * 100) / 100
        : null;
    const strippedNombre = labelParsed
      ? rawNombre
          .replace(labelParsed[0], '')
          .replace(/\s*[-–·,:]\s*$/g, '')
          .replace(/^\s*[-–·,:]\s*/g, '')
          .replace(/\s{2,}/g, ' ')
          .trim()
      : rawNombre;
    const finalNombre = strippedNombre || rawNombre;

    const hasExplicitArea =
      b.areaTotalTareas !== undefined &&
      b.areaTotalTareas !== null &&
      b.areaTotalTareas !== '' &&
      Number(b.areaTotalTareas) > 0;
    const sumCampos = campos.reduce((acc: number, c: any) => acc + (Number(c.areaTareas) || 0), 0);
    const areaTotal = hasExplicitArea
      ? Number(b.areaTotalTareas) || 0
      : sumCampos > 0
      ? sumCampos
      : labelTareas ?? 0;
    const fechaSiembra = String(b.fechaSiembra || '');
    const fechaEstCosecha = await resolveServerEstimatedHarvestDate(
      fechaSiembra,
      variedades,
      String(b.fechaEstCosecha || '')
    );

    const latitud = parseOptionalCoordinate(b.latitud, -90, 90);
    const longitud = parseOptionalCoordinate(b.longitud, -180, 180);
    const usesPump = Boolean(b.usesPump);
    const pumpGallonsPerHour =
      b.pumpGallonsPerHour !== undefined && Number(b.pumpGallonsPerHour) > 0
        ? Number(b.pumpGallonsPerHour)
        : ISEKI_DEFAULT_GALLONS_PER_HOUR;

    const farm = await createFarmRecord({
      id,
      nombre: finalNombre,
      propietario: String(b.propietario || ''),
      encargado: String(b.encargado || ''),
      direccion: String(b.direccion || ''),
      telefono: String(b.telefono || ''),
      areaTotalTareas: areaTotal,
      campos,
      variedades,
      etapaActual: String(b.etapaActual ?? ''),
      fechaSiembra,
      fechaEstCosecha,
      porcentajeEncargado:
        b.porcentajeEncargado !== undefined && b.porcentajeEncargado !== ''
          ? Number(b.porcentajeEncargado) || 0
          : 0,
      latitud,
      longitud,
      usesPump,
      pumpGallonsPerHour,
      notas: String(b.notas || ''),
      createdAt: now,
    });

    broadcastChange('farms');
    res.status(201).json({ farm });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al crear la finca.' });
  }
});

app.put('/api/farms/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  if (!canAccessFarm(req.user!, id)) {
    return res.status(403).json({ error: 'Sin acceso a esta finca.' });
  }
  try {
    const existing = await getFarmById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Finca no encontrada.' });
    }
    const b = req.body || {};
    const campos = Array.isArray(b.campos) ? b.campos : existing.campos;
    const variedades = Array.isArray(b.variedades) ? b.variedades : existing.variedades;
    const rawNewName = String(b.nombre ?? existing.nombre).trim();
    const labelParsed = rawNewName.match(
      /(?:\(\s*)?(\d+(?:[.,]\d+)?)\s*(?:tareas?|ta)\b(?:\s*\))?/i
    );
    const labelTareas =
      labelParsed && Number(labelParsed[1].replace(',', '.')) > 0
        ? Math.round(Number(labelParsed[1].replace(',', '.')) * 100) / 100
        : null;
    const strippedNewName = labelParsed
      ? rawNewName
          .replace(labelParsed[0], '')
          .replace(/\s*[-–·,:]\s*$/g, '')
          .replace(/^\s*[-–·,:]\s*/g, '')
          .replace(/\s{2,}/g, ' ')
          .trim()
      : rawNewName;
    const newName = strippedNewName || rawNewName;

    const areaFromBody =
      b.areaTotalTareas !== undefined && b.areaTotalTareas !== null && b.areaTotalTareas !== ''
        ? Number(b.areaTotalTareas) || 0
        : b.areaTotalTareas === 0 || b.areaTotalTareas === '0'
        ? 0
        : Number(existing.areaTotalTareas) || 0;
    const areaTotal =
      areaFromBody > 0
        ? areaFromBody
        : labelTareas && labelTareas > 0
        ? labelTareas
        : 0;
    const nextFechaSiembra = String(b.fechaSiembra ?? existing.fechaSiembra);
    const nextFechaEstCosecha = await resolveServerEstimatedHarvestDate(
      nextFechaSiembra,
      variedades,
      String(b.fechaEstCosecha ?? existing.fechaEstCosecha)
    );

    const nextLatitud =
      b.latitud !== undefined
        ? parseOptionalCoordinate(b.latitud, -90, 90)
        : existing.latitud !== null && existing.latitud !== undefined
        ? Number(existing.latitud)
        : null;
    const nextLongitud =
      b.longitud !== undefined
        ? parseOptionalCoordinate(b.longitud, -180, 180)
        : existing.longitud !== null && existing.longitud !== undefined
        ? Number(existing.longitud)
        : null;

    const nextUsesPump =
      b.usesPump !== undefined ? Boolean(b.usesPump) : Boolean(existing.usesPump);
    const nextPumpGph =
      b.pumpGallonsPerHour !== undefined && Number(b.pumpGallonsPerHour) > 0
        ? Number(b.pumpGallonsPerHour)
        : Number(existing.pumpGallonsPerHour) || ISEKI_DEFAULT_GALLONS_PER_HOUR;

    const farm = await updateFarmRecord(id, existing.nombre, {
      nombre: newName,
      propietario: String(b.propietario ?? existing.propietario),
      encargado: String(b.encargado ?? existing.encargado),
      direccion: String(b.direccion ?? existing.direccion),
      telefono: String(b.telefono ?? existing.telefono),
      areaTotalTareas: areaTotal,
      campos,
      variedades,
      etapaActual: String(b.etapaActual ?? existing.etapaActual),
      fechaSiembra: nextFechaSiembra,
      fechaEstCosecha: nextFechaEstCosecha,
      porcentajeEncargado: Number(b.porcentajeEncargado ?? existing.porcentajeEncargado),
      latitud: nextLatitud,
      longitud: nextLongitud,
      usesPump: nextUsesPump,
      pumpGallonsPerHour: nextPumpGph,
      notas: String(b.notas ?? existing.notas),
    });

    if (Array.isArray(b.campos)) {
      const removedCount = await archiveRemovedFarmPlots({
        farmId: id,
        farmName: newName || existing.nombre,
        previousPlots: existing.campos,
        nextPlots: campos,
        user: req.user!,
      });
      if (removedCount > 0) {
        broadcastChange('recycle_bin');
      }
    }

    broadcastChange('farms');
    res.json({ farm });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar la finca.' });
  }
});

app.delete('/api/farms/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const deleted = await archiveAndDeleteFarm(id, req.user!);
    if (!deleted) {
      return res.status(404).json({ error: 'Finca no encontrada.' });
    }
    broadcastChange('farms');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar la finca.' });
  }
});

app.post('/api/farms/:id/move-to-farm', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const targetFarmId = String(req.body?.targetFarmId || '').trim();
  const plotName = String(req.body?.plotName || '').trim();
  if (!targetFarmId) {
    return res.status(400).json({ error: 'Debes indicar la finca de destino.' });
  }
  try {
    const farm = await convertFarmToPlotRecord(id, targetFarmId, plotName || undefined);
    broadcastChange('all');
    res.json({ farm });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Error al mover el campo a la finca.' });
  }
});

// =========================================================================
// RICE VARIETIES & CROP CYCLES CRUD
// =========================================================================

app.post('/api/varieties', requireAuth, requireFullOperationsAccess, async (req, res) => {
  const b = req.body || {};
  const nombre = String(b.nombre ?? '').trim();
  const cicloDias = Math.round(Number(b.cicloDias));
  const notas = String(b.notas ?? '').trim();

  if (!nombre) {
    return res.status(400).json({ error: 'El nombre de la variedad es obligatorio.' });
  }
  if (!Number.isFinite(cicloDias) || cicloDias <= 0) {
    return res.status(400).json({ error: 'El ciclo de la variedad debe ser mayor que 0 días.' });
  }

  try {
    const normalizeKey = (s: string) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[-_/.,]+/g, ' ')
        .replace(/\s+/g, '')
        .trim();

    const existingAll = await listVarieties();
    const dup = existingAll.find((r) => normalizeKey(r.nombre) === normalizeKey(nombre));
    if (dup) {
      return res.status(409).json({
        error: `La variedad "${dup.nombre}" ya existe en el catálogo (${dup.cicloDias} días). Edítala si deseas cambiar su ciclo.`,
      });
    }

    const id = `var-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const variety = await createVarietyRecord({
      id,
      nombre,
      cicloDias,
      notas,
      createdAt: now,
    });

    broadcastChange('varieties');
    res.status(201).json({ variety });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al crear variedad.' });
  }
});

app.put('/api/varieties/:id', requireAuth, requireFullOperationsAccess, async (req, res) => {
  const { id } = req.params;
  try {
    const existing = await getVarietyById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Variedad no encontrada.' });
    }
    const b = req.body || {};
    const nombre = String(b.nombre ?? existing.nombre).trim();
    const cicloDias =
      b.cicloDias !== undefined ? Math.round(Number(b.cicloDias)) : Number(existing.cicloDias);
    const notas = String(b.notas ?? existing.notas).trim();

    if (!nombre) {
      return res.status(400).json({ error: 'El nombre de la variedad es obligatorio.' });
    }
    if (!Number.isFinite(cicloDias) || cicloDias <= 0) {
      return res.status(400).json({ error: 'El ciclo de la variedad debe ser mayor que 0 días.' });
    }

    const variety = await updateVarietyRecord(id, { nombre, cicloDias, notas });
    broadcastChange('varieties');
    res.json({ variety });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar variedad.' });
  }
});

app.delete('/api/varieties/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const deleted = await archiveAndDeleteVariety(id, req.user!);
    if (!deleted) {
      return res.status(404).json({ error: 'Variedad no encontrada.' });
    }
    broadcastChange('varieties');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar variedad.' });
  }
});

// =========================================================================
// EXPENSES CRUD + DUPLICATE CHECK
// =========================================================================

app.post('/api/expenses', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (!b.fincaId || !b.fecha || !b.categoria) {
    return res.status(400).json({ error: 'Finca, fecha y categoría son obligatorios.' });
  }
  if (!canAccessFarm(req.user!, b.fincaId)) {
    return res.status(403).json({ error: 'No tienes permiso en esta finca.' });
  }

  try {
    const farm = await getFarmById(b.fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const cantidad = Number(b.cantidad) || 1;
    const precioUnitario = Number(b.precioUnitario) || 0;
    const importe = b.importe !== undefined ? Number(b.importe) : cantidad * precioUnitario;

    if (!b.confirmDuplicate && b.numeroFactura && String(b.numeroFactura).trim() !== '') {
      const dup = await findDuplicateExpenseInvoice(
        String(b.numeroFactura),
        String(b.proveedor || '')
      );
      if (dup) {
        return res.status(409).json({
          error: `Posible factura duplicada (${b.numeroFactura} de ${b.proveedor}, fecha ${dup.fecha}, importe RD$${dup.importe}).`,
          duplicate: true,
          duplicateType: 'invoice',
          existingRecord: dup,
        });
      }
    }

    if (!b.confirmDuplicate && !b.skipStageCheck) {
      const stageCheck = await findStageDuplicateMatches({
        fincaId: farm.id,
        etapa: String(b.etapa || farm.etapaActual || ''),
        campo: String(b.campo || ''),
        categoria: String(b.categoria || ''),
        actividad: String(b.actividad || b.categoria || ''),
        descripcion: String(b.descripcion || ''),
      });
      if (stageCheck.hasWarning && stageCheck.rule) {
        await incrementStageRuleTrigger(stageCheck.rule.id);
        return res.status(409).json({
          error: stageCheck.questionPrompt,
          duplicate: true,
          duplicateType: 'stage_once',
          stageRule: stageCheck.rule,
          existingMatches: stageCheck.matches,
          existingRecord: stageCheck.matches[0] || null,
        });
      }
    }

    if (b.learnRepeatable && b.stageRuleId) {
      await upsertStageActivityRule({
        id: String(b.stageRuleId),
        label: String(b.stageRuleLabel || b.actividad || b.categoria || 'Labor'),
        categoria: String(b.categoria || 'General'),
        mode: 'repeatable',
        source: 'user_confirmed',
      });
    }

    const id = `exp-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    const expense = await createExpenseRecord({
      id,
      fecha: String(b.fecha).slice(0, 10),
      fincaId: farm.id,
      fincaNombre: farm.nombre,
      campo: String(b.campo || ''),
      etapa: String(b.etapa || farm.etapaActual),
      variedad: String(b.variedad || ''),
      actividad: String(b.actividad || b.categoria),
      categoria: String(b.categoria),
      descripcion: String(b.descripcion || ''),
      proveedor: String(b.proveedor || ''),
      cantidad,
      unidad: String(b.unidad || 'unidad'),
      precioUnitario,
      importe,
      numeroFactura: String(b.numeroFactura || ''),
      observaciones: String(b.observaciones || ''),
      sourceMethod: String(b.sourceMethod || 'manual'),
      receiptImageData: b.receiptImageData || null,
      applicationId: null,
      gasoilId: null,
      createdBy: req.user!.name,
      createdAt: now,
    });

    if (
      b.financingOverride &&
      typeof b.financingOverride === 'object' &&
      req.user!.role !== 'visor' &&
      (b.financingOverride.mode === 'exempt' ||
        b.financingOverride.mode === 'custom_rate')
    ) {
      await upsertFinancingExpenseOverride(expense.id, {
        mode: b.financingOverride.mode,
        ratePct: b.financingOverride.ratePct,
        reason: b.financingOverride.reason,
      });
    }

    broadcastChange('expenses');
    let pumpFuelAlert = null;
    if (expense.categoria.trim().toLowerCase() === 'gasoil') {
      pumpFuelAlert = await checkPumpFuelAfterMutation(farm.id, 'gasoil_expense');
    }
    res.status(201).json({
      expense,
      pumpFuelAlert: req.user!.role === 'admin' ? pumpFuelAlert : null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar el gasto.' });
  }
});

app.post('/api/expenses/batch', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const rawItems = req.body?.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return res.status(400).json({ error: 'Debes enviar al menos un gasto en el lote.' });
  }
  if (rawItems.length > 100) {
    return res.status(400).json({ error: 'Máximo 100 gastos por lote.' });
  }

  try {
    const nowMs = Date.now();
    const farmCache = new Map<string, Awaited<ReturnType<typeof getFarmById>>>();
    const rowsToInsert: Parameters<typeof createExpenseRecordsBatch>[0] = [];
    const gasoilFarmIds = new Set<string>();

    for (let i = 0; i < rawItems.length; i++) {
      const b = rawItems[i] || {};
      const fincaId = String(b.fincaId || '').trim();
      const fecha = String(b.fecha || '').slice(0, 10);
      const categoria = String(b.categoria || '').trim();
      if (!fincaId || !fecha || !categoria) {
        return res.status(400).json({
          error: `Finca, fecha y categoría son obligatorios en el gasto #${i + 1}.`,
        });
      }
      if (!canAccessFarm(req.user!, fincaId)) {
        return res.status(403).json({ error: 'No tienes permiso en una de las fincas seleccionadas.' });
      }

      let farm = farmCache.get(fincaId);
      if (farm === undefined) {
        farm = await getFarmById(fincaId);
        farmCache.set(fincaId, farm);
      }
      if (!farm) {
        return res.status(404).json({ error: `Finca no encontrada para el gasto #${i + 1}.` });
      }

      const rawCant = b.cantidad !== undefined && b.cantidad !== null ? Number(b.cantidad) : 1;
      const rawPrecio =
        b.precioUnitario !== undefined && b.precioUnitario !== null
          ? Number(b.precioUnitario)
          : 0;
      const cantidad = Number.isFinite(rawCant) && rawCant > 0 ? rawCant : 1;
      const precioUnitario = Number.isFinite(rawPrecio) && rawPrecio >= 0 ? rawPrecio : 0;
      const rawImp =
        b.importe !== undefined && b.importe !== null
          ? Number(b.importe)
          : cantidad * precioUnitario;
      const importe = Number.isFinite(rawImp) && rawImp >= 0 ? Math.round(rawImp * 100) / 100 : 0;

      if (categoria.toLowerCase() === 'gasoil') {
        gasoilFarmIds.add(farm.id);
      }

      rowsToInsert.push({
        id: `exp-${crypto.randomUUID().slice(0, 8)}`,
        fecha,
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        campo: String(b.campo || ''),
        etapa: String(b.etapa || farm.etapaActual || ''),
        variedad: String(b.variedad || ''),
        actividad: String(b.actividad || categoria),
        categoria,
        descripcion: String(b.descripcion || b.actividad || categoria),
        proveedor: String(b.proveedor || ''),
        cantidad,
        unidad: String(b.unidad || 'unidad'),
        precioUnitario,
        importe,
        numeroFactura: String(b.numeroFactura || ''),
        observaciones: String(b.observaciones || 'Registrado por voz en lote'),
        sourceMethod: String(b.sourceMethod || 'voz'),
        receiptImageData: null,
        applicationId: null,
        gasoilId: null,
        createdBy: req.user!.name,
        createdAt: new Date(nowMs + i).toISOString(),
      });
    }

    const created = await createExpenseRecordsBatch(rowsToInsert);
    broadcastChange('expenses');
    let pumpFuelAlert = null;
    for (const gfId of gasoilFarmIds) {
      const alert = await checkPumpFuelAfterMutation(gfId, 'gasoil_expense');
      if (alert) pumpFuelAlert = alert;
    }

    res.status(201).json({
      expenses: created,
      count: created.length,
      pumpFuelAlert: req.user!.role === 'admin' ? pumpFuelAlert : null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar el lote de gastos.' });
  }
});

app.put('/api/expenses/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getExpenseById(id);
    if (!existing) return res.status(404).json({ error: 'Gasto no encontrado.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const b = req.body || {};
    const farmId = typeof b.fincaId === 'string' && b.fincaId.trim() ? b.fincaId.trim() : existing.fincaId;
    if (!canAccessFarm(req.user!, farmId)) {
      return res.status(403).json({ error: 'Sin acceso a la finca seleccionada.' });
    }
    const farm = await getFarmById(farmId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const cantidad = Number(b.cantidad ?? existing.cantidad);
    const precioUnitario = Number(b.precioUnitario ?? existing.precioUnitario);
    const importe = b.importe !== undefined ? Number(b.importe) : cantidad * precioUnitario;
    if (
      !Number.isFinite(cantidad) ||
      cantidad < 0 ||
      !Number.isFinite(precioUnitario) ||
      precioUnitario < 0 ||
      !Number.isFinite(importe) ||
      importe < 0
    ) {
      return res.status(400).json({ error: 'Cantidad, precio e importe deben ser números válidos mayores o iguales a cero.' });
    }

    const expense = await updateExpenseRecord(id, {
      fecha: String(b.fecha ?? existing.fecha).slice(0, 10),
      fincaId: farm.id,
      fincaNombre: farm.nombre,
      campo: String(b.campo ?? existing.campo),
      etapa: String(b.etapa ?? existing.etapa),
      variedad: String(b.variedad ?? existing.variedad),
      actividad: String(b.actividad ?? existing.actividad),
      categoria: String(b.categoria ?? existing.categoria),
      descripcion: String(b.descripcion ?? existing.descripcion),
      proveedor: String(b.proveedor ?? existing.proveedor),
      cantidad,
      unidad: String(b.unidad ?? existing.unidad),
      precioUnitario,
      importe,
      numeroFactura: String(b.numeroFactura ?? existing.numeroFactura),
      observaciones: String(b.observaciones ?? existing.observaciones),
    });

    let updatedFinancingOverride = false;
    if (
      expense &&
      b.financingOverride &&
      typeof b.financingOverride === 'object' &&
      req.user!.role !== 'visor' &&
      (b.financingOverride.mode === 'inherit' ||
        b.financingOverride.mode === 'exempt' ||
        b.financingOverride.mode === 'custom_rate')
    ) {
      await upsertFinancingExpenseOverride(expense.id, {
        mode: b.financingOverride.mode,
        ratePct: b.financingOverride.ratePct,
        reason: b.financingOverride.reason,
      });
      updatedFinancingOverride = true;
    }

    broadcastChange('expenses');
    if (updatedFinancingOverride) {
      broadcastChange('financing');
    }
    let pumpFuelAlert = null;
    if (expense && expense.categoria.trim().toLowerCase() === 'gasoil') {
      pumpFuelAlert = await checkPumpFuelAfterMutation(farm.id, 'gasoil_expense');
    }
    res.json({
      expense,
      pumpFuelAlert: req.user!.role === 'admin' ? pumpFuelAlert : null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar el gasto.' });
  }
});

app.delete('/api/expenses/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getExpenseById(id);
    if (!existing) return res.status(404).json({ error: 'Gasto no encontrado.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    await archiveAndDeleteExpense(id, req.user!);
    broadcastChange('expenses');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar el gasto.' });
  }
});

// =========================================================================
// APPLICATIONS CRUD (Separates Product Cost from Application Service Cost)
// =========================================================================

app.post('/api/applications', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (!b.fincaId || !b.fecha || !b.productoComercial) {
    return res.status(400).json({ error: 'Finca, fecha y producto son obligatorios.' });
  }
  if (!canAccessFarm(req.user!, b.fincaId)) {
    return res.status(403).json({ error: 'Sin acceso a esta finca.' });
  }
  try {
    const farm = await getFarmById(b.fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const cantidadProducto = Number(b.cantidadProducto) || 0;
    const precioUnitarioProducto = Number(b.precioUnitarioProducto) || 0;
    const costoProducto =
      b.costoProducto !== undefined
        ? Number(b.costoProducto)
        : cantidadProducto * precioUnitarioProducto;

    const areaTratada = Number(b.areaTratada) || 0;
    const tarifaServicioPorTarea = Number(b.tarifaServicioPorTarea) || 0;
    const costoServicio =
      b.costoServicio !== undefined
        ? Number(b.costoServicio)
        : areaTratada * tarifaServicioPorTarea;

    const costoTotal = costoProducto + costoServicio;
    const catProducto = String(b.categoriaProducto || 'Agroquímicos').trim() || 'Agroquímicos';
    const laborActividad = String(b.actividad || '').trim();

    const appId = `app-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const fecha = String(b.fecha).slice(0, 10);
    const etapa = String(b.etapa ?? farm.etapaActual);
    const campo = String(b.campo || '');
    const variedad = String(b.variedad || '');
    const sourceMethod = String(b.sourceMethod || 'manual');

    if (!b.confirmDuplicate && !b.skipStageCheck) {
      const stageCheck = await findStageDuplicateMatches({
        fincaId: farm.id,
        etapa,
        campo,
        categoria: catProducto,
        actividad: laborActividad || catProducto,
        descripcion: String(b.observaciones || ''),
        productoComercial: String(b.productoComercial || ''),
      });
      if (stageCheck.hasWarning && stageCheck.rule) {
        await incrementStageRuleTrigger(stageCheck.rule.id);
        return res.status(409).json({
          error: stageCheck.questionPrompt,
          duplicate: true,
          duplicateType: 'stage_once',
          stageRule: stageCheck.rule,
          existingMatches: stageCheck.matches,
          existingRecord: stageCheck.matches[0] || null,
        });
      }
    }

    if (b.learnRepeatable && b.stageRuleId) {
      await upsertStageActivityRule({
        id: String(b.stageRuleId),
        label: String(b.stageRuleLabel || laborActividad || catProducto || 'Labor'),
        categoria: catProducto,
        mode: 'repeatable',
        source: 'user_confirmed',
      });
    }

    const productExpenseId =
      costoProducto > 0 ? `exp-${crypto.randomUUID().slice(0, 8)}` : null;
    const serviceExpenseId =
      costoServicio > 0 ? `exp-${crypto.randomUUID().slice(0, 8)}` : null;

    const productExpense = productExpenseId
      ? {
          id: productExpenseId,
          fecha,
          fincaId: farm.id,
          fincaNombre: farm.nombre,
          campo,
          etapa,
          variedad,
          actividad: laborActividad || catProducto,
          categoria: catProducto,
          descripcion: `${b.productoComercial} (${cantidadProducto} ${b.unidadProducto || 'unidad'})`,
          proveedor: String(b.proveedor || 'Insumos de aplicación'),
          cantidad: cantidadProducto || 1,
          unidad: String(b.unidadProducto || 'unidad'),
          precioUnitario: precioUnitarioProducto || costoProducto,
          importe: costoProducto,
          numeroFactura: '',
          observaciones: String(b.observaciones || ''),
          sourceMethod,
          receiptImageData: null,
          applicationId: appId,
          gasoilId: null,
          createdBy: req.user!.name,
          createdAt: now,
        }
      : null;

    const serviceExpense = serviceExpenseId
      ? {
          id: serviceExpenseId,
          fecha,
          fincaId: farm.id,
          fincaNombre: farm.nombre,
          campo,
          etapa,
          variedad,
          actividad: laborActividad || 'Aplicaciones',
          categoria: 'Aplicaciones',
          descripcion: `Servicio de aplicación: ${b.productoComercial} (${areaTratada} tareas)`,
          proveedor: String(b.equipoUtilizado || 'Brigada de aplicación'),
          cantidad: areaTratada || 1,
          unidad: 'tarea',
          precioUnitario: tarifaServicioPorTarea || costoServicio,
          importe: costoServicio,
          numeroFactura: '',
          observaciones: String(b.observaciones || ''),
          sourceMethod,
          receiptImageData: null,
          applicationId: appId,
          gasoilId: null,
          createdBy: req.user!.name,
          createdAt: now,
        }
      : null;

    const created = await createApplicationWithExpenses({
      productExpense,
      serviceExpense,
      application: {
        id: appId,
        fecha,
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        campo,
        etapa,
        variedad,
        productoComercial: String(b.productoComercial),
        ingredienteActivo: String(b.ingredienteActivo || ''),
        categoriaProducto: catProducto,
        dosis: Number(b.dosis) || 0,
        unidadDosis: String(b.unidadDosis || 'cc/tarea'),
        cantidadProducto,
        unidadProducto: String(b.unidadProducto || 'litro'),
        precioUnitarioProducto,
        costoProducto,
        areaTratada,
        volumenAgua: Number(b.volumenAgua) || 0,
        equipoUtilizado: String(b.equipoUtilizado || ''),
        tarifaServicioPorTarea,
        costoServicio,
        costoTotal,
        observaciones: String(b.observaciones || ''),
        sourceMethod,
        productExpenseId,
        serviceExpenseId,
        createdBy: req.user!.name,
        createdAt: now,
      },
    });

    broadcastChange('applications');
    res.status(201).json({ application: created });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar aplicación.' });
  }
});

app.put('/api/applications/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getApplicationById(id);
    if (!existing) return res.status(404).json({ error: 'Aplicación no encontrada.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const b = req.body || {};
    const targetFarmId = b.fincaId || existing.fincaId;
    if (!canAccessFarm(req.user!, targetFarmId)) {
      return res.status(403).json({ error: 'Sin acceso a la finca destino.' });
    }
    const farm = await getFarmById(targetFarmId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const fecha = String(b.fecha ?? existing.fecha).slice(0, 10);
    const campo = String(b.campo ?? existing.campo);
    const etapa = String(b.etapa ?? existing.etapa);
    const variedad = String(b.variedad ?? existing.variedad);
    const productoComercial = String(b.productoComercial ?? existing.productoComercial);
    const ingredienteActivo = String(b.ingredienteActivo ?? existing.ingredienteActivo);
    const catProducto =
      String(b.categoriaProducto ?? existing.categoriaProducto).trim() || 'Agroquímicos';
    const laborActividad = String(b.actividad ?? '').trim();
    const dosis = Number(b.dosis ?? existing.dosis) || 0;
    const unidadDosis = String(b.unidadDosis ?? existing.unidadDosis);
    const cantidadProducto = Number(b.cantidadProducto ?? existing.cantidadProducto) || 0;
    const unidadProducto = String(b.unidadProducto ?? existing.unidadProducto);
    const precioUnitarioProducto =
      Number(b.precioUnitarioProducto ?? existing.precioUnitarioProducto) || 0;
    const costoProducto =
      b.costoProducto !== undefined
        ? Number(b.costoProducto) || 0
        : cantidadProducto * precioUnitarioProducto;

    const areaTratada = Number(b.areaTratada ?? existing.areaTratada) || 0;
    const volumenAgua = Number(b.volumenAgua ?? existing.volumenAgua) || 0;
    const equipoUtilizado = String(b.equipoUtilizado ?? existing.equipoUtilizado);
    const tarifaServicioPorTarea =
      Number(b.tarifaServicioPorTarea ?? existing.tarifaServicioPorTarea) || 0;
    const costoServicio =
      b.costoServicio !== undefined
        ? Number(b.costoServicio) || 0
        : areaTratada * tarifaServicioPorTarea;
    const costoTotal = costoProducto + costoServicio;
    const observaciones = String(b.observaciones ?? existing.observaciones);
    const now = new Date().toISOString();

    let productExpenseId: string | null = existing.productExpenseId || null;
    let productExpenseAction: Parameters<typeof updateApplicationWithExpenses>[0]['productExpenseAction'] =
      { mode: 'none' };

    if (costoProducto > 0) {
      if (productExpenseId) {
        productExpenseAction = {
          mode: 'update',
          id: productExpenseId,
          patch: {
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            campo,
            etapa,
            variedad,
            actividad: laborActividad || catProducto,
            categoria: catProducto,
            descripcion: `${productoComercial} (${cantidadProducto} ${unidadProducto || 'unidad'})`,
            cantidad: cantidadProducto || 1,
            unidad: unidadProducto || 'unidad',
            precioUnitario: precioUnitarioProducto || costoProducto,
            importe: costoProducto,
            observaciones,
          },
        };
      } else {
        productExpenseId = `exp-${crypto.randomUUID().slice(0, 8)}`;
        productExpenseAction = {
          mode: 'insert',
          record: {
            id: productExpenseId,
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            campo,
            etapa,
            variedad,
            actividad: laborActividad || catProducto,
            categoria: catProducto,
            descripcion: `${productoComercial} (${cantidadProducto} ${unidadProducto || 'unidad'})`,
            proveedor: 'Insumos de aplicación',
            cantidad: cantidadProducto || 1,
            unidad: unidadProducto || 'unidad',
            precioUnitario: precioUnitarioProducto || costoProducto,
            importe: costoProducto,
            numeroFactura: '',
            observaciones,
            sourceMethod: existing.sourceMethod || 'manual',
            receiptImageData: null,
            applicationId: id,
            gasoilId: null,
            createdBy: req.user!.name,
            createdAt: now,
          },
        };
      }
    } else if (productExpenseId) {
      productExpenseAction = { mode: 'delete', id: productExpenseId };
      productExpenseId = null;
    }

    let serviceExpenseId: string | null = existing.serviceExpenseId || null;
    let serviceExpenseAction: Parameters<typeof updateApplicationWithExpenses>[0]['serviceExpenseAction'] =
      { mode: 'none' };

    if (costoServicio > 0) {
      if (serviceExpenseId) {
        serviceExpenseAction = {
          mode: 'update',
          id: serviceExpenseId,
          patch: {
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            campo,
            etapa,
            variedad,
            actividad: laborActividad || 'Aplicaciones',
            categoria: 'Aplicaciones',
            descripcion: `Servicio de aplicación: ${productoComercial} (${areaTratada} tareas)`,
            proveedor: equipoUtilizado || 'Brigada de aplicación',
            cantidad: areaTratada || 1,
            unidad: 'tarea',
            precioUnitario: tarifaServicioPorTarea || costoServicio,
            importe: costoServicio,
            observaciones,
          },
        };
      } else {
        serviceExpenseId = `exp-${crypto.randomUUID().slice(0, 8)}`;
        serviceExpenseAction = {
          mode: 'insert',
          record: {
            id: serviceExpenseId,
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            campo,
            etapa,
            variedad,
            actividad: laborActividad || 'Aplicaciones',
            categoria: 'Aplicaciones',
            descripcion: `Servicio de aplicación: ${productoComercial} (${areaTratada} tareas)`,
            proveedor: equipoUtilizado || 'Brigada de aplicación',
            cantidad: areaTratada || 1,
            unidad: 'tarea',
            precioUnitario: tarifaServicioPorTarea || costoServicio,
            importe: costoServicio,
            numeroFactura: '',
            observaciones,
            sourceMethod: existing.sourceMethod || 'manual',
            receiptImageData: null,
            applicationId: id,
            gasoilId: null,
            createdBy: req.user!.name,
            createdAt: now,
          },
        };
      }
    } else if (serviceExpenseId) {
      serviceExpenseAction = { mode: 'delete', id: serviceExpenseId };
      serviceExpenseId = null;
    }

    const updated = await updateApplicationWithExpenses({
      id,
      productExpenseAction,
      serviceExpenseAction,
      applicationPatch: {
        fecha,
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        campo,
        etapa,
        variedad,
        productoComercial,
        ingredienteActivo,
        categoriaProducto: catProducto,
        dosis,
        unidadDosis,
        cantidadProducto,
        unidadProducto,
        precioUnitarioProducto,
        costoProducto,
        areaTratada,
        volumenAgua,
        equipoUtilizado,
        tarifaServicioPorTarea,
        costoServicio,
        costoTotal,
        observaciones,
        productExpenseId,
        serviceExpenseId,
      },
    });

    broadcastChange('applications');
    res.json({ application: updated });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar aplicación.' });
  }
});

app.delete('/api/applications/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getApplicationById(id);
    if (!existing) return res.status(404).json({ error: 'Aplicación no encontrada.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    await archiveAndDeleteApplication(id, req.user!);
    broadcastChange('applications');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar aplicación.' });
  }
});

// =========================================================================
// GASOIL CRUD
// =========================================================================

app.post('/api/gasoil', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (!b.fincaId || !b.fecha || !b.equipo) {
    return res.status(400).json({ error: 'Finca, fecha y equipo son obligatorios.' });
  }
  if (!canAccessFarm(req.user!, b.fincaId)) {
    return res.status(403).json({ error: 'Sin acceso a esta finca.' });
  }
  try {
    const farm = await getFarmById(b.fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const horometroInicial = Number(b.horometroInicial) || 0;
    const horometroFinal = Number(b.horometroFinal) || 0;
    const horasTrabajadas =
      b.horasTrabajadas !== undefined && Number(b.horasTrabajadas) > 0
        ? Number(b.horasTrabajadas)
        : Math.max(0, horometroFinal - horometroInicial);
    const galonesConsumidos = Number(b.galonesConsumidos) || 0;
    const precioPorGalon = Number(b.precioPorGalon) || 0;
    const costoTotal =
      b.costoTotal !== undefined ? Number(b.costoTotal) : galonesConsumidos * precioPorGalon;
    const consumoPorHora = horasTrabajadas > 0 ? galonesConsumidos / horasTrabajadas : 0;
    const areaTareas = Number(b.areaTareas) || Number(farm.areaTotalTareas) || 0;
    const costoPorTarea = areaTareas > 0 ? costoTotal / areaTareas : 0;
    const descontableEncargado = Boolean(b.descontableEncargado);

    const id = `gas-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const fecha = String(b.fecha).slice(0, 10);
    const etapa = String(b.etapa ?? farm.etapaActual);
    const campo = String(b.campo || '');
    const actividad = String(b.actividad || '').trim() || 'Gasoil';

    const expenseId = `exp-${crypto.randomUUID().slice(0, 8)}`;
    const settlementItemId =
      descontableEncargado && costoTotal > 0
        ? `set-${crypto.randomUUID().slice(0, 8)}`
        : null;

    const record = await createGasoilWithLinked({
      expense: {
        id: expenseId,
        fecha,
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        campo,
        etapa,
        variedad: '',
        actividad,
        categoria: 'Gasoil',
        descripcion: `Gasoil ${b.equipo} (${galonesConsumidos} gal - ${actividad})`,
        proveedor: 'Estación de Combustible',
        cantidad: galonesConsumidos,
        unidad: 'galón',
        precioUnitario: precioPorGalon,
        importe: costoTotal,
        numeroFactura: '',
        observaciones: String(b.observaciones || ''),
        sourceMethod: String(b.sourceMethod || 'manual'),
        receiptImageData: null,
        applicationId: null,
        gasoilId: id,
        createdBy: req.user!.name,
        createdAt: now,
      },
      settlementItem: settlementItemId
        ? {
            id: settlementItemId,
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            etapa,
            tipo: 'combustible',
            descripcion: `Combustible descontable: ${b.equipo} (${galonesConsumidos} gal)`,
            monto: costoTotal,
            referenciaId: id,
            observaciones: String(b.observaciones || ''),
            createdBy: req.user!.name,
            createdAt: now,
          }
        : null,
      gasoil: {
        id,
        fecha,
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        campo,
        etapa,
        equipo: String(b.equipo),
        horometroInicial,
        horometroFinal,
        horasTrabajadas,
        galonesConsumidos,
        precioPorGalon,
        costoTotal,
        consumoPorHora,
        areaTareas,
        costoPorTarea,
        actividad,
        descontableEncargado,
        observaciones: String(b.observaciones || ''),
        sourceMethod: String(b.sourceMethod || 'manual'),
        expenseId,
        settlementItemId,
        createdBy: req.user!.name,
        createdAt: now,
      },
    });

    broadcastChange('gasoil');
    const pumpFuelAlert = await checkPumpFuelAfterMutation(farm.id, 'gasoil_expense');
    res.status(201).json({
      record,
      pumpFuelAlert: req.user!.role === 'admin' ? pumpFuelAlert : null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al registrar gasoil.' });
  }
});

app.put('/api/gasoil/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getGasoilById(id);
    if (!existing) return res.status(404).json({ error: 'Registro no encontrado.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const b = req.body || {};
    const targetFarmId = b.fincaId || existing.fincaId;
    if (!canAccessFarm(req.user!, targetFarmId)) {
      return res.status(403).json({ error: 'Sin acceso a la finca destino.' });
    }
    const farm = await getFarmById(targetFarmId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const fecha = String(b.fecha ?? existing.fecha).slice(0, 10);
    const campo = String(b.campo ?? existing.campo);
    const etapa = String(b.etapa ?? existing.etapa);
    const equipo = String(b.equipo ?? existing.equipo);
    const horometroInicial = Number(b.horometroInicial ?? existing.horometroInicial) || 0;
    const horometroFinal = Number(b.horometroFinal ?? existing.horometroFinal) || 0;
    const horasTrabajadas =
      b.horasTrabajadas !== undefined
        ? Number(b.horasTrabajadas) || 0
        : Math.max(0, horometroFinal - horometroInicial);
    const galonesConsumidos = Number(b.galonesConsumidos ?? existing.galonesConsumidos) || 0;
    const precioPorGalon = Number(b.precioPorGalon ?? existing.precioPorGalon) || 0;
    const costoTotal =
      b.costoTotal !== undefined
        ? Number(b.costoTotal) || 0
        : galonesConsumidos * precioPorGalon;
    const consumoPorHora = horasTrabajadas > 0 ? galonesConsumidos / horasTrabajadas : 0;
    const areaTareas = Number(b.areaTareas ?? existing.areaTareas) || 0;
    const costoPorTarea = areaTareas > 0 ? costoTotal / areaTareas : 0;
    const actividad = String(b.actividad ?? existing.actividad).trim() || 'Gasoil';
    const descontableEncargado =
      b.descontableEncargado !== undefined
        ? Boolean(b.descontableEncargado)
        : Boolean(existing.descontableEncargado);
    const observaciones = String(b.observaciones ?? existing.observaciones);
    const now = new Date().toISOString();

    let expenseId: string | null = existing.expenseId || null;
    const expenseAction: Parameters<typeof updateGasoilWithLinked>[0]['expenseAction'] = expenseId
      ? {
          mode: 'update',
          id: expenseId,
          patch: {
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            campo,
            etapa,
            actividad,
            categoria: 'Gasoil',
            descripcion: `Gasoil ${equipo} (${galonesConsumidos} gal - ${actividad})`,
            cantidad: galonesConsumidos,
            unidad: 'galón',
            precioUnitario: precioPorGalon,
            importe: costoTotal,
            observaciones,
          },
        }
      : {
          mode: 'insert',
          record: {
            id: (expenseId = `exp-${crypto.randomUUID().slice(0, 8)}`),
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            campo,
            etapa,
            variedad: '',
            actividad,
            categoria: 'Gasoil',
            descripcion: `Gasoil ${equipo} (${galonesConsumidos} gal - ${actividad})`,
            proveedor: 'Estación de Combustible',
            cantidad: galonesConsumidos,
            unidad: 'galón',
            precioUnitario: precioPorGalon,
            importe: costoTotal,
            numeroFactura: '',
            observaciones,
            sourceMethod: existing.sourceMethod || 'manual',
            receiptImageData: null,
            applicationId: null,
            gasoilId: id,
            createdBy: req.user!.name,
            createdAt: now,
          },
        };

    let settlementItemId: string | null = existing.settlementItemId || null;
    let settlementAction: Parameters<typeof updateGasoilWithLinked>[0]['settlementAction'] = {
      mode: 'none',
    };

    if (descontableEncargado && costoTotal > 0) {
      if (settlementItemId) {
        settlementAction = {
          mode: 'update',
          id: settlementItemId,
          patch: {
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            etapa,
            descripcion: `Combustible descontable: ${equipo} (${galonesConsumidos} gal)`,
            monto: costoTotal,
            observaciones,
          },
        };
      } else {
        settlementItemId = `set-${crypto.randomUUID().slice(0, 8)}`;
        settlementAction = {
          mode: 'insert',
          record: {
            id: settlementItemId,
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            etapa,
            tipo: 'combustible',
            descripcion: `Combustible descontable: ${equipo} (${galonesConsumidos} gal)`,
            monto: costoTotal,
            referenciaId: id,
            observaciones,
            createdBy: req.user!.name,
            createdAt: now,
          },
        };
      }
    } else if (settlementItemId) {
      settlementAction = { mode: 'delete', id: settlementItemId };
      settlementItemId = null;
    }

    const record = await updateGasoilWithLinked({
      id,
      expenseAction,
      settlementAction,
      gasoilPatch: {
        fecha,
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        campo,
        etapa,
        equipo,
        horometroInicial,
        horometroFinal,
        horasTrabajadas,
        galonesConsumidos,
        precioPorGalon,
        costoTotal,
        consumoPorHora,
        areaTareas,
        costoPorTarea,
        actividad,
        descontableEncargado,
        observaciones,
        expenseId,
        settlementItemId,
      },
    });

    broadcastChange('gasoil');
    const pumpFuelAlert = await checkPumpFuelAfterMutation(farm.id, 'gasoil_expense');
    res.json({
      record,
      pumpFuelAlert: req.user!.role === 'admin' ? pumpFuelAlert : null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar registro de gasoil.' });
  }
});

app.delete('/api/gasoil/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getGasoilById(id);
    if (!existing) return res.status(404).json({ error: 'Registro no encontrado.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    await archiveAndDeleteGasoil(id, req.user!);
    broadcastChange('gasoil');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar registro.' });
  }
});

// =========================================================================
// PRODUCTION & SALES CRUD
// =========================================================================

app.post('/api/production', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (!b.fincaId || !b.fechaCosecha) {
    return res.status(400).json({ error: 'Finca y fecha de cosecha son obligatorias.' });
  }
  if (!canAccessFarm(req.user!, b.fincaId)) {
    return res.status(403).json({ error: 'Sin acceso a esta finca.' });
  }
  try {
    const farm = await getFarmById(b.fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const quintales = Number(b.quintalesProducidos) || 0;
    const precio = Number(b.precioPorQuintal) || 0;
    const ingresoBruto =
      b.ingresoBruto !== undefined ? Number(b.ingresoBruto) : quintales * precio;
    const montoRecuperado = Number(b.montoRecuperado) || 0;

    const id = `prod-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    const production = await createProductionRecord({
      id,
      fincaId: farm.id,
      fincaNombre: farm.nombre,
      campo: String(b.campo || ''),
      etapa: String(b.etapa || farm.etapaActual),
      variedad: String(b.variedad || ''),
      fechaCosecha: String(b.fechaCosecha).slice(0, 10),
      areaCosechada: Number(b.areaCosechada) || 0,
      quintalesProducidos: quintales,
      precioPorQuintal: precio,
      ingresoBruto,
      entregasFactoria: Number(b.entregasFactoria) || quintales,
      montoRecuperado,
      clienteFactoria: String(b.clienteFactoria || ''),
      numeroConduce: String(b.numeroConduce || ''),
      observaciones: String(b.observaciones || ''),
      createdBy: req.user!.name,
      createdAt: now,
    });

    broadcastChange('production');
    res.status(201).json({ production });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al registrar producción.' });
  }
});

app.put('/api/production/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getProductionById(id);
    if (!existing) return res.status(404).json({ error: 'Registro no encontrado.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const b = req.body || {};
    const quintales = Number(b.quintalesProducidos ?? existing.quintalesProducidos);
    const precio = Number(b.precioPorQuintal ?? existing.precioPorQuintal);
    const ingresoBruto =
      b.ingresoBruto !== undefined ? Number(b.ingresoBruto) : quintales * precio;

    const production = await updateProductionRecord(id, {
      campo: String(b.campo ?? existing.campo),
      etapa: String(b.etapa ?? existing.etapa),
      variedad: String(b.variedad ?? existing.variedad),
      fechaCosecha: String(b.fechaCosecha ?? existing.fechaCosecha).slice(0, 10),
      areaCosechada: Number(b.areaCosechada ?? existing.areaCosechada),
      quintalesProducidos: quintales,
      precioPorQuintal: precio,
      ingresoBruto,
      entregasFactoria: Number(b.entregasFactoria ?? existing.entregasFactoria),
      montoRecuperado: Number(b.montoRecuperado ?? existing.montoRecuperado),
      clienteFactoria: String(b.clienteFactoria ?? existing.clienteFactoria),
      numeroConduce: String(b.numeroConduce ?? existing.numeroConduce),
      observaciones: String(b.observaciones ?? existing.observaciones),
    });

    broadcastChange('production');
    res.json({ production });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar producción.' });
  }
});

app.delete('/api/production/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getProductionById(id);
    if (!existing) return res.status(404).json({ error: 'Registro no encontrado.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    await archiveAndDeleteProduction(id, req.user!);
    broadcastChange('production');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar registro.' });
  }
});

// =========================================================================
// SETTLEMENT ITEMS CRUD
// =========================================================================

app.post('/api/settlement', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (!b.fincaId || !b.fecha || !b.tipo || !b.descripcion) {
    return res.status(400).json({ error: 'Finca, fecha, tipo y descripción son obligatorios.' });
  }
  if (!canAccessFarm(req.user!, b.fincaId)) {
    return res.status(403).json({ error: 'Sin acceso a esta finca.' });
  }
  try {
    const farm = await getFarmById(b.fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const id = `set-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    const item = await createSettlementRecord({
      id,
      fecha: String(b.fecha).slice(0, 10),
      fincaId: farm.id,
      fincaNombre: farm.nombre,
      etapa: String(b.etapa || farm.etapaActual),
      tipo: String(b.tipo),
      descripcion: String(b.descripcion),
      monto: Number(b.monto) || 0,
      referenciaId: null,
      observaciones: String(b.observaciones || ''),
      createdBy: req.user!.name,
      createdAt: now,
    });

    broadcastChange('settlement');
    res.status(201).json({ item });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al registrar movimiento.' });
  }
});

app.put('/api/settlement/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getSettlementById(id);
    if (!existing) return res.status(404).json({ error: 'Movimiento no encontrado.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const b = req.body || {};
    const targetFarmId = b.fincaId || existing.fincaId;
    if (!canAccessFarm(req.user!, targetFarmId)) {
      return res.status(403).json({ error: 'Sin acceso a la finca destino.' });
    }
    const farm = await getFarmById(targetFarmId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const item = await updateSettlementRecord(id, {
      fecha: String(b.fecha ?? existing.fecha).slice(0, 10),
      fincaId: farm.id,
      fincaNombre: farm.nombre,
      etapa: String(b.etapa ?? existing.etapa),
      tipo: String(b.tipo ?? existing.tipo),
      descripcion: String(b.descripcion ?? existing.descripcion),
      monto: Number(b.monto ?? existing.monto) || 0,
      observaciones: String(b.observaciones ?? existing.observaciones),
    });

    broadcastChange('settlement');
    res.json({ item });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar movimiento.' });
  }
});

app.delete('/api/settlement/:id', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getSettlementById(id);
    if (!existing) return res.status(404).json({ error: 'Movimiento no encontrado.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    await archiveAndDeleteSettlement(id, req.user!);
    broadcastChange('settlement');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar movimiento.' });
  }
});

// =========================================================================
// DAILY LOGS ("Bitácora Diaria" with Messaging & Read Status)
// =========================================================================

app.get('/api/daily-logs', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const fincaId =
      typeof req.query.fincaId === 'string' ? req.query.fincaId.trim() : undefined;
    if (fincaId && fincaId !== 'all' && !canAccessFarm(req.user!, fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const logs = await listDailyLogsForUser(req.user!, fincaId);
    res.json({ logs });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar bitácoras.' });
  }
});

app.post('/api/daily-logs', requireAuth, requireWriteAccess, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const fincaId = String(b.fincaId || '').trim();
  const fecha = String(b.fecha || '').slice(0, 10).trim();
  const tituloActividad = String(b.tituloActividad || '').trim();
  const mensaje = String(b.mensaje || '').trim();

  if (!fincaId || !fecha || !tituloActividad || !mensaje) {
    return res.status(400).json({
      error: 'Finca, fecha, título de actividad y mensaje son obligatorios.',
    });
  }
  if (!canAccessFarm(req.user!, fincaId)) {
    return res.status(403).json({ error: 'No tienes permiso en esta finca.' });
  }

  try {
    const farm = await getFarmById(fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const now = new Date().toISOString();
    const isAdminAuthor = req.user!.role === 'admin';
    const id = `dlog-${crypto.randomUUID().slice(0, 8)}`;

    const log = await createDailyLogRecord({
      id,
      fecha,
      fincaId: farm.id,
      fincaNombre: farm.nombre || 'Campo',
      campo: String(b.campo || '').trim(),
      etapa: String(b.etapa || farm.etapaActual || '').trim(),
      categoriaActividad: String(b.categoriaActividad || 'Operación diaria').trim(),
      tituloActividad,
      mensaje,
      novedades: String(b.novedades || '').trim(),
      authorUid: req.user!.uid,
      authorName: req.user!.name,
      authorEmail: req.user!.email,
      authorRole: req.user!.role,
      isRead: isAdminAuthor,
      readBy: isAdminAuthor ? req.user!.name : null,
      readAt: isAdminAuthor ? now : null,
      createdAt: now,
      updatedAt: now,
    });

    broadcastChange('daily_logs', {
      eventKind: 'daily_log_created',
      senderUid: req.user!.uid,
      senderName: req.user!.name,
      fincaId: farm.id,
      fincaNombre: farm.nombre || 'Campo',
      title: `Nueva bitácora en ${farm.nombre || 'Campo'} (${req.user!.name})`,
      preview: `${tituloActividad}: ${mensaje}`.slice(0, 140),
    });
    res.status(201).json({ log });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar la bitácora.' });
  }
});

app.post('/api/daily-logs/:id/messages', requireAuth, requireWriteAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  const messageText = String(req.body?.message || '').trim();
  if (!messageText) {
    return res.status(400).json({ error: 'El mensaje no puede estar vacío.' });
  }

  try {
    const existing = await getDailyLogById(id);
    if (!existing) return res.status(404).json({ error: 'Bitácora no encontrada.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }

    const msg = await addDailyLogMessage({
      logId: existing.id,
      fincaId: existing.fincaId,
      senderUid: req.user!.uid,
      senderName: req.user!.name,
      senderRole: req.user!.role,
      message: messageText,
    });

    broadcastChange('daily_logs', {
      eventKind: 'daily_log_message',
      senderUid: req.user!.uid,
      senderName: req.user!.name,
      fincaId: existing.fincaId,
      fincaNombre: existing.fincaNombre,
      title: `Mensaje en ${existing.fincaNombre} · ${req.user!.name}`,
      preview: messageText.slice(0, 140),
    });
    res.status(201).json({ message: msg });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al enviar el mensaje.' });
  }
});

app.post('/api/daily-logs/:id/read', requireAuth, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getDailyLogById(id);
    if (!existing) return res.status(404).json({ error: 'Bitácora no encontrada.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }

    const updated = await markDailyLogRead(id, req.user!);
    broadcastChange('daily_logs');
    res.json({ log: updated });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al marcar bitácora como leída.' });
  }
});

app.post('/api/daily-logs/:id/interpret', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getDailyLogById(id);
    if (!existing) return res.status(404).json({ error: 'Bitácora no encontrada.' });
    const farm = await getFarmById(existing.fincaId);
    const contextInstruction = String(req.body?.contextInstruction || '').trim();
    const todayIso = new Date().toISOString().slice(0, 10);

    const result = await interpretDailyLogActivities({
      log: {
        id: existing.id,
        fecha: existing.fecha,
        fincaId: existing.fincaId,
        fincaNombre: existing.fincaNombre,
        campo: existing.campo,
        etapa: existing.etapa,
        tituloActividad: existing.tituloActividad,
        mensaje: existing.mensaje,
        novedades: existing.novedades,
        authorName: existing.authorName,
        messages: existing.messages.map((m) => ({
          senderName: m.senderName,
          senderRole: m.senderRole,
          message: m.message,
          createdAt: m.createdAt,
        })),
      },
      farm: farm
        ? {
            id: farm.id,
            nombre: farm.nombre,
            encargado: farm.encargado,
            etapaActual: farm.etapaActual,
            areaTotalTareas: Number(farm.areaTotalTareas) || 0,
            campos: Array.isArray(farm.campos) ? farm.campos : [],
            variedades: Array.isArray(farm.variedades) ? farm.variedades : [],
          }
        : null,
      contextInstruction: contextInstruction || undefined,
      todayIso,
    });

    res.json(result);
  } catch (err: any) {
    console.error('Daily log AI interpret error:', err);
    res.status(500).json({ error: formatFriendlyAiError(err) });
  }
});

app.post('/api/daily-logs/:id/commit-activities', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
  if (rawItems.length === 0) {
    return res.status(400).json({ error: 'Debes seleccionar o agregar al menos una labor para insertar.' });
  }

  try {
    const existing = await getDailyLogById(id);
    if (!existing) return res.status(404).json({ error: 'Bitácora no encontrada.' });
    const farm = await getFarmById(existing.fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const normalizedItems = rawItems.map((raw: any) => {
      const cantidad = Math.max(0.01, Number(raw?.cantidad) || 1);
      const precioUnitario = Math.max(0, Number(raw?.precioUnitario) || 0);
      const importe =
        raw?.importe !== undefined && Number(raw.importe) > 0
          ? Number(raw.importe)
          : Math.round(cantidad * precioUnitario * 100) / 100;
      return {
        actividad: String(raw?.actividad || raw?.categoria || 'Labor de campo').trim(),
        categoria: String(raw?.categoria || 'Otros gastos').trim(),
        descripcion: String(raw?.descripcion || raw?.actividad || 'Labor desde bitácora').trim(),
        cantidad,
        unidad: String(raw?.unidad || 'unidad').trim() || 'unidad',
        precioUnitario,
        importe,
        campo: String(raw?.campo ?? existing.campo ?? '').trim(),
        etapa: String(raw?.etapa ?? existing.etapa ?? farm.etapaActual ?? '').trim(),
        fecha: String(raw?.fecha || existing.fecha).slice(0, 10),
        observaciones: String(raw?.observaciones || `Insertado desde bitácora (${existing.fecha})`).trim(),
      };
    });

    const result = await commitDailyLogActivities({
      log: existing,
      farm,
      user: req.user!,
      items: normalizedItems,
    });

    broadcastChange('expenses');
    broadcastChange('daily_logs');
    res.status(201).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al insertar las labores en la finca.' });
  }
});

app.delete('/api/daily-logs/:id', requireAuth, requireWriteAccess, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getDailyLogById(id);
    if (!existing) return res.status(404).json({ error: 'Bitácora no encontrada.' });
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    if (req.user!.role !== 'admin' && existing.authorUid !== req.user!.uid) {
      return res.status(403).json({ error: 'Solo el autor o el administrador puede eliminar esta bitácora.' });
    }
    await archiveAndDeleteDailyLog(id, req.user!);
    broadcastChange('daily_logs');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar bitácora.' });
  }
});

// =========================================================================
// PUMP CLOCK ("Reloj de la Bomba")
// =========================================================================

app.get('/api/pump-sessions', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const fincaId =
      typeof req.query.fincaId === 'string' ? req.query.fincaId.trim() : undefined;
    if (fincaId && fincaId !== 'all' && !canAccessFarm(req.user!, fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const sessions = await listPumpSessionsForUser(req.user!, fincaId);
    res.json({ sessions });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar el reloj de la bomba.' });
  }
});

app.post('/api/pump-sessions/start', requireAuth, requireWriteAccess, async (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role !== 'admin' && user.role !== 'encargado' && !user.hasPumpAccess) {
    return res.status(403).json({
      error: 'No tienes habilitado el módulo Reloj de la Bomba. Solicita al administrador activarlo.',
    });
  }
  const fincaId = String(req.body?.fincaId || '').trim();
  const campo = String(req.body?.campo || '').trim();
  const notaEncendido = String(req.body?.notaEncendido || '').trim();

  if (!fincaId) {
    return res.status(400).json({ error: 'Selecciona la finca donde se encenderá la bomba.' });
  }
  if (!canAccessFarm(user, fincaId)) {
    return res.status(403).json({ error: 'No tienes permiso en esta finca.' });
  }

  try {
    const farm = await getFarmById(fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });
    if (!farm.usesPump) {
      return res.status(400).json({
        error: `La finca "${farm.nombre || 'seleccionada'}" no tiene bomba de riego habilitada. Actívala primero en configuración de la finca.`,
      });
    }

    const alreadyRunning = await getRunningPumpSessionForFarm(fincaId);
    if (alreadyRunning) {
      return res.status(409).json({
        error: `La bomba de ${farm.nombre || 'esta finca'} ya fue encendida por ${alreadyRunning.operatorName}. Apágala antes de iniciar un nuevo turno.`,
      });
    }

    const session = await startPumpSession({
      farm,
      user,
      campo,
      notaEncendido,
    });

    broadcastChange('pump_sessions', {
      eventKind: 'pump_started',
      senderUid: user.uid,
      senderName: user.name,
      fincaId: farm.id,
      fincaNombre: farm.nombre || 'Finca',
      title: `Bomba ENCENDIDA en ${farm.nombre || 'Finca'}`,
      preview: `${user.name} encendió la bomba${notaEncendido ? `: ${notaEncendido}` : '.'}`,
    });
    res.status(201).json({ session });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'No se pudo encender el reloj de la bomba.' });
  }
});

app.post('/api/pump-sessions/:id/stop', requireAuth, requireWriteAccess, async (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role !== 'admin' && user.role !== 'encargado' && !user.hasPumpAccess) {
    return res.status(403).json({
      error: 'No tienes habilitado el módulo Reloj de la Bomba.',
    });
  }
  const { id } = req.params;
  const notaApagado = String(req.body?.notaApagado || '').trim();

  try {
    const existing = await getPumpSessionById(id);
    if (!existing) return res.status(404).json({ error: 'Turno de bomba no encontrado.' });
    if (!canAccessFarm(user, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    if (existing.status === 'completed') {
      return res.status(400).json({ error: 'Esta bomba ya fue apagada anteriormente.' });
    }

    const updated = await stopPumpSession({
      session: existing,
      notaApagado,
    });

    if (updated) {
      broadcastChange('pump_sessions', {
        eventKind: 'pump_stopped',
        senderUid: user.uid,
        senderName: user.name,
        fincaId: updated.fincaId,
        fincaNombre: updated.fincaNombre,
        title: `Bomba APAGADA en ${updated.fincaNombre}`,
        preview: `${user.name} apagó la bomba · ${updated.hoursWorked.toFixed(2)} h · ~${updated.estimatedGallons.toFixed(2)} gal estimados${notaApagado ? ` · ${notaApagado}` : ''}`,
      });
      await checkPumpFuelAfterMutation(updated.fincaId, 'pump_stop');
    }
    res.json({ session: updated });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al apagar el reloj de la bomba.' });
  }
});

app.post('/api/pump-sessions/:id/link-gasoil', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  try {
    const existing = await getPumpSessionById(id);
    if (!existing) return res.status(404).json({ error: 'Turno de bomba no encontrado.' });
    if (existing.status !== 'completed') {
      return res.status(400).json({ error: 'Apaga la bomba primero antes de cargar a gasoil.' });
    }
    if (existing.gasoilRecordId) {
      return res.status(409).json({ error: 'Este turno de bomba ya fue cargado al módulo de Gasoil.' });
    }

    const farm = await getFarmById(existing.fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });

    const b = req.body || {};
    const galones =
      b.galonesConsumidos !== undefined && Number(b.galonesConsumidos) > 0
        ? Number(b.galonesConsumidos)
        : existing.estimatedGallons;
    const precioPorGalon = Math.max(0, Number(b.precioPorGalon) || 0);
    const costoTotal = Math.round(galones * precioPorGalon * 100) / 100;
    const fecha = String(existing.stoppedAt || existing.startedAt).slice(0, 10);
    const now = new Date().toISOString();
    const gasId = `gas-${crypto.randomUUID().slice(0, 8)}`;
    const expenseId = `exp-${crypto.randomUUID().slice(0, 8)}`;
    const descontableEncargado = Boolean(b.descontableEncargado);
    const settlementItemId =
      descontableEncargado && costoTotal > 0 ? `set-${crypto.randomUUID().slice(0, 8)}` : null;
    const equipo = String(b.equipo || 'Bomba de Riego').trim();
    const actividad = String(b.actividad || 'Bombeo de riego').trim();
    const areaTareas = Number(farm.areaTotalTareas) || 0;
    const costoPorTarea = areaTareas > 0 ? costoTotal / areaTareas : 0;
    const consumoPorHora =
      existing.hoursWorked > 0 ? galones / existing.hoursWorked : existing.gallonsPerHour;
    const obs = String(
      b.observaciones ||
        `Reloj Bomba (${existing.hoursWorked.toFixed(2)} h). Encendido: ${existing.notaEncendido || '—'} | Apagado: ${existing.notaApagado || '—'}`
    ).trim();

    await createGasoilWithLinked({
      expense: {
        id: expenseId,
        fecha,
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        campo: existing.campo || '',
        etapa: farm.etapaActual || '',
        variedad: '',
        actividad,
        categoria: 'Gasoil',
        descripcion: `Gasoil ${equipo} (${galones.toFixed(2)} gal - ${actividad})`,
        proveedor: 'Reloj de Bomba',
        cantidad: galones,
        unidad: 'galón',
        precioUnitario: precioPorGalon,
        importe: costoTotal,
        numeroFactura: '',
        observaciones: obs,
        sourceMethod: 'manual',
        receiptImageData: null,
        applicationId: null,
        gasoilId: gasId,
        createdBy: req.user!.name,
        createdAt: now,
      },
      settlementItem: settlementItemId
        ? {
            id: settlementItemId,
            fecha,
            fincaId: farm.id,
            fincaNombre: farm.nombre,
            etapa: farm.etapaActual || '',
            tipo: 'combustible',
            descripcion: `Combustible bomba descontable: ${equipo} (${galones.toFixed(2)} gal)`,
            monto: costoTotal,
            referenciaId: gasId,
            observaciones: obs,
            createdBy: req.user!.name,
            createdAt: now,
          }
        : null,
      gasoil: {
        id: gasId,
        fecha,
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        campo: existing.campo || '',
        etapa: farm.etapaActual || '',
        equipo,
        horometroInicial: 0,
        horometroFinal: existing.hoursWorked,
        horasTrabajadas: existing.hoursWorked,
        galonesConsumidos: galones,
        precioPorGalon,
        costoTotal,
        consumoPorHora,
        areaTareas,
        costoPorTarea,
        actividad,
        descontableEncargado,
        observaciones: obs,
        sourceMethod: 'manual',
        expenseId,
        settlementItemId,
        createdBy: req.user!.name,
        createdAt: now,
      },
    });

    const updatedSession = await linkPumpSessionGasoil(existing.id, gasId);
    broadcastChange('gasoil');
    broadcastChange('pump_sessions');
    res.json({ session: updatedSession, gasoilId: gasId });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar turno de bomba a Gasoil.' });
  }
});

app.delete('/api/pump-sessions/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const deleted = await archiveAndDeletePumpSession(req.params.id, req.user!);
    if (!deleted) {
      return res.status(404).json({ error: 'Turno de bomba no encontrado.' });
    }
    broadcastChange('pump_sessions');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar turno de bomba.' });
  }
});

// ADMIN-ONLY: Pump Gasoil Yield Audit & Discrepancy Alerts
app.get('/api/pump-fuel-audit', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [audits, alerts] = await Promise.all([
      computeAllPumpFuelAudits(),
      listPumpFuelAlerts(50),
    ]);
    res.json({ audits, alerts });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al auditar rendimiento de gasoil.' });
  }
});

app.post('/api/pump-fuel-alerts/read', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = req.body?.id ? String(req.body.id) : undefined;
    await markPumpFuelAlertsRead(id);
    broadcastChange('pump_fuel_alerts', { adminOnly: true });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al marcar alerta de gasoil.' });
  }
});

app.delete('/api/pump-fuel-alerts/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const deleted = await archiveAndDeletePumpFuelAlert(
      String(req.params.id || '').trim(),
      req.user!
    );
    if (!deleted) {
      return res.status(404).json({ error: 'Alerta no encontrada.' });
    }
    broadcastChange('pump_fuel_alerts', { adminOnly: true });
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar alerta de gasoil.' });
  }
});

app.post('/api/pump-fuel-audit/:fincaId/reset', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { fincaId } = req.params;
    const farm = await getFarmById(fincaId);
    if (!farm) return res.status(404).json({ error: 'Finca no encontrada.' });
    await resetFarmPumpAuditCycle(fincaId);
    const [audits, alerts] = await Promise.all([
      computeAllPumpFuelAudits(),
      listPumpFuelAlerts(50),
    ]);
    broadcastChange('farms');
    broadcastChange('pump_fuel_alerts', { adminOnly: true });
    res.json({ audits, alerts });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al reiniciar ciclo de control.' });
  }
});

// ADMIN-ONLY: Pump Tank Refills & Consumption History (Iseki Efficiency Control)
app.get('/api/pump-tanks', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const fincaId =
      typeof req.query.fincaId === 'string' ? req.query.fincaId.trim() : undefined;
    if (fincaId && fincaId !== 'all' && !canAccessFarm(req.user!, fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const logs = await listPumpTankLogs(fincaId);
    res.json({ logs });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar historial de tanques.' });
  }
});

app.post('/api/pump-tanks', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const b = req.body || {};
    const fincaId = String(b.fincaId || '').trim();
    if (!fincaId) {
      return res.status(400).json({ error: 'Selecciona la finca del tanque.' });
    }
    if (!canAccessFarm(req.user!, fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const farm = await getFarmById(fincaId);
    if (!farm) {
      return res.status(404).json({ error: 'Finca no encontrada.' });
    }

    const eventType: PumpTankEventType =
      b.eventType === 'tanque_gastado' ? 'tanque_gastado' : 'recarga';
    const fecha = String(b.fecha || '').trim() || new Date().toISOString().slice(0, 10);
    const fechaFin = b.fechaFin ? String(b.fechaFin).trim() : null;
    const gallons = Number(b.gallons);
    if (!Number.isFinite(gallons) || gallons <= 0) {
      return res.status(400).json({ error: 'Ingresa una cantidad válida de galones (> 0).' });
    }
    const hoursWorked =
      b.hoursWorked === undefined || b.hoursWorked === null || b.hoursWorked === ''
        ? 0
        : Number(b.hoursWorked);
    if (!Number.isFinite(hoursWorked) || hoursWorked < 0) {
      return res.status(400).json({ error: 'Las horas trabajadas deben ser 0 o mayores.' });
    }
    const expectedRateGph =
      b.expectedRateGph !== undefined &&
      Number.isFinite(Number(b.expectedRateGph)) &&
      Number(b.expectedRateGph) > 0
        ? Number(b.expectedRateGph)
        : Number(farm.pumpGallonsPerHour) > 0
        ? Number(farm.pumpGallonsPerHour)
        : ISEKI_DEFAULT_GALLONS_PER_HOUR;

    const encargadoName =
      String(b.encargadoName || farm.encargado || 'Encargado').trim() || 'Encargado';
    const pumpBrand = String(b.pumpBrand || ISEKI_PUMP_BRAND).trim() || ISEKI_PUMP_BRAND;

    const log = await createPumpTankLog({
      farm,
      eventType,
      fecha,
      fechaFin,
      encargadoName,
      pumpBrand,
      gallons,
      hoursWorked,
      expectedRateGph,
      etapaCosecha: String(b.etapaCosecha ?? farm.etapaActual ?? '').trim(),
      notas: String(b.notas || '').trim(),
      createdByUid: req.user!.uid,
      createdByName: req.user!.name,
    });

    broadcastChange('pump_tanks', { adminOnly: true });
    res.status(201).json({ log });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al registrar tanque de gasoil.' });
  }
});

app.put('/api/pump-tanks/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const existing = await getPumpTankLogById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Registro de tanque no encontrado.' });
    }
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }

    const b = req.body || {};
    const eventType: PumpTankEventType | undefined =
      b.eventType === 'tanque_gastado'
        ? 'tanque_gastado'
        : b.eventType === 'recarga'
        ? 'recarga'
        : undefined;

    let gallons: number | undefined;
    if (b.gallons !== undefined) {
      gallons = Number(b.gallons);
      if (!Number.isFinite(gallons) || gallons <= 0) {
        return res.status(400).json({ error: 'Galones inválidos (> 0).' });
      }
    }

    let hoursWorked: number | undefined;
    if (b.hoursWorked !== undefined) {
      hoursWorked = Number(b.hoursWorked);
      if (!Number.isFinite(hoursWorked) || hoursWorked < 0) {
        return res.status(400).json({ error: 'Horas trabajadas inválidas (>= 0).' });
      }
    }

    let expectedRateGph: number | undefined;
    if (b.expectedRateGph !== undefined) {
      expectedRateGph = Number(b.expectedRateGph);
      if (!Number.isFinite(expectedRateGph) || expectedRateGph <= 0) {
        return res.status(400).json({ error: 'Tasa esperada inválida (> 0).' });
      }
    }

    const log = await updatePumpTankLog(id, existing, {
      eventType,
      fecha: b.fecha !== undefined ? String(b.fecha).trim() : undefined,
      fechaFin: b.fechaFin !== undefined ? (b.fechaFin ? String(b.fechaFin).trim() : null) : undefined,
      encargadoName:
        b.encargadoName !== undefined ? String(b.encargadoName).trim() : undefined,
      pumpBrand: b.pumpBrand !== undefined ? String(b.pumpBrand).trim() : undefined,
      gallons,
      hoursWorked,
      expectedRateGph,
      etapaCosecha:
        b.etapaCosecha !== undefined ? String(b.etapaCosecha).trim() : undefined,
      notas: b.notas !== undefined ? String(b.notas).trim() : undefined,
    });

    broadcastChange('pump_tanks', { adminOnly: true });
    res.json({ log });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar registro de tanque.' });
  }
});

app.delete('/api/pump-tanks/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const existing = await getPumpTankLogById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Registro de tanque no encontrado.' });
    }
    if (!canAccessFarm(req.user!, existing.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta finca.' });
    }
    const deleted = await archiveAndDeletePumpTankLog(id, req.user!);
    if (!deleted) {
      return res.status(404).json({ error: 'Registro de tanque no encontrado.' });
    }
    broadcastChange('pump_tanks', { adminOnly: true });
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar registro de tanque.' });
  }
});

// =========================================================================
// USERS & RBAC (ADMIN ONLY)
// =========================================================================

app.get('/api/users', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const users = await listUsers();
    res.json({ users });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al listar usuarios.' });
  }
});

app.post('/api/users', requireAuth, requireAdmin, async (req, res) => {
  const { name, email, role, assignedFarmIds, hasPumpAccess } = req.body || {};
  if (!name || !email) {
    return res.status(400).json({
      error: 'Nombre y correo de Google son obligatorios.',
    });
  }
  try {
    const user = await createInvitedUser({
      name: String(name),
      email: String(email),
      role: typeof role === 'string' ? role : 'encargado',
      assignedFarmIds: Array.isArray(assignedFarmIds) ? assignedFarmIds : [],
      hasPumpAccess: Boolean(hasPumpAccess),
    });
    res.status(201).json({ user });
  } catch (err: any) {
    const status = err?.status === 409 ? 409 : 500;
    res.status(status).json({ error: err?.message || 'Error al crear usuario.' });
  }
});

app.patch('/api/users/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const idNum = Number(req.params.id);
  if (!Number.isInteger(idNum) || idNum <= 0) {
    return res.status(400).json({ error: 'Identificador de usuario inválido.' });
  }
  const { role, assignedFarmIds, hasPumpAccess, active } = req.body || {};
  try {
    const found = await updateUserAccount(
      idNum,
      { role, assignedFarmIds, hasPumpAccess, active },
      req.user!.id
    );
    if (!found) return res.status(404).json({ error: 'Usuario no encontrado.' });
    res.json({ ok: true });
  } catch (err: any) {
    const status = err?.status === 400 ? 400 : 500;
    res.status(status).json({ error: err?.message || 'Error al actualizar usuario.' });
  }
});

// =========================================================================
// SHAREABLE INVITE LINKS FOR RESTRICTED FIELD ENCARGADOS
// =========================================================================

app.get('/api/invites/validate/:token', async (req, res) => {
  try {
    const info = await validateEncargadoInviteToken(req.params.token);
    res.json(info);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al validar invitación.' });
  }
});

app.post('/api/invites/accept-credentials', async (req, res) => {
  const ipKey = String(req.ip || req.headers['x-forwarded-for'] || 'unknown');
  if (!checkAuthRateLimit(`invite-cred:${ipKey}`, 15, 10 * 60 * 1000)) {
    return res.status(429).json({
      error: 'Demasiados intentos seguidos. Espera unos minutos e intenta de nuevo.',
    });
  }

  const { token, displayName, identifier, password } = req.body || {};
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ error: 'Token de invitación requerido.' });
  }

  try {
    const user = await acceptEncargadoInviteWithCredentials({
      token,
      displayName: typeof displayName === 'string' ? displayName : '',
      identifier: typeof identifier === 'string' ? identifier : '',
      password: typeof password === 'string' ? password : '',
    });
    const sessionToken = issueEncargadoSessionToken(user);
    setEncargadoSessionCookie(req, res, sessionToken);
    res.status(201).json({ token: sessionToken, user });
  } catch (err: any) {
    const status =
      err?.status === 400 || err?.status === 404 || err?.status === 409 || err?.status === 403
        ? err.status
        : 500;
    res.status(status).json({
      error: err?.message || 'No se pudo crear el usuario de encargado con este enlace.',
    });
  }
});

app.post('/api/invites/accept', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) {
    return res.status(401).json({
      error: 'Primero debes iniciar sesión con Google para activar tu usuario.',
    });
  }

  const { token, displayName } = req.body || {};
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ error: 'Token de invitación requerido.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const user = await acceptEncargadoInvite({
      token,
      uid: decoded.uid,
      email: decoded.email || '',
      displayName:
        typeof displayName === 'string' && displayName.trim()
          ? displayName.trim()
          : decoded.name || decoded.email || 'Encargado',
    });
    res.status(201).json({ user });
  } catch (err: any) {
    const status =
      err?.status === 400 || err?.status === 404 || err?.status === 403
        ? err.status
        : err?.code?.startsWith?.('auth/')
        ? 401
        : 500;
    res.status(status).json({
      error: err?.message || 'No se pudo completar el registro con este enlace.',
    });
  }
});

app.get('/api/invites', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const invites = await listEncargadoInvites();
    res.json({ invites });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al listar enlaces.' });
  }
});

app.post('/api/invites', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  try {
    const invite = await createEncargadoInvite({
      label: typeof b.label === 'string' ? b.label : '',
      assignedFarmIds: Array.isArray(b.assignedFarmIds) ? b.assignedFarmIds : [],
      hasPumpAccess: Boolean(b.hasPumpAccess),
      maxUses: b.maxUses !== undefined ? Number(b.maxUses) : 1,
      expiresInDays:
        b.expiresInDays === null || b.expiresInDays === 0
          ? null
          : Number(b.expiresInDays) || 7,
      createdBy: req.user!.name,
    });
    res.status(201).json({ invite });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al crear enlace de invitación.' });
  }
});

app.delete('/api/invites/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const removed = await revokeEncargadoInvite(req.params.id);
    if (!removed) {
      return res.status(404).json({ error: 'Enlace no encontrado.' });
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al revocar el enlace.' });
  }
});

const PUBLIC_ORIGIN_META_KEY = 'invite_public_app_origin';

function sanitizeHttpsOrigin(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('La URL pública debe comenzar con https://');
  }
  return parsed.origin;
}

async function probeOriginStatus(originUrl: string): Promise<{ reachable: boolean; status: number | null }> {
  if (!originUrl) return { reachable: false, status: null };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(originUrl, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    return {
      reachable: response.status >= 200 && response.status < 400,
      status: response.status,
    };
  } catch {
    return { reachable: false, status: null };
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/invites/public-status', requireAuth, requireAdmin, async (req, res) => {
  try {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const envAppUrl = String(process.env.APP_URL || '').trim();
    const requestOrigin = envAppUrl || (rawHost ? `${rawProto}://${rawHost}` : '');
    const isDevHost = /^https:\/\/ais-dev-/i.test(requestOrigin);
    const preOrigin = isDevHost
      ? requestOrigin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-')
      : requestOrigin;

    const savedCustomRaw = (await getSystemMeta(PUBLIC_ORIGIN_META_KEY)) || '';
    let customOrigin = '';
    if (savedCustomRaw) {
      try {
        customOrigin = sanitizeHttpsOrigin(savedCustomRaw);
      } catch {
        customOrigin = '';
      }
    }

    const [preProbe, customProbe] = await Promise.all([
      isDevHost ? probeOriginStatus(preOrigin) : Promise.resolve({ reachable: true, status: 200 }),
      customOrigin ? probeOriginStatus(customOrigin) : Promise.resolve({ reachable: false, status: null }),
    ]);

    const activeShareOrigin = customOrigin && customProbe.reachable
      ? customOrigin
      : !isDevHost
      ? requestOrigin
      : preProbe.reachable
      ? preOrigin
      : customOrigin || preOrigin;

    const isShareReachable = Boolean(
      (customOrigin && customProbe.reachable) || (!isDevHost && Boolean(requestOrigin)) || preProbe.reachable
    );

    res.json({
      devOrigin: isDevHost ? requestOrigin : '',
      preOrigin,
      preReachable: preProbe.reachable,
      preStatus: preProbe.status,
      customOrigin,
      customReachable: customProbe.reachable,
      customStatus: customProbe.status,
      activeShareOrigin,
      isShareReachable,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al verificar dirección pública.' });
  }
});

app.put('/api/invites/public-origin', requireAuth, requireAdmin, async (req, res) => {
  const rawUrl = String(req.body?.originUrl ?? '').trim();
  try {
    if (!rawUrl) {
      await setSystemMeta(PUBLIC_ORIGIN_META_KEY, '');
      return res.json({ customOrigin: '', reachable: false, status: null });
    }
    const cleanOrigin = sanitizeHttpsOrigin(rawUrl);
    if (/^https:\/\/ais-dev-/i.test(cleanOrigin)) {
      return res.status(400).json({
        error: 'Esa es la URL privada de desarrollo (ais-dev-). Usa la URL publicada/compartida (ais-pre- o *.run.app).',
      });
    }
    const probe = await probeOriginStatus(cleanOrigin);
    if (!probe.reachable) {
      return res.status(400).json({
        error: `La URL ${cleanOrigin} no respondió en línea (código ${probe.status ?? 'sin conexión'}). Verifica que la app esté publicada allí.`,
      });
    }
    await setSystemMeta(PUBLIC_ORIGIN_META_KEY, cleanOrigin);
    res.json({ customOrigin: cleanOrigin, reachable: probe.reachable, status: probe.status });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'URL pública inválida.' });
  }
});

// =========================================================================
// BACKUP, AUTO CLOUD SNAPSHOT & SYSTEM MODE
// =========================================================================

app.get('/api/backup/export', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const payload = await buildFullExportPayload();
    res.json(payload);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al exportar respaldo.' });
  }
});

app.post('/api/backup/restore', requireAuth, requireAdmin, async (req, res) => {
  const b = req.body || {};
  if (!Array.isArray(b.farms)) {
    return res.status(400).json({ error: 'Archivo de respaldo inválido.' });
  }
  try {
    await saveAutoCloudBackup(true);
    await restoreBackupPayload(b);
    broadcastChange('all');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al restaurar respaldo.' });
  }
});

app.get('/api/backup/excel/status', requireAuth, requireAdmin, async (_req, res) => {
  try {
    res.json(await getExcelBackupStatus());
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al consultar respaldos Excel.' });
  }
});

app.put('/api/backup/excel/schedule', requireAuth, requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const frequency =
      b.frequency === 'daily' || b.frequency === 'weekly' || b.frequency === 'disabled'
        ? b.frequency
        : undefined;
    const hour = b.hour !== undefined ? Number(b.hour) : undefined;
    const retentionCount =
      b.retentionCount !== undefined ? Number(b.retentionCount) : undefined;
    const status = await updateExcelBackupSchedule({ frequency, hour, retentionCount });
    res.json(status);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar programación.' });
  }
});

app.post('/api/backup/excel/create', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const result = await generateAndSaveServerExcelBackup('manual');
    res.status(201).json(result);
  } catch (err: any) {
    res.status(500).json({
      error: err?.message || 'No se pudo generar el respaldo automático en Excel.',
    });
  }
});

app.get('/api/backup/excel/download/:fileName', requireAuth, requireAdmin, (req, res) => {
  const safePath = resolveSafeExcelBackupPath(String(req.params.fileName || ''));
  if (!safePath) {
    return res.status(404).json({ error: 'Archivo de respaldo Excel no encontrado.' });
  }
  const downloadName = path.basename(safePath);
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.sendFile(safePath);
});

app.get('/api/backup/auto-status', requireAuth, (_req, res) => {
  res.json(getAutoCloudBackupStatus());
});

app.get('/api/backup/auto-download', requireAuth, requireAdmin, (req, res) => {
  const fileName = typeof req.query.fileName === 'string' ? req.query.fileName : undefined;
  const data = readAutoCloudBackupFile(fileName);
  if (!data) {
    return res.status(404).json({ error: 'No se encontró el archivo de respaldo automático.' });
  }
  const downloadName = fileName ? path.basename(fileName) : 'respaldo_nube_automatico.json';
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.json(data);
});

app.post('/api/backup/auto-restore', requireAuth, requireAdmin, async (req, res) => {
  const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : undefined;
  const data = readAutoCloudBackupFile(fileName);
  if (!data || !Array.isArray(data.farms)) {
    return res.status(404).json({ error: 'No existe un respaldo automático válido para restaurar.' });
  }
  try {
    await restoreBackupPayload(data);
    broadcastChange('all');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al restaurar el respaldo automático.' });
  }
});

app.post('/api/backup/auto-checkpoint', requireAuth, requireAdmin, async (_req, res) => {
  await saveAutoCloudBackup(true);
  res.json(getAutoCloudBackupStatus());
});

app.post('/api/system/reset-zero', requireAuth, requireAdmin, async (_req, res) => {
  res.status(410).json({
    error: 'La función de poner en cero fue deshabilitada para proteger tus datos reales.',
  });
});

app.post('/api/system/load-demo', requireAuth, requireAdmin, async (_req, res) => {
  try {
    await loadDemoData();
    broadcastChange('all');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar datos de ejemplo.' });
  }
});

// =========================================================================
// AI ENDPOINTS: VOICE & INVOICE OCR (Server-Side @google/genai)
// =========================================================================

app.post('/api/ai/voice-parse', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  try {
    const {
      audioBase64,
      audioMimeType,
      transcriptText,
      fallbackTranscript,
      currentDraft,
      askExpenseCategoryMode,
      activeFarmId,
      activeFarmName,
    } = req.body || {};
    let transcript = String(transcriptText || '').trim();
    const farms = await getFarmContextList(req.user!);
    const varietiesCatalog = await getVarietyContextList();
    const vocabParts = [
      ...farms.map((f) => f.nombre).filter(Boolean),
      ...farms.flatMap((f) => (f.campos || []).map((c) => c.nombre)).filter(Boolean),
      ...varietiesCatalog.map((v) => v.nombre).filter(Boolean),
    ];
    const vocabHint = Array.from(new Set(vocabParts)).slice(0, 40).join(', ');

    if (audioBase64 && !transcript) {
      const transcribed = await transcribeAudioBuffer(
        String(audioBase64),
        String(audioMimeType || 'audio/webm'),
        vocabHint
      );
      if (transcribed) {
        transcript = transcribed;
      }
    }

    if (!transcript && fallbackTranscript) {
      transcript = String(fallbackTranscript).trim();
    }

    if (!transcript && !audioBase64) {
      return res.status(400).json({ error: 'No se recibió audio ni texto para interpretar.' });
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const parsed = await parseVoiceOperation({
      transcript: transcript || undefined,
      audioBase64: audioBase64 ? String(audioBase64) : undefined,
      audioMimeType: String(audioMimeType || 'audio/webm'),
      farms,
      varietiesCatalog,
      currentDraft: currentDraft || null,
      todayIso,
      askExpenseCategoryMode:
        askExpenseCategoryMode === 'always' ? 'always' : 'smart',
      activeFarmId: activeFarmId ? String(activeFarmId) : null,
      activeFarmName: activeFarmName ? String(activeFarmName) : null,
    });

    const finalTranscript =
      String(parsed.recognizedTranscript || '').trim() || transcript || '[Audio dictado]';

    if (parsed.intent === 'consulta_datos' || parsed.intent === 'generar_contenido') {
      const safeActiveFarmId =
        activeFarmId && activeFarmId !== 'all' && canAccessFarm(req.user!, String(activeFarmId))
          ? String(activeFarmId)
          : null;
      const [dataset, stageRules, history, syncedKnowledge, issuedReceipts] = await Promise.all([
        getScopedAssistantDataset(req.user!),
        getStageActivityRules(),
        getAiChatHistory(req.user!.uid),
        syncAutoCropKnowledgeFromDataset(req.user!),
        getIssuedReceipts(),
      ]);
      const canMutateRules = req.user!.role !== 'visor';
      const aiResult = await askFarmAiAssistant({
        question: finalTranscript,
        activeFarmId: safeActiveFarmId,
        canMutateRules,
        mode: 'hybrid',
        enableWebSearch: false,
        forceGenerateArtifact: parsed.intent === 'generar_contenido',
        dataset,
        stageRules,
        cropKnowledge: syncedKnowledge,
        issuedReceipts,
        history,
      });

      const learnedRuleEvents: {
        action: 'set_once_per_stage' | 'set_repeatable';
        ruleId: string;
        label: string;
        mode: 'once_per_stage' | 'repeatable';
        notes?: string;
      }[] = [];

      if (canMutateRules && aiResult.ruleUpdates.length > 0) {
        for (const upd of aiResult.ruleUpdates) {
          const mode = upd.action === 'set_repeatable' ? 'repeatable' : 'once_per_stage';
          const saved = await upsertStageActivityRule({
            label: upd.label,
            categoria: upd.categoria,
            keywords: upd.keywords,
            mode,
            source: 'ai_learned',
            notes: upd.notes,
          });
          learnedRuleEvents.push({
            action: upd.action,
            ruleId: saved.rule.id,
            label: saved.rule.label,
            mode: saved.rule.mode,
            notes: saved.rule.notes,
          });
        }
      }

      const learnedKnowledgeEvents: AiLearnedKnowledgeEvent[] = [];
      if (canMutateRules && aiResult.knowledgeUpdates.length > 0) {
        for (const ku of aiResult.knowledgeUpdates) {
          const saved = await upsertCropKnowledgeItem({
            topic: ku.topic,
            title: ku.title,
            summary: ku.summary,
            keywords: ku.keywords,
            source: 'user_taught',
            confidence: ku.confidence || 'high',
            farmId: ku.farmId || null,
            farmName: ku.farmName || null,
            varietyName: ku.varietyName || null,
            stage: ku.stage || null,
          });
          learnedKnowledgeEvents.push({
            action: ku.action,
            itemId: saved.item.id,
            topic: saved.item.topic,
            title: saved.item.title,
            summary: saved.item.summary,
            farmName: saved.item.farmName,
          });
        }
      }

      const now = new Date().toISOString();
      await saveAiChatHistory(req.user!.uid, [
        ...history,
        { id: `q-${crypto.randomUUID().slice(0, 8)}`, role: 'user' as const, text: finalTranscript, createdAt: now },
        {
          id: `a-${crypto.randomUUID().slice(0, 8)}`,
          role: 'assistant' as const,
          text: aiResult.replyText,
          spokenSummary: aiResult.spokenSummary,
          createdAt: new Date(Date.now() + 1).toISOString(),
          mode: aiResult.mode,
          usedWebSearch: aiResult.usedWebSearch,
          webSources: aiResult.webSources,
          matchingRecords: aiResult.matchingRecords,
          learnedRuleEvents,
          learnedKnowledgeEvents,
          generatedArtifact: aiResult.generatedArtifact,
        },
      ]);

      return res.json({
        transcript: finalTranscript,
        parsed: {
          ...parsed,
          intent: parsed.intent,
          isComplete: false,
          confirmSaveRequested: false,
          missingFields: [],
          followUpQuestion: aiResult.spokenSummary || aiResult.replyText,
          summaryText: aiResult.generatedArtifact
            ? aiResult.generatedArtifact.title
            : aiResult.replyText,
          queryAnswerText: aiResult.replyText,
          querySpokenText: aiResult.spokenSummary || aiResult.replyText,
          queryMatches: aiResult.matchingRecords,
          generatedArtifact: aiResult.generatedArtifact,
        },
      });
    }

    if (parsed.intent === 'modificar_registro' && !parsed.confirmSaveRequested) {
      if (req.user!.role === 'visor') {
        return res.json({
          transcript: finalTranscript,
          parsed: {
            ...parsed,
            intent: 'modificar_registro',
            isComplete: false,
            confirmSaveRequested: false,
            missingFields: [],
            summaryText: 'Tu usuario tiene permiso de solo lectura (visor) y no puede modificar registros.',
            followUpQuestion: 'Tu usuario tiene permiso de solo lectura y no puede modificar registros.',
            modificationSpec: {
              status: 'not_found',
              targetType: null,
              targetId: null,
              fincaId: null,
              fincaNombre: null,
              recordLabel: 'Sin permisos de edición',
              instructionSummary: finalTranscript,
              patch: {},
              changes: [],
            },
          },
        });
      }
      const safeActiveFarmId =
        activeFarmId && activeFarmId !== 'all' && canAccessFarm(req.user!, String(activeFarmId))
          ? String(activeFarmId)
          : null;
      const scopedDataset = await getScopedAssistantDataset(req.user!);
      const plan = await resolveVoiceModificationPlan({
        instruction: finalTranscript,
        activeFarmId: safeActiveFarmId,
        todayIso,
        currentDraft: currentDraft || null,
        dataset: scopedDataset,
      });

      return res.json({
        transcript: finalTranscript,
        parsed: {
          ...parsed,
          intent: 'modificar_registro',
          fincaId: plan.spec.fincaId,
          fincaNombre: plan.spec.fincaNombre,
          isComplete: plan.isComplete,
          confirmSaveRequested: false,
          missingFields: [],
          summaryText: plan.summaryText,
          followUpQuestion: plan.followUpQuestion,
          modificationSpec: plan.spec,
        },
      });
    }

    res.json({ transcript: finalTranscript, parsed });
  } catch (err: any) {
    console.error('Voice parse error:', err);
    res.status(500).json({
      error: formatFriendlyAiError(err),
    });
  }
});

app.post('/api/ai/tts', requireAuth, async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.json({ audioBase64: null, mimeType: 'audio/wav' });
    }
    const audioBase64 = await synthesizeSpeechWav(text);
    res.json({ audioBase64, mimeType: 'audio/wav' });
  } catch {
    res.json({ audioBase64: null, mimeType: 'audio/wav' });
  }
});

app.post('/api/ai/invoice-ocr', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  try {
    const { imageBase64, mimeType } = req.body || {};
    if (!imageBase64) {
      return res.status(400).json({ error: 'No se proporcionó imagen de la factura.' });
    }
    const farms = await getFarmContextList(req.user!);
    const todayIso = new Date().toISOString().slice(0, 10);

    const extracted = await parseInvoicePhoto({
      imageBase64: String(imageBase64),
      mimeType: String(mimeType || 'image/jpeg'),
      farms,
      todayIso,
    });

    let possibleDuplicate = false;
    let duplicateReason: string | null = null;

    if (extracted.numeroFactura && extracted.proveedor) {
      const dup = await findOcrDuplicateExpense({
        numeroFactura: extracted.numeroFactura,
        proveedor: extracted.proveedor,
      });
      if (dup) {
        possibleDuplicate = true;
        duplicateReason = `Factura ${extracted.numeroFactura} ya registrada el ${dup.fecha} en ${dup.fincaNombre} por RD$${dup.importe}.`;
      }
    } else if (extracted.fecha && extracted.total > 0 && extracted.proveedor) {
      const dup = await findOcrDuplicateExpense({
        fecha: extracted.fecha,
        total: extracted.total,
        proveedor: extracted.proveedor,
      });
      if (dup) {
        possibleDuplicate = true;
        duplicateReason = `Comprobante con mismo proveedor, fecha (${dup.fecha}) y monto similar ya existe en ${dup.fincaNombre}.`;
      }
    }

    res.json({
      ...extracted,
      possibleDuplicate,
      duplicateReason,
    });
  } catch (err: any) {
    console.error('Invoice OCR error:', err);
    res.status(500).json({
      error: formatFriendlyAiError(err),
    });
  }
});

// =========================================================================
// CUSTOM PAYMENT RECEIPT FORMAT TEMPLATES (8.5x11 PDF & EXCEL)
// =========================================================================

app.get('/api/receipt-templates', requireAuth, async (_req, res) => {
  try {
    const data = await getReceiptTemplates();
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar plantillas de recibo.' });
  }
});

app.post(
  '/api/receipt-templates/extract-photo',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req, res) => {
    try {
      const { imageBase64, mimeType, templateNameHint } = req.body || {};
      if (!imageBase64) {
        return res.status(400).json({ error: 'Debes subir la foto del formato de recibo.' });
      }
      const extracted = await extractReceiptTemplateFromPhoto({
        imageBase64: String(imageBase64),
        mimeType: String(mimeType || 'image/jpeg'),
        templateNameHint: templateNameHint ? String(templateNameHint) : undefined,
      });
      res.json({ extracted });
    } catch (err: any) {
      console.error('Receipt template vision error:', err);
      res.status(500).json({
        error: formatFriendlyAiError(err),
      });
    }
  }
);

app.post(
  '/api/receipt-templates',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req, res) => {
    try {
      const b = req.body || {};
      if (!b.name || !String(b.name).trim()) {
        return res.status(400).json({ error: 'El nombre de la plantilla es obligatorio.' });
      }
      const saved = await upsertReceiptTemplate(b);
      res.status(201).json(saved);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Error al guardar plantilla de recibo.' });
    }
  }
);

app.post(
  '/api/receipt-templates/:id/default',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req, res) => {
    try {
      const data = await setDefaultReceiptTemplate(req.params.id);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Error al definir plantilla predeterminada.' });
    }
  }
);

app.delete(
  '/api/receipt-templates/:id',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req, res) => {
    try {
      const data = await deleteReceiptTemplate(req.params.id);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Error al eliminar plantilla.' });
    }
  }
);

app.get('/api/receipts', requireAuth, requireFullOperationsAccess, async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const receipts = await getIssuedReceipts(q);
    res.json({ receipts });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar recibos emitidos.' });
  }
});

app.get(
  '/api/receipts/by-number/:receiptNumber',
  requireAuth,
  requireFullOperationsAccess,
  async (req, res) => {
    try {
      const receipt = await getIssuedReceiptByNumber(req.params.receiptNumber);
      if (!receipt) {
        return res.status(404).json({
          error: `No se encontró ningún recibo con el número ${req.params.receiptNumber}.`,
        });
      }
      res.json({ receipt });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Error al consultar recibo.' });
    }
  }
);

app.post(
  '/api/receipts',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req: AuthedRequest, res) => {
    try {
      const { voucher, templateId, templateName } = req.body || {};
      if (!voucher || !Array.isArray(voucher.items) || voucher.items.length === 0) {
        return res.status(400).json({ error: 'El recibo debe incluir al menos una actividad.' });
      }
      const result = await issueOrUpdateReceipt({
        voucher,
        templateId: templateId || null,
        templateName: templateName || null,
        userUid: req.user!.uid,
        userName: req.user!.name || req.user!.email || 'Usuario',
      });
      broadcastChange('receipts');
      res.status(result.isNew ? 201 : 200).json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Error al emitir número único de recibo.' });
    }
  }
);

// =========================================================================
// AI INTERACTIVE Q&A ASSISTANT & LEARNED STAGE-FREQUENCY RULES
// =========================================================================

app.get('/api/ai/stage-rules', requireAuth, requireFullOperationsAccess, async (_req, res) => {
  try {
    const rules = await getStageActivityRules();
    res.json({ rules });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar reglas por etapa.' });
  }
});

app.post('/api/ai/stage-rules', requireAuth, requireWriteAccess, requireFullOperationsAccess, async (req, res) => {
  const b = req.body || {};
  if (!b.label || !String(b.label).trim()) {
    return res.status(400).json({ error: 'El nombre de la labor o compra es obligatorio.' });
  }
  try {
    const result = await upsertStageActivityRule({
      id: b.id ? String(b.id) : undefined,
      label: String(b.label),
      categoria: b.categoria ? String(b.categoria) : 'General',
      keywords: Array.isArray(b.keywords) ? b.keywords.map(String) : [],
      mode: b.mode === 'repeatable' ? 'repeatable' : 'once_per_stage',
      source: 'user_confirmed',
      notes: b.notes !== undefined ? String(b.notes) : '',
    });
    res.status(201).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar regla por etapa.' });
  }
});

app.put('/api/ai/stage-rules/:id', requireAuth, requireWriteAccess, requireFullOperationsAccess, async (req, res) => {
  const { id } = req.params;
  const b = req.body || {};
  try {
    const existingList = await getStageActivityRules();
    const existing = existingList.find((r) => r.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'Regla no encontrada.' });
    }
    const result = await upsertStageActivityRule({
      id,
      label: b.label !== undefined ? String(b.label) : existing.label,
      categoria: b.categoria !== undefined ? String(b.categoria) : existing.categoria,
      keywords: Array.isArray(b.keywords) ? b.keywords.map(String) : existing.keywords,
      mode:
        b.mode === 'repeatable'
          ? 'repeatable'
          : b.mode === 'once_per_stage'
          ? 'once_per_stage'
          : existing.mode,
      source: 'user_confirmed',
      notes: b.notes !== undefined ? String(b.notes) : existing.notes,
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al actualizar regla.' });
  }
});

app.delete('/api/ai/stage-rules/:id', requireAuth, requireWriteAccess, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  try {
    const rules = await archiveAndDeleteStageRule(req.params.id, req.user!);
    broadcastChange('recycle_bin');
    res.json({ rules });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar regla.' });
  }
});

// Crop Knowledge Memory ("Cerebro del Cultivo") endpoints
app.get('/api/ai/crop-knowledge', requireAuth, requireFullOperationsAccess, async (_req, res) => {
  try {
    const items = await getCropKnowledgeItems();
    res.json({ items });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar conocimiento del cultivo.' });
  }
});

app.post('/api/ai/crop-knowledge/sync', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  try {
    const items = await syncAutoCropKnowledgeFromDataset(req.user!);
    res.json({ items });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al sincronizar conocimiento del cultivo.' });
  }
});

app.post('/api/ai/crop-knowledge', requireAuth, requireWriteAccess, requireFullOperationsAccess, async (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  const summary = String(b.summary || '').trim();
  if (!title || !summary) {
    return res.status(400).json({ error: 'Título y descripción del conocimiento son obligatorios.' });
  }
  const validTopics: CropKnowledgeTopic[] = [
    'variedad_ciclo',
    'fertilizacion',
    'control_plagas',
    'preparacion_suelo',
    'riego_bomba',
    'cosecha_rendimiento',
    'manejo_general',
  ];
  const topic: CropKnowledgeTopic = validTopics.includes(b.topic) ? b.topic : 'manejo_general';
  try {
    const result = await upsertCropKnowledgeItem({
      id: b.id ? String(b.id) : undefined,
      topic,
      title,
      summary,
      keywords: Array.isArray(b.keywords) ? b.keywords.map(String) : [],
      source: b.source === 'auto_dataset' ? 'auto_dataset' : 'user_taught',
      confidence: b.confidence === 'medium' ? 'medium' : 'high',
      farmId: b.farmId ? String(b.farmId) : null,
      farmName: b.farmName ? String(b.farmName) : null,
      varietyName: b.varietyName ? String(b.varietyName) : null,
      stage: b.stage ? String(b.stage) : null,
      pinned: Boolean(b.pinned),
    });
    res.status(201).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar conocimiento del cultivo.' });
  }
});

app.delete('/api/ai/crop-knowledge/:id', requireAuth, requireWriteAccess, requireFullOperationsAccess, async (req, res) => {
  try {
    const items = await deleteCropKnowledgeItem(req.params.id);
    res.json({ items });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar conocimiento del cultivo.' });
  }
});

app.post('/api/ai/check-stage-duplicate', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const fincaId = String(b.fincaId || '').trim();
  if (!fincaId) {
    return res.json({ hasWarning: false, rule: null, questionPrompt: '', matches: [] });
  }
  if (!canAccessFarm(req.user!, fincaId)) {
    return res.status(403).json({ error: 'Sin acceso a esta finca.' });
  }
  try {
    const result = await findStageDuplicateMatches({
      fincaId,
      etapa: b.etapa ? String(b.etapa) : '',
      campo: b.campo ? String(b.campo) : '',
      categoria: b.categoria ? String(b.categoria) : '',
      actividad: b.actividad ? String(b.actividad) : '',
      descripcion: b.descripcion ? String(b.descripcion) : '',
      productoComercial: b.productoComercial ? String(b.productoComercial) : '',
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al verificar duplicados por etapa.' });
  }
});

// =========================================================================
// FINANCING INTEREST CONFIGURATION MODULE
// =========================================================================

app.get('/api/financing/config', requireAuth, requireFullOperationsAccess, async (_req, res) => {
  try {
    const config = await getFinancingConfig();
    res.json({ config });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar la configuración de financiamiento.' });
  }
});

app.put('/api/financing/config', requireAuth, requireWriteAccess, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  if (b.defaultRatePct !== undefined) {
    const rate = Number(b.defaultRatePct);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      return res.status(400).json({ error: 'La tasa de interés general debe estar entre 0% y 100%.' });
    }
  }
  try {
    const config = await saveFinancingConfig({
      enabled: b.enabled !== undefined ? Boolean(b.enabled) : undefined,
      defaultRatePct: b.defaultRatePct !== undefined ? Number(b.defaultRatePct) : undefined,
      farmSettings: b.farmSettings !== undefined ? b.farmSettings : undefined,
      categoryRules: b.categoryRules !== undefined ? b.categoryRules : undefined,
      expenseOverrides: b.expenseOverrides !== undefined ? b.expenseOverrides : undefined,
    });
    broadcastChange('financing');
    res.json({ config });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar la configuración de financiamiento.' });
  }
});

app.put(
  '/api/financing/expense-override/:expenseId',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req: AuthedRequest, res) => {
    const { expenseId } = req.params;
    const b = req.body || {};
    const mode = b.mode;
    if (mode !== 'inherit' && mode !== 'exempt' && mode !== 'custom_rate') {
      return res.status(400).json({ error: 'Modo de interés inválido para la partida.' });
    }
    if (mode === 'custom_rate') {
      const rate = Number(b.ratePct);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        return res.status(400).json({ error: 'El porcentaje personalizado debe estar entre 0% y 100%.' });
      }
    }
    try {
      const existing = await getExpenseById(expenseId);
      if (!existing) {
        return res.status(404).json({ error: 'Partida de gasto no encontrada.' });
      }
      if (!canAccessFarm(req.user!, existing.fincaId)) {
        return res.status(403).json({ error: 'Sin acceso a esta finca.' });
      }
      const config = await upsertFinancingExpenseOverride(expenseId, {
        mode,
        ratePct: mode === 'custom_rate' ? Number(b.ratePct) : null,
        reason: typeof b.reason === 'string' ? b.reason : '',
      });
      broadcastChange('financing');
      res.json({ config });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Error al actualizar interés de la partida.' });
    }
  }
);

app.get('/api/ai/chat-history', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  try {
    const messages = await getAiChatHistory(req.user!.uid);
    res.json({ messages });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar historial de consultas.' });
  }
});

app.delete('/api/ai/chat-history', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  try {
    await clearAiChatHistory(req.user!.uid);
    res.json({ ok: true, messages: [] });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al limpiar historial.' });
  }
});

app.post('/api/ai/ask', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  try {
    const {
      question,
      audioBase64,
      audioMimeType,
      fallbackTranscript,
      activeFarmId,
      mode,
      enableWebSearch,
    } = req.body || {};
    let cleanQuestion = String(question || '').trim();

    if (audioBase64 && !cleanQuestion) {
      const farmsHintList = await getFarmContextList(req.user!);
      const askHint = farmsHintList
        .flatMap((f) => [f.nombre, ...(f.campos || []).map((c) => c.nombre)])
        .filter(Boolean)
        .slice(0, 30)
        .join(', ');
      const transcribed = await transcribeAudioBuffer(
        String(audioBase64),
        String(audioMimeType || 'audio/webm'),
        askHint
      );
      if (transcribed) cleanQuestion = transcribed;
    }

    if (!cleanQuestion && fallbackTranscript) {
      cleanQuestion = String(fallbackTranscript).trim();
    }

    if (!cleanQuestion) {
      return res.status(400).json({ error: 'Escribe o dicta una pregunta para la IA.' });
    }

    const safeActiveFarmId =
      activeFarmId && activeFarmId !== 'all' && canAccessFarm(req.user!, String(activeFarmId))
        ? String(activeFarmId)
        : null;

    const requestedMode: AiReasoningMode =
      mode === 'farm_only' || mode === 'gemini_free' ? mode : 'hybrid';

    const [dataset, stageRules, history, syncedKnowledge, issuedReceipts] = await Promise.all([
      getScopedAssistantDataset(req.user!),
      getStageActivityRules(),
      getAiChatHistory(req.user!.uid),
      syncAutoCropKnowledgeFromDataset(req.user!),
      getIssuedReceipts(),
    ]);

    const canMutateRules = req.user!.role !== 'visor';
    const aiResult = await askFarmAiAssistant({
      question: cleanQuestion,
      activeFarmId: safeActiveFarmId,
      canMutateRules,
      mode: requestedMode,
      enableWebSearch: Boolean(enableWebSearch),
      dataset,
      stageRules,
      cropKnowledge: syncedKnowledge,
      issuedReceipts,
      history,
    });

    let updatedRules = stageRules;
    const learnedRuleEvents: {
      action: 'set_once_per_stage' | 'set_repeatable';
      ruleId: string;
      label: string;
      mode: 'once_per_stage' | 'repeatable';
      notes?: string;
    }[] = [];

    if (canMutateRules && aiResult.ruleUpdates.length > 0) {
      for (const upd of aiResult.ruleUpdates) {
        const ruleMode = upd.action === 'set_repeatable' ? 'repeatable' : 'once_per_stage';
        const saved = await upsertStageActivityRule({
          label: upd.label,
          categoria: upd.categoria,
          keywords: upd.keywords,
          mode: ruleMode,
          source: 'ai_learned',
          notes: upd.notes,
        });
        updatedRules = saved.rules;
        learnedRuleEvents.push({
          action: upd.action,
          ruleId: saved.rule.id,
          label: saved.rule.label,
          mode: saved.rule.mode,
          notes: saved.rule.notes,
        });
      }
    }

    let updatedKnowledge = syncedKnowledge;
    const learnedKnowledgeEvents: AiLearnedKnowledgeEvent[] = [];
    if (canMutateRules && aiResult.knowledgeUpdates.length > 0) {
      for (const ku of aiResult.knowledgeUpdates) {
        const saved = await upsertCropKnowledgeItem({
          topic: ku.topic,
          title: ku.title,
          summary: ku.summary,
          keywords: ku.keywords,
          source: 'user_taught',
          confidence: ku.confidence || 'high',
          farmId: ku.farmId || null,
          farmName: ku.farmName || null,
          varietyName: ku.varietyName || null,
          stage: ku.stage || null,
        });
        updatedKnowledge = saved.items;
        learnedKnowledgeEvents.push({
          action: ku.action,
          itemId: saved.item.id,
          topic: saved.item.topic,
          title: saved.item.title,
          summary: saved.item.summary,
          farmName: saved.item.farmName,
        });
      }
    }

    const now = new Date().toISOString();
    const userMessage = {
      id: `q-${crypto.randomUUID().slice(0, 8)}`,
      role: 'user' as const,
      text: cleanQuestion,
      createdAt: now,
      mode: requestedMode,
    };
    const assistantMessage = {
      id: `a-${crypto.randomUUID().slice(0, 8)}`,
      role: 'assistant' as const,
      text: aiResult.replyText,
      spokenSummary: aiResult.spokenSummary,
      createdAt: new Date(Date.now() + 1).toISOString(),
      mode: aiResult.mode,
      usedWebSearch: aiResult.usedWebSearch,
      webSources: aiResult.webSources,
      matchingRecords: aiResult.matchingRecords,
      learnedRuleEvents,
      learnedKnowledgeEvents,
      generatedArtifact: aiResult.generatedArtifact,
    };

    await saveAiChatHistory(req.user!.uid, [...history, userMessage, assistantMessage]);

    res.json({
      transcript: cleanQuestion,
      assistantMessage,
      stageRules: updatedRules,
      cropKnowledge: updatedKnowledge,
    });
  } catch (err: any) {
    console.error('AI Ask error:', err);
    res.status(500).json({ error: formatFriendlyAiError(err) });
  }
});

// =========================================================================
// WEATHER PREDICTOR & RAIN ALERTS (Google Weather API / Open-Meteo + Cloud SQL)
// =========================================================================

app.get('/api/weather/config', requireAuth, (_req, res) => {
  res.json({ mapsApiKey: getMapsServerApiKey() });
});

app.get('/api/weather/geocode', requireAuth, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    return res.json({ results: [] });
  }
  try {
    const results = await geocodeLocationQuery(q);
    res.json({ results });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al buscar ubicación.' });
  }
});

app.get('/api/weather/notifications', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const farms = (await listFarms()).filter((f) => canAccessFarm(user, f.id));
    const allowedIds = new Set(farms.map((f) => f.id));
    const [notifications, settings] = await Promise.all([
      listWeatherNotifications(allowedIds),
      getWeatherAlertSettings(),
    ]);
    res.json({ notifications, settings });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar alertas climáticas.' });
  }
});

app.post('/api/weather/notifications/read', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const targetId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    if (targetId) {
      const row = await getWeatherNotificationById(targetId);
      if (row && !canAccessFarm(user, row.fincaId)) {
        return res.status(403).json({ error: 'Sin acceso a esta notificación.' });
      }
      await markWeatherNotificationsReadById(targetId);
    } else {
      const farms = (await listFarms()).filter((f) => canAccessFarm(user, f.id));
      await markWeatherNotificationsReadByFarms(farms.map((f) => f.id));
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al marcar notificaciones.' });
  }
});

app.delete('/api/weather/notifications/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const targetId = String(req.params.id || '').trim();
    const row = await getWeatherNotificationById(targetId);
    if (!row) {
      return res.status(404).json({ error: 'Notificación no encontrada.' });
    }
    if (!canAccessFarm(user, row.fincaId)) {
      return res.status(403).json({ error: 'Sin acceso a esta notificación.' });
    }
    await archiveAndDeleteWeatherNotification(targetId, user);
    broadcastChange('weather');
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar la notificación.' });
  }
});

app.put('/api/weather/settings', requireAuth, requireFullOperationsAccess, async (req, res) => {
  try {
    const settings = await updateWeatherAlertSettings(req.body || {});
    res.json({ settings });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al guardar configuración climática.' });
  }
});

app.post('/api/weather/test-alert', requireAuth, requireFullOperationsAccess, async (req: AuthedRequest, res) => {
  const fincaId = String(req.body?.fincaId || '').trim();
  const scenarioRaw = String(req.body?.scenario || 'raining_now').trim();
  const scenario: WeatherAlertType =
    scenarioRaw === 'high_rain_today' || scenarioRaw === 'advance_2_days'
      ? scenarioRaw
      : 'raining_now';

  if (!fincaId) {
    return res.status(400).json({ error: 'Selecciona una finca para probar la notificación.' });
  }
  if (!canAccessFarm(req.user!, fincaId)) {
    return res.status(403).json({ error: 'Sin acceso a esta finca.' });
  }
  try {
    const farm = await getFarmById(fincaId);
    if (!farm) {
      return res.status(404).json({ error: 'Finca no encontrada.' });
    }

    const notification = await createTestWeatherNotification(
      {
        id: farm.id,
        nombre: farm.nombre || 'Campo Principal',
        latitud: farm.latitud ?? null,
        longitud: farm.longitud ?? null,
      },
      scenario
    );
    broadcastChange('weather');
    res.status(201).json({ notification });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al generar notificación de prueba.' });
  }
});

app.get('/api/weather/farm/:id', requireAuth, async (req: AuthedRequest, res) => {
  const { id } = req.params;
  if (!canAccessFarm(req.user!, id)) {
    return res.status(403).json({ error: 'Sin acceso a esta finca.' });
  }
  try {
    const farm = await getFarmById(id);
    if (!farm) {
      return res.status(404).json({ error: 'Finca no encontrada.' });
    }
    if (!isValidCoordinates(farm.latitud, farm.longitud)) {
      return res.status(400).json({
        error: 'Esta finca aún no tiene coordenadas (latitud/longitud) configuradas.',
      });
    }

    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const result = await getFarmWeatherAndEvaluateAlerts(
      {
        id: farm.id,
        nombre: farm.nombre || 'Campo',
        etapaActual: farm.etapaActual || '',
        latitud: Number(farm.latitud),
        longitud: Number(farm.longitud),
      },
      { forceRefresh, persistAlerts: true }
    );
    if (result.newNotifications.length > 0) {
      broadcastChange('weather');
    }
    res.json(result);
  } catch (err: any) {
    res.status(502).json({
      error: err?.message || 'No se pudo consultar el pronóstico climático para esta finca.',
    });
  }
});

app.post('/api/weather/check-all', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const forceRefresh = Boolean(req.body?.forceRefresh);
    const allFarms = (await listFarms()).filter((f) => canAccessFarm(user, f.id));
    const allowedIds = new Set(allFarms.map((f) => f.id));
    const positionedFarms = allFarms.filter((f) => isValidCoordinates(f.latitud, f.longitud));

    const reports = [];
    const newNotifications: WeatherAlertMessage[] = [];
    let quotaExceeded = false;

    for (let idx = 0; idx < positionedFarms.length; idx++) {
      const f = positionedFarms[idx];
      const displayName = f.nombre && String(f.nombre).trim() ? f.nombre : `Campo ${idx + 1}`;
      try {
        const result = await getFarmWeatherAndEvaluateAlerts(
          {
            id: f.id,
            nombre: displayName,
            etapaActual: f.etapaActual || '',
            latitud: Number(f.latitud),
            longitud: Number(f.longitud),
          },
          { forceRefresh, persistAlerts: true }
        );
        if (result.report.quotaExceeded) quotaExceeded = true;
        reports.push(result.report);
        newNotifications.push(...result.newNotifications);
      } catch (err) {
        console.error(`Weather check failed for farm ${f.id}:`, err);
      }
    }

    if (newNotifications.length > 0) {
      broadcastChange('weather');
    }

    const [notifications, settings] = await Promise.all([
      listWeatherNotifications(allowedIds),
      getWeatherAlertSettings(),
    ]);

    res.json({
      reports,
      newNotifications,
      notifications,
      settings,
      quotaExceeded,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al verificar clima.' });
  }
});

// =========================================================================
// SCHEDULED ACTIVITY REMINDERS & PUSH NOTIFICATIONS
// =========================================================================

app.get('/api/reminders', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const evalRes = await evaluateDueActivityReminders();
    const farms = (await listFarms()).filter((f) => canAccessFarm(user, f.id));
    const allowedIds = new Set(farms.map((f) => f.id));
    const [reminders, notifications] = await Promise.all([
      listActivityReminders(allowedIds),
      listReminderNotifications(allowedIds),
    ]);
    const newNotifications = evalRes.triggeredNotifications.filter(
      (n) => !n.fincaId || n.fincaId === 'all' || allowedIds.has(n.fincaId)
    );
    if (evalRes.triggeredNotifications.length > 0) {
      const first = evalRes.triggeredNotifications[0];
      broadcastChange('reminders', {
        eventKind: 'activity_reminder',
        fincaId: first.fincaId,
        fincaNombre: first.fincaNombre,
        title: first.title,
        preview: first.message,
      });
    }
    res.json({ reminders, notifications, newNotifications });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar recordatorios.' });
  }
});

app.post('/api/reminders/check', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const evalRes = await evaluateDueActivityReminders();
    const farms = (await listFarms()).filter((f) => canAccessFarm(user, f.id));
    const allowedIds = new Set(farms.map((f) => f.id));
    const [reminders, notifications] = await Promise.all([
      listActivityReminders(allowedIds),
      listReminderNotifications(allowedIds),
    ]);
    const triggeredNotifications = evalRes.triggeredNotifications.filter(
      (n) => !n.fincaId || n.fincaId === 'all' || allowedIds.has(n.fincaId)
    );
    if (evalRes.triggeredNotifications.length > 0) {
      const first = evalRes.triggeredNotifications[0];
      broadcastChange('reminders', {
        eventKind: 'activity_reminder',
        fincaId: first.fincaId,
        fincaNombre: first.fincaNombre,
        title: first.title,
        preview: first.message,
      });
    }
    res.json({ reminders, notifications, triggeredNotifications });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al evaluar recordatorios.' });
  }
});

app.post(
  '/api/reminders',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req: AuthedRequest, res) => {
    try {
      const body = req.body || {};
      const fincaId = String(body.fincaId || '').trim() || 'all';
      if (fincaId !== 'all' && !canAccessFarm(req.user!, fincaId)) {
        return res.status(403).json({ error: 'Sin acceso a esta finca.' });
      }
      if (!String(body.titulo || '').trim()) {
        return res.status(400).json({ error: 'Indica el título o actividad a recordar.' });
      }
      const created = await createActivityReminder(
        {
          fincaId,
          fincaNombre: body.fincaNombre,
          campo: body.campo,
          titulo: body.titulo,
          tipoActividad: body.tipoActividad,
          producto: body.producto,
          notas: body.notas,
          scheduleMode: body.scheduleMode || 'fecha_exacta',
          baseSowingDate: body.baseSowingDate,
          offsetFromSowingValue: body.offsetFromSowingValue,
          offsetFromSowingUnit: body.offsetFromSowingUnit,
          exactDateStr: body.exactDateStr,
          preferredTime: body.preferredTime,
          intervalValue: body.intervalValue,
          intervalUnit: body.intervalUnit,
          explicitTargetAt: body.explicitTargetAt,
          advanceNoticeEnabled: Boolean(body.advanceNoticeEnabled),
          advanceNoticeValue: body.advanceNoticeValue,
          advanceNoticeUnit: body.advanceNoticeUnit,
          repeatFrequency: body.repeatFrequency,
          repeatInterval: body.repeatInterval,
        },
        req.user!
      );

      if (created.generatedNotifications.length > 0) {
        const first = created.generatedNotifications[0];
        broadcastChange('reminders', {
          eventKind: 'activity_reminder',
          senderUid: req.user!.uid,
          fincaId: first.fincaId,
          fincaNombre: first.fincaNombre,
          title: first.title,
          preview: first.message,
        });
      } else {
        broadcastChange('reminders');
      }
      res.status(201).json(created);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'No se pudo programar el recordatorio.' });
    }
  }
);

app.put(
  '/api/reminders/:id',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req: AuthedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const existingList = await listActivityReminders();
      const current = existingList.find((r) => r.id === id);
      if (!current) {
        return res.status(404).json({ error: 'Recordatorio no encontrado.' });
      }
      if (current.fincaId && current.fincaId !== 'all' && !canAccessFarm(req.user!, current.fincaId)) {
        return res.status(403).json({ error: 'Sin acceso a este recordatorio.' });
      }
      const updated = await updateActivityReminder(id, req.body || {});
      broadcastChange('reminders');
      res.json({ reminder: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Error al actualizar recordatorio.' });
    }
  }
);

app.post(
  '/api/reminders/:id/complete',
  requireAuth,
  requireWriteAccess,
  async (req: AuthedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const existingList = await listActivityReminders();
      const current = existingList.find((r) => r.id === id);
      if (!current) {
        return res.status(404).json({ error: 'Recordatorio no encontrado.' });
      }
      if (current.fincaId && current.fincaId !== 'all' && !canAccessFarm(req.user!, current.fincaId)) {
        return res.status(403).json({ error: 'Sin acceso a este recordatorio.' });
      }
      const reminder = await completeActivityReminder(id);
      broadcastChange('reminders');
      res.json({ reminder });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'No se pudo completar el recordatorio.' });
    }
  }
);

app.post(
  '/api/reminders/:id/snooze',
  requireAuth,
  requireWriteAccess,
  async (req: AuthedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const existingList = await listActivityReminders();
      const current = existingList.find((r) => r.id === id);
      if (!current) {
        return res.status(404).json({ error: 'Recordatorio no encontrado.' });
      }
      if (current.fincaId && current.fincaId !== 'all' && !canAccessFarm(req.user!, current.fincaId)) {
        return res.status(403).json({ error: 'Sin acceso a este recordatorio.' });
      }
      const value = Math.max(1, Number(req.body?.value) || 15);
      const unit = req.body?.unit || 'minutos';
      const reminder = await snoozeActivityReminder(id, value, unit);
      broadcastChange('reminders');
      res.json({ reminder });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'No se pudo posponer el recordatorio.' });
    }
  }
);

app.post(
  '/api/reminders/:id/test',
  requireAuth,
  requireWriteAccess,
  async (req: AuthedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const result = await triggerTestReminderNotification(id);
      if (!result) {
        return res.status(404).json({ error: 'Recordatorio no encontrado.' });
      }
      broadcastChange('reminders', {
        eventKind: 'activity_reminder',
        fincaId: result.notification.fincaId,
        fincaNombre: result.notification.fincaNombre,
        title: result.notification.title,
        preview: result.notification.message,
      });
      res.status(201).json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Error al probar recordatorio.' });
    }
  }
);

app.delete(
  '/api/reminders/:id',
  requireAuth,
  requireWriteAccess,
  requireFullOperationsAccess,
  async (req: AuthedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const existingList = await listActivityReminders();
      const current = existingList.find((r) => r.id === id);
      if (!current) {
        return res.status(404).json({ error: 'Recordatorio no encontrado.' });
      }
      if (current.fincaId && current.fincaId !== 'all' && !canAccessFarm(req.user!, current.fincaId)) {
        return res.status(403).json({ error: 'Sin acceso a este recordatorio.' });
      }
      await deleteActivityReminder(id);
      broadcastChange('reminders');
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'No se pudo eliminar el recordatorio.' });
    }
  }
);

app.post('/api/reminders/notifications/read', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const targetId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const farms = (await listFarms()).filter((f) => canAccessFarm(user, f.id));
    const allowedIds = new Set(farms.map((f) => f.id));
    await markReminderNotificationsRead(targetId || undefined, allowedIds);
    broadcastChange('reminders');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al marcar avisos leídos.' });
  }
});

app.delete('/api/reminders/notifications/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const ok = await deleteReminderNotification(id);
    if (!ok) {
      return res.status(404).json({ error: 'Aviso no encontrado.' });
    }
    broadcastChange('reminders');
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al eliminar el aviso.' });
  }
});

// =========================================================================
// RECYCLE BIN ("Papelera de Reciclaje")
// =========================================================================

app.get('/api/recycle-bin', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const entityType =
      typeof req.query.entityType === 'string' ? req.query.entityType.trim() : undefined;
    const items = await listRecycleBinItemsForUser(req.user!, entityType);
    res.json({ items });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Error al cargar la papelera.' });
  }
});

app.post('/api/recycle-bin/:id/restore', requireAuth, requireWriteAccess, async (req: AuthedRequest, res) => {
  const id = String(req.params.id || '').trim();
  if (!id) {
    return res.status(400).json({ error: 'ID inválido.' });
  }
  try {
    const result = await restoreRecycleBinItem(id, req.user!);
    for (const ent of result.broadcastEntities) {
      broadcastChange(ent);
    }
    res.json({ ok: true, ...result });
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    res.status(code).json({ error: err?.message || 'No se pudo restaurar el elemento.' });
  }
});

app.delete('/api/recycle-bin/:id', requireAuth, requireWriteAccess, async (req: AuthedRequest, res) => {
  const id = String(req.params.id || '').trim();
  if (!id) {
    return res.status(400).json({ error: 'ID inválido.' });
  }
  try {
    const deleted = await permanentlyDeleteRecycleBinItem(id, req.user!);
    if (!deleted) {
      return res.status(404).json({ error: 'Elemento no encontrado en la papelera.' });
    }
    broadcastChange('recycle_bin');
    res.json({ ok: true });
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    res.status(code).json({ error: err?.message || 'No se pudo eliminar definitivamente.' });
  }
});

app.delete('/api/recycle-bin', requireAuth, requireWriteAccess, async (req: AuthedRequest, res) => {
  try {
    const entityType =
      typeof req.query.entityType === 'string' ? req.query.entityType.trim() : undefined;
    const deletedCount = await emptyRecycleBinForUser(req.user!, entityType);
    broadcastChange('recycle_bin');
    res.json({ ok: true, deletedCount });
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    res.status(code).json({ error: err?.message || 'No se pudo vaciar la papelera.' });
  }
});

// =========================================================================
// HEALTHCHECK & VITE DEV / STATIC PRODUCTION SERVING
// =========================================================================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

async function startServer() {
  const httpServer = http.createServer(app);
  let viteServer: { close: () => Promise<void>; middlewares: express.RequestHandler } | null = null;
  let shuttingDown = false;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : true,
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    vitePromise
      .then((vite) => {
        viteServer = vite;
      })
      .catch((err) => {
        console.error('Failed to initialize Vite dev middleware:', err);
        if (!shuttingDown) {
          process.exit(1);
        }
      });

    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const reminderPollTimer = setInterval(async () => {
    if (shuttingDown) return;
    try {
      const res = await evaluateDueActivityReminders();
      if (res.triggeredNotifications.length > 0) {
        const first = res.triggeredNotifications[0];
        broadcastChange('reminders', {
          eventKind: 'activity_reminder',
          fincaId: first.fincaId,
          fincaNombre: first.fincaNombre,
          title: first.title,
          preview: first.message,
        });
      }
    } catch {
      // non-blocking background reminder tick
    }
  }, 20_000);
  reminderPollTimer.unref();

  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(reminderPollTimer);

    for (const client of sseClients.values()) {
      try {
        client.res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();

    const finish = () => {
      process.exit(0);
    };

    const forceTimer = setTimeout(finish, 1000);
    forceTimer.unref();

    Promise.resolve(viteServer ? viteServer.close().catch(() => {}) : undefined).finally(
      () => {
        httpServer.close(() => {
          clearTimeout(forceTimer);
          finish();
        });
        httpServer.closeAllConnections?.();
      }
    );
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(PORT, '0.0.0.0', () => {
      httpServer.off('error', reject);
      console.log(`AgroArroz server running on http://0.0.0.0:${PORT}`);
      resolve();
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start AgroArroz server:', err);
  process.exit(1);
});
