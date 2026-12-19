import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  CloudRain,
  Edit3,
  Pause,
  Play,
  Plus,
  Repeat,
  Send,
  Sprout,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ActivityReminder,
  ActivityReminderNotification,
  Farm,
  ReminderActivityType,
  ReminderRepeatFrequency,
  ReminderScheduleMode,
  ReminderTimeUnit,
  WeatherAlertMessage,
} from '../types/agro';
import { api } from '../utils/api';
import { getFarmDisplayName } from '../utils/agroCalculations';
import {
  getNotificationPermissionState,
  playNotificationChime,
  requestMobileNotificationPermission,
  sendMobileNotification,
  triggerNotificationVibration,
} from '../utils/notifications';
import {
  computeReminderTimestamps,
  formatReminderCountdown,
  formatReminderDateTime,
  formatReminderUnitLabel,
  getActivityTypeLabel,
  REMINDER_ACTIVITY_OPTIONS,
  REMINDER_REPEAT_OPTIONS,
  REMINDER_TIME_UNIT_OPTIONS,
  RICE_REMINDER_PRESETS,
  type RiceProgramPreset,
} from '../utils/reminderSchedule';
import { NotificationPreferencesCard } from './NotificationPreferencesCard';

export interface ReminderFormPrefill {
  fincaId?: string;
  campo?: string;
  titulo?: string;
  tipoActividad?: ReminderActivityType;
  producto?: string;
  notas?: string;
  openForm?: boolean;
}

interface NotificationsCenterViewProps {
  farms: Farm[];
  activeFarmId?: string | null;
  userId?: string | null;
  canWrite: boolean;
  canWriteFullOps: boolean;
  reminders: ActivityReminder[];
  reminderNotifications: ActivityReminderNotification[];
  weatherNotifications: WeatherAlertMessage[];
  initialPrefill?: ReminderFormPrefill | null;
  onConsumePrefill?: () => void;
  onRefreshReminders: () => Promise<void>;
  onReminderTriggeredToast?: (notif: ActivityReminderNotification) => void;
  onOpenFarmModule?: (fincaId: string, menu: 'gastos' | 'clima', subTab?: 'aplicaciones' | 'gastos') => void;
  onMarkWeatherRead?: (id?: string) => Promise<void>;
}

const SNOOZE_PRESETS: { label: string; value: number; unit: ReminderTimeUnit }[] = [
  { label: '15 min', value: 15, unit: 'minutos' },
  { label: '1 hora', value: 1, unit: 'horas' },
  { label: '4 horas', value: 4, unit: 'horas' },
  { label: '1 día', value: 1, unit: 'dias' },
  { label: '1 semana', value: 1, unit: 'semanas' },
];

