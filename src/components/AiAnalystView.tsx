import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  BookOpenCheck,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  FileText,
  Globe,
  Loader2,
  Mic,
  Pin,
  Plus,
  RefreshCw,
  Repeat,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AiAssistantChatMessage,
  AiGeneratedArtifact,
  AiReasoningMode,
  CropKnowledgeItem,
  CropKnowledgeTopic,
  EXPENSE_CATEGORIES,
  Farm,
  StageActivityRule,
  StageRuleMode,
} from '../types/agro';
import { api } from '../utils/api';
import { formatCurrency, formatDateDisplay, getFarmDisplayName } from '../utils/agroCalculations';
import {
  exportAiArtifactCsv,
  exportAiArtifactExcel,
  exportAiArtifactPdf,
  formatAiArtifactPlainText,
} from '../utils/aiArtifactExport';
import { ConfirmDialog } from './ConfirmDialog';

interface AiAnalystViewProps {
  farms: Farm[];
  activeFarmId?: string | null;
  canWrite: boolean;
  pendingPrompt?: string | null;
  onConsumePendingPrompt?: () => void;
  onDownloadFullPdf?: () => void;
  onDownloadExcelBackup?: () => void;
  onKnowledgeChanged?: (items: CropKnowledgeItem[]) => void;
  onDailyLogCreated?: () => void;
}

const MODE_OPTIONS: { key: AiReasoningMode; label: string; shortLabel: string; hint: string }[] = [
  {
    key: 'hybrid',
    label: 'Inteligente (Fincas + Gemini)',
    shortLabel: 'Inteligente',
    hint: 'Combina registros reales, memoria del cultivo y razonamiento agronómico Gemini.',
  },
  {
    key: 'farm_only',
    label: 'Solo Mis Fincas',
    shortLabel: 'Mis Fincas',
    hint: 'Responde estrictamente con los datos y reglas registradas en tus fincas.',
  },
  {
    key: 'gemini_free',
    label: 'Gemini Libre',
    shortLabel: 'Gemini Libre',
    hint: 'Consultas abiertas de agronomía, lógica y cálculo sin restringir al historial.',
  },
];

const TOPIC_LABELS: Record<CropKnowledgeTopic, string> = {
  variedad_ciclo: 'Variedades y ciclos',
  fertilizacion: 'Fertilización',
  control_plagas: 'Plagas y malezas',
  preparacion_suelo: 'Preparación de suelo',
  riego_bomba: 'Riego y bomba Iseki',
  cosecha_rendimiento: 'Cosecha y rendimiento',
  manejo_general: 'Manejo general',
};

const QUICK_QUESTIONS = [
  'Genérame un plan de fertilización y manejo según la edad actual de mis fincas',
  'Hazme un comparativo de costos por tarea, gasolina y rentabilidad entre fincas',
  '¿Qué me representa ahora mismo la semilla y los fertilizantes en % del costo general?',
  'Aprende que el primer abonado aquí lo aplicamos entre los 15 y 20 días de siembra',
];

