import {
  ActivityReminder,
  ActivityReminderNotification,
  ActivityReminderStatus,
  AgroDataset,
  AiAskResponse,
  AiAssistantChatMessage,
  AiReasoningMode,
  ApplicationRecord,
  AutoBackupStatus,
  CropKnowledgeItem,
  CropKnowledgeTopic,
  DailyLogInterpretItem,
  DailyLogInterpretResult,
  DailyLogMessage,
  DailyLogRecord,
  EncargadoInviteRecord,
  ExcelBackupFileMeta,
  ExcelBackupScheduleConfig,
  ExcelBackupScheduleFrequency,
  Expense,
  Farm,
  FarmWeatherReport,
  FinancingConfig,
  FinancingOverrideMode,
  GasoilRecord,
  InvitePreviewInfo,
  InvoiceOcrResult,
  IssuedReceiptRecord,
  ProductionRecord,
  PublicOriginStatus,
  PumpFuelAlertRecord,
  PumpFuelAuditSummary,
  PumpSessionRecord,
  PumpTankEventType,
  PumpTankLogRecord,
  ReceiptFormatTemplate,
  ReceiptVoucherData,
  RecycleBinItem,
  ReminderActivityType,
  ReminderRepeatFrequency,
  ReminderScheduleMode,
  ReminderTimeUnit,
  RiceVariety,
  SettlementItem,
  StageActivityRule,
  StageDuplicateCheckResult,
  StageDuplicateMatch,
  StageRuleMode,
  UserAccount,
  VoiceParsedDraft,
  WeatherAlertMessage,
  WeatherAlertSettings,
  WeatherAlertType,
} from '../types/agro';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'AgroArroz',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error HTTP ${res.status}`) as Error & {
      status?: number;
      duplicate?: boolean;
      duplicateType?: 'invoice' | 'stage_once' | string;
      stageRule?: StageActivityRule | null;
      existingMatches?: StageDuplicateMatch[];
      existingRecord?: unknown;
    };
    err.status = res.status;
    err.duplicate = Boolean(data.duplicate);
    err.duplicateType = data.duplicateType;
    err.stageRule = data.stageRule || null;
    err.existingMatches = Array.isArray(data.existingMatches) ? data.existingMatches : undefined;
    err.existingRecord = data.existingRecord;
    throw err;
  }
  return data as T;
}

export const api = {
  authStatus: () => apiRequest<{ initialized: boolean }>('/api/auth/status'),
  bootstrapAdmin: (payload: { name: string; email: string; password: string }) =>
    apiRequest<{ token: string; user: UserAccount }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    apiRequest<{ token: string; user: UserAccount }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  encargadoLogin: (payload: { identifier: string; password: string }) =>
    apiRequest<{ token: string; user: UserAccount }>('/api/auth/encargado-login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () =>
    apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => apiRequest<{ user: UserAccount; sessionToken?: string }>('/api/auth/me'),

  getDataset: () => apiRequest<AgroDataset>('/api/dataset'),

  createFarm: (farm: Partial<Farm>) =>
    apiRequest<{ farm: Farm }>('/api/farms', {
      method: 'POST',
      body: JSON.stringify(farm),
    }),
  updateFarm: (id: string, farm: Partial<Farm>) =>
    apiRequest<{ farm: Farm }>(`/api/farms/${id}`, {
      method: 'PUT',
      body: JSON.stringify(farm),
    }),
  deleteFarm: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/farms/${id}`, { method: 'DELETE' }),
  moveFarmAsPlot: (id: string, targetFarmId: string, plotName?: string) =>
    apiRequest<{ farm: Farm }>(`/api/farms/${id}/move-to-farm`, {
      method: 'POST',
      body: JSON.stringify({ targetFarmId, plotName }),
    }),

  createVariety: (variety: { nombre: string; cicloDias: number; notas?: string }) =>
    apiRequest<{ variety: RiceVariety }>('/api/varieties', {
      method: 'POST',
      body: JSON.stringify(variety),
    }),
  updateVariety: (
    id: string,
    variety: { nombre?: string; cicloDias?: number; notas?: string }
  ) =>
    apiRequest<{ variety: RiceVariety }>(`/api/varieties/${id}`, {
      method: 'PUT',
      body: JSON.stringify(variety),
    }),
  deleteVariety: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/varieties/${id}`, { method: 'DELETE' }),

  createExpense: (
    expense: Partial<Expense> & {
      confirmDuplicate?: boolean;
      skipStageCheck?: boolean;
      learnRepeatable?: boolean;
      stageRuleId?: string;
      stageRuleLabel?: string;
      financingOverride?: {
        mode: FinancingOverrideMode;
        ratePct?: number | null;
        reason?: string;
      };
    }
  ) =>
    apiRequest<{ expense: Expense }>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(expense),
    }),
  createExpensesBatch: (items: Partial<Expense>[]) =>
    apiRequest<{ expenses: Expense[]; count: number }>('/api/expenses/batch', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  updateExpense: (
    id: string,
    expense: Partial<Expense> & {
      confirmDuplicate?: boolean;
      skipStageCheck?: boolean;
      learnRepeatable?: boolean;
      stageRuleId?: string;
      stageRuleLabel?: string;
      financingOverride?: {
        mode: FinancingOverrideMode;
        ratePct?: number | null;
        reason?: string;
      };
    }
  ) =>
    apiRequest<{ expense: Expense }>(`/api/expenses/${id}`, {
      method: 'PUT',
      body: JSON.stringify(expense),
    }),
  deleteExpense: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/expenses/${id}`, { method: 'DELETE' }),

  getFinancingConfig: () =>
    apiRequest<{ config: FinancingConfig }>('/api/financing/config'),
  updateFinancingConfig: (config: Partial<FinancingConfig>) =>
    apiRequest<{ config: FinancingConfig }>('/api/financing/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    }),
  updateFinancingExpenseOverride: (
    expenseId: string,
    payload: {
      mode: FinancingOverrideMode;
      ratePct?: number | null;
      reason?: string;
    }
  ) =>
    apiRequest<{ config: FinancingConfig }>(
      `/api/financing/expense-override/${encodeURIComponent(expenseId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  createApplication: (
    app: Partial<ApplicationRecord> & {
      actividad?: string;
      confirmDuplicate?: boolean;
      skipStageCheck?: boolean;
      learnRepeatable?: boolean;
      stageRuleId?: string;
      stageRuleLabel?: string;
    }
  ) =>
    apiRequest<{ application: ApplicationRecord }>('/api/applications', {
      method: 'POST',
      body: JSON.stringify(app),
    }),
  updateApplication: (
    id: string,
    app: Partial<ApplicationRecord> & {
      actividad?: string;
      confirmDuplicate?: boolean;
      skipStageCheck?: boolean;
      learnRepeatable?: boolean;
      stageRuleId?: string;
      stageRuleLabel?: string;
    }
  ) =>
    apiRequest<{ application: ApplicationRecord }>(`/api/applications/${id}`, {
      method: 'PUT',
      body: JSON.stringify(app),
    }),
  deleteApplication: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/applications/${id}`, { method: 'DELETE' }),

  createGasoil: (record: Partial<GasoilRecord>) =>
    apiRequest<{ record: GasoilRecord }>('/api/gasoil', {
      method: 'POST',
      body: JSON.stringify(record),
    }),
  updateGasoil: (id: string, record: Partial<GasoilRecord>) =>
    apiRequest<{ record: GasoilRecord }>(`/api/gasoil/${id}`, {
      method: 'PUT',
      body: JSON.stringify(record),
    }),
  deleteGasoil: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/gasoil/${id}`, { method: 'DELETE' }),

  createProduction: (record: Partial<ProductionRecord>) =>
    apiRequest<{ production: ProductionRecord }>('/api/production', {
      method: 'POST',
      body: JSON.stringify(record),
    }),
  updateProduction: (id: string, record: Partial<ProductionRecord>) =>
    apiRequest<{ production: ProductionRecord }>(`/api/production/${id}`, {
      method: 'PUT',
      body: JSON.stringify(record),
    }),
  deleteProduction: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/production/${id}`, { method: 'DELETE' }),

  createSettlementItem: (item: Partial<SettlementItem>) =>
    apiRequest<{ item: SettlementItem }>('/api/settlement', {
      method: 'POST',
      body: JSON.stringify(item),
    }),
  updateSettlementItem: (id: string, item: Partial<SettlementItem>) =>
    apiRequest<{ item: SettlementItem }>(`/api/settlement/${id}`, {
      method: 'PUT',
      body: JSON.stringify(item),
    }),
  deleteSettlementItem: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/settlement/${id}`, { method: 'DELETE' }),

  listUsers: () => apiRequest<{ users: UserAccount[] }>('/api/users'),
  createUser: (payload: {
    name: string;
    email: string;
    password?: string;
    role: string;
    assignedFarmIds: string[];
    hasPumpAccess?: boolean;
  }) =>
    apiRequest<{ user: UserAccount }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    id: string,
    payload: {
      role?: string;
      assignedFarmIds?: string[];
      hasPumpAccess?: boolean;
      active?: boolean;
    }
  ) =>
    apiRequest<{ ok: boolean }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  validateInvite: (token: string) =>
    apiRequest<InvitePreviewInfo>(
      `/api/invites/validate/${encodeURIComponent(token)}`
    ),
  acceptInvite: (token: string, displayName?: string) =>
    apiRequest<{ user: UserAccount }>('/api/invites/accept', {
      method: 'POST',
      body: JSON.stringify({ token, displayName: displayName || '' }),
    }),
  acceptInviteCredentials: (payload: {
    token: string;
    displayName: string;
    identifier: string;
    password: string;
  }) =>
    apiRequest<{ token: string; user: UserAccount }>(
      '/api/invites/accept-credentials',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  listInvites: () =>
    apiRequest<{ invites: EncargadoInviteRecord[] }>('/api/invites'),
  createInvite: (payload: {
    label?: string;
    assignedFarmIds: string[];
    hasPumpAccess: boolean;
    maxUses: number;
    expiresInDays: number | null;
  }) =>
    apiRequest<{ invite: EncargadoInviteRecord }>('/api/invites', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeInvite: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/invites/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getPublicOriginStatus: () =>
    apiRequest<PublicOriginStatus>('/api/invites/public-status'),
  setPublicOrigin: (originUrl: string) =>
    apiRequest<{ customOrigin: string; reachable: boolean; status: number | null }>(
      '/api/invites/public-origin',
      {
        method: 'PUT',
        body: JSON.stringify({ originUrl }),
      }
    ),

  exportBackup: () => apiRequest<Record<string, unknown>>('/api/backup/export'),
  restoreBackup: (payload: Record<string, unknown>) =>
    apiRequest<{ ok: boolean }>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAutoBackupStatus: () =>
    apiRequest<AutoBackupStatus>('/api/backup/auto-status'),
  downloadAutoBackup: (fileName?: string) =>
    apiRequest<Record<string, unknown>>(
      fileName
        ? `/api/backup/auto-download?fileName=${encodeURIComponent(fileName)}`
        : '/api/backup/auto-download'
    ),
  restoreAutoBackup: (fileName?: string) =>
    apiRequest<{ ok: boolean }>('/api/backup/auto-restore', {
      method: 'POST',
      body: JSON.stringify({ fileName }),
    }),
  createBackupCheckpoint: () =>
    apiRequest<AutoBackupStatus>('/api/backup/auto-checkpoint', {
      method: 'POST',
    }),

  getExcelBackupStatus: () =>
    apiRequest<ExcelBackupScheduleConfig>('/api/backup/excel/status'),
  updateExcelBackupSchedule: (payload: {
    frequency: ExcelBackupScheduleFrequency;
    hour?: number;
    retentionCount?: number;
  }) =>
    apiRequest<ExcelBackupScheduleConfig>('/api/backup/excel/schedule', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  createServerExcelBackup: () =>
    apiRequest<{ file: ExcelBackupFileMeta; status: ExcelBackupScheduleConfig }>(
      '/api/backup/excel/create',
      { method: 'POST' }
    ),
  downloadServerExcelBackup: async (fileName: string): Promise<ArrayBuffer> => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'AgroArroz',
    };
    if (memoryAuthToken) {
      headers.Authorization = `Bearer ${memoryAuthToken}`;
    }
    const res = await fetch(
      `/api/backup/excel/download/${encodeURIComponent(fileName)}`,
      { headers, credentials: 'include' }
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Error HTTP ${res.status}`);
    }
    return res.arrayBuffer();
  },

  loadDemoData: () =>
    apiRequest<{ ok: boolean }>('/api/system/load-demo', {
      method: 'POST',
    }),

  parseVoice: (payload: {
    audioBase64?: string;
    audioMimeType?: string;
    transcriptText?: string;
    fallbackTranscript?: string;
    currentDraft?: VoiceParsedDraft | null;
    askExpenseCategoryMode?: 'smart' | 'always';
    activeFarmId?: string | null;
    activeFarmName?: string | null;
  }) =>
    apiRequest<{ transcript: string; parsed: VoiceParsedDraft }>(
      '/api/ai/voice-parse',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  textToSpeech: (text: string) =>
    apiRequest<{ audioBase64: string | null; mimeType: string }>('/api/ai/tts', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  parseInvoiceOcr: (payload: { imageBase64: string; mimeType: string }) =>
    apiRequest<InvoiceOcrResult>('/api/ai/invoice-ocr', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listStageRules: () =>
    apiRequest<{ rules: StageActivityRule[] }>('/api/ai/stage-rules'),

  upsertStageRule: (payload: {
    id?: string;
    label: string;
    categoria?: string;
    keywords?: string[];
    mode: StageRuleMode;
    notes?: string;
  }) =>
    apiRequest<{ rule: StageActivityRule; rules: StageActivityRule[] }>(
      '/api/ai/stage-rules',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  updateStageRule: (
    id: string,
    payload: Partial<Pick<StageActivityRule, 'label' | 'categoria' | 'keywords' | 'mode' | 'notes'>>
  ) =>
    apiRequest<{ rule: StageActivityRule; rules: StageActivityRule[] }>(
      `/api/ai/stage-rules/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  deleteStageRule: (id: string) =>
    apiRequest<{ rules: StageActivityRule[] }>(
      `/api/ai/stage-rules/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  checkStageDuplicate: (payload: {
    fincaId: string;
    etapa?: string;
    campo?: string;
    categoria?: string;
    actividad?: string;
    descripcion?: string;
    productoComercial?: string;
  }) =>
    apiRequest<StageDuplicateCheckResult>('/api/ai/check-stage-duplicate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAiChatHistory: () =>
    apiRequest<{ messages: AiAssistantChatMessage[] }>('/api/ai/chat-history'),

  clearAiChatHistory: () =>
    apiRequest<{ ok: boolean; messages: AiAssistantChatMessage[] }>(
      '/api/ai/chat-history',
      { method: 'DELETE' }
    ),

  askFarmAi: (payload: {
    question?: string;
    audioBase64?: string;
    audioMimeType?: string;
    fallbackTranscript?: string;
    activeFarmId?: string | null;
    mode?: AiReasoningMode;
    enableWebSearch?: boolean;
  }) =>
    apiRequest<AiAskResponse>('/api/ai/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listCropKnowledge: () =>
    apiRequest<{ items: CropKnowledgeItem[] }>('/api/ai/crop-knowledge'),

  syncCropKnowledge: () =>
    apiRequest<{ items: CropKnowledgeItem[] }>('/api/ai/crop-knowledge/sync', {
      method: 'POST',
    }),

  upsertCropKnowledge: (payload: {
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
  }) =>
    apiRequest<{ item: CropKnowledgeItem; items: CropKnowledgeItem[] }>(
      '/api/ai/crop-knowledge',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  deleteCropKnowledge: (id: string) =>
    apiRequest<{ items: CropKnowledgeItem[] }>(
      `/api/ai/crop-knowledge/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  listReceiptTemplates: () =>
    apiRequest<{ templates: ReceiptFormatTemplate[]; defaultTemplateId: string }>(
      '/api/receipt-templates'
    ),

  extractReceiptTemplateFromPhoto: (payload: {
    imageBase64: string;
    mimeType: string;
    templateNameHint?: string;
  }) =>
    apiRequest<{
      extracted: Omit<
        ReceiptFormatTemplate,
        'id' | 'isBuiltIn' | 'isDefault' | 'createdAt' | 'updatedAt'
      >;
    }>('/api/receipt-templates/extract-photo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveReceiptTemplate: (
    payload: Partial<ReceiptFormatTemplate> & { setAsDefault?: boolean }
  ) =>
    apiRequest<{
      template: ReceiptFormatTemplate;
      templates: ReceiptFormatTemplate[];
      defaultTemplateId: string;
    }>('/api/receipt-templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setDefaultReceiptTemplate: (id: string) =>
    apiRequest<{ templates: ReceiptFormatTemplate[]; defaultTemplateId: string }>(
      `/api/receipt-templates/${encodeURIComponent(id)}/default`,
      { method: 'POST' }
    ),

  deleteReceiptTemplate: (id: string) =>
    apiRequest<{ templates: ReceiptFormatTemplate[]; defaultTemplateId: string }>(
      `/api/receipt-templates/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  listIssuedReceipts: (q?: string) =>
    apiRequest<{ receipts: IssuedReceiptRecord[] }>(
      q && q.trim()
        ? `/api/receipts?q=${encodeURIComponent(q.trim())}`
        : '/api/receipts'
    ),

  getIssuedReceiptByNumber: (receiptNumber: string) =>
    apiRequest<{ receipt: IssuedReceiptRecord }>(
      `/api/receipts/by-number/${encodeURIComponent(receiptNumber)}`
    ),

  issueReceipt: (payload: {
    voucher: ReceiptVoucherData;
    templateId?: string | null;
    templateName?: string | null;
  }) =>
    apiRequest<{ receipt: IssuedReceiptRecord; isNew: boolean }>('/api/receipts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getWeatherConfig: () =>
    apiRequest<{ mapsApiKey: string }>('/api/weather/config'),

  geocodeLocation: (query: string) =>
    apiRequest<{
      results: {
        name: string;
        region: string;
        country: string;
        latitud: number;
        longitud: number;
      }[];
    }>(`/api/weather/geocode?q=${encodeURIComponent(query)}`),

  getFarmWeather: (farmId: string, forceRefresh = false) =>
    apiRequest<{
      report: FarmWeatherReport;
      newNotifications: WeatherAlertMessage[];
    }>(`/api/weather/farm/${encodeURIComponent(farmId)}${forceRefresh ? '?refresh=1' : ''}`),

  checkAllWeatherAlerts: (forceRefresh = false) =>
    apiRequest<{
      reports: FarmWeatherReport[];
      newNotifications: WeatherAlertMessage[];
      notifications: WeatherAlertMessage[];
      settings: WeatherAlertSettings;
      quotaExceeded?: boolean;
    }>('/api/weather/check-all', {
      method: 'POST',
      body: JSON.stringify({ forceRefresh }),
    }),

  getWeatherNotifications: () =>
    apiRequest<{
      notifications: WeatherAlertMessage[];
      settings: WeatherAlertSettings;
    }>('/api/weather/notifications'),

  markWeatherNotificationsRead: (id?: string) =>
    apiRequest<{ ok: boolean }>('/api/weather/notifications/read', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : { all: true }),
    }),

  deleteWeatherNotification: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/weather/notifications/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  updateWeatherSettings: (payload: Partial<WeatherAlertSettings>) =>
    apiRequest<{ settings: WeatherAlertSettings }>('/api/weather/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  sendTestWeatherAlert: (fincaId: string, scenario: WeatherAlertType) =>
    apiRequest<{ notification: WeatherAlertMessage }>('/api/weather/test-alert', {
      method: 'POST',
      body: JSON.stringify({ fincaId, scenario }),
    }),

  listDailyLogs: (fincaId?: string) =>
    apiRequest<{ logs: DailyLogRecord[] }>(
      fincaId && fincaId !== 'all'
        ? `/api/daily-logs?fincaId=${encodeURIComponent(fincaId)}`
        : '/api/daily-logs'
    ),
  createDailyLog: (payload: {
    fincaId: string;
    fecha: string;
    campo?: string;
    etapa?: string;
    categoriaActividad?: string;
    tituloActividad: string;
    mensaje: string;
    novedades?: string;
  }) =>
    apiRequest<{ log: DailyLogRecord }>('/api/daily-logs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addDailyLogMessage: (logId: string, message: string) =>
    apiRequest<{ message: DailyLogMessage }>(
      `/api/daily-logs/${encodeURIComponent(logId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ message }),
      }
    ),
  markDailyLogRead: (logId: string) =>
    apiRequest<{ log: DailyLogRecord }>(
      `/api/daily-logs/${encodeURIComponent(logId)}/read`,
      { method: 'POST' }
    ),
  interpretDailyLog: (logId: string, contextInstruction?: string) =>
    apiRequest<DailyLogInterpretResult>(
      `/api/daily-logs/${encodeURIComponent(logId)}/interpret`,
      {
        method: 'POST',
        body: JSON.stringify({ contextInstruction: contextInstruction || '' }),
      }
    ),
  commitDailyLogActivities: (
    logId: string,
    items: Partial<DailyLogInterpretItem>[]
  ) =>
    apiRequest<{ log: DailyLogRecord | null; createdExpenses: Expense[] }>(
      `/api/daily-logs/${encodeURIComponent(logId)}/commit-activities`,
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      }
    ),
  deleteDailyLog: (logId: string) =>
    apiRequest<{ ok: boolean }>(`/api/daily-logs/${encodeURIComponent(logId)}`, {
      method: 'DELETE',
    }),

  listPumpSessions: (fincaId?: string) =>
    apiRequest<{ sessions: PumpSessionRecord[] }>(
      fincaId && fincaId !== 'all'
        ? `/api/pump-sessions?fincaId=${encodeURIComponent(fincaId)}`
        : '/api/pump-sessions'
    ),
  startPumpSession: (payload: {
    fincaId: string;
    campo?: string;
    notaEncendido?: string;
  }) =>
    apiRequest<{ session: PumpSessionRecord }>('/api/pump-sessions/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  stopPumpSession: (id: string, notaApagado?: string) =>
    apiRequest<{ session: PumpSessionRecord }>(
      `/api/pump-sessions/${encodeURIComponent(id)}/stop`,
      {
        method: 'POST',
        body: JSON.stringify({ notaApagado: notaApagado || '' }),
      }
    ),
  linkPumpSessionGasoil: (
    id: string,
    payload: {
      galonesConsumidos?: number;
      precioPorGalon: number;
      equipo?: string;
      actividad?: string;
      descontableEncargado?: boolean;
      observaciones?: string;
    }
  ) =>
    apiRequest<{ session: PumpSessionRecord; gasoilId: string }>(
      `/api/pump-sessions/${encodeURIComponent(id)}/link-gasoil`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  deletePumpSession: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/pump-sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getPumpFuelAudit: () =>
    apiRequest<{
      audits: PumpFuelAuditSummary[];
      alerts: PumpFuelAlertRecord[];
    }>('/api/pump-fuel-audit'),
  markPumpFuelAlertsRead: (id?: string) =>
    apiRequest<{ ok: boolean }>('/api/pump-fuel-alerts/read', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : { all: true }),
    }),
  deletePumpFuelAlert: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/pump-fuel-alerts/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  resetPumpFuelAuditCycle: (fincaId: string) =>
    apiRequest<{
      audits: PumpFuelAuditSummary[];
      alerts: PumpFuelAlertRecord[];
    }>(`/api/pump-fuel-audit/${encodeURIComponent(fincaId)}/reset`, {
      method: 'POST',
    }),

  listPumpTankLogs: (fincaId?: string) =>
    apiRequest<{ logs: PumpTankLogRecord[] }>(
      fincaId && fincaId !== 'all'
        ? `/api/pump-tanks?fincaId=${encodeURIComponent(fincaId)}`
        : '/api/pump-tanks'
    ),
  createPumpTankLog: (payload: {
    fincaId: string;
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
  }) =>
    apiRequest<{ log: PumpTankLogRecord }>('/api/pump-tanks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePumpTankLog: (
    id: string,
    payload: Partial<{
      eventType: PumpTankEventType;
      fecha: string;
      fechaFin: string | null;
      encargadoName: string;
      pumpBrand: string;
      gallons: number;
      hoursWorked: number;
      expectedRateGph: number;
      etapaCosecha: string;
      notas: string;
    }>
  ) =>
    apiRequest<{ log: PumpTankLogRecord }>(`/api/pump-tanks/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deletePumpTankLog: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/pump-tanks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listRecycleBin: (entityType?: string) =>
    apiRequest<{ items: RecycleBinItem[] }>(
      entityType && entityType !== 'all'
        ? `/api/recycle-bin?entityType=${encodeURIComponent(entityType)}`
        : '/api/recycle-bin'
    ),
  restoreRecycleBinItem: (id: string) =>
    apiRequest<{
      ok: boolean;
      entityType: string;
      broadcastEntities: string[];
      message: string;
    }>(`/api/recycle-bin/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    }),
  deleteRecycleBinItemPermanent: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/recycle-bin/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  emptyRecycleBin: (entityType?: string) =>
    apiRequest<{ ok: boolean; deletedCount: number }>(
      entityType && entityType !== 'all'
        ? `/api/recycle-bin?entityType=${encodeURIComponent(entityType)}`
        : '/api/recycle-bin',
      { method: 'DELETE' }
    ),

  listReminders: () =>
    apiRequest<{
      reminders: ActivityReminder[];
      notifications: ActivityReminderNotification[];
      newNotifications: ActivityReminderNotification[];
    }>('/api/reminders'),

  checkDueReminders: () =>
    apiRequest<{
      reminders: ActivityReminder[];
      notifications: ActivityReminderNotification[];
      triggeredNotifications: ActivityReminderNotification[];
    }>('/api/reminders/check', { method: 'POST' }),

  createReminder: (payload: {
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
  }) =>
    apiRequest<{
      reminder: ActivityReminder;
      generatedNotifications: ActivityReminderNotification[];
    }>('/api/reminders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateReminder: (
    id: string,
    payload: Partial<{
      fincaId: string;
      fincaNombre: string;
      campo: string;
      titulo: string;
      tipoActividad: ReminderActivityType;
      producto: string;
      notas: string;
      scheduleMode: ReminderScheduleMode;
      baseSowingDate: string;
      offsetFromSowingValue: number;
      offsetFromSowingUnit: ReminderTimeUnit;
      exactDateStr: string;
      preferredTime: string;
      intervalValue: number;
      intervalUnit: ReminderTimeUnit;
      explicitTargetAt: string | null;
      advanceNoticeEnabled: boolean;
      advanceNoticeValue: number;
      advanceNoticeUnit: ReminderTimeUnit;
      repeatFrequency: ReminderRepeatFrequency;
      repeatInterval: number;
      status: ActivityReminderStatus;
      rescheduleCycle: boolean;
    }>
  ) =>
    apiRequest<{ reminder: ActivityReminder }>(
      `/api/reminders/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  completeReminder: (id: string) =>
    apiRequest<{ reminder: ActivityReminder }>(
      `/api/reminders/${encodeURIComponent(id)}/complete`,
      { method: 'POST' }
    ),

  snoozeReminder: (id: string, value: number, unit: ReminderTimeUnit) =>
    apiRequest<{ reminder: ActivityReminder }>(
      `/api/reminders/${encodeURIComponent(id)}/snooze`,
      {
        method: 'POST',
        body: JSON.stringify({ value, unit }),
      }
    ),

  testReminder: (id: string) =>
    apiRequest<{
      reminder: ActivityReminder;
      notification: ActivityReminderNotification;
    }>(`/api/reminders/${encodeURIComponent(id)}/test`, { method: 'POST' }),

  deleteReminder: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/reminders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  markReminderNotificationsRead: (id?: string) =>
    apiRequest<{ ok: boolean }>('/api/reminders/notifications/read', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : {}),
    }),

  deleteReminderNotification: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/reminders/notifications/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
};
