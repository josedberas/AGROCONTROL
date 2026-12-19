import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  BookOpenText,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  Loader2,
  MapPin,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DailyLogConvertedItem,
  DailyLogInterpretItem,
  DailyLogInterpretResult,
  DailyLogMessage,
  DailyLogRecord,
  EXPENSE_CATEGORIES,
  ExpenseCategory,
  Farm,
  StageActivityRule,
  StageDuplicateMatch,
  UserAccount,
} from '../types/agro';
import { api } from '../utils/api';
import { StageDuplicateModal } from './StageDuplicateModal';
import {
  formatCurrency,
  formatDateDisplay,
  getFarmDisplayName,
} from '../utils/agroCalculations';
import {
  getNotificationPermissionState,
  requestMobileNotificationPermission,
} from '../utils/notifications';

interface DailyLogViewProps {
  logs: DailyLogRecord[];
  farms: Farm[];
  selectedFarmId: string;
  currentUser: UserAccount;
  canWrite: boolean;
  onRefresh: () => Promise<void> | void;
  onDatasetChanged?: () => Promise<void> | void;
}

const LOG_CATEGORIES = [
  'Operación diaria',
  'Riego y drenaje',
  'Fumigación / Aplicaciones',
  'Fertilización',
  'Preparación de terreno',
  'Limpieza / Maleza',
  'Cosecha',
  'Mantenimiento / Maquinaria',
  'Novedad / Solicitud',
  'Otra',
];

