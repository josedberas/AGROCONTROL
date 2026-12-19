import type {
  ReminderActivityType,
  ReminderRepeatFrequency,
  ReminderScheduleMode,
  ReminderTimeUnit,
} from '../types/agro.ts';

export const DEFAULT_FARM_TZ_OFFSET = '-04:00'; // America/Santo_Domingo (sin cambio horario)

export const REMINDER_ACTIVITY_OPTIONS: {
  id: ReminderActivityType;
  label: string;
}[] = [
  { id: 'aplicacion', label: 'Aplicación General / Dron / Terrestre' },
  { id: 'control_maleza', label: 'Control de Maleza' },
  { id: 'fertilizacion', label: 'Fertilización / Abonamiento' },
  { id: 'control_plagas', label: 'Control de Plagas / Hongos' },
  { id: 'control_caracol', label: 'Control de Caracol' },
  { id: 'siembra_resiembra', label: 'Siembra / Resiembra' },
  { id: 'riego_bomba', label: 'Riego / Manejo de Agua' },
  { id: 'cosecha', label: 'Cosecha / Corte' },
  { id: 'compra_insumo', label: 'Compra de Insumos / Semilla' },
  { id: 'otro', label: 'Otra Actividad Agrícola' },
];

export const REMINDER_TIME_UNIT_OPTIONS: {
  id: ReminderTimeUnit;
  singular: string;
  plural: string;
}[] = [
  { id: 'minutos', singular: 'minuto', plural: 'minutos' },
  { id: 'horas', singular: 'hora', plural: 'horas' },
  { id: 'dias', singular: 'día', plural: 'días' },
  { id: 'semanas', singular: 'semana', plural: 'semanas' },
  { id: 'meses', singular: 'mes', plural: 'meses' },
];

export const REMINDER_REPEAT_OPTIONS: {
  id: ReminderRepeatFrequency;
  label: string;
  unitLabel: string;
}[] = [
  { id: 'unica', label: 'Una sola vez (sin repetir)', unitLabel: '' },
  { id: 'cada_minutos', label: 'Repetir cada X minutos', unitLabel: 'minuto(s)' },
  { id: 'cada_horas', label: 'Repetir cada X horas', unitLabel: 'hora(s)' },
  { id: 'diaria', label: 'Repetir cada X días', unitLabel: 'día(s)' },
  { id: 'semanal', label: 'Repetir cada X semanas', unitLabel: 'semana(s)' },
  { id: 'mensual', label: 'Repetir cada X meses', unitLabel: 'mes(es)' },
];

export interface RiceProgramPreset {
  id: string;
  title: string;
  tipoActividad: ReminderActivityType;
  scheduleMode: ReminderScheduleMode;
  offsetFromSowingValue: number;
  offsetFromSowingUnit: ReminderTimeUnit;
  advanceNoticeEnabled: boolean;
  advanceNoticeValue: number;
  advanceNoticeUnit: ReminderTimeUnit;
  preferredTime: string;
  repeatFrequency: ReminderRepeatFrequency;
  repeatInterval: number;
  description: string;
}

