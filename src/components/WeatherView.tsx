import React, { useMemo, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  CloudRain,
  Copy,
  Droplets,
  Mail,
  MapPin,
  MessageSquare,
  RefreshCw,
  Send,
  Settings2,
  Sun,
  Thermometer,
  Trash2,
  Volume2,
  Wind,
} from 'lucide-react';
import {
  Farm,
  FarmWeatherReport,
  WeatherAlertMessage,
  WeatherAlertSettings,
  WeatherAlertType,
} from '../types/agro';
import { api } from '../utils/api';
import { getFarmDisplayName } from '../utils/agroCalculations';
import { FarmLocationPickerModal } from './FarmLocationPickerModal';

interface WeatherViewProps {
  farms: Farm[];
  activeFarmId?: string | null;
  reports: FarmWeatherReport[];
  notifications: WeatherAlertMessage[];
  settings: WeatherAlertSettings;
  mapsApiKey: string;
  quotaExceeded: boolean;
  loading: boolean;
  canWrite: boolean;
  onRefreshAll: (forceRefresh?: boolean) => Promise<void>;
  onMarkRead: (id?: string) => Promise<void>;
  onDeleteNotification?: (id: string) => Promise<void>;
  onOpenSoundSettings?: () => void;
  onUpdateSettings: (next: Partial<WeatherAlertSettings>) => Promise<void>;
  onSendTestAlert: (farmId: string, scenario: WeatherAlertType) => Promise<void>;
  onFarmCoordinatesUpdated: () => Promise<void>;
}

function sanitizePhoneForWhatsApp(phone: string): string {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `1${digits}`;
  return digits;
}