export const AiAnalystView: React.FC<AiAnalystViewProps> = ({
  farms,
  activeFarmId,
  canWrite,
  pendingPrompt,
  onConsumePendingPrompt,
  onDownloadFullPdf,
  onDownloadExcelBackup,
  onKnowledgeChanged,
  onDailyLogCreated,
}) => {
  const [messages, setMessages] = useState<AiAssistantChatMessage[]>([]);
  const [rules, setRules] = useState<StageActivityRule[]>([]);
  const [knowledge, setKnowledge] = useState<CropKnowledgeItem[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [reasoningMode, setReasoningMode] = useState<AiReasoningMode>('hybrid');
  const [enableWebSearch, setEnableWebSearch] = useState(false);
  const [copiedArtifactId, setCopiedArtifactId] = useState<string | null>(null);
  const [savingArtifactAction, setSavingArtifactAction] = useState<string | null>(null);

  // Voice recording inside AI Q&A
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Sidebar tabs: 'conocimiento' vs 'reglas'
  const [memoryTab, setMemoryTab] = useState<'conocimiento' | 'reglas'>('conocimiento');
  const [topicFilter, setTopicFilter] = useState<CropKnowledgeTopic | 'all'>('all');
  const [syncingKnowledge, setSyncingKnowledge] = useState(false);

  // Add/Manage Crop Knowledge
  const [showAddKnowledge, setShowAddKnowledge] = useState(false);
  const [newKnowTopic, setNewKnowTopic] = useState<CropKnowledgeTopic>('manejo_general');
  const [newKnowTitle, setNewKnowTitle] = useState('');
  const [newKnowSummary, setNewKnowSummary] = useState('');
  const [newKnowFarmId, setNewKnowFarmId] = useState<string>('');
  const [savingKnowledge, setSavingKnowledge] = useState(false);
  const [pendingDeleteKnowledge, setPendingDeleteKnowledge] =
    useState<CropKnowledgeItem | null>(null);

  // Add/Manage Stage Rules
  const [showAddRule, setShowAddRule] = useState(false);
  const [newRuleLabel, setNewRuleLabel] = useState('');
  const [newRuleCategoria, setNewRuleCategoria] = useState<string>('Semillas');
  const [newRuleKeywords, setNewRuleKeywords] = useState('');
  const [newRuleMode, setNewRuleMode] = useState<StageRuleMode>('once_per_stage');
  const [newRuleNotes, setNewRuleNotes] = useState('');
  const [savingRule, setSavingRule] = useState(false);

  // Confirmations
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [pendingDeleteRule, setPendingDeleteRule] = useState<StageActivityRule | null>(null);

  const activeFarm = useMemo(
    () =>
      activeFarmId && activeFarmId !== 'all'
        ? farms.find((f) => f.id === activeFarmId) || null
        : null,
    [farms, activeFarmId]
  );

  const activeFarmLabel = useMemo(() => {
    if (!activeFarm) return 'Todas tus fincas';
    const idx = farms.findIndex((f) => f.id === activeFarm.id);
    return getFarmDisplayName(activeFarm, idx >= 0 ? idx : 0);
  }, [activeFarm, farms]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoadingInit(true);
      try {
        const [histRes, rulesRes, knowRes] = await Promise.all([
          api.getAiChatHistory(),
          api.listStageRules(),
          api.syncCropKnowledge().catch(() => api.listCropKnowledge()),
        ]);
        if (!cancelled) {
          setMessages(histRes.messages || []);
          setRules(rulesRes.rules || []);
          const items = knowRes.items || [];
          setKnowledge(items);
          onKnowledgeChanged?.(items);
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Error al cargar el asistente IA.');
      } finally {
        if (!cancelled) setLoadingInit(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, asking]);

  const speakTextIfEnabled = async (text: string) => {
    if (!speakReplies || !text.trim()) return;
    try {
      const res = await api.textToSpeech(text.slice(0, 500));
      if (res.audioBase64) {
        const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
        await audio.play().catch(() => {});
        return;
      }
    } catch {
      // Fallback silent
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text.slice(0, 500));
        utter.lang = 'es-DO';
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore
      }
    }
  };

  const sendQuestion = async (payload: {
    question?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }) => {
    const cleanText = payload.question?.trim() || '';
    if (!cleanText && !payload.audioBase64) return;

    setAsking(true);
    setError(null);
    setNotice(null);

    const optimisticUser: AiAssistantChatMessage | null = cleanText
      ? {
          id: `temp-${Date.now()}`,
          role: 'user',
          text: cleanText,
          createdAt: new Date().toISOString(),
          mode: reasoningMode,
        }
      : null;

    if (optimisticUser) {
      setMessages((prev) => [...prev, optimisticUser]);
    }

    try {
      const res = await api.askFarmAi({
        question: cleanText || undefined,
        audioBase64: payload.audioBase64,
        audioMimeType: payload.audioMimeType,
        activeFarmId: activeFarm?.id || null,
        mode: reasoningMode,
        enableWebSearch: enableWebSearch && reasoningMode !== 'farm_only',
      });

      const confirmedUser: AiAssistantChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: res.transcript || cleanText || '[Audio dictado]',
        createdAt: new Date().toISOString(),
        mode: reasoningMode,
      };

      setMessages((prev) => {
        const withoutTemp = optimisticUser
          ? prev.filter((m) => m.id !== optimisticUser.id)
          : prev;
        return [...withoutTemp, confirmedUser, res.assistantMessage];
      });

      if (Array.isArray(res.stageRules)) {
        setRules(res.stageRules);
      }
      if (Array.isArray(res.cropKnowledge)) {
        setKnowledge(res.cropKnowledge);
        onKnowledgeChanged?.(res.cropKnowledge);
      }
      void speakTextIfEnabled(
        res.assistantMessage.spokenSummary || res.assistantMessage.text
      );
    } catch (err: any) {
      if (optimisticUser) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      }
      setError(err?.message || 'No se pudo consultar la IA en este momento.');
    } finally {
      setAsking(false);
    }
  };

  // Auto-run prompt routed from Global Search or external triggers once loaded
  useEffect(() => {
    if (!loadingInit && pendingPrompt && pendingPrompt.trim() && !asking) {
      const promptToRun = pendingPrompt.trim();
      onConsumePendingPrompt?.();
      void sendQuestion({ question: promptToRun });
    }
  }, [loadingInit, pendingPrompt]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || asking) return;
    const text = question.trim();
    setQuestion('');
    await sendQuestion({ question: text });
  };

  const toggleVoiceRecording = async () => {
    if (recording) {
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.stop();
      }
      setRecording(false);
      return;
    }

    setError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Tu navegador no permite acceso al micrófono. Escribe tu pregunta abajo.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 150) return;
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        await sendQuestion({
          audioBase64: base64,
          audioMimeType: blob.type || 'audio/webm',
        });
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
    } catch {
      setError('No se pudo activar el micrófono. Verifica permisos del navegador.');
    }
  };

  const handleCopyArtifact = async (artifact: AiGeneratedArtifact) => {
    try {
      await navigator.clipboard.writeText(formatAiArtifactPlainText(artifact));
      setCopiedArtifactId(artifact.id);
      setTimeout(() => setCopiedArtifactId(null), 1800);
    } catch {
      setError('No se pudo copiar al portapapeles.');
    }
  };

  const handleSaveArtifactToKnowledge = async (artifact: AiGeneratedArtifact) => {
    if (!canWrite) return;
    setSavingArtifactAction(`know-${artifact.id}`);
    setError(null);
    try {
      const topic: CropKnowledgeTopic =
        artifact.type === 'proyeccion_cosecha'
          ? 'cosecha_rendimiento'
          : artifact.type === 'plan_manejo' || artifact.type === 'calendario_labores'
          ? 'fertilizacion'
          : 'manejo_general';
      const res = await api.upsertCropKnowledge({
        topic,
        title: artifact.title,
        summary: artifact.markdownBody.slice(0, 750),
        keywords: [artifact.farmName || '', artifact.type].filter(Boolean),
        farmId: artifact.farmId || null,
        farmName: artifact.farmName || null,
        pinned: true,
      });
      setKnowledge(res.items);
      onKnowledgeChanged?.(res.items);
      setNotice(`Guardado en Cerebro del Cultivo: "${artifact.title}".`);
    } catch (err: any) {
      setError(err?.message || 'Error al guardar en conocimiento.');
    } finally {
      setSavingArtifactAction(null);
    }
  };

  const handleSaveArtifactToDailyLog = async (artifact: AiGeneratedArtifact) => {
    if (!canWrite) return;
    const targetFarm =
      (artifact.farmId && farms.find((f) => f.id === artifact.farmId)) ||
      activeFarm ||
      farms[0];
    if (!targetFarm) {
      setError('Crea primero una finca para guardar notas en la bitácora.');
      return;
    }
    setSavingArtifactAction(`log-${artifact.id}`);
    setError(null);
    try {
      await api.createDailyLog({
        fecha: new Date().toISOString().slice(0, 10),
        fincaId: targetFarm.id,
        campo: artifact.notePayload?.campo || 'General',
        etapa: targetFarm.etapaActual || '',
        categoriaActividad: 'Operación diaria',
        tituloActividad: artifact.notePayload?.tituloActividad || artifact.title,
        mensaje:
          artifact.notePayload?.mensaje || formatAiArtifactPlainText(artifact).slice(0, 1500),
        novedades: artifact.notePayload?.novedades || 'Generado con Asistente IA Gemini',
      });
      onDailyLogCreated?.();
      setNotice(`Guardado en Bitácora Diaria de ${targetFarm.nombre || 'la finca'}.`);
    } catch (err: any) {
      setError(err?.message || 'Error al guardar en bitácora diaria.');
    } finally {
      setSavingArtifactAction(null);
    }
  };

  const handleSyncKnowledge = async () => {
    setSyncingKnowledge(true);
    setError(null);
    try {
      const res = await api.syncCropKnowledge();
      setKnowledge(res.items || []);
      onKnowledgeChanged?.(res.items || []);
      setNotice('Aprendizaje del cultivo sincronizado con tus últimos registros.');
    } catch (err: any) {
      setError(err?.message || 'Error al sincronizar aprendizaje.');
    } finally {
      setSyncingKnowledge(false);
    }
  };

  const handleCreateKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKnowTitle.trim() || !newKnowSummary.trim() || !canWrite) return;
    setSavingKnowledge(true);
    setError(null);
    try {
      const targetFarm = newKnowFarmId
        ? farms.find((f) => f.id === newKnowFarmId) || null
        : null;
      const res = await api.upsertCropKnowledge({
        topic: newKnowTopic,
        title: newKnowTitle.trim(),
        summary: newKnowSummary.trim(),
        farmId: targetFarm ? targetFarm.id : null,
        farmName: targetFarm ? targetFarm.nombre : null,
        pinned: true,
      });
      setKnowledge(res.items);
      onKnowledgeChanged?.(res.items);
      setNewKnowTitle('');
      setNewKnowSummary('');
      setShowAddKnowledge(false);
    } catch (err: any) {
      setError(err?.message || 'Error al guardar enseñanza.');
    } finally {
      setSavingKnowledge(false);
    }
  };

  const handleToggleKnowledgePin = async (item: CropKnowledgeItem) => {
    if (!canWrite) return;
    try {
      const res = await api.upsertCropKnowledge({
        ...item,
        pinned: !item.pinned,
      });
      setKnowledge(res.items);
      onKnowledgeChanged?.(res.items);
    } catch (err: any) {
      setError(err?.message || 'Error al fijar conocimiento.');
    }
  };

  const handleConfirmDeleteKnowledge = async () => {
    if (!pendingDeleteKnowledge) return;
    try {
      const res = await api.deleteCropKnowledge(pendingDeleteKnowledge.id);
      setKnowledge(res.items);
      onKnowledgeChanged?.(res.items);
      setPendingDeleteKnowledge(null);
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar conocimiento.');
    }
  };

  const handleToggleRuleMode = async (rule: StageActivityRule) => {
    if (!canWrite) return;
    const nextMode: StageRuleMode =
      rule.mode === 'once_per_stage' ? 'repeatable' : 'once_per_stage';
    try {
      const res = await api.updateStageRule(rule.id, { mode: nextMode });
      setRules(res.rules);
    } catch (err: any) {
      setError(err?.message || 'Error al actualizar la regla.');
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleLabel.trim() || !canWrite) return;
    setSavingRule(true);
    setError(null);
    try {
      const keywords = newRuleKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      const res = await api.upsertStageRule({
        label: newRuleLabel.trim(),
        categoria: newRuleCategoria,
        keywords,
        mode: newRuleMode,
        notes: newRuleNotes.trim(),
      });
      setRules(res.rules);
      setNewRuleLabel('');
      setNewRuleKeywords('');
      setNewRuleNotes('');
      setShowAddRule(false);
    } catch (err: any) {
      setError(err?.message || 'Error al guardar regla.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleConfirmDeleteRule = async () => {
    if (!pendingDeleteRule) return;
    try {
      const res = await api.deleteStageRule(pendingDeleteRule.id);
      setRules(res.rules);
      setPendingDeleteRule(null);
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar regla.');
    }
  };

  const handleConfirmClearChat = async () => {
    try {
      await api.clearAiChatHistory();
      setMessages([]);
      setConfirmClearChat(false);
    } catch (err: any) {
      setError(err?.message || 'Error al limpiar historial.');
    }
  };

  const filteredKnowledge = useMemo(
    () =>
      topicFilter === 'all'
        ? knowledge
        : knowledge.filter((k) => k.topic === topicFilter),
    [knowledge, topicFilter]
  );

  const onceRulesCount = rules.filter((r) => r.mode === 'once_per_stage').length;
  const activeModeMeta = MODE_OPTIONS.find((m) => m.key === reasoningMode) || MODE_OPTIONS[0];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left/Main Interactive Gemini + Farm AI Chat Column */}
      <section className="xl:col-span-8 bg-white border border-[#C6D4B0] rounded-xl overflow-hidden flex flex-col min-h-[580px] max-h-[calc(100vh-210px)]">
        {/* Top Bar */}
        <div className="bg-[#114C20] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#54AB2E] text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold leading-tight truncate">
                Analista Agronómico &amp; Gemini IA
              </h2>
              <p className="text-[11px] text-[#CDE6C1] truncate">
                {activeFarmLabel} · {activeModeMeta.hint}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {reasoningMode !== 'farm_only' && (
              <button
                type="button"
                onClick={() => setEnableWebSearch((v) => !v)}
                title="Consultar fuentes actualizadas en la web cuando sea útil"
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  enableWebSearch
                    ? 'bg-[#54AB2E] text-white'
                    : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Web {enableWebSearch ? 'Activa' : 'Off'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSpeakReplies((v) => !v)}
              title={speakReplies ? 'Silenciar lectura por voz' : 'Leer respuestas en voz alta'}
              className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                speakReplies
                  ? 'bg-[#54AB2E] text-white'
                  : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              {speakReplies ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{speakReplies ? 'Voz Activa' : 'Silencio'}</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearChat(true)}
                title="Borrar historial de conversación"
                className="min-h-[34px] px-2.5 rounded-lg bg-white/15 hover:bg-red-600/80 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Limpiar</span>
              </button>
            )}
          </div>
        </div>

        {/* Segmented Reasoning Mode Switcher */}
        <div className="bg-[#F5F8F1] border-b border-[#DCE6D0] px-3 sm:px-4 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0">
          <span className="text-[11px] font-bold text-[#4E7428] whitespace-nowrap mr-1">
            Modo IA:
          </span>
          {MODE_OPTIONS.map((opt) => {
            const active = reasoningMode === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setReasoningMode(opt.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#114C20] text-white border-[#114C20]'
                    : 'bg-white text-[#334155] border-[#C6D4B0] hover:bg-[#EBF2DE]'
                }`}
              >
                <span className="sm:hidden">{opt.shortLabel}</span>
                <span className="hidden sm:inline">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Error / Success Banners */}
        {error && (
          <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-800 flex items-center justify-between gap-2 shrink-0">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="underline font-bold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        )}
        {notice && (
          <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2 shrink-0">
            <span className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              {notice}
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="underline font-bold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        )}

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#FAFBF7]">
          {loadingInit ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="w-4 h-4 animate-spin text-[#114C20]" />
              Cargando historial y memoria del cultivo...
            </div>
          ) : messages.length === 0 ? (
            <div className="py-4 space-y-4">
              <div className="bg-[#EBF2DE] border border-[#C6D4B0] rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-extrabold text-[#114C20] flex items-center gap-1.5">
                  <Brain className="w-4 h-4 text-[#4E7428]" />
                  IA lógica con memoria del cultivo + generación estructurada
                </div>
                <p className="text-xs text-[#334155] leading-relaxed">
                  Haz consultas lógicas sobre tus fincas o preguntas abiertas tipo Gemini (dosis, plagas, manejo por edad del arroz), enséñale prácticas propias de tu campo o pídele que genere planes, tablas comparativas, proyecciones de cosecha, PDFs o notas de bitácora.
                </p>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wide text-[#4E7428]">
                  Ideas para probar ahora:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {QUICK_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={asking}
                      onClick={() => void sendQuestion({ question: q })}
                      className="text-left p-3 rounded-lg bg-white hover:bg-[#EBF2DE] border border-[#C6D4B0] text-xs font-semibold text-[#114C20] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[94%] sm:max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm space-y-2.5 ${
                      isUser
                        ? 'bg-[#114C20] text-white'
                        : 'bg-white border border-[#C6D4B0] text-[#1E293B]'
                    }`}
                  >
                    {!isUser && (msg.mode || msg.usedWebSearch) && (
                      <div className="text-[10px] font-semibold text-[#4E7428]">
                        {msg.mode === 'farm_only'
                          ? 'Solo Mis Fincas'
                          : msg.mode === 'gemini_free'
                          ? 'Gemini Libre'
                          : 'Inteligente Híbrido'}
                        {msg.usedWebSearch ? ' · Grounded Web Search' : ''}
                      </div>
                    )}

                    <div className="whitespace-pre-line leading-relaxed">{msg.text}</div>

                    {/* Learned Crop Knowledge Events */}
                    {!isUser &&
                      msg.learnedKnowledgeEvents &&
                      msg.learnedKnowledgeEvents.length > 0 && (
                        <div className="space-y-1">
                          {msg.learnedKnowledgeEvents.map((ev, i) => (
                            <div
                              key={`${ev.itemId}-${i}`}
                              className="px-2.5 py-1.5 rounded-lg bg-[#EBF2DE] border border-[#C6D4B0] text-[11px] font-bold text-[#114C20] flex items-center gap-1.5"
                            >
                              <Brain className="w-3.5 h-3.5 shrink-0 text-[#4E7428]" />
                              <span>
                                Memoria del cultivo actualizada: &ldquo;{ev.title}&rdquo;
                                {ev.farmName ? ` · ${ev.farmName}` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                    {/* Learned Stage Rule Events */}
                    {!isUser && msg.learnedRuleEvents && msg.learnedRuleEvents.length > 0 && (
                      <div className="space-y-1">
                        {msg.learnedRuleEvents.map((ev, i) => (
                          <div
                            key={`${ev.ruleId}-${i}`}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-[11px] font-bold text-emerald-900 flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                            <span>
                              Regla aprendida: &ldquo;{ev.label}&rdquo; →{' '}
                              {ev.mode === 'once_per_stage'
                                ? '1 sola vez por etapa (avisará si se repite)'
                                : 'Repetible en la misma etapa'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Structured Generated Artifact Card */}
                    {!isUser && msg.generatedArtifact && (
                      <div className="border border-[#C6D4B0] rounded-lg overflow-hidden bg-[#FAFBF7]">
                        <div className="px-3 py-2 bg-[#EBF2DE] border-b border-[#C6D4B0] flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-[#114C20] truncate">
                              {msg.generatedArtifact.title}
                            </div>
                            <div className="text-[10px] text-[#475569] truncate">
                              {msg.generatedArtifact.farmName || 'Todas las fincas'}
                              {msg.generatedArtifact.subtitle
                                ? ` · ${msg.generatedArtifact.subtitle}`
                                : ''}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => exportAiArtifactPdf(msg.generatedArtifact!)}
                              className="px-2 py-1 rounded bg-[#0A3D1F] hover:bg-[#114C20] text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <FileDown className="w-3 h-3" />
                              PDF 8.5×11
                            </button>
                            <button
                              type="button"
                              onClick={() => void exportAiArtifactExcel(msg.generatedArtifact!)}
                              className="px-2 py-1 rounded bg-white border border-[#0A3D1F] text-[#0A3D1F] hover:bg-[#DCF0DF]/40 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3 h-3" />
                              Excel 8.5×11
                            </button>
                            {msg.generatedArtifact.table && (
                              <button
                                type="button"
                                onClick={() => exportAiArtifactCsv(msg.generatedArtifact!)}
                                className="px-2 py-1 rounded bg-white border border-[#C6D4B0] text-[#114C20] hover:bg-[#F5F8F1] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <FileSpreadsheet className="w-3 h-3" />
                                CSV
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCopyArtifact(msg.generatedArtifact!)}
                              className="px-2 py-1 rounded bg-white border border-[#C6D4B0] text-[#334155] hover:bg-[#F5F8F1] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              {copiedArtifactId === msg.generatedArtifact.id ? (
                                <Check className="w-3 h-3 text-[#54AB2E]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {copiedArtifactId === msg.generatedArtifact.id ? 'Copiado' : 'Copiar'}
                            </button>
                            {canWrite && (
                              <>
                                <button
                                  type="button"
                                  disabled={
                                    savingArtifactAction === `log-${msg.generatedArtifact.id}`
                                  }
                                  onClick={() =>
                                    void handleSaveArtifactToDailyLog(msg.generatedArtifact!)
                                  }
                                  className="px-2 py-1 rounded bg-white border border-[#C6D4B0] text-[#114C20] hover:bg-[#F5F8F1] text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <BookMarked className="w-3 h-3" />
                                  Bitácora
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    savingArtifactAction === `know-${msg.generatedArtifact.id}`
                                  }
                                  onClick={() =>
                                    void handleSaveArtifactToKnowledge(msg.generatedArtifact!)
                                  }
                                  className="px-2 py-1 rounded bg-white border border-[#C6D4B0] text-[#114C20] hover:bg-[#F5F8F1] text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Brain className="w-3 h-3" />
                                  Memorizar
                                </button>
                              </>
                            )}
                            {msg.generatedArtifact.suggestedAction === 'download_pdf' &&
                              onDownloadFullPdf && (
                                <button
                                  type="button"
                                  onClick={onDownloadFullPdf}
                                  className="px-2 py-1 rounded bg-[#54AB2E] hover:bg-[#449123] text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <FileText className="w-3 h-3" />
                                  Centro PDF
                                </button>
                              )}
                            {msg.generatedArtifact.suggestedAction === 'download_excel' &&
                              onDownloadExcelBackup && (
                                <button
                                  type="button"
                                  onClick={onDownloadExcelBackup}
                                  className="px-2 py-1 rounded bg-[#54AB2E] hover:bg-[#449123] text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <FileSpreadsheet className="w-3 h-3" />
                                  backup finca.xlsx
                                </button>
                              )}
                          </div>
                        </div>

                        <div className="p-3 space-y-2.5 text-xs">
                          {msg.generatedArtifact.sections.map((sec, sIdx) => (
                            <div key={sIdx} className="space-y-1">
                              <div className="font-bold text-[#114C20]">{sec.heading}</div>
                              {sec.body && (
                                <p className="text-[#334155] leading-relaxed">{sec.body}</p>
                              )}
                              {sec.bullets.length > 0 && (
                                <ul className="list-disc pl-4 space-y-0.5 text-[#1E293B]">
                                  {sec.bullets.map((b, bIdx) => (
                                    <li key={bIdx}>{b}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))}

                          {msg.generatedArtifact.table &&
                            msg.generatedArtifact.table.rows.length > 0 && (
                              <div className="overflow-x-auto border border-[#DCE6D0] rounded-lg bg-white">
                                <table className="w-full text-[11px] text-left">
                                  <thead className="bg-[#F4F8EC] text-[#114C20] border-b border-[#DCE6D0]">
                                    <tr>
                                      {msg.generatedArtifact.table.headers.map((h, hIdx) => (
                                        <th key={hIdx} className="px-2.5 py-1.5 font-bold whitespace-nowrap">
                                          {h}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#EEF3E4]">
                                    {msg.generatedArtifact.table.rows.map((row, rIdx) => (
                                      <tr key={rIdx} className="hover:bg-[#FAFBF7]">
                                        {row.map((cell, cIdx) => (
                                          <td
                                            key={cIdx}
                                            className={`px-2.5 py-1.5 ${
                                              typeof cell === 'number'
                                                ? 'text-right font-semibold tabular-nums whitespace-nowrap'
                                                : 'text-[#1E293B]'
                                            }`}
                                          >
                                            {cell}
                                          </td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                        </div>
                      </div>
                    )}

                    {/* Structured Records Breakdown Table */}
                    {!isUser && msg.matchingRecords && msg.matchingRecords.length > 0 && (
                      <div className="border border-[#D4DFC1] rounded-lg overflow-hidden bg-[#FAFBF7]">
                        <div className="px-2.5 py-1.5 bg-[#EBF2DE] text-[11px] font-bold text-[#114C20] flex items-center justify-between">
                          <span>Registros exactos encontrados ({msg.matchingRecords.length})</span>
                          <span className="tabular-nums">
                            Total:{' '}
                            {formatCurrency(
                              msg.matchingRecords.reduce((s, r) => s + (Number(r.monto) || 0), 0)
                            )}
                          </span>
                        </div>
                        <div className="overflow-x-auto max-h-60">
                          <table className="w-full text-[11px] text-left">
                            <thead className="bg-[#F4F8EC] text-[#4E7428] border-b border-[#D4DFC1]">
                              <tr>
                                <th className="px-2.5 py-1.5 font-bold">Fecha</th>
                                <th className="px-2.5 py-1.5 font-bold">Finca / Campo</th>
                                <th className="px-2.5 py-1.5 font-bold">Concepto</th>
                                <th className="px-2.5 py-1.5 font-bold text-right">Cantidad</th>
                                <th className="px-2.5 py-1.5 font-bold text-right">Monto</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EEF3E4]">
                              {msg.matchingRecords.map((rec, idx) => (
                                <tr key={idx} className="hover:bg-white">
                                  <td className="px-2.5 py-1.5 whitespace-nowrap tabular-nums text-[#334155]">
                                    {formatDateDisplay(rec.fecha)}
                                  </td>
                                  <td className="px-2.5 py-1.5">
                                    <div className="font-bold text-[#114C20]">{rec.fincaNombre}</div>
                                    <div className="text-[10px] text-[#64748B]">
                                      {rec.campo} {rec.etapa && rec.etapa !== '-' ? `· ${rec.etapa}` : ''}
                                    </div>
                                  </td>
                                  <td className="px-2.5 py-1.5">
                                    <div className="font-semibold text-[#1E293B]">{rec.concepto}</div>
                                    <div className="text-[10px] text-[#64748B]">{rec.categoria}</div>
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right whitespace-nowrap text-[#334155]">
                                    {rec.cantidad}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-extrabold text-[#114C20] whitespace-nowrap tabular-nums">
                                    {formatCurrency(rec.monto)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Grounded Web Sources */}
                    {!isUser && msg.webSources && msg.webSources.length > 0 && (
                      <div className="pt-1 border-t border-[#E5ECD9] flex flex-wrap items-center gap-2 text-[10px] text-[#475569]">
                        <span className="font-bold text-[#114C20]">Fuentes web:</span>
                        {msg.webSources.map((src, sIdx) => (
                          <a
                            key={sIdx}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 underline text-[#1877D2] hover:text-[#114C20]"
                          >
                            <span>{src.title || `Fuente ${sIdx + 1}`}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {asking && (
            <div className="flex justify-start">
              <div className="bg-white border border-[#C6D4B0] rounded-xl px-3.5 py-2.5 text-xs text-[#4E7428] font-semibold flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#114C20]" />
                {reasoningMode === 'gemini_free'
                  ? 'Razonando con Gemini IA...'
                  : 'Analizando datos, memoria del cultivo y lógica agronómica...'}
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Bottom Input Bar */}
        <form
          onSubmit={handleSubmit}
          className="p-3 bg-white border-t border-[#D4DFC1] flex items-center gap-2 shrink-0"
        >
          <button
            type="button"
            disabled={asking}
            onClick={() => void toggleVoiceRecording()}
            title={recording ? 'Detener grabación y enviar' : 'Preguntar o pedir generación por voz'}
            className={`min-w-[42px] min-h-[42px] rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
              recording
                ? 'bg-red-600 text-white animate-pulse'
                : 'bg-[#EBF2DE] hover:bg-[#DCE7C9] border border-[#8BAE5C] text-[#114C20]'
            }`}
          >
            {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={asking}
            placeholder="Pregunta sobre tus fincas, consulta abierta Gemini, enseña manejo o pide generar un plan/reporte..."
            className="flex-1 min-h-[42px] px-3 py-2 text-xs sm:text-sm border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] focus:bg-white focus:outline-none focus:border-[#4E7428]"
          />

          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="min-w-[44px] min-h-[42px] px-3.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Enviar</span>
          </button>
        </form>
      </section>

      {/* Right Column: Cerebro del Cultivo (Crop Knowledge Memory + Learned Stage Rules) */}
      <aside className="xl:col-span-4 bg-white border border-[#C6D4B0] rounded-xl overflow-hidden flex flex-col">
        <div className="bg-[#EBF2DE] border-b border-[#C6D4B0] px-3.5 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-[#114C20] flex items-center gap-1.5">
              <Brain className="w-4 h-4 shrink-0 text-[#4E7428]" />
              Cerebro del Cultivo
            </h3>
            {memoryTab === 'conocimiento' ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={syncingKnowledge}
                  onClick={() => void handleSyncKnowledge()}
                  title="Extraer aprendizajes automáticos de tus fincas y registros"
                  className="px-2 py-1 rounded-lg bg-white border border-[#C6D4B0] hover:bg-[#F5F8F1] text-[#114C20] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingKnowledge ? 'animate-spin' : ''}`} />
                  Sincronizar
                </button>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => setShowAddKnowledge((s) => !s)}
                    className="px-2.5 py-1 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Enseñar
                  </button>
                )}
              </div>
            ) : (
              canWrite && (
                <button
                  type="button"
                  onClick={() => setShowAddRule((s) => !s)}
                  className="px-2.5 py-1 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Regla
                </button>
              )
            )}
          </div>

          {/* 2 Clean Segmented Tabs */}
          <div className="grid grid-cols-2 gap-1 bg-white/80 p-1 rounded-lg border border-[#C6D4B0] text-xs">
            <button
              type="button"
              onClick={() => setMemoryTab('conocimiento')}
              className={`py-1.5 px-2 rounded-md font-bold whitespace-nowrap cursor-pointer ${
                memoryTab === 'conocimiento'
                  ? 'bg-[#114C20] text-white'
                  : 'text-[#334155] hover:text-[#114C20]'
              }`}
            >
              Manejo ({knowledge.length})
            </button>
            <button
              type="button"
              onClick={() => setMemoryTab('reglas')}
              className={`py-1.5 px-2 rounded-md font-bold whitespace-nowrap cursor-pointer ${
                memoryTab === 'reglas'
                  ? 'bg-[#114C20] text-white'
                  : 'text-[#334155] hover:text-[#114C20]'
              }`}
            >
              Reglas Etapa ({rules.length})
            </button>
          </div>
        </div>

        {/* TAB 1: CROP KNOWLEDGE MEMORY */}
        {memoryTab === 'conocimiento' && (
          <>
            {showAddKnowledge && canWrite && (
              <form
                onSubmit={handleCreateKnowledge}
                className="p-3.5 bg-[#F5F8F1] border-b border-[#D4DFC1] space-y-2 text-xs"
              >
                <div className="font-bold text-[#114C20]">
                  Enseñar práctica o criterio del cultivo
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newKnowTopic}
                    onChange={(e) => setNewKnowTopic(e.target.value as CropKnowledgeTopic)}
                    className="px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                  >
                    {Object.entries(TOPIC_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newKnowFarmId}
                    onChange={(e) => setNewKnowFarmId(e.target.value)}
                    className="px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                  >
                    <option value="">Todas las fincas</option>
                    {farms.map((f, idx) => (
                      <option key={f.id} value={f.id}>
                        {getFarmDisplayName(f, idx)}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  required
                  value={newKnowTitle}
                  onChange={(e) => setNewKnowTitle(e.target.value)}
                  placeholder="Título breve (ej. Dosis Urea primer abonado)"
                  className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                />
                <textarea
                  required
                  rows={2}
                  value={newKnowSummary}
                  onChange={(e) => setNewKnowSummary(e.target.value)}
                  placeholder="Qué debe recordar la IA (ej. Aplicamos 1.5 fundas por tarea a los 18 días)"
                  className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddKnowledge(false)}
                    className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingKnowledge}
                    className="px-3 py-1.5 rounded-lg bg-[#114C20] text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingKnowledge ? 'Guardando...' : 'Guardar en memoria'}
                  </button>
                </div>
              </form>
            )}

            <div className="px-3.5 py-2 border-b border-[#EEF3E4] bg-[#FAFBF7] flex items-center justify-between gap-2 text-xs">
              <span className="text-[11px] font-semibold text-[#475569]">Filtrar tema:</span>
              <select
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value as CropKnowledgeTopic | 'all')}
                className="px-2 py-1 border border-[#C6D4B0] rounded-lg bg-white text-[11px] font-semibold text-[#114C20]"
              >
                <option value="all">Todos los temas ({knowledge.length})</option>
                {Object.entries(TOPIC_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div className="divide-y divide-[#EEF3E4] max-h-[500px] overflow-y-auto">
              {filteredKnowledge.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#64748B]">
                  Aún no hay aprendizajes en este tema. Pulsa Sincronizar o enséñale directamente a la IA.
                </div>
              ) : (
                filteredKnowledge.map((item) => (
                  <div key={item.id} className="p-3 space-y-1 text-xs hover:bg-[#FAFBF7]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[#0F2417] leading-snug">
                          {item.title}
                        </div>
                        <div className="text-[10px] font-semibold text-[#4E7428] mt-0.5">
                          {TOPIC_LABELS[item.topic]} ·{' '}
                          {item.source === 'auto_dataset'
                            ? 'Aprendido de datos'
                            : 'Enseñanza directa'}
                          {item.farmName ? ` · ${item.farmName}` : ''}
                          {item.pinned ? ' · Fijado' : ''}
                        </div>
                      </div>
                      {canWrite && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleKnowledgePin(item)}
                            title={item.pinned ? 'Quitar fijado' : 'Fijar conocimiento'}
                            className={`p-1 rounded cursor-pointer ${
                              item.pinned
                                ? 'text-[#54AB2E] bg-[#EBF2DE]'
                                : 'text-[#64748B] hover:bg-[#F2F6EA]'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteKnowledge(item)}
                            title="Eliminar conocimiento"
                            className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-[#334155] leading-relaxed">{item.summary}</p>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {/* TAB 2: LEARNED STAGE RULES */}
        {memoryTab === 'reglas' && (
          <>
            <div className="px-3.5 py-2 border-b border-[#EEF3E4] bg-[#FAFBF7] text-[11px] text-[#475569] flex items-center gap-1.5">
              <BookOpenCheck className="w-3.5 h-3.5 text-[#4E7428] shrink-0" />
              <span>
                {onceRulesCount} labores/compras marcadas como <strong>1 vez por etapa</strong>
              </span>
            </div>

            {showAddRule && canWrite && (
              <form
                onSubmit={handleCreateRule}
                className="p-3.5 bg-[#F5F8F1] border-b border-[#D4DFC1] space-y-2.5 text-xs"
              >
                <div className="font-bold text-[#114C20]">Enseñar nueva regla por etapa</div>
                <input
                  type="text"
                  required
                  value={newRuleLabel}
                  onChange={(e) => setNewRuleLabel(e.target.value)}
                  placeholder="Ej. Limpieza de muros / Compra de semilla"
                  className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newRuleCategoria}
                    onChange={(e) => setNewRuleCategoria(e.target.value)}
                    className="px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                  >
                    <option value="General">General (todas)</option>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newRuleMode}
                    onChange={(e) => setNewRuleMode(e.target.value as StageRuleMode)}
                    className="px-2 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                  >
                    <option value="once_per_stage">1 vez por etapa</option>
                    <option value="repeatable">Repetible</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={newRuleKeywords}
                  onChange={(e) => setNewRuleKeywords(e.target.value)}
                  placeholder="Palabras clave separadas por coma (ej. muro, chapeo)"
                  className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddRule(false)}
                    className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingRule}
                    className="px-3 py-1.5 rounded-lg bg-[#114C20] text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingRule ? 'Guardando...' : 'Guardar regla'}
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-[#EEF3E4] max-h-[500px] overflow-y-auto">
              {rules.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#64748B]">
                  Sin reglas registradas aún.
                </div>
              ) : (
                rules.map((r) => {
                  const isOnce = r.mode === 'once_per_stage';
                  return (
                    <div key={r.id} className="p-3 space-y-1.5 text-xs hover:bg-[#FAFBF7]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[#0F2417]">{r.label}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {r.categoria} ·{' '}
                            {r.source === 'ai_learned'
                              ? 'Aprendida por IA'
                              : r.source === 'user_confirmed'
                              ? 'Confirmada por ti'
                              : 'Base arrocera'}
                            {r.timesTriggered > 0 ? ` · ${r.timesTriggered} avisos` : ''}
                          </div>
                        </div>

                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteRule(r)}
                            title="Eliminar regla"
                            className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {r.notes && (
                        <p className="text-[11px] text-[#475569] leading-snug">{r.notes}</p>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span
                          className={`text-[11px] font-bold ${
                            isOnce ? 'text-amber-800' : 'text-slate-600'
                          }`}
                        >
                          {isOnce ? '1 sola vez por etapa' : 'Se puede repetir'}
                        </span>

                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => void handleToggleRuleMode(r)}
                            className="text-[11px] font-bold text-[#114C20] hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Repeat className="w-3 h-3" />
                            {isOnce ? 'Marcar repetible' : 'Marcar 1 vez/etapa'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </aside>

      <ConfirmDialog
        isOpen={confirmClearChat}
        title="Limpiar historial de consultas IA"
        message="¿Deseas realmente borrar los mensajes anteriores de tus consultas con la IA? Las reglas y el conocimiento del cultivo se mantendrán intactos."
        confirmLabel="Sí, limpiar historial"
        onCancel={() => setConfirmClearChat(false)}
        onConfirm={() => void handleConfirmClearChat()}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDeleteKnowledge)}
        title="Eliminar conocimiento del cultivo"
        message={
          pendingDeleteKnowledge
            ? `¿Deseas eliminar "${pendingDeleteKnowledge.title}" de la memoria del cultivo?`
            : ''
        }
        confirmLabel="Sí, eliminar"
        onCancel={() => setPendingDeleteKnowledge(null)}
        onConfirm={() => void handleConfirmDeleteKnowledge()}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDeleteRule)}
        title="Eliminar regla de etapa"
        message={
          pendingDeleteRule
            ? `¿Deseas realmente eliminar la regla "${pendingDeleteRule.label}"? La IA dejará de avisar sobre duplicados de esta labor en la misma etapa.`
            : ''
        }
        confirmLabel="Sí, eliminar regla"
        onCancel={() => setPendingDeleteRule(null)}
        onConfirm={() => void handleConfirmDeleteRule()}
      />
    </div>
  );
};
