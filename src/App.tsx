import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  BellRing,
  BookOpenText,
  Camera,
  Check,
  ChevronDown,
  Clock,
  CloudRain,
  Download,
  Droplets,
  Edit3,
  FileSpreadsheet,
  FileText,
  Fuel,
  Gauge,
  Home,
  Landmark,
  Layers,
  Link2,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Mic,
  Plus,
  PlusCircle,
  Printer,
  ReceiptText,
  Scale,
  Search,
  Settings,
  Sparkles,
  Sprout,
  Trash2,
  Volume2,
  Wheat,
  X,
} from 'lucide-react';
import {
  ActivityReminder,
  ActivityReminderNotification,
  AgroDataset,
  CropKnowledgeItem,
  DailyLogRecord,
  DashboardFilters,
  ExpenseCategory,
  ExpenseDrilldownFilter,
  Farm,
  FarmWeatherReport,
  GasoilDrilldownFilter,
  IssuedReceiptRecord,
  ProductionDrilldownFilter,
  PumpFuelAlertRecord,
  PumpFuelAuditSummary,
  PumpSessionRecord,
  PumpTankLogRecord,
  ReceiptFormatTemplate,
  ReceiptVoucherData,
  RecycleBinItem,
  SettlementDrilldownFilter,
  StageActivityRule,
  UserAccount,
  VoiceNavigationTarget,
  WeatherAlertMessage,
  WeatherAlertSettings,
  WeatherAlertType,
} from './types/agro';
import { onIdTokenChanged, signOut } from 'firebase/auth';
import { auth } from './lib/firebase';
import { api, getAuthToken, setAuthToken } from './utils/api';
import {
  calculateCropAgeDays,
  extractTareasFromTabName,
  getFarmDisplayName,
  resolveEffectiveFarmArea,
} from './utils/agroCalculations';
import {
  FIXED_LOCAL_BACKUP_FILENAME,
  triggerExcelDownload,
} from './utils/excelExport';
import {
  AUTO_BACKUP_CHANGED_EVENT,
  buildFixedExcelBackup,
  computeDatasetSignature,
  getAutoBackupOnCloseEnabled,
  getLastDownloadedBackupSignature,
  isCloseAutoBackupPaused,
  loadLocalBackupFromIndexedDb,
  markBackupDownloadedNow,
  pauseCloseAutoBackupTemporarily,
  saveLocalBackupToIndexedDb,
  writeBufferToLinkedBackupFile,
} from './utils/localAutoBackup';
import {
  registerNotificationServiceWorker,
  sendMobileNotification,
  setNotificationPrefsUser,
} from './utils/notifications';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { ConsolidatedSummaryView } from './components/ConsolidatedSummaryView';
import { FieldHomeView } from './components/FieldHomeView';
import { ExpensesView } from './components/ExpensesView';
import { FinancingModuleView } from './components/FinancingModuleView';
import { ApplicationsView } from './components/ApplicationsView';
import { GasoilView } from './components/GasoilView';
import { ProductionView } from './components/ProductionView';
import { SettlementView } from './components/SettlementView';
import { FarmsView } from './components/FarmsView';
import { WeatherView } from './components/WeatherView';
import { DailyLogView } from './components/DailyLogView';
import { PumpClockView } from './components/PumpClockView';
import { ReportsHubView } from './components/ReportsHubView';
import { SettingsView } from './components/SettingsView';
import { AiAnalystView } from './components/AiAnalystView';
import { RecycleBinView } from './components/RecycleBinView';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { GlobalSearchHit } from './utils/globalSearch';
import { SwipeableNotificationItem } from './components/SwipeableNotificationItem';
import { VoiceModal } from './components/VoiceModal';
import { InvoiceOcrModal } from './components/InvoiceOcrModal';
import { PdfReportModal } from './components/PdfReportModal';
import { ReceiptVoucherModal } from './components/ReceiptVoucherModal';
import { PdfReportType } from './utils/pdfGenerator';
import {
  NotificationsCenterView,
  ReminderFormPrefill,
} from './components/NotificationsCenterView';
import { formatReminderCountdown, formatReminderDateTime } from './utils/reminderSchedule';
import { BUILT_IN_GOSEN_TEMPLATE } from './utils/receiptTemplates';
import ricePaddyBanner from './assets/images/rice_paddy_banner_1795657793243.jpg';

type PrimaryMenuKey =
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

type ExpenseSubTab = 'gastos' | 'aplicaciones' | 'gasoil' | 'financiamiento';
type IncomeSubTab = 'produccion' | 'liquidacion';

type AppNavSnapshot = {
  activeMenu: PrimaryMenuKey;
  expenseSubTab: ExpenseSubTab;
  incomeSubTab: IncomeSubTab;
  workspaceMode: 'farm' | 'general_all';
  fincaId: string;
};

const MoneyBagIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M9.5 3.5h5l-1.2 3h-2.6l-1.2-3Z"
      fill="currentColor"
      opacity="0.9"
    />
    <path
      d="M8.5 7.5C5.7 10 4.5 14 5.5 17.7 6.3 20 8.8 21 12 21s5.7-1 6.5-3.3C19.5 14 18.3 10 15.5 7.5h-7Z"
      fill="currentColor"
    />
    <text
      x="12"
      y="16.5"
      textAnchor="middle"
      fill="#114C20"
      fontSize="8.5"
      fontWeight="800"
    >
      $
    </text>
  </svg>
);

const SIDEBAR_ITEMS: {
  key: PrimaryMenuKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { key: 'inicio', label: 'Inicio', icon: Home },
  { key: 'gastos', label: 'Gastos', icon: ReceiptText },
  { key: 'ingresos', label: 'Ingresos', icon: MoneyBagIcon },
  { key: 'parcelas', label: 'Parcelas / Lotes', icon: MapPin },
  { key: 'bitacora', label: 'Bitácora Diaria', icon: BookOpenText },
  { key: 'reloj_bomba', label: 'Reloj de la Bomba', icon: Gauge },
  { key: 'clima', label: 'Clima y Lluvias', icon: CloudRain },
  { key: 'notificaciones', label: 'Notificaciones', icon: BellRing },
  { key: 'reportes', label: 'Reportes', icon: BarChart3 },
  { key: 'consultas_ia', label: 'Consultas IA', icon: Sparkles },
  { key: 'papelera', label: 'Papelera', icon: Trash2 },
  { key: 'configuracion', label: 'Configuración', icon: Settings },
];

