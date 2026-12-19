import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  username: text('username'),
  passwordHash: text('password_hash'),
  role: text('role').notNull().default('encargado'),
  assignedFarmIds: jsonb('assigned_farm_ids').$type<string[]>().notNull().default([]),
  hasPumpAccess: boolean('has_pump_access').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: text('created_at').notNull(),
});

export const farms = pgTable('farms', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull().default(''),
  propietario: text('propietario').notNull().default(''),
  encargado: text('encargado').notNull().default(''),
  direccion: text('direccion').notNull().default(''),
  telefono: text('telefono').notNull().default(''),
  areaTotalTareas: doublePrecision('area_total_tareas').notNull().default(0),
  campos: jsonb('campos').$type<any[]>().notNull().default([]),
  variedades: jsonb('variedades').$type<string[]>().notNull().default([]),
  etapaActual: text('etapa_actual').notNull().default(''),
  fechaSiembra: text('fecha_siembra').notNull().default(''),
  fechaEstCosecha: text('fecha_est_cosecha').notNull().default(''),
  porcentajeEncargado: doublePrecision('porcentaje_encargado').notNull().default(0),
  usesPump: boolean('uses_pump').notNull().default(false),
  pumpGallonsPerHour: doublePrecision('pump_gallons_per_hour').notNull().default(0.319454),
  pumpAuditResetAt: text('pump_audit_reset_at'),
  latitud: doublePrecision('latitud'),
  longitud: doublePrecision('longitud'),
  notas: text('notas').notNull().default(''),
  createdAt: text('created_at').notNull(),
});

