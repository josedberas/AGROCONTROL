export type UserRole = 'admin' | 'encargado' | 'encargado_bitacora' | 'visor';

export interface UserAccount {
  id: string;
  uid?: string;
  name: string;
  email: string;
  username?: string | null;
  role: UserRole;
  assignedFarmIds: string[];
  hasPumpAccess?: boolean;
  active: boolean;
  createdAt: string;
}

export interface FarmPlot {
  id: string;
  nombre: string;
  areaTareas: number;
  variedad: string;
  etapa: string;
}

export interface Farm {
  id: string;
  nombre: string;
  propietario: string;
  encargado: string;
  direccion: string;
  telefono: string;
  areaTotalTareas: number;
  campos: FarmPlot[];
  variedades: string[];
  etapaActual: string;
  fechaSiembra: string;
  fechaEstCosecha: string;
  porcentajeEncargado: number;
  usesPump?: boolean;
  pumpGallonsPerHour?: number;
  pumpAuditResetAt?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  notas: string;
  createdAt: string;
}

export interface RiceVariety {
  id: string;
  nombre: string;
  cicloDias: number;
  notas: string;
  createdAt: string;
}

export const EXPENSE_CATEGORIES = [
  'Agroquímicos',
  'Fertilizantes',
  'Aplicaciones',
  'Preparación de terreno',
  'Limpieza manual',
  'Agua',
  'Arrendamiento',
  'Cosecha',
  'Semillas',
  'Gasoil',
  'Financiamiento',
  'Otros gastos',
] as const;

export type ExpenseCategory = string;

export type RecordSourceMethod = 'manual' | 'voz' | 'factura';