export const NotificationsCenterView: React.FC<NotificationsCenterViewProps> = ({
  farms,
  activeFarmId,
  userId,
  canWrite,
  canWriteFullOps,
  reminders,
  reminderNotifications,
  weatherNotifications,
  initialPrefill,
  onConsumePrefill,
  onRefreshReminders,
  onReminderTriggeredToast,
  onOpenFarmModule,
  onMarkWeatherRead,
}) => {
  const [activeTab, setActiveTab] = useState<'programados' | 'recibidos' | 'preferencias'>(
    'programados'
  );
  const [showForm, setShowForm] = useState(false);
  const [editingReminderId, setEditingReminderId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'activos' | 'completados' | 'pausados' | 'todos'>('activos');
  const [searchText, setSearchText] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [snoozePickerId, setSnoozePickerId] = useState<string | null>(null);
  const [permState, setPermState] = useState<'granted' | 'denied' | 'default' | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  const defaultFarmId =
    activeFarmId && activeFarmId !== 'all' && farms.some((f) => f.id === activeFarmId)
      ? activeFarmId
      : farms[0]?.id || 'all';

  const getFarmSowing = (fId: string) =>
    farms.find((f) => f.id === fId)?.fechaSiembra || new Date().toISOString().slice(0, 10);

  const [form, setForm] = useState<{
    fincaId: string;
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
    advanceNoticeEnabled: boolean;
    advanceNoticeValue: number;
    advanceNoticeUnit: ReminderTimeUnit;
    repeatFrequency: ReminderRepeatFrequency;
    repeatInterval: number;
  }>(() => ({
    fincaId: defaultFarmId,
    campo: '',
    titulo: 'Control de maleza post-emergente',
    tipoActividad: 'control_maleza',
    producto: '',
    notas: '',
    scheduleMode: farms.some((f) => f.id === defaultFarmId && Boolean(f.fechaSiembra))
      ? 'segun_siembra'
      : 'fecha_exacta',
    baseSowingDate: getFarmSowing(defaultFarmId),
    offsetFromSowingValue: 6,
    offsetFromSowingUnit: 'dias',
    exactDateStr: new Date().toISOString().slice(0, 10),
    preferredTime: '08:00',
    intervalValue: 30,
    intervalUnit: 'minutos',
    advanceNoticeEnabled: true,
    advanceNoticeValue: 2,
    advanceNoticeUnit: 'dias',
    repeatFrequency: 'unica',
    repeatInterval: 1,
  }));

  useEffect(() => {
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!initialPrefill) return;
    const targetFarmId =
      initialPrefill.fincaId && farms.some((f) => f.id === initialPrefill.fincaId)
        ? initialPrefill.fincaId
        : defaultFarmId;
    const targetFarm = farms.find((f) => f.id === targetFarmId);
    setEditingReminderId(null);
    setForm((prev) => ({
      ...prev,
      fincaId: targetFarmId,
      campo: initialPrefill.campo || '',
      titulo: initialPrefill.titulo || prev.titulo,
      tipoActividad: initialPrefill.tipoActividad || 'aplicacion',
      producto: initialPrefill.producto || '',
      notas: initialPrefill.notas || '',
      baseSowingDate: targetFarm?.fechaSiembra || prev.baseSowingDate,
    }));
    if (initialPrefill.openForm !== false && canWriteFullOps) {
      setActiveTab('programados');
      setShowForm(true);
    }
    onConsumePrefill?.();
  }, [initialPrefill, farms, defaultFarmId, canWriteFullOps, onConsumePrefill]);

  const selectedFormFarm = useMemo(
    () => farms.find((f) => f.id === form.fincaId) || null,
    [farms, form.fincaId]
  );

  const previewTimestamps = useMemo(() => {
    let explicitTargetAt: string | null = null;
    if (form.scheduleMode === 'fecha_exacta') {
      const localDt = new Date(`${form.exactDateStr}T${form.preferredTime || '08:00'}:00`);
      if (!Number.isNaN(localDt.getTime())) {
        explicitTargetAt = localDt.toISOString();
      }
    } else if (form.scheduleMode === 'en_intervalo') {
      const computedLocal = computeReminderTimestamps({
        scheduleMode: 'en_intervalo',
        intervalValue: form.intervalValue,
        intervalUnit: form.intervalUnit,
        advanceNoticeEnabled: false,
        advanceNoticeValue: 0,
        advanceNoticeUnit: 'minutos',
        now: new Date(nowTickMs),
      });
      explicitTargetAt = computedLocal.targetAt;
    }

    return computeReminderTimestamps({
      scheduleMode: form.scheduleMode,
      baseSowingDate: form.baseSowingDate,
      offsetFromSowingValue: form.offsetFromSowingValue,
      offsetFromSowingUnit: form.offsetFromSowingUnit,
      exactDateStr: form.exactDateStr,
      preferredTime: form.preferredTime,
      intervalValue: form.intervalValue,
      intervalUnit: form.intervalUnit,
      explicitTargetAt,
      advanceNoticeEnabled: form.advanceNoticeEnabled,
      advanceNoticeValue: form.advanceNoticeValue,
      advanceNoticeUnit: form.advanceNoticeUnit,
      now: new Date(nowTickMs),
    });
  }, [form, nowTickMs]);

  const handleRequestPushPermission = async () => {
    const res = await requestMobileNotificationPermission();
    setPermState(res);
    if (res === 'granted') {
      await sendMobileNotification(
        'Notificaciones activadas en AGROCONTROL',
        'Recibirás tus avisos de aplicación, control de maleza y lluvias directo en pantalla.',
        'agro-perm-granted'
      );
      setFeedback('Notificaciones en pantalla y teléfono activadas.');
    } else if (res === 'denied') {
      setError(
        'El navegador bloqueó el permiso de notificaciones. Actívalo desde el candado de la barra de direcciones; mientras tanto seguirás viendo alertas en pantalla y escuchando el sonido.'
      );
    }
  };

  const applyPreset = (preset: RiceProgramPreset) => {
    const fId =
      activeFarmId && activeFarmId !== 'all' && farms.some((f) => f.id === activeFarmId)
        ? activeFarmId
        : form.fincaId || farms[0]?.id || 'all';
    const farm = farms.find((f) => f.id === fId);
    setEditingReminderId(null);
    setForm((prev) => ({
      ...prev,
      fincaId: fId,
      titulo: preset.title,
      tipoActividad: preset.tipoActividad,
      scheduleMode: preset.scheduleMode,
      baseSowingDate: farm?.fechaSiembra || prev.baseSowingDate || new Date().toISOString().slice(0, 10),
      offsetFromSowingValue: preset.offsetFromSowingValue,
      offsetFromSowingUnit: preset.offsetFromSowingUnit,
      preferredTime: preset.preferredTime,
      advanceNoticeEnabled: preset.advanceNoticeEnabled,
      advanceNoticeValue: preset.advanceNoticeValue,
      advanceNoticeUnit: preset.advanceNoticeUnit,
      repeatFrequency: preset.repeatFrequency,
      repeatInterval: preset.repeatInterval,
    }));
    setActiveTab('programados');
    setShowForm(true);
    setError(null);
  };

  const applyQuickCountdown = (value: number, unit: ReminderTimeUnit, label: string) => {
    setEditingReminderId(null);
    setForm((prev) => ({
      ...prev,
      scheduleMode: 'en_intervalo',
      intervalValue: value,
      intervalUnit: unit,
      titulo: prev.titulo || label,
      advanceNoticeEnabled: false,
      repeatFrequency: 'unica',
    }));
    setActiveTab('programados');
    setShowForm(true);
    setError(null);
  };

  const handleOpenEdit = (rem: ActivityReminder) => {
    const d = new Date(rem.targetAt);
    const localDate = !Number.isNaN(d.getTime())
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      : new Date().toISOString().slice(0, 10);
    const localTime =
      rem.preferredTime ||
      (!Number.isNaN(d.getTime())
        ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
        : '08:00');

    setEditingReminderId(rem.id);
    setForm({
      fincaId: rem.fincaId || 'all',
      campo: rem.campo || '',
      titulo: rem.titulo,
      tipoActividad: rem.tipoActividad,
      producto: rem.producto || '',
      notas: rem.notas || '',
      scheduleMode: rem.scheduleMode,
      baseSowingDate: rem.baseSowingDate || getFarmSowing(rem.fincaId),
      offsetFromSowingValue: rem.offsetFromSowingValue ?? 6,
      offsetFromSowingUnit: rem.offsetFromSowingUnit || 'dias',
      exactDateStr: localDate,
      preferredTime: localTime,
      intervalValue: rem.intervalValue ?? 1,
      intervalUnit: rem.intervalUnit || 'horas',
      advanceNoticeEnabled: rem.advanceNoticeEnabled,
      advanceNoticeValue: rem.advanceNoticeValue || 2,
      advanceNoticeUnit: rem.advanceNoticeUnit || 'dias',
      repeatFrequency: rem.repeatFrequency || 'unica',
      repeatInterval: rem.repeatInterval || 1,
    });
    setActiveTab('programados');
    setShowForm(true);
    setError(null);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!form.titulo.trim()) {
      setError('Escribe el nombre de la actividad a recordar.');
      return;
    }
    if (form.scheduleMode === 'segun_siembra' && !form.baseSowingDate) {
      setError('Indica la fecha de siembra para calcular el día de la actividad.');
      return;
    }

    setSaving(true);
    try {
      let explicitTargetAt: string | null = null;
      if (form.scheduleMode !== 'segun_siembra') {
        explicitTargetAt = previewTimestamps.targetAt;
      }

      const payload = {
        fincaId: form.fincaId,
        fincaNombre:
          form.fincaId === 'all'
            ? 'Todas las fincas'
            : selectedFormFarm
            ? getFarmDisplayName(
                selectedFormFarm,
                farms.findIndex((f) => f.id === selectedFormFarm.id)
              )
            : 'Finca',
        campo: form.campo.trim() || undefined,
        titulo: form.titulo.trim(),
        tipoActividad: form.tipoActividad,
        producto: form.producto.trim() || undefined,
        notas: form.notas.trim() || undefined,
        scheduleMode: form.scheduleMode,
        baseSowingDate: form.scheduleMode === 'segun_siembra' ? form.baseSowingDate : undefined,
        offsetFromSowingValue:
          form.scheduleMode === 'segun_siembra' ? form.offsetFromSowingValue : undefined,
        offsetFromSowingUnit:
          form.scheduleMode === 'segun_siembra' ? form.offsetFromSowingUnit : undefined,
        exactDateStr: form.exactDateStr,
        preferredTime: form.preferredTime,
        intervalValue: form.scheduleMode === 'en_intervalo' ? form.intervalValue : undefined,
        intervalUnit: form.scheduleMode === 'en_intervalo' ? form.intervalUnit : undefined,
        explicitTargetAt,
        advanceNoticeEnabled: form.advanceNoticeEnabled,
        advanceNoticeValue: form.advanceNoticeValue,
        advanceNoticeUnit: form.advanceNoticeUnit,
        repeatFrequency: form.repeatFrequency,
        repeatInterval: form.repeatInterval,
      };

      if (editingReminderId) {
        await api.updateReminder(editingReminderId, { ...payload, rescheduleCycle: true });
        setFeedback('Recordatorio actualizado y reprogramado.');
      } else {
        const res = await api.createReminder(payload);
        if (res.generatedNotifications && res.generatedNotifications.length > 0) {
          const newest = res.generatedNotifications[0];
          onReminderTriggeredToast?.(newest);
          void sendMobileNotification(newest.title, newest.message, newest.id, {
            requireInteraction: true,
          });
          setFeedback(
            'Recordatorio guardado. Como la ventana de aviso ya está vigente, se envió la notificación a tu pantalla.'
          );
        } else {
          setFeedback(
            `Recordatorio programado para ${formatReminderDateTime(previewTimestamps.targetAt)}.`
          );
        }
      }
      setShowForm(false);
      setEditingReminderId(null);
      await onRefreshReminders();
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar el recordatorio.');
    } finally {
      setSaving(false);
    }
  };

  const handleComplete = async (id: string) => {
    await api.completeReminder(id);
    setFeedback('Actividad marcada como realizada.');
    await onRefreshReminders();
  };

  const handleSnooze = async (id: string, value: number, unit: ReminderTimeUnit) => {
    await api.snoozeReminder(id, value, unit);
    setSnoozePickerId(null);
    setFeedback(
      `Recordatorio pospuesto por ${formatReminderUnitLabel(value, unit)}.`
    );
    await onRefreshReminders();
  };

  const handleTogglePause = async (rem: ActivityReminder) => {
    const nextStatus = rem.status === 'pausado' ? 'activo' : 'pausado';
    await api.updateReminder(rem.id, { status: nextStatus });
    await onRefreshReminders();
  };

  const handleTestReminder = async (rem: ActivityReminder) => {
    const res = await api.testReminder(rem.id);
    playNotificationChime();
    triggerNotificationVibration();
    if (res?.notification) {
      onReminderTriggeredToast?.(res.notification);
      await sendMobileNotification(
        res.notification.title,
        res.notification.message,
        res.notification.id,
        { requireInteraction: true }
      );
    }
    setFeedback('Notificación de prueba enviada en pantalla y dispositivo.');
    await onRefreshReminders();
  };

  const handleDeleteReminder = async (id: string) => {
    await api.deleteReminder(id);
    setFeedback('Recordatorio eliminado.');
    await onRefreshReminders();
  };

  const unreadReminderCount = reminderNotifications.filter((n) => !n.isRead).length;
  const unreadWeatherCount = weatherNotifications.filter((n) => !n.isRead).length;

  const filteredReminders = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return reminders.filter((r) => {
      if (statusFilter === 'activos' && (r.status === 'completado' || r.status === 'pausado')) {
        return false;
      }
      if (statusFilter === 'completados' && r.status !== 'completado') return false;
      if (statusFilter === 'pausados' && r.status !== 'pausado') return false;
      if (!q) return true;
      return `${r.titulo} ${r.fincaNombre} ${r.campo || ''} ${r.producto || ''} ${r.notas || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [reminders, statusFilter, searchText]);

  const activeRemindersCount = reminders.filter(
    (r) => r.status === 'activo' || r.status === 'aviso_enviado'
  ).length;

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white border border-[#D4DFC1] rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h2 className="text-lg sm:text-xl font-extrabold text-[#0F2417] flex items-center gap-2">
            <BellRing className="w-5 h-5 text-[#114C20] shrink-0" />
            Notificaciones y Recordatorios Programados
          </h2>
          <p className="text-xs sm:text-sm text-[#475569]">
            Programa avisos por minutos, horas, días, semanas, meses o según los días desde la siembra del arroz.
          </p>
          <div className="text-xs text-[#4E7428] font-medium flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
            <span>{activeRemindersCount} programados activos</span>
            <span aria-hidden="true">·</span>
            <span>{unreadReminderCount} avisos de actividad sin leer</span>
            <span aria-hidden="true">·</span>
            <span>{unreadWeatherCount} alertas climáticas sin leer</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permState !== 'granted' && permState !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void handleRequestPushPermission()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Bell className="w-4 h-4 shrink-0" />
              Activar alertas en pantalla
            </button>
          )}
          {canWriteFullOps && (
            <button
              type="button"
              onClick={() => {
                setEditingReminderId(null);
                setShowForm((s) => !s);
                setActiveTab('programados');
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#114C20] hover:bg-[#19662D] text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-xs cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              {showForm && !editingReminderId ? 'Ocultar formulario' : 'Programar Recordatorio'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedback && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div className="bg-white border border-[#DCE6D0] rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('programados')}
          className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'programados'
              ? 'bg-[#114C20] text-white'
              : 'text-[#334155] hover:bg-[#F2F6EA] hover:text-[#114C20]'
          }`}
        >
          <CalendarClock className="w-4 h-4 shrink-0" />
          Programados ({reminders.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('recibidos')}
          className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'recibidos'
              ? 'bg-[#114C20] text-white'
              : 'text-[#334155] hover:bg-[#F2F6EA] hover:text-[#114C20]'
          }`}
        >
          <BellRing className="w-4 h-4 shrink-0" />
          Bandeja de Avisos ({reminderNotifications.length})
          {unreadReminderCount > 0 && (
            <span className="ml-1 font-extrabold tabular-nums">
              · {unreadReminderCount} sin leer
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('preferencias')}
          className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'preferencias'
              ? 'bg-[#114C20] text-white'
              : 'text-[#334155] hover:bg-[#F2F6EA] hover:text-[#114C20]'
          }`}
        >
          <Volume2 className="w-4 h-4 shrink-0" />
          Sonido y Vibración
        </button>
      </div>

      {/* TAB 1: SCHEDULED REMINDERS */}
      {activeTab === 'programados' && (
        <div className="space-y-4">
          {/* Quick Rice Program Presets */}
          {canWriteFullOps && (
            <div className="bg-white border border-[#D4DFC1] rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0F2417] flex items-center gap-1.5">
                    <Sprout className="w-4 h-4 text-[#54AB2E]" />
                    Plantillas Rápidas del Programa Arrocero
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Toca cualquier etapa para programar el aviso automático calculado desde la fecha de siembra o cuenta regresiva inmediata.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyQuickCountdown(1, 'minutos', 'Prueba rápida de actividad')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F5F8F1] hover:bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] text-[11px] font-bold cursor-pointer"
                  >
                    En 1 min
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickCountdown(15, 'minutos', 'Revisión rápida en finca')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F5F8F1] hover:bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] text-[11px] font-bold cursor-pointer"
                  >
                    En 15 min
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickCountdown(1, 'horas', 'Recordatorio de campo')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F5F8F1] hover:bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] text-[11px] font-bold cursor-pointer"
                  >
                    En 1 hora
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {RICE_REMINDER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className="p-3 rounded-lg border border-[#DCE6D0] bg-[#FAFBF7] hover:bg-[#EBF2DE] hover:border-[#8BAE5C] text-left transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-bold text-[#0F2417]">{preset.title}</div>
                    <div className="text-[11px] text-[#4E7428] mt-0.5">{preset.description}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Create / Edit Scheduler Form */}
          {showForm && canWriteFullOps && (
            <form
              onSubmit={handleSubmitForm}
              className="bg-white border border-[#8BAE5C] rounded-xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
                <h3 className="text-sm sm:text-base font-extrabold text-[#114C20]">
                  {editingReminderId
                    ? 'Editar Recordatorio Programado'
                    : 'Programar Nuevo Recordatorio de Actividad'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingReminderId(null);
                  }}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-[#64748B] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-[#1E293B] mb-1">Finca</label>
                  <select
                    value={form.fincaId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const nextFarm = farms.find((f) => f.id === nextId);
                      setForm((prev) => ({
                        ...prev,
                        fincaId: nextId,
                        campo: '',
                        baseSowingDate: nextFarm?.fechaSiembra || prev.baseSowingDate,
                      }));
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-[#FAFBF7] text-[#0F2417] font-semibold"
                  >
                    {farms.map((f, idx) => (
                      <option key={f.id} value={f.id}>
                        {getFarmDisplayName(f, idx)}
                        {f.fechaSiembra ? ` (Siembra: ${f.fechaSiembra})` : ''}
                      </option>
                    ))}
                    <option value="all">Todas las fincas</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#1E293B] mb-1">
                    Campo / Lote (opcional)
                  </label>
                  <input
                    type="text"
                    list="reminder-campos-list"
                    value={form.campo}
                    onChange={(e) => setForm((prev) => ({ ...prev, campo: e.target.value }))}
                    placeholder="Ej. Lote Norte, Campo 3..."
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-[#FAFBF7] text-[#0F2417]"
                  />
                  <datalist id="reminder-campos-list">
                    {(selectedFormFarm?.campos || []).map((c) => (
                      <option key={c.id} value={c.nombre} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-bold text-[#1E293B] mb-1">
                    Tipo de Actividad
                  </label>
                  <select
                    value={form.tipoActividad}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        tipoActividad: e.target.value as ReminderActivityType,
                      }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-[#FAFBF7] text-[#0F2417] font-semibold"
                  >
                    {REMINDER_ACTIVITY_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-[#1E293B] mb-1">
                    Actividad / Título del Recordatorio *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.titulo}
                    onChange={(e) => setForm((prev) => ({ ...prev, titulo: e.target.value }))}
                    placeholder="Ej. Control de maleza según programa"
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-[#FAFBF7] text-[#0F2417] font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#1E293B] mb-1">
                    Producto o Detalle Operativo (opcional)
                  </label>
                  <input
                    type="text"
                    value={form.producto}
                    onChange={(e) => setForm((prev) => ({ ...prev, producto: e.target.value }))}
                    placeholder="Ej. Herbicida + dosis o equipo (dron/mochila)"
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-[#FAFBF7] text-[#0F2417]"
                  />
                </div>
              </div>

              {/* Scheduling Mode Selector */}
              <div className="space-y-3 pt-1">
                <div className="text-xs font-bold text-[#1E293B]">
                  ¿Cuándo debe ejecutarse esta actividad?
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'segun_siembra' as const,
                      title: 'Según fecha de siembra',
                      desc: 'Ej. a los 6 días de sembrado el arroz',
                    },
                    {
                      id: 'fecha_exacta' as const,
                      title: 'Fecha y hora exacta',
                      desc: 'Elige día, hora y minuto específico',
                    },
                    {
                      id: 'en_intervalo' as const,
                      title: 'Dentro de un tiempo',
                      desc: 'Por minutos, horas, días, semanas o meses',
                    },
                  ].map((m) => {
                    const active = form.scheduleMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, scheduleMode: m.id }))}
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#E3F3DD] border-[#114C20] text-[#0F2417]'
                            : 'bg-[#FAFBF7] border-[#DCE6D0] text-[#334155] hover:bg-[#F1F6E8]'
                        }`}
                      >
                        <div className="text-xs font-bold">{m.title}</div>
                        <div className="text-[11px] text-[#64748B] mt-0.5">{m.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {form.scheduleMode === 'segun_siembra' && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-[#F5F8F1] border border-[#DCE6D0] text-xs">
                    <div>
                      <label className="block font-bold text-[#1E293B] mb-1">
                        Fecha de Siembra
                      </label>
                      <input
                        type="date"
                        value={form.baseSowingDate}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, baseSowingDate: e.target.value }))
                        }
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-[#1E293B] mb-1">
                        Tiempo después de siembra
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={form.offsetFromSowingValue}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            offsetFromSowingValue: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-white tabular-nums font-bold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-[#1E293B] mb-1">Unidad</label>
                      <select
                        value={form.offsetFromSowingUnit}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            offsetFromSowingUnit: e.target.value as ReminderTimeUnit,
                          }))
                        }
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-white font-semibold"
                      >
                        {REMINDER_TIME_UNIT_OPTIONS.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.plural}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-[#1E293B] mb-1">
                        Hora exacta del aviso
                      </label>
                      <input
                        type="time"
                        value={form.preferredTime}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, preferredTime: e.target.value }))
                        }
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-white tabular-nums font-semibold"
                      />
                    </div>
                  </div>
                )}

                {form.scheduleMode === 'fecha_exacta' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-[#F5F8F1] border border-[#DCE6D0] text-xs">
                    <div>
                      <label className="block font-bold text-[#1E293B] mb-1">
                        Fecha de la actividad
                      </label>
                      <input
                        type="date"
                        value={form.exactDateStr}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, exactDateStr: e.target.value }))
                        }
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-white tabular-nums font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-[#1E293B] mb-1">
                        Hora y minuto
                      </label>
                      <input
                        type="time"
                        value={form.preferredTime}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, preferredTime: e.target.value }))
                        }
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-white tabular-nums font-semibold"
                      />
                    </div>
                  </div>
                )}

                {form.scheduleMode === 'en_intervalo' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-[#F5F8F1] border border-[#DCE6D0] text-xs">
                    <div>
                      <label className="block font-bold text-[#1E293B] mb-1">Cantidad</label>
                      <input
                        type="number"
                        min="1"
                        value={form.intervalValue}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            intervalValue: Math.max(1, Number(e.target.value) || 1),
                          }))
                        }
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-white tabular-nums font-bold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-[#1E293B] mb-1">
                        Unidad de tiempo
                      </label>
                      <select
                        value={form.intervalUnit}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            intervalUnit: e.target.value as ReminderTimeUnit,
                          }))
                        }
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#C6D4B0] bg-white font-semibold"
                      >
                        {REMINDER_TIME_UNIT_OPTIONS.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.plural}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Advance Notice & Recurrence */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="p-3 rounded-lg bg-[#FAFBF7] border border-[#DCE6D0] space-y-2.5">
                  <label className="inline-flex items-center gap-2 font-bold text-[#0F2417] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.advanceNoticeEnabled}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, advanceNoticeEnabled: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#114C20]"
                    />
                    Enviar aviso anticipado antes de la fecha
                  </label>
                  {form.advanceNoticeEnabled && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-[#64748B] mb-1">
                          Cuánto tiempo antes
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={form.advanceNoticeValue}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              advanceNoticeValue: Math.max(1, Number(e.target.value) || 1),
                            }))
                          }
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#C6D4B0] bg-white tabular-nums font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#64748B] mb-1">Unidad</label>
                        <select
                          value={form.advanceNoticeUnit}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              advanceNoticeUnit: e.target.value as ReminderTimeUnit,
                            }))
                          }
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#C6D4B0] bg-white font-semibold"
                        >
                          {REMINDER_TIME_UNIT_OPTIONS.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.plural} antes
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-lg bg-[#FAFBF7] border border-[#DCE6D0] space-y-2.5">
                  <div className="font-bold text-[#0F2417] flex items-center gap-1.5">
                    <Repeat className="w-3.5 h-3.5 text-[#114C20]" />
                    Repetición del recordatorio
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={form.repeatFrequency}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          repeatFrequency: e.target.value as ReminderRepeatFrequency,
                        }))
                      }
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#C6D4B0] bg-white font-semibold"
                    >
                      {REMINDER_REPEAT_OPTIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    {form.repeatFrequency !== 'unica' && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[#64748B] shrink-0">Cada</span>
                        <input
                          type="number"
                          min="1"
                          value={form.repeatInterval}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              repeatInterval: Math.max(1, Number(e.target.value) || 1),
                            }))
                          }
                          className="w-20 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#C6D4B0] bg-white tabular-nums font-bold"
                        />
                        <span className="text-[11px] text-[#475569] font-semibold">
                          {
                            REMINDER_REPEAT_OPTIONS.find((r) => r.id === form.repeatFrequency)
                              ?.unitLabel
                          }
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Notas adicionales (opcional)
                </label>
                <input
                  type="text"
                  value={form.notas}
                  onChange={(e) => setForm((prev) => ({ ...prev, notas: e.target.value }))}
                  placeholder="Ej. Coordinar con el operador del dron o revisar nivel de agua"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-[#C6D4B0] bg-[#FAFBF7] text-xs"
                />
              </div>

              {/* Live Calculation Preview */}
              <div className="p-3.5 rounded-lg bg-[#EBF2DE] border border-[#B8CCA0] text-xs text-[#0F2417] space-y-1">
                <div className="font-extrabold text-[#114C20]">
                  Resumen exacto de notificación:
                </div>
                <div className="tabular-nums">
                  Fecha objetivo de la actividad:{' '}
                  <strong>{formatReminderDateTime(previewTimestamps.targetAt)}</strong>
                </div>
                {form.advanceNoticeEnabled && previewTimestamps.advanceTriggerAt && (
                  <div className="tabular-nums">
                    Primer aviso anticipado ({formatReminderUnitLabel(form.advanceNoticeValue, form.advanceNoticeUnit)} antes):{' '}
                    <strong>{formatReminderDateTime(previewTimestamps.advanceTriggerAt)}</strong>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingReminderId(null);
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-[#CBD5E1] text-xs font-bold text-[#475569] hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 py-2 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  {saving
                    ? 'Guardando...'
                    : editingReminderId
                    ? 'Actualizar Recordatorio'
                    : 'Guardar Recordatorio'}
                </button>
              </div>
            </form>
          )}

          {/* Filters Bar */}
          <div className="bg-white border border-[#D4DFC1] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1">
              {[
                { id: 'activos' as const, label: 'Activos y Pendientes' },
                { id: 'completados' as const, label: 'Completados' },
                { id: 'pausados' as const, label: 'Pausados' },
                { id: 'todos' as const, label: 'Todos' },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    statusFilter === st.id
                      ? 'bg-[#114C20] text-white'
                      : 'bg-[#FAFBF7] text-[#334155] hover:bg-[#EBF2DE]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Buscar finca, actividad o producto..."
              className="w-full sm:w-64 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#C6D4B0] bg-[#FAFBF7] text-xs"
            />
          </div>

          {/* Reminders List */}
          {filteredReminders.length === 0 ? (
            <div className="bg-white border border-dashed border-[#B8CCA0] rounded-xl p-8 text-center space-y-3">
              <BellOff className="w-8 h-8 text-[#64748B] mx-auto" />
              <div className="text-sm font-bold text-[#0F2417]">
                No hay recordatorios en esta vista
              </div>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                Programa recordatorios por fecha de siembra, hora, minuto, día, semana o mes para recibir avisos antes de cada aplicación o labor.
              </p>
              {canWriteFullOps && !showForm && (
                <button
                  type="button"
                  onClick={() => setShowForm(true)}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-[#114C20] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Programar primer recordatorio
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReminders.map((rem) => {
                const countdown = formatReminderCountdown(rem.nextTriggerAt, nowTickMs);
                const statusText =
                  rem.status === 'completado'
                    ? 'Completado'
                    : rem.status === 'pausado'
                    ? 'Pausado'
                    : rem.status === 'aviso_enviado'
                    ? 'Aviso enviado'
                    : 'Activo';
                const statusColor =
                  rem.status === 'completado'
                    ? 'text-[#16A34A]'
                    : rem.status === 'pausado'
                    ? 'text-[#64748B]'
                    : countdown.isOverdue
                    ? 'text-[#DC2626]'
                    : countdown.isSoon
                    ? 'text-[#D97706]'
                    : 'text-[#114C20]';

                return (
                  <div
                    key={rem.id}
                    className="bg-white border border-[#D4DFC1] rounded-xl p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-extrabold text-[#0F2417]">
                            {rem.titulo}
                          </h4>
                          <span className={`text-xs font-bold ${statusColor}`}>
                            · {statusText}
                          </span>
                        </div>
                        <div className="text-xs text-[#475569] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-semibold text-[#114C20]">
                            {rem.fincaNombre}
                          </span>
                          {rem.campo && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Campo: {rem.campo}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{getActivityTypeLabel(rem.tipoActividad)}</span>
                          {rem.producto && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Producto: {rem.producto}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {rem.nextTriggerAt && rem.status !== 'completado' && rem.status !== 'pausado' && (
                        <div className={`text-xs font-bold tabular-nums flex items-center gap-1 ${statusColor}`}>
                          <Clock className="w-3.5 h-3.5" />
                          {countdown.text}
                        </div>
                      )}
                    </div>

                    <div className="text-xs text-[#334155] flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                      <span>
                        Fecha programada: <strong>{formatReminderDateTime(rem.targetAt)}</strong>
                      </span>
                      {rem.scheduleMode === 'segun_siembra' && rem.offsetFromSowingValue !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            A los{' '}
                            {formatReminderUnitLabel(
                              rem.offsetFromSowingValue,
                              rem.offsetFromSowingUnit || 'dias'
                            )}{' '}
                            de siembra ({rem.baseSowingDate || '—'})
                          </span>
                        </>
                      )}
                      {rem.advanceNoticeEnabled && rem.advanceTriggerAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Aviso{' '}
                            {formatReminderUnitLabel(
                              rem.advanceNoticeValue,
                              rem.advanceNoticeUnit
                            )}{' '}
                            antes: {formatReminderDateTime(rem.advanceTriggerAt)}
                          </span>
                        </>
                      )}
                      {rem.repeatFrequency !== 'unica' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Repite cada {rem.repeatInterval}{' '}
                            {
                              REMINDER_REPEAT_OPTIONS.find((o) => o.id === rem.repeatFrequency)
                                ?.unitLabel
                            }
                          </span>
                        </>
                      )}
                    </div>

                    {rem.notas && (
                      <p className="text-xs text-[#64748B]">{rem.notas}</p>
                    )}

                    {/* Action Bar */}
                    <div className="pt-1 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9]">
                      {canWrite && rem.status !== 'completado' && (
                        <button
                          type="button"
                          onClick={() => void handleComplete(rem.id)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          Marcar Realizado
                        </button>
                      )}

                      {canWrite && rem.status !== 'completado' && (
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setSnoozePickerId((cur) => (cur === rem.id ? null : rem.id))
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#FAFBF7] hover:bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            Posponer
                          </button>
                          {snoozePickerId === rem.id && (
                            <div className="absolute left-0 top-10 z-30 bg-white border border-[#C6D4B0] rounded-lg shadow-lg p-1.5 flex flex-wrap gap-1 w-56">
                              {SNOOZE_PRESETS.map((sp) => (
                                <button
                                  key={sp.label}
                                  type="button"
                                  onClick={() => void handleSnooze(rem.id, sp.value, sp.unit)}
                                  className="px-2.5 py-1.5 rounded bg-[#FAFBF7] hover:bg-[#EBF2DE] text-[#114C20] text-[11px] font-bold cursor-pointer"
                                >
                                  +{sp.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {onOpenFarmModule && rem.fincaId && rem.fincaId !== 'all' && (
                        <button
                          type="button"
                          onClick={() => onOpenFarmModule(rem.fincaId, 'gastos', 'aplicaciones')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#FAFBF7] hover:bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] text-xs font-bold cursor-pointer"
                        >
                          Registrar en Aplicaciones
                        </button>
                      )}

                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => void handleTestReminder(rem)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#FAFBF7] hover:bg-[#EBF2DE] border border-[#DCE6D0] text-[#334155] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Probar aviso
                        </button>
                      )}

                      {canWriteFullOps && (
                        <>
                          {rem.status !== 'completado' && (
                            <button
                              type="button"
                              onClick={() => void handleTogglePause(rem)}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-lg hover:bg-slate-100 text-[#475569] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              {rem.status === 'pausado' ? (
                                <>
                                  <Play className="w-3.5 h-3.5" />
                                  Reanudar
                                </>
                              ) : (
                                <>
                                  <Pause className="w-3.5 h-3.5" />
                                  Pausar
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(rem)}
                            className="min-h-[36px] px-2.5 py-1.5 rounded-lg hover:bg-slate-100 text-[#475569] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteReminder(rem.id)}
                            className="min-h-[36px] px-2.5 py-1.5 rounded-lg hover:bg-red-50 text-red-700 text-xs font-semibold flex items-center gap-1 cursor-pointer ml-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Eliminar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RECEIVED ALERTS INBOX */}
      {activeTab === 'recibidos' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#D4DFC1] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
              <div>
                <h3 className="text-sm font-bold text-[#0F2417]">
                  Avisos de Recordatorios Recibidos
                </h3>
                <p className="text-xs text-[#64748B]">
                  Historial de notificaciones anticipadas, en fecha y recurrentes enviadas a pantalla.
                </p>
              </div>
              {unreadReminderCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    void api.markReminderNotificationsRead().then(onRefreshReminders)
                  }
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] text-[#114C20] text-xs font-bold cursor-pointer"
                >
                  Marcar todos como leídos
                </button>
              )}
            </div>

            {reminderNotifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                Aún no se ha disparado ningún recordatorio. Cuando llegue la hora o fecha anticipada programada aparecerá aquí y en tu pantalla.
              </div>
            ) : (
              <div className="space-y-2">
                {reminderNotifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`p-3 rounded-lg border space-y-1.5 ${
                      notif.isRead
                        ? 'bg-[#FAFBF7] border-[#DCE6D0]'
                        : 'bg-amber-50/70 border-amber-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="font-bold text-xs sm:text-sm text-[#0F2417]">
                        {notif.title}
                        {!notif.isRead && (
                          <span className="text-amber-700 font-bold ml-1.5">· Nuevo</span>
                        )}
                      </div>
                      <span className="text-[11px] text-[#64748B] tabular-nums">
                        {formatReminderDateTime(notif.triggeredAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#334155] leading-relaxed">
                      {notif.message}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!notif.isRead && (
                        <button
                          type="button"
                          onClick={() =>
                            void api
                              .markReminderNotificationsRead(notif.id)
                              .then(onRefreshReminders)
                          }
                          className="px-2.5 py-1 rounded bg-white border border-[#C6D4B0] text-[#114C20] text-[11px] font-bold cursor-pointer"
                        >
                          Marcar leído
                        </button>
                      )}
                      {canWrite && !notif.isCompleted && (
                        <button
                          type="button"
                          onClick={() => void handleComplete(notif.reminderId)}
                          className="px-2.5 py-1 rounded bg-[#114C20] text-white text-[11px] font-bold cursor-pointer"
                        >
                          Marcar actividad realizada
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void api
                            .deleteReminderNotification(notif.id)
                            .then(onRefreshReminders)
                        }
                        className="px-2.5 py-1 rounded hover:bg-red-50 text-red-700 text-[11px] font-semibold cursor-pointer ml-auto"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {weatherNotifications.length > 0 && (
            <div className="bg-white border border-[#D4DFC1] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
                <h3 className="text-sm font-bold text-[#0E56A3] flex items-center gap-1.5">
                  <CloudRain className="w-4 h-4" />
                  Alertas Climáticas Recientes ({weatherNotifications.length})
                </h3>
                {unreadWeatherCount > 0 && onMarkWeatherRead && (
                  <button
                    type="button"
                    onClick={() => void onMarkWeatherRead()}
                    className="text-xs font-bold text-[#0E56A3] underline cursor-pointer"
                  >
                    Marcar clima leído
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {weatherNotifications.slice(0, 8).map((wn) => (
                  <div
                    key={wn.id}
                    className="p-2.5 rounded-lg border border-[#DCE6D0] bg-[#FAFBF7] text-xs"
                  >
                    <div className="font-bold text-[#0F2417] flex items-center justify-between gap-2">
                      <span>{wn.title}</span>
                      <span className="text-[11px] font-normal text-[#64748B] tabular-nums">
                        {formatReminderDateTime(wn.createdAt)}
                      </span>
                    </div>
                    <p className="text-[#475569] mt-0.5">{wn.message}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SOUND & VIBRATION PREFERENCES */}
      {activeTab === 'preferencias' && (
        <NotificationPreferencesCard userId={userId} />
      )}
    </div>
  );
};