export const expenses = pgTable('expenses', {
  id: text('id').primaryKey(),
  fecha: text('fecha').notNull(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  campo: text('campo').notNull().default(''),
  etapa: text('etapa').notNull().default(''),
  variedad: text('variedad').notNull().default(''),
  actividad: text('actividad').notNull().default(''),
  categoria: text('categoria').notNull(),
  descripcion: text('descripcion').notNull().default(''),
  proveedor: text('proveedor').notNull().default(''),
  cantidad: doublePrecision('cantidad').notNull().default(1),
  unidad: text('unidad').notNull().default('unidad'),
  precioUnitario: doublePrecision('precio_unitario').notNull().default(0),
  importe: doublePrecision('importe').notNull().default(0),
  numeroFactura: text('numero_factura').notNull().default(''),
  observaciones: text('observaciones').notNull().default(''),
  sourceMethod: text('source_method').notNull().default('manual'),
  receiptImageData: text('receipt_image_data'),
  applicationId: text('application_id'),
  gasoilId: text('gasoil_id'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
});

export const applications = pgTable('applications', {
  id: text('id').primaryKey(),
  fecha: text('fecha').notNull(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  campo: text('campo').notNull().default(''),
  etapa: text('etapa').notNull().default(''),
  variedad: text('variedad').notNull().default(''),
  productoComercial: text('producto_comercial').notNull(),
  ingredienteActivo: text('ingrediente_activo').notNull().default(''),
  categoriaProducto: text('categoria_producto').notNull().default('Agroquímicos'),
  dosis: doublePrecision('dosis').notNull().default(0),
  unidadDosis: text('unidad_dosis').notNull().default('cc/tarea'),
  cantidadProducto: doublePrecision('cantidad_producto').notNull().default(0),
  unidadProducto: text('unidad_producto').notNull().default('litro'),
  precioUnitarioProducto: doublePrecision('precio_unitario_producto').notNull().default(0),
  costoProducto: doublePrecision('costo_producto').notNull().default(0),
  areaTratada: doublePrecision('area_tratada').notNull().default(0),
  volumenAgua: doublePrecision('volumen_agua').notNull().default(0),
  equipoUtilizado: text('equipo_utilizado').notNull().default(''),
  tarifaServicioPorTarea: doublePrecision('tarifa_servicio_por_tarea').notNull().default(0),
  costoServicio: doublePrecision('costo_servicio').notNull().default(0),
  costoTotal: doublePrecision('costo_total').notNull().default(0),
  observaciones: text('observaciones').notNull().default(''),
  sourceMethod: text('source_method').notNull().default('manual'),
  productExpenseId: text('product_expense_id'),
  serviceExpenseId: text('service_expense_id'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
});

export const gasoilLogs = pgTable('gasoil_logs', {
  id: text('id').primaryKey(),
  fecha: text('fecha').notNull(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  campo: text('campo').notNull().default(''),
  etapa: text('etapa').notNull().default(''),
  equipo: text('equipo').notNull(),
  horometroInicial: doublePrecision('horometro_inicial').notNull().default(0),
  horometroFinal: doublePrecision('horometro_final').notNull().default(0),
  horasTrabajadas: doublePrecision('horas_trabajadas').notNull().default(0),
  galonesConsumidos: doublePrecision('galones_consumidos').notNull().default(0),
  precioPorGalon: doublePrecision('precio_por_galon').notNull().default(0),
  costoTotal: doublePrecision('costo_total').notNull().default(0),
  consumoPorHora: doublePrecision('consumo_por_hora').notNull().default(0),
  areaTareas: doublePrecision('area_tareas').notNull().default(0),
  costoPorTarea: doublePrecision('costo_por_tarea').notNull().default(0),
  actividad: text('actividad').notNull().default(''),
  descontableEncargado: boolean('descontable_encargado').notNull().default(false),
  observaciones: text('observaciones').notNull().default(''),
  sourceMethod: text('source_method').notNull().default('manual'),
  expenseId: text('expense_id'),
  settlementItemId: text('settlement_item_id'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
});

export const productionLogs = pgTable('production_logs', {
  id: text('id').primaryKey(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  campo: text('campo').notNull().default(''),
  etapa: text('etapa').notNull().default(''),
  variedad: text('variedad').notNull().default(''),
  fechaCosecha: text('fecha_cosecha').notNull(),
  areaCosechada: doublePrecision('area_cosechada').notNull().default(0),
  quintalesProducidos: doublePrecision('quintales_producidos').notNull().default(0),
  precioPorQuintal: doublePrecision('precio_por_quintal').notNull().default(0),
  ingresoBruto: doublePrecision('ingreso_bruto').notNull().default(0),
  entregasFactoria: doublePrecision('entregas_factoria').notNull().default(0),
  montoRecuperado: doublePrecision('monto_recuperado').notNull().default(0),
  clienteFactoria: text('cliente_factoria').notNull().default(''),
  numeroConduce: text('numero_conduce').notNull().default(''),
  observaciones: text('observaciones').notNull().default(''),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
});

export const settlementItems = pgTable('settlement_items', {
  id: text('id').primaryKey(),
  fecha: text('fecha').notNull(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  etapa: text('etapa').notNull().default(''),
  tipo: text('tipo').notNull(),
  descripcion: text('descripcion').notNull(),
  monto: doublePrecision('monto').notNull().default(0),
  referenciaId: text('referencia_id'),
  observaciones: text('observaciones').notNull().default(''),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
});

export const riceVarieties = pgTable('rice_varieties', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  cicloDias: integer('ciclo_dias').notNull().default(120),
  notas: text('notas').notNull().default(''),
  createdAt: text('created_at').notNull(),
});

export const systemMeta = pgTable('system_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const weatherAlertSettings = pgTable('weather_alert_settings', {
  id: text('id').primaryKey(),
  highRainProbThreshold: integer('high_rain_prob_threshold').notNull().default(65),
  advanceDays: integer('advance_days').notNull().default(2),
  whatsappPhone: text('whatsapp_phone').notNull().default(''),
  emailRecipient: text('email_recipient').notNull().default(''),
  browserNotificationsEnabled: boolean('browser_notifications_enabled').notNull().default(true),
  updatedAt: text('updated_at').notNull(),
});

export const weatherNotifications = pgTable('weather_notifications', {
  id: text('id').primaryKey(),
  fincaId: text('finca_id').notNull(),
  fincaNombre: text('finca_nombre').notNull(),
  alertType: text('alert_type').notNull(),
  severity: text('severity').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  targetDate: text('target_date').notNull(),
  rainProbability: doublePrecision('rain_probability').notNull().default(0),
  precipitationMm: doublePrecision('precipitation_mm').notNull().default(0),
  latitud: doublePrecision('latitud'),
  longitud: doublePrecision('longitud'),
  dedupKey: text('dedup_key').unique(),
  isRead: boolean('is_read').notNull().default(false),
  isTest: boolean('is_test').notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const dailyLogs = pgTable('daily_logs', {
  id: text('id').primaryKey(),
  fecha: text('fecha').notNull(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  campo: text('campo').notNull().default(''),
  etapa: text('etapa').notNull().default(''),
  categoriaActividad: text('categoria_actividad').notNull().default('Operación diaria'),
  tituloActividad: text('titulo_actividad').notNull(),
  mensaje: text('mensaje').notNull(),
  novedades: text('novedades').notNull().default(''),
  authorUid: text('author_uid').notNull(),
  authorName: text('author_name').notNull(),
  authorEmail: text('author_email').notNull(),
  authorRole: text('author_role').notNull().default('encargado'),
  isRead: boolean('is_read').notNull().default(false),
  readBy: text('read_by'),
  readAt: text('read_at'),
  convertedAt: text('converted_at'),
  convertedBy: text('converted_by'),
  convertedSummary: jsonb('converted_summary').$type<any[]>().notNull().default([]),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const dailyLogMessages = pgTable('daily_log_messages', {
  id: text('id').primaryKey(),
  logId: text('log_id')
    .notNull()
    .references(() => dailyLogs.id, { onDelete: 'cascade' }),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  senderUid: text('sender_uid').notNull(),
  senderName: text('sender_name').notNull(),
  senderRole: text('sender_role').notNull().default('encargado'),
  message: text('message').notNull(),
  isReadByAdmin: boolean('is_read_by_admin').notNull().default(false),
  isReadByField: boolean('is_read_by_field').notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const pumpSessions = pgTable('pump_sessions', {
  id: text('id').primaryKey(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  campo: text('campo').notNull().default(''),
  operatorUid: text('operator_uid').notNull(),
  operatorName: text('operator_name').notNull(),
  status: text('status').notNull().default('running'),
  startedAt: text('started_at').notNull(),
  stoppedAt: text('stopped_at'),
  hoursWorked: doublePrecision('hours_worked').notNull().default(0),
  gallonsPerHour: doublePrecision('gallons_per_hour').notNull().default(0.319454),
  estimatedGallons: doublePrecision('estimated_gallons').notNull().default(0),
  notaEncendido: text('nota_encendido').notNull().default(''),
  notaApagado: text('nota_apagado').notNull().default(''),
  gasoilRecordId: text('gasoil_record_id'),
  createdAt: text('created_at').notNull(),
});

export const pumpFuelAlerts = pgTable('pump_fuel_alerts', {
  id: text('id').primaryKey(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  alertType: text('alert_type').notNull(),
  severity: text('severity').notNull().default('warning'),
  title: text('title').notNull(),
  message: text('message').notNull(),
  registeredGallons: doublePrecision('registered_gallons').notNull().default(0),
  pumpHours: doublePrecision('pump_hours').notNull().default(0),
  expectedHours: doublePrecision('expected_hours').notNull().default(0),
  expectedGallons: doublePrecision('expected_gallons').notNull().default(0),
  diffHours: doublePrecision('diff_hours').notNull().default(0),
  diffGallons: doublePrecision('diff_gallons').notNull().default(0),
  deviationPct: doublePrecision('deviation_pct').notNull().default(0),
  dedupKey: text('dedup_key'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const pumpTankLogs = pgTable('pump_tank_logs', {
  id: text('id').primaryKey(),
  fincaId: text('finca_id')
    .notNull()
    .references(() => farms.id, { onDelete: 'cascade' }),
  fincaNombre: text('finca_nombre').notNull(),
  fecha: text('fecha').notNull(),
  fechaFin: text('fecha_fin').notNull().default(''),
  eventType: text('event_type').notNull().default('tanque_gastado'),
  pumpBrand: text('pump_brand').notNull().default('Iseki'),
  encargadoName: text('encargado_name').notNull().default(''),
  gallons: doublePrecision('gallons').notNull().default(14.27),
  hoursWorked: doublePrecision('hours_worked').notNull().default(0),
  expectedRateGph: doublePrecision('expected_rate_gph').notNull().default(0.319454),
  expectedHours: doublePrecision('expected_hours').notNull().default(44.67),
  actualRateGph: doublePrecision('actual_rate_gph').notNull().default(0),
  efficiencyPct: doublePrecision('efficiency_pct').notNull().default(100),
  yieldVerdict: text('yield_verdict').notNull().default('en_curso'),
  diffHours: doublePrecision('diff_hours').notNull().default(0),
  diffGallons: doublePrecision('diff_gallons').notNull().default(0),
  etapaCosecha: text('etapa_cosecha').notNull().default(''),
  notas: text('notas').notNull().default(''),
  createdByUid: text('created_by_uid').notNull(),
  createdByName: text('created_by_name').notNull(),
  createdAt: text('created_at').notNull(),
});

export const encargadoInvites = pgTable('encargado_invites', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  label: text('label').notNull().default('Invitación de Encargado'),
  assignedFarmIds: jsonb('assigned_farm_ids').$type<string[]>().notNull().default([]),
  hasPumpAccess: boolean('has_pump_access').notNull().default(false),
  maxUses: integer('max_uses').notNull().default(1),
  usedCount: integer('used_count').notNull().default(0),
  active: boolean('active').notNull().default(true),
  expiresAt: text('expires_at'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  lastUsedBy: text('last_used_by'),
  lastUsedAt: text('last_used_at'),
});

export const recycleBin = pgTable('recycle_bin', {
  id: text('id').primaryKey(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  fincaId: text('finca_id'),
  fincaNombre: text('finca_nombre').notNull().default(''),
  title: text('title').notNull(),
  summary: text('summary').notNull().default(''),
  amount: doublePrecision('amount'),
  recordDate: text('record_date').notNull().default(''),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  deletedByUid: text('deleted_by_uid').notNull(),
  deletedByName: text('deleted_by_name').notNull(),
  deletedAt: text('deleted_at').notNull(),
});

export const farmsRelations = relations(farms, ({ many }) => ({
  expenses: many(expenses),
  applications: many(applications),
  gasoilLogs: many(gasoilLogs),
  productionLogs: many(productionLogs),
  settlementItems: many(settlementItems),
  dailyLogs: many(dailyLogs),
  pumpSessions: many(pumpSessions),
  pumpFuelAlerts: many(pumpFuelAlerts),
  pumpTankLogs: many(pumpTankLogs),
}));

export const pumpSessionsRelations = relations(pumpSessions, ({ one }) => ({
  farm: one(farms, {
    fields: [pumpSessions.fincaId],
    references: [farms.id],
  }),
}));

export const pumpFuelAlertsRelations = relations(pumpFuelAlerts, ({ one }) => ({
  farm: one(farms, {
    fields: [pumpFuelAlerts.fincaId],
    references: [farms.id],
  }),
}));

export const pumpTankLogsRelations = relations(pumpTankLogs, ({ one }) => ({
  farm: one(farms, {
    fields: [pumpTankLogs.fincaId],
    references: [farms.id],
  }),
}));

export const dailyLogsRelations = relations(dailyLogs, ({ one, many }) => ({
  farm: one(farms, {
    fields: [dailyLogs.fincaId],
    references: [farms.id],
  }),
  messages: many(dailyLogMessages),
}));

export const dailyLogMessagesRelations = relations(dailyLogMessages, ({ one }) => ({
  log: one(dailyLogs, {
    fields: [dailyLogMessages.logId],
    references: [dailyLogs.id],
  }),
  farm: one(farms, {
    fields: [dailyLogMessages.fincaId],
    references: [farms.id],
  }),
}));

export const expensesRelations = relations(expenses, ({ one }) => ({
  farm: one(farms, {
    fields: [expenses.fincaId],
    references: [farms.id],
  }),
}));

export const applicationsRelations = relations(applications, ({ one }) => ({
  farm: one(farms, {
    fields: [applications.fincaId],
    references: [farms.id],
  }),
}));

export const gasoilLogsRelations = relations(gasoilLogs, ({ one }) => ({
  farm: one(farms, {
    fields: [gasoilLogs.fincaId],
    references: [farms.id],
  }),
}));

export const productionLogsRelations = relations(productionLogs, ({ one }) => ({
  farm: one(farms, {
    fields: [productionLogs.fincaId],
    references: [farms.id],
  }),
}));

export const settlementItemsRelations = relations(settlementItems, ({ one }) => ({
  farm: one(farms, {
    fields: [settlementItems.fincaId],
    references: [farms.id],
  }),
}));