export interface Expense {
  id: string;
  fecha: string;
  fincaId: string;
  fincaNombre: string;
  campo: string;
  etapa: string;
  variedad: string;
  actividad: string;
  categoria: ExpenseCategory;
  descripcion: string;
  proveedor: string;
  cantidad: number;
  unidad: string;
  precioUnitario: number;
  importe: number;
  numeroFactura: string;
  observaciones: string;
  sourceMethod: RecordSourceMethod;
  receiptImageData?: string | null;
  applicationId?: string | null;
  gasoilId?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ApplicationRecord {
  id: string;
  fecha: string;
  fincaId: string;
  fincaNombre: string;
  campo: string;
  etapa: string;
  variedad: string;
  productoComercial: string;
  ingredienteActivo: string;
  categoriaProducto: string;
  dosis: number;
  unidadDosis: string;
  cantidadProducto: number;
  unidadProducto: string;
  precioUnitarioProducto: number;
  costoProducto: number;
  areaTratada: number;
  volumenAgua: number;
  equipoUtilizado: string;
  tarifaServicioPorTarea: number;
  costoServicio: number;
  costoTotal: number;
  observaciones: string;
  sourceMethod: RecordSourceMethod;
  productExpenseId?: string | null;
  serviceExpenseId?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface GasoilRecord {
  id: string;
  fecha: string;
  fincaId: string;
  fincaNombre: string;
  campo: string;
  etapa: string;
  equipo: string;
  horometroInicial: number;
  horometroFinal: number;
  horasTrabajadas: number;
  galonesConsumidos: number;
  precioPorGalon: number;
  costoTotal: number;
  consumoPorHora: number;
  areaTareas: number;
  costoPorTarea: number;
  actividad: string;
  descontableEncargado: boolean;
  observaciones: string;
  sourceMethod: RecordSourceMethod;
  expenseId?: string | null;
  settlementItemId?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ProductionRecord {
  id: string;
  fincaId: string;
  fincaNombre: string;
  campo: string;
  etapa: string;
  variedad: string;
  fechaCosecha: string;
  areaCosechada: number;
  quintalesProducidos: number;
  precioPorQuintal: number;
  ingresoBruto: number;
  entregasFactoria: number;
  montoRecuperado: number;
  clienteFactoria: string;
  numeroConduce: string;
  observaciones: string;
  createdBy: string;
  createdAt: string;
}

export type SettlementItemType =
  | 'avance'
  | 'combustible'
  | 'insumo'
  | 'otro_descuento';

export interface SettlementItem {
  id: string;
  fecha: string;
  fincaId: string;
  fincaNombre: string;
  etapa: string;
  tipo: SettlementItemType;
  descripcion: string;
  monto: number;
  referenciaId?: string | null;
  observaciones: string;
  createdBy: string;
  createdAt: string;
}

export interface DashboardFilters {
  fincaId: string;
  etapa: string;
  variedad: string;
  campo: string;
  fechaInicio: string;
  fechaFin: string;
}

export interface ExpenseDrilldownFilter {
  label: string;
  categories: string[];
  excludeCategories?: string[];
  activity?: string;
  expenseId?: string;
  fincaId?: string;
  campo?: string;
  etapa?: string;
  variedad?: string;
  fechaInicio?: string;
  fechaFin?: string;
  sourceChartAmount?: number;
  calculatedInterestAmount?: number;
  fromDashboardTotal?: boolean;
  strictCampo?: boolean;
  searchQuery?: string;
}

export interface ProductionDrilldownFilter {
  label: string;
  fincaId?: string;
  campo?: string;
  etapa?: string;
  variedad?: string;
  fechaInicio?: string;
  fechaFin?: string;
  onlyReceivable?: boolean;
  sourceAmount?: number;
}

export interface GasoilDrilldownFilter {
  label: string;
  fincaId?: string;
  campo?: string;
  etapa?: string;
  fechaInicio?: string;
  fechaFin?: string;
  sourceAmount?: number;
}

export interface SettlementDrilldownFilter {
  label: string;
  fincaId?: string;
  tipo?: SettlementItemType | 'all';
  etapa?: string;
}

export type FinancingOverrideMode = 'inherit' | 'exempt' | 'custom_rate';

export interface FinancingCategoryRule {
  exempt: boolean;
  ratePct: number | null;
  updatedAt?: string;
}

export interface FinancingExpenseOverride {
  mode: FinancingOverrideMode;
  ratePct: number | null;
  reason?: string;
  updatedAt?: string;
}

export interface FinancingFarmSetting {
  enabled?: boolean | null;
  ratePct?: number | null;
  notes?: string;
}

export interface FinancingConfig {
  enabled: boolean;
  defaultRatePct: number;
  farmSettings: Record<string, FinancingFarmSetting>;
  categoryRules: Record<string, FinancingCategoryRule>;
  expenseOverrides: Record<string, FinancingExpenseOverride>;
  updatedAt: string;
}

export type FinancingRuleSource =
  | 'disabled'
  | 'manual_financing'
  | 'expense_exempt'
  | 'expense_custom'
  | 'category_exempt'
  | 'category_custom'
  | 'farm_default'
  | 'global_default';

export interface ExpenseInterestResolution {
  enabledForFarm: boolean;
  ratePct: number;
  interestAmount: number;
  ruleSource: FinancingRuleSource;
  ruleLabel: string;
  overrideReason?: string;
}

export interface AgroDataset {
  farms: Farm[];
  expenses: Expense[];
  applications: ApplicationRecord[];
  gasoil: GasoilRecord[];
  production: ProductionRecord[];
  settlementItems: SettlementItem[];
  varietiesCatalog?: RiceVariety[];
  financingConfig?: FinancingConfig;
}

export interface VoiceBatchExpenseItem {
  tempId: string;
  fincaId: string | null;
  fincaNombre: string | null;
  campo: string | null;
  etapa: string | null;
  fecha: string;
  categoriaGasto: ExpenseCategory | null;
  actividad: string | null;
  descripcion: string;
  cantidadProducto: number | null;
  unidadProducto: string | null;
  precioUnitarioProducto: number | null;
  needsCategoryChoice?: boolean;
  suggestedCategories?: ExpenseCategory[];
  observaciones?: string | null;
}

export type VoiceNavigationMenuKey =
  | 'inicio'
  | 'gastos'
  | 'ingresos'
  | 'parcelas'
  | 'bitacora'
  | 'reloj_bomba'
  | 'clima'
  | 'notificaciones'
  | 'reportes'
  | 'consultas_ia'
  | 'papelera'
  | 'configuracion';

export interface VoiceNavigationTarget {
  menu: VoiceNavigationMenuKey;
  subTab?: string | null;
  fincaId?: string | null;
  fincaNombre?: string | null;
  scopeMode?: 'farm' | 'general_all' | 'keep';
  label?: string | null;
  closeVoiceModal?: boolean;
}

export interface VoiceModificationChange {
  fieldKey: string;
  fieldLabel: string;
  oldValue: string;
  newValue: string;
}

export interface VoiceModificationCandidate {
  id: string;
  targetType:
    | 'expense'
    | 'application'
    | 'gasoil'
    | 'production'
    | 'farm'
    | 'farm_plot';
  label: string;
  fecha: string;
  fincaId: string;
  fincaNombre: string;
  campo?: string;
  monto?: number;
}

export interface VoiceModificationSpec {
  status: 'ready' | 'ambiguous' | 'not_found';
  targetType:
    | 'expense'
    | 'application'
    | 'gasoil'
    | 'production'
    | 'farm'
    | 'farm_plot'
    | null;
  targetId: string | null;
  plotId?: string | null;
  fincaId: string | null;
  fincaNombre: string | null;
  recordLabel: string;
  instructionSummary: string;
  patch: Record<string, unknown>;
  changes: VoiceModificationChange[];
  candidates?: VoiceModificationCandidate[];
}

export interface VoiceParsedDraft {
  intent:
    | 'crear_finca'
    | 'actualizar_finca'
    | 'agregar_variedad'
    | 'aplicacion'
    | 'gasto'
    | 'multi_gasto'
    | 'gasoil'
    | 'produccion'
    | 'adelanto'
    | 'cambiar_finca'
    | 'ver_resumen_general'
    | 'consulta_datos'
    | 'generar_contenido'
    | 'generar_recibo'
    | 'navegar_app'
    | 'modificar_registro';
  fincaNombre: string | null;
  fincaId: string | null;
  propietario?: string | null;
  encargado?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  areaTotalTareas?: number | null;
  variedadesList?: string[];
  cicloDias?: number | null;
  fechaSiembra?: string | null;
  fechaEstCosecha?: string | null;
  porcentajeEncargado?: number | null;
  campo: string | null;
  camposList?: {
    nombre: string;
    areaTareas: number;
    variedad?: string | null;
    etapa?: string | null;
  }[];
  etapa: string | null;
  variedad: string | null;
  fecha: string;
  productoComercial: string | null;
  categoriaProducto: string | null;
  categoriaGasto: ExpenseCategory | null;
  actividad?: string | null;
  cantidadProducto: number | null;
  unidadProducto: string | null;
  precioUnitarioProducto: number | null;
  tarifaServicioPorTarea: number | null;
  costoServicioTotal: number | null;
  areaTratada: number | null;
  equipo: string | null;
  galonesConsumidos: number | null;
  precioPorGalon: number | null;
  horometroInicial: number | null;
  horometroFinal: number | null;
  quintalesProducidos: number | null;
  precioPorQuintal: number | null;
  descripcion: string | null;
  proveedor: string | null;
  observaciones: string | null;
  modalidadAplicacion?: string | null;
  tipoTerreno?: string | null;
  quiereRecibo?: boolean;
  missingFields: string[];
  followUpQuestion: string | null;
  summaryText: string;
  isComplete: boolean;
  confirmSaveRequested?: boolean;
  needsCategoryChoice?: boolean;
  suggestedCategories?: ExpenseCategory[];
  multiItems?: VoiceBatchExpenseItem[];
  queryAnswerText?: string;
  querySpokenText?: string;
  queryMatches?: AiAssistantMatchItem[];
  generatedArtifact?: AiGeneratedArtifact | null;
  receiptVoucher?: ReceiptVoucherData | null;
  navigationTarget?: VoiceNavigationTarget | null;
  modificationSpec?: VoiceModificationSpec | null;
}

export interface AutoBackupSnapshotMeta {
  fileName: string;
  updatedAt: string;
  farmsCount: number;
  expensesCount: number;
  applicationsCount: number;
  gasoilCount: number;
  productionCount: number;
  sizeBytes: number;
}

export interface AutoBackupStatus {
  enabled: boolean;
  latest: AutoBackupSnapshotMeta | null;
  history: AutoBackupSnapshotMeta[];
}

export type ExcelBackupScheduleFrequency = 'disabled' | 'daily' | 'weekly';

export interface ExcelBackupFileMeta {
  fileName: string;
  createdAt: string;
  sizeBytes: number;
  trigger: 'manual' | 'auto_daily' | 'auto_weekly';
  farmsCount?: number;
  recordsCount?: number;
}

export interface ExcelBackupScheduleConfig {
  frequency: ExcelBackupScheduleFrequency;
  hour: number;
  retentionCount: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  history: ExcelBackupFileMeta[];
}

export interface InvoiceOcrLineItem {
  descripcion: string;
  actividad?: string;
  categoria: ExpenseCategory;
  cantidad: number;
  unidad: string;
  precioUnitario: number;
  subtotal: number;
  needsReview: boolean;
}

export interface InvoiceOcrResult {
  proveedor: string;
  fecha: string;
  numeroFactura: string;
  fincaSugerida: string;
  items: InvoiceOcrLineItem[];
  subtotal: number;
  impuestos: number;
  total: number;
  uncertainFields: string[];
  observaciones: string;
  possibleDuplicate: boolean;
  duplicateReason: string | null;
}

export type WeatherAlertType = 'raining_now' | 'high_rain_today' | 'advance_2_days';
export type WeatherAlertSeverity = 'critical' | 'warning' | 'info';

export interface WeatherHourlyPoint {
  timeIso: string;
  hourLabel: string;
  dayLabel: string;
  hoursAhead: number;
  temperatureC: number;
  rainProbabilityPct: number;
  precipitationMm: number;
  windKmh: number;
  humidityPct: number;
  conditionLabel: string;
  isRaining: boolean;
}

export interface WeatherDailyPoint {
  dateIso: string;
  dayLabel: string;
  shortDateLabel: string;
  daysAhead: number;
  tempMinC: number;
  tempMaxC: number;
  rainProbabilityMaxPct: number;
  precipitationSumMm: number;
  windMaxKmh: number;
  conditionLabel: string;
  willRain: boolean;
}

export interface FarmWeatherReport {
  farmId: string;
  farmName: string;
  latitud: number;
  longitud: number;
  source: 'google_weather' | 'open_meteo';
  timeZone: string;
  updatedAt: string;
  current: {
    temperatureC: number;
    feelsLikeC: number;
    humidityPct: number;
    windKmh: number;
    cloudCoverPct: number;
    precipitationMm: number;
    rainProbabilityPct: number;
    conditionLabel: string;
    isDaytime: boolean;
    isRainingNow: boolean;
  };
  alerts: {
    isRainingNow: boolean;
    hasHighRainToday: boolean;
    peakTodayProbPct: number;
    todayRainMm: number;
    hasAdvance2DayAlert: boolean;
    day2DateIso: string | null;
    day2Label: string | null;
    day2ProbPct: number;
    day2RainMm: number;
    tomorrowProbPct: number;
    tomorrowRainMm: number;
    overallRisk: 'lloviendo' | 'alto' | 'precaucion_48h' | 'estable';
  };
  agronomicRecommendations: string[];
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
  quotaExceeded?: boolean;
}

export interface WeatherAlertMessage {
  id: string;
  fincaId: string;
  fincaNombre: string;
  alertType: WeatherAlertType;
  severity: WeatherAlertSeverity;
  title: string;
  message: string;
  targetDate: string;
  rainProbability: number;
  precipitationMm: number;
  latitud: number | null;
  longitud: number | null;
  isRead: boolean;
  isTest?: boolean;
  createdAt: string;
}

export interface WeatherAlertSettings {
  highRainProbThreshold: number;
  advanceDays: number;
  whatsappPhone: string;
  emailRecipient: string;
  browserNotificationsEnabled: boolean;
  updatedAt: string;
}

export interface DailyLogMessage {
  id: string;
  logId: string;
  fincaId: string;
  senderUid: string;
  senderName: string;
  senderRole: UserRole;
  message: string;
  isReadByAdmin: boolean;
  isReadByField: boolean;
  createdAt: string;
}

export interface DailyLogConvertedItem {
  expenseId: string;
  actividad: string;
  categoria: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  precioUnitario: number;
  importe: number;
  fecha: string;
}

export interface DailyLogInterpretItem {
  tempId: string;
  included: boolean;
  actividad: string;
  categoria: ExpenseCategory;
  descripcion: string;
  cantidad: number;
  unidad: string;
  precioUnitario: number;
  importe: number;
  campo: string;
  etapa: string;
  fecha: string;
  observaciones: string;
  needsReview: boolean;
  reason?: string;
}

export interface DailyLogInterpretResult {
  assistantSummary: string;
  questionsToConfirm: string[];
  items: DailyLogInterpretItem[];
}

export interface DailyLogRecord {
  id: string;
  fecha: string;
  fincaId: string;
  fincaNombre: string;
  campo: string;
  etapa: string;
  categoriaActividad: string;
  tituloActividad: string;
  mensaje: string;
  novedades: string;
  authorUid: string;
  authorName: string;
  authorEmail: string;
  authorRole: UserRole;
  isRead: boolean;
  readBy?: string | null;
  readAt?: string | null;
  convertedAt?: string | null;
  convertedBy?: string | null;
  convertedSummary?: DailyLogConvertedItem[];
  createdAt: string;
  updatedAt: string;
  messages: DailyLogMessage[];
}

export interface PumpSessionRecord {
  id: string;
  fincaId: string;
  fincaNombre: string;
  campo: string;
  operatorUid: string;
  operatorName: string;
  status: 'running' | 'completed';
  startedAt: string;
  stoppedAt?: string | null;
  hoursWorked: number;
  gallonsPerHour: number;
  estimatedGallons: number;
  notaEncendido: string;
  notaApagado: string;
  gasoilRecordId?: string | null;
  createdAt: string;
}

export type PumpFuelAlertType =
  | 'underperforming'
  | 'overperforming'
  | 'missing_clock'
  | 'missing_gasoil';

export interface PumpFuelAlertRecord {
  id: string;
  fincaId: string;
  fincaNombre: string;
  alertType: PumpFuelAlertType;
  severity: 'critical' | 'warning';
  title: string;
  message: string;
  registeredGallons: number;
  pumpHours: number;
  expectedHours: number;
  expectedGallons: number;
  diffHours: number;
  diffGallons: number;
  deviationPct: number;
  isRead: boolean;
  createdAt: string;
}

export interface PumpFuelAuditSummary {
  fincaId: string;
  fincaNombre: string;
  gallonsPerHour: number;
  hoursPerGallon: number;
  tank55ExpectedHours: number;
  auditResetAt: string | null;
  registeredGallons: number;
  pumpHours: number;
  expectedHoursFromGallons: number;
  expectedGallonsFromHours: number;
  diffHours: number;
  diffGallons: number;
  deviationPct: number;
  status: 'ok' | 'underperforming' | 'overperforming' | 'pending_hours' | 'missing_gasoil';
  statusLabel: string;
  statusDetail: string;
}

export type PumpTankEventType = 'recarga' | 'tanque_gastado';

export type PumpTankYieldVerdict = 'rindio' | 'no_rindio' | 'en_curso';

export interface PumpTankLogRecord {
  id: string;
  fincaId: string;
  fincaNombre: string;
  fecha: string;
  fechaFin: string;
  eventType: PumpTankEventType;
  pumpBrand: string;
  encargadoName: string;
  gallons: number;
  hoursWorked: number;
  expectedRateGph: number;
  expectedHours: number;
  actualRateGph: number;
  efficiencyPct: number;
  yieldVerdict: PumpTankYieldVerdict;
  diffHours: number;
  diffGallons: number;
  etapaCosecha: string;
  notas: string;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
}

export interface EncargadoInviteRecord {
  id: string;
  token: string;
  label: string;
  assignedFarmIds: string[];
  hasPumpAccess: boolean;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
  lastUsedBy: string | null;
  lastUsedAt: string | null;
}

export interface InvitePreviewInfo {
  valid: boolean;
  reason?: string;
  label: string;
  farmNames: string[];
  hasPumpAccess: boolean;
  expiresAt: string | null;
  remainingUses: number | null;
}

export interface PublicOriginStatus {
  devOrigin: string;
  preOrigin: string;
  preReachable: boolean;
  preStatus: number | null;
  customOrigin: string;
  customReachable: boolean;
  customStatus: number | null;
  activeShareOrigin: string;
  isShareReachable: boolean;
}

export type StageRuleMode = 'once_per_stage' | 'repeatable';

export interface StageActivityRule {
  id: string;
  label: string;
  categoria: string;
  keywords: string[];
  mode: StageRuleMode;
  source: 'system_default' | 'ai_learned' | 'user_confirmed';
  timesTriggered: number;
  notes: string;
  updatedAt: string;
}

export interface StageDuplicateMatch {
  recordType: 'expense' | 'application';
  id: string;
  fecha: string;
  fincaId: string;
  fincaNombre: string;
  campo: string;
  etapa: string;
  categoria: string;
  actividad: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  importe: number;
}

export interface StageDuplicateCheckResult {
  hasWarning: boolean;
  rule: StageActivityRule | null;
  questionPrompt: string;
  matches: StageDuplicateMatch[];
}

export type AiReasoningMode = 'hybrid' | 'farm_only' | 'gemini_free';

export type CropKnowledgeTopic =
  | 'variedad_ciclo'
  | 'fertilizacion'
  | 'control_plagas'
  | 'preparacion_suelo'
  | 'riego_bomba'
  | 'cosecha_rendimiento'
  | 'manejo_general';

export interface CropKnowledgeItem {
  id: string;
  topic: CropKnowledgeTopic;
  farmId?: string | null;
  farmName?: string | null;
  varietyName?: string | null;
  stage?: string | null;
  title: string;
  summary: string;
  metricsText?: string;
  keywords: string[];
  source: 'auto_dataset' | 'user_taught' | 'ai_learned';
  confidence?: 'high' | 'medium';
  confidenceCount?: number;
  pinned: boolean;
  updatedAt: string;
}

export type AiGeneratedArtifactType =
  | 'plan_manejo'
  | 'reporte_comparativo'
  | 'proyeccion_cosecha'
  | 'calendario_labores'
  | 'nota_bitacora'
  | 'accion_sistema';

export type AiArtifactSuggestedAction =
  | 'none'
  | 'download_pdf'
  | 'download_excel'
  | 'export_csv'
  | 'save_daily_log'
  | 'save_knowledge';

export interface AiGeneratedArtifactSection {
  heading: string;
  bullets: string[];
  body?: string;
}

export interface AiGeneratedArtifact {
  id: string;
  type: AiGeneratedArtifactType;
  title: string;
  subtitle?: string;
  farmId?: string | null;
  farmName?: string | null;
  createdAt: string;
  markdownBody: string;
  sections: AiGeneratedArtifactSection[];
  table?: {
    headers: string[];
    rows: (string | number)[][];
  } | null;
  suggestedAction?: AiArtifactSuggestedAction;
  notePayload?: {
    tituloActividad: string;
    mensaje: string;
    novedades: string;
    campo: string;
  };
}

export interface AiAssistantMatchItem {
  fecha: string;
  fincaNombre: string;
  campo: string;
  etapa: string;
  categoria: string;
  concepto: string;
  cantidad: string;
  monto: number;
}

export interface AiLearnedRuleEvent {
  action: 'set_once_per_stage' | 'set_repeatable';
  ruleId: string;
  label: string;
  mode: StageRuleMode;
  notes?: string;
}

export interface AiLearnedKnowledgeEvent {
  action: 'learn' | 'update' | 'learned' | 'updated';
  itemId: string;
  title: string;
  topic: CropKnowledgeTopic;
  summary?: string;
  farmName?: string | null;
}

export interface AiAssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  spokenSummary?: string;
  mode?: AiReasoningMode;
  usedWebSearch?: boolean;
  webSources?: { title?: string; url: string }[];
  createdAt: string;
  matchingRecords?: AiAssistantMatchItem[];
  learnedRuleEvents?: AiLearnedRuleEvent[];
  learnedKnowledgeEvents?: AiLearnedKnowledgeEvent[];
  generatedArtifact?: AiGeneratedArtifact | null;
}

export interface AiAskResponse {
  transcript: string;
  assistantMessage: AiAssistantChatMessage;
  stageRules: StageActivityRule[];
  cropKnowledge: CropKnowledgeItem[];
}

export type NotificationSoundType =
  | 'campana_suave'
  | 'gotas_cristal'
  | 'alerta_lluvia'
  | 'timbre_campo'
  | 'alarma_urgente'
  | 'silencio';

export type NotificationVibrationPattern =
  | 'suave'
  | 'doble'
  | 'urgente'
  | 'larga'
  | 'desactivada';

export interface NotificationPreferences {
  soundEnabled: boolean;
  soundType: NotificationSoundType;
  vibrationEnabled: boolean;
  vibrationPattern: NotificationVibrationPattern;
}

export type RecycleBinEntityType =
  | 'farm'
  | 'farm_plot'
  | 'variety'
  | 'expense'
  | 'application'
  | 'gasoil'
  | 'production'
  | 'settlement'
  | 'daily_log'
  | 'pump_session'
  | 'pump_fuel_alert'
  | 'pump_tank_log'
  | 'weather_notification'
  | 'stage_rule';

export interface RecycleBinItem {
  id: string;
  entityType: RecycleBinEntityType;
  entityId: string;
  fincaId: string | null;
  fincaNombre: string;
  title: string;
  summary: string;
  amount: number | null;
  recordDate: string;
  deletedByUid: string;
  deletedByName: string;
  deletedAt: string;
  canRestore: boolean;
  canPurge: boolean;
}

export type ReceiptModality =
  | 'Aplicación con Dron'
  | 'Aplicación Terrestre'
  | 'Fumigación / Manual'
  | 'Servicio Agrícola'
  | 'Compra / Pago General'
  | string;

export interface ReceiptLineItem {
  id?: string;
  refNumber: string;
  description: string;
  quantity: number;
  unitLabel?: string;
  unitPrice: number;
  total: number;
  farmName?: string;
  terrainType?: string;
  modality?: string;
}

export interface ReceiptVoucherData {
  id?: string;
  receiptNumber?: string;
  issuedAt?: string;
  titleOverride?: string;
  subtitleOverride?: string;
  modalidadAplicacion: ReceiptModality;
  tipoTerreno: string;
  proveedor: string;
  fincasLabel: string;
  fecha: string;
  monedaLabel?: string;
  items: ReceiptLineItem[];
  totalAmount: number;
  signerLeftLabel: string;
  signerRightLabel: string;
  observaciones?: string;
  sourceRecordIds?: string[];
}

export interface IssuedReceiptRecord {
  id: string;
  receiptNumber: string;
  seqNumber: number;
  fechaActividad: string;
  fechaEmision: string;
  createdAt: string;
  updatedAt: string;
  createdByUid: string;
  createdByName: string;
  proveedor: string;
  fincasLabel: string;
  modalidadAplicacion: ReceiptModality;
  tipoTerreno: string;
  templateId?: string | null;
  templateName?: string | null;
  totalAmount: number;
  monedaLabel: string;
  activitiesSummary: string;
  items: ReceiptLineItem[];
  observaciones?: string;
  sourceRecordIds: string[];
  voucherSnapshot: ReceiptVoucherData;
}

export interface ReceiptTemplatePalette {
  primaryDarkHex: string;
  headerBgHex: string;
  headerTextHex: string;
  totalBgHex: string;
  totalTextHex: string;
  metaBgHex: string;
  borderHex: string;
  textDarkHex: string;
  mutedTextHex: string;
}

export interface ReceiptTemplateLayout {
  orientation: 'landscape' | 'portrait';
  paperSize: 'letter';
  titleTemplate: string;
  subtitleTemplate: string;
  providerLabel: string;
  farmsLabel: string;
  terrainLabel: string;
  dateLabel: string;
  columns: [string, string, string, string, string];
  totalLabel: string;
  leftSignatureLabel: string;
  rightSignatureTemplate: string;
  showDoubleTotalBorder: boolean;
  showGridLines: boolean;
  currencyPrefix: string;
  showTerrainInMeta: boolean;
  showModalityBadgeInMeta: boolean;
}

export interface ReceiptFormatTemplate {
  id: string;
  name: string;
  description: string;
  isBuiltIn: boolean;
  isDefault: boolean;
  sourceImageUrl?: string | null;
  palette: ReceiptTemplatePalette;
  layout: ReceiptTemplateLayout;
  createdAt: string;
  updatedAt: string;
}

export type ReminderTimeUnit =
  | 'minutos'
  | 'horas'
  | 'dias'
  | 'semanas'
  | 'meses';

export type ReminderScheduleMode =
  | 'segun_siembra'
  | 'fecha_exacta'
  | 'en_intervalo';

export type ReminderActivityType =
  | 'aplicacion'
  | 'control_maleza'
  | 'fertilizacion'
  | 'control_plagas'
  | 'control_caracol'
  | 'siembra_resiembra'
  | 'riego_bomba'
  | 'cosecha'
  | 'compra_insumo'
  | 'otro';

export type ReminderRepeatFrequency =
  | 'unica'
  | 'cada_minutos'
  | 'cada_horas'
  | 'diaria'
  | 'semanal'
  | 'mensual';

export type ActivityReminderStatus =
  | 'activo'
  | 'aviso_enviado'
  | 'completado'
  | 'pausado';

export interface ActivityReminder {
  id: string;
  fincaId: string;
  fincaNombre: string;
  campo?: string;
  titulo: string;
  tipoActividad: ReminderActivityType;
  producto?: string;
  notas?: string;
  scheduleMode: ReminderScheduleMode;
  baseSowingDate?: string;
  offsetFromSowingValue?: number;
  offsetFromSowingUnit?: ReminderTimeUnit;
  intervalValue?: number;
  intervalUnit?: ReminderTimeUnit;
  targetAt: string;
  preferredTime?: string;
  advanceNoticeEnabled: boolean;
  advanceNoticeValue: number;
  advanceNoticeUnit: ReminderTimeUnit;
  advanceTriggerAt: string | null;
  repeatFrequency: ReminderRepeatFrequency;
  repeatInterval: number;
  status: ActivityReminderStatus;
  nextTriggerAt: string | null;
  advanceSentAt?: string | null;
  dueSentAt?: string | null;
  snoozedUntil?: string | null;
  lastTriggeredAt?: string | null;
  completedAt?: string | null;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export type ReminderNotificationTriggerKind =
  | 'anticipado'
  | 'en_fecha'
  | 'recurrente'
  | 'pospuesto'
  | 'prueba';

export interface ActivityReminderNotification {
  id: string;
  reminderId: string;
  fincaId: string;
  fincaNombre: string;
  campo?: string;
  tipoActividad: ReminderActivityType;
  triggerKind: ReminderNotificationTriggerKind;
  title: string;
  message: string;
  targetAt: string;
  triggeredAt: string;
  isRead: boolean;
  isCompleted: boolean;
  createdAt: string;
}