function formatTimeOnly(iso?: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('es-DO', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getDateDividerLabel(isoDate: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const yesterdayDt = new Date(Date.now() - 86400000);
  const yesterday = yesterdayDt.toISOString().slice(0, 10);
  if (isoDate === today) return 'Hoy';
  if (isoDate === yesterday) return 'Ayer';
  return formatDateDisplay(isoDate);
}

interface EditableActivityRow extends DailyLogInterpretItem {
  selected: boolean;
}

interface WhatsAppTimelineItem {
  key: string;
  kind: 'log_opening' | 'chat_reply';
  dateIso: string;
  createdAt: string;
  log: DailyLogRecord;
  reply?: DailyLogMessage;
  senderUid: string;
  senderName: string;
  senderRole: string;
  text: string;
  isReadDone: boolean;
}

export const DailyLogView: React.FC<DailyLogViewProps> = ({
  logs,
  farms,
  selectedFarmId,
  currentUser,
  canWrite,
  onRefresh,
  onDatasetChanged,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const isFieldOnly = currentUser.role === 'encargado_bitacora';
  const todayIso = new Date().toISOString().slice(0, 10);
  const myUid = currentUser.uid || currentUser.id;

  const [activeChatFarmId, setActiveChatFarmId] = useState<string>('');
  const [showSearch, setShowSearch] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [showDetailedForm, setShowDetailedForm] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [markingAllRead, setMarkingAllRead] = useState(false);

  const [quickChatMessage, setQuickChatMessage] = useState('');
  const [quickChatCampo, setQuickChatCampo] = useState('');
  const [sendingQuickChat, setSendingQuickChat] = useState(false);

  const [submittingForm, setSubmittingForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [notifPerm, setNotifPerm] = useState(getNotificationPermissionState);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // AI "Insertar Bitácora" review & edit modal state
  const [insertModalLog, setInsertModalLog] = useState<DailyLogRecord | null>(null);
  const [interpreting, setInterpreting] = useState(false);
  const [interpretError, setInterpretError] = useState<string | null>(null);
  const [interpretResult, setInterpretResult] = useState<DailyLogInterpretResult | null>(null);
  const [editableItems, setEditableItems] = useState<EditableActivityRow[]>([]);
  const [contextPrompt, setContextPrompt] = useState('');
  const [committingActivities, setCommittingActivities] = useState(false);
  const [pendingStageDup, setPendingStageDup] = useState<{
    rule: StageActivityRule | null;
    questionPrompt: string;
    matches: StageDuplicateMatch[];
  } | null>(null);

  const [form, setForm] = useState({
    fincaId: farms[0]?.id || '',
    fecha: todayIso,
    campo: '',
    etapa: '',
    categoriaActividad: 'Operación diaria',
    tituloActividad: '',
    mensaje: '',
    novedades: '',
  });

  // Sync active WhatsApp conversation with selectedFarmId or first farm
  useEffect(() => {
    if (farms.length === 0) {
      setActiveChatFarmId('');
      return;
    }
    if (
      selectedFarmId &&
      selectedFarmId !== 'all' &&
      farms.some((f) => f.id === selectedFarmId)
    ) {
      setActiveChatFarmId(selectedFarmId);
      setForm((prev) => ({ ...prev, fincaId: selectedFarmId }));
      return;
    }
    if (!activeChatFarmId || !farms.some((f) => f.id === activeChatFarmId)) {
      setActiveChatFarmId(farms[0].id);
      setForm((prev) => ({ ...prev, fincaId: farms[0].id }));
    }
  }, [farms, selectedFarmId, activeChatFarmId]);

  const farmNameMap = useMemo(() => {
    const map = new Map<string, string>();
    farms.forEach((f, idx) => {
      map.set(f.id, getFarmDisplayName(f, idx));
    });
    return map;
  }, [farms]);

  const activeFarm = useMemo(
    () => farms.find((f) => f.id === activeChatFarmId) || farms[0] || null,
    [farms, activeChatFarmId]
  );

  const activeFarmDisplay = activeFarm
    ? farmNameMap.get(activeFarm.id) || activeFarm.nombre
    : 'Sin finca';

  const isLogUnreadForViewer = (log: DailyLogRecord): boolean => {
    if (isAdmin) {
      return !log.isRead || log.messages.some((m) => !m.isReadByAdmin);
    }
    return log.messages.some((m) => !m.isReadByField);
  };

  // Chat sidebar summaries per farm
  const farmChatSummaries = useMemo(() => {
    return farms.map((farm, idx) => {
      const farmLogs = logs.filter((l) => l.fincaId === farm.id);
      const unreadLogsCount = farmLogs.filter((l) => isLogUnreadForViewer(l)).length;
      let latestText = 'Toca para iniciar conversación';
      let latestAt = '';
      let latestSender = '';

      if (farmLogs.length > 0) {
        // Determine latest timestamp across logs and their replies
        let latestTs = 0;
        for (const l of farmLogs) {
          const logTs = new Date(l.createdAt).getTime() || 0;
          if (logTs >= latestTs) {
            latestTs = logTs;
            latestText = l.mensaje;
            latestAt = l.createdAt;
            latestSender = l.authorName;
          }
          for (const m of l.messages) {
            const msgTs = new Date(m.createdAt).getTime() || 0;
            if (msgTs >= latestTs) {
              latestTs = msgTs;
              latestText = m.message;
              latestAt = m.createdAt;
              latestSender = m.senderName;
            }
          }
        }
      }

      return {
        farm,
        displayName: getFarmDisplayName(farm, idx),
        unreadCount: unreadLogsCount,
        latestText,
        latestAt,
        latestSender,
        totalLogs: farmLogs.length,
      };
    });
  }, [farms, logs, isAdmin]);

  // Chronological WhatsApp timeline for the active farm
  const activeFarmLogs = useMemo(
    () => logs.filter((l) => l.fincaId === activeChatFarmId),
    [logs, activeChatFarmId]
  );

  const activeChatUnreadLogs = useMemo(
    () => activeFarmLogs.filter((l) => isLogUnreadForViewer(l)),
    [activeFarmLogs, isAdmin]
  );

  const timelineItems = useMemo(() => {
    const items: WhatsAppTimelineItem[] = [];
    const q = searchText.trim().toLowerCase();

    for (const log of activeFarmLogs) {
      const openingDateIso = (log.fecha || log.createdAt || todayIso).slice(0, 10);
      const openMatches =
        !q ||
        [log.tituloActividad, log.mensaje, log.novedades, log.authorName, log.campo]
          .join(' ')
          .toLowerCase()
          .includes(q);

      if (openMatches) {
        items.push({
          key: `log-${log.id}`,
          kind: 'log_opening',
          dateIso: openingDateIso,
          createdAt: log.createdAt || `${openingDateIso}T08:00:00.000Z`,
          log,
          senderUid: log.authorUid,
          senderName: log.authorName,
          senderRole: log.authorRole,
          text: log.mensaje,
          isReadDone: Boolean(log.isRead),
        });
      }

      for (const msg of log.messages || []) {
        const msgDateIso = (msg.createdAt || openingDateIso).slice(0, 10);
        const msgMatches =
          !q ||
          `${msg.senderName} ${msg.message}`.toLowerCase().includes(q);

        if (msgMatches) {
          const fromAdminMsg = msg.senderRole === 'admin';
          items.push({
            key: `msg-${msg.id}`,
            kind: 'chat_reply',
            dateIso: msgDateIso,
            createdAt: msg.createdAt,
            log,
            reply: msg,
            senderUid: msg.senderUid,
            senderName: msg.senderName,
            senderRole: msg.senderRole,
            text: msg.message,
            isReadDone: fromAdminMsg ? msg.isReadByField : msg.isReadByAdmin,
          });
        }
      }
    }

    items.sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return items;
  }, [activeFarmLogs, searchText, todayIso]);

  // Group timeline by date divider
  const groupedTimeline = useMemo(() => {
    const groups: { dateIso: string; label: string; items: WhatsAppTimelineItem[] }[] = [];
    for (const item of timelineItems) {
      const last = groups[groups.length - 1];
      if (!last || last.dateIso !== item.dateIso) {
        groups.push({
          dateIso: item.dateIso,
          label: getDateDividerLabel(item.dateIso),
          items: [item],
        });
      } else {
        last.items.push(item);
      }
    }
    return groups;
  }, [timelineItems]);

  // Scroll to bottom when switching farm or adding new messages
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [activeChatFarmId, timelineItems.length]);

  const handleEnablePhoneNotifications = async () => {
    const perm = await requestMobileNotificationPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      setFeedback('Alertas en teléfono activadas.');
    }
  };

  const handleMarkChatRead = async () => {
    if (activeChatUnreadLogs.length === 0 || markingAllRead) return;
    setMarkingAllRead(true);
    try {
      await Promise.all(
        activeChatUnreadLogs.map((l) => api.markDailyLogRead(l.id))
      );
      await onRefresh();
    } catch {
      // ignore
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleQuickChatSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickChatMessage.trim();
    const targetFarmId = activeChatFarmId || farms[0]?.id || '';
    if (!text || !targetFarmId || sendingQuickChat) return;

    setSendingQuickChat(true);
    setError(null);
    setFeedback(null);
    try {
      const targetFarm = farms.find((f) => f.id === targetFarmId);
      const existingToday = logs.find(
        (l) => l.fincaId === targetFarmId && l.fecha === todayIso
      );

      if (existingToday && !quickChatCampo) {
        await api.addDailyLogMessage(existingToday.id, text);
      } else if (existingToday && quickChatCampo && existingToday.campo === quickChatCampo) {
        await api.addDailyLogMessage(existingToday.id, text);
      } else {
        const firstLine = text.split('\n')[0].trim();
        const title =
          firstLine.length > 52 ? `${firstLine.slice(0, 52)}...` : firstLine;
        await api.createDailyLog({
          fincaId: targetFarmId,
          fecha: todayIso,
          campo: quickChatCampo,
          etapa: targetFarm?.etapaActual || '',
          categoriaActividad: 'Operación diaria',
          tituloActividad: title || 'Reporte diario de campo',
          mensaje: text,
        });
      }
      setQuickChatMessage('');
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'No se pudo enviar el mensaje.');
    } finally {
      setSendingQuickChat(false);
    }
  };

  const handleCreateDetailedLog = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const targetFarmId = form.fincaId || activeChatFarmId;
    if (!targetFarmId) {
      setError('Selecciona una finca para enviar el reporte.');
      return;
    }

    setSubmittingForm(true);
    try {
      const targetFarm = farms.find((f) => f.id === targetFarmId);
      await api.createDailyLog({
        fincaId: targetFarmId,
        fecha: form.fecha,
        campo: form.campo,
        etapa: form.etapa || targetFarm?.etapaActual || '',
        categoriaActividad: form.categoriaActividad,
        tituloActividad: form.tituloActividad,
        mensaje: form.mensaje,
        novedades: form.novedades,
      });
      setActiveChatFarmId(targetFarmId);
      setForm((prev) => ({
        ...prev,
        tituloActividad: '',
        mensaje: '',
        novedades: '',
      }));
      setShowDetailedForm(false);
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar el reporte.');
    } finally {
      setSubmittingForm(false);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    setError(null);
    try {
      await api.deleteDailyLog(logId);
      setConfirmDeleteId(null);
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'No se pudo eliminar el mensaje.');
    }
  };

  const runAiInterpretation = async (log: DailyLogRecord, ctx?: string) => {
    setInterpreting(true);
    setInterpretError(null);
    try {
      const res = await api.interpretDailyLog(log.id, ctx);
      setInterpretResult(res);
      setEditableItems(
        (res.items || []).map((item) => ({
          ...item,
          selected: true,
        }))
      );
    } catch (err: any) {
      setInterpretError(
        err?.message ||
          'No se pudo interpretar automáticamente. Puedes agregar labores manualmente.'
      );
      if (editableItems.length === 0) {
        setEditableItems([
          {
            tempId: `manual-${Date.now()}`,
            included: true,
            actividad: log.tituloActividad || 'Labor de campo',
            categoria: 'Limpieza manual',
            descripcion: log.mensaje.slice(0, 120),
            cantidad: 1,
            unidad: 'jornal',
            precioUnitario: 0,
            importe: 0,
            campo: log.campo || '',
            etapa: log.etapa || '',
            fecha: log.fecha,
            observaciones: `Desde bitácora de ${log.authorName}`,
            needsReview: true,
            reason: 'Completa cantidad, precio unitario y categoría manualmente.',
            selected: true,
          },
        ]);
      }
    } finally {
      setInterpreting(false);
    }
  };

  const handleOpenInsertModal = (log: DailyLogRecord) => {
    setInsertModalLog(log);
    setInterpretResult(null);
    setEditableItems([]);
    setContextPrompt('');
    setInterpretError(null);
    void runAiInterpretation(log);
  };

  const updateEditableItem = (
    idx: number,
    patch: Partial<EditableActivityRow>
  ) => {
    setEditableItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.cantidad !== undefined || patch.precioUnitario !== undefined) {
          const qty = Math.max(0, Number(next.cantidad) || 0);
          const price = Math.max(0, Number(next.precioUnitario) || 0);
          next.importe = Math.round(qty * price * 100) / 100;
        }
        return next;
      })
    );
  };

  const handleAddManualRowToModal = () => {
    if (!insertModalLog) return;
    setEditableItems((prev) => [
      ...prev,
      {
        tempId: `manual-${Date.now()}`,
        included: true,
        actividad: '',
        categoria: 'Limpieza manual',
        descripcion: '',
        cantidad: 1,
        unidad: 'día',
        precioUnitario: 0,
        importe: 0,
        campo: insertModalLog.campo || '',
        etapa: insertModalLog.etapa || '',
        fecha: insertModalLog.fecha,
        observaciones: `Agregado desde bitácora de ${insertModalLog.authorName}`,
        needsReview: true,
        reason: 'Labor agregada manualmente por administración.',
        selected: true,
      },
    ]);
  };

  const handleCommitApprovedActivities = async (
    forceConfirm = false,
    learnRepeatable = false
  ) => {
    if (!insertModalLog) return;
    const chosen = editableItems.filter(
      (it) => it.selected && (it.actividad.trim() || it.descripcion.trim())
    );
    if (chosen.length === 0) {
      setInterpretError(
        'Marca al menos una labor con nombre o descripción antes de insertar.'
      );
      return;
    }

    setCommittingActivities(true);
    setInterpretError(null);
    try {
      if (!forceConfirm) {
        for (const item of chosen) {
          const check = await api.checkStageDuplicate({
            fincaId: insertModalLog.fincaId,
            etapa: item.etapa || insertModalLog.etapa,
            campo: item.campo || insertModalLog.campo,
            categoria: item.categoria,
            actividad: item.actividad,
            descripcion: item.descripcion,
          });
          if (check.hasWarning) {
            setPendingStageDup({
              rule: check.rule,
              questionPrompt: check.questionPrompt,
              matches: check.matches,
            });
            setCommittingActivities(false);
            return;
          }
        }
      }

      if (learnRepeatable && pendingStageDup?.rule) {
        await api.updateStageRule(pendingStageDup.rule.id, { mode: 'repeatable' });
      }

      await api.commitDailyLogActivities(insertModalLog.id, chosen);
      setPendingStageDup(null);
      setInsertModalLog(null);
      await onRefresh();
      if (onDatasetChanged) {
        await onDatasetChanged();
      }
      setFeedback(
        `Se insertaron ${chosen.length} ${
          chosen.length === 1 ? 'labor aprobada' : 'labores aprobadas'
        } directamente en la finca.`
      );
    } catch (err: any) {
      setInterpretError(
        err?.message || 'Error al guardar las labores aprobadas en la finca.'
      );
    } finally {
      setCommittingActivities(false);
    }
  };

  const selectedModalTotal = editableItems
    .filter((i) => i.selected)
    .reduce((acc, i) => acc + (Number(i.importe) || 0), 0);

  if (farms.length === 0) {
    return (
      <div className="bg-white border border-[#C6D4B0] rounded-2xl p-8 text-center space-y-2">
        <MessageCircle className="w-10 h-10 text-[#25D366] mx-auto" />
        <p className="text-sm font-bold text-[#114C20]">
          Aún no hay fincas disponibles para el chat de bitácora
        </p>
        <p className="text-xs text-[#64748B]">
          Crea o asigna una finca para habilitar la comunicación directa por WhatsApp interno.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* WhatsApp-Style Messenger Shell */}
      <div className="bg-white border border-[#C6D4B0] rounded-2xl overflow-hidden shadow-sm flex flex-col lg:flex-row h-[calc(100vh-225px)] min-h-[520px] max-h-[800px]">
        {/* Left Chat List (Shown on desktop when multiple farms exist) */}
        {farms.length > 1 && (
          <aside className="hidden lg:flex w-[285px] shrink-0 border-r border-[#D1D7DB] bg-white flex-col">
            <div className="bg-[#075E54] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-5 h-5 text-[#25D366] fill-[#25D366]/20" />
                <span className="font-bold text-sm">Chats de Fincas</span>
              </div>
              <span className="text-[11px] bg-white/15 px-2 py-0.5 rounded-full font-semibold">
                {farms.length}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#F0F2F5]">
              {farmChatSummaries.map((chat) => {
                const isActive = chat.farm.id === activeChatFarmId;
                return (
                  <button
                    key={chat.farm.id}
                    type="button"
                    onClick={() => {
                      setActiveChatFarmId(chat.farm.id);
                      setForm((prev) => ({ ...prev, fincaId: chat.farm.id }));
                    }}
                    className={`w-full px-3.5 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                      isActive ? 'bg-[#F0F2F5]' : 'hover:bg-[#F5F6F6]'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-full bg-[#128C7E] text-white font-extrabold text-sm flex items-center justify-center shrink-0 shadow-2xs">
                      {chat.displayName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-[#111B21] truncate">
                          {chat.displayName}
                        </span>
                        {chat.latestAt && (
                          <span className="text-[10px] text-[#667781] tabular-nums shrink-0">
                            {formatTimeOnly(chat.latestAt)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-[11px] text-[#667781] truncate">
                          {chat.latestSender
                            ? `${chat.latestSender}: ${chat.latestText}`
                            : chat.latestText}
                        </span>
                        {chat.unreadCount > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#25D366] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                            {chat.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        {/* Right Active WhatsApp Chat Room */}
        <section className="flex-1 min-w-0 flex flex-col bg-[#EFEAE2]">
          {/* WhatsApp Top Bar */}
          <div className="bg-[#075E54] text-white px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2 shrink-0 shadow-2xs">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#25D366] text-white flex items-center justify-center shrink-0 font-extrabold shadow-xs">
                <MessageCircle className="w-5 h-5 fill-white/15" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {farms.length > 1 ? (
                    <select
                      value={activeChatFarmId}
                      onChange={(e) => {
                        setActiveChatFarmId(e.target.value);
                        setForm((prev) => ({ ...prev, fincaId: e.target.value }));
                      }}
                      aria-label="Cambiar chat de finca"
                      className="lg:hidden bg-[#0B7165] text-white font-bold text-sm rounded-lg px-2 py-0.5 focus:outline-none max-w-[180px]"
                    >
                      {farms.map((f, idx) => (
                        <option key={f.id} value={f.id}>
                          {getFarmDisplayName(f, idx)}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <h2
                    className={`font-bold text-sm sm:text-[15px] truncate ${
                      farms.length > 1 ? 'hidden lg:block' : ''
                    }`}
                  >
                    {activeFarmDisplay}
                  </h2>
                </div>
                <div className="text-[11px] text-[#D9FDD3] flex items-center gap-1.5 truncate">
                  <span className="w-2 h-2 rounded-full bg-[#25D366] inline-block shrink-0" />
                  <span>
                    Bitácora diaria ·{' '}
                    {activeChatUnreadLogs.length > 0
                      ? `${activeChatUnreadLogs.length} sin leer`
                      : 'En línea'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {activeChatUnreadLogs.length > 0 && (
                <button
                  type="button"
                  disabled={markingAllRead}
                  onClick={() => void handleMarkChatRead()}
                  title="Marcar conversación como leída"
                  className="px-2.5 py-1.5 rounded-lg bg-[#128C7E] hover:bg-[#0F766A] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
                  <span className="hidden sm:inline">Marcar leído</span>
                </button>
              )}

              {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void handleEnablePhoneNotifications()}
                  title="Activar alertas en teléfono"
                  className="p-2 rounded-full hover:bg-white/10 text-white cursor-pointer"
                >
                  <BellRing className="w-4 h-4 text-[#D9FDD3]" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowSearch((s) => !s)}
                title="Buscar en el chat"
                className={`p-2 rounded-full cursor-pointer ${
                  showSearch ? 'bg-white/20' : 'hover:bg-white/10'
                }`}
              >
                <Search className="w-4 h-4" />
              </button>

              {canWrite && !isFieldOnly && (
                <button
                  type="button"
                  onClick={() => setShowDetailedForm((v) => !v)}
                  title="Reporte detallado con lote y novedades"
                  className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reporte</span>
                </button>
              )}
            </div>
          </div>

          {/* Inline Search Strip */}
          {showSearch && (
            <div className="bg-[#F0F2F5] px-3 py-2 border-b border-[#D1D7DB] flex items-center gap-2 shrink-0">
              <Search className="w-4 h-4 text-[#54656F] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Buscar labores, mensajes o personas en este chat..."
                className="flex-1 bg-white rounded-lg px-3 py-1.5 text-xs focus:outline-none border border-[#D1D7DB]"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  className="text-xs font-semibold text-[#54656F] px-2 cursor-pointer"
                >
                  Limpiar
                </button>
              )}
            </div>
          )}

          {/* Optional Collapsible Detailed Form (Admin / Advanced) */}
          {showDetailedForm && canWrite && (
            <form
              onSubmit={handleCreateDetailedLog}
              className="bg-white border-b border-[#D1D7DB] p-3.5 space-y-2.5 text-xs shrink-0 max-h-72 overflow-y-auto shadow-xs"
            >
              <div className="flex items-center justify-between font-bold text-[#075E54]">
                <span className="flex items-center gap-1.5">
                  <BookOpenText className="w-4 h-4" />
                  Nuevo Reporte Detallado en {activeFarmDisplay}
                </span>
                <button
                  type="button"
                  onClick={() => setShowDetailedForm(false)}
                  className="text-[#54656F] hover:text-black cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="date"
                  required
                  value={form.fecha}
                  onChange={(e) => setForm({ ...form, fecha: e.target.value })}
                  className="px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                />
                <select
                  value={form.categoriaActividad}
                  onChange={(e) =>
                    setForm({ ...form, categoriaActividad: e.target.value })
                  }
                  className="px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                >
                  {LOG_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                {activeFarm && activeFarm.campos.length > 0 ? (
                  <select
                    value={form.campo}
                    onChange={(e) => setForm({ ...form, campo: e.target.value })}
                    className="px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                  >
                    <option value="">Toda la finca</option>
                    {activeFarm.campos.map((c) => (
                      <option key={c.id} value={c.nombre}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="Lote / Campo (opcional)"
                    value={form.campo}
                    onChange={(e) => setForm({ ...form, campo: e.target.value })}
                    className="px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                  />
                )}
              </div>
              <input
                type="text"
                required
                placeholder="Título breve (ej: Labores de paleros y riego)"
                value={form.tituloActividad}
                onChange={(e) =>
                  setForm({ ...form, tituloActividad: e.target.value })
                }
                className="w-full px-3 py-1.5 border border-[#CBD5E1] rounded-lg"
              />
              <textarea
                rows={2}
                required
                placeholder="Detalle de actividades..."
                value={form.mensaje}
                onChange={(e) => setForm({ ...form, mensaje: e.target.value })}
                className="w-full px-3 py-1.5 border border-[#CBD5E1] rounded-lg"
              />
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Novedad o solicitud urgente (opcional)"
                  value={form.novedades}
                  onChange={(e) => setForm({ ...form, novedades: e.target.value })}
                  className="flex-1 px-3 py-1.5 border border-[#CBD5E1] rounded-lg bg-amber-50/50"
                />
                <button
                  type="submit"
                  disabled={submittingForm}
                  className="px-4 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1FB857] text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {submittingForm ? 'Enviando...' : 'Enviar'}
                </button>
              </div>
            </form>
          )}

          {/* Scrollable WhatsApp Conversation Canvas */}
          <div
            ref={chatScrollRef}
            className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-3 bg-[#EFEAE2] bg-[radial-gradient(#d5cec3_1px,transparent_1px)] [background-size:18px_18px]"
          >
            {groupedTimeline.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <div className="bg-white/90 border border-[#D1D7DB] rounded-2xl px-6 py-5 max-w-sm shadow-2xs space-y-2">
                  <div className="w-12 h-12 rounded-full bg-[#25D366]/15 text-[#075E54] flex items-center justify-center mx-auto">
                    <MessageCircle className="w-6 h-6 text-[#25D366]" />
                  </div>
                  <p className="text-sm font-bold text-[#111B21]">
                    Chat de {activeFarmDisplay}
                  </p>
                  <p className="text-xs text-[#54656F] leading-relaxed">
                    {canWrite
                      ? 'Escribe abajo como en WhatsApp las actividades del día, trabajadores, horas o novedades.'
                      : 'Aquí aparecerán los mensajes diarios enviados por el encargado.'}
                  </p>
                </div>
              </div>
            ) : (
              groupedTimeline.map((group) => (
                <div key={group.dateIso} className="space-y-2">
                  {/* Centered WhatsApp Date Pill */}
                  <div className="flex justify-center py-1">
                    <span className="px-3 py-1 rounded-lg bg-white/95 text-[#54656F] text-[11px] font-semibold shadow-2xs border border-black/5">
                      {group.label}
                    </span>
                  </div>

                  {group.items.map((item) => {
                    const isMe = Boolean(myUid && item.senderUid === myUid);
                    const log = item.log;
                    const convertedItems: DailyLogConvertedItem[] = Array.isArray(
                      log.convertedSummary
                    )
                      ? log.convertedSummary
                      : [];
                    const canDelete =
                      item.kind === 'log_opening' &&
                      (isAdmin || (myUid && log.authorUid === myUid));

                    return (
                      <div
                        key={item.key}
                        className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[88%] sm:max-w-[74%] rounded-xl px-3.5 py-2 shadow-xs border text-[13px] leading-relaxed ${
                            isMe
                              ? 'bg-[#D9FDD3] border-[#BBEBB3] text-[#111B21] rounded-tr-xs'
                              : 'bg-white border-[#E2E8F0] text-[#111B21] rounded-tl-xs'
                          }`}
                        >
                          {/* Sender Name Header (clean WhatsApp style) */}
                          {!isMe && (
                            <div className="text-[11px] font-extrabold text-[#128C7E] mb-0.5 flex items-center gap-1.5">
                              <span>{item.senderName}</span>
                              {item.senderRole === 'admin' && (
                                <span className="text-[10px] font-semibold text-[#54656F]">
                                  · Admin
                                </span>
                              )}
                            </div>
                          )}

                          {/* Optional Lote subtle tag if set */}
                          {item.kind === 'log_opening' && log.campo && (
                            <div className="text-[10px] font-bold text-[#075E54] mb-0.5 flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              Lote {log.campo}
                            </div>
                          )}

                          {/* Message text */}
                          <p className="whitespace-pre-wrap break-words">{item.text}</p>

                          {/* Optional Novedad line */}
                          {item.kind === 'log_opening' && log.novedades && (
                            <div className="mt-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950">
                              <strong>Novedad:</strong> {log.novedades}
                            </div>
                          )}

                          {/* Timestamp + WhatsApp Blue Ticks */}
                          <div className="flex items-center justify-end gap-1 mt-1 text-[10px] text-[#667781] tabular-nums">
                            <span>{formatTimeOnly(item.createdAt)}</span>
                            <CheckCheck
                              className={`w-3.5 h-3.5 ${
                                item.isReadDone ? 'text-[#53BDEB]' : 'text-[#8696A0]'
                              }`}
                            />
                          </div>

                          {/* Admin-Only Compact Strip inside Opening Log Bubble */}
                          {item.kind === 'log_opening' && isAdmin && (
                            <div className="mt-2 pt-1.5 border-t border-black/10 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleOpenInsertModal(log)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                    convertedItems.length > 0
                                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                                      : 'bg-[#075E54] hover:bg-[#054A42] text-white'
                                  }`}
                                >
                                  {convertedItems.length > 0 ? (
                                    <>
                                      <CheckCircle2 className="w-3 h-3 text-[#25D366]" />
                                      Cargada ({convertedItems.length}) · Insertar más
                                    </>
                                  ) : (
                                    <>
                                      <Sparkles className="w-3 h-3 text-[#F4DF66]" />
                                      Insertar Bitácora
                                    </>
                                  )}
                                </button>

                                {canDelete &&
                                  (confirmDeleteId === log.id ? (
                                    <span className="inline-flex items-center gap-1 text-[10px]">
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteLog(log.id)}
                                        className="px-2 py-0.5 rounded bg-red-600 text-white font-bold cursor-pointer"
                                      >
                                        Borrar
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-600 cursor-pointer"
                                      >
                                        No
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(log.id)}
                                      title="Eliminar reporte"
                                      className="p-1 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  ))}
                              </div>

                              {/* Financial summary chips ONLY for Admin (never for encargado_bitacora) */}
                              {convertedItems.length > 0 && !isFieldOnly && (
                                <div className="flex flex-wrap gap-1 text-[10px]">
                                  {convertedItems.map((ci, cIdx) => (
                                    <span
                                      key={`${ci.expenseId}-${cIdx}`}
                                      className="px-1.5 py-0.5 rounded bg-white/80 border border-emerald-200 text-emerald-950 font-semibold tabular-nums"
                                    >
                                      <ClipboardCheck className="w-2.5 h-2.5 inline mr-0.5 text-emerald-700" />
                                      {ci.actividad} ({ci.cantidad} {ci.unidad}) ·{' '}
                                      {formatCurrency(ci.importe)}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Author delete button (non-admin) */}
                          {item.kind === 'log_opening' && !isAdmin && canDelete && (
                            <div className="mt-1 flex justify-end">
                              {confirmDeleteId === log.id ? (
                                <span className="inline-flex items-center gap-1 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteLog(log.id)}
                                    className="px-2 py-0.5 rounded bg-red-600 text-white font-bold cursor-pointer"
                                  >
                                    Borrar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-600 cursor-pointer"
                                  >
                                    No
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(log.id)}
                                  title="Eliminar"
                                  className="text-[10px] text-[#667781] hover:text-red-600 cursor-pointer"
                                >
                                  Eliminar
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {/* WhatsApp Bottom Message Composer Bar */}
          {canWrite ? (
            <form
              onSubmit={handleQuickChatSend}
              className="bg-[#F0F2F5] px-3 py-2.5 border-t border-[#D1D7DB] flex items-center gap-2 shrink-0"
            >
              {activeFarm && activeFarm.campos.length > 0 && (
                <select
                  value={quickChatCampo}
                  onChange={(e) => setQuickChatCampo(e.target.value)}
                  aria-label="Seleccionar lote opcional"
                  className="hidden sm:block max-w-[130px] px-2.5 py-2 rounded-full bg-white border border-[#D1D7DB] text-[11px] font-semibold text-[#111B21] focus:outline-none"
                >
                  <option value="">Toda la finca</option>
                  {activeFarm.campos.map((c) => (
                    <option key={c.id} value={c.nombre}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                value={quickChatMessage}
                onChange={(e) => setQuickChatMessage(e.target.value)}
                placeholder="Escribe un mensaje... (Ej: 5 días de palero, 4 comidas, 10h obrero)"
                className="flex-1 bg-white rounded-full px-4 py-2.5 text-xs sm:text-[13px] text-[#111B21] placeholder:text-[#667781] border border-black/5 shadow-2xs focus:outline-none"
              />

              <button
                type="submit"
                disabled={sendingQuickChat || !quickChatMessage.trim()}
                aria-label="Enviar mensaje"
                className="w-11 h-11 rounded-full bg-[#25D366] hover:bg-[#1FB857] active:scale-95 text-white flex items-center justify-center shrink-0 shadow-sm cursor-pointer disabled:opacity-50 transition-all"
              >
                {sendingQuickChat ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Send className="w-5 h-5 translate-x-[-1px]" />
                )}
              </button>
            </form>
          ) : (
            <div className="bg-[#F0F2F5] px-4 py-2.5 border-t border-[#D1D7DB] text-center text-xs text-[#667781]">
              Modo de solo lectura
            </div>
          )}
        </section>
      </div>

      {/* AI "Insertar Bitácora" Interactive Confirmation, Context & Manual Edit Modal (Admin) */}
      {insertModalLog && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
          <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="bg-[#114C20] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold flex items-center gap-2 truncate">
                  <Sparkles className="w-4 h-4 text-[#F4DF66] shrink-0" />
                  Insertar Bitácora — Organizar y Aprobar Labores
                </h3>
                <p className="text-[11px] text-[#DCE6CA] truncate">
                  {farmNameMap.get(insertModalLog.fincaId) || insertModalLog.fincaNombre} ·{' '}
                  {formatDateDisplay(insertModalLog.fecha)} · Enviado por{' '}
                  {insertModalLog.authorName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInsertModalLog(null)}
                aria-label="Cerrar revisión"
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
              <div className="bg-white border border-[#D4DFC1] rounded-xl p-3 space-y-1.5">
                <div className="font-bold text-[#114C20] flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" />
                  Texto original enviado en la bitácora:
                </div>
                <p className="text-[#1E293B] bg-[#F5F8F1] rounded-lg px-3 py-2 border border-[#E2E8F0] whitespace-pre-wrap">
                  {insertModalLog.mensaje}
                  {insertModalLog.messages.length > 0 &&
                    `\n\nMensajes adicionales:\n${insertModalLog.messages
                      .map((m) => `• ${m.senderName}: ${m.message}`)
                      .join('\n')}`}
                </p>
              </div>

              {interpreting && (
                <div className="bg-white border border-[#C6D4B0] rounded-xl p-6 text-center space-y-2">
                  <Loader2 className="w-6 h-6 text-[#114C20] animate-spin mx-auto" />
                  <p className="font-bold text-[#114C20]">
                    Interpretando actividades de la bitácora...
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Separando jornadas, comidas, horas o labores para tu revisión antes de cargarlas a la finca.
                  </p>
                </div>
              )}

              {interpretError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{interpretError}</span>
                </div>
              )}

              {!interpreting && interpretResult && (
                <>
                  <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 space-y-2">
                    <div className="font-extrabold text-amber-950 flex items-center gap-1.5">
                      <HelpCircle className="w-4 h-4 text-amber-700 shrink-0" />
                      Revisión y preguntas antes de guardar en la finca
                    </div>
                    <p className="text-[#334155]">{interpretResult.assistantSummary}</p>
                    {interpretResult.questionsToConfirm.length > 0 && (
                      <ul className="list-disc pl-5 space-y-0.5 text-amber-950 font-semibold">
                        {interpretResult.questionsToConfirm.map((q, idx) => (
                          <li key={idx}>{q}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="bg-white border border-[#C6D4B0] rounded-xl p-3 space-y-2">
                    <label className="block font-bold text-[#114C20]">
                      Poner en contexto o dar instrucciones a la IA (opcional):
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={contextPrompt}
                        onChange={(e) => setContextPrompt(e.target.value)}
                        placeholder="Ej: El palero cobra RD$1,200 el día, comida RD$300, obrero RD$150 la hora..."
                        className="flex-1 px-3 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                      />
                      <button
                        type="button"
                        disabled={interpreting || !contextPrompt.trim()}
                        onClick={() =>
                          void runAiInterpretation(insertModalLog, contextPrompt)
                        }
                        className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#4E7428] hover:bg-[#3F601E] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Re-interpretar con contexto
                      </button>
                    </div>
                  </div>
                </>
              )}

              {!interpreting && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-extrabold text-[#114C20] text-xs sm:text-sm">
                      Labores detectadas (edita o corrige manualmente antes de aprobar):
                    </h4>
                    <button
                      type="button"
                      onClick={handleAddManualRowToModal}
                      className="px-3 py-1.5 rounded-lg border border-[#8BAE5C] bg-[#EBF2DE] hover:bg-[#DCE7C9] text-[#114C20] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Agregar labor manual
                    </button>
                  </div>

                  {editableItems.length === 0 ? (
                    <div className="bg-white border border-[#CBD5E1] rounded-xl p-4 text-center text-[#64748B]">
                      No se detectaron ítems todavía. Agrega uno manualmente con el botón de arriba.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {editableItems.map((row, idx) => (
                        <div
                          key={row.tempId}
                          className={`rounded-xl border p-3 space-y-2.5 ${
                            !row.selected
                              ? 'bg-slate-50 border-slate-200 opacity-65'
                              : row.needsReview && row.importe <= 0
                              ? 'bg-amber-50/70 border-amber-300'
                              : 'bg-white border-[#C6D4B0]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="flex items-center gap-2 font-bold text-[#114C20] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) =>
                                  updateEditableItem(idx, { selected: e.target.checked })
                                }
                                className="w-4 h-4 accent-[#114C20]"
                              />
                              <span>Labor #{idx + 1}</span>
                            </label>

                            <div className="flex items-center gap-2">
                              {row.needsReview && row.importe <= 0 && (
                                <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[10px] font-bold">
                                  {row.reason || 'Confirma precio o total en RD$'}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setEditableItems((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                                className="text-red-700 hover:underline font-semibold cursor-pointer"
                              >
                                Quitar
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
                            <div className="lg:col-span-2">
                              <label className="block text-[10px] font-bold text-[#475569] mb-0.5">
                                Labor / Actividad *
                              </label>
                              <input
                                type="text"
                                value={row.actividad}
                                onChange={(e) =>
                                  updateEditableItem(idx, { actividad: e.target.value })
                                }
                                placeholder="Ej: Palero, Comida, Jornal obrero"
                                className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white font-semibold"
                              />
                            </div>

                            <div className="lg:col-span-2">
                              <label className="block text-[10px] font-bold text-[#475569] mb-0.5">
                                Renglón / Categoría
                              </label>
                              <select
                                value={row.categoria}
                                onChange={(e) =>
                                  updateEditableItem(idx, {
                                    categoria: e.target.value as ExpenseCategory,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                              >
                                {EXPENSE_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#475569] mb-0.5">
                                Fecha
                              </label>
                              <input
                                type="date"
                                value={row.fecha}
                                onChange={(e) =>
                                  updateEditableItem(idx, { fecha: e.target.value })
                                }
                                className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#475569] mb-0.5">
                                Lote / Campo
                              </label>
                              <input
                                type="text"
                                value={row.campo}
                                onChange={(e) =>
                                  updateEditableItem(idx, { campo: e.target.value })
                                }
                                placeholder="Opcional"
                                className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                              />
                            </div>

                            <div className="lg:col-span-2">
                              <label className="block text-[10px] font-bold text-[#475569] mb-0.5">
                                Descripción
                              </label>
                              <input
                                type="text"
                                value={row.descripcion}
                                onChange={(e) =>
                                  updateEditableItem(idx, { descripcion: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#475569] mb-0.5">
                                Cantidad
                              </label>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={row.cantidad}
                                onChange={(e) =>
                                  updateEditableItem(idx, {
                                    cantidad: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#475569] mb-0.5">
                                Unidad
                              </label>
                              <input
                                type="text"
                                value={row.unidad}
                                onChange={(e) =>
                                  updateEditableItem(idx, { unidad: e.target.value })
                                }
                                placeholder="días, horas, comidas"
                                className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#475569] mb-0.5">
                                Precio Unit. (RD$)
                              </label>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={row.precioUnitario}
                                onChange={(e) =>
                                  updateEditableItem(idx, {
                                    precioUnitario: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#114C20] mb-0.5">
                                Total RD$
                              </label>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={row.importe}
                                onChange={(e) =>
                                  updateEditableItem(idx, {
                                    importe: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-full px-2 py-1.5 border border-[#8BAE5C] rounded-lg bg-[#F5F8F1] font-extrabold text-[#114C20] tabular-nums"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-white border-t border-[#D4DFC1] px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-xs">
                <span className="text-[#64748B]">Total seleccionado a cargar: </span>
                <strong className="text-sm font-extrabold text-[#114C20] tabular-nums">
                  {formatCurrency(selectedModalTotal)}
                </strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInsertModalLog(null)}
                  className="min-h-[38px] px-4 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    interpreting ||
                    committingActivities ||
                    editableItems.filter((i) => i.selected).length === 0
                  }
                  onClick={() => void handleCommitApprovedActivities()}
                  className="min-h-[40px] px-4 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {committingActivities
                    ? 'Insertando...'
                    : 'Aprobar e Insertar a la Finca'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <StageDuplicateModal
        isOpen={Boolean(pendingStageDup)}
        rule={pendingStageDup?.rule || null}
        questionPrompt={pendingStageDup?.questionPrompt || ''}
        matches={pendingStageDup?.matches || []}
        loading={committingActivities}
        canLearnRule={isAdmin}
        onConfirmSupplement={() => void handleCommitApprovedActivities(true, false)}
        onMarkRepeatableAndSave={() => void handleCommitApprovedActivities(true, true)}
        onCancel={() => setPendingStageDup(null)}
      />
    </div>
  );
};
