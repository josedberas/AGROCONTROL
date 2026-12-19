import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  Clock,
  Droplets,
  Edit3,
  Fuel,
  Gauge,
  History,
  Loader2,
  MapPin,
  Plus,
  Power,
  RotateCcw,
  Settings2,
  ShieldAlert,
  Square,
  Trash2,
  TrendingDown,
  TrendingUp,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  Farm,
  PumpFuelAlertRecord,
  PumpFuelAuditSummary,
  PumpSessionRecord,
  PumpTankEventType,
  PumpTankLogRecord,
  UserAccount,
} from '../types/agro';
import { api } from '../utils/api';
import {
  ISEKI_DEFAULT_GALLONS_PER_HOUR,
  ISEKI_PUMP_BRAND,
  ISEKI_REF_GALLONS,
  ISEKI_REF_HOURS,
  evaluateTankPerformance,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
} from '../utils/agroCalculations';

interface PumpClockViewProps {
  farms: Farm[];
  sessions: PumpSessionRecord[];
  selectedFarmId: string;
  currentUser: UserAccount;
  fuelAudits?: PumpFuelAuditSummary[];
  fuelAlerts?: PumpFuelAlertRecord[];
  tankLogs?: PumpTankLogRecord[];
  onRefreshSessions: () => Promise<void> | void;
  onRefreshDataset: () => Promise<void> | void;
  onRefreshFuelAudit?: () => Promise<void> | void;
  onRefreshTankLogs?: () => Promise<void> | void;
}