function getInitials(name?: string): string {
  if (!name) return 'US';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [dataset, setDataset] = useState<AgroDataset | null>(null);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const queryVal = new URLSearchParams(window.location.search).get('invite');
    if (queryVal && queryVal.trim()) return queryVal.trim();
    const pathMatch = window.location.pathname.match(/^\/invite\/([^/]+)\/?$/i);
    return pathMatch?.[1] ? decodeURIComponent(pathMatch[1]).trim() : null;
  });
  const [inviteBannerDismissed, setInviteBannerDismissed] = useState(false);

  const [activeMenu, setActiveMenu] = useState<PrimaryMenuKey>('inicio');
  const [expenseSubTab, setExpenseSubTab] = useState<ExpenseSubTab>('gastos');
  const [incomeSubTab, setIncomeSubTab] = useState<IncomeSubTab>('produccion');
  const [workspaceMode, setWorkspaceMode] = useState<'farm' | 'general_all'>('farm');
  const [expensesOpenForm, setExpensesOpenForm] = useState(false);
  const [expenseDrilldown, setExpenseDrilldown] = useState<ExpenseDrilldownFilter | null>(null);
  const [productionDrilldown, setProductionDrilldown] =
    useState<ProductionDrilldownFilter | null>(null);
  const [gasoilDrilldown, setGasoilDrilldown] =
    useState<GasoilDrilldownFilter | null>(null);
  const [settlementDrilldown, setSettlementDrilldown] =
    useState<SettlementDrilldownFilter | null>(null);
  const [autoOpenFarmForm, setAutoOpenFarmForm] = useState(false);

  const [filters, setFilters] = useState<DashboardFilters>({
    fincaId: '',
    etapa: 'all',
    variedad: 'all',
    campo: 'all',
    fechaInicio: '',
    fechaFin: '',
  });

  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceModeHint, setVoiceModeHint] = useState<'crear_finca' | 'operacion'>('operacion');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfReportType, setPdfReportType] = useState<PdfReportType>('resumen_general');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [expandedWeatherAlertId, setExpandedWeatherAlertId] = useState<string | null>(null);
  const [renamingFarmId, setRenamingFarmId] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState('');
  const [renamingArea, setRenamingArea] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  // Weather & Google Maps state
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()
  );
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [weatherReports, setWeatherReports] = useState<FarmWeatherReport[]>([]);
  const [weatherNotifications, setWeatherNotifications] = useState<
    WeatherAlertMessage[]
  >([]);
  const [weatherSettings, setWeatherSettings] = useState<WeatherAlertSettings>({
    highRainProbThreshold: 65,
    advanceDays: 2,
    whatsappPhone: '',
    emailRecipient: '',
    browserNotificationsEnabled: true,
    updatedAt: '',
  });
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [floatingRainToast, setFloatingRainToast] =
    useState<WeatherAlertMessage | null>(null);
  const [floatingActivityToast, setFloatingActivityToast] = useState<{
    kind: 'bitacora' | 'bomba';
    title: string;
    preview: string;
    fincaId?: string;
  } | null>(null);
  const [dailyLogs, setDailyLogs] = useState<DailyLogRecord[]>([]);
  const [pumpSessions, setPumpSessions] = useState<PumpSessionRecord[]>([]);
  const [pumpTankLogs, setPumpTankLogs] = useState<PumpTankLogRecord[]>([]);
  const [pumpFuelAudits, setPumpFuelAudits] = useState<PumpFuelAuditSummary[]>([]);
  const [pumpFuelAlerts, setPumpFuelAlerts] = useState<PumpFuelAlertRecord[]>([]);
  const [recycleBinItems, setRecycleBinItems] = useState<RecycleBinItem[]>([]);
  const [recycleBinLoading, setRecycleBinLoading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [cropKnowledge, setCropKnowledge] = useState<CropKnowledgeItem[]>([]);
  const [stageRules, setStageRules] = useState<StageActivityRule[]>([]);
  const [pendingAiPrompt, setPendingAiPrompt] = useState<string | null>(null);
  const [receiptTemplates, setReceiptTemplates] = useState<ReceiptFormatTemplate[]>([
    BUILT_IN_GOSEN_TEMPLATE,
  ]);
  const [defaultReceiptTemplateId, setDefaultReceiptTemplateId] = useState<string>(
    BUILT_IN_GOSEN_TEMPLATE.id
  );
  const [issuedReceipts, setIssuedReceipts] = useState<IssuedReceiptRecord[]>([]);
  const [receiptVoucherModalData, setReceiptVoucherModalData] =
    useState<ReceiptVoucherData | null>(null);
  const [floatingPumpFuelToast, setFloatingPumpFuelToast] = useState<{
    fincaId?: string;
    title: string;
    preview: string;
  } | null>(null);
  const [activityReminders, setActivityReminders] = useState<ActivityReminder[]>([]);
  const [reminderNotifications, setReminderNotifications] = useState<
    ActivityReminderNotification[]
  >([]);
  const [floatingReminderToast, setFloatingReminderToast] =
    useState<ActivityReminderNotification | null>(null);
  const [reminderDraftPrefill, setReminderDraftPrefill] =
    useState<ReminderFormPrefill | null>(null);
  const shownReminderToastIdsRef = useRef<Set<string>>(new Set());

  // Mobile hardware Back button & in-app navigation history stack
  const [canGoBack, setCanGoBack] = useState(false);
  const navStackRef = useRef<AppNavSnapshot[]>([]);
  const lastNavSnapshotRef = useRef<AppNavSnapshot | null>(null);
  const isRestoringHistoryRef = useRef(false);
  const prevOverlayStateRef = useRef({
    receiptVoucher: false,
    pdf: false,
    camera: false,
    voice: false,
    search: false,
    drawer: false,
    alerts: false,
    account: false,
  });
  const liveNavCtxRef = useRef({
    activeMenu: 'inicio' as PrimaryMenuKey,
    receiptVoucherOpen: false,
    pdfOpen: false,
    cameraOpen: false,
    voiceOpen: false,
    searchOpen: false,
    mobileDrawerOpen: false,
    alertsOpen: false,
    accountMenuOpen: false,
  });

  // Automatic local fixed-name backup ("backup finca.xlsx") on edits & app close
  const [autoBackupOnClose, setAutoBackupOnClose] = useState<boolean>(() =>
    getAutoBackupOnCloseEnabled()
  );
  const [hasPendingLocalBackup, setHasPendingLocalBackup] = useState(false);
  const [downloadingFixedBackup, setDownloadingFixedBackup] = useState(false);
  const autoBackupOnCloseRef = useRef(autoBackupOnClose);
  const hasPendingLocalBackupRef = useRef(false);
  const cameraOpenRef = useRef(cameraOpen);
  const cachedBackupBufferRef = useRef<ArrayBuffer | null>(null);
  const cachedBackupSigRef = useRef<string | null>(null);
  const sessionBaselineSigRef = useRef<string | null>(null);

  useEffect(() => {
    autoBackupOnCloseRef.current = autoBackupOnClose;
  }, [autoBackupOnClose]);

  useEffect(() => {
    cameraOpenRef.current = cameraOpen;
  }, [cameraOpen]);

  useEffect(() => {
    const syncPrefs = () => {
      setAutoBackupOnClose(getAutoBackupOnCloseEnabled());
    };
    window.addEventListener(AUTO_BACKUP_CHANGED_EVENT, syncPrefs);
    return () => window.removeEventListener(AUTO_BACKUP_CHANGED_EVENT, syncPrefs);
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        const currentTok = getAuthToken();
        if (currentTok && currentTok.startsWith('enc.')) {
          setAuthReady(true);
          return;
        }
        try {
          const cookieSession = await api.me();
          if (!active) return;
          if (cookieSession?.user) {
            if (cookieSession.sessionToken) {
              setAuthToken(cookieSession.sessionToken);
            }
            setAuthError(null);
            setUser(cookieSession.user);
            setAuthReady(true);
            return;
          }
        } catch {
          // no active HttpOnly encargado cookie session
        }
        if (!active) return;
        setAuthToken(null);
        setUser(null);
        setDataset(null);
        setAuthReady(true);
        return;
      }
      try {
        const token = await fbUser.getIdToken();
        if (!active) return;
        setAuthToken(token);
        const res = await api.me();
        if (!active) return;
        setAuthError(null);
        setUser(res.user);
      } catch (err: any) {
        if (!active) return;
        const hasInviteParam =
          typeof window !== 'undefined' &&
          (Boolean(new URLSearchParams(window.location.search).get('invite')?.trim()) ||
            /^\/invite\/[^/]+/i.test(window.location.pathname));
        if (err?.status === 403 && hasInviteParam) {
          setUser(null);
          setAuthError(null);
        } else {
          setAuthToken(null);
          setUser(null);
          setAuthError(err?.message || 'No se pudo verificar tu sesión.');
        }
      } finally {
        if (active) setAuthReady(true);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const loadDataset = useCallback(async () => {
    try {
      const data = await api.getDataset();
      setDataset(data);
      setFilters((prev) => {
        if (workspaceMode === 'general_all') {
          return prev.fincaId === 'all'
            ? prev
            : { ...prev, fincaId: 'all', campo: 'all', variedad: 'all' };
        }
        if (
          prev.fincaId === 'all' ||
          !data.farms.some((f) => f.id === prev.fincaId)
        ) {
          return {
            ...prev,
            fincaId: data.farms[0]?.id || 'all',
            campo: 'all',
            variedad: 'all',
          };
        }
        return prev;
      });
    } catch (err: any) {
      if (err?.status === 401) {
        setAuthToken(null);
        setUser(null);
      }
    }
  }, [workspaceMode]);

  const fireBrowserNotification = useCallback(
    (notif: WeatherAlertMessage, enabledFlag: boolean) => {
      if (!enabledFlag) return;
      void sendMobileNotification(notif.title, notif.message, notif.id);
    },
    []
  );

  const refreshWeatherAll = useCallback(
    async (forceRefresh = false) => {
      setWeatherLoading(true);
      try {
        const res = await api.checkAllWeatherAlerts(forceRefresh);
        setWeatherReports(res.reports || []);
        setWeatherNotifications(res.notifications || []);
        if (res.settings) setWeatherSettings(res.settings);
        if (res.quotaExceeded) setQuotaExceeded(true);
        if (res.newNotifications && res.newNotifications.length > 0) {
          const newest = res.newNotifications[0];
          setFloatingRainToast(newest);
          fireBrowserNotification(
            newest,
            res.settings?.browserNotificationsEnabled ?? true
          );
        }
      } catch {
        // non-blocking weather fetch
      } finally {
        setWeatherLoading(false);
      }
    },
    [fireBrowserNotification]
  );

  const loadWeatherNotificationsOnly = useCallback(async () => {
    try {
      const res = await api.getWeatherNotifications();
      setWeatherNotifications(res.notifications || []);
      if (res.settings) setWeatherSettings(res.settings);
    } catch {
      // ignore
    }
  }, []);

  const loadDailyLogs = useCallback(async () => {
    try {
      const res = await api.listDailyLogs();
      setDailyLogs(res.logs || []);
    } catch {
      // ignore
    }
  }, []);

  const loadPumpSessions = useCallback(async () => {
    try {
      const res = await api.listPumpSessions();
      setPumpSessions(res.sessions || []);
    } catch {
      // ignore
    }
  }, []);

  const loadPumpFuelAudit = useCallback(async () => {
    if (user?.role !== 'admin') return;
    try {
      const res = await api.getPumpFuelAudit();
      setPumpFuelAudits(res.audits || []);
      setPumpFuelAlerts(res.alerts || []);
    } catch {
      // ignore
    }
  }, [user?.role]);

  const loadPumpTankLogs = useCallback(async () => {
    if (user?.role !== 'admin') return;
    try {
      const res = await api.listPumpTankLogs();
      setPumpTankLogs(res.logs || []);
    } catch {
      // ignore
    }
  }, [user?.role]);

  const loadRecycleBin = useCallback(async () => {
    setRecycleBinLoading(true);
    try {
      const res = await api.listRecycleBin();
      setRecycleBinItems(res.items || []);
    } catch {
      // ignore
    } finally {
      setRecycleBinLoading(false);
    }
  }, []);

  const loadIssuedReceipts = useCallback(async () => {
    try {
      const res = await api.listIssuedReceipts();
      setIssuedReceipts(res.receipts || []);
    } catch {
      // ignore
    }
  }, []);

  const notifyScreenForReminder = useCallback(
    (notif: ActivityReminderNotification) => {
      if (!notif || shownReminderToastIdsRef.current.has(notif.id)) return;
      shownReminderToastIdsRef.current.add(notif.id);
      setFloatingReminderToast(notif);
      void sendMobileNotification(notif.title, notif.message, notif.id, {
        requireInteraction: true,
        url: '/?menu=notificaciones',
      });
    },
    []
  );

  const loadReminders = useCallback(async () => {
    try {
      const res = await api.listReminders();
      setActivityReminders(res.reminders || []);
      setReminderNotifications(res.notifications || []);
      if (Array.isArray(res.newNotifications) && res.newNotifications.length > 0) {
        notifyScreenForReminder(res.newNotifications[0]);
      }
    } catch {
      // ignore
    }
  }, [notifyScreenForReminder]);

  const checkDueRemindersNow = useCallback(async () => {
    try {
      const res = await api.checkDueReminders();
      setActivityReminders(res.reminders || []);
      setReminderNotifications(res.notifications || []);
      if (
        Array.isArray(res.triggeredNotifications) &&
        res.triggeredNotifications.length > 0
      ) {
        notifyScreenForReminder(res.triggeredNotifications[0]);
      }
    } catch {
      // ignore
    }
  }, [notifyScreenForReminder]);

  const handleReceiptIssued = useCallback((receipt: IssuedReceiptRecord) => {
    setIssuedReceipts((prev) => {
      const targetCode = receipt.receiptNumber.toUpperCase();
      const filtered = prev.filter(
        (item) => item.id !== receipt.id && item.receiptNumber.toUpperCase() !== targetCode
      );
      return [receipt, ...filtered];
    });
  }, []);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    setNotificationPrefsUser(user ? user.uid || user.id : 'default');
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const isFieldOnly = user.role === 'encargado_bitacora';
    void registerNotificationServiceWorker();
    loadDataset();
    loadDailyLogs();
    loadPumpSessions();
    void loadRecycleBin();
    void loadReminders();
    if (user.role === 'admin') {
      void loadPumpFuelAudit();
      void loadPumpTankLogs();
    } else {
      setPumpFuelAudits([]);
      setPumpFuelAlerts([]);
      setPumpTankLogs([]);
      setFloatingPumpFuelToast(null);
    }

    if (!isFieldOnly) {
      void loadIssuedReceipts();
      api
        .listCropKnowledge()
        .then((res) => setCropKnowledge(res.items || []))
        .catch(() => {});
      api
        .listStageRules()
        .then((res) => setStageRules(res.rules || []))
        .catch(() => {});
      api
        .listReceiptTemplates()
        .then((res) => {
          if (Array.isArray(res.templates) && res.templates.length > 0) {
            setReceiptTemplates(res.templates);
          }
          if (res.defaultTemplateId) {
            setDefaultReceiptTemplateId(res.defaultTemplateId);
          }
        })
        .catch(() => {});
      api
        .getWeatherConfig()
        .then((cfg) => {
          if (cfg?.mapsApiKey) setMapsApiKey(cfg.mapsApiKey);
        })
        .catch(() => {});
      refreshWeatherAll(false);
    } else {
      setIssuedReceipts([]);
    }

    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k' && !isFieldOnly) {
        ev.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const weatherTimer = !isFieldOnly
      ? window.setInterval(() => {
          refreshWeatherAll(false);
        }, 30 * 60 * 1000)
      : null;

    const token = getAuthToken();
    if (!token) {
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        if (weatherTimer) window.clearInterval(weatherTimer);
      };
    }
    const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'data_changed') {
          const meta = msg.meta as
            | {
                eventKind?: string;
                senderUid?: string;
                senderName?: string;
                fincaId?: string;
                fincaNombre?: string;
                title?: string;
                preview?: string;
              }
            | undefined;

          const isRelevantFarm =
            !meta?.fincaId ||
            user.role === 'admin' ||
            !Array.isArray(user.assignedFarmIds) ||
            user.assignedFarmIds.length === 0 ||
            user.assignedFarmIds.includes(meta.fincaId);

          const myUid = user.uid || user.id;
          const isFromOtherUser =
            Boolean(meta?.senderUid) && meta?.senderUid !== myUid;

          if (msg.entity === 'recycle_bin') {
            void loadRecycleBin();
          } else if (msg.entity === 'receipts') {
            if (!isFieldOnly) void loadIssuedReceipts();
          } else if (msg.entity === 'reminders') {
            void loadReminders();
          } else if (msg.entity === 'weather') {
            if (!isFieldOnly) loadWeatherNotificationsOnly();
            void loadRecycleBin();
          } else if (msg.entity === 'daily_logs') {
            loadDailyLogs();
            void loadRecycleBin();
            if (meta && isRelevantFarm && isFromOtherUser) {
              const title = meta.title || 'Nuevo mensaje en Bitácora';
              const preview = meta.preview || '';
              setFloatingActivityToast({
                kind: 'bitacora',
                title,
                preview,
                fincaId: meta.fincaId,
              });
              void sendMobileNotification(
                title,
                preview,
                `bitacora-${meta.fincaId || 'all'}`
              );
            }
          } else if (msg.entity === 'pump_fuel_alerts') {
            if (user.role === 'admin') {
              void loadPumpFuelAudit();
              void loadRecycleBin();
              if (meta?.eventKind === 'pump_fuel_alert' && meta?.title) {
                const title = meta.title;
                const preview = meta.preview || '';
                setFloatingPumpFuelToast({
                  fincaId: meta.fincaId,
                  title,
                  preview,
                });
                void sendMobileNotification(
                  title,
                  preview,
                  `pump-fuel-${meta.fincaId || 'all'}`
                );
              }
            }
          } else if (msg.entity === 'pump_tanks') {
            if (user.role === 'admin') {
              void loadPumpTankLogs();
              void loadRecycleBin();
            }
          } else if (msg.entity === 'pump_sessions') {
            loadPumpSessions();
            void loadRecycleBin();
            if (user.role === 'admin') {
              void loadPumpFuelAudit();
            }
            if (meta && isRelevantFarm && isFromOtherUser) {
              const title = meta.title || 'Reloj de la Bomba';
              const preview = meta.preview || '';
              setFloatingActivityToast({
                kind: 'bomba',
                title,
                preview,
                fincaId: meta.fincaId,
              });
              void sendMobileNotification(
                title,
                preview,
                `bomba-${meta.fincaId || 'all'}`
              );
            }
          } else {
            loadDataset();
            void loadRecycleBin();
            if (
              user.role === 'admin' &&
              ['expenses', 'gasoil', 'farms', 'all'].includes(msg.entity)
            ) {
              void loadPumpFuelAudit();
              void loadPumpTankLogs();
            }
            if (msg.entity === 'farms' || msg.entity === 'all') {
              if (!isFieldOnly) refreshWeatherAll(false);
              loadDailyLogs();
              loadPumpSessions();
              void loadReminders();
            }
          }
        }
      } catch {
        // ignore keepalive
      }
    };
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (weatherTimer) window.clearInterval(weatherTimer);
      es.close();
    };
  }, [
    user,
    loadDataset,
    loadDailyLogs,
    loadPumpSessions,
    loadPumpFuelAudit,
    loadPumpTankLogs,
    loadRecycleBin,
    loadIssuedReceipts,
    loadReminders,
    refreshWeatherAll,
    loadWeatherNotificationsOnly,
  ]);

  // Precision 15-second client watcher so minute-level and advance reminders arrive immediately on screen
  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      const hasDue = activityReminders.some(
        (r) =>
          r.status !== 'completado' &&
          r.status !== 'pausado' &&
          ((r.nextTriggerAt && new Date(r.nextTriggerAt).getTime() <= nowMs) ||
            (r.snoozedUntil && new Date(r.snoozedUntil).getTime() <= nowMs))
      );
      if (hasDue) {
        void checkDueRemindersNow();
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [user, activityReminders, checkDueRemindersNow]);

  const farmAlerts = useMemo(() => {
    if (!dataset) return [];
    const list: { title: string; detail: string; farmId?: string }[] = [];
    dataset.farms.forEach((f, idx) => {
      const days = calculateCropAgeDays(f.fechaSiembra);
      const displayName = getFarmDisplayName(f, idx);
      list.push({
        title: f.etapaActual ? `${displayName} · ${f.etapaActual}` : displayName,
        detail: `${f.areaTotalTareas} tareas${f.fechaSiembra ? ` · Cultivo de ${days} días` : ''}`,
        farmId: f.id,
      });
    });
    if (dataset.farms.length === 0) {
      list.push({
        title: 'Sin fincas activas',
        detail: 'Crea o dicta tu primera finca para iniciar los registros.',
      });
    }
    return list;
  }, [dataset]);

  // Pre-build "backup finca.xlsx" whenever dataset changes & trigger download before app closes
  useEffect(() => {
    if (!user || user.role === 'encargado_bitacora' || !dataset) {
      if (!user) {
        sessionBaselineSigRef.current = null;
        cachedBackupBufferRef.current = null;
        cachedBackupSigRef.current = null;
        hasPendingLocalBackupRef.current = false;
        setHasPendingLocalBackup(false);
      }
      return;
    }

    const currentSig = computeDatasetSignature(dataset);
    const isInitialLoad = sessionBaselineSigRef.current === null;
    if (isInitialLoad) {
      sessionBaselineSigRef.current = currentSig;
    } else if (
      currentSig !== sessionBaselineSigRef.current &&
      currentSig !== getLastDownloadedBackupSignature()
    ) {
      hasPendingLocalBackupRef.current = true;
      setHasPendingLocalBackup(true);
    } else if (currentSig === getLastDownloadedBackupSignature()) {
      hasPendingLocalBackupRef.current = false;
      setHasPendingLocalBackup(false);
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        if (cachedBackupSigRef.current === currentSig && cachedBackupBufferRef.current) {
          return;
        }
        const existingStored = await loadLocalBackupFromIndexedDb();
        if (cancelled) return;
        if (existingStored && existingStored.signature === currentSig) {
          cachedBackupBufferRef.current = existingStored.buffer;
          cachedBackupSigRef.current = existingStored.signature;
          return;
        }
        const built = await buildFixedExcelBackup(dataset, currentSig);
        if (cancelled) return;
        cachedBackupBufferRef.current = built.buffer;
        cachedBackupSigRef.current = built.signature;
        await saveLocalBackupToIndexedDb(built);
        await writeBufferToLinkedBackupFile(built.buffer);
      } catch {
        // non-blocking background backup sync
      }
    }, isInitialLoad ? 700 : 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dataset, user]);

  useEffect(() => {
    if (!user || user.role === 'encargado_bitacora') return;

    const handleFileClickCapture = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      if (target && target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'file') {
        pauseCloseAutoBackupTemporarily(25000);
      }
    };

    const triggerCloseBackup = (reason: 'pagehide' | 'beforeunload' | 'visibility') => {
      if (!autoBackupOnCloseRef.current) return;
      if (!hasPendingLocalBackupRef.current) return;
      if (reason === 'visibility') {
        if (document.visibilityState !== 'hidden') return;
        if (cameraOpenRef.current || isCloseAutoBackupPaused()) return;
      }
      const buf = cachedBackupBufferRef.current;
      const sig = cachedBackupSigRef.current;
      if (!buf || !sig) return;
      if (getLastDownloadedBackupSignature() === sig) {
        hasPendingLocalBackupRef.current = false;
        setHasPendingLocalBackup(false);
        return;
      }
      triggerExcelDownload(buf, FIXED_LOCAL_BACKUP_FILENAME);
      markBackupDownloadedNow(sig);
      hasPendingLocalBackupRef.current = false;
      setHasPendingLocalBackup(false);
    };

    const onPageHide = () => triggerCloseBackup('pagehide');
    const onBeforeUnload = () => triggerCloseBackup('beforeunload');
    const onVisibilityChange = () => triggerCloseBackup('visibility');

    document.addEventListener('click', handleFileClickCapture, true);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('click', handleFileClickCapture, true);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [user]);

  const handleDownloadFixedBackupNow = useCallback(async () => {
    if (!dataset) return;
    setDownloadingFixedBackup(true);
    try {
      const sig = computeDatasetSignature(dataset);
      let buf =
        cachedBackupSigRef.current === sig ? cachedBackupBufferRef.current : null;
      if (!buf) {
        const built = await buildFixedExcelBackup(dataset, sig);
        buf = built.buffer;
        cachedBackupBufferRef.current = built.buffer;
        cachedBackupSigRef.current = built.signature;
        await saveLocalBackupToIndexedDb(built);
        await writeBufferToLinkedBackupFile(built.buffer);
      }
      triggerExcelDownload(buf, FIXED_LOCAL_BACKUP_FILENAME);
      markBackupDownloadedNow(sig);
      hasPendingLocalBackupRef.current = false;
      setHasPendingLocalBackup(false);
    } finally {
      setDownloadingFixedBackup(false);
    }
  }, [dataset]);

  const handleLogout = async (skipBackup = false) => {
    if (
      !skipBackup &&
      user?.role !== 'encargado_bitacora' &&
      autoBackupOnCloseRef.current &&
      hasPendingLocalBackupRef.current &&
      cachedBackupBufferRef.current &&
      cachedBackupSigRef.current
    ) {
      triggerExcelDownload(cachedBackupBufferRef.current, FIXED_LOCAL_BACKUP_FILENAME);
      markBackupDownloadedNow(cachedBackupSigRef.current);
      hasPendingLocalBackupRef.current = false;
      setHasPendingLocalBackup(false);
    }
    try {
      await api.logout();
    } catch {
      // ignore
    }
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
    sessionBaselineSigRef.current = null;
    cachedBackupBufferRef.current = null;
    cachedBackupSigRef.current = null;
    setAccountMenuOpen(false);
    setAlertsOpen(false);
    setMobileDrawerOpen(false);
    setAuthToken(null);
    setUser(null);
    setDataset(null);
    setPumpFuelAudits([]);
    setPumpFuelAlerts([]);
    setRecycleBinItems([]);
    setIssuedReceipts([]);
    setActivityReminders([]);
    setReminderNotifications([]);
    setFloatingReminderToast(null);
    setFloatingPumpFuelToast(null);
    navStackRef.current = [];
    lastNavSnapshotRef.current = null;
    setCanGoBack(false);
  };

  const handlePreviewInviteLocally = useCallback(
    async (token: string) => {
      const cleanToken = String(token || '').trim();
      if (!cleanToken) return;
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('invite', cleanToken);
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
      setInviteBannerDismissed(false);
      setPendingInviteToken(cleanToken);
      try {
        await api.logout();
      } catch {
        // ignore
      }
      try {
        await signOut(auth);
      } catch {
        // ignore
      }
      sessionBaselineSigRef.current = null;
      cachedBackupBufferRef.current = null;
      cachedBackupSigRef.current = null;
      setAccountMenuOpen(false);
      setAlertsOpen(false);
      setMobileDrawerOpen(false);
      setAuthToken(null);
      setUser(null);
      setDataset(null);
      setRecycleBinItems([]);
    },
    []
  );

  const clearPendingInvite = useCallback(() => {
    setPendingInviteToken(null);
    setInviteBannerDismissed(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      let changed = false;
      if (url.searchParams.has('invite')) {
        url.searchParams.delete('invite');
        changed = true;
      }
      if (/^\/invite\/[^/]+/i.test(url.pathname)) {
        url.pathname = '/';
        changed = true;
      }
      if (changed) {
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    }
  }, []);

  const openPdfWithType = (type: PdfReportType) => {
    setPdfReportType(type);
    setPdfOpen(true);
  };

  const openVoice = (hint: 'crear_finca' | 'operacion' = 'operacion') => {
    setVoiceModeHint(hint);
    setVoiceOpen(true);
  };

  const navigateLegacyTarget = (target: string) => {
    setExpensesOpenForm(false);
    if (target === 'resumen' || target === 'inicio') {
      setActiveMenu('inicio');
    } else if (target === 'gastos') {
      setActiveMenu('gastos');
      setExpenseSubTab('gastos');
    } else if (target === 'aplicaciones') {
      setActiveMenu('gastos');
      setExpenseSubTab('aplicaciones');
    } else if (target === 'gasoil') {
      setActiveMenu('gastos');
      setExpenseSubTab('gasoil');
    } else if (target === 'financiamiento' || target === 'intereses') {
      setActiveMenu('gastos');
      setExpenseSubTab('financiamiento');
    } else if (target === 'produccion' || target === 'ingresos') {
      setActiveMenu('ingresos');
      setIncomeSubTab('produccion');
    } else if (target === 'liquidacion') {
      setActiveMenu('ingresos');
      setIncomeSubTab('liquidacion');
    } else if (target === 'fincas' || target === 'parcelas') {
      setActiveMenu('parcelas');
    } else if (target === 'bitacora') {
      setActiveMenu('bitacora');
    } else if (target === 'reloj_bomba' || target === 'bomba') {
      setActiveMenu('reloj_bomba');
    } else if (target === 'clima' || target === 'weather') {
      setActiveMenu('clima');
    } else if (target === 'notificaciones' || target === 'recordatorios') {
      setActiveMenu('notificaciones');
    } else if (target === 'reportes') {
      setActiveMenu('reportes');
    } else if (target === 'papelera' || target === 'reciclaje' || target === 'recycle_bin') {
      setActiveMenu('papelera');
    } else if (target === 'configuracion') {
      setActiveMenu('configuracion');
    }
  };

  const applyDrilldownFarmScope = (fincaId?: string) => {
    if (!fincaId) return;
    if (fincaId === 'all') {
      setWorkspaceMode('general_all');
      setFilters((prev) => ({
        ...prev,
        fincaId: 'all',
        campo: 'all',
        variedad: 'all',
      }));
    } else {
      setWorkspaceMode('farm');
      setFilters((prev) => ({
        ...prev,
        fincaId,
        campo: 'all',
        variedad: 'all',
      }));
    }
  };

  const openCategoryDrilldown = (drilldown: ExpenseDrilldownFilter) => {
    applyDrilldownFarmScope(drilldown.fincaId);
    setExpenseDrilldown(drilldown);
    setExpensesOpenForm(false);
    setActiveMenu('gastos');
    setExpenseSubTab('gastos');
    setMobileDrawerOpen(false);
  };

  const openProductionDrilldown = (drilldown: ProductionDrilldownFilter) => {
    applyDrilldownFarmScope(drilldown.fincaId);
    setProductionDrilldown(drilldown);
    setActiveMenu('ingresos');
    setIncomeSubTab('produccion');
    setMobileDrawerOpen(false);
  };

  const openGasoilDrilldown = (drilldown: GasoilDrilldownFilter) => {
    applyDrilldownFarmScope(drilldown.fincaId);
    setGasoilDrilldown(drilldown);
    setExpensesOpenForm(false);
    setActiveMenu('gastos');
    setExpenseSubTab('gasoil');
    setMobileDrawerOpen(false);
  };

  const openSettlementDrilldown = (drilldown: SettlementDrilldownFilter) => {
    applyDrilldownFarmScope(drilldown.fincaId);
    setSettlementDrilldown(drilldown);
    setActiveMenu('ingresos');
    setIncomeSubTab('liquidacion');
    setMobileDrawerOpen(false);
  };

  const openParcelsDrilldown = (fincaId?: string) => {
    applyDrilldownFarmScope(fincaId);
    setActiveMenu('parcelas');
    setMobileDrawerOpen(false);
  };

  const openGeneralSummaryTab = () => {
    setWorkspaceMode('general_all');
    setFilters((prev) => ({
      ...prev,
      fincaId: 'all',
      campo: 'all',
      variedad: 'all',
    }));
    setExpensesOpenForm(false);
    setExpenseDrilldown(null);
    setProductionDrilldown(null);
    setGasoilDrilldown(null);
    setSettlementDrilldown(null);
    setActiveMenu('inicio');
    setMobileDrawerOpen(false);
  };

  const selectFarmTab = (fincaId: string) => {
    if (fincaId === 'all') {
      openGeneralSummaryTab();
      return;
    }
    setWorkspaceMode('farm');
    setFilters((prev) => ({
      ...prev,
      fincaId,
      campo: 'all',
      variedad: 'all',
    }));
    setExpensesOpenForm(false);
    setExpenseDrilldown(null);
    setProductionDrilldown(null);
    setGasoilDrilldown(null);
    setSettlementDrilldown(null);
    setMobileDrawerOpen(false);
  };

  const handleSwitchWorkspace = (
    target: { mode: 'farm'; fincaId: string } | { mode: 'general_all' }
  ) => {
    if (target.mode === 'general_all') {
      openGeneralSummaryTab();
    } else {
      selectFarmTab(target.fincaId);
    }
  };

  const handleVoiceNavigateApp = (target: VoiceNavigationTarget) => {
    if (target.scopeMode === 'general_all') {
      setWorkspaceMode('general_all');
      setFilters((prev) => ({
        ...prev,
        fincaId: 'all',
        campo: 'all',
        variedad: 'all',
      }));
    } else if (target.scopeMode === 'farm' && target.fincaId) {
      setWorkspaceMode('farm');
      setFilters((prev) => ({
        ...prev,
        fincaId: target.fincaId!,
        campo: 'all',
        variedad: 'all',
      }));
    }

    setMobileDrawerOpen(false);
    setAccountMenuOpen(false);
    setAlertsOpen(false);
    setExpensesOpenForm(false);
    setExpenseDrilldown(null);
    setProductionDrilldown(null);
    setGasoilDrilldown(null);
    setSettlementDrilldown(null);
    setActiveMenu(target.menu);

    if (
      target.menu === 'gastos' &&
      target.subTab &&
      (['gastos', 'aplicaciones', 'gasoil', 'financiamiento'] as ExpenseSubTab[]).includes(
        target.subTab as ExpenseSubTab
      )
    ) {
      setExpenseSubTab(target.subTab as ExpenseSubTab);
    } else if (
      target.menu === 'ingresos' &&
      target.subTab &&
      (['produccion', 'liquidacion'] as IncomeSubTab[]).includes(
        target.subTab as IncomeSubTab
      )
    ) {
      setIncomeSubTab(target.subTab as IncomeSubTab);
    }

    if (target.closeVoiceModal) {
      setVoiceOpen(false);
    }
  };

  const handleDeleteWeatherNotification = useCallback(
    async (id: string) => {
      setWeatherNotifications((prev) => prev.filter((item) => item.id !== id));
      setExpandedWeatherAlertId((prev) => (prev === id ? null : prev));
      setFloatingRainToast((prev) => (prev?.id === id ? null : prev));
      try {
        await api.deleteWeatherNotification(id);
      } catch {
        await loadWeatherNotificationsOnly();
      }
    },
    [loadWeatherNotificationsOnly]
  );

  const handleDismissPumpFuelAlert = useCallback(
    async (id: string) => {
      setPumpFuelAlerts((prev) => prev.filter((item) => item.id !== id));
      try {
        await api.deletePumpFuelAlert(id);
      } catch {
        await loadPumpFuelAudit();
      }
    },
    [loadPumpFuelAudit]
  );

  const handleDismissUnreadDailyLog = useCallback(
    async (id: string) => {
      try {
        await api.markDailyLogRead(id);
      } finally {
        await loadDailyLogs();
      }
    },
    [loadDailyLogs]
  );

  const startInlineRename = (farm: Farm) => {
    setRenamingFarmId(farm.id);
    setRenamingValue(farm.nombre || '');
    const effArea = resolveEffectiveFarmArea(farm);
    setRenamingArea(effArea > 0 ? String(effArea) : '');
  };

  const commitInlineRename = async () => {
    if (!renamingFarmId || savingRename) return;
    const targetId = renamingFarmId;
    const rawName = renamingValue.trim();
    const parsedFromLabel = extractTareasFromTabName(rawName);
    const typedAreaNum = Number(renamingArea);
    const existingFarm = dataset?.farms.find((f) => f.id === targetId);
    const existingEffective = resolveEffectiveFarmArea(existingFarm);

    const nextName =
      parsedFromLabel.tareas && parsedFromLabel.cleanName
        ? parsedFromLabel.cleanName
        : rawName;
    const resolvedArea =
      parsedFromLabel.tareas && parsedFromLabel.tareas > 0
        ? parsedFromLabel.tareas
        : Number.isFinite(typedAreaNum) && typedAreaNum > 0
        ? typedAreaNum
        : renamingArea.trim() === '0'
        ? 0
        : existingEffective;

    setSavingRename(true);
    try {
      await api.updateFarm(targetId, {
        nombre: nextName,
        ...(resolvedArea > 0 || renamingArea.trim() === '0'
          ? { areaTotalTareas: resolvedArea }
          : {}),
      });
      setRenamingFarmId(null);
      await loadDataset();
    } finally {
      setSavingRename(false);
    }
  };

  const handleCreateBlankFarmTab = async () => {
    try {
      const res = await api.createFarm({
        nombre: '',
        areaTotalTareas: 0,
        porcentajeEncargado: 0,
        etapaActual: '',
        fechaSiembra: '',
        fechaEstCosecha: '',
        variedades: [],
        campos: [],
      });
      await loadDataset();
      if (res?.farm?.id) {
        selectFarmTab(res.farm.id);
        setRenamingFarmId(res.farm.id);
        setRenamingValue('');
        setRenamingArea('');
      }
    } catch {
      setActiveMenu('parcelas');
    }
  };

  const handleSidebarSelect = (key: PrimaryMenuKey) => {
    setMobileDrawerOpen(false);
    setAccountMenuOpen(false);
    setAlertsOpen(false);
    setExpensesOpenForm(false);
    setExpenseDrilldown(null);
    setProductionDrilldown(null);
    setGasoilDrilldown(null);
    setSettlementDrilldown(null);
    setActiveMenu(key);
  };

  const applyNavSnapshot = useCallback((snap: AppNavSnapshot) => {
    isRestoringHistoryRef.current = true;
    lastNavSnapshotRef.current = snap;
    setMobileDrawerOpen(false);
    setAccountMenuOpen(false);
    setAlertsOpen(false);
    setExpensesOpenForm(false);
    setExpenseDrilldown(null);
    setProductionDrilldown(null);
    setGasoilDrilldown(null);
    setSettlementDrilldown(null);
    setActiveMenu(snap.activeMenu);
    setExpenseSubTab(snap.expenseSubTab);
    setIncomeSubTab(snap.incomeSubTab);
    setWorkspaceMode(snap.workspaceMode);
    if (snap.fincaId) {
      setFilters((prev) => ({
        ...prev,
        fincaId: snap.fincaId,
        campo: 'all',
        variedad: 'all',
      }));
    }
  }, []);

  const handleGoBackInApp = useCallback(() => {
    const ctx = liveNavCtxRef.current;
    if (ctx.receiptVoucherOpen) {
      setReceiptVoucherModalData(null);
      return;
    }
    if (ctx.pdfOpen) {
      setPdfOpen(false);
      return;
    }
    if (ctx.cameraOpen) {
      setCameraOpen(false);
      return;
    }
    if (ctx.voiceOpen) {
      setVoiceOpen(false);
      return;
    }
    if (ctx.searchOpen) {
      setSearchOpen(false);
      return;
    }
    if (ctx.mobileDrawerOpen) {
      setMobileDrawerOpen(false);
      return;
    }
    if (ctx.alertsOpen) {
      setAlertsOpen(false);
      return;
    }
    if (ctx.accountMenuOpen) {
      setAccountMenuOpen(false);
      return;
    }

    const prevSnap = navStackRef.current.pop();
    setCanGoBack(navStackRef.current.length > 0);
    if (prevSnap) {
      applyNavSnapshot(prevSnap);
      return;
    }

    if (ctx.activeMenu !== 'inicio') {
      setActiveMenu('inicio');
    }
  }, [applyNavSnapshot]);

  // Keep live overlay/menu ref synchronized for popstate handler
  useEffect(() => {
    liveNavCtxRef.current = {
      activeMenu,
      receiptVoucherOpen: Boolean(receiptVoucherModalData),
      pdfOpen,
      cameraOpen,
      voiceOpen,
      searchOpen,
      mobileDrawerOpen,
      alertsOpen,
      accountMenuOpen,
    };
  }, [
    activeMenu,
    receiptVoucherModalData,
    pdfOpen,
    cameraOpen,
    voiceOpen,
    searchOpen,
    mobileDrawerOpen,
    alertsOpen,
    accountMenuOpen,
  ]);

  // Track in-app view changes and push browser history states so mobile Back returns inside the app
  useEffect(() => {
    if (!user || !dataset) return;
    if (!filters.fincaId && workspaceMode !== 'general_all' && dataset.farms.length > 0) {
      return;
    }

    const currentSnap: AppNavSnapshot = {
      activeMenu,
      expenseSubTab,
      incomeSubTab,
      workspaceMode,
      fincaId: filters.fincaId || (workspaceMode === 'general_all' ? 'all' : ''),
    };

    const serialize = (s: AppNavSnapshot) =>
      `${s.activeMenu}|${s.expenseSubTab}|${s.incomeSubTab}|${s.workspaceMode}|${s.fincaId}`;

    if (isRestoringHistoryRef.current) {
      isRestoringHistoryRef.current = false;
      lastNavSnapshotRef.current = currentSnap;
      return;
    }

    const prev = lastNavSnapshotRef.current;
    if (!prev) {
      lastNavSnapshotRef.current = currentSnap;
      if (typeof window !== 'undefined') {
        const curState =
          window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {};
        if (!curState.agroRoot && !curState.agroNav) {
          window.history.replaceState({ ...curState, agroRoot: true }, '');
        }
      }
      return;
    }

    if (serialize(prev) !== serialize(currentSnap)) {
      const top = navStackRef.current[navStackRef.current.length - 1];
      if (!top || serialize(top) !== serialize(prev)) {
        navStackRef.current.push(prev);
        if (navStackRef.current.length > 40) {
          navStackRef.current.shift();
        }
      }
      setCanGoBack(navStackRef.current.length > 0);
      lastNavSnapshotRef.current = currentSnap;
      if (typeof window !== 'undefined') {
        window.history.pushState({ agroNav: true }, '');
      }
    }
  }, [user, dataset, activeMenu, expenseSubTab, incomeSubTab, workspaceMode, filters.fincaId]);

  // Push a lightweight history entry whenever an overlay/modal opens so hardware Back closes it first
  useEffect(() => {
    if (!user || !dataset || typeof window === 'undefined') return;
    const prev = prevOverlayStateRef.current;
    const next = {
      receiptVoucher: Boolean(receiptVoucherModalData),
      pdf: pdfOpen,
      camera: cameraOpen,
      voice: voiceOpen,
      search: searchOpen,
      drawer: mobileDrawerOpen,
      alerts: alertsOpen,
      account: accountMenuOpen,
    };
    const openedAny =
      (!prev.receiptVoucher && next.receiptVoucher) ||
      (!prev.pdf && next.pdf) ||
      (!prev.camera && next.camera) ||
      (!prev.voice && next.voice) ||
      (!prev.search && next.search) ||
      (!prev.drawer && next.drawer) ||
      (!prev.alerts && next.alerts) ||
      (!prev.account && next.account);
    prevOverlayStateRef.current = next;

    if (openedAny) {
      window.history.pushState({ agroOverlay: true }, '');
    }
  }, [
    user,
    dataset,
    receiptVoucherModalData,
    pdfOpen,
    cameraOpen,
    voiceOpen,
    searchOpen,
    mobileDrawerOpen,
    alertsOpen,
    accountMenuOpen,
  ]);

  // Handle phone/browser Back button (popstate) inside the app instead of exiting immediately
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;

    const onPopState = (ev: PopStateEvent) => {
      const ctx = liveNavCtxRef.current;
      const hadOverlay =
        ctx.receiptVoucherOpen ||
        ctx.pdfOpen ||
        ctx.cameraOpen ||
        ctx.voiceOpen ||
        ctx.searchOpen ||
        ctx.mobileDrawerOpen ||
        ctx.alertsOpen ||
        ctx.accountMenuOpen;

      if (hadOverlay) {
        if (ctx.receiptVoucherOpen) setReceiptVoucherModalData(null);
        else if (ctx.pdfOpen) setPdfOpen(false);
        else if (ctx.cameraOpen) setCameraOpen(false);
        else if (ctx.voiceOpen) setVoiceOpen(false);
        else if (ctx.searchOpen) setSearchOpen(false);
        else if (ctx.mobileDrawerOpen) setMobileDrawerOpen(false);
        else if (ctx.alertsOpen) setAlertsOpen(false);
        else if (ctx.accountMenuOpen) setAccountMenuOpen(false);

        if (
          (navStackRef.current.length > 0 || ctx.activeMenu !== 'inicio') &&
          !ev.state?.agroNav &&
          !ev.state?.agroRoot
        ) {
          window.history.pushState({ agroNav: true }, '');
        }
        return;
      }

      if (navStackRef.current.length > 0) {
        const prevSnap = navStackRef.current.pop()!;
        setCanGoBack(navStackRef.current.length > 0);
        applyNavSnapshot(prevSnap);
        if (
          (navStackRef.current.length > 0 || prevSnap.activeMenu !== 'inicio') &&
          !ev.state?.agroNav &&
          !ev.state?.agroRoot
        ) {
          window.history.pushState({ agroNav: true }, '');
        }
        return;
      }

      if (ctx.activeMenu !== 'inicio') {
        isRestoringHistoryRef.current = true;
        setMobileDrawerOpen(false);
        setAccountMenuOpen(false);
        setAlertsOpen(false);
        setExpensesOpenForm(false);
        setExpenseDrilldown(null);
        setProductionDrilldown(null);
        setGasoilDrilldown(null);
        setSettlementDrilldown(null);
        setActiveMenu('inicio');
        window.history.pushState({ agroRoot: true }, '');
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user, applyNavSnapshot]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F8F1] flex items-center justify-center text-sm text-[#114C20] font-semibold">
        Cargando sistema agrícola...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        initialError={authError}
        inviteToken={pendingInviteToken}
        onInviteConsumed={clearPendingInvite}
        onAuthenticated={(authedUser) => {
          setAuthError(null);
          setUser(authedUser);
          setAuthReady(true);
        }}
      />
    );
  }

  if (!dataset) {
    return (
      <div className="min-h-screen bg-[#F5F8F1] flex items-center justify-center text-sm text-[#114C20] font-semibold">
        Sincronizando fincas y registros...
      </div>
    );
  }

  const isRestrictedFieldRole = user.role === 'encargado_bitacora';
  const canWrite = user.role !== 'visor';
  const canWriteFullOps = user.role === 'admin' || user.role === 'encargado';
  const showPumpMenu =
    user.role === 'admin' ||
    Boolean(user.hasPumpAccess) ||
    dataset.farms.some((f) => Boolean(f.usesPump));

  const effectiveActiveMenu: PrimaryMenuKey = isRestrictedFieldRole
    ? ['inicio', 'bitacora', 'reloj_bomba', 'notificaciones', 'papelera', 'configuracion'].includes(activeMenu) &&
      (activeMenu !== 'reloj_bomba' || showPumpMenu)
      ? activeMenu
      : 'inicio'
    : activeMenu;

  const visibleSidebarItems = SIDEBAR_ITEMS.filter((item) => {
    if (isRestrictedFieldRole) {
      if (item.key === 'reloj_bomba') return showPumpMenu;
      return ['inicio', 'bitacora', 'notificaciones', 'papelera', 'configuracion'].includes(item.key);
    }
    if (item.key === 'reloj_bomba') return showPumpMenu;
    return true;
  });

  const activeFarmIndex =
    workspaceMode === 'farm' && filters.fincaId && filters.fincaId !== 'all'
      ? dataset.farms.findIndex((f) => f.id === filters.fincaId)
      : -1;
  const activeFarm = activeFarmIndex >= 0 ? dataset.farms[activeFarmIndex] : null;
  const activeFarmDisplay = activeFarm
    ? getFarmDisplayName(activeFarm, activeFarmIndex)
    : '';

  const getSectionSubtitle = () => {
    if (effectiveActiveMenu === 'inicio') {
      if (isRestrictedFieldRole) {
        return activeFarm
          ? `Panel de Campo · ${activeFarmDisplay}`
          : 'Panel de Campo (Tareaje, Siembra y Bitácora)';
      }
      return workspaceMode === 'general_all'
        ? 'Resumen General de Todas las Fincas'
        : activeFarm
        ? `Resumen General · Finca ${activeFarmDisplay}`
        : 'Resumen General';
    }
    if (effectiveActiveMenu === 'gastos') {
      const label =
        expenseSubTab === 'gastos'
          ? 'Gastos Operativos'
          : expenseSubTab === 'aplicaciones'
          ? 'Aplicaciones de Agroquímicos'
          : expenseSubTab === 'financiamiento'
          ? 'Financiamiento e Intereses'
          : 'Consumo de Gasoil';
      return activeFarm ? `${label} · Finca ${activeFarmDisplay}` : label;
    }
    if (effectiveActiveMenu === 'ingresos') {
      const label =
        incomeSubTab === 'produccion'
          ? 'Ingresos y Producción Arrocera'
          : 'Liquidación de Encargados';
      return activeFarm ? `${label} · Finca ${activeFarmDisplay}` : label;
    }
    if (effectiveActiveMenu === 'parcelas') {
      return activeFarm && workspaceMode === 'farm'
        ? `Campos y Ficha Técnica · Finca ${activeFarmDisplay}`
        : 'Fincas y Distribución de Campos';
    }
    if (effectiveActiveMenu === 'bitacora') {
      return activeFarm
        ? `Bitácora Diaria y Mensajes · Finca ${activeFarmDisplay}`
        : 'Bitácora Diaria de Actividades y Mensajes';
    }
    if (effectiveActiveMenu === 'reloj_bomba') {
      return activeFarm
        ? `Reloj de la Bomba · ${activeFarmDisplay}`
        : 'Reloj de la Bomba y Consumo Estimado';
    }
    if (effectiveActiveMenu === 'clima') return 'Predictor Climático y Alertas de Lluvia';
    if (effectiveActiveMenu === 'notificaciones') {
      return activeFarm && workspaceMode === 'farm'
        ? `Notificaciones y Recordatorios · ${activeFarmDisplay}`
        : 'Centro de Notificaciones y Recordatorios Programados';
    }
    if (effectiveActiveMenu === 'reportes') return 'Reportes e Informes Financieros';
    if (effectiveActiveMenu === 'consultas_ia') {
      return activeFarm && workspaceMode === 'farm'
        ? `Consultas IA y Aprendizaje · Finca ${activeFarmDisplay}`
        : 'Consultas IA y Reglas por Etapa';
    }
    if (effectiveActiveMenu === 'papelera') {
      return 'Papelera de Reciclaje y Restauración';
    }
    return 'Configuración y Respaldo en la Nube';
  };

  const unreadWeatherCount = isRestrictedFieldRole
    ? 0
    : weatherNotifications.filter((n) => !n.isRead).length;
  const unreadReminderNotifications = reminderNotifications.filter((n) => !n.isRead);
  const unreadRemindersCount = unreadReminderNotifications.length;
  const upcomingActiveReminders = activityReminders
    .filter((r) => r.status === 'activo' || r.status === 'aviso_enviado')
    .slice(0, 4);
  const unreadDailyLogs = dailyLogs.filter((log) =>
    user.role === 'admin'
      ? !log.isRead || log.messages.some((m) => !m.isReadByAdmin)
      : log.messages.some((m) => !m.isReadByField)
  );
  const unreadBitacoraCount = unreadDailyLogs.length;
  const unreadPumpFuelCount =
    user.role === 'admin'
      ? pumpFuelAlerts.filter((a) => !a.isRead).length
      : 0;
  const runningPumpCount = pumpSessions.filter(
    (s) => s.status === 'running'
  ).length;
  const totalBellAlertsCount =
    unreadWeatherCount +
    unreadBitacoraCount +
    unreadPumpFuelCount +
    unreadRemindersCount;

  const renderSidebarContent = (isDrawer: boolean) => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#0E4D1F] via-[#114F22] to-[#0B3C17] text-white">
      {/* Top Brand Logo Area (Matches Reference Image 1:1) */}
      <div className="px-4 pt-6 pb-5 flex flex-col items-center text-center relative">
        {isDrawer && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Cerrar menú"
            className="absolute top-3 right-3 p-2 rounded-lg text-white/80 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        {/* Golden Rice Stalks & Lush Terraces Logo */}
        <svg
          viewBox="0 0 120 76"
          className="w-24 h-16 mb-2 drop-shadow-xs"
          aria-hidden="true"
        >
          <path
            d="M54 53 C49 34, 41 20, 30 10"
            fill="none"
            stroke="#DFC441"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path
            d="M59 51 C58 32, 60 18, 69 7"
            fill="none"
            stroke="#E7CE4D"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M64 53 C70 35, 79 23, 92 15"
            fill="none"
            stroke="#D6B938"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <ellipse cx="42" cy="21" rx="2.3" ry="4.5" transform="rotate(-35 42 21)" fill="#F1D95A" />
          <ellipse cx="35" cy="14" rx="2.1" ry="4.2" transform="rotate(-42 35 14)" fill="#F1D95A" />
          <ellipse cx="62" cy="19" rx="2.4" ry="4.8" transform="rotate(14 62 19)" fill="#F4DF66" />
          <ellipse cx="68" cy="11" rx="2.2" ry="4.4" transform="rotate(24 68 11)" fill="#F4DF66" />
          <ellipse cx="77" cy="26" rx="2.3" ry="4.5" transform="rotate(42 77 26)" fill="#E8CD49" />
          <ellipse cx="86" cy="19" rx="2.1" ry="4.2" transform="rotate(52 86 19)" fill="#E8CD49" />
          <path d="M14 56 C34 41, 62 43, 102 59 C76 56, 42 55, 14 56 Z" fill="#85C93B" />
          <path d="M22 62 C46 51, 74 53, 106 65 C78 64, 48 62, 22 62 Z" fill="#66B431" />
          <path d="M32 68 C56 60, 80 62, 104 70 C78 70, 52 69, 32 68 Z" fill="#479626" />
        </svg>

        <div className="text-[22px] font-extrabold tracking-tight leading-tight text-white">
          AgroControl
        </div>
        <div className="text-[12.5px] italic text-[#CDE6C1] mt-0.5">
          Tu finca en buenas manos
        </div>
      </div>

      {/* Exact 6 Navigation Links matching Reference Image */}
      <nav className="flex-1 py-2 space-y-1 overflow-y-auto" aria-label="Menú principal">
        {visibleSidebarItems.map((item) => {
          const Icon = item.icon;
          const isActive = effectiveActiveMenu === item.key;

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleSidebarSelect(item.key)}
              className={`w-full min-h-[46px] px-6 py-2.5 flex items-center gap-3.5 text-[15px] transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-gradient-to-r from-[#57B42F] to-[#4A9E27] text-white font-bold shadow-xs'
                  : 'text-white/95 font-medium hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="truncate flex-1 text-left">{item.label}</span>
              {item.key === 'bitacora' && unreadBitacoraCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-[#0F2417] text-[10px] font-extrabold tabular-nums">
                  {unreadBitacoraCount}
                </span>
              )}
              {item.key === 'reloj_bomba' && (runningPumpCount > 0 || unreadPumpFuelCount > 0) && (
                <span className="flex items-center gap-1">
                  {unreadPumpFuelCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold tabular-nums">
                      {unreadPumpFuelCount}
                    </span>
                  )}
                  {runningPumpCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-emerald-400 text-[#0F2417] text-[10px] font-extrabold tabular-nums">
                      {runningPumpCount}
                    </span>
                  )}
                </span>
              )}
              {item.key === 'clima' && unreadWeatherCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold tabular-nums">
                  {unreadWeatherCount}
                </span>
              )}
              {item.key === 'notificaciones' && unreadRemindersCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-[#0F2417] text-[10px] font-extrabold tabular-nums">
                  {unreadRemindersCount}
                </span>
              )}
              {item.key === 'papelera' && recycleBinItems.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-white text-[10px] font-extrabold tabular-nums">
                  {recycleBinItems.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Rice Photo + Curved Dark-Green Motto Hill (Matches Reference Image) */}
      <div className="relative h-44 xl:h-52 mt-auto overflow-hidden shrink-0">
        <img
          src={ricePaddyBanner}
          alt="Cultivo de arroz"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-bottom"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0E4D1F] via-[#0E4D1F]/35 to-transparent" />
        {/* Curved dark-green arch at bottom matching reference */}
        <div className="absolute -bottom-6 -left-6 -right-6 h-24 rounded-t-[100%] bg-[#125523]/92 border-t border-[#4B9E28]/35 flex items-center justify-center pb-5 px-4">
          <p className="text-[15px] italic font-semibold text-white text-center leading-snug drop-shadow">
            Producir mejor,
            <br />
            con control
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
    <div className={`min-h-screen w-full max-w-full overflow-x-clip bg-[#F5F8F1] text-[#2F3E33] flex flex-col lg:flex-row pb-16 lg:pb-0 ${pdfOpen ? 'print:hidden' : ''}`}>
      {/* Desktop Fixed/Sticky Forest-Green Sidebar (Exact Reference Width & Style) */}
      <aside className="hidden lg:block w-[240px] shrink-0 sticky top-0 h-screen z-30 border-r border-[#0B3816]">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile & Tablet Slide-Over Sidebar Drawer */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Right Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Panoramic Rice-Field Header (Matches Reference Image Top Strip) */}
        <header className="relative border-b border-[#C6D4B0] overflow-visible">
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            <img
              src={ricePaddyBanner}
              alt="Campos arroceros"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#F9FBF7]/96 via-[#F9FBF7]/82 to-[#F9FBF7]/18" />
            <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/75 to-transparent" />
          </div>

          <div className="relative z-20 max-w-[1400px] mx-auto px-3 sm:px-6 pt-3 pb-3 space-y-2.5">
            {/* Header Top Row: Hamburger + Title & Italic Subtitle + Action Icons & Avatar */}
            <div className="flex items-start sm:items-center justify-between gap-2 sm:gap-3 min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(true)}
                  aria-label="Abrir menú de navegación"
                  className="lg:hidden min-w-[40px] min-h-[40px] rounded-lg bg-[#114C20] text-white flex items-center justify-center shadow-xs shrink-0 cursor-pointer"
                >
                  <Menu className="w-5 h-5" />
                </button>
                {(canGoBack || effectiveActiveMenu !== 'inicio') && (
                  <button
                    type="button"
                    onClick={handleGoBackInApp}
                    title="Volver a la página anterior"
                    aria-label="Volver a la página anterior"
                    className="min-h-[40px] px-2.5 rounded-lg bg-white/95 hover:bg-white border border-[#B8CCA0] text-[#114C20] text-xs font-bold flex items-center gap-1 shadow-xs shrink-0 cursor-pointer transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">Volver</span>
                  </button>
                )}
                <div className="min-w-0">
                  <h1 className="text-sm sm:text-xl lg:text-[23px] font-extrabold text-[#0F2417] tracking-tight leading-tight truncate">
                    Control Integral de Finca Arrocera
                  </h1>
                  <p className="text-[11px] sm:text-[14px] italic font-semibold text-[#1E3A28] truncate">
                    {getSectionSubtitle()}
                  </p>
                </div>
              </div>

              {/* Right Cluster: Buscar, Preguntar IA, Voz IA, Factura, Working Alerts Bell, User Initials Circle */}
              <div className="flex items-center gap-1 sm:gap-2 shrink-0 relative">
                {!isRestrictedFieldRole && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSearchOpen(true)}
                      title="Búsqueda instantánea en todas las fincas y módulos (Ctrl+K)"
                      className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/95 hover:bg-white border border-[#B8CCA0] text-[#114C20] text-xs font-bold flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Search className="w-4 h-4" />
                      <span className="hidden sm:inline">Buscar</span>
                      <span className="hidden lg:inline text-[10px] font-semibold text-[#4E7428] bg-[#EBF2DE] px-1.5 py-0.5 rounded">
                        ⌘K
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSidebarSelect('consultas_ia')}
                      title="Preguntar a la IA sobre inversiones, fechas, campos y reglas por etapa"
                      className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer transition-colors ${
                        effectiveActiveMenu === 'consultas_ia'
                          ? 'bg-[#54AB2E] text-white'
                          : 'bg-white/95 hover:bg-white border border-[#B8CCA0] text-[#114C20]'
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                      <span className="hidden md:inline">Preguntar IA</span>
                    </button>
                  </>
                )}

                {canWriteFullOps && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        openVoice(dataset.farms.length === 0 ? 'crear_finca' : 'operacion')
                      }
                      className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#18642B] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Mic className="w-4 h-4" />
                      <span className="hidden sm:inline">Voz IA</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/95 hover:bg-white border border-[#B8CCA0] text-[#114C20] text-xs font-bold flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Camera className="w-4 h-4" />
                      <span className="hidden sm:inline">Factura</span>
                    </button>
                  </>
                )}

                {/* Working Alerts Bell (Matches Bell Icon in Top Right of Image) */}
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setAlertsOpen((o) => {
                      if (o) setExpandedWeatherAlertId(null);
                      return !o;
                    });
                  }}
                  aria-label="Resumen de alertas climáticas y estado de fincas"
                  className="relative w-10 h-10 rounded-full bg-white/90 hover:bg-white text-[#114C20] border border-[#C6D4B0] flex items-center justify-center shadow-xs cursor-pointer"
                >
                  <Bell className="w-4 h-4 fill-[#114C20]" />
                  {totalBellAlertsCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                      {totalBellAlertsCount}
                    </span>
                  )}
                </button>

                {alertsOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => {
                        setAlertsOpen(false);
                        setExpandedWeatherAlertId(null);
                      }}
                    />
                    <div className="absolute right-0 sm:right-12 top-12 w-[min(92vw,375px)] bg-white border border-[#C6D4B0] rounded-xl shadow-lg p-3 z-50 text-xs space-y-2.5 max-h-[82vh] overflow-y-auto">
                      {user.role === 'admin' && pumpFuelAlerts.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between font-bold text-red-700 pb-1 border-b border-[#E2E8F0]">
                            <span className="flex items-center gap-1.5">
                              <Fuel className="w-3.5 h-3.5" />
                              Alertas Gasoil Bomba ({unreadPumpFuelCount} sin leer)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setAlertsOpen(false);
                                setActiveMenu('reloj_bomba');
                              }}
                              className="text-[11px] underline cursor-pointer"
                            >
                              Ver auditoría
                            </button>
                          </div>
                          <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {pumpFuelAlerts.map((pa) => (
                              <SwipeableNotificationItem
                                key={pa.id}
                                onDismiss={() => handleDismissPumpFuelAlert(pa.id)}
                                dismissLabel="Eliminar"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAlertsOpen(false);
                                    if (pa.fincaId) selectFarmTab(pa.fincaId);
                                    setActiveMenu('reloj_bomba');
                                    if (!pa.isRead) {
                                      void api
                                        .markPumpFuelAlertsRead(pa.id)
                                        .then(loadPumpFuelAudit);
                                    }
                                  }}
                                  className={`w-full text-left p-2 rounded-lg cursor-pointer border ${
                                    pa.isRead
                                      ? 'bg-slate-50 border-slate-200'
                                      : pa.severity === 'critical'
                                      ? 'bg-red-50 border-red-300 hover:bg-red-100'
                                      : 'bg-amber-50 border-amber-300 hover:bg-amber-100'
                                  }`}
                                >
                                  <div className="font-bold text-[#0F2417] truncate">
                                    {pa.title}
                                  </div>
                                  <div className="text-[11px] text-[#334155] line-clamp-2">
                                    {pa.message}
                                  </div>
                                </button>
                              </SwipeableNotificationItem>
                            ))}
                          </div>
                        </div>
                      )}
                      {unreadDailyLogs.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between font-bold text-[#114C20] pb-1 border-b border-[#E2E8F0]">
                            <span className="flex items-center gap-1.5">
                              <BookOpenText className="w-3.5 h-3.5" />
                              Bitácoras Sin Leer ({unreadBitacoraCount})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setAlertsOpen(false);
                                setActiveMenu('bitacora');
                              }}
                              className="text-[11px] underline cursor-pointer"
                            >
                              Abrir bitácora
                            </button>
                          </div>
                          <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {unreadDailyLogs.map((dl) => (
                              <SwipeableNotificationItem
                                key={dl.id}
                                onDismiss={() => handleDismissUnreadDailyLog(dl.id)}
                                dismissLabel="Quitar"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAlertsOpen(false);
                                    setActiveMenu('bitacora');
                                    void api.markDailyLogRead(dl.id).then(loadDailyLogs);
                                  }}
                                  className="w-full text-left p-2 rounded-lg cursor-pointer border bg-amber-50 border-amber-200 hover:bg-amber-100"
                                >
                                  <div className="font-bold text-[#0F2417] truncate">
                                    {dl.fincaNombre} · {dl.tituloActividad}
                                  </div>
                                  <div className="text-[11px] text-[#334155] line-clamp-2">
                                    {dl.authorName}: {dl.mensaje}
                                  </div>
                                </button>
                              </SwipeableNotificationItem>
                            ))}
                          </div>
                        </div>
                      )}
                      {!isRestrictedFieldRole && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between font-bold text-[#0E56A3] pb-1 border-b border-[#E2E8F0]">
                            <span className="flex items-center gap-1.5">
                              <CloudRain className="w-3.5 h-3.5" />
                              Alertas del Tiempo ({weatherNotifications.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setAlertsOpen(false);
                                setExpandedWeatherAlertId(null);
                                setActiveMenu('clima');
                              }}
                              className="text-[11px] underline cursor-pointer"
                            >
                              Ver todo
                            </button>
                          </div>

                          {weatherNotifications.length === 0 ? (
                            <div className="p-2.5 rounded-lg bg-[#F5F8F1] border border-dashed border-[#CBD8B8] text-[11px] text-[#475569] text-center">
                              Sin alertas del tiempo pendientes.
                            </div>
                          ) : (
                            <>
                              <div className="text-[10px] text-[#64748B] flex items-center justify-between">
                                <span>Toca una alerta para abrir y leerla</span>
                                <span className="font-semibold text-red-700">← Desliza para eliminar</span>
                              </div>
                              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                                {weatherNotifications.map((wn) => {
                                  const isExpanded = expandedWeatherAlertId === wn.id;
                                  return (
                                    <SwipeableNotificationItem
                                      key={wn.id}
                                      onDismiss={() => handleDeleteWeatherNotification(wn.id)}
                                      dismissLabel="Eliminar"
                                    >
                                      <div
                                        className={`w-full rounded-lg border transition-colors ${
                                          wn.alertType === 'raining_now'
                                            ? 'bg-red-50 border-red-200'
                                            : wn.alertType === 'high_rain_today'
                                            ? 'bg-amber-50 border-amber-200'
                                            : 'bg-sky-50 border-sky-200'
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setExpandedWeatherAlertId((prev) =>
                                              prev === wn.id ? null : wn.id
                                            );
                                            if (!wn.isRead) {
                                              setWeatherNotifications((prev) =>
                                                prev.map((item) =>
                                                  item.id === wn.id
                                                    ? { ...item, isRead: true }
                                                    : item
                                                )
                                              );
                                              void api
                                                .markWeatherNotificationsRead(wn.id)
                                                .catch(() => {});
                                            }
                                          }}
                                          className="w-full text-left p-2.5 cursor-pointer"
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="font-bold text-[#0F2417] leading-snug">
                                              {!wn.isRead && (
                                                <span className="inline-block w-2 h-2 rounded-full bg-red-600 mr-1.5 align-middle" />
                                              )}
                                              {wn.title}
                                            </div>
                                            <ChevronDown
                                              className={`w-3.5 h-3.5 shrink-0 text-[#475569] transition-transform ${
                                                isExpanded ? 'rotate-180' : ''
                                              }`}
                                            />
                                          </div>
                                          {!isExpanded && (
                                            <div className="text-[11px] text-[#334155] line-clamp-2 mt-0.5">
                                              {wn.message}
                                            </div>
                                          )}
                                        </button>

                                        {isExpanded && (
                                          <div className="px-2.5 pb-2.5 pt-1 border-t border-black/10 space-y-2 text-[11px] text-[#1E293B]">
                                            <p className="leading-relaxed">{wn.message}</p>
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#475569] tabular-nums">
                                              <span>
                                                Prob: <strong>{Math.round(wn.rainProbability)}%</strong> ·{' '}
                                                <strong>{wn.precipitationMm} mm</strong>
                                              </span>
                                              <span>
                                                {new Date(wn.createdAt).toLocaleString('es-DO')}
                                              </span>
                                            </div>
                                            <div className="flex items-center justify-between gap-2 pt-0.5">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setAlertsOpen(false);
                                                  setExpandedWeatherAlertId(null);
                                                  setActiveMenu('clima');
                                                }}
                                                className="px-2 py-1 rounded bg-[#114C20] hover:bg-[#19662D] text-white text-[10px] font-bold cursor-pointer"
                                              >
                                                Ver gráfica de lluvias →
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => void handleDeleteWeatherNotification(wn.id)}
                                                className="px-2 py-1 rounded bg-white border border-red-300 text-red-700 hover:bg-red-100 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                              >
                                                <Trash2 className="w-3 h-3" />
                                                Eliminar
                                              </button>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    </SwipeableNotificationItem>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      <div>
                        <div className="font-bold text-[#114C20] pb-1.5 border-b border-[#E2E8F0]">
                          Estado Actual de Fincas
                        </div>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1.5">
                          {farmAlerts.map((al, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => {
                                setAlertsOpen(false);
                                setExpandedWeatherAlertId(null);
                                if (al.farmId) {
                                  selectFarmTab(al.farmId);
                                  setActiveMenu('inicio');
                                }
                              }}
                              className="w-full text-left p-2 rounded-lg bg-[#F5F8F1] hover:bg-[#EBF2DE] cursor-pointer"
                            >
                              <div className="font-bold text-[#114C20]">{al.title}</div>
                              <div className="text-[11px] text-[#475569]">{al.detail}</div>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between font-bold text-[#114C20] pb-1 border-b border-[#E2E8F0]">
                          <span className="flex items-center gap-1.5">
                            <BellRing className="w-3.5 h-3.5" />
                            Recordatorios Programados ({unreadRemindersCount} nuevos)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setAlertsOpen(false);
                              setExpandedWeatherAlertId(null);
                              handleSidebarSelect('notificaciones');
                            }}
                            className="text-[11px] underline cursor-pointer"
                          >
                            Programar / Ver todos
                          </button>
                        </div>
                        {unreadReminderNotifications.length > 0 ? (
                          <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {unreadReminderNotifications.slice(0, 6).map((rn) => (
                              <div
                                key={rn.id}
                                className="p-2 rounded-lg bg-amber-50 border border-amber-300 space-y-1"
                              >
                                <div className="font-bold text-[#0F2417] truncate">
                                  {rn.title}
                                </div>
                                <div className="text-[11px] text-[#334155] line-clamp-2">
                                  {rn.message}
                                </div>
                                <div className="flex items-center gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void api
                                        .markReminderNotificationsRead(rn.id)
                                        .then(loadReminders);
                                    }}
                                    className="text-[10px] font-bold text-[#114C20] underline cursor-pointer"
                                  >
                                    Marcar leído
                                  </button>
                                  {canWrite && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void api.completeReminder(rn.reminderId).then(loadReminders);
                                      }}
                                      className="text-[10px] font-bold text-emerald-800 underline cursor-pointer"
                                    >
                                      Realizado
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAlertsOpen(false);
                                      handleSidebarSelect('notificaciones');
                                    }}
                                    className="text-[10px] font-bold text-[#475569] underline cursor-pointer ml-auto"
                                  >
                                    Abrir →
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : upcomingActiveReminders.length > 0 ? (
                          <div className="space-y-1">
                            {upcomingActiveReminders.map((rem) => {
                              const cd = formatReminderCountdown(rem.nextTriggerAt);
                              return (
                                <button
                                  key={rem.id}
                                  type="button"
                                  onClick={() => {
                                    setAlertsOpen(false);
                                    handleSidebarSelect('notificaciones');
                                  }}
                                  className="w-full text-left p-2 rounded-lg bg-[#F5F8F1] hover:bg-[#EBF2DE] cursor-pointer"
                                >
                                  <div className="font-bold text-[#0F2417] truncate">
                                    {rem.titulo}
                                  </div>
                                  <div className="text-[11px] text-[#475569] tabular-nums">
                                    {rem.fincaNombre} · {cd.text} ({formatReminderDateTime(rem.nextTriggerAt || rem.targetAt)})
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-2 rounded-lg bg-[#F5F8F1] border border-dashed border-[#CBD8B8] text-[11px] text-[#475569] text-center">
                            Sin recordatorios programados activos.
                          </div>
                        )}
                      </div>

                      <div className="pt-1.5 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsOpen(false);
                            setExpandedWeatherAlertId(null);
                            if (canWriteFullOps) {
                              setReminderDraftPrefill({
                                fincaId: activeFarm?.id || dataset.farms[0]?.id,
                                openForm: true,
                              });
                            }
                            handleSidebarSelect('notificaciones');
                          }}
                          className="w-full py-1.5 px-2.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold flex items-center justify-center gap-1.5 text-[11px] cursor-pointer"
                        >
                          <BellRing className="w-3.5 h-3.5" />
                          Programar aviso
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsOpen(false);
                            setExpandedWeatherAlertId(null);
                            handleSidebarSelect('configuracion');
                          }}
                          className="w-full py-1.5 px-2.5 rounded-lg bg-[#F5F8F1] hover:bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] font-bold flex items-center justify-center gap-1.5 text-[11px] cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          Sonido y vibración
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {/* User Initials Circle (Matches JD Avatar in Reference Image) */}
                <button
                  type="button"
                  onClick={() => {
                    setAlertsOpen(false);
                    setAccountMenuOpen((o) => !o);
                  }}
                  title={`${user.name} (${user.role})`}
                  className="min-w-[40px] h-10 px-2 rounded-full bg-[#135122] hover:bg-[#19662D] text-white font-bold text-sm flex items-center justify-center gap-0.5 border-2 border-white shadow-sm cursor-pointer"
                >
                  <span>{getInitials(user.name)}</span>
                  <ChevronDown className="w-3 h-3 hidden sm:block opacity-85" />
                </button>

                {accountMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setAccountMenuOpen(false)}
                    />
                    <div className="absolute right-0 top-12 w-60 bg-white border border-[#C6D4B0] rounded-xl shadow-lg p-3 z-50 text-xs space-y-2">
                      <div className="pb-2 border-b border-[#E2E8F0]">
                        <div className="font-bold text-[#114C20] truncate">{user.name}</div>
                        <div className="text-[11px] text-[#64748B] truncate">{user.email}</div>
                        <div className="text-[11px] font-semibold text-[#4E7428] capitalize mt-0.5">
                          Rol: {user.role}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSidebarSelect('configuracion')}
                        className="w-full px-2.5 py-2 rounded-lg hover:bg-[#F2F6EA] text-[#1E293B] font-semibold flex items-center gap-2 text-left cursor-pointer"
                      >
                        <Settings className="w-4 h-4 text-[#114C20]" />
                        Configuración y Respaldo
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSidebarSelect('papelera')}
                        className="w-full px-2.5 py-2 rounded-lg hover:bg-[#F2F6EA] text-[#1E293B] font-semibold flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Trash2 className="w-4 h-4 text-[#114C20]" />
                          Papelera de Reciclaje
                        </span>
                        {recycleBinItems.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#EBF2DE] text-[#114C20] text-[10px] font-extrabold tabular-nums">
                            {recycleBinItems.length}
                          </span>
                        )}
                      </button>
                      {!isRestrictedFieldRole && (
                        <button
                          type="button"
                          disabled={downloadingFixedBackup}
                          onClick={() => {
                            setAccountMenuOpen(false);
                            void handleDownloadFixedBackupNow();
                          }}
                          className="w-full px-2.5 py-2 rounded-lg hover:bg-[#EBF2DE] text-[#114C20] font-semibold flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-60"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <FileSpreadsheet className="w-4 h-4 shrink-0 text-[#4E7428]" />
                            <span className="truncate">
                              {downloadingFixedBackup ? 'Generando...' : 'backup finca.xlsx'}
                            </span>
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 flex items-center gap-1 ${
                              hasPendingLocalBackup
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-[#E3F3DD] text-[#114C20]'
                            }`}
                          >
                            <Download className="w-2.5 h-2.5" />
                            {hasPendingLocalBackup ? 'Cambios' : 'Al día'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleLogout()}
                        className="w-full px-2.5 py-2 rounded-lg hover:bg-red-50 text-red-700 font-semibold flex items-center gap-2 text-left cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        Cerrar sesión
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Isolated Farm Workspace Tabs Pill Bar sitting inside the panoramic strip */}
            <div className="w-full max-w-full min-w-0 bg-white/95 backdrop-blur-xs border border-[#C5D8B3] rounded-xl px-2.5 py-1.5 shadow-xs flex items-center gap-1.5 overflow-x-auto">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#114C20] whitespace-nowrap shrink-0 flex items-center gap-1 px-1">
                <MapPin className="w-3.5 h-3.5 text-[#54AB2E]" />
                Fincas:
              </span>

              {dataset.farms.map((farm, idx) => {
                const isSelected = workspaceMode === 'farm' && filters.fincaId === farm.id;
                const displayName = getFarmDisplayName(farm, idx);
                const isRenaming = renamingFarmId === farm.id && canWriteFullOps;

                if (isRenaming) {
                  return (
                    <form
                      key={farm.id}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void commitInlineRename();
                      }}
                      className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#EBF2DE] border border-[#54AB2E] shrink-0"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={renamingValue}
                        onChange={(e) => setRenamingValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setRenamingFarmId(null);
                        }}
                        placeholder="Finca (ej. Laurel 78 tareas)"
                        className="w-32 sm:w-40 px-2 py-0.5 text-xs font-bold text-[#114C20] bg-white border border-[#8BAE5C] rounded focus:outline-none focus:border-[#114C20]"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={renamingArea}
                        onChange={(e) => setRenamingArea(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setRenamingFarmId(null);
                        }}
                        placeholder="ta"
                        title="Cantidad de tareas de esta finca"
                        className="w-16 px-1.5 py-0.5 text-xs font-bold tabular-nums text-[#114C20] bg-white border border-[#8BAE5C] rounded focus:outline-none focus:border-[#114C20]"
                      />
                      <button
                        type="submit"
                        disabled={savingRename}
                        title="Guardar nombre"
                        className="p-1 rounded bg-[#114C20] hover:bg-[#19662D] text-white cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingFarmId(null)}
                        title="Cancelar"
                        className="p-1 rounded bg-white hover:bg-slate-100 text-[#475569] border border-[#CBD5E1] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </form>
                  );
                }

                const farmEffArea = resolveEffectiveFarmArea(farm);
                return (
                  <div
                    key={farm.id}
                    className={`rounded-lg border whitespace-nowrap shrink-0 flex items-center transition-colors ${
                      isSelected
                        ? 'bg-[#114C20] text-white border-[#114C20]'
                        : 'bg-[#F5F8F1] text-[#114C20] border-[#D4DFC1] hover:bg-[#EBF2DE]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectFarmTab(farm.id)}
                      onDoubleClick={() => {
                        if (canWriteFullOps) startInlineRename(farm);
                      }}
                      title={
                        canWriteFullOps
                          ? 'Clic para abrir · Doble clic o lápiz para editar nombre y tareas'
                          : displayName
                      }
                      className="pl-3 pr-2 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className={!farm.nombre ? 'italic opacity-90' : ''}>
                        {displayName}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          isSelected
                            ? 'bg-white/15 text-[#EBF2DE]'
                            : 'bg-white text-[#4E7428]'
                        }`}
                      >
                        {farmEffArea} ta
                      </span>
                    </button>
                    {canWriteFullOps && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startInlineRename(farm);
                        }}
                        title="Renombrar finca en esta pestaña"
                        aria-label={`Renombrar ${displayName}`}
                        className={`pr-2 pl-1 py-1.5 rounded-r-lg cursor-pointer ${
                          isSelected
                            ? 'text-white/80 hover:text-white'
                            : 'text-[#4E7428] hover:text-[#114C20]'
                        }`}
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}

              {!isRestrictedFieldRole && dataset.farms.length > 0 && (
                <button
                  type="button"
                  onClick={openGeneralSummaryTab}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                    workspaceMode === 'general_all'
                      ? 'bg-[#54AB2E] text-white border-[#449123]'
                      : 'bg-[#F5F8F1] text-[#114C20] border-[#8BAE5C] hover:bg-[#EBF2DE]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Resumen general de todas las fincas
                </button>
              )}

              {canWriteFullOps && (
                <button
                  type="button"
                  onClick={() => void handleCreateBlankFarmTab()}
                  title="Crear una nueva pestaña de Finca (para agregar campos dentro de esta finca, ve a Campos de esta finca)"
                  className="ml-auto px-3 py-1.5 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] border border-[#8BAE5C] text-[#114C20] text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nueva finca
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 min-w-0 max-w-[1400px] w-full mx-auto px-3 sm:px-6 py-4 space-y-4 overflow-x-clip">
          {pendingInviteToken && !inviteBannerDismissed && (
            <div className="bg-[#EBF2DE] border border-[#8BAE5C] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#114C20]">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <Link2 className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 text-[#4E7428]" />
                <div className="min-w-0">
                  <div className="font-extrabold">Enlace de invitación de encargado abierto</div>
                  <div className="text-[11px] text-[#334155]">
                    Estás conectado como <strong>{user.name}</strong> ({user.email}). Para registrar a un encargado en este navegador, cierra sesión o abre este enlace en modo incógnito.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleLogout(true)}
                  className="px-3 py-1.5 rounded-lg bg-[#114C20] text-white font-bold cursor-pointer flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Cerrar sesión y abrir enlace
                </button>
                <button
                  type="button"
                  onClick={() => clearPendingInvite()}
                  aria-label="Cerrar aviso de invitación"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {quotaExceeded && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  La clave demo de Google Maps alcanzó temporalmente su límite diario de cuota. El predictor de lluvia continúa funcionando con el respaldo meteorológico y selector de coordenadas.
                </span>
              </div>
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold underline text-amber-900 shrink-0"
              >
                Ver detalles en Google Maps Developers →
              </a>
            </div>
          )}

          {floatingReminderToast && (
            <div className="rounded-xl px-4 py-3 border shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs bg-amber-50 border-amber-300 text-[#0F2417]">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <BellRing className="w-4 h-4 shrink-0 text-[#114C20] mt-0.5 sm:mt-0" />
                <div className="min-w-0">
                  <div className="font-extrabold">{floatingReminderToast.title}</div>
                  <div className="text-[11px] text-[#334155]">
                    {floatingReminderToast.message}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {canWrite && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = floatingReminderToast.reminderId;
                        setFloatingReminderToast(null);
                        void api.completeReminder(targetId).then(loadReminders);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold cursor-pointer"
                    >
                      Realizado
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = floatingReminderToast.reminderId;
                        setFloatingReminderToast(null);
                        void api.snoozeReminder(targetId, 15, 'minutos').then(loadReminders);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-950 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Clock className="w-3 h-3" />
                      +15 min
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = floatingReminderToast.reminderId;
                        setFloatingReminderToast(null);
                        void api.snoozeReminder(targetId, 1, 'dias').then(loadReminders);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-950 font-bold cursor-pointer"
                    >
                      +1 día
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const notifId = floatingReminderToast.id;
                    setFloatingReminderToast(null);
                    void api.markReminderNotificationsRead(notifId).then(loadReminders);
                    handleSidebarSelect('notificaciones');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white border border-[#C6D4B0] text-[#114C20] font-bold cursor-pointer"
                >
                  Abrir Notificaciones
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const notifId = floatingReminderToast.id;
                    setFloatingReminderToast(null);
                    void api.markReminderNotificationsRead(notifId).then(loadReminders);
                  }}
                  aria-label="Cerrar recordatorio"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {floatingRainToast && (
            <div
              className={`rounded-xl px-4 py-3 border shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs ${
                floatingRainToast.alertType === 'raining_now'
                  ? 'bg-red-50 border-red-300 text-red-950'
                  : floatingRainToast.alertType === 'high_rain_today'
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-sky-50 border-sky-300 text-sky-950'
              }`}
            >
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <CloudRain className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                <div className="min-w-0">
                  <div className="font-extrabold">{floatingRainToast.title}</div>
                  <div className="text-[11px] opacity-90">{floatingRainToast.message}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setFloatingRainToast(null);
                    setActiveMenu('clima');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#114C20] text-white font-bold cursor-pointer"
                >
                  Ver gráfica y mensajes
                </button>
                <button
                  type="button"
                  onClick={() => setFloatingRainToast(null)}
                  aria-label="Cerrar aviso de lluvia"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {floatingActivityToast && (
            <div className="rounded-xl px-4 py-3 border shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs bg-emerald-50 border-emerald-300 text-emerald-950">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                {floatingActivityToast.kind === 'bitacora' ? (
                  <MessageCircle className="w-4 h-4 shrink-0 text-[#25D366] fill-[#25D366] mt-0.5 sm:mt-0" />
                ) : (
                  <Gauge className="w-4 h-4 shrink-0 text-[#114C20] mt-0.5 sm:mt-0" />
                )}
                <div className="min-w-0">
                  <div className="font-extrabold">{floatingActivityToast.title}</div>
                  {floatingActivityToast.preview && (
                    <div className="text-[11px] opacity-90 truncate">
                      {floatingActivityToast.preview}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const target =
                      floatingActivityToast.kind === 'bitacora'
                        ? 'bitacora'
                        : 'reloj_bomba';
                    if (floatingActivityToast.fincaId) {
                      selectFarmTab(floatingActivityToast.fincaId);
                    }
                    setFloatingActivityToast(null);
                    setActiveMenu(target);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#114C20] text-white font-bold cursor-pointer"
                >
                  Abrir ahora
                </button>
                <button
                  type="button"
                  onClick={() => setFloatingActivityToast(null)}
                  aria-label="Cerrar notificación"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {user.role === 'admin' && floatingPumpFuelToast && (
            <div className="rounded-xl px-4 py-3 border shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs bg-red-50 border-red-300 text-red-950">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <Fuel className="w-4 h-4 shrink-0 text-red-700 mt-0.5 sm:mt-0" />
                <div className="min-w-0">
                  <div className="font-extrabold">{floatingPumpFuelToast.title}</div>
                  {floatingPumpFuelToast.preview && (
                    <div className="text-[11px] opacity-90">
                      {floatingPumpFuelToast.preview}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (floatingPumpFuelToast.fincaId) {
                      selectFarmTab(floatingPumpFuelToast.fincaId);
                    }
                    setFloatingPumpFuelToast(null);
                    setActiveMenu('reloj_bomba');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer"
                >
                  Revisar Reloj y Gasoil
                </button>
                <button
                  type="button"
                  onClick={() => setFloatingPumpFuelToast(null)}
                  aria-label="Cerrar alerta de gasoil"
                  className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {workspaceMode === 'farm' &&
            activeFarm &&
            effectiveActiveMenu !== 'parcelas' &&
            effectiveActiveMenu !== 'papelera' &&
            effectiveActiveMenu !== 'configuracion' && (
              <div className="bg-[#EBF2DE] border border-[#C6D4B0] rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#114C20]">
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-[#54AB2E] shrink-0" />
                  <span>
                    Pestaña aislada abierta: <strong>{activeFarmDisplay}</strong>{' '}
                    <span className="text-[#475569]">
                      (los datos mostrados y cada nuevo registro se guardan exclusivamente en esta finca)
                    </span>
                  </span>
                </div>
                {!isRestrictedFieldRole && dataset.farms.length > 1 && (
                  <button
                    type="button"
                    onClick={openGeneralSummaryTab}
                    className="text-[11px] font-bold text-[#114C20] underline hover:text-[#54AB2E] cursor-pointer"
                  >
                    Ver resumen general de todas las fincas →
                  </button>
                )}
              </div>
            )}

          {/* INICIO */}
          {effectiveActiveMenu === 'inicio' && isRestrictedFieldRole && (
            <FieldHomeView
              farms={dataset.farms}
              varietiesCatalog={dataset.varietiesCatalog || []}
              dailyLogs={dailyLogs}
              pumpSessions={pumpSessions}
              currentUser={user}
              selectedFarmId={filters.fincaId}
              onSelectFarm={selectFarmTab}
              onOpenBitacora={() => handleSidebarSelect('bitacora')}
              onOpenPumpClock={
                showPumpMenu ? () => handleSidebarSelect('reloj_bomba') : undefined
              }
            />
          )}

          {effectiveActiveMenu === 'inicio' &&
            !isRestrictedFieldRole &&
            workspaceMode === 'general_all' && (
              <ConsolidatedSummaryView
                dataset={dataset}
                filters={filters}
                onFiltersChange={setFilters}
                onOpenFarmTab={selectFarmTab}
                onOpenCategoryDrilldown={openCategoryDrilldown}
                onOpenProductionDrilldown={openProductionDrilldown}
                onOpenGasoilDrilldown={openGasoilDrilldown}
                onOpenSettlementDrilldown={openSettlementDrilldown}
                onOpenParcelsDrilldown={openParcelsDrilldown}
                onNavigateTab={navigateLegacyTarget}
                onOpenPdf={openPdfWithType}
                onOpenVoice={() => openVoice('operacion')}
                canWrite={canWrite}
              />
            )}

          {effectiveActiveMenu === 'inicio' &&
            !isRestrictedFieldRole &&
            workspaceMode === 'farm' && (
              <DashboardView
                dataset={dataset}
                filters={filters}
                onFiltersChange={setFilters}
                onSelectFarmWorkspace={selectFarmTab}
                onOpenConsolidated={openGeneralSummaryTab}
                onOpenRegisterField={() => {
                  setAutoOpenFarmForm(true);
                  setActiveMenu('parcelas');
                }}
                onOpenVoice={() => openVoice(dataset.farms.length === 0 ? 'crear_finca' : 'operacion')}
                onOpenVoiceFarm={() => openVoice('crear_finca')}
                onOpenCamera={() => setCameraOpen(true)}
                onOpenManual={() => {
                  setExpenseDrilldown(null);
                  setExpensesOpenForm(true);
                  setActiveMenu('gastos');
                  setExpenseSubTab('gastos');
                }}
                onNavigateTab={navigateLegacyTarget}
                onOpenCategoryDrilldown={openCategoryDrilldown}
                onOpenProductionDrilldown={openProductionDrilldown}
                onOpenGasoilDrilldown={openGasoilDrilldown}
                onOpenSettlementDrilldown={openSettlementDrilldown}
                onOpenParcelsDrilldown={() => openParcelsDrilldown(filters.fincaId || undefined)}
                onOpenPdf={openPdfWithType}
                weatherReports={weatherReports}
                unreadWeatherCount={unreadWeatherCount}
                onOpenWeather={() => handleSidebarSelect('clima')}
                canWrite={canWrite}
                isAdmin={user.role === 'admin'}
              />
            )}

          {/* GASTOS (Includes Sub-Tabs for Gastos Operativos, Aplicaciones & Gasoil) */}
          {effectiveActiveMenu === 'gastos' && !isRestrictedFieldRole && (
            <div className="space-y-4">
              <div className="bg-white border border-[#DCE6D0] rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'gastos' as const, label: 'Gastos Operativos', icon: ReceiptText },
                  { key: 'aplicaciones' as const, label: 'Aplicaciones de Agroquímicos', icon: Sprout },
                  { key: 'gasoil' as const, label: 'Consumo de Gasoil', icon: Droplets },
                  { key: 'financiamiento' as const, label: 'Financiamiento e Intereses', icon: Landmark },
                ].map((sub) => {
                  const Icon = sub.icon;
                  const active = expenseSubTab === sub.key;
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => {
                        setExpensesOpenForm(false);
                        setExpenseDrilldown(null);
                        setGasoilDrilldown(null);
                        setExpenseSubTab(sub.key);
                      }}
                      className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#114C20] text-white shadow-2xs'
                          : 'text-[#334155] hover:bg-[#F2F6EA] hover:text-[#114C20]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              {expenseSubTab === 'gastos' && (
                <ExpensesView
                  expenses={dataset.expenses}
                  farms={dataset.farms}
                  financingConfig={dataset.financingConfig}
                  selectedFarmId={filters.fincaId}
                  canWrite={canWrite}
                  onRefresh={loadDataset}
                  onOpenVoice={() => openVoice('operacion')}
                  onOpenCamera={() => setCameraOpen(true)}
                  onOpenPdf={openPdfWithType}
                  onOpenReceiptVoucher={(voucher) => setReceiptVoucherModalData(voucher)}
                  onReceiptIssued={handleReceiptIssued}
                  onOpenFinancingModule={() => setExpenseSubTab('financiamiento')}
                  drilldownFilter={expenseDrilldown}
                  onClearDrilldown={() => setExpenseDrilldown(null)}
                  initialShowForm={expensesOpenForm}
                />
              )}

              {expenseSubTab === 'aplicaciones' && (
                <ApplicationsView
                  applications={dataset.applications}
                  farms={dataset.farms}
                  selectedFarmId={filters.fincaId}
                  canWrite={canWrite}
                  onRefresh={loadDataset}
                  onOpenVoice={() => openVoice('operacion')}
                  onOpenPdf={openPdfWithType}
                  onOpenReceiptVoucher={(voucher) => setReceiptVoucherModalData(voucher)}
                  onReceiptIssued={handleReceiptIssued}
                  onOpenScheduleReminder={(prefill) => {
                    setReminderDraftPrefill({
                      fincaId: prefill?.fincaId,
                      titulo: prefill?.titulo,
                      tipoActividad: 'aplicacion',
                      openForm: true,
                    });
                    handleSidebarSelect('notificaciones');
                  }}
                />
              )}

              {expenseSubTab === 'gasoil' && (
                <GasoilView
                  gasoilLogs={dataset.gasoil}
                  farms={dataset.farms}
                  selectedFarmId={filters.fincaId}
                  canWrite={canWrite}
                  onRefresh={loadDataset}
                  onOpenPdf={openPdfWithType}
                  drilldownFilter={gasoilDrilldown}
                  onClearDrilldown={() => setGasoilDrilldown(null)}
                />
              )}

              {expenseSubTab === 'financiamiento' && (
                <FinancingModuleView
                  expenses={dataset.expenses}
                  farms={dataset.farms}
                  financingConfig={dataset.financingConfig}
                  selectedFarmId={filters.fincaId}
                  canWrite={canWrite}
                  onRefresh={loadDataset}
                  onOpenExpenseDrilldown={openCategoryDrilldown}
                />
              )}
            </div>
          )}

          {/* INGRESOS (Includes Sub-Tabs for Producción e Ingresos & Liquidación) */}
          {effectiveActiveMenu === 'ingresos' && !isRestrictedFieldRole && (
            <div className="space-y-4">
              <div className="bg-white border border-[#DCE6D0] rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'produccion' as const, label: 'Producción, Cosecha e Ingresos', icon: Wheat },
                  { key: 'liquidacion' as const, label: 'Liquidación de Encargados', icon: Scale },
                ].map((sub) => {
                  const Icon = sub.icon;
                  const active = incomeSubTab === sub.key;
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => {
                        setProductionDrilldown(null);
                        setSettlementDrilldown(null);
                        setIncomeSubTab(sub.key);
                      }}
                      className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#114C20] text-white shadow-2xs'
                          : 'text-[#334155] hover:bg-[#F2F6EA] hover:text-[#114C20]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              {incomeSubTab === 'produccion' && (
                <ProductionView
                  production={dataset.production}
                  farms={dataset.farms}
                  selectedFarmId={filters.fincaId}
                  canWrite={canWrite}
                  onRefresh={loadDataset}
                  onOpenPdf={openPdfWithType}
                  drilldownFilter={productionDrilldown}
                  onClearDrilldown={() => setProductionDrilldown(null)}
                />
              )}

              {incomeSubTab === 'liquidacion' && (
                <SettlementView
                  dataset={dataset}
                  filters={filters}
                  onFiltersChange={setFilters}
                  canWrite={canWrite}
                  onRefresh={loadDataset}
                  onOpenPdf={openPdfWithType}
                  drilldownFilter={settlementDrilldown}
                  onClearDrilldown={() => setSettlementDrilldown(null)}
                  onOpenProductionDrilldown={openProductionDrilldown}
                />
              )}
            </div>
          )}

          {/* PARCELAS / LOTES */}
          {effectiveActiveMenu === 'parcelas' && !isRestrictedFieldRole && (
            <FarmsView
              farms={dataset.farms}
              varietiesCatalog={dataset.varietiesCatalog || []}
              currentUser={user}
              activeFarmId={activeFarm?.id || null}
              workspaceMode={workspaceMode}
              mapsApiKey={mapsApiKey}
              quotaExceeded={quotaExceeded}
              autoOpenNewForm={autoOpenFarmForm}
              onConsumeAutoOpen={() => setAutoOpenFarmForm(false)}
              onOpenFarmTab={(farmId) => {
                selectFarmTab(farmId);
                setActiveMenu('inicio');
              }}
              onRefresh={() => {
                void loadDataset();
                void refreshWeatherAll(false);
              }}
              onOpenPdf={openPdfWithType}
              onOpenVoiceFarm={() => openVoice('crear_finca')}
            />
          )}

          {/* BITÁCORA DIARIA */}
          {effectiveActiveMenu === 'bitacora' && (
            <DailyLogView
              logs={dailyLogs}
              farms={dataset.farms}
              selectedFarmId={filters.fincaId}
              currentUser={user}
              canWrite={canWrite}
              onRefresh={loadDailyLogs}
              onDatasetChanged={loadDataset}
            />
          )}

          {/* RELOJ DE LA BOMBA */}
          {effectiveActiveMenu === 'reloj_bomba' && showPumpMenu && (
            <PumpClockView
              farms={dataset.farms}
              sessions={pumpSessions}
              selectedFarmId={filters.fincaId}
              currentUser={user}
              fuelAudits={user.role === 'admin' ? pumpFuelAudits : []}
              fuelAlerts={user.role === 'admin' ? pumpFuelAlerts : []}
              tankLogs={user.role === 'admin' ? pumpTankLogs : []}
              onRefreshSessions={loadPumpSessions}
              onRefreshDataset={async () => {
                await loadDataset();
                if (user.role === 'admin') {
                  await Promise.all([loadPumpFuelAudit(), loadPumpTankLogs()]);
                }
              }}
              onRefreshFuelAudit={user.role === 'admin' ? loadPumpFuelAudit : undefined}
              onRefreshTankLogs={user.role === 'admin' ? loadPumpTankLogs : undefined}
            />
          )}

          {/* CLIMA Y LLUVIAS */}
          {effectiveActiveMenu === 'clima' && !isRestrictedFieldRole && (
            <WeatherView
              farms={dataset.farms}
              activeFarmId={activeFarm?.id || null}
              reports={weatherReports}
              notifications={weatherNotifications}
              settings={weatherSettings}
              mapsApiKey={mapsApiKey}
              quotaExceeded={quotaExceeded}
              loading={weatherLoading}
              canWrite={canWrite}
              onRefreshAll={refreshWeatherAll}
              onMarkRead={async (id) => {
                await api.markWeatherNotificationsRead(id);
                await loadWeatherNotificationsOnly();
              }}
              onDeleteNotification={handleDeleteWeatherNotification}
              onOpenSoundSettings={() => handleSidebarSelect('configuracion')}
              onUpdateSettings={async (next) => {
                const res = await api.updateWeatherSettings(next);
                setWeatherSettings(res.settings);
              }}
              onSendTestAlert={async (farmId: string, scenario: WeatherAlertType) => {
                const res = await api.sendTestWeatherAlert(farmId, scenario);
                if (res?.notification) {
                  setFloatingRainToast(res.notification);
                  fireBrowserNotification(
                    res.notification,
                    weatherSettings.browserNotificationsEnabled
                  );
                }
                await loadWeatherNotificationsOnly();
              }}
              onFarmCoordinatesUpdated={loadDataset}
            />
          )}

          {/* CENTRO DE NOTIFICACIONES Y RECORDATORIOS PROGRAMADOS */}
          {effectiveActiveMenu === 'notificaciones' && (
            <NotificationsCenterView
              farms={dataset.farms}
              activeFarmId={activeFarm?.id || null}
              userId={user.uid || user.id}
              canWrite={canWrite}
              canWriteFullOps={canWriteFullOps}
              reminders={activityReminders}
              reminderNotifications={reminderNotifications}
              weatherNotifications={isRestrictedFieldRole ? [] : weatherNotifications}
              initialPrefill={reminderDraftPrefill}
              onConsumePrefill={() => setReminderDraftPrefill(null)}
              onRefreshReminders={loadReminders}
              onReminderTriggeredToast={notifyScreenForReminder}
              onOpenFarmModule={(fincaId, menu, subTab) => {
                selectFarmTab(fincaId);
                setActiveMenu(menu);
                if (menu === 'gastos' && subTab) {
                  setExpenseSubTab(subTab);
                }
              }}
              onMarkWeatherRead={async (id) => {
                await api.markWeatherNotificationsRead(id);
                await loadWeatherNotificationsOnly();
              }}
            />
          )}

          {/* REPORTES */}
          {effectiveActiveMenu === 'reportes' && !isRestrictedFieldRole && (
            <ReportsHubView
              dataset={dataset}
              filters={filters}
              activeFarmId={activeFarm?.id || null}
              canRestore={user.role === 'admin'}
              canEditReceipts={canWriteFullOps}
              receiptTemplates={receiptTemplates}
              defaultReceiptTemplateId={defaultReceiptTemplateId}
              issuedReceipts={issuedReceipts}
              onReceiptTemplatesUpdated={(tpls, defId) => {
                setReceiptTemplates(tpls);
                setDefaultReceiptTemplateId(defId);
              }}
              onOpenReceiptVoucher={(voucher) => setReceiptVoucherModalData(voucher)}
              onRestored={loadDataset}
              onOpenPdf={openPdfWithType}
              onOpenConsolidated={openGeneralSummaryTab}
              onOpenSettlement={() => {
                setActiveMenu('ingresos');
                setIncomeSubTab('liquidacion');
              }}
            />
          )}

          {/* CONSULTAS IA */}
          {effectiveActiveMenu === 'consultas_ia' && !isRestrictedFieldRole && (
            <AiAnalystView
              farms={dataset.farms}
              activeFarmId={workspaceMode === 'general_all' ? 'all' : activeFarm?.id || null}
              canWrite={canWriteFullOps}
              pendingPrompt={pendingAiPrompt}
              onConsumePendingPrompt={() => setPendingAiPrompt(null)}
              onDownloadFullPdf={() => openPdfWithType('resumen_general')}
              onDownloadExcelBackup={() => void handleDownloadFixedBackupNow()}
              onKnowledgeChanged={setCropKnowledge}
              onDailyLogCreated={() => void loadDailyLogs()}
            />
          )}

          {/* PAPELERA DE RECICLAJE */}
          {effectiveActiveMenu === 'papelera' && (
            <RecycleBinView
              items={recycleBinItems}
              loading={recycleBinLoading}
              canWrite={canWrite}
              activeFarmId={activeFarm?.id || null}
              workspaceMode={workspaceMode}
              isRestrictedFieldRole={isRestrictedFieldRole}
              onReload={loadRecycleBin}
              onRestored={async ({ broadcastEntities }) => {
                await loadRecycleBin();
                await loadDataset();
                const ent = new Set(broadcastEntities);
                if (ent.has('all') || ent.has('daily_logs')) {
                  await loadDailyLogs();
                }
                if (ent.has('all') || ent.has('pump_sessions')) {
                  await loadPumpSessions();
                }
                if (
                  user.role === 'admin' &&
                  (ent.has('all') ||
                    ent.has('pump_fuel_alerts') ||
                    ent.has('pump_sessions') ||
                    ent.has('pump_tanks') ||
                    ent.has('gasoil') ||
                    ent.has('expenses'))
                ) {
                  await Promise.all([loadPumpFuelAudit(), loadPumpTankLogs()]);
                }
                if (!isRestrictedFieldRole && (ent.has('all') || ent.has('weather'))) {
                  await loadWeatherNotificationsOnly();
                }
              }}
            />
          )}

          {/* CONFIGURACIÓN */}
          {effectiveActiveMenu === 'configuracion' && (
            <SettingsView
              dataset={dataset}
              activeFarmId={activeFarm?.id || null}
              currentUser={user}
              onRefresh={loadDataset}
              onLogout={() => void handleLogout()}
              onPreviewInvite={handlePreviewInviteLocally}
            />
          )}

          {/* Bottom 4 Action Buttons matching Reference Image 1:1 (Hidden for restricted field role) */}
          {!isRestrictedFieldRole && (
            <section
              aria-label="Acciones rápidas"
              className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 pt-1"
            >
              <button
                type="button"
                onClick={() => {
                  setExpensesOpenForm(canWrite);
                  setActiveMenu('gastos');
                  setExpenseSubTab('gastos');
                }}
                className="min-h-[44px] px-2.5 sm:px-4 py-2.5 rounded-xl bg-[#33A02C] hover:bg-[#2A8924] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 shadow-xs sm:whitespace-nowrap text-center cursor-pointer transition-colors min-w-0"
              >
                <PlusCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">{canWrite ? 'Registrar Gasto' : 'Ver Gastos'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveMenu('ingresos');
                  setIncomeSubTab('produccion');
                }}
                className="min-h-[44px] px-2.5 sm:px-4 py-2.5 rounded-xl bg-[#1877D2] hover:bg-[#1465B5] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 shadow-xs sm:whitespace-nowrap text-center cursor-pointer transition-colors min-w-0"
              >
                <PlusCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">{canWrite ? 'Registrar Ingreso' : 'Ver Ingresos'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSidebarSelect('reportes')}
                className="min-h-[44px] px-2.5 sm:px-4 py-2.5 rounded-xl bg-[#115021] hover:bg-[#0C3B18] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 shadow-xs sm:whitespace-nowrap text-center cursor-pointer transition-colors min-w-0"
              >
                <BarChart3 className="w-4 h-4 shrink-0" />
                <span className="truncate">Ver Reportes</span>
              </button>

              <button
                type="button"
                onClick={() => openPdfWithType('resumen_general')}
                className="min-h-[44px] px-2.5 sm:px-4 py-2.5 rounded-xl bg-[#E4E9EE] hover:bg-[#D5DCE4] text-[#1E293B] border border-[#CBD5E1] font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 shadow-xs sm:whitespace-nowrap text-center cursor-pointer transition-colors min-w-0"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span className="truncate">Generar PDF</span>
              </button>
            </section>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Compact <= 56px) */}
      {isRestrictedFieldRole ? (
        <nav
          className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#C6D4B0] h-14 px-1 grid ${
            showPumpMenu ? 'grid-cols-4' : 'grid-cols-3'
          } items-center`}
        >
          <button
            type="button"
            onClick={() => handleSidebarSelect('inicio')}
            className={`flex flex-col items-center justify-center h-full text-[10px] font-semibold cursor-pointer ${
              effectiveActiveMenu === 'inicio' ? 'text-[#114C20]' : 'text-[#64748B]'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Inicio</span>
          </button>

          <button
            type="button"
            onClick={() => handleSidebarSelect('bitacora')}
            className={`relative flex flex-col items-center justify-center h-full text-[10px] font-semibold cursor-pointer ${
              effectiveActiveMenu === 'bitacora' ? 'text-[#114C20]' : 'text-[#64748B]'
            }`}
          >
            <MessageCircle className="w-5 h-5 text-[#25D366]" />
            <span>Bitácora</span>
            {unreadBitacoraCount > 0 && (
              <span className="absolute top-1 right-5 px-1 rounded-full bg-amber-400 text-[#0F2417] text-[9px] font-extrabold tabular-nums">
                {unreadBitacoraCount}
              </span>
            )}
          </button>

          {showPumpMenu && (
            <button
              type="button"
              onClick={() => handleSidebarSelect('reloj_bomba')}
              className={`relative flex flex-col items-center justify-center h-full text-[10px] font-semibold cursor-pointer ${
                effectiveActiveMenu === 'reloj_bomba' ? 'text-[#114C20]' : 'text-[#64748B]'
              }`}
            >
              <Gauge className="w-5 h-5" />
              <span>Bomba</span>
              {runningPumpCount > 0 && (
                <span className="absolute top-1.5 right-6 w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className={`flex flex-col items-center justify-center h-full text-[10px] font-semibold cursor-pointer ${
              ['papelera', 'configuracion'].includes(effectiveActiveMenu)
                ? 'text-[#114C20]'
                : 'text-[#64748B]'
            }`}
          >
            <Menu className="w-5 h-5" />
            <span>Menú</span>
          </button>
        </nav>
      ) : (
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#C6D4B0] h-14 px-1 grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => handleSidebarSelect('inicio')}
            className={`flex flex-col items-center justify-center h-full text-[10px] font-semibold cursor-pointer ${
              effectiveActiveMenu === 'inicio' ? 'text-[#114C20]' : 'text-[#64748B]'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Inicio</span>
          </button>

          <button
            type="button"
            onClick={() => handleSidebarSelect('gastos')}
            className={`flex flex-col items-center justify-center h-full text-[10px] font-semibold cursor-pointer ${
              effectiveActiveMenu === 'gastos' ? 'text-[#114C20]' : 'text-[#64748B]'
            }`}
          >
            <ReceiptText className="w-5 h-5" />
            <span>Gastos</span>
          </button>

          <button
            type="button"
            onClick={() =>
              canWrite
                ? openVoice(dataset.farms.length === 0 ? 'crear_finca' : 'operacion')
                : openPdfWithType('resumen_general')
            }
            aria-label={canWrite ? 'Asistente por Voz' : 'Generar PDF'}
            className="flex flex-col items-center justify-center h-full cursor-pointer"
          >
            <div className="w-10 h-10 rounded-full bg-[#114C20] text-white flex items-center justify-center shadow-sm">
              {canWrite ? <Mic className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSidebarSelect('parcelas')}
            className={`flex flex-col items-center justify-center h-full text-[10px] font-semibold cursor-pointer ${
              effectiveActiveMenu === 'parcelas' ? 'text-[#114C20]' : 'text-[#64748B]'
            }`}
          >
            <MapPin className="w-5 h-5" />
            <span>Parcelas</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className={`flex flex-col items-center justify-center h-full text-[10px] font-semibold cursor-pointer ${
              [
                'ingresos',
                'bitacora',
                'reloj_bomba',
                'clima',
                'notificaciones',
                'reportes',
                'consultas_ia',
                'papelera',
                'configuracion',
              ].includes(effectiveActiveMenu)
                ? 'text-[#114C20]'
                : 'text-[#64748B]'
            }`}
          >
            <Menu className="w-5 h-5" />
            <span>Menú</span>
          </button>
        </nav>
      )}

      {/* Priority AI & Export Modals */}
      <VoiceModal
        isOpen={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        farms={dataset.farms}
        varietiesCatalog={dataset.varietiesCatalog || []}
        initialModeHint={voiceModeHint}
        activeFarmId={activeFarm?.id || null}
        activeFarmName={activeFarmDisplay || null}
        receiptTemplates={receiptTemplates}
        defaultReceiptTemplateId={defaultReceiptTemplateId}
        onOpenReceiptVoucher={(voucher) => setReceiptVoucherModalData(voucher)}
        onReceiptIssued={handleReceiptIssued}
        onSwitchWorkspace={handleSwitchWorkspace}
        onNavigateApp={handleVoiceNavigateApp}
        onOpenAiAnalyst={(prompt) => {
          setVoiceOpen(false);
          if (prompt) setPendingAiPrompt(prompt);
          handleSidebarSelect('consultas_ia');
        }}
        onDownloadFullPdf={() => {
          setVoiceOpen(false);
          openPdfWithType('resumen_general');
        }}
        onDownloadExcelBackup={() => void handleDownloadFixedBackupNow()}
        onDailyLogCreated={() => void loadDailyLogs()}
        onSaved={(createdFarmId) => {
          if (createdFarmId) {
            setWorkspaceMode('farm');
            setFilters((prev) => ({
              ...prev,
              fincaId: createdFarmId,
              campo: 'all',
              variedad: 'all',
            }));
          }
          loadDataset();
        }}
      />

      {!isRestrictedFieldRole && (
        <GlobalSearchModal
          isOpen={searchOpen}
          onClose={() => setSearchOpen(false)}
          dataset={dataset}
          dailyLogs={dailyLogs}
          pumpSessions={pumpSessions}
          pumpTankLogs={pumpTankLogs}
          stageRules={stageRules}
          cropKnowledge={cropKnowledge}
          issuedReceipts={issuedReceipts}
          activeFarmId={workspaceMode === 'general_all' ? 'all' : activeFarm?.id || null}
          activeFarmName={
            workspaceMode === 'general_all' ? 'Todas las fincas' : activeFarmDisplay || null
          }
          onSelectHit={(hit: GlobalSearchHit) => {
            if (hit.receiptVoucher) {
              setExpenseDrilldown(null);
              setReceiptVoucherModalData(hit.receiptVoucher);
              return;
            }
            if (hit.farmId) {
              applyDrilldownFarmScope(hit.farmId);
            }
            setExpensesOpenForm(false);
            setProductionDrilldown(null);
            setGasoilDrilldown(null);
            setSettlementDrilldown(null);
            if (hit.category === 'gastos') {
              setExpenseDrilldown({
                fincaId: hit.farmId || filters.fincaId || 'all',
                categories: hit.expenseCategory ? [hit.expenseCategory] : [],
                campo: hit.campo || undefined,
                searchQuery: hit.searchQuery || hit.title,
                label: `Búsqueda: ${hit.title}`,
              });
              setActiveMenu('gastos');
              setExpenseSubTab('gastos');
            } else {
              setExpenseDrilldown(null);
              handleVoiceNavigateApp({
                menu: hit.targetMenu,
                subTab: hit.targetSubTab || null,
                fincaId: hit.farmId || null,
                scopeMode: hit.farmId ? 'farm' : 'keep',
                label: hit.title,
              });
            }
          }}
          onAskAiWithQuery={(q) => {
            setPendingAiPrompt(q);
            handleSidebarSelect('consultas_ia');
          }}
        />
      )}

      <InvoiceOcrModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        farms={dataset.farms}
        activeFarmId={activeFarm?.id || null}
        onSaved={loadDataset}
        onOpenVoice={() => openVoice('operacion')}
      />
    </div>

    <PdfReportModal
      isOpen={pdfOpen}
      onClose={() => setPdfOpen(false)}
      dataset={dataset}
      initialReportType={pdfReportType}
      initialFilters={filters}
    />

    <ReceiptVoucherModal
      isOpen={Boolean(receiptVoucherModalData)}
      initialVoucher={receiptVoucherModalData}
      templates={receiptTemplates}
      defaultTemplateId={defaultReceiptTemplateId}
      onTemplatesUpdated={(tpls, defId) => {
        setReceiptTemplates(tpls);
        setDefaultReceiptTemplateId(defId);
      }}
      onReceiptIssued={handleReceiptIssued}
      canEdit={canWriteFullOps}
      onClose={() => setReceiptVoucherModalData(null)}
    />
    </>
  );
}