export const RICE_REMINDER_PRESETS: RiceProgramPreset[] = [
  {
    id: 'maleza_6d',
    title: 'Control de maleza post-emergente',
    tipoActividad: 'control_maleza',
    scheduleMode: 'segun_siembra',
    offsetFromSowingValue: 6,
    offsetFromSowingUnit: 'dias',
    advanceNoticeEnabled: true,
    advanceNoticeValue: 2,
    advanceNoticeUnit: 'dias',
    preferredTime: '08:00',
    repeatFrequency: 'unica',
    repeatInterval: 1,
    description: 'A los 6 días de sembrado · aviso 2 días antes',
  },
  {
    id: 'caracol_8d',
    title: 'Inspección y control de caracol',
    tipoActividad: 'control_caracol',
    scheduleMode: 'segun_siembra',
    offsetFromSowingValue: 8,
    offsetFromSowingUnit: 'dias',
    advanceNoticeEnabled: true,
    advanceNoticeValue: 1,
    advanceNoticeUnit: 'dias',
    preferredTime: '07:30',
    repeatFrequency: 'unica',
    repeatInterval: 1,
    description: 'A los 8 días de sembrado · aviso 1 día antes',
  },
  {
    id: 'fert1_15d',
    title: '1ra Fertilización (Macollamiento)',
    tipoActividad: 'fertilizacion',
    scheduleMode: 'segun_siembra',
    offsetFromSowingValue: 15,
    offsetFromSowingUnit: 'dias',
    advanceNoticeEnabled: true,
    advanceNoticeValue: 2,
    advanceNoticeUnit: 'dias',
    preferredTime: '07:30',
    repeatFrequency: 'unica',
    repeatInterval: 1,
    description: 'A los 15 días de sembrado · aviso 2 días antes',
  },
  {
    id: 'plagas_28d',
    title: 'Control preventivo de plagas / hongos',
    tipoActividad: 'control_plagas',
    scheduleMode: 'segun_siembra',
    offsetFromSowingValue: 4,
    offsetFromSowingUnit: 'semanas',
    advanceNoticeEnabled: true,
    advanceNoticeValue: 2,
    advanceNoticeUnit: 'dias',
    preferredTime: '08:00',
    repeatFrequency: 'unica',
    repeatInterval: 1,
    description: 'A las 4 semanas de sembrado · aviso 2 días antes',
  },
  {
    id: 'fert2_42d',
    title: '2da Fertilización (Embuchamiento)',
    tipoActividad: 'fertilizacion',
    scheduleMode: 'segun_siembra',
    offsetFromSowingValue: 42,
    offsetFromSowingUnit: 'dias',
    advanceNoticeEnabled: true,
    advanceNoticeValue: 3,
    advanceNoticeUnit: 'dias',
    preferredTime: '07:30',
    repeatFrequency: 'unica',
    repeatInterval: 1,
    description: 'A los 42 días de sembrado · aviso 3 días antes',
  },
  {
    id: 'cosecha_3m',
    title: 'Evaluación punto de corte y cosecha',
    tipoActividad: 'cosecha',
    scheduleMode: 'segun_siembra',
    offsetFromSowingValue: 3,
    offsetFromSowingUnit: 'meses',
    advanceNoticeEnabled: true,
    advanceNoticeValue: 1,
    advanceNoticeUnit: 'semanas',
    preferredTime: '08:00',
    repeatFrequency: 'unica',
    repeatInterval: 1,
    description: 'A los 3 meses de sembrado · aviso 1 semana antes',
  },
];

export function formatReminderUnitLabel(value: number, unit: ReminderTimeUnit): string {
  const num = Math.max(0, Number(value) || 0);
  const found = REMINDER_TIME_UNIT_OPTIONS.find((u) => u.id === unit);
  if (!found) return `${num} ${unit}`;
  return `${num} ${num === 1 ? found.singular : found.plural}`;
}

export function getActivityTypeLabel(tipo: ReminderActivityType): string {
  return (
    REMINDER_ACTIVITY_OPTIONS.find((item) => item.id === tipo)?.label ||
    'Actividad Agrícola'
  );
}

export function addTimeUnit(baseDate: Date, value: number, unit: ReminderTimeUnit): Date {
  const d = new Date(baseDate.getTime());
  const amount = Number(value) || 0;
  if (amount === 0) return d;

  if (unit === 'minutos') {
    d.setTime(d.getTime() + amount * 60_000);
    return d;
  }
  if (unit === 'horas') {
    d.setTime(d.getTime() + amount * 3_600_000);
    return d;
  }
  if (unit === 'dias') {
    d.setUTCDate(d.getUTCDate() + amount);
    return d;
  }
  if (unit === 'semanas') {
    d.setUTCDate(d.getUTCDate() + amount * 7);
    return d;
  }

  // 'meses': preserve day of month cleanly (clamping 29/30/31 when month is shorter)
  const targetDay = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + amount);
  const daysInTargetMonth = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)
  ).getUTCDate();
  d.setUTCDate(Math.min(targetDay, daysInTargetMonth));
  return d;
}

export function subtractTimeUnit(
  baseDate: Date,
  value: number,
  unit: ReminderTimeUnit
): Date {
  return addTimeUnit(baseDate, -(Math.abs(Number(value) || 0)), unit);
}

export function addRepeatInterval(
  baseDate: Date,
  freq: ReminderRepeatFrequency,
  interval: number
): Date {
  const step = Math.max(1, Math.round(Number(interval) || 1));
  if (freq === 'cada_minutos') return addTimeUnit(baseDate, step, 'minutos');
  if (freq === 'cada_horas') return addTimeUnit(baseDate, step, 'horas');
  if (freq === 'diaria') return addTimeUnit(baseDate, step, 'dias');
  if (freq === 'semanal') return addTimeUnit(baseDate, step, 'semanas');
  if (freq === 'mensual') return addTimeUnit(baseDate, step, 'meses');
  return new Date(baseDate.getTime());
}