export const WeatherView: React.FC<WeatherViewProps> = ({
  farms,
  activeFarmId,
  reports,
  notifications,
  settings,
  mapsApiKey,
  quotaExceeded,
  loading,
  canWrite,
  onRefreshAll,
  onMarkRead,
  onDeleteNotification,
  onOpenSoundSettings,
  onUpdateSettings,
  onSendTestAlert,
  onFarmCoordinatesUpdated,
}) => {
  const [selectedFarmId, setSelectedFarmId] = useState<string>(
    activeFarmId && activeFarmId !== 'all' ? activeFarmId : farms[0]?.id || ''
  );
  const [chartMode, setChartMode] = useState<'hourly' | 'daily'>('hourly');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [pickerFarm, setPickerFarm] = useState<Farm | null>(null);
  const [mapMarkerFarmId, setMapMarkerFarmId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Settings local form state
  const [thresholdInput, setThresholdInput] = useState<number>(
    settings.highRainProbThreshold || 65
  );
  const [whatsappInput, setWhatsappInput] = useState<string>(
    settings.whatsappPhone || ''
  );
  const [emailInput, setEmailInput] = useState<string>(
    settings.emailRecipient || ''
  );
  const [browserPush, setBrowserPush] = useState<boolean>(
    settings.browserNotificationsEnabled
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingScenario, setTestingScenario] = useState<WeatherAlertType | null>(
    null
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  React.useEffect(() => {
    setThresholdInput(settings.highRainProbThreshold || 65);
    setWhatsappInput(settings.whatsappPhone || '');
    setEmailInput(settings.emailRecipient || '');
    setBrowserPush(settings.browserNotificationsEnabled);
  }, [
    settings.highRainProbThreshold,
    settings.whatsappPhone,
    settings.emailRecipient,
    settings.browserNotificationsEnabled,
  ]);

  const effectiveFarmId = useMemo(() => {
    if (selectedFarmId && farms.some((f) => f.id === selectedFarmId)) {
      return selectedFarmId;
    }
    if (activeFarmId && activeFarmId !== 'all' && farms.some((f) => f.id === activeFarmId)) {
      return activeFarmId;
    }
    return farms[0]?.id || '';
  }, [selectedFarmId, activeFarmId, farms]);

  const currentFarmIndex = farms.findIndex((f) => f.id === effectiveFarmId);
  const currentFarm = currentFarmIndex >= 0 ? farms[currentFarmIndex] : null;
  const currentFarmDisplay = currentFarm
    ? getFarmDisplayName(currentFarm, currentFarmIndex)
    : 'Finca';

  const currentReport = useMemo(
    () => reports.find((r) => r.farmId === effectiveFarmId) || null,
    [reports, effectiveFarmId]
  );

  const positionedFarms = useMemo(
    () =>
      farms.filter(
        (f) =>
          typeof f.latitud === 'number' &&
          Number.isFinite(f.latitud) &&
          typeof f.longitud === 'number' &&
          Number.isFinite(f.longitud)
      ),
    [farms]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const handleSaveFarmLocation = async (
    lat: number,
    lng: number,
    label?: string
  ) => {
    if (!pickerFarm) return;
    try {
      await api.updateFarm(pickerFarm.id, {
        latitud: lat,
        longitud: lng,
        ...(label && !pickerFarm.direccion ? { direccion: label } : {}),
      });
      setPickerFarm(null);
      setFeedback('Ubicación guardada y pronóstico climático actualizado.');
      await onFarmCoordinatesUpdated();
      await onRefreshAll(true);
    } catch (err: any) {
      setFeedback(err?.message || 'No se pudo guardar la ubicación.');
    }
  };

  const handleCopyMessage = async (notif: WeatherAlertMessage) => {
    const body = `${notif.title}\n${notif.message}`;
    try {
      await navigator.clipboard.writeText(body);
      setCopiedId(notif.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSaveSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    try {
      if (
        browserPush &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        await Notification.requestPermission().catch(() => {});
      }
      await onUpdateSettings({
        highRainProbThreshold: thresholdInput,
        advanceDays: 2,
        whatsappPhone: whatsappInput,
        emailRecipient: emailInput,
        browserNotificationsEnabled: browserPush,
      });
      setFeedback('Preferencias de notificación climática guardadas.');
      await onRefreshAll(true);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTriggerTest = async (scenario: WeatherAlertType) => {
    if (!effectiveFarmId) return;
    setTestingScenario(scenario);
    setFeedback(null);
    try {
      await onSendTestAlert(effectiveFarmId, scenario);
      setFeedback('Alerta de prueba generada y enviada al buzón de mensajes.');
    } finally {
      setTestingScenario(null);
    }
  };

  // Hourly Chart geometry (48h+ focus)
  const hourlyPoints = useMemo(() => {
    if (!currentReport) return [];
    return currentReport.hourly.slice(0, 54);
  }, [currentReport]);

  const dailyPoints = useMemo(() => {
    if (!currentReport) return [];
    return currentReport.daily.slice(0, 7);
  }, [currentReport]);

  const effectiveMapsKey = (
    mapsApiKey ||
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
  const canRenderOverviewMap =
    Boolean(effectiveMapsKey) && !quotaExceeded && positionedFarms.length > 0;

  const mapDefaultCenter = useMemo(() => {
    if (
      currentFarm &&
      typeof currentFarm.latitud === 'number' &&
      typeof currentFarm.longitud === 'number'
    ) {
      return { lat: currentFarm.latitud, lng: currentFarm.longitud };
    }
    const first = positionedFarms[0];
    return first
      ? { lat: first.latitud as number, lng: first.longitud as number }
      : { lat: 19.18, lng: -70.25 };
  }, [currentFarm, positionedFarms]);

  const waTargetPhone = sanitizePhoneForWhatsApp(settings.whatsappPhone);
  const emailTarget = settings.emailRecipient.trim();

  // Chart SVG dimensions
  const svgW = 760;
  const svgH = 235;
  const padL = 42;
  const padR = 40;
  const padT = 20;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const maxHourlyMm = Math.max(
    6,
    ...hourlyPoints.map((p) => p.precipitationMm || 0)
  );
  const thresholdY =
    padT + plotH - ((settings.highRainProbThreshold || 65) / 100) * plotH;

  const activeHoverHourly =
    chartMode === 'hourly' && hoverIdx !== null && hourlyPoints[hoverIdx]
      ? hourlyPoints[hoverIdx]
      : hourlyPoints[0] || null;

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <section className="bg-white border border-[#DCE6D0] rounded-2xl p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#E1EEF9] border border-[#BED8F2] text-[#0E56A3] flex items-center justify-center shrink-0">
            <CloudRain className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F2417]">
              Predictor Climático y Alertas de Lluvia por Coordenadas
            </h2>
            <p className="text-xs text-[#475569]">
              Monitoreo en tiempo real de lluvia activa, probabilidad alta hoy y avisos automáticos con <strong>2 días de antelación (48h)</strong> según la ubicación exacta de cada finca.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {currentFarm && canWrite && (
            <button
              type="button"
              onClick={() => setPickerFarm(currentFarm)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] border border-[#B8CCA0] text-[#114C20] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-[#54AB2E]" />
              {typeof currentFarm.latitud === 'number'
                ? 'Ajustar Ubicación en Mapa'
                : 'Ubicar Finca en Mapa'}
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefreshAll(true)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Actualizando...' : 'Actualizar Pronóstico'}
          </button>
        </div>
      </section>

      {feedback && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium">
          {feedback}
        </div>
      )}

      {/* Farm Selector Strip */}
      <section className="flex flex-wrap items-center gap-2">
        {farms.map((farm, idx) => {
          const name = getFarmDisplayName(farm, idx);
          const rep = reports.find((r) => r.farmId === farm.id);
          const isSelected = farm.id === effectiveFarmId;
          const hasCoords =
            typeof farm.latitud === 'number' && typeof farm.longitud === 'number';
          const dotColor = !hasCoords
            ? 'bg-slate-400'
            : rep?.alerts.isRainingNow
            ? 'bg-red-500 animate-pulse'
            : rep?.alerts.hasHighRainToday
            ? 'bg-amber-500'
            : rep?.alerts.hasAdvance2DayAlert
            ? 'bg-sky-500'
            : 'bg-emerald-500';

          return (
            <button
              key={farm.id}
              type="button"
              onClick={() => {
                setSelectedFarmId(farm.id);
                setHoverIdx(null);
              }}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                isSelected
                  ? 'bg-[#114C20] text-white border-[#114C20] shadow-xs'
                  : 'bg-white text-[#1E293B] border-[#DCE6D0] hover:bg-[#F5F8F1]'
              }`}
            >
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
              <span>{name}</span>
              {rep ? (
                <span
                  className={`text-[11px] tabular-nums ${
                    isSelected ? 'text-[#DCE6CA]' : 'text-[#475569]'
                  }`}
                >
                  {Math.round(rep.current.temperatureC)}°C ·{' '}
                  {rep.alerts.isRainingNow
                    ? 'Lloviendo'
                    : `${rep.alerts.peakTodayProbPct}% hoy`}
                </span>
              ) : !hasCoords ? (
                <span
                  className={`text-[10px] ${
                    isSelected ? 'text-amber-200' : 'text-amber-700'
                  }`}
                >
                  Sin ubicación
                </span>
              ) : null}
            </button>
          );
        })}
      </section>

      {/* Unpositioned Farm Prompt */}
      {currentFarm &&
        (typeof currentFarm.latitud !== 'number' ||
          typeof currentFarm.longitud !== 'number') && (
          <section className="bg-[#FCF6E3] border border-[#E7CF8B] rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#7A520B] flex items-center gap-2">
                <MapPin className="w-4 h-4" />
                Finca “{currentFarmDisplay}” sin coordenadas registradas
              </h3>
              <p className="text-xs text-[#5E471C] max-w-2xl">
                Ubica esta finca en el mapa de Google o ingresa su latitud y longitud para activar las alertas de lluvia en tiempo real, las proyecciones a 48 horas y la gráfica de precipitaciones.
              </p>
            </div>
            {canWrite && (
              <button
                type="button"
                onClick={() => setPickerFarm(currentFarm)}
                className="min-h-[40px] px-4 rounded-xl bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MapPin className="w-4 h-4" />
                Ubicar en Mapa ahora
              </button>
            )}
          </section>
        )}

      {/* Main Forecast & Rain Chart Area for Selected Farm */}
      {currentReport && (
        <>
          {/* 3 Explicit Rain Trigger Status Cards + Current Conditions */}
          <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {/* Card 1: Condición Actual */}
            <div
              className={`rounded-2xl p-4 border shadow-2xs flex flex-col justify-between gap-2 ${
                currentReport.current.isRainingNow
                  ? 'bg-[#E3EFFC] border-[#7FB1EA]'
                  : 'bg-white border-[#DCE6D0]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                  Condición Actual
                </span>
                {currentReport.current.isRainingNow ? (
                  <CloudRain className="w-5 h-5 text-[#0E56A3]" />
                ) : (
                  <Sun className="w-5 h-5 text-amber-500" />
                )}
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-[#0F2417] tabular-nums">
                  {Math.round(currentReport.current.temperatureC)}°C
                </span>
                <span className="text-xs font-bold text-[#1E293B] truncate">
                  {currentReport.current.conditionLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#475569] tabular-nums">
                <span className="flex items-center gap-1">
                  <Droplets className="w-3.5 h-3.5 text-[#0E7AE6]" />
                  Hum: {Math.round(currentReport.current.humidityPct)}%
                </span>
                <span className="flex items-center gap-1">
                  <Wind className="w-3.5 h-3.5 text-[#64748B]" />
                  Viento: {Math.round(currentReport.current.windKmh)} km/h
                </span>
              </div>
            </div>

            {/* Card 2: ¿Está lloviendo ahora? */}
            <div
              className={`rounded-2xl p-4 border shadow-2xs flex flex-col justify-between gap-2 ${
                currentReport.alerts.isRainingNow
                  ? 'bg-red-50 border-red-300'
                  : 'bg-[#EBF2DE]/70 border-[#C6D4B0]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">
                  Estado de Lluvia Ahora
                </span>
                <BellRing
                  className={`w-4 h-4 ${
                    currentReport.alerts.isRainingNow
                      ? 'text-red-600 animate-bounce'
                      : 'text-[#54AB2E]'
                  }`}
                />
              </div>
              <div
                className={`text-lg font-extrabold ${
                  currentReport.alerts.isRainingNow ? 'text-red-800' : 'text-[#114C20]'
                }`}
              >
                {currentReport.alerts.isRainingNow
                  ? 'LLOVIENDO AHORA'
                  : 'Sin lluvia en este momento'}
              </div>
              <div className="text-[11px] text-[#475569] tabular-nums">
                Precipitación actual:{' '}
                <strong>{currentReport.current.precipitationMm.toFixed(1)} mm/h</strong> ·{' '}
                Coord: {currentReport.latitud.toFixed(4)}, {currentReport.longitud.toFixed(4)}
              </div>
            </div>

            {/* Card 3: Probabilidad Alta Hoy */}
            <div
              className={`rounded-2xl p-4 border shadow-2xs flex flex-col justify-between gap-2 ${
                currentReport.alerts.hasHighRainToday
                  ? 'bg-[#FCF0D2] border-[#E7BF63]'
                  : 'bg-white border-[#DCE6D0]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                  Probabilidad Máxima Hoy
                </span>
                <AlertTriangle
                  className={`w-4 h-4 ${
                    currentReport.alerts.hasHighRainToday
                      ? 'text-amber-700'
                      : 'text-[#64748B]'
                  }`}
                />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-[#0F2417] tabular-nums">
                  {currentReport.alerts.peakTodayProbPct}%
                </span>
                <span className="text-xs font-bold text-[#475569]">
                  {currentReport.alerts.hasHighRainToday
                    ? 'Probabilidad Alta'
                    : 'Riesgo moderado/bajo'}
                </span>
              </div>
              <div className="text-[11px] text-[#475569] tabular-nums">
                Acumulado 24h est.: <strong>{currentReport.alerts.todayRainMm} mm</strong> (umbral{' '}
                {settings.highRainProbThreshold}%)
              </div>
            </div>

            {/* Card 4: Alerta 2 Días Antes (+48h) */}
            <div
              className={`rounded-2xl p-4 border shadow-2xs flex flex-col justify-between gap-2 ${
                currentReport.alerts.hasAdvance2DayAlert
                  ? 'bg-[#E1EEF9] border-[#70ADE8]'
                  : 'bg-white border-[#DCE6D0]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#114378]">
                  Proyección a 2 Días (+48h)
                </span>
                <CloudRain className="w-4 h-4 text-[#0E7AE6]" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-[#0F2417] tabular-nums">
                  {currentReport.alerts.day2ProbPct}%
                </span>
                <span className="text-xs font-bold text-[#114378]">
                  {currentReport.alerts.hasAdvance2DayAlert
                    ? 'Alerta anticipada activa'
                    : 'Sin lluvia fuerte'}
                </span>
              </div>
              <div className="text-[11px] text-[#334155] tabular-nums">
                {currentReport.alerts.day2Label || 'Pasado mañana'} ·{' '}
                <strong>{currentReport.alerts.day2RainMm} mm</strong> proyectados
              </div>
            </div>
          </section>

          {/* Interactive SVG Rain Forecast Chart + Agronomic Recommendations */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left 8 cols: Rain Predictor Chart */}
            <div className="lg:col-span-8 bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#0F2417]">
                    Gráfica de Lluvia y Proyección ({currentFarmDisplay})
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    {chartMode === 'hourly'
                      ? 'Evolución hora por hora (próximas 54 horas) — probabilidad (%) y precipitación (mm).'
                      : 'Proyección de los próximos 7 días — resaltando la ventana de alerta de 2 días antes.'}
                  </p>
                </div>

                <div className="inline-flex rounded-lg bg-[#F5F8F1] border border-[#DCE6D0] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setChartMode('hourly');
                      setHoverIdx(null);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      chartMode === 'hourly'
                        ? 'bg-[#114C20] text-white'
                        : 'text-[#334155]'
                    }`}
                  >
                    Hora por hora (48h+)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChartMode('daily');
                      setHoverIdx(null);
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      chartMode === 'daily'
                        ? 'bg-[#114C20] text-white'
                        : 'text-[#334155]'
                    }`}
                  >
                    7 Días (Aviso 2d)
                  </button>
                </div>
              </div>

              {/* Interactive Hover Summary Strip */}
              {chartMode === 'hourly' && activeHoverHourly && (
                <div className="mb-3 px-3 py-2 rounded-xl bg-[#FAFBF7] border border-[#DCE6D0] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold text-[#114C20] tabular-nums">
                    {activeHoverHourly.hoursAhead === 0
                      ? 'AHORA'
                      : `+${activeHoverHourly.hoursAhead}h (${activeHoverHourly.dayLabel} ${activeHoverHourly.hourLabel})`}
                    {' · '}
                    <span className="font-normal text-[#334155]">
                      {activeHoverHourly.conditionLabel}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 tabular-nums text-[#1E293B]">
                    <span>
                      Prob. lluvia: <strong>{Math.round(activeHoverHourly.rainProbabilityPct)}%</strong>
                    </span>
                    <span>
                      Lluvia: <strong>{activeHoverHourly.precipitationMm.toFixed(1)} mm/h</strong>
                    </span>
                    <span className="flex items-center gap-1">
                      <Thermometer className="w-3.5 h-3.5 text-amber-600" />
                      <strong>{Math.round(activeHoverHourly.temperatureC)}°C</strong>
                    </span>
                  </div>
                </div>
              )}

              {chartMode === 'hourly' ? (
                <div className="w-full overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    className="w-full min-w-[540px] h-auto select-none"
                    role="img"
                    aria-label="Gráfica de probabilidad de lluvia y milímetros hora por hora"
                  >
                    <defs>
                      <linearGradient id="rainProbFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0E7AE6" stopOpacity="0.32" />
                        <stop offset="100%" stopColor="#0E7AE6" stopOpacity="0.03" />
                      </linearGradient>
                    </defs>

                    {/* +48h Advance Window Shade (hours 36 to 54) */}
                    {hourlyPoints.length > 36 && (
                      <rect
                        x={padL + (36 / Math.max(1, hourlyPoints.length - 1)) * plotW}
                        y={padT}
                        width={
                          ((hourlyPoints.length - 1 - 36) /
                            Math.max(1, hourlyPoints.length - 1)) *
                          plotW
                        }
                        height={plotH}
                        fill="#E1EEF9"
                        opacity="0.45"
                      />
                    )}

                    {/* Horizontal Gridlines */}
                    {[0, 25, 50, 75, 100].map((pct) => {
                      const y = padT + plotH - (pct / 100) * plotH;
                      return (
                        <g key={pct}>
                          <line
                            x1={padL}
                            y1={y}
                            x2={svgW - padR}
                            y2={y}
                            stroke="#E2E8F0"
                            strokeDasharray="3 3"
                          />
                          <text
                            x={padL - 6}
                            y={y + 3}
                            textAnchor="end"
                            fontSize="10"
                            fill="#64748B"
                          >
                            {pct}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Alert Threshold Dashed Line */}
                    <line
                      x1={padL}
                      y1={thresholdY}
                      x2={svgW - padR}
                      y2={thresholdY}
                      stroke="#D97706"
                      strokeWidth="1.4"
                      strokeDasharray="5 4"
                    />
                    <text
                      x={svgW - padR - 4}
                      y={thresholdY - 4}
                      textAnchor="end"
                      fontSize="9.5"
                      fontWeight="700"
                      fill="#B45309"
                    >
                      Umbral alerta ({settings.highRainProbThreshold}%)
                    </text>

                    {/* Precipitation mm Bars */}
                    {hourlyPoints.map((pt, idx) => {
                      const x =
                        padL +
                        (idx / Math.max(1, hourlyPoints.length - 1)) * plotW;
                      const barW = Math.max(4, plotW / Math.max(10, hourlyPoints.length) - 2);
                      const barH = (pt.precipitationMm / maxHourlyMm) * plotH;
                      return (
                        <rect
                          key={pt.timeIso + idx}
                          x={x - barW / 2}
                          y={padT + plotH - barH}
                          width={barW}
                          height={Math.max(0, barH)}
                          rx="2"
                          fill={pt.isRaining ? '#0E56A3' : '#60A5FA'}
                          opacity={0.75}
                        />
                      );
                    })}

                    {/* Probability Area + Line */}
                    {hourlyPoints.length > 1 && (
                      <>
                        <path
                          d={
                            hourlyPoints
                              .map((pt, idx) => {
                                const x =
                                  padL +
                                  (idx / (hourlyPoints.length - 1)) * plotW;
                                const y =
                                  padT +
                                  plotH -
                                  (pt.rainProbabilityPct / 100) * plotH;
                                return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                              })
                              .join(' ') +
                            ` L ${(padL + plotW).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${padL} ${(padT + plotH).toFixed(1)} Z`
                          }
                          fill="url(#rainProbFill)"
                        />
                        <path
                          d={hourlyPoints
                            .map((pt, idx) => {
                              const x =
                                padL +
                                (idx / (hourlyPoints.length - 1)) * plotW;
                              const y =
                                padT +
                                plotH -
                                (pt.rainProbabilityPct / 100) * plotH;
                              return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                            })
                            .join(' ')}
                          fill="none"
                          stroke="#0E7AE6"
                          strokeWidth="2.4"
                          strokeLinejoin="round"
                        />
                      </>
                    )}

                    {/* X-axis tick labels every 12h */}
                    {hourlyPoints.map((pt, idx) => {
                      if (idx !== 0 && idx % 12 !== 0 && idx !== hourlyPoints.length - 1)
                        return null;
                      const x =
                        padL +
                        (idx / Math.max(1, hourlyPoints.length - 1)) * plotW;
                      return (
                        <text
                          key={`lbl-${idx}`}
                          x={x}
                          y={svgH - 10}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight={idx === 0 || idx === 48 ? '700' : '500'}
                          fill={idx === 48 ? '#0E56A3' : '#475569'}
                        >
                          {idx === 0 ? 'Ahora' : idx === 48 ? '+48h (2d)' : `+${idx}h`}
                        </text>
                      );
                    })}

                    {/* Hover Guide + Interactive Hit Columns */}
                    {hourlyPoints.map((pt, idx) => {
                      const x =
                        padL +
                        (idx / Math.max(1, hourlyPoints.length - 1)) * plotW;
                      const y =
                        padT +
                        plotH -
                        (pt.rainProbabilityPct / 100) * plotH;
                      const isHovered = hoverIdx === idx;
                      const sliceW = plotW / Math.max(1, hourlyPoints.length);
                      return (
                        <g key={`hit-${idx}`}>
                          {isHovered && (
                            <>
                              <line
                                x1={x}
                                y1={padT}
                                x2={x}
                                y2={padT + plotH}
                                stroke="#114C20"
                                strokeWidth="1.2"
                                strokeDasharray="3 2"
                              />
                              <circle
                                cx={x}
                                cy={y}
                                r="4.5"
                                fill="#114C20"
                                stroke="#FFFFFF"
                                strokeWidth="1.5"
                              />
                            </>
                          )}
                          <rect
                            x={x - sliceW / 2}
                            y={padT}
                            width={sliceW}
                            height={plotH}
                            fill="transparent"
                            className="cursor-crosshair"
                            onMouseEnter={() => setHoverIdx(idx)}
                            onClick={() => setHoverIdx(idx)}
                          />
                        </g>
                      );
                    })}
                  </svg>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] mt-1">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="flex items-center gap-1.5">
                        <span className="w-3 h-1 bg-[#0E7AE6] rounded" />
                        Probabilidad de lluvia (%)
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 bg-[#0E56A3] rounded-xs" />
                        Precipitación (mm/h)
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-3 h-2.5 bg-[#E1EEF9] border border-[#9EC8F0] rounded-xs" />
                        Ventana de aviso 2 días antes (+48h)
                      </span>
                    </div>
                    <span className="text-[10px] text-[#64748B]">
                      Fuente: {currentReport.source === 'google_weather' ? 'Google Weather API' : 'Open-Meteo'}
                    </span>
                  </div>
                </div>
              ) : (
                /* 7-Day Daily Bars View (explicitly highlighting Day +2) */
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-2">
                  {dailyPoints.map((d) => {
                    const isDay2 = d.daysAhead === 2;
                    const barPct = Math.max(8, Math.min(100, d.rainProbabilityMaxPct));
                    return (
                      <div
                        key={d.dateIso}
                        className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 ${
                          isDay2
                            ? 'bg-[#E1EEF9] border-[#5CA4E8] ring-1 ring-[#0E7AE6]/30'
                            : 'bg-[#FAFBF7] border-[#DCE6D0]'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-extrabold text-[#0F2417]">
                            {d.dayLabel}
                          </div>
                          <div className="text-[10px] text-[#475569]">{d.shortDateLabel}</div>
                        </div>

                        <div className="h-24 flex items-end justify-center bg-white/80 rounded-lg p-1.5 border border-[#E2E8F0]">
                          <div
                            className={`w-full rounded-t-md transition-all ${
                              d.rainProbabilityMaxPct >= settings.highRainProbThreshold
                                ? 'bg-[#0E56A3]'
                                : d.willRain
                                ? 'bg-[#4BA1F2]'
                                : 'bg-[#8BAE5C]'
                            }`}
                            style={{ height: `${barPct}%` }}
                            title={`${d.rainProbabilityMaxPct}% · ${d.precipitationSumMm} mm`}
                          />
                        </div>

                        <div className="space-y-0.5 text-[11px] tabular-nums">
                          <div className="font-extrabold text-[#0F2417]">
                            {Math.round(d.rainProbabilityMaxPct)}% prob.
                          </div>
                          <div className="text-[#475569]">
                            {d.precipitationSumMm.toFixed(1)} mm
                          </div>
                          <div className="text-[10px] text-[#64748B]">
                            {Math.round(d.tempMinC)}° / {Math.round(d.tempMaxC)}°C
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right 4 cols: Agronomic Recommendations */}
            <div className="lg:col-span-4 bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-3">
              <div className="space-y-3">
                <h3 className="text-sm sm:text-base font-bold text-[#114C20] flex items-center gap-2">
                  <Droplets className="w-4 h-4 text-[#0E7AE6]" />
                  Recomendaciones Agronómicas
                </h3>
                <div className="space-y-2">
                  {currentReport.agronomicRecommendations.map((rec, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-xl bg-[#F5F8F1] border border-[#DCE6D0] text-xs text-[#1E293B] leading-relaxed"
                    >
                      {rec}
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-[#E2E8F0] text-[11px] text-[#64748B] flex items-center justify-between gap-2 tabular-nums">
                <span>
                  Lat: {currentReport.latitud.toFixed(4)} · Lng: {currentReport.longitud.toFixed(4)}
                </span>
                <span>
                  Actualizado:{' '}
                  {new Date(currentReport.updatedAt).toLocaleTimeString('es-DO', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Interactive Overview Map of Positioned Farms */}
      {canRenderOverviewMap && (
        <section className="bg-white border border-[#DCE6D0] rounded-2xl p-4 shadow-2xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0F2417] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#114C20]" />
              Mapa Climático de Fincas Ubicadas ({positionedFarms.length})
            </h3>
            <span className="text-[11px] text-[#475569]">
              Rojo: lloviendo ahora · Ámbar: lluvia alta hoy · Azul: alerta a 2 días · Verde: estable
            </span>
          </div>
          <div className="h-[260px] rounded-xl overflow-hidden border border-[#C6D4B0]">
            <APIProvider apiKey={effectiveMapsKey}>
              <GoogleMap
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                defaultCenter={mapDefaultCenter}
                defaultZoom={9}
                gestureHandling="greedy"
              >
                {positionedFarms.map((farm, idx) => {
                  const rep = reports.find((r) => r.farmId === farm.id);
                  const risk = rep?.alerts.overallRisk || 'estable';
                  const pinBg =
                    risk === 'lloviendo'
                      ? '#DC2626'
                      : risk === 'alto'
                      ? '#D97706'
                      : risk === 'precaucion_48h'
                      ? '#0E7AE6'
                      : '#114C20';
                  const displayName = getFarmDisplayName(farm, idx);

                  return (
                    <React.Fragment key={farm.id}>
                      <AdvancedMarker
                        position={{
                          lat: farm.latitud as number,
                          lng: farm.longitud as number,
                        }}
                        onClick={() => {
                          setSelectedFarmId(farm.id);
                          setMapMarkerFarmId(farm.id);
                        }}
                      >
                        <Pin
                          background={pinBg}
                          borderColor="#FFFFFF"
                          glyphColor="#FFFFFF"
                        />
                      </AdvancedMarker>
                      {mapMarkerFarmId === farm.id && (
                        <InfoWindow
                          position={{
                            lat: farm.latitud as number,
                            lng: farm.longitud as number,
                          }}
                          onCloseClick={() => setMapMarkerFarmId(null)}
                        >
                          <div className="text-xs text-[#0F172A] space-y-1 p-0.5">
                            <div className="font-bold text-[#114C20]">{displayName}</div>
                            {rep ? (
                              <>
                                <div>
                                  {Math.round(rep.current.temperatureC)}°C ·{' '}
                                  {rep.current.conditionLabel}
                                </div>
                                <div className="tabular-nums">
                                  Hoy: {rep.alerts.peakTodayProbPct}% · En 2 días:{' '}
                                  {rep.alerts.day2ProbPct}%
                                </div>
                              </>
                            ) : (
                              <div>Coordenadas registradas</div>
                            )}
                          </div>
                        </InfoWindow>
                      )}
                    </React.Fragment>
                  );
                })}
              </GoogleMap>
            </APIProvider>
          </div>
        </section>
      )}

      {/* Notifications Message Inbox + Alert Channels Settings */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Inbox */}
        <div className="lg:col-span-7 bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm sm:text-base font-bold text-[#0F2417] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#114C20]" />
              Buzón de Notificaciones por Mensaje
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums">
                  {unreadCount} nuevas
                </span>
              )}
            </h3>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkRead()}
                className="text-xs font-bold text-[#114C20] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Marcar todas como leídas
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#64748B] bg-[#FAFBF7] border border-dashed border-[#DCE6D0] rounded-xl">
              Aún no hay alertas emitidas. Cuando llueva en las coordenadas de una finca, suba la probabilidad hoy o se detecte lluvia con 2 días de antelación, aparecerá aquí tu notificación por mensaje.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {notifications.map((n) => {
                const badgeStyle =
                  n.alertType === 'raining_now'
                    ? 'bg-red-100 text-red-800 border-red-200'
                    : n.alertType === 'high_rain_today'
                    ? 'bg-amber-100 text-amber-900 border-amber-200'
                    : 'bg-sky-100 text-sky-900 border-sky-200';
                const typeLabel =
                  n.alertType === 'raining_now'
                    ? 'Lloviendo ahora'
                    : n.alertType === 'high_rain_today'
                    ? 'Probabilidad alta hoy'
                    : 'Aviso 2 días antes';
                const fullMsg = encodeURIComponent(`${n.title}\n${n.message}`);
                const waHref = waTargetPhone
                  ? `https://wa.me/${waTargetPhone}?text=${fullMsg}`
                  : `https://wa.me/?text=${fullMsg}`;
                const smsHref = settings.whatsappPhone
                  ? `sms:${settings.whatsappPhone}?body=${fullMsg}`
                  : `sms:?body=${fullMsg}`;
                const mailHref = `mailto:${encodeURIComponent(
                  emailTarget
                )}?subject=${encodeURIComponent(n.title)}&body=${fullMsg}`;

                return (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      n.isRead
                        ? 'bg-[#FAFBF7] border-[#E2E8F0]'
                        : 'bg-white border-[#8BAE5C] shadow-2xs'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${badgeStyle}`}
                          >
                            {typeLabel}
                          </span>
                          {!n.isRead && (
                            <span className="w-2 h-2 rounded-full bg-red-600" />
                          )}
                          <span className="text-[11px] text-[#64748B] tabular-nums">
                            {new Date(n.createdAt).toLocaleString('es-DO')}
                          </span>
                        </div>
                        <div className="text-xs sm:text-sm font-bold text-[#0F2417]">
                          {n.title}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => void onMarkRead(n.id)}
                            className="text-[11px] font-semibold text-[#114C20] hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            Leído
                          </button>
                        )}
                        {onDeleteNotification && (
                          <button
                            type="button"
                            onClick={() => void onDeleteNotification(n.id)}
                            title="Eliminar notificación"
                            className="text-[11px] font-semibold text-red-700 hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Eliminar
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-[#334155] leading-relaxed">
                      {n.message}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        Enviar WhatsApp
                      </a>
                      <a
                        href={smsHref}
                        className="px-2.5 py-1 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] text-[#114C20] border border-[#B8CCA0] text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                      >
                        <MessageSquare className="w-3 h-3" />
                        SMS
                      </a>
                      <a
                        href={mailHref}
                        className="px-2.5 py-1 rounded-lg bg-[#E1EEF9] hover:bg-[#CCE2F6] text-[#114378] border border-[#BED8F2] text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Mail className="w-3 h-3" />
                        Correo
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyMessage(n)}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#F1F5F9] text-[#334155] border border-[#CBD5E1] text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedId === n.id ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Settings & Test Alerts */}
        <div className="lg:col-span-5 bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
          <h3 className="text-sm sm:text-base font-bold text-[#0F2417] flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-[#114C20]" />
            Configurar Notificaciones y Pruebas
          </h3>

          <form onSubmit={handleSaveSettingsSubmit} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Umbral de probabilidad alta de lluvia ({thresholdInput}%)
              </label>
              <input
                type="range"
                min={30}
                max={95}
                step={5}
                value={thresholdInput}
                disabled={!canWrite}
                onChange={(e) => setThresholdInput(Number(e.target.value))}
                className="w-full accent-[#114C20]"
              />
              <div className="flex justify-between text-[10px] text-[#64748B] tabular-nums">
                <span>30% (sensible)</span>
                <span>65% (estándar)</span>
                <span>95% (solo muy segura)</span>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Teléfono WhatsApp / SMS para reenvío de alertas
              </label>
              <input
                type="text"
                disabled={!canWrite}
                value={whatsappInput}
                onChange={(e) => setWhatsappInput(e.target.value)}
                placeholder="Ej. 8095551234"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Correo de destino para avisos
              </label>
              <input
                type="email"
                disabled={!canWrite}
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="encargado@finca.com"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <label className="flex items-center gap-2 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={browserPush}
                onChange={(e) => setBrowserPush(e.target.checked)}
                className="w-4 h-4 accent-[#114C20]"
              />
              <span className="font-semibold text-[#1E293B]">
                Activar notificaciones de escritorio/navegador al detectar lluvia
              </span>
            </label>

            {canWrite && (
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full min-h-[38px] px-4 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {savingSettings ? 'Guardando...' : 'Guardar Configuración Climática'}
              </button>
            )}

            {onOpenSoundSettings && (
              <button
                type="button"
                onClick={onOpenSoundSettings}
                className="w-full min-h-[36px] px-3 rounded-lg border border-[#B8CCA0] bg-[#F5F8F1] hover:bg-[#EBF2DE] text-[#114C20] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Configurar sonido y vibración de alertas
              </button>
            )}
          </form>

          {canWrite && effectiveFarmId && (
            <div className="border-t border-[#E2E8F0] pt-3 space-y-2">
              <div className="text-[11px] font-bold text-[#114C20] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" />
                Probar envío de alerta por mensaje ({currentFarmDisplay}):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={testingScenario !== null}
                  onClick={() => void handleTriggerTest('raining_now')}
                  className="px-2.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                >
                  {testingScenario === 'raining_now' ? 'Enviando...' : 'Lloviendo ahora'}
                </button>
                <button
                  type="button"
                  disabled={testingScenario !== null}
                  onClick={() => void handleTriggerTest('high_rain_today')}
                  className="px-2.5 py-2 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                >
                  {testingScenario === 'high_rain_today' ? 'Enviando...' : 'Alta prob. hoy'}
                </button>
                <button
                  type="button"
                  disabled={testingScenario !== null}
                  onClick={() => void handleTriggerTest('advance_2_days')}
                  className="px-2.5 py-2 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                >
                  {testingScenario === 'advance_2_days' ? 'Enviando...' : 'Aviso 2 días antes'}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <FarmLocationPickerModal
        isOpen={Boolean(pickerFarm)}
        farmName={
          pickerFarm
            ? getFarmDisplayName(
                pickerFarm,
                farms.findIndex((f) => f.id === pickerFarm.id)
              )
            : undefined
        }
        initialLat={pickerFarm?.latitud}
        initialLng={pickerFarm?.longitud}
        mapsApiKey={mapsApiKey}
        quotaExceeded={quotaExceeded}
        onClose={() => setPickerFarm(null)}
        onConfirm={handleSaveFarmLocation}
      />
    </div>
  );
};