function formatChronometer(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function formatDateTimeEs(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('es-DO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const PumpClockView: React.FC<PumpClockViewProps> = ({
  farms,
  sessions,
  selectedFarmId,
  currentUser,
  fuelAudits = [],
  fuelAlerts = [],
  tankLogs = [],
  onRefreshSessions,
  onRefreshDataset,
  onRefreshFuelAudit,
  onRefreshTankLogs,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const canOperatePump =
    isAdmin || currentUser.role === 'encargado' || Boolean(currentUser.hasPumpAccess);

  const pumpFarms = useMemo(
    () => farms.filter((f) => Boolean(f.usesPump)),
    [farms]
  );

  const [activePumpFarmId, setActivePumpFarmId] = useState<string>('');
  const [selectedCampo, setSelectedCampo] = useState<string>('');
  const [notaEncendido, setNotaEncendido] = useState<string>('');
  const [notaApagado, setNotaApagado] = useState<string>('');
  const [busyAction, setBusyAction] = useState<'start' | 'stop' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showAllFarmsHistory, setShowAllFarmsHistory] = useState<boolean>(false);
  const [showAdminManualControls, setShowAdminManualControls] = useState<boolean>(false);
  const [confirmResetCycleFarmId, setConfirmResetCycleFarmId] = useState<string | null>(
    null
  );
  const [resettingCycle, setResettingCycle] = useState<boolean>(false);
  const [markingAlertsRead, setMarkingAlertsRead] = useState<boolean>(false);

  // Live ticker every second while any pump is running
  const hasAnyRunning = useMemo(
    () => sessions.some((s) => s.status === 'running'),
    [sessions]
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!hasAnyRunning) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasAnyRunning]);

  // Sync active farm selection
  useEffect(() => {
    if (pumpFarms.length === 0) {
      setActivePumpFarmId('');
      return;
    }
    if (
      selectedFarmId &&
      selectedFarmId !== 'all' &&
      pumpFarms.some((f) => f.id === selectedFarmId)
    ) {
      setActivePumpFarmId(selectedFarmId);
      return;
    }
    if (!activePumpFarmId || !pumpFarms.some((f) => f.id === activePumpFarmId)) {
      setActivePumpFarmId(pumpFarms[0].id);
    }
  }, [pumpFarms, selectedFarmId, activePumpFarmId]);

  const activeFarm = useMemo(
    () => pumpFarms.find((f) => f.id === activePumpFarmId) || null,
    [pumpFarms, activePumpFarmId]
  );

  const activeFarmIndex = useMemo(
    () => farms.findIndex((f) => f.id === activePumpFarmId),
    [farms, activePumpFarmId]
  );

  const runningSession = useMemo(
    () =>
      sessions.find(
        (s) => s.fincaId === activePumpFarmId && s.status === 'running'
      ) || null,
    [sessions, activePumpFarmId]
  );

  // Admin quick config panel state (Iseki benchmark default: 14.27 gal / 44.67 h)
  const [configFarmId, setConfigFarmId] = useState<string>('');
  const [configUsesPump, setConfigUsesPump] = useState<boolean>(false);
  const [configGallonsPerHour, setConfigGallonsPerHour] = useState<string>(
    String(ISEKI_DEFAULT_GALLONS_PER_HOUR)
  );
  const [savingConfig, setSavingConfig] = useState<boolean>(false);

  // Admin Tank Refill / Consumption Control state
  const [tankFormOpen, setTankFormOpen] = useState<boolean>(false);
  const [editingTankId, setEditingTankId] = useState<string | null>(null);
  const [tankEventType, setTankEventType] = useState<PumpTankEventType>('recarga');
  const [tankFecha, setTankFecha] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [tankFechaFin, setTankFechaFin] = useState<string>('');
  const [tankEncargado, setTankEncargado] = useState<string>('');
  const [tankGallons, setTankGallons] = useState<string>(String(ISEKI_REF_GALLONS));
  const [tankHoursWorked, setTankHoursWorked] = useState<string>('0');
  const [tankEtapaCosecha, setTankEtapaCosecha] = useState<string>('');
  const [tankNotas, setTankNotas] = useState<string>('');
  const [savingTank, setSavingTank] = useState<boolean>(false);
  const [deleteTankTarget, setDeleteTankTarget] = useState<PumpTankLogRecord | null>(
    null
  );
  const [deletingTank, setDeletingTank] = useState<boolean>(false);
  const [tankHarvestFilter, setTankHarvestFilter] = useState<string>('all');
  const [tankChartMetric, setTankChartMetric] = useState<'efficiency' | 'rate'>(
    'efficiency'
  );
  const [selectedChartPointId, setSelectedChartPointId] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!isAdmin || farms.length === 0) return;
    const targetId =
      configFarmId && farms.some((f) => f.id === configFarmId)
        ? configFarmId
        : selectedFarmId &&
          selectedFarmId !== 'all' &&
          farms.some((f) => f.id === selectedFarmId)
        ? selectedFarmId
        : farms[0].id;
    const farm = farms.find((f) => f.id === targetId);
    if (farm) {
      if (configFarmId !== farm.id) setConfigFarmId(farm.id);
      setConfigUsesPump(Boolean(farm.usesPump));
      setConfigGallonsPerHour(
        String(
          Number(farm.pumpGallonsPerHour) > 0
            ? farm.pumpGallonsPerHour
            : ISEKI_DEFAULT_GALLONS_PER_HOUR
        )
      );
    }
  }, [isAdmin, farms, selectedFarmId, configFarmId]);

  const handleSelectConfigFarm = (farmId: string) => {
    setConfigFarmId(farmId);
    const farm = farms.find((f) => f.id === farmId);
    if (farm) {
      setConfigUsesPump(Boolean(farm.usesPump));
      setConfigGallonsPerHour(
        String(
          Number(farm.pumpGallonsPerHour) > 0
            ? farm.pumpGallonsPerHour
            : ISEKI_DEFAULT_GALLONS_PER_HOUR
        )
      );
    }
  };

  const configRateNum = Math.max(0, Number(configGallonsPerHour) || 0);
  const configHoursPerGallon = configRateNum > 0 ? 1 / configRateNum : 0;
  const configIsekiTankHours =
    configRateNum > 0 ? ISEKI_REF_GALLONS / configRateNum : 0;

  const handleIsekiTankHoursChange = (hoursText: string) => {
    const hrs = Number(hoursText);
    if (!hrs || hrs <= 0) return;
    const derivedGalPerHour = Math.round((ISEKI_REF_GALLONS / hrs) * 1000000) / 1000000;
    setConfigGallonsPerHour(String(derivedGalPerHour));
  };

  const handleApplyIsekiPreset = () => {
    setConfigUsesPump(true);
    setConfigGallonsPerHour(String(ISEKI_DEFAULT_GALLONS_PER_HOUR));
  };

  const handleSavePumpConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configFarmId) return;
    setSavingConfig(true);
    setError(null);
    setFeedback(null);
    try {
      const rate = Math.max(0, Number(configGallonsPerHour) || 0);
      await api.updateFarm(configFarmId, {
        usesPump: configUsesPump,
        pumpGallonsPerHour: rate,
      });
      await onRefreshDataset();
      await onRefreshSessions();
      if (onRefreshFuelAudit) await onRefreshFuelAudit();
      if (configUsesPump) {
        setActivePumpFarmId(configFarmId);
      }
      setFeedback('Configuración de bomba Iseki actualizada correctamente.');
    } catch (err: any) {
      setError(err?.message || 'Error al guardar configuración de la bomba.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleStartPump = async () => {
    if (!activeFarm || !canOperatePump || busyAction) return;
    setBusyAction('start');
    setError(null);
    setFeedback(null);
    try {
      await api.startPumpSession({
        fincaId: activeFarm.id,
        campo: selectedCampo,
        notaEncendido: notaEncendido.trim(),
      });
      setNotaEncendido('');
      await onRefreshSessions();
      setFeedback(
        'Bomba encendida. El reloj está midiendo las horas y el consumo estimado.'
      );
    } catch (err: any) {
      setError(err?.message || 'No se pudo encender la bomba.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStopPump = async () => {
    if (!runningSession || !canOperatePump || busyAction) return;
    setBusyAction('stop');
    setError(null);
    setFeedback(null);
    try {
      const res = await api.stopPumpSession(
        runningSession.id,
        notaApagado.trim()
      );
      setNotaApagado('');
      await onRefreshSessions();
      if (onRefreshFuelAudit) await onRefreshFuelAudit();
      setFeedback(
        `Bomba apagada. Tiempo trabajado: ${formatNumber(
          res.session.hoursWorked,
          2
        )} h · Consumo estimado: ${formatNumber(res.session.estimatedGallons, 2)} gal.`
      );
    } catch (err: any) {
      setError(err?.message || 'No se pudo apagar la bomba.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetFuelCycle = async (fincaId: string) => {
    if (!isAdmin || resettingCycle) return;
    setResettingCycle(true);
    setError(null);
    try {
      await api.resetPumpFuelAuditCycle(fincaId);
      setConfirmResetCycleFarmId(null);
      await onRefreshDataset();
      if (onRefreshFuelAudit) await onRefreshFuelAudit();
      setFeedback(
        'Ciclo de control de gasoil reiniciado a partir de este momento.'
      );
    } catch (err: any) {
      setError(err?.message || 'No se pudo reiniciar el ciclo de control.');
    } finally {
      setResettingCycle(false);
    }
  };

  const handleMarkAlertsRead = async (id?: string) => {
    if (!isAdmin || markingAlertsRead) return;
    setMarkingAlertsRead(true);
    try {
      await api.markPumpFuelAlertsRead(id);
      if (onRefreshFuelAudit) await onRefreshFuelAudit();
    } catch {
      // ignore
    } finally {
      setMarkingAlertsRead(false);
    }
  };

  // Admin: optional Cargar a Gasoil modal & delete confirmation modal
  const [gasoilModalSession, setGasoilModalSession] =
    useState<PumpSessionRecord | null>(null);
  const [gasoilForm, setGasoilForm] = useState({
    galonesConsumidos: '0',
    precioPorGalon: '290',
    equipo: 'Bomba de riego',
    actividad: 'Riego con bomba',
    descontableEncargado: false,
    observaciones: '',
  });
  const [submittingGasoil, setSubmittingGasoil] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<PumpSessionRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openGasoilModal = (s: PumpSessionRecord) => {
    setGasoilModalSession(s);
    setGasoilForm({
      galonesConsumidos: String(s.estimatedGallons || 0),
      precioPorGalon: '290',
      equipo: 'Bomba de riego',
      actividad: `Riego con bomba (${formatNumber(s.hoursWorked, 2)} h)`,
      descontableEncargado: false,
      observaciones: [s.notaEncendido, s.notaApagado].filter(Boolean).join(' · '),
    });
  };

  const handleSubmitGasoilLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gasoilModalSession) return;
    setSubmittingGasoil(true);
    setError(null);
    try {
      await api.linkPumpSessionGasoil(gasoilModalSession.id, {
        galonesConsumidos: Number(gasoilForm.galonesConsumidos) || 0,
        precioPorGalon: Number(gasoilForm.precioPorGalon) || 0,
        equipo: gasoilForm.equipo.trim() || 'Bomba de riego',
        actividad: gasoilForm.actividad.trim() || 'Riego con bomba',
        descontableEncargado: gasoilForm.descontableEncargado,
        observaciones: gasoilForm.observaciones.trim(),
      });
      setGasoilModalSession(null);
      await Promise.all([
        onRefreshSessions(),
        onRefreshDataset(),
        onRefreshFuelAudit ? onRefreshFuelAudit() : Promise.resolve(),
      ]);
      setFeedback('Consumo de la bomba registrado en el módulo de Gasoil.');
    } catch (err: any) {
      setError(err?.message || 'Error al cargar el consumo a Gasoil.');
    } finally {
      setSubmittingGasoil(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deletePumpSession(deleteTarget.id);
      setDeleteTarget(null);
      await onRefreshSessions();
      if (onRefreshFuelAudit) await onRefreshFuelAudit();
      setFeedback('Registro de bomba eliminado.');
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar el registro.');
    } finally {
      setDeleting(false);
    }
  };

  const elapsedMs = runningSession
    ? Math.max(0, nowMs - new Date(runningSession.startedAt).getTime())
    : 0;
  const elapsedHours = elapsedMs / 3600000;
  const activeRate = runningSession
    ? runningSession.gallonsPerHour
    : Number(activeFarm?.pumpGallonsPerHour || 0);
  const liveEstimatedGallons = elapsedHours * activeRate;

  const filteredHistory = useMemo(() => {
    if (showAllFarmsHistory || !activePumpFarmId) return sessions;
    return sessions.filter((s) => s.fincaId === activePumpFarmId);
  }, [sessions, showAllFarmsHistory, activePumpFarmId]);

  const completedSummary = useMemo(() => {
    const completed = filteredHistory.filter((s) => s.status === 'completed');
    const totalHours = completed.reduce((acc, s) => acc + (s.hoursWorked || 0), 0);
    const totalGallons = completed.reduce(
      (acc, s) => acc + (s.estimatedGallons || 0),
      0
    );
    return { count: completed.length, totalHours, totalGallons };
  }, [filteredHistory]);

  // Admin-only active audit & alerts
  const activeAudit = useMemo(
    () =>
      isAdmin
        ? fuelAudits.find((a) => a.fincaId === activePumpFarmId) || null
        : null,
    [isAdmin, fuelAudits, activePumpFarmId]
  );

  const unreadAdminAlerts = useMemo(
    () => (isAdmin ? fuelAlerts.filter((a) => !a.isRead) : []),
    [isAdmin, fuelAlerts]
  );

  // Admin Tank Logs computed collections, encargado suggestions, harvest summary & chart series
  const activeTankRate =
    activeRate > 0 ? activeRate : ISEKI_DEFAULT_GALLONS_PER_HOUR;

  const farmScopedTankLogs = useMemo(() => {
    if (!isAdmin) return [];
    if (showAllFarmsHistory || !activePumpFarmId) return tankLogs;
    return tankLogs.filter((t) => t.fincaId === activePumpFarmId);
  }, [isAdmin, tankLogs, showAllFarmsHistory, activePumpFarmId]);

  const tankHarvestStages = useMemo(() => {
    const set = new Set<string>();
    if (activeFarm?.etapaActual?.trim()) set.add(activeFarm.etapaActual.trim());
    for (const t of farmScopedTankLogs) {
      if (t.etapaCosecha?.trim()) set.add(t.etapaCosecha.trim());
    }
    return Array.from(set);
  }, [farmScopedTankLogs, activeFarm?.etapaActual]);

  const filteredTankLogs = useMemo(() => {
    if (tankHarvestFilter === 'all') return farmScopedTankLogs;
    return farmScopedTankLogs.filter(
      (t) => (t.etapaCosecha || '').trim() === tankHarvestFilter
    );
  }, [farmScopedTankLogs, tankHarvestFilter]);

  const encargadoSuggestions = useMemo(() => {
    const set = new Set<string>();
    if (activeFarm?.encargado?.trim()) set.add(activeFarm.encargado.trim());
    for (const s of sessions) {
      if (s.operatorName?.trim()) set.add(s.operatorName.trim());
    }
    for (const t of tankLogs) {
      if (t.encargadoName?.trim()) set.add(t.encargadoName.trim());
    }
    return Array.from(set);
  }, [activeFarm?.encargado, sessions, tankLogs]);

  const tankHarvestSummary = useMemo(() => {
    const closed = filteredTankLogs.filter(
      (t) => t.hoursWorked > 0 && t.gallons > 0
    );
    const totalGallons = closed.reduce((acc, t) => acc + t.gallons, 0);
    const totalHours = closed.reduce((acc, t) => acc + t.hoursWorked, 0);
    const totalExpectedHours = closed.reduce((acc, t) => acc + t.expectedHours, 0);
    const avgEfficiencyPct =
      totalExpectedHours > 0
        ? Math.round((totalHours / totalExpectedHours) * 1000) / 10
        : 0;
    const avgActualRateGph =
      totalHours > 0 ? Math.round((totalGallons / totalHours) * 10000) / 10000 : 0;
    const rindioCount = closed.filter((t) => t.yieldVerdict === 'rindio').length;
    const noRindioCount = closed.filter((t) => t.yieldVerdict === 'no_rindio').length;
    const enCursoCount = filteredTankLogs.filter(
      (t) => t.yieldVerdict === 'en_curso'
    ).length;

    const harvestStatus: 'mantuvo' | 'perdida' | 'pendiente' =
      closed.length === 0
        ? 'pendiente'
        : avgEfficiencyPct >= 95
        ? 'mantuvo'
        : 'perdida';

    return {
      closedCount: closed.length,
      totalGallons,
      totalHours,
      totalExpectedHours,
      avgEfficiencyPct,
      avgActualRateGph,
      rindioCount,
      noRindioCount,
      enCursoCount,
      harvestStatus,
    };
  }, [filteredTankLogs]);

  const tankChartPoints = useMemo(() => {
    return filteredTankLogs
      .filter((t) => t.hoursWorked > 0 && t.gallons > 0)
      .slice()
      .sort((a, b) => {
        if (a.fecha !== b.fecha) return a.fecha.localeCompare(b.fecha);
        return a.createdAt.localeCompare(b.createdAt);
      });
  }, [filteredTankLogs]);

  useEffect(() => {
    if (tankChartPoints.length === 0) {
      setSelectedChartPointId(null);
      return;
    }
    if (
      !selectedChartPointId ||
      !tankChartPoints.some((p) => p.id === selectedChartPointId)
    ) {
      setSelectedChartPointId(tankChartPoints[tankChartPoints.length - 1].id);
    }
  }, [tankChartPoints, selectedChartPointId]);

  const tankLivePreview = useMemo(() => {
    return evaluateTankPerformance({
      gallons: Number(tankGallons) || 0,
      hoursWorked: Number(tankHoursWorked) || 0,
      expectedRateGph: activeTankRate,
    });
  }, [tankGallons, tankHoursWorked, activeTankRate]);

  const computeClockHoursForWindow = (startDate: string, endDate?: string) => {
    if (!activeFarm || !startDate) return 0;
    const fromKey = startDate.slice(0, 10);
    const toKey = (endDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const sum = sessions
      .filter((s) => {
        if (s.fincaId !== activeFarm.id || s.status !== 'completed') return false;
        const d = s.startedAt.slice(0, 10);
        return d >= fromKey && d <= toKey;
      })
      .reduce((acc, s) => acc + (Number(s.hoursWorked) || 0), 0);
    return Math.round(sum * 100) / 100;
  };

  const openNewTankForm = (mode: PumpTankEventType = 'recarga') => {
    setEditingTankId(null);
    setTankEventType(mode);
    const today = new Date().toISOString().slice(0, 10);
    setTankFecha(today);
    setTankFechaFin(mode === 'tanque_gastado' ? today : '');
    setTankEncargado(activeFarm?.encargado || currentUser.name || '');
    setTankGallons(String(ISEKI_REF_GALLONS));
    setTankHoursWorked(mode === 'tanque_gastado' ? String(ISEKI_REF_HOURS) : '0');
    setTankEtapaCosecha(activeFarm?.etapaActual || '');
    setTankNotas('');
    setTankFormOpen(true);
  };

  const openEditTankForm = (
    t: PumpTankLogRecord,
    forceCloseSpent = false
  ) => {
    const today = new Date().toISOString().slice(0, 10);
    setEditingTankId(t.id);
    setTankEventType(forceCloseSpent ? 'tanque_gastado' : t.eventType);
    setTankFecha(t.fecha);
    const nextEndDate = forceCloseSpent ? t.fechaFin || today : t.fechaFin || '';
    setTankFechaFin(nextEndDate);
    setTankEncargado(t.encargadoName);
    setTankGallons(String(t.gallons));
    if (forceCloseSpent && t.hoursWorked <= 0) {
      const autoHours = computeClockHoursForWindow(t.fecha, nextEndDate || today);
      setTankHoursWorked(autoHours > 0 ? String(autoHours) : '');
    } else {
      setTankHoursWorked(String(t.hoursWorked));
    }
    setTankEtapaCosecha(t.etapaCosecha || activeFarm?.etapaActual || '');
    setTankNotas(t.notas || '');
    setTankFormOpen(true);
  };

  const handleSaveTankLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFarm || savingTank) return;
    const gallonsNum = Number(tankGallons);
    const hoursNum = Number(tankHoursWorked || 0);
    if (!Number.isFinite(gallonsNum) || gallonsNum <= 0) {
      setError('Ingresa una cantidad válida de galones (> 0).');
      return;
    }
    if (!Number.isFinite(hoursNum) || hoursNum < 0) {
      setError('Las horas trabajadas deben ser 0 o mayores.');
      return;
    }

    setSavingTank(true);
    setError(null);
    setFeedback(null);
    try {
      if (editingTankId) {
        await api.updatePumpTankLog(editingTankId, {
          eventType: tankEventType,
          fecha: tankFecha,
          fechaFin: tankFechaFin.trim() || null,
          encargadoName: tankEncargado.trim() || 'Encargado',
          pumpBrand: ISEKI_PUMP_BRAND,
          gallons: gallonsNum,
          hoursWorked: hoursNum,
          expectedRateGph: activeTankRate,
          etapaCosecha: tankEtapaCosecha.trim(),
          notas: tankNotas.trim(),
        });
        setFeedback('Registro de tanque actualizado correctamente.');
      } else {
        await api.createPumpTankLog({
          fincaId: activeFarm.id,
          eventType: tankEventType,
          fecha: tankFecha,
          fechaFin: tankFechaFin.trim() || null,
          encargadoName: tankEncargado.trim() || 'Encargado',
          pumpBrand: ISEKI_PUMP_BRAND,
          gallons: gallonsNum,
          hoursWorked: hoursNum,
          expectedRateGph: activeTankRate,
          etapaCosecha: tankEtapaCosecha.trim(),
          notas: tankNotas.trim(),
        });
        setFeedback(
          tankEventType === 'recarga'
            ? 'Recarga de tanque registrada en el historial.'
            : 'Tanque gastado registrado y evaluado contra el patrón Iseki.'
        );
      }
      setTankFormOpen(false);
      setEditingTankId(null);
      if (onRefreshTankLogs) await onRefreshTankLogs();
    } catch (err: any) {
      setError(err?.message || 'Error al guardar registro de tanque.');
    } finally {
      setSavingTank(false);
    }
  };

  const handleConfirmDeleteTank = async () => {
    if (!deleteTankTarget || deletingTank) return;
    setDeletingTank(true);
    setError(null);
    try {
      await api.deletePumpTankLog(deleteTankTarget.id);
      setDeleteTankTarget(null);
      if (onRefreshTankLogs) await onRefreshTankLogs();
      setFeedback('Registro de tanque enviado a la Papelera de reciclaje.');
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar el registro de tanque.');
    } finally {
      setDeletingTank(false);
    }
  };

  const renderIgnitionControlsBlock = () => {
    if (!activeFarm) return null;
    return !runningSession ? (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
        <div className="space-y-3 text-xs">
          <div className="bg-[#F5F8F1] border border-[#DCE6D0] rounded-xl p-4 space-y-2">
            <div className="text-sm font-bold text-[#114C20] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#4E7428]" />
              Listo para encender la bomba
            </div>
            <p className="text-[#475569] leading-relaxed">
              Al pulsar <strong>ENCENDER BOMBA</strong>, el reloj comienza a contar el tiempo de trabajo exacto y envía una notificación al administrador con tu nota de encendido.
            </p>
          </div>

          {activeFarm.campos.length > 0 && (
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Lote / Parcela de riego (opcional)
              </label>
              <select
                value={selectedCampo}
                onChange={(e) => setSelectedCampo(e.target.value)}
                disabled={!canOperatePump}
                className="w-full px-3 py-2 border border-[#CBD5E1] rounded-lg bg-white"
              >
                <option value="">Toda la finca / General</option>
                {activeFarm.campos.map((c) => (
                  <option key={c.id} value={c.nombre}>
                    {c.nombre} ({formatNumber(c.areaTareas, 0)} ta)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-semibold text-[#334155] mb-1">
              Nota al encender (opcional)
            </label>
            <input
              type="text"
              value={notaEncendido}
              onChange={(e) => setNotaEncendido(e.target.value)}
              disabled={!canOperatePump}
              placeholder="Ej: Tanque lleno, inicio riego lote sur"
              className="w-full px-3 py-2.5 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
            />
          </div>
        </div>

        <div className="flex flex-col items-center justify-center p-4 bg-[#FAFBF7] border border-[#DCE6D0] rounded-2xl space-y-3">
          <div className="text-3xl sm:text-4xl font-black text-[#64748B] tabular-nums tracking-wider">
            00:00:00
          </div>
          <button
            type="button"
            disabled={!canOperatePump || busyAction !== null}
            onClick={handleStartPump}
            className="w-full max-w-xs min-h-[64px] px-6 py-4 rounded-2xl bg-[#16A34A] hover:bg-[#15803D] active:scale-[0.99] text-white font-black text-base flex items-center justify-center gap-3 shadow-md cursor-pointer transition-all disabled:opacity-50"
          >
            {busyAction === 'start' ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <Power className="w-6 h-6" />
            )}
            <span>ENCENDER BOMBA</span>
          </button>
          {!canOperatePump && (
            <p className="text-[11px] text-amber-700 font-medium text-center">
              Tu usuario no tiene permiso para operar el reloj de la bomba.
            </p>
          )}
        </div>
      </div>
    ) : (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
        {/* Live Chronometer & Consumption */}
        <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between text-xs text-emerald-900">
            <span className="font-bold uppercase tracking-wider">
              Tiempo transcurrido
            </span>
            <span className="font-semibold">
              Inicio: {formatDateTimeEs(runningSession.startedAt)}
            </span>
          </div>

          <div className="text-4xl sm:text-5xl font-black text-[#114C20] tabular-nums tracking-wider text-center py-2">
            {formatChronometer(elapsedMs)}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white border border-emerald-200 rounded-xl p-3 text-center">
              <div className="text-[11px] font-semibold text-[#64748B]">
                Horas Trabajadas
              </div>
              <div className="text-xl font-extrabold text-[#114C20] tabular-nums mt-0.5">
                {formatNumber(elapsedHours, 2)} h
              </div>
            </div>
            <div className="bg-white border border-emerald-200 rounded-xl p-3 text-center">
              <div className="text-[11px] font-semibold text-[#64748B]">
                Gasoil Estimado
              </div>
              <div className="text-xl font-extrabold text-amber-700 tabular-nums mt-0.5">
                {formatNumber(liveEstimatedGallons, 2)} gal
              </div>
            </div>
          </div>

          <div className="text-xs text-[#334155] space-y-1 pt-1 border-t border-emerald-200/70">
            <div className="flex items-center gap-1.5">
              <UserIcon className="w-3.5 h-3.5 text-[#114C20]" />
              <span>
                Encendida por: <strong>{runningSession.operatorName}</strong>
                {runningSession.campo ? ` · Lote ${runningSession.campo}` : ''}
              </span>
            </div>
            {runningSession.notaEncendido && (
              <div className="text-[11px] text-[#475569] italic">
                Nota encendido: “{runningSession.notaEncendido}”
              </div>
            )}
          </div>
        </div>

        {/* Stop Button + Stop Note */}
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Nota al apagar (opcional)
            </label>
            <textarea
              rows={3}
              value={notaApagado}
              onChange={(e) => setNotaApagado(e.target.value)}
              disabled={!canOperatePump}
              placeholder="Ej: Riego completado sin novedades, nivel de combustible medio..."
              className="w-full px-3 py-2.5 border border-[#CBD5E1] rounded-xl bg-[#FAFBF7] text-xs"
            />
          </div>

          <button
            type="button"
            disabled={!canOperatePump || busyAction !== null}
            onClick={handleStopPump}
            className="w-full min-h-[64px] px-6 py-4 rounded-2xl bg-red-600 hover:bg-red-700 active:scale-[0.99] text-white font-black text-base flex items-center justify-center gap-3 shadow-md cursor-pointer transition-all disabled:opacity-50"
          >
            {busyAction === 'stop' ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <Square className="w-5 h-5 fill-white" />
            )}
            <span>APAGAR BOMBA Y REGISTRAR</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white border border-[#C6D4B0] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#114C20] text-white flex items-center justify-center shrink-0 shadow-xs">
            <Gauge className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#114C20]">
              {isAdmin
                ? 'Monitor de Bomba y Auditoría de Gasoil'
                : 'Reloj de la Bomba de Riego'}
            </h2>
            <p className="text-xs text-[#475569]">
              {isAdmin
                ? 'Visualiza el reloj operado por los encargados y verifica que los galones de gasoil registrados rindan las horas esperadas.'
                : 'Control de encendido y apagado exclusivo del encargado con cálculo automático de horas trabajadas y consumo estimado.'}
            </p>
          </div>
        </div>
        {hasAnyRunning && (
          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-extrabold">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 animate-pulse" />
            Bomba en marcha
          </span>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium">
          {feedback}
        </div>
      )}

      {/* Admin Quick Configuration for Farms Using Pump */}
      {isAdmin && farms.length > 0 && (
        <form
          onSubmit={handleSavePumpConfig}
          className="bg-[#F5F8F1] border border-[#C6D4B0] rounded-xl p-3.5 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#114C20]">
              <Settings2 className="w-4 h-4 text-[#4E7428]" />
              Configurar Bomba {ISEKI_PUMP_BRAND} y Rendimiento Esperado (Solo Administrador)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {configUsesPump && configRateNum > 0 && (
                <span className="text-[11px] font-bold text-[#114C20] bg-white border border-[#C6D4B0] rounded-lg px-2.5 py-1 tabular-nums">
                  1 gal = {formatNumber(configHoursPerGallon, 2)} h · Ref.{' '}
                  {ISEKI_REF_GALLONS} gal = {formatNumber(configIsekiTankHours, 2)} h
                </span>
              )}
              <button
                type="button"
                onClick={handleApplyIsekiPreset}
                className="px-2.5 py-1 rounded-lg bg-white border border-[#8BAE5C] hover:bg-[#EBF2DE] text-[#114C20] font-bold text-[11px] cursor-pointer"
              >
                Aplicar patrón {ISEKI_PUMP_BRAND} ({ISEKI_REF_GALLONS} gal / {ISEKI_REF_HOURS} h)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Finca
              </label>
              <select
                value={configFarmId}
                onChange={(e) => handleSelectConfigFarm(e.target.value)}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
              >
                {farms.map((f, idx) => (
                  <option key={f.id} value={f.id}>
                    {getFarmDisplayName(f, idx)}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white cursor-pointer min-h-[38px]">
              <input
                type="checkbox"
                checked={configUsesPump}
                onChange={(e) => setConfigUsesPump(e.target.checked)}
                className="w-4 h-4 accent-[#114C20]"
              />
              <span className="font-semibold text-[#114C20]">
                Esta finca usa bomba
              </span>
            </label>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Consumo (Galones / hora)
              </label>
              <input
                type="number"
                min="0"
                step="0.0001"
                value={configGallonsPerHour}
                onChange={(e) => setConfigGallonsPerHour(e.target.value)}
                disabled={!configUsesPump}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Horas por tanque ({ISEKI_REF_GALLONS} gal)
              </label>
              <input
                type="number"
                min="1"
                step="0.01"
                value={
                  configIsekiTankHours > 0
                    ? Math.round(configIsekiTankHours * 100) / 100
                    : ''
                }
                onChange={(e) => handleIsekiTankHoursChange(e.target.value)}
                disabled={!configUsesPump}
                placeholder={`Ej: ${ISEKI_REF_HOURS}`}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums disabled:opacity-60"
              />
            </div>

            <button
              type="submit"
              disabled={savingConfig}
              className="min-h-[38px] px-4 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {savingConfig ? 'Guardando...' : 'Guardar bomba'}
            </button>
          </div>
        </form>
      )}

      {/* Main Pump Control or Empty State */}
      {pumpFarms.length === 0 ? (
        <div className="bg-white border border-[#C6D4B0] rounded-xl p-6 text-center space-y-2">
          <Gauge className="w-9 h-9 text-[#4E7428] mx-auto opacity-80" />
          <h3 className="text-sm font-bold text-[#114C20]">
            No hay fincas configuradas con bomba de riego
          </h3>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            {isAdmin
              ? 'Activa la opción "Esta finca usa bomba" en el panel superior o en Parcelas / Lotes y define los galones estimados por hora.'
              : 'Solicita al administrador habilitar la bomba de riego en tu finca asignada para activar este reloj.'}
          </p>
        </div>
      ) : (
        <>
          {/* Farm Selector Tabs for Pump-Enabled Farms */}
          {pumpFarms.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              {pumpFarms.map((f) => {
                const idx = farms.findIndex((allF) => allF.id === f.id);
                const isRunningHere = sessions.some(
                  (s) => s.fincaId === f.id && s.status === 'running'
                );
                const farmAudit = isAdmin
                  ? fuelAudits.find((a) => a.fincaId === f.id)
                  : undefined;
                const hasAuditWarning =
                  farmAudit &&
                  ['underperforming', 'overperforming', 'missing_gasoil'].includes(
                    farmAudit.status
                  );
                const active = f.id === activePumpFarmId;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setActivePumpFarmId(f.id);
                      setSelectedCampo('');
                    }}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#114C20] text-white border-[#114C20]'
                        : 'bg-white text-[#114C20] border-[#C6D4B0] hover:bg-[#EBF2DE]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{getFarmDisplayName(f, idx >= 0 ? idx : undefined)}</span>
                    <span className="text-[10px] opacity-80 tabular-nums">
                      ({formatNumber(Number(f.pumpGallonsPerHour || 0), 2)} gal/h)
                    </span>
                    {isRunningHere && (
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    )}
                    {hasAuditWarning && (
                      <AlertTriangle
                        className={`w-3.5 h-3.5 ${
                          active ? 'text-amber-300' : 'text-red-600'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* ADMIN VIEW: Fuel Yield Audit & Live Pump Monitor (NEVER shown to encargados) */}
          {isAdmin && activeFarm && (
            <div className="space-y-4">
              {/* Live Monitor Strip + Discreet Admin Manual Override */}
              <div className="bg-white border-2 border-[#C6D4B0] rounded-2xl overflow-hidden shadow-xs">
                <div className="bg-[#114C20] text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Gauge className="w-5 h-5 text-[#A7E36A]" />
                    <div>
                      <div className="text-sm font-extrabold">
                        Monitor de Bomba ·{' '}
                        {getFarmDisplayName(
                          activeFarm,
                          activeFarmIndex >= 0 ? activeFarmIndex : undefined
                        )}
                      </div>
                      <div className="text-[11px] text-[#DCE6CA]">
                        Bomba {ISEKI_PUMP_BRAND} · Consumo:{' '}
                        <strong className="tabular-nums">
                          {formatNumber(activeRate, 4)} gal/h
                        </strong>
                        {activeRate > 0 && (
                          <>
                            {' '}
                            (1 gal = {formatNumber(1 / activeRate, 2)} h · {ISEKI_REF_GALLONS} gal ={' '}
                            {formatNumber(ISEKI_REF_GALLONS / activeRate, 2)} h)
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold flex items-center gap-1.5 ${
                        runningSession
                          ? 'bg-emerald-500 text-white'
                          : 'bg-white/15 text-[#EBF2DE]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          runningSession ? 'bg-white animate-ping' : 'bg-white/60'
                        }`}
                      />
                      {runningSession ? 'BOMBA ENCENDIDA' : 'BOMBA APAGADA'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAdminManualControls((v) => !v)}
                      className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer"
                    >
                      {showAdminManualControls
                        ? 'Ocultar control manual'
                        : 'Control manual Admin'}
                    </button>
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  {/* Live Visualization of Encargado Pump State */}
                  {runningSession ? (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                      <div>
                        <div className="text-[11px] font-bold uppercase text-emerald-800">
                          Encendida por encargado
                        </div>
                        <div className="text-sm font-extrabold text-[#114C20] mt-0.5">
                          {runningSession.operatorName}
                          {runningSession.campo ? ` · Lote ${runningSession.campo}` : ''}
                        </div>
                        <div className="text-[11px] text-[#475569]">
                          Desde: {formatDateTimeEs(runningSession.startedAt)}
                        </div>
                        {runningSession.notaEncendido && (
                          <div className="text-[11px] italic text-[#334155] mt-1">
                            “{runningSession.notaEncendido}”
                          </div>
                        )}
                      </div>
                      <div className="text-center">
                        <div className="text-[11px] font-semibold text-[#475569]">
                          Tiempo en marcha
                        </div>
                        <div className="text-3xl font-black text-[#114C20] tabular-nums">
                          {formatChronometer(elapsedMs)}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-center">
                        <div className="bg-white border border-emerald-200 rounded-lg p-2.5">
                          <div className="text-[10px] text-[#64748B] font-semibold">
                            Horas actuales
                          </div>
                          <div className="text-base font-extrabold text-[#114C20] tabular-nums">
                            {formatNumber(elapsedHours, 2)} h
                          </div>
                        </div>
                        <div className="bg-white border border-emerald-200 rounded-lg p-2.5">
                          <div className="text-[10px] text-[#64748B] font-semibold">
                            Gasoil est.
                          </div>
                          <div className="text-base font-extrabold text-amber-700 tabular-nums">
                            {formatNumber(liveEstimatedGallons, 2)} gal
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                      <span>
                        La bomba está apagada actualmente. El encargado puede encenderla desde su panel cuando inicie el riego.
                      </span>
                      <span className="font-bold text-[#114C20] tabular-nums">
                        Acumulado: {formatNumber(completedSummary.totalHours, 2)} h ·{' '}
                        {formatNumber(completedSummary.totalGallons, 2)} gal est.
                      </span>
                    </div>
                  )}

                  {showAdminManualControls && (
                    <div className="pt-3 border-t border-[#E2E8F0]">
                      {renderIgnitionControlsBlock()}
                    </div>
                  )}
                </div>
              </div>

              {/* Gasoil Yield Audit Card (Admin Only) */}
              {activeAudit && (
                <div
                  className={`rounded-2xl border-2 p-4 sm:p-5 space-y-4 shadow-xs ${
                    activeAudit.status === 'underperforming' ||
                    activeAudit.status === 'missing_gasoil'
                      ? 'bg-red-50/70 border-red-300'
                      : activeAudit.status === 'overperforming'
                      ? 'bg-amber-50/70 border-amber-300'
                      : 'bg-white border-[#C6D4B0]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          activeAudit.status === 'underperforming' ||
                          activeAudit.status === 'missing_gasoil'
                            ? 'bg-red-600 text-white'
                            : activeAudit.status === 'overperforming'
                            ? 'bg-amber-600 text-white'
                            : 'bg-[#114C20] text-white'
                        }`}
                      >
                        {activeAudit.status === 'ok' ||
                        activeAudit.status === 'pending_hours' ? (
                          <Fuel className="w-5 h-5" />
                        ) : (
                          <ShieldAlert className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm sm:text-base font-extrabold text-[#0F2417]">
                            Auditoría de Rendimiento de Gasoil · {activeAudit.fincaNombre}
                          </h3>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                              activeAudit.status === 'underperforming' ||
                              activeAudit.status === 'missing_gasoil'
                                ? 'bg-red-600 text-white'
                                : activeAudit.status === 'overperforming'
                                ? 'bg-amber-600 text-white'
                                : activeAudit.status === 'pending_hours'
                                ? 'bg-sky-100 text-sky-900 border border-sky-300'
                                : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            }`}
                          >
                            {activeAudit.statusLabel}
                          </span>
                        </div>
                        <p className="text-xs text-[#334155] mt-1 leading-relaxed">
                          {activeAudit.statusDetail}
                        </p>
                        {activeAudit.auditResetAt && (
                          <p className="text-[11px] text-[#64748B] mt-0.5">
                            Ciclo auditado desde: {formatDateTimeEs(activeAudit.auditResetAt)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {unreadAdminAlerts.length > 0 && (
                        <button
                          type="button"
                          disabled={markingAlertsRead}
                          onClick={() => void handleMarkAlertsRead()}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#CBD5E1] hover:bg-slate-50 text-xs font-bold text-[#114C20] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCheck className="w-3.5 h-3.5 text-[#0EA5E9]" />
                          Marcar alertas leídas ({unreadAdminAlerts.length})
                        </button>
                      )}

                      {confirmResetCycleFarmId === activeAudit.fincaId ? (
                        <div className="flex items-center gap-1.5 bg-white border border-[#CBD5E1] rounded-lg px-2.5 py-1 text-xs">
                          <span className="font-semibold text-[#334155]">
                            ¿Reiniciar ciclo ahora?
                          </span>
                          <button
                            type="button"
                            disabled={resettingCycle}
                            onClick={() => void handleResetFuelCycle(activeAudit.fincaId)}
                            className="px-2 py-0.5 rounded bg-[#114C20] text-white font-bold cursor-pointer disabled:opacity-50"
                          >
                            {resettingCycle ? '...' : 'Sí'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmResetCycleFarmId(null)}
                            className="px-2 py-0.5 rounded border border-slate-300 text-slate-600 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmResetCycleFarmId(activeAudit.fincaId)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#8BAE5C] hover:bg-[#EBF2DE] text-xs font-bold text-[#114C20] flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reiniciar ciclo de tanque
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Audit KPI Grid */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-white border border-[#D4DFC1] rounded-xl p-3">
                      <div className="text-[11px] font-semibold text-[#64748B]">
                        Gasoil ingresado (Gastos)
                      </div>
                      <div className="text-lg font-extrabold text-[#114C20] tabular-nums mt-0.5">
                        {formatNumber(activeAudit.registeredGallons, 2)} gal
                      </div>
                      <div className="text-[10px] text-[#64748B] tabular-nums">
                        Debería rendir: {formatNumber(activeAudit.expectedHoursFromGallons, 2)} h
                      </div>
                    </div>

                    <div className="bg-white border border-[#D4DFC1] rounded-xl p-3">
                      <div className="text-[11px] font-semibold text-[#64748B]">
                        Horas en Reloj de Bomba
                      </div>
                      <div className="text-lg font-extrabold text-[#114C20] tabular-nums mt-0.5">
                        {formatNumber(activeAudit.pumpHours, 2)} h
                      </div>
                      <div className="text-[10px] text-[#64748B] tabular-nums">
                        Equivalente teórico: {formatNumber(activeAudit.expectedGallonsFromHours, 2)} gal
                      </div>
                    </div>

                    <div className="bg-white border border-[#D4DFC1] rounded-xl p-3">
                      <div className="text-[11px] font-semibold text-[#64748B]">
                        Desviación de Rendimiento
                      </div>
                      <div
                        className={`text-lg font-extrabold tabular-nums mt-0.5 ${
                          activeAudit.diffHours < -1
                            ? 'text-red-700'
                            : activeAudit.diffHours > 1
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {activeAudit.diffHours >= 0 ? '+' : ''}
                        {formatNumber(activeAudit.diffHours, 2)} h
                      </div>
                      <div className="text-[10px] text-[#64748B] tabular-nums">
                        {activeAudit.diffGallons >= 0 ? '+' : ''}
                        {formatNumber(activeAudit.diffGallons, 2)} gal ({formatNumber(activeAudit.deviationPct, 1)}%)
                      </div>
                    </div>

                    <div className="bg-white border border-[#D4DFC1] rounded-xl p-3">
                      <div className="text-[11px] font-semibold text-[#64748B]">
                        Referencia Bomba {ISEKI_PUMP_BRAND} ({ISEKI_REF_GALLONS} gal)
                      </div>
                      <div className="text-lg font-extrabold text-[#114C20] tabular-nums mt-0.5">
                        {formatNumber(
                          activeAudit.gallonsPerHour > 0
                            ? ISEKI_REF_GALLONS / activeAudit.gallonsPerHour
                            : ISEKI_REF_HOURS,
                          2
                        )}{' '}
                        h
                      </div>
                      <div className="text-[10px] text-[#64748B] tabular-nums">
                        1 gal = {formatNumber(activeAudit.hoursPerGallon, 2)} h ({formatNumber(activeAudit.gallonsPerHour, 4)} gal/h)
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Recent Admin Discrepancy Alerts History */}
              {fuelAlerts.length > 0 && (
                <div className="bg-white border border-[#D4DFC1] rounded-xl overflow-hidden">
                  <div className="bg-[#114C20] text-white px-4 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-300" />
                      Alertas de Escape o Desviación de Gasoil (Solo Administrador)
                    </span>
                    <span className="text-[11px] bg-white/15 px-2 py-0.5 rounded font-semibold">
                      {unreadAdminAlerts.length} sin leer
                    </span>
                  </div>
                  <div className="divide-y divide-[#E2E8F0] max-h-64 overflow-y-auto">
                    {fuelAlerts.slice(0, 12).map((al) => (
                      <div
                        key={al.id}
                        className={`p-3 flex flex-wrap items-start justify-between gap-2 text-xs ${
                          !al.isRead
                            ? al.severity === 'critical'
                              ? 'bg-red-50/80'
                              : 'bg-amber-50/80'
                            : 'bg-white'
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                                al.severity === 'critical'
                                  ? 'bg-red-600 text-white'
                                  : 'bg-amber-500 text-white'
                              }`}
                            >
                              {al.severity === 'critical' ? 'CRÍTICA' : 'ADVERTENCIA'}
                            </span>
                            <span className="font-extrabold text-[#0F2417]">
                              {al.title}
                            </span>
                            {!al.isRead && (
                              <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">
                                Nueva
                              </span>
                            )}
                          </div>
                          <p className="text-[#334155] leading-relaxed">{al.message}</p>
                          <div className="text-[10px] text-[#64748B] tabular-nums">
                            {formatDateTimeEs(al.createdAt)} · Ingresado:{' '}
                            {formatNumber(al.registeredGallons, 1)} gal · Reloj:{' '}
                            {formatNumber(al.pumpHours, 1)} h (Esperado:{' '}
                            {formatNumber(al.expectedHours, 1)} h)
                          </div>
                        </div>

                        {!al.isRead && (
                          <button
                            type="button"
                            onClick={() => void handleMarkAlertsRead(al.id)}
                            className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 text-[11px] font-bold text-[#114C20] cursor-pointer shrink-0"
                          >
                            Marcar leída
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ADMIN TANK REFILL & CONSUMPTION TRACKER + HARVEST EFFICIENCY CHART */}
              <div className="bg-white border border-[#C6D4B0] rounded-2xl overflow-hidden shadow-xs">
                <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE6D0] bg-[#FAFBF7] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-[#114C20] flex items-center gap-2">
                      <Fuel className="w-4 h-4 text-[#4E7428]" />
                      Control por Tanque y Rendimiento con Encargado · Bomba {ISEKI_PUMP_BRAND}
                    </h3>
                    <p className="text-[11px] text-[#475569] mt-0.5 tabular-nums">
                      Patrón {ISEKI_PUMP_BRAND}: {ISEKI_REF_GALLONS} gal = {ISEKI_REF_HOURS} h ({formatNumber(ISEKI_DEFAULT_GALLONS_PER_HOUR, 4)} gal/h) · Registra recargas y tanques gastados por fecha y encargado.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openNewTankForm('recarga')}
                      className="px-3 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Registrar Recarga
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewTankForm('tanque_gastado')}
                      className="px-3 py-1.5 rounded-lg bg-white border border-[#8BAE5C] hover:bg-[#EBF2DE] text-[#114C20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#4E7428]" />
                      Marcar Tanque Gastado
                    </button>
                  </div>
                </div>

                {/* Tank Entry / Edit Form */}
                {tankFormOpen && (
                  <form
                    onSubmit={handleSaveTankLog}
                    className="p-4 sm:p-5 bg-[#F5F8F1] border-b border-[#DCE6D0] space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-[#114C20]">
                        {editingTankId
                          ? 'Editar registro de tanque'
                          : tankEventType === 'recarga'
                          ? 'Nueva recarga de gasoil en bomba'
                          : 'Registrar tanque gastado y evaluar rendimiento'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setTankFormOpen(false);
                          setEditingTankId(null);
                        }}
                        className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[#475569] font-semibold cursor-pointer"
                      >
                        Cerrar
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Tipo de registro
                        </label>
                        <select
                          value={tankEventType}
                          onChange={(e) =>
                            setTankEventType(e.target.value as PumpTankEventType)
                          }
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white font-semibold text-[#114C20]"
                        >
                          <option value="recarga">Recarga de tanque</option>
                          <option value="tanque_gastado">Tanque gastado (evaluado)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Fecha inicio / recarga
                        </label>
                        <input
                          type="date"
                          required
                          value={tankFecha}
                          onChange={(e) => setTankFecha(e.target.value)}
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Fecha fin / se gastó (opcional)
                        </label>
                        <input
                          type="date"
                          value={tankFechaFin}
                          onChange={(e) => setTankFechaFin(e.target.value)}
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Encargado responsable
                        </label>
                        <input
                          type="text"
                          required
                          list="pump-tank-encargados"
                          value={tankEncargado}
                          onChange={(e) => setTankEncargado(e.target.value)}
                          placeholder="Nombre del encargado"
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                        />
                        <datalist id="pump-tank-encargados">
                          {encargadoSuggestions.map((name) => (
                            <option key={name} value={name} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="font-semibold text-[#334155]">
                            Galones cargados
                          </label>
                          <button
                            type="button"
                            onClick={() => setTankGallons(String(ISEKI_REF_GALLONS))}
                            className="text-[10px] font-bold text-[#114C20] hover:underline cursor-pointer"
                          >
                            Usar {ISEKI_REF_GALLONS} gal
                          </button>
                        </div>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          required
                          value={tankGallons}
                          onChange={(e) => setTankGallons(e.target.value)}
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="font-semibold text-[#334155]">
                            Horas rendidas (0 si inicia)
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const hrs = computeClockHoursForWindow(
                                tankFecha,
                                tankFechaFin || undefined
                              );
                              setTankHoursWorked(String(hrs));
                            }}
                            className="text-[10px] font-bold text-[#114C20] hover:underline cursor-pointer"
                          >
                            Calcular del reloj
                          </button>
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={tankHoursWorked}
                          onChange={(e) => setTankHoursWorked(e.target.value)}
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Cosecha / Etapa
                        </label>
                        <input
                          type="text"
                          list="pump-tank-etapas"
                          value={tankEtapaCosecha}
                          onChange={(e) => setTankEtapaCosecha(e.target.value)}
                          placeholder="Ej: 1ra Cosecha 2026"
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                        />
                        <datalist id="pump-tank-etapas">
                          {tankHarvestStages.map((st) => (
                            <option key={st} value={st} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Notas (opcional)
                        </label>
                        <input
                          type="text"
                          value={tankNotas}
                          onChange={(e) => setTankNotas(e.target.value)}
                          placeholder="Observación sobre el tanque o riego"
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                        />
                      </div>
                    </div>

                    {/* Live Yield Verdict Preview */}
                    <div
                      className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                        tankLivePreview.yieldVerdict === 'rindio'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : tankLivePreview.yieldVerdict === 'no_rindio'
                          ? 'bg-red-50 border-red-200 text-red-900'
                          : 'bg-white border-[#CBD5E1] text-[#334155]'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="font-extrabold">
                          {tankLivePreview.yieldVerdict === 'rindio'
                            ? 'Veredicto previo: Este tanque SÍ rindió lo esperado'
                            : tankLivePreview.yieldVerdict === 'no_rindio'
                            ? 'Veredicto previo: Este tanque NO rindió lo esperado'
                            : 'Tanque en curso (ingresa horas trabajadas al agotarse para evaluarlo)'}
                        </div>
                        <div className="text-[11px] tabular-nums">
                          Esperado {ISEKI_PUMP_BRAND}:{' '}
                          <strong>{formatNumber(tankLivePreview.expectedHours, 2)} h</strong> ·
                          Ingresado:{' '}
                          <strong>{formatNumber(Number(tankHoursWorked) || 0, 2)} h</strong>
                          {tankLivePreview.yieldVerdict !== 'en_curso' && (
                            <>
                              {' '}
                              · Eficiencia:{' '}
                              <strong>
                                {formatNumber(tankLivePreview.efficiencyPct, 1)}%
                              </strong>{' '}
                              ({formatNumber(tankLivePreview.actualRateGph, 4)} gal/h)
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={savingTank}
                        className="px-4 py-2 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold cursor-pointer disabled:opacity-60"
                      >
                        {savingTank
                          ? 'Guardando...'
                          : editingTankId
                          ? 'Guardar cambios'
                          : 'Guardar registro'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Harvest-End Average Summary Strip */}
                <div className="p-4 sm:p-5 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-bold text-[#114C20]">
                        Promedio al cierre de cosecha:
                      </span>
                      <select
                        value={tankHarvestFilter}
                        onChange={(e) => setTankHarvestFilter(e.target.value)}
                        className="px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white text-xs font-semibold text-[#334155]"
                      >
                        <option value="all">Todas las cosechas / etapas</option>
                        {tankHarvestStages.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="text-xs font-extrabold">
                      {tankHarvestSummary.harvestStatus === 'mantuvo' && (
                        <span className="text-emerald-700 inline-flex items-center gap-1.5">
                          <TrendingUp className="w-4 h-4" />
                          Estado de cosecha: Mantuvo niveles de eficiencia
                        </span>
                      )}
                      {tankHarvestSummary.harvestStatus === 'perdida' && (
                        <span className="text-red-700 inline-flex items-center gap-1.5">
                          <TrendingDown className="w-4 h-4" />
                          Estado de cosecha: Hay pérdida de eficiencia
                        </span>
                      )}
                      {tankHarvestSummary.harvestStatus === 'pendiente' && (
                        <span className="text-[#64748B]">
                          Pendiente de tanques cerrados para calcular promedio
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 4 Key Harvest KPIs */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3">
                      <div className="text-[11px] font-semibold text-[#64748B]">
                        Eficiencia promedio cosecha
                      </div>
                      <div
                        className={`text-xl font-extrabold tabular-nums mt-0.5 ${
                          tankHarvestSummary.closedCount === 0
                            ? 'text-[#64748B]'
                            : tankHarvestSummary.avgEfficiencyPct >= 95
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {tankHarvestSummary.closedCount > 0
                          ? `${formatNumber(tankHarvestSummary.avgEfficiencyPct, 1)}%`
                          : '—'}
                      </div>
                      <div className="text-[10px] text-[#64748B] tabular-nums">
                        Meta {ISEKI_PUMP_BRAND}: 100% (mín. 95%)
                      </div>
                    </div>

                    <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3">
                      <div className="text-[11px] font-semibold text-[#64748B]">
                        Consumo real promedio
                      </div>
                      <div className="text-xl font-extrabold text-[#114C20] tabular-nums mt-0.5">
                        {tankHarvestSummary.closedCount > 0
                          ? `${formatNumber(tankHarvestSummary.avgActualRateGph, 4)} gal/h`
                          : '—'}
                      </div>
                      <div className="text-[10px] text-[#64748B] tabular-nums">
                        Patrón {ISEKI_PUMP_BRAND}: {formatNumber(activeTankRate, 4)} gal/h
                      </div>
                    </div>

                    <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3">
                      <div className="text-[11px] font-semibold text-[#64748B]">
                        Acumulado evaluado
                      </div>
                      <div className="text-xl font-extrabold text-[#114C20] tabular-nums mt-0.5">
                        {formatNumber(tankHarvestSummary.totalHours, 1)} h
                      </div>
                      <div className="text-[10px] text-[#64748B] tabular-nums">
                        {formatNumber(tankHarvestSummary.totalGallons, 2)} gal · Esperado:{' '}
                        {formatNumber(tankHarvestSummary.totalExpectedHours, 1)} h
                      </div>
                    </div>

                    <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3">
                      <div className="text-[11px] font-semibold text-[#64748B]">
                        Evaluación por tanque
                      </div>
                      <div className="text-xl font-extrabold text-[#114C20] tabular-nums mt-0.5">
                        {tankHarvestSummary.rindioCount} / {tankHarvestSummary.closedCount}
                      </div>
                      <div className="text-[10px] text-[#64748B] tabular-nums">
                        {tankHarvestSummary.rindioCount} sí rindió ·{' '}
                        {tankHarvestSummary.noRindioCount} no rindió ·{' '}
                        {tankHarvestSummary.enCursoCount} en curso
                      </div>
                    </div>
                  </div>

                  {/* Interactive Line Chart: Efficiency & Consumption Fluctuations */}
                  <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-[#114C20]">
                        <Activity className="w-4 h-4 text-[#4E7428]" />
                        Gráfico de Línea · Fluctuaciones de{' '}
                        {tankChartMetric === 'efficiency'
                          ? 'Eficiencia (%)'
                          : 'Consumo (gal/h)'}
                      </div>
                      <div className="inline-flex rounded-lg border border-[#C6D4B0] bg-white p-0.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setTankChartMetric('efficiency')}
                          className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                            tankChartMetric === 'efficiency'
                              ? 'bg-[#114C20] text-white'
                              : 'text-[#475569] hover:text-[#114C20]'
                          }`}
                        >
                          Eficiencia (%)
                        </button>
                        <button
                          type="button"
                          onClick={() => setTankChartMetric('rate')}
                          className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                            tankChartMetric === 'rate'
                              ? 'bg-[#114C20] text-white'
                              : 'text-[#475569] hover:text-[#114C20]'
                          }`}
                        >
                          Consumo (gal/h)
                        </button>
                      </div>
                    </div>

                    {tankChartPoints.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[#64748B] space-y-2">
                        <p>
                          Aún no hay tanques cerrados con horas trabajadas para graficar la curva de eficiencia.
                        </p>
                        <button
                          type="button"
                          onClick={() => openNewTankForm('tanque_gastado')}
                          className="px-3 py-1.5 rounded-lg border border-[#8BAE5C] bg-white hover:bg-[#EBF2DE] text-[#114C20] font-bold text-xs cursor-pointer"
                        >
                          Registrar primer tanque evaluado
                        </button>
                      </div>
                    ) : (
                      (() => {
                        const W = 720;
                        const H = 220;
                        const PAD_L = 52;
                        const PAD_R = 24;
                        const PAD_T = 18;
                        const PAD_B = 34;
                        const plotW = W - PAD_L - PAD_R;
                        const plotH = H - PAD_T - PAD_B;

                        const values = tankChartPoints.map((p) =>
                          tankChartMetric === 'efficiency' ? p.efficiencyPct : p.actualRateGph
                        );
                        const refTarget =
                          tankChartMetric === 'efficiency' ? 100 : activeTankRate;
                        const refThreshold =
                          tankChartMetric === 'efficiency'
                            ? 95
                            : activeTankRate / 0.95;

                        const rawMin = Math.min(...values, refTarget, refThreshold);
                        const rawMax = Math.max(...values, refTarget, refThreshold);
                        const span = Math.max(
                          tankChartMetric === 'efficiency' ? 20 : 0.1,
                          rawMax - rawMin
                        );
                        const yMin = Math.max(0, rawMin - span * 0.18);
                        const yMax = rawMax + span * 0.18;

                        const xForIdx = (idx: number) => {
                          if (tankChartPoints.length === 1) return PAD_L + plotW / 2;
                          return (
                            PAD_L +
                            (idx / (tankChartPoints.length - 1)) * plotW
                          );
                        };
                        const yForVal = (val: number) =>
                          PAD_T + ((yMax - val) / (yMax - yMin || 1)) * plotH;

                        const polylinePoints = tankChartPoints
                          .map((p, i) => {
                            const v =
                              tankChartMetric === 'efficiency'
                                ? p.efficiencyPct
                                : p.actualRateGph;
                            return `${xForIdx(i).toFixed(1)},${yForVal(v).toFixed(1)}`;
                          })
                          .join(' ');

                        const yTicks = [0, 0.25, 0.5, 0.75, 1].map(
                          (ratio) => yMin + (yMax - yMin) * ratio
                        );

                        const activePoint =
                          tankChartPoints.find((p) => p.id === selectedChartPointId) ||
                          tankChartPoints[tankChartPoints.length - 1];

                        return (
                          <div className="space-y-2.5">
                            <div className="w-full overflow-x-auto">
                              <svg
                                viewBox={`0 0 ${W} ${H}`}
                                className="w-full min-w-[480px] h-52 select-none"
                                role="img"
                                aria-label="Gráfico de línea de eficiencia y consumo de gasoil de la bomba Iseki"
                              >
                                {/* Horizontal gridlines */}
                                {yTicks.map((tick, idx) => {
                                  const y = yForVal(tick);
                                  return (
                                    <g key={idx}>
                                      <line
                                        x1={PAD_L}
                                        y1={y}
                                        x2={W - PAD_R}
                                        y2={y}
                                        stroke="#E2E8F0"
                                        strokeWidth="1"
                                      />
                                      <text
                                        x={PAD_L - 8}
                                        y={y + 3.5}
                                        textAnchor="end"
                                        fontSize="10"
                                        fill="#64748B"
                                      >
                                        {tankChartMetric === 'efficiency'
                                          ? `${tick.toFixed(0)}%`
                                          : tick.toFixed(3)}
                                      </text>
                                    </g>
                                  );
                                })}

                                {/* Reference target line (100% or Iseki GPH) */}
                                <line
                                  x1={PAD_L}
                                  y1={yForVal(refTarget)}
                                  x2={W - PAD_R}
                                  y2={yForVal(refTarget)}
                                  stroke="#15803D"
                                  strokeWidth="1.5"
                                  strokeDasharray="5 4"
                                />
                                <text
                                  x={W - PAD_R - 4}
                                  y={Math.max(12, yForVal(refTarget) - 5)}
                                  textAnchor="end"
                                  fontSize="9.5"
                                  fontWeight="700"
                                  fill="#15803D"
                                >
                                  {tankChartMetric === 'efficiency'
                                    ? 'Meta Iseki 100%'
                                    : `Meta ${formatNumber(refTarget, 3)} gal/h`}
                                </text>

                                {/* Minimum threshold line (95%) */}
                                <line
                                  x1={PAD_L}
                                  y1={yForVal(refThreshold)}
                                  x2={W - PAD_R}
                                  y2={yForVal(refThreshold)}
                                  stroke="#D97706"
                                  strokeWidth="1.2"
                                  strokeDasharray="3 3"
                                />

                                {/* Data line */}
                                {tankChartPoints.length > 1 && (
                                  <polyline
                                    fill="none"
                                    stroke="#114C20"
                                    strokeWidth="2.5"
                                    strokeLinejoin="round"
                                    strokeLinecap="round"
                                    points={polylinePoints}
                                  />
                                )}

                                {/* Data points & X-axis labels */}
                                {tankChartPoints.map((p, idx) => {
                                  const val =
                                    tankChartMetric === 'efficiency'
                                      ? p.efficiencyPct
                                      : p.actualRateGph;
                                  const cx = xForIdx(idx);
                                  const cy = yForVal(val);
                                  const isGood = p.yieldVerdict === 'rindio';
                                  const isSelected = p.id === activePoint?.id;
                                  return (
                                    <g
                                      key={p.id}
                                      onClick={() => setSelectedChartPointId(p.id)}
                                      onMouseEnter={() => setSelectedChartPointId(p.id)}
                                      className="cursor-pointer"
                                    >
                                      {isSelected && (
                                        <circle
                                          cx={cx}
                                          cy={cy}
                                          r="9"
                                          fill={isGood ? '#BBF7D0' : '#FECACA'}
                                        />
                                      )}
                                      <circle
                                        cx={cx}
                                        cy={cy}
                                        r={isSelected ? '5.5' : '4.5'}
                                        fill={isGood ? '#16A34A' : '#DC2626'}
                                        stroke="#FFFFFF"
                                        strokeWidth="1.8"
                                      />
                                      <text
                                        x={cx}
                                        y={H - 10}
                                        textAnchor="middle"
                                        fontSize="10"
                                        fontWeight={isSelected ? '700' : '500'}
                                        fill={isSelected ? '#114C20' : '#64748B'}
                                      >
                                        {p.fecha.slice(5)}
                                      </text>
                                    </g>
                                  );
                                })}
                              </svg>
                            </div>

                            {activePoint && (
                              <div className="bg-white border border-[#DCE6D0] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="text-[#334155] tabular-nums">
                                  <strong className="text-[#114C20]">
                                    {formatDateDisplay(activePoint.fecha)}
                                  </strong>
                                  {' · '}Encargado:{' '}
                                  <strong>{activePoint.encargadoName}</strong>
                                  {' · '}
                                  {formatNumber(activePoint.gallons, 2)} gal en{' '}
                                  <strong>{formatNumber(activePoint.hoursWorked, 2)} h</strong>{' '}
                                  (esp. {formatNumber(activePoint.expectedHours, 2)} h)
                                  {' · '}
                                  {formatNumber(activePoint.actualRateGph, 4)} gal/h
                                </div>
                                <div
                                  className={`font-extrabold tabular-nums ${
                                    activePoint.yieldVerdict === 'rindio'
                                      ? 'text-emerald-700'
                                      : 'text-red-700'
                                  }`}
                                >
                                  {activePoint.yieldVerdict === 'rindio'
                                    ? `Sí rindió lo esperado (${formatNumber(activePoint.efficiencyPct, 1)}%)`
                                    : `No rindió lo esperado (${formatNumber(activePoint.efficiencyPct, 1)}%)`}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>

                  {/* Chronological Tank History Table */}
                  {filteredTankLogs.length === 0 ? (
                    <div className="p-4 text-center text-xs text-[#64748B] border border-dashed border-[#CBD5E1] rounded-xl">
                      No hay registros de recarga o tanque gastado todavía. Usa{' '}
                      <strong>Registrar Recarga</strong> o{' '}
                      <strong>Marcar Tanque Gastado</strong> para llevar el historial con el encargado.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-[#DCE6D0] rounded-xl">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-[#F5F8F1] text-[#114C20] border-b border-[#DCE6D0]">
                          <tr>
                            <th className="px-3 py-2.5 font-bold">Fecha / Tipo</th>
                            <th className="px-3 py-2.5 font-bold">Encargado</th>
                            <th className="px-3 py-2.5 font-bold text-right">Galones</th>
                            <th className="px-3 py-2.5 font-bold text-right">
                              Horas (Real / Esp.)
                            </th>
                            <th className="px-3 py-2.5 font-bold text-right">Consumo</th>
                            <th className="px-3 py-2.5 font-bold">
                              Veredicto para Encargado
                            </th>
                            <th className="px-3 py-2.5 font-bold text-right">Acción</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0] bg-white">
                          {filteredTankLogs.map((t) => (
                            <tr key={t.id} className="hover:bg-[#FAFBF7]">
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <div className="font-bold text-[#114C20] tabular-nums">
                                  {formatDateDisplay(t.fecha)}
                                  {t.fechaFin ? ` → ${formatDateDisplay(t.fechaFin)}` : ''}
                                </div>
                                <div className="text-[11px] text-[#64748B]">
                                  {t.eventType === 'tanque_gastado'
                                    ? 'Tanque gastado'
                                    : 'Recarga'}
                                  {t.etapaCosecha ? ` · ${t.etapaCosecha}` : ''}
                                  {showAllFarmsHistory ? ` · ${t.fincaNombre}` : ''}
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-semibold text-[#0F2417]">
                                  {t.encargadoName}
                                </div>
                                {t.notas && (
                                  <div className="text-[11px] text-[#64748B] truncate max-w-[180px]">
                                    {t.notas}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right font-bold text-[#0F2417] tabular-nums whitespace-nowrap">
                                {formatNumber(t.gallons, 2)} gal
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                                <span className="font-bold text-[#114C20]">
                                  {formatNumber(t.hoursWorked, 2)} h
                                </span>
                                <span className="text-[#64748B]">
                                  {' '}
                                  / {formatNumber(t.expectedHours, 2)} h
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-[#475569] whitespace-nowrap">
                                {t.hoursWorked > 0
                                  ? `${formatNumber(t.actualRateGph, 4)} gal/h`
                                  : '—'}
                              </td>
                              <td className="px-3 py-2.5">
                                {t.yieldVerdict === 'rindio' && (
                                  <div className="text-emerald-700 font-bold">
                                    Este tanque SÍ rindió lo esperado (
                                    {formatNumber(t.efficiencyPct, 1)}%)
                                  </div>
                                )}
                                {t.yieldVerdict === 'no_rindio' && (
                                  <div className="text-red-700 font-bold">
                                    Este tanque NO rindió lo esperado (
                                    {formatNumber(t.efficiencyPct, 1)}%)
                                  </div>
                                )}
                                {t.yieldVerdict === 'en_curso' && (
                                  <div className="text-amber-700 font-semibold">
                                    En curso (esperado ~{formatNumber(t.expectedHours, 2)} h)
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {t.yieldVerdict === 'en_curso' && (
                                    <button
                                      type="button"
                                      onClick={() => openEditTankForm(t, true)}
                                      className="px-2.5 py-1 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] border border-[#8BAE5C] text-[#114C20] font-bold text-[11px] cursor-pointer"
                                    >
                                      Cerrar tanque
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEditTankForm(t, false)}
                                    title="Editar registro"
                                    className="p-1.5 rounded hover:bg-[#EBF2DE] text-[#114C20] cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTankTarget(t)}
                                    title="Eliminar registro"
                                    className="p-1.5 rounded hover:bg-red-50 text-red-700 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ENCARGADO VIEW: Clean, Prominent Ignition Clock Controls */}
          {!isAdmin && activeFarm && (
            <div className="bg-white border-2 border-[#C6D4B0] rounded-2xl overflow-hidden shadow-xs">
              <div className="bg-[#114C20] text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gauge className="w-5 h-5 text-[#A7E36A]" />
                  <div>
                    <div className="text-sm font-extrabold">
                      {getFarmDisplayName(
                        activeFarm,
                        activeFarmIndex >= 0 ? activeFarmIndex : undefined
                      )}
                    </div>
                    <div className="text-[11px] text-[#DCE6CA]">
                      Consumo configurado:{' '}
                      <strong className="tabular-nums">
                        {formatNumber(activeRate, 2)} galones / hora
                      </strong>
                    </div>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-lg text-xs font-extrabold flex items-center gap-1.5 ${
                    runningSession
                      ? 'bg-emerald-500 text-white'
                      : 'bg-white/15 text-[#EBF2DE]'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      runningSession ? 'bg-white animate-ping' : 'bg-white/60'
                    }`}
                  />
                  {runningSession ? 'BOMBA ENCENDIDA' : 'BOMBA APAGADA'}
                </span>
              </div>

              <div className="p-5 sm:p-6">{renderIgnitionControlsBlock()}</div>
            </div>
          )}

          {/* Non-financial Totals Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-[#D4DFC1] rounded-xl p-3.5 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#EBF2DE] text-[#114C20] flex items-center justify-center shrink-0">
                <History className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] text-[#64748B] font-semibold">
                  Jornadas Completadas
                </div>
                <div className="text-lg font-extrabold text-[#114C20] tabular-nums">
                  {completedSummary.count}
                </div>
              </div>
            </div>
            <div className="bg-white border border-[#D4DFC1] rounded-xl p-3.5 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#EBF2DE] text-[#114C20] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] text-[#64748B] font-semibold">
                  Horas Acumuladas de Bomba
                </div>
                <div className="text-lg font-extrabold text-[#114C20] tabular-nums">
                  {formatNumber(completedSummary.totalHours, 2)} h
                </div>
              </div>
            </div>
            <div className="bg-white border border-[#D4DFC1] rounded-xl p-3.5 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <Droplets className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] text-[#64748B] font-semibold">
                  Consumo Estimado Total
                </div>
                <div className="text-lg font-extrabold text-amber-800 tabular-nums">
                  {formatNumber(completedSummary.totalGallons, 2)} gal
                </div>
              </div>
            </div>
          </div>

          {/* History Table */}
          <div className="bg-white border border-[#D4DFC1] rounded-xl overflow-hidden">
            <div className="bg-[#114C20] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold flex items-center gap-2">
                <History className="w-4 h-4" />
                Historial de Encendido y Apagado de Bomba
              </span>
              {pumpFarms.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowAllFarmsHistory((v) => !v)}
                  className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold cursor-pointer"
                >
                  {showAllFarmsHistory ? 'Solo finca actual' : 'Ver todas las fincas'}
                </button>
              )}
            </div>

            {filteredHistory.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                Aún no hay registros de encendido o apagado de bomba en esta finca.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-[#F5F8F1] text-[#114C20] border-b border-[#DCE6D0]">
                    <tr>
                      <th className="px-3 py-2.5 font-bold">Finca / Operador</th>
                      <th className="px-3 py-2.5 font-bold">Encendido</th>
                      <th className="px-3 py-2.5 font-bold">Apagado</th>
                      <th className="px-3 py-2.5 font-bold text-right">Horas</th>
                      <th className="px-3 py-2.5 font-bold text-right">Tasa (gal/h)</th>
                      <th className="px-3 py-2.5 font-bold text-right">
                        Galones Est.
                      </th>
                      <th className="px-3 py-2.5 font-bold">Notas</th>
                      {isAdmin && (
                        <th className="px-3 py-2.5 font-bold text-right">Acción</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {filteredHistory.map((s) => {
                      const isLive = s.status === 'running';
                      const liveHrs = isLive
                        ? Math.max(0, nowMs - new Date(s.startedAt).getTime()) /
                          3600000
                        : s.hoursWorked;
                      const liveGal = isLive
                        ? liveHrs * (s.gallonsPerHour || 0)
                        : s.estimatedGallons;
                      return (
                        <tr
                          key={s.id}
                          className={
                            isLive ? 'bg-emerald-50/50' : 'hover:bg-[#FAFBF7]'
                          }
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-bold text-[#114C20]">
                              {s.fincaNombre}
                              {s.campo ? ` · ${s.campo}` : ''}
                            </div>
                            <div className="text-[11px] text-[#64748B]">
                              {s.operatorName}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                            {formatDateTimeEs(s.startedAt)}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                            {isLive ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                En marcha
                              </span>
                            ) : (
                              formatDateTimeEs(s.stoppedAt)
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                            {formatNumber(liveHrs, 2)} h
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-[#475569]">
                            {formatNumber(s.gallonsPerHour, 2)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-extrabold text-amber-800 tabular-nums">
                            {formatNumber(liveGal, 2)} gal
                          </td>
                          <td className="px-3 py-2.5 max-w-[240px]">
                            {s.notaEncendido && (
                              <div className="text-[11px] text-[#334155]">
                                <strong className="text-emerald-800">Inicio:</strong>{' '}
                                {s.notaEncendido}
                              </div>
                            )}
                            {s.notaApagado && (
                              <div className="text-[11px] text-[#334155]">
                                <strong className="text-red-800">Fin:</strong>{' '}
                                {s.notaApagado}
                              </div>
                            )}
                            {!s.notaEncendido && !s.notaApagado && (
                              <span className="text-[#94A3B8]">—</span>
                            )}
                          </td>
                          {isAdmin && (
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {s.status === 'completed' && !s.gasoilRecordId && (
                                  <button
                                    type="button"
                                    onClick={() => openGasoilModal(s)}
                                    className="px-2.5 py-1 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] border border-[#8BAE5C] text-[#114C20] font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Fuel className="w-3 h-3" />
                                    Cargar a Gasoil
                                  </button>
                                )}
                                {s.gasoilRecordId && (
                                  <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" />
                                    En Gasoil
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(s)}
                                  title="Eliminar registro"
                                  className="p-1.5 rounded hover:bg-red-50 text-red-700 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Admin Modal: Link Pump Session to Gasoil Module */}
      {isAdmin && gasoilModalSession && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitGasoilLink}
            className="bg-white border border-[#C6D4B0] rounded-2xl max-w-md w-full overflow-hidden shadow-xl"
          >
            <div className="bg-[#114C20] text-white px-4 py-3 flex items-center justify-between">
              <span className="font-bold text-sm flex items-center gap-2">
                <Fuel className="w-4 h-4" />
                Cargar Consumo de Bomba a Gasoil
              </span>
              <button
                type="button"
                onClick={() => setGasoilModalSession(null)}
                className="p-1 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="bg-[#F5F8F1] border border-[#DCE6D0] rounded-lg p-2.5 text-[#114C20]">
                <div>
                  <strong>{gasoilModalSession.fincaNombre}</strong> ·{' '}
                  {formatNumber(gasoilModalSession.hoursWorked, 2)} horas trabajadas
                </div>
                <div className="text-[11px] text-[#475569]">
                  Estimado del reloj: {formatNumber(gasoilModalSession.estimatedGallons, 2)} gal (
                  {formatNumber(gasoilModalSession.gallonsPerHour, 2)} gal/h)
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Galones consumidos
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={gasoilForm.galonesConsumidos}
                    onChange={(e) =>
                      setGasoilForm({
                        ...gasoilForm,
                        galonesConsumidos: e.target.value,
                      })
                    }
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Precio por galón (RD$)
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={gasoilForm.precioPorGalon}
                    onChange={(e) =>
                      setGasoilForm({
                        ...gasoilForm,
                        precioPorGalon: e.target.value,
                      })
                    }
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#334155] mb-1">
                  Equipo
                </label>
                <input
                  type="text"
                  value={gasoilForm.equipo}
                  onChange={(e) =>
                    setGasoilForm({ ...gasoilForm, equipo: e.target.value })
                  }
                  className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#334155] mb-1">
                  Actividad
                </label>
                <input
                  type="text"
                  value={gasoilForm.actividad}
                  onChange={(e) =>
                    setGasoilForm({ ...gasoilForm, actividad: e.target.value })
                  }
                  className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gasoilForm.descontableEncargado}
                  onChange={(e) =>
                    setGasoilForm({
                      ...gasoilForm,
                      descontableEncargado: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-[#114C20]"
                />
                <span className="font-semibold text-[#334155]">
                  Descontable en liquidación de encargado
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGasoilModalSession(null)}
                  className="px-4 py-2 rounded-lg border border-[#CBD5E1] bg-white font-semibold text-[#475569] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingGasoil}
                  className="px-4 py-2 rounded-lg bg-[#114C20] text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {submittingGasoil ? 'Registrando...' : 'Registrar en Gasoil'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {isAdmin && deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#C6D4B0] rounded-xl max-w-sm w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-[#114C20]">
              Eliminar registro del reloj de bomba
            </h3>
            <p className="text-xs text-[#475569]">
              ¿Deseas eliminar la jornada del {formatDateTimeEs(deleteTarget.startedAt)} en{' '}
              <strong>{deleteTarget.fincaNombre}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Confirm Delete Tank Log Modal */}
      {isAdmin && deleteTankTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#C6D4B0] rounded-xl max-w-sm w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-[#114C20]">
              Eliminar registro de tanque de gasoil
            </h3>
            <p className="text-xs text-[#475569]">
              ¿Deseas enviar a la Papelera el registro del{' '}
              <strong>{formatDateDisplay(deleteTankTarget.fecha)}</strong> (
              {deleteTankTarget.encargadoName} ·{' '}
              {formatNumber(deleteTankTarget.gallons, 2)} gal)?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTankTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingTank}
                onClick={() => void handleConfirmDeleteTank()}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {deletingTank ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