export function normalizeTimeHHMM(raw?: string | null, fallback = '08:00'): string {
  const trimmed = String(raw || '').trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hh = Math.min(23, Math.max(0, Number(match[1])));
  const mm = Math.min(59, Math.max(0, Number(match[2])));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function parseDateAndTimeToUtcDate(
  dateStr: string,
  timeStr = '08:00',
  tzOffset = DEFAULT_FARM_TZ_OFFSET
): Date {
  const cleanDate = String(dateStr || '').trim().slice(0, 10);
  const safeTime = normalizeTimeHHMM(timeStr, '08:00');
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    const iso = `${cleanDate}T${safeTime}:00${tzOffset}`;
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  const fallback = new Date();
  fallback.setSeconds(0, 0);
  return fallback;
}

export function computeReminderTimestamps(params: {
  scheduleMode: ReminderScheduleMode;
  baseSowingDate?: string | null;
  offsetFromSowingValue?: number;
  offsetFromSowingUnit?: ReminderTimeUnit;
  exactDateStr?: string;
  preferredTime?: string;
  intervalValue?: number;
  intervalUnit?: ReminderTimeUnit;
  explicitTargetAt?: string | null;
  advanceNoticeEnabled: boolean;
  advanceNoticeValue: number;
  advanceNoticeUnit: ReminderTimeUnit;
  now?: Date;
  tzOffset?: string;
}): { targetAt: string; advanceTriggerAt: string | null; preferredTime: string } {
  const now = params.now || new Date();
  const tzOffset = params.tzOffset || DEFAULT_FARM_TZ_OFFSET;
  const preferredTime = normalizeTimeHHMM(params.preferredTime, '08:00');

  let targetDate: Date;

  if (
    params.explicitTargetAt &&
    !Number.isNaN(new Date(params.explicitTargetAt).getTime()) &&
    params.scheduleMode !== 'segun_siembra'
  ) {
    targetDate = new Date(params.explicitTargetAt);
  } else if (params.scheduleMode === 'segun_siembra') {
    const sowingBase = parseDateAndTimeToUtcDate(
      params.baseSowingDate || now.toISOString().slice(0, 10),
      preferredTime,
      tzOffset
    );
    const offsetVal = Math.max(0, Number(params.offsetFromSowingValue) || 0);
    const offsetUnit: ReminderTimeUnit = params.offsetFromSowingUnit || 'dias';
    targetDate = addTimeUnit(sowingBase, offsetVal, offsetUnit);
  } else if (params.scheduleMode === 'en_intervalo') {
    const intVal = Math.max(1, Number(params.intervalValue) || 1);
    const intUnit: ReminderTimeUnit = params.intervalUnit || 'horas';
    targetDate = addTimeUnit(now, intVal, intUnit);
  } else {
    targetDate = parseDateAndTimeToUtcDate(
      params.exactDateStr || now.toISOString().slice(0, 10),
      preferredTime,
      tzOffset
    );
  }

  let advanceTriggerAt: string | null = null;
  if (params.advanceNoticeEnabled && (Number(params.advanceNoticeValue) || 0) > 0) {
    const advDate = subtractTimeUnit(
      targetDate,
      Number(params.advanceNoticeValue),
      params.advanceNoticeUnit || 'dias'
    );
    advanceTriggerAt = advDate.toISOString();
  }

  return {
    targetAt: targetDate.toISOString(),
    advanceTriggerAt,
    preferredTime,
  };
}

export function formatReminderDateTime(isoOrDate?: string | null): string {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
  return d.toLocaleString('es-DO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatReminderCountdown(
  targetIso?: string | null,
  nowMs = Date.now()
): { text: string; isOverdue: boolean; isSoon: boolean } {
  if (!targetIso) {
    return { text: 'Sin próximo aviso', isOverdue: false, isSoon: false };
  }
  const targetMs = new Date(targetIso).getTime();
  if (Number.isNaN(targetMs)) {
    return { text: 'Fecha pendiente', isOverdue: false, isSoon: false };
  }

  const diffMs = targetMs - nowMs;
  const absMin = Math.round(Math.abs(diffMs) / 60_000);
  const absHours = Math.floor(absMin / 60);
  const remMin = absMin % 60;
  const absDays = Math.floor(absHours / 24);
  const remHours = absHours % 24;

  let span: string;
  if (absMin < 1) {
    span = 'menos de 1 min';
  } else if (absMin < 60) {
    span = `${absMin} min`;
  } else if (absDays === 0) {
    span = remMin > 0 ? `${absHours} h ${remMin} min` : `${absHours} h`;
  } else if (absDays < 30) {
    span = remHours > 0 ? `${absDays} d ${remHours} h` : `${absDays} d`;
  } else {
    const months = Math.floor(absDays / 30);
    const remDays = absDays % 30;
    span = remDays > 0 ? `${months} mes ${remDays} d` : `${months} mes(es)`;
  }

  if (diffMs <= 0) {
    return {
      text: absMin < 1 ? 'Ahora mismo' : `Hace ${span}`,
      isOverdue: true,
      isSoon: true,
    };
  }

  return {
    text: `En ${span}`,
    isOverdue: false,
    isSoon: diffMs <= 24 * 3_600_000,
  };
}
