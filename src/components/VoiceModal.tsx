import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookMarked,
  Calculator,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Edit3,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Mic,
  Navigation,
  PauseCircle,
  Plus,
  Printer,
  Radio,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AiAssistantMatchItem,
  AiGeneratedArtifact,
  EXPENSE_CATEGORIES,
  ExpenseCategory,
  Farm,
  FarmPlot,
  IssuedReceiptRecord,
  ReceiptFormatTemplate,
  ReceiptVoucherData,
  RiceVariety,
  StageActivityRule,
  StageDuplicateMatch,
  VoiceBatchExpenseItem,
  VoiceNavigationTarget,
  VoiceParsedDraft,
} from '../types/agro';
import { api } from '../utils/api';
import {
  exportAiArtifactCsv,
  exportAiArtifactExcel,
  exportAiArtifactPdf,
  formatAiArtifactPlainText,
} from '../utils/aiArtifactExport';
import {
  BUILT_IN_GOSEN_TEMPLATE,
  buildVoucherFromVoiceDraft,
  formatReceiptDateDDMMYYYY,
} from '../utils/receiptTemplates';
import {
  issueAndExportReceiptExcel,
  issueAndExportReceiptPdf,
} from '../utils/receiptExport';
import {
  calculateEstimatedHarvestDate,
  findVarietyInCatalog,
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
  resolveEffectiveFarmArea,
  resolveFarmPlotMatch,
} from '../utils/agroCalculations';
import { FormulaCalculatorModal } from './FormulaCalculator';
import { ConfirmDialog } from './ConfirmDialog';
import { StageDuplicateModal } from './StageDuplicateModal';

interface VoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  farms: Farm[];
  varietiesCatalog?: RiceVariety[];
  onSaved: (createdFarmId?: string) => void;
  initialModeHint?: 'crear_finca' | 'operacion';
  activeFarmId?: string | null;
  activeFarmName?: string | null;
  receiptTemplates?: ReceiptFormatTemplate[];
  defaultReceiptTemplateId?: string;
  onOpenReceiptVoucher?: (voucher: ReceiptVoucherData) => void;
  onReceiptIssued?: (receipt: IssuedReceiptRecord) => void;
  onSwitchWorkspace?: (
    target: { mode: 'farm'; fincaId: string } | { mode: 'general_all' }
  ) => void;
  onNavigateApp?: (target: VoiceNavigationTarget) => void;
  onOpenAiAnalyst?: (initialPrompt?: string) => void;
  onDownloadFullPdf?: () => void;
  onDownloadExcelBackup?: () => void;
  onDailyLogCreated?: () => void;
}

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  const w = window as unknown as Record<string, any>;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function evaluateDraftCompleteness(d: VoiceParsedDraft): {
  missingFields: string[];
  isComplete: boolean;
} {
  const missing: string[] = [];

  if (d.intent === 'crear_finca') {
    const sumCampos = Array.isArray(d.camposList)
      ? d.camposList.reduce((acc, c) => acc + (Number(c.areaTareas) || 0), 0)
      : 0;
    const effectiveArea = Number(d.areaTotalTareas) > 0 ? Number(d.areaTotalTareas) : sumCampos;
    if (!d.fincaNombre || !d.fincaNombre.trim()) missing.push('Nombre de la finca');
    if (effectiveArea <= 0) missing.push('Área total en tareas');
    const hasVariedad =
      (Array.isArray(d.variedadesList) && d.variedadesList.filter(Boolean).length > 0) ||
      Boolean(d.variedad && d.variedad.trim());
    if (!hasVariedad) missing.push('Variedad de arroz');
    if (!d.fechaSiembra || !d.fechaSiembra.trim()) missing.push('Fecha de siembra');
    if (!d.encargado || !d.encargado.trim()) missing.push('Encargado');
  } else if (d.intent === 'actualizar_finca') {
    if (!d.fincaId && !d.fincaNombre) missing.push('Finca');
    const hasChange =
      Boolean(d.areaTotalTareas && Number(d.areaTotalTareas) > 0) ||
      Boolean(d.fincaNombre && d.fincaNombre.trim()) ||
      Boolean(d.encargado && d.encargado.trim()) ||
      Boolean(d.etapa && d.etapa.trim()) ||
      Boolean(d.fechaSiembra && d.fechaSiembra.trim()) ||
      Boolean(d.fechaEstCosecha && d.fechaEstCosecha.trim()) ||
      Boolean(d.campo && d.campo.trim()) ||
      (Array.isArray(d.camposList) && d.camposList.length > 0) ||
      (Array.isArray(d.variedadesList) && d.variedadesList.filter(Boolean).length > 0);
    if (!hasChange) missing.push('Dato a actualizar');
  } else if (d.intent === 'agregar_variedad') {
    const varName =
      d.variedad?.trim() ||
      (Array.isArray(d.variedadesList) ? d.variedadesList.filter(Boolean)[0] : '');
    if (!varName) missing.push('Nombre de la variedad');
    if (!d.cicloDias || Number(d.cicloDias) <= 0) missing.push('Ciclo (días)');
  } else if (
    d.intent === 'cambiar_finca'
  ) {
    if (!d.fincaNombre && !d.fincaId) missing.push('Finca a abrir');
  } else if (
    d.intent === 'ver_resumen_general' ||
    d.intent === 'consulta_datos' ||
    d.intent === 'generar_contenido' ||
    d.intent === 'generar_recibo' ||
    d.intent === 'navegar_app'
  ) {
    // No required fields
  } else if (d.intent === 'modificar_registro') {
    const spec = d.modificationSpec;
    if (!spec || spec.status !== 'ready' || !spec.targetId || spec.changes.length === 0) {
      missing.push('Registro o cambio exacto');
    }
  } else {
    if (!d.fincaNombre && !d.fincaId) missing.push('Finca');
    if (d.intent === 'aplicacion') {
      if (!d.productoComercial) missing.push('Producto comercial');
      if (!d.cantidadProducto || Number(d.cantidadProducto) <= 0)
        missing.push('Cantidad de producto');
      if (d.precioUnitarioProducto === null || d.precioUnitarioProducto === undefined)
        missing.push('Precio unitario del producto');
      if (
        d.tarifaServicioPorTarea &&
        d.tarifaServicioPorTarea > 0 &&
        (!d.areaTratada || Number(d.areaTratada) <= 0)
      ) {
        missing.push('Área tratada (tareas)');
      }
    } else if (d.intent === 'gasoil') {
      if (!d.equipo) missing.push('Equipo');
      if (!d.galonesConsumidos || Number(d.galonesConsumidos) <= 0)
        missing.push('Galones consumidos');
      if (d.precioPorGalon === null || d.precioPorGalon === undefined)
        missing.push('Precio por galón');
    } else if (d.intent === 'produccion') {
      if (!d.quintalesProducidos || Number(d.quintalesProducidos) <= 0)
        missing.push('Quintales producidos');
      if (d.precioPorQuintal === null || d.precioPorQuintal === undefined)
        missing.push('Precio por quintal');
    } else if (d.intent === 'adelanto') {
      if (!d.precioUnitarioProducto || Number(d.precioUnitarioProducto) <= 0)
        missing.push('Monto del adelanto');
    } else if (d.intent === 'multi_gasto') {
      const items = Array.isArray(d.multiItems) ? d.multiItems : [];
      if (items.length === 0) missing.push('Gastos a registrar');
      if (items.some((it) => !it.fincaId && !it.fincaNombre)) {
        missing.push('Finca');
      }
      if (items.some((it) => !it.descripcion?.trim() && !it.actividad?.trim())) {
        missing.push('Descripción en cada gasto');
      }
    } else {
      if (!d.descripcion && !d.productoComercial) missing.push('Descripción del gasto');
      if (!d.categoriaGasto || d.needsCategoryChoice) missing.push('Renglón del gasto');
      if (
        d.unidadProducto &&
        /\btareas?\b/i.test(d.unidadProducto) &&
        (!d.cantidadProducto || Number(d.cantidadProducto) <= 0)
      ) {
        missing.push('Cantidad de tareas');
      }
      if (d.precioUnitarioProducto === null || d.precioUnitarioProducto === undefined)
        missing.push('Precio o importe');
    }
  }

  return {
    missingFields: missing,
    isComplete: missing.length === 0,
  };
}

function getChecklistForDraft(d: VoiceParsedDraft): { label: string; done: boolean }[] {
  if (d.intent === 'crear_finca') {
    const hasVar =
      (Array.isArray(d.variedadesList) && d.variedadesList.filter(Boolean).length > 0) ||
      Boolean(d.variedad?.trim());
    const sumCampos = Array.isArray(d.camposList)
      ? d.camposList.reduce((acc, c) => acc + (Number(c.areaTareas) || 0), 0)
      : 0;
    const effectiveArea = Number(d.areaTotalTareas) > 0 ? Number(d.areaTotalTareas) : sumCampos;
    return [
      { label: 'Nombre finca', done: Boolean(d.fincaNombre?.trim()) },
      { label: 'Tareas', done: effectiveArea > 0 },
      { label: 'Variedad', done: hasVar },
      { label: 'Fecha siembra', done: Boolean(d.fechaSiembra?.trim()) },
      { label: 'Encargado', done: Boolean(d.encargado?.trim()) },
    ];
  }
  if (d.intent === 'actualizar_finca') {
    const hasCampos = Array.isArray(d.camposList) && d.camposList.length > 0;
    return [
      { label: 'Finca', done: Boolean(d.fincaId || d.fincaNombre) },
      hasCampos
        ? { label: `Campos (${d.camposList!.length})`, done: true }
        : { label: 'Tareas', done: Boolean(d.areaTotalTareas && Number(d.areaTotalTareas) > 0) },
    ];
  }
  if (d.intent === 'aplicacion') {
    return [
      { label: 'Finca', done: Boolean(d.fincaNombre || d.fincaId) },
      { label: 'Producto', done: Boolean(d.productoComercial) },
      { label: 'Cantidad', done: Boolean(d.cantidadProducto && Number(d.cantidadProducto) > 0) },
      { label: 'Precio unit.', done: d.precioUnitarioProducto !== null && d.precioUnitarioProducto !== undefined },
      { label: 'Área (tareas)', done: Boolean(d.areaTratada && Number(d.areaTratada) > 0) },
    ];
  }
  if (d.intent === 'gasoil') {
    return [
      { label: 'Finca', done: Boolean(d.fincaNombre || d.fincaId) },
      { label: 'Equipo', done: Boolean(d.equipo) },
      { label: 'Galones', done: Boolean(d.galonesConsumidos && Number(d.galonesConsumidos) > 0) },
      { label: 'Precio/galón', done: d.precioPorGalon !== null && d.precioPorGalon !== undefined },
    ];
  }
  if (d.intent === 'produccion') {
    return [
      { label: 'Finca', done: Boolean(d.fincaNombre || d.fincaId) },
      { label: 'Quintales', done: Boolean(d.quintalesProducidos && Number(d.quintalesProducidos) > 0) },
      { label: 'Precio/qq', done: d.precioPorQuintal !== null && d.precioPorQuintal !== undefined },
    ];
  }
  if (d.intent === 'adelanto') {
    return [
      { label: 'Finca', done: Boolean(d.fincaNombre || d.fincaId) },
      { label: 'Monto adelanto', done: Boolean(d.precioUnitarioProducto && Number(d.precioUnitarioProducto) > 0) },
    ];
  }
  if (d.intent === 'agregar_variedad') {
    const varName =
      d.variedad?.trim() ||
      (Array.isArray(d.variedadesList) ? d.variedadesList.filter(Boolean)[0] : '');
    return [
      { label: 'Variedad', done: Boolean(varName) },
      { label: 'Ciclo (días)', done: Boolean(d.cicloDias && Number(d.cicloDias) > 0) },
    ];
  }
  if (
    d.intent === 'cambiar_finca' ||
    d.intent === 'ver_resumen_general' ||
    d.intent === 'consulta_datos' ||
    d.intent === 'generar_contenido' ||
    d.intent === 'generar_recibo' ||
    d.intent === 'navegar_app'
  ) {
    return [];
  }
  if (d.intent === 'modificar_registro') {
    const spec = d.modificationSpec;
    return [
      { label: 'Registro localizado', done: Boolean(spec?.targetId) },
      { label: `Cambios (${spec?.changes?.length || 0})`, done: Boolean(spec?.status === 'ready' && (spec?.changes?.length || 0) > 0) },
    ];
  }
  if (d.intent === 'multi_gasto') {
    const items = Array.isArray(d.multiItems) ? d.multiItems : [];
    const allHaveFarm = items.length > 0 && items.every((it) => Boolean(it.fincaId || it.fincaNombre));
    const allHavePrice =
      items.length > 0 &&
      items.every(
        (it) =>
          it.precioUnitarioProducto !== null &&
          it.precioUnitarioProducto !== undefined &&
          Number(it.precioUnitarioProducto) > 0
      );
    return [
      { label: `Gastos (${items.length})`, done: items.length > 0 },
      { label: 'Finca asignada', done: allHaveFarm },
      { label: 'Montos definidos', done: allHavePrice },
    ];
  }
  const baseGasto = [
    { label: 'Finca', done: Boolean(d.fincaNombre || d.fincaId) },
    { label: 'Renglón', done: Boolean(d.categoriaGasto) && !d.needsCategoryChoice },
    { label: 'Descripción', done: Boolean(d.descripcion || d.productoComercial) },
  ];
  if (d.unidadProducto && /\btareas?\b/i.test(d.unidadProducto)) {
    baseGasto.push({
      label: 'Tareas',
      done: Boolean(d.cantidadProducto && Number(d.cantidadProducto) > 0),
    });
  }
  baseGasto.push({
    label: 'Tarifa / Importe',
    done: d.precioUnitarioProducto !== null && d.precioUnitarioProducto !== undefined,
  });
  return baseGasto;
}

const INTENT_LABELS: Record<VoiceParsedDraft['intent'], string> = {
  crear_finca: 'CREAR NUEVA FINCA',
  actualizar_finca: 'ACTUALIZAR FINCA Y CAMPOS INTERNOS',
  agregar_variedad: 'AGREGAR VARIEDAD Y CICLO',
  aplicacion: 'APLICACIÓN AGRÍCOLA',
  gasto: 'GASTO OPERATIVO',
  multi_gasto: 'VARIOS GASTOS POR VOZ',
  gasoil: 'CONSUMO DE GASOIL',
  produccion: 'PRODUCCIÓN / COSECHA',
  adelanto: 'ADELANTO A ENCARGADO',
  cambiar_finca: 'ABRIR PESTAÑA DE FINCA',
  ver_resumen_general: 'RESUMEN GENERAL DE FINCAS',
  consulta_datos: 'CONSULTA DE GASTOS POR FINCA',
  generar_contenido: 'GENERACIÓN CON GEMINI IA',
  generar_recibo: 'RECIBO / CONSTANCIA DE PAGO',
  navegar_app: 'NAVEGACIÓN POR VOZ',
  modificar_registro: 'MODIFICAR REGISTRO POR VOZ',
};

export const VoiceModal: React.FC<VoiceModalProps> = ({
  isOpen,
  onClose,
  farms,
  varietiesCatalog = [],
  onSaved,
  initialModeHint,
  activeFarmId,
  activeFarmName,
  receiptTemplates = [],
  defaultReceiptTemplateId,
  onOpenReceiptVoucher,
  onReceiptIssued,
  onSwitchWorkspace,
  onNavigateApp,
  onOpenAiAnalyst,
  onDownloadFullPdf,
  onDownloadExcelBackup,
  onDailyLogCreated,
}) => {
  const [interactiveMode, setInteractiveMode] = useState(true);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [voiceMode, setVoiceMode] = useState<'registrar' | 'consultar'>('registrar');
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [askExpenseMode, setAskExpenseMode] = useState<'smart' | 'always'>('smart');
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [transcriptHistory, setTranscriptHistory] = useState<
    { role: 'user' | 'ai'; text: string }[]
  >([]);
  const [draft, setDraft] = useState<VoiceParsedDraft | null>(null);
  const [lastQueryResult, setLastQueryResult] = useState<{
    question: string;
    answerText: string;
    spokenSummary: string;
    matches: AiAssistantMatchItem[];
    generatedArtifact?: AiGeneratedArtifact | null;
    intent?: 'consulta_datos' | 'generar_contenido';
  } | null>(null);
  const [copiedArtifact, setCopiedArtifact] = useState(false);
  const [savingArtifactLog, setSavingArtifactLog] = useState(false);
  const [artifactNotice, setArtifactNotice] = useState<string | null>(null);
  const [lastNavigationTarget, setLastNavigationTarget] = useState<VoiceNavigationTarget | null>(null);
  const [recentBatchTempIds, setRecentBatchTempIds] = useState<string[]>([]);
  const [expandedMultiIdx, setExpandedMultiIdx] = useState<number | null>(null);
  const [showAllMultiEditors, setShowAllMultiEditors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [calcTarget, setCalcTarget] = useState<{
    key: 'cantidadProducto' | 'precioUnitarioProducto' | 'areaTotalTareas';
    title: string;
    value: number;
  } | null>(null);
  const [pendingRemovePlotIdx, setPendingRemovePlotIdx] = useState<number | null>(null);
  const [pendingStageDup, setPendingStageDup] = useState<{
    draft: VoiceParsedDraft;
    rule: StageActivityRule | null;
    questionPrompt: string;
    matches: StageDuplicateMatch[];
  } | null>(null);
  const [postSaveReceipt, setPostSaveReceipt] = useState<{
    voucher: ReceiptVoucherData;
    title: string;
  } | null>(null);
  const [receiptNotice, setReceiptNotice] = useState<string | null>(null);

  const activeReceiptTemplate =
    receiptTemplates.find((t) => t.id === defaultReceiptTemplateId) ||
    receiptTemplates.find((t) => t.isDefault) ||
    BUILT_IN_GOSEN_TEMPLATE;

  const isOpenRef = useRef(isOpen);
  const interactiveModeRef = useRef(interactiveMode);
  const voiceReplyRef = useRef(voiceReplyEnabled);
  const voiceModeRef = useRef(voiceMode);
  const askExpenseModeRef = useRef(askExpenseMode);
  const activeFarmIdRef = useRef(activeFarmId);
  const activeFarmNameRef = useRef(activeFarmName);
  const draftRef = useRef<VoiceParsedDraft | null>(draft);
  const lastQueryResultRef = useRef(lastQueryResult);
  const pendingStageDupRef = useRef(pendingStageDup);
  const postSaveReceiptRef = useRef(postSaveReceipt);
  const recordingRef = useRef(recording);
  const processingRef = useRef(processing);
  const autoStartedOnOpenRef = useRef(false);
  const startRecordingRef = useRef<() => Promise<void>>(async () => {});

  isOpenRef.current = isOpen;
  interactiveModeRef.current = interactiveMode;
  voiceReplyRef.current = voiceReplyEnabled;
  voiceModeRef.current = voiceMode;
  askExpenseModeRef.current = askExpenseMode;
  activeFarmIdRef.current = activeFarmId;
  activeFarmNameRef.current = activeFarmName;
  draftRef.current = draft;
  lastQueryResultRef.current = lastQueryResult;
  pendingStageDupRef.current = pendingStageDup;
  postSaveReceiptRef.current = postSaveReceipt;
  recordingRef.current = recording;
  processingRef.current = processing;

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const liveSpeechRef = useRef<string>('');
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const skipNextStopRef = useRef<boolean>(false);

  // Silence detection (VAD) & audio playback refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadRafRef = useRef<number | null>(null);
  const vadFallbackTimerRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const speechGenerationRef = useRef<number>(0);

  const stopSpeechOutput = useCallback(() => {
    speechGenerationRef.current += 1;
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setSpeaking(false);
  }, []);

  const stopVad = useCallback(() => {
    if (vadRafRef.current) {
      window.cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    if (vadFallbackTimerRef.current) {
      window.clearInterval(vadFallbackTimerRef.current);
      vadFallbackTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
    setVoiceDetected(false);
  }, []);

  const stopRecordingHardware = useCallback(
    (forceStopTracks = false) => {
      stopVad();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
        speechRecRef.current = null;
      }
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          rec.stream.getTracks().forEach((t) => t.stop());
        }
      } else if (forceStopTracks && rec) {
        rec.stream.getTracks().forEach((t) => t.stop());
      }
      recordingRef.current = false;
      setRecording(false);
    },
    [stopVad]
  );

  useEffect(() => {
    if (!isOpen) {
      autoStartedOnOpenRef.current = false;
      skipNextStopRef.current = true;
      stopSpeechOutput();
      stopRecordingHardware(true);
      return;
    }
    if (!autoStartedOnOpenRef.current) {
      autoStartedOnOpenRef.current = true;
      const timerId = window.setTimeout(() => {
        if (isOpenRef.current && !recordingRef.current && !processingRef.current) {
          void startRecordingRef.current();
        }
      }, 90);
      return () => window.clearTimeout(timerId);
    }
  }, [isOpen, stopRecordingHardware, stopSpeechOutput]);

  const resetSession = () => {
    skipNextStopRef.current = true;
    stopSpeechOutput();
    stopRecordingHardware(true);
    setTranscriptHistory([]);
    setDraft(null);
    setLastQueryResult(null);
    setLastNavigationTarget(null);
    setRecentBatchTempIds([]);
    setExpandedMultiIdx(null);
    setShowAllMultiEditors(false);
    setPendingStageDup(null);
    setPostSaveReceipt(null);
    setReceiptNotice(null);
    setTextInput('');
    setLiveTranscript('');
    liveSpeechRef.current = '';
    setVoiceDetected(false);
    setError(null);
  };

  const updateDraftField = (patch: Partial<VoiceParsedDraft>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const merged: VoiceParsedDraft = { ...prev, ...patch };
      if (
        (merged.intent === 'crear_finca' || merged.intent === 'actualizar_finca') &&
        !('fechaEstCosecha' in patch)
      ) {
        const candidates = [
          ...(merged.variedadesList || []),
          ...(merged.variedad ? [merged.variedad] : []),
        ].filter(Boolean);
        const matchedVar = findVarietyInCatalog(candidates, varietiesCatalog);
        const cycle =
          merged.cicloDias && Number(merged.cicloDias) > 0
            ? Number(merged.cicloDias)
            : matchedVar?.cicloDias || 0;
        if (merged.fechaSiembra && cycle > 0) {
          const autoEst = calculateEstimatedHarvestDate(merged.fechaSiembra, cycle);
          if (autoEst) merged.fechaEstCosecha = autoEst;
        }
      }
      const check = evaluateDraftCompleteness(merged);
      return {
        ...merged,
        missingFields: check.missingFields,
        isComplete: check.isComplete,
      };
    });
  };

  const speakWithBrowserFallback = (text: string, genId: number): Promise<void> => {
    return new Promise((resolve) => {
      if (
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        speechGenerationRef.current !== genId
      ) {
        resolve();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'es-DO';
        utter.rate = 1.04;
        const voices = window.speechSynthesis.getVoices();
        const esVoice =
          voices.find((v) => v.lang.toLowerCase().startsWith('es-do')) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('es-419')) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('es'));
        if (esVoice) utter.voice = esVoice;

        let settled = false;
        const finish = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        utter.onend = finish;
        utter.onerror = finish;
        window.speechSynthesis.speak(utter);
        // Safety guard in case browser speechSynthesis stalls
        window.setTimeout(finish, Math.max(4000, text.length * 95));
      } catch {
        resolve();
      }
    });
  };

  const speakAssistantReply = async (text: string, shouldAutoListenAfter: boolean) => {
    if (!text.trim() || !isOpenRef.current) return;
    stopSpeechOutput();
    const myGen = speechGenerationRef.current;

    if (voiceReplyRef.current) {
      setSpeaking(true);
      try {
        const tts = await api.textToSpeech(text);
        if (speechGenerationRef.current !== myGen || !isOpenRef.current) {
          setSpeaking(false);
          return;
        }
        if (tts.audioBase64) {
          await new Promise<void>((resolve) => {
            const audio = new Audio(`data:${tts.mimeType};base64,${tts.audioBase64}`);
            activeAudioRef.current = audio;
            let done = false;
            const finish = () => {
              if (!done) {
                done = true;
                activeAudioRef.current = null;
                resolve();
              }
            };
            audio.onended = finish;
            audio.onerror = () => {
              activeAudioRef.current = null;
              speakWithBrowserFallback(text, myGen).then(finish);
            };
            audio.play().catch(() => {
              activeAudioRef.current = null;
              speakWithBrowserFallback(text, myGen).then(finish);
            });
          });
        } else {
          await speakWithBrowserFallback(text, myGen);
        }
      } catch {
        if (speechGenerationRef.current === myGen && isOpenRef.current) {
          await speakWithBrowserFallback(text, myGen);
        }
      } finally {
        if (speechGenerationRef.current === myGen) {
          setSpeaking(false);
        }
      }
    }

    if (
      shouldAutoListenAfter &&
      interactiveModeRef.current &&
      isOpenRef.current &&
      speechGenerationRef.current === myGen
    ) {
      // Short pause so microphone does not pick up speaker echo
      window.setTimeout(() => {
        if (
          isOpenRef.current &&
          interactiveModeRef.current &&
          speechGenerationRef.current === myGen
        ) {
          void startRecording();
        }
      }, 280);
    }
  };

  const startRecording = async () => {
    if (!isOpenRef.current || recordingRef.current) return;
    stopSpeechOutput();
    stopVad();
    setError(null);
    setLiveTranscript('');
    setVoiceDetected(false);
    liveSpeechRef.current = '';

    const startedAt = performance.now();
    let speechDetected = false;
    let speechStartAt = 0;
    let lastLoudAt = startedAt;
    let lastSpeechText = '';
    let activeFrames = 0;
    let autoStopped = false;
    let noiseFloorSum = 0;
    let noiseSamples = 0;

    const evaluateAutoStop = (currentRms: number, onsetThreshold: number) => {
      if (autoStopped || !recordingRef.current) return;
      const now = performance.now();
      const cleanText = liveSpeechRef.current.trim();
      const textChanged = cleanText.length > 0 && cleanText !== lastSpeechText;
      if (textChanged) {
        lastSpeechText = cleanText;
        speechDetected = true;
        if (!speechStartAt) speechStartAt = now;
        lastLoudAt = now;
        setVoiceDetected(true);
      }

      const sustainThreshold = onsetThreshold * 0.72;
      if (now - startedAt > 220) {
        if (currentRms > onsetThreshold) {
          activeFrames += 1;
          if (activeFrames >= 3 || speechDetected) {
            if (!speechDetected) {
              speechDetected = true;
              speechStartAt = now;
              setVoiceDetected(true);
            }
            lastLoudAt = now;
          }
        } else if (speechDetected && currentRms > sustainThreshold) {
          lastLoudAt = now;
        } else if (!speechDetected) {
          activeFrames = 0;
        }
      }

      if (!interactiveModeRef.current || !speechDetected) return;

      const speechDuration = speechStartAt > 0 ? Math.max(0, lastLoudAt - speechStartAt) : 0;
      const isBriefConfirmation =
        voiceModeRef.current === 'registrar' &&
        (Boolean(draftRef.current?.isComplete) || Boolean(postSaveReceiptRef.current)) &&
        speechDuration < 1600;
      // Auto-stop automatically after 2 seconds of silence (1.3s for brief yes/save replies)
      const silenceWindowMs = isBriefConfirmation ? 1300 : 2000;

      if (now - lastLoudAt >= silenceWindowMs) {
        autoStopped = true;
        const hasMedia =
          mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive';
        if (hasMedia || cleanText) {
          setProcessing(true);
        }
        stopRecordingHardware(false);
        if (!hasMedia && cleanText) {
          void handleParsedTextSubmit(cleanText);
        }
      }
    };

    // Prefer clean uncontested getUserMedia + MediaRecorder (avoids mobile mic contention with SpeechRecognition)
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('NO_MEDIA_DEVICES');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (!isOpenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      skipNextStopRef.current = false;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stopVad();
        stream.getTracks().forEach((t) => t.stop());
        if (skipNextStopRef.current) {
          skipNextStopRef.current = false;
          setProcessing(false);
          return;
        }
        const capturedText = liveSpeechRef.current.trim();
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });

        if (blob.size < 250 && !capturedText) {
          setProcessing(false);
          setError(
            'No se capturó audio suficiente. Toca el micrófono para hablar nuevamente o escribe abajo.'
          );
          return;
        }
        await sendAudioOrSpeechToAi(blob, capturedText);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      recordingRef.current = true;
      setRecordingSec(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);

      // Guaranteed 200ms fallback check if rAF is throttled
      vadFallbackTimerRef.current = window.setInterval(() => {
        evaluateAutoStop(0, 0.026);
      }, 200);

      // Voice Activity Detection with clean quiet-only noise floor calibration & 2s end-of-speech trigger
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
          }
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = 0.2;
          source.connect(analyser);
          const buf = new Uint8Array(analyser.fftSize);

          const monitor = () => {
            if (
              !mediaRecorderRef.current ||
              mediaRecorderRef.current.state !== 'recording' ||
              autoStopped
            ) {
              return;
            }
            analyser.getByteTimeDomainData(buf);
            let sumSq = 0;
            for (let i = 0; i < buf.length; i++) {
              const norm = (buf[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / buf.length);
            const scaled = Math.min(100, Math.round(rms * 460));
            setAudioLevel(scaled);

            const now = performance.now();
            if (now - startedAt < 400 && rms < 0.035) {
              noiseFloorSum += rms;
              noiseSamples += 1;
            }
            const avgNoise =
              noiseSamples > 0
                ? Math.max(0.008, Math.min(0.028, noiseFloorSum / noiseSamples))
                : 0.012;
            const onsetThreshold = Math.max(0.018, Math.min(0.05, avgNoise * 2.2));

            evaluateAutoStop(rms, onsetThreshold);
            if (!autoStopped) {
              vadRafRef.current = window.requestAnimationFrame(monitor);
            }
          };
          vadRafRef.current = window.requestAnimationFrame(monitor);
        }
      } catch {
        // Manual red Stop button remains active if AudioContext is unavailable
      }
      return;
    } catch {
      // Fallback to browser SpeechRecognition only if MediaRecorder/getUserMedia is unavailable
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (SpeechCtor) {
      try {
        const sr = new SpeechCtor();
        sr.lang = 'es-DO';
        sr.continuous = true;
        sr.interimResults = true;
        sr.onresult = (ev: any) => {
          let combined = '';
          for (let i = 0; i < ev.results.length; i++) {
            combined += ev.results[i][0]?.transcript || '';
            if (i < ev.results.length - 1) combined += ' ';
          }
          const clean = combined.trim();
          if (clean && clean !== liveSpeechRef.current) {
            liveSpeechRef.current = clean;
            setLiveTranscript(clean);
            speechDetected = true;
            if (!speechStartAt) speechStartAt = performance.now();
            lastLoudAt = performance.now();
            lastSpeechText = clean;
            setVoiceDetected(true);
          }
        };
        sr.onerror = () => {
          // handled below
        };
        sr.onend = () => {
          if (recordingRef.current && !autoStopped && liveSpeechRef.current.trim().length > 0) {
            autoStopped = true;
            const txt = liveSpeechRef.current.trim();
            stopRecordingHardware(false);
            void handleParsedTextSubmit(txt);
          }
        };
        sr.start();
        speechRecRef.current = sr;
        setRecording(true);
        recordingRef.current = true;
        setRecordingSec(0);
        timerRef.current = window.setInterval(() => {
          setRecordingSec((s) => s + 1);
        }, 1000);
        vadFallbackTimerRef.current = window.setInterval(() => {
          evaluateAutoStop(0, 0.026);
        }, 200);
        return;
      } catch {
        speechRecRef.current = null;
      }
    }

    setError(
      'No se pudo acceder al micrófono automáticamente. Toca "Hablar" para dar permiso o escribe tu respuesta abajo.'
    );
  };
  startRecordingRef.current = startRecording;

  const stopRecording = () => {
    const hasMedia =
      mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive';
    const capturedText = liveSpeechRef.current.trim();
    if (hasMedia || capturedText) {
      setProcessing(true);
    }
    stopRecordingHardware(false);
    if (!hasMedia && capturedText) {
      void handleParsedTextSubmit(capturedText);
    }
  };

  const pauseInteractiveConversation = () => {
    setInteractiveMode(false);
    skipNextStopRef.current = true;
    stopSpeechOutput();
    stopRecordingHardware(true);
  };

  const createEmptyFarmDraft = () => {
    const today = new Date().toISOString().slice(0, 10);
    const blank: VoiceParsedDraft = {
      intent: 'crear_finca',
      fincaNombre: null,
      fincaId: null,
      propietario: null,
      encargado: null,
      direccion: null,
      telefono: null,
      areaTotalTareas: null,
      variedadesList: [],
      fechaSiembra: '',
      fechaEstCosecha: null,
      porcentajeEncargado: 0,
      campo: null,
      camposList: [],
      etapa: null,
      variedad: null,
      actividad: null,
      fecha: today,
      productoComercial: null,
      categoriaProducto: null,
      categoriaGasto: null,
      cantidadProducto: null,
      unidadProducto: null,
      precioUnitarioProducto: null,
      tarifaServicioPorTarea: null,
      costoServicioTotal: null,
      areaTratada: null,
      equipo: null,
      galonesConsumidos: null,
      precioPorGalon: null,
      horometroInicial: null,
      horometroFinal: null,
      quintalesProducidos: null,
      precioPorQuintal: null,
      descripcion: null,
      proveedor: null,
      observaciones: null,
      missingFields: [
        'Nombre de la finca',
        'Área total en tareas',
        'Variedad de arroz',
        'Encargado',
      ],
      followUpQuestion: '¿Cómo se llama la nueva finca que vamos a crear?',
      summaryText: 'Nueva finca en preparación',
      isComplete: false,
    };
    setLastQueryResult(null);
    setDraft(blank);
    setTranscriptHistory([
      {
        role: 'ai',
        text: '¿Cómo se llama la nueva finca que vamos a crear?',
      },
    ]);
    void speakAssistantReply('¿Cómo se llama la nueva finca que vamos a crear?', true);
  };

  const saveArtifactToDailyLog = async (artifact: AiGeneratedArtifact) => {
    const targetFarm =
      (artifact.farmId && farms.find((f) => f.id === artifact.farmId)) ||
      (activeFarmIdRef.current && farms.find((f) => f.id === activeFarmIdRef.current)) ||
      farms[0];
    if (!targetFarm) {
      setError('Crea primero una finca para guardar en la bitácora diaria.');
      return false;
    }
    setSavingArtifactLog(true);
    setArtifactNotice(null);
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
        novedades: artifact.notePayload?.novedades || 'Generado por voz con Gemini IA',
      });
      onDailyLogCreated?.();
      setArtifactNotice(`Guardado en Bitácora Diaria de ${targetFarm.nombre || 'la finca'}.`);
      return true;
    } catch (err: any) {
      setError(err?.message || 'Error al guardar en bitácora diaria.');
      return false;
    } finally {
      setSavingArtifactLog(false);
    }
  };

  const tryHandleArtifactVoiceFollowUp = async (rawSpeech: string): Promise<boolean> => {
    const currentResult = lastQueryResultRef.current;
    const artifact = currentResult?.generatedArtifact;
    if (!artifact || draftRef.current) return false;
    const norm = String(rawSpeech || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    if (!norm || norm.split(/\s+/).length > 9) return false;

    if (/\b(descarga|exporta|baja|genera)\b.*\bpdf\b|\bsolo el pdf\b/.test(norm)) {
      exportAiArtifactPdf(artifact);
      const reply = `Listo, descargué el PDF "${artifact.title}".`;
      setArtifactNotice(reply);
      await speakAssistantReply(reply, false);
      return true;
    }
    if (/\b(descarga|exporta|baja|genera)\b.*\b(excel|xlsx|hoja)\b/.test(norm)) {
      await exportAiArtifactExcel(artifact);
      const reply = `Listo, descargué el Excel 8.5×11 "${artifact.title}".`;
      setArtifactNotice(reply);
      await speakAssistantReply(reply, false);
      return true;
    }
    if (/\b(descarga|exporta|baja)\b.*\bcsv\b/.test(norm) && artifact.table) {
      exportAiArtifactCsv(artifact);
      const reply = `Listo, exporté la tabla a CSV.`;
      setArtifactNotice(reply);
      await speakAssistantReply(reply, false);
      return true;
    }
    if (/\b(descarga|exporta|baja)\b.*\b(backup|respaldo)\b/.test(norm) && onDownloadExcelBackup) {
      onDownloadExcelBackup();
      const reply = 'Descargando el respaldo Excel backup finca.xlsx.';
      setArtifactNotice(reply);
      await speakAssistantReply(reply, false);
      return true;
    }
    if (/\b(guarda|manda|envia|anota)\b.*\bbitacora\b/.test(norm)) {
      const ok = await saveArtifactToDailyLog(artifact);
      if (ok) {
        await speakAssistantReply('Guardado en la Bitácora Diaria.', false);
      }
      return true;
    }
    if (/\b(abre|ver|ir a)\b.*\b(consultas|analista|gemini)\b/.test(norm) && onOpenAiAnalyst) {
      onOpenAiAnalyst();
      return true;
    }
    return false;
  };

  const tryHandleReceiptVoiceFollowUp = async (rawSpeech: string): Promise<boolean> => {
    const current = postSaveReceiptRef.current;
    if (!current || draftRef.current) return false;
    const norm = String(rawSpeech || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    if (!norm || norm.split(/\s+/).length > 10) return false;

    if (/\b(no|cancelar|cerrar|listo|despues|mas tarde|nada|gracias|salir)\b/.test(norm) && !/\bpdf\b|\bexcel\b/.test(norm)) {
      resetSession();
      onClose();
      return true;
    }

    if (/\b(editar|abre|abrir|cambiar|plantilla|formato|personalizar|vista previa)\b/.test(norm)) {
      if (onOpenReceiptVoucher) {
        const voucherCopy = current.voucher;
        resetSession();
        onClose();
        onOpenReceiptVoucher(voucherCopy);
        return true;
      }
    }

    if (/\b(excel|xlsx|hoja)\b/.test(norm)) {
      const issued = await issueAndExportReceiptExcel(current.voucher, activeReceiptTemplate);
      if (issued) {
        setPostSaveReceipt((prev) =>
          prev
            ? {
                ...prev,
                voucher: {
                  ...prev.voucher,
                  id: issued.id,
                  receiptNumber: issued.receiptNumber,
                  issuedAt: issued.createdAt,
                },
              }
            : prev
        );
        onReceiptIssued?.(issued);
      }
      const codeMsg = issued ? ` con número único ${issued.receiptNumber}` : '';
      const reply = `Listo, descargué el recibo de pago en formato Excel 8.5×11${codeMsg}.`;
      setReceiptNotice(reply);
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: rawSpeech },
        { role: 'ai' as const, text: reply },
      ]);
      await speakAssistantReply(reply, false);
      return true;
    }

    if (
      /\b(pdf|imprimir|descarg|baja|constancia|recibo|comprobante|si|claro|dale|ok|esta bien|por favor|hazlo)\b/.test(
        norm
      )
    ) {
      const issued = await issueAndExportReceiptPdf(current.voucher, activeReceiptTemplate);
      if (issued) {
        setPostSaveReceipt((prev) =>
          prev
            ? {
                ...prev,
                voucher: {
                  ...prev.voucher,
                  id: issued.id,
                  receiptNumber: issued.receiptNumber,
                  issuedAt: issued.createdAt,
                },
              }
            : prev
        );
        onReceiptIssued?.(issued);
      }
      const codeMsg = issued ? ` con número único ${issued.receiptNumber}` : '';
      const reply = `Listo, descargué el recibo de pago en formato PDF 8.5×11 para imprimir${codeMsg}.`;
      setReceiptNotice(reply);
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: rawSpeech },
        { role: 'ai' as const, text: reply },
      ]);
      await speakAssistantReply(reply, false);
      return true;
    }

    return false;
  };

  const applyQueryResult = async (
    question: string,
    answerText: string,
    spokenSummary: string,
    matches: AiAssistantMatchItem[],
    generatedArtifact?: AiGeneratedArtifact | null,
    intent: 'consulta_datos' | 'generar_contenido' = 'consulta_datos'
  ) => {
    setDraft(null);
    setLastNavigationTarget(null);
    setArtifactNotice(null);
    setCopiedArtifact(false);
    setLastQueryResult({
      question,
      answerText,
      spokenSummary,
      matches,
      generatedArtifact: generatedArtifact || null,
      intent,
    });
    setTranscriptHistory((prev) => [
      ...prev,
      { role: 'user' as const, text: question },
      { role: 'ai' as const, text: answerText },
    ]);
    await speakAssistantReply(
      spokenSummary || answerText,
      interactiveModeRef.current
    );
  };

  const runVoiceDataQuery = async (params: {
    question?: string;
    audioBase64?: string;
    audioMimeType?: string;
    fallbackTranscript?: string;
  }) => {
    const res = await api.askFarmAi({
      question: params.question,
      audioBase64: params.audioBase64,
      audioMimeType: params.audioMimeType,
      fallbackTranscript: params.fallbackTranscript,
      activeFarmId: activeFarmIdRef.current || null,
      mode: 'hybrid',
    });
    const art = res.assistantMessage.generatedArtifact || null;
    await applyQueryResult(
      res.transcript || params.question || params.fallbackTranscript || 'Consulta de gastos',
      res.assistantMessage.text,
      res.assistantMessage.spokenSummary || res.assistantMessage.text,
      Array.isArray(res.assistantMessage.matchingRecords)
        ? res.assistantMessage.matchingRecords
        : [],
      art,
      art ? 'generar_contenido' : 'consulta_datos'
    );
  };

  const sendAudioOrSpeechToAi = async (blob: Blob, fallbackTranscript: string) => {
    setProcessing(true);
    setError(null);
    const current = draftRef.current;
    try {
      let audioBase64: string | undefined;
      if (blob.size >= 100) {
        audioBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const res = String(reader.result || '');
            resolve(res.split(',')[1] || '');
          };
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }

      if (voiceModeRef.current === 'consultar') {
        await runVoiceDataQuery({
          question: !audioBase64 ? fallbackTranscript : undefined,
          audioBase64: audioBase64 || undefined,
          audioMimeType: blob.type || 'audio/webm',
          fallbackTranscript: fallbackTranscript || undefined,
        });
        return;
      }

      const res = await api.parseVoice({
        audioBase64: audioBase64 || undefined,
        audioMimeType: blob.type || 'audio/webm',
        transcriptText: !audioBase64 ? fallbackTranscript : undefined,
        fallbackTranscript: fallbackTranscript || undefined,
        currentDraft: current,
        askExpenseCategoryMode: askExpenseModeRef.current,
        activeFarmId: activeFarmIdRef.current || null,
        activeFarmName: activeFarmNameRef.current || null,
      });

      await applyAiResponse(res.transcript, res.parsed);
    } catch (err: any) {
      if (fallbackTranscript) {
        try {
          if (voiceModeRef.current === 'consultar') {
            await runVoiceDataQuery({ question: fallbackTranscript });
            return;
          }
          const retry = await api.parseVoice({
            transcriptText: fallbackTranscript,
            currentDraft: current,
            askExpenseCategoryMode: askExpenseModeRef.current,
            activeFarmId: activeFarmIdRef.current || null,
            activeFarmName: activeFarmNameRef.current || null,
          });
          await applyAiResponse(retry.transcript, retry.parsed);
          return;
        } catch (retryErr: any) {
          setError(
            retryErr?.message ||
              'Error al interpretar el dictado. Puedes editar o completar los campos manualmente.'
          );
          return;
        }
      }
      setError(
        err?.message ||
          'No se pudo interpretar el audio. Reintenta con el micrófono o escribe abajo.'
      );
    } finally {
      setProcessing(false);
      setLiveTranscript('');
    }
  };

  const tryResolvePendingStageReply = async (rawReply: string): Promise<boolean> => {
    const pending = pendingStageDupRef.current;
    if (!pending) return false;

    const norm = String(rawReply || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    if (!norm) return false;

    if (
      /\b(error|duplicad|cancel|descart|no guardar|no lo guard|no la guard|equivoc|olvid|dejalo)\b/.test(
        norm
      )
    ) {
      setPendingStageDup(null);
      const reply =
        'Entendido, cancelé el guardado para evitar un registro duplicado en esta etapa.';
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: rawReply },
        { role: 'ai' as const, text: reply },
      ]);
      await speakAssistantReply(reply, false);
      return true;
    }

    if (/\b(se repite|varias veces|repetible|mas de una vez|siempre se hace)\b/.test(norm)) {
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: rawReply },
        {
          role: 'ai' as const,
          text: `Aprendido: marcaré "${pending.rule?.label || 'esta labor'}" como repetible por etapa y guardaré el registro.`,
        },
      ]);
      await saveDraftRecord(pending.draft, {
        confirmDuplicate: true,
        learnRepeatable: true,
      });
      return true;
    }

    if (
      /\b(falto|falta|complement|adicional|extra|si|confirm|guarda|dale|compra|necesit|agrega)\b/.test(
        norm
      )
    ) {
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: rawReply },
        {
          role: 'ai' as const,
          text: 'Perfecto, lo guardaré como complemento válido en esta etapa.',
        },
      ]);
      await saveDraftRecord(pending.draft, {
        confirmDuplicate: true,
        learnRepeatable: false,
      });
      return true;
    }

    return false;
  };

  const handleParsedTextSubmit = async (msg: string) => {
    setProcessing(true);
    setError(null);
    try {
      if (await tryResolvePendingStageReply(msg)) {
        return;
      }
      if (await tryHandleReceiptVoiceFollowUp(msg)) {
        return;
      }
      if (await tryHandleArtifactVoiceFollowUp(msg)) {
        return;
      }
      if (voiceModeRef.current === 'consultar') {
        await runVoiceDataQuery({ question: msg });
        return;
      }
      const res = await api.parseVoice({
        transcriptText: msg,
        currentDraft: draftRef.current,
        askExpenseCategoryMode: askExpenseModeRef.current,
        activeFarmId: activeFarmIdRef.current || null,
        activeFarmName: activeFarmNameRef.current || null,
      });
      await applyAiResponse(res.transcript, res.parsed);
    } catch (err: any) {
      setError(err?.message || 'Error al interpretar el comando.');
    } finally {
      setProcessing(false);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    const msg = textInput.trim();
    setTextInput('');
    await handleParsedTextSubmit(msg);
  };

  const saveDraftRecord = async (
    targetDraft: VoiceParsedDraft,
    options?: { confirmDuplicate?: boolean; learnRepeatable?: boolean }
  ) => {
    setSaving(true);
    setError(null);

    try {
      if (targetDraft.intent === 'crear_finca') {
        const nombre = (targetDraft.fincaNombre || '').trim();
        const rawArea =
          Number(targetDraft.areaTotalTareas) || Number(targetDraft.areaTratada) || 0;
        const variedades =
          targetDraft.variedadesList && targetDraft.variedadesList.length > 0
            ? targetDraft.variedadesList.filter(Boolean)
            : targetDraft.variedad && targetDraft.variedad.trim()
            ? [targetDraft.variedad.trim()]
            : [];
        const etapa = (targetDraft.etapa || '').trim();
        const campoNombre = (targetDraft.campo || '').trim();

        const initialPlots: FarmPlot[] =
          Array.isArray(targetDraft.camposList) && targetDraft.camposList.length > 0
            ? targetDraft.camposList.map((c, idx) => ({
                id: `c-${Date.now()}-${idx}`,
                nombre: String(c.nombre || '').trim() || `Campo ${idx + 1}`,
                areaTareas: Number(c.areaTareas) || 0,
                variedad: c.variedad || variedades[0] || '',
                etapa: c.etapa || etapa,
              }))
            : campoNombre
            ? [
                {
                  id: `c-${Date.now()}`,
                  nombre: campoNombre,
                  areaTareas: rawArea,
                  variedad: variedades[0] || '',
                  etapa,
                },
              ]
            : [];

        const sumPlotsArea = initialPlots.reduce((acc, p) => acc + (Number(p.areaTareas) || 0), 0);
        const area = rawArea > 0 ? rawArea : sumPlotsArea;

        const created = await api.createFarm({
          nombre,
          propietario: targetDraft.propietario || '',
          encargado: targetDraft.encargado || '',
          direccion: targetDraft.direccion || '',
          telefono: targetDraft.telefono || '',
          areaTotalTareas: area,
          etapaActual: etapa,
          fechaSiembra: targetDraft.fechaSiembra || '',
          fechaEstCosecha: targetDraft.fechaEstCosecha || '',
          porcentajeEncargado: Number(targetDraft.porcentajeEncargado ?? 0),
          variedades,
          campos: initialPlots,
          notas:
            targetDraft.observaciones ||
            'Finca creada mediante asistente de voz.',
        });

        onSaved(created.farm.id);
        resetSession();
        onClose();
        return;
      }

      if (targetDraft.intent === 'modificar_registro') {
        const spec = targetDraft.modificationSpec;
        if (!spec || spec.status !== 'ready' || !spec.targetId) {
          setError('No hay una modificación confirmada lista para aplicar.');
          setSaving(false);
          return;
        }
        if (spec.targetType === 'expense') {
          await api.updateExpense(spec.targetId, spec.patch as Record<string, any>);
        } else if (spec.targetType === 'application') {
          await api.updateApplication(spec.targetId, spec.patch as Record<string, any>);
        } else if (spec.targetType === 'gasoil') {
          await api.updateGasoil(spec.targetId, spec.patch as Record<string, any>);
        } else if (spec.targetType === 'production') {
          await api.updateProduction(spec.targetId, spec.patch as Record<string, any>);
        } else if (spec.targetType === 'farm' || spec.targetType === 'farm_plot') {
          await api.updateFarm(spec.targetId, spec.patch as Record<string, any>);
        } else {
          setError('Tipo de registro no compatible para modificación por voz.');
          setSaving(false);
          return;
        }
        onSaved();
        resetSession();
        onClose();
        return;
      }

      if (targetDraft.intent === 'agregar_variedad') {
        const varNombre =
          (targetDraft.variedad && targetDraft.variedad.trim()) ||
          (targetDraft.variedadesList?.[0] || '').trim();
        const ciclo = Math.round(Number(targetDraft.cicloDias) || 0);
        await api.createVariety({
          nombre: varNombre,
          cicloDias: ciclo,
          notas: targetDraft.observaciones || '',
        });
        onSaved();
        resetSession();
        onClose();
        return;
      }

      const targetFarm =
        farms.find((f) => f.id === targetDraft.fincaId) ||
        farms.find(
          (f) =>
            f.nombre.trim() &&
            f.nombre.toLowerCase() === (targetDraft.fincaNombre || '').toLowerCase()
        ) ||
        (activeFarmIdRef.current
          ? farms.find((f) => f.id === activeFarmIdRef.current)
          : undefined) ||
        farms[0];

      if (!targetFarm) {
        setError(
          'No hay ninguna finca creada todavía. Crea una finca primero para guardar registros.'
        );
        setSaving(false);
        return;
      }

      if (targetDraft.intent === 'actualizar_finca') {
        const nextVariedades =
          targetDraft.variedadesList && targetDraft.variedadesList.length > 0
            ? Array.from(new Set([...targetFarm.variedades, ...targetDraft.variedadesList.filter(Boolean)]))
            : targetDraft.variedad && targetDraft.variedad.trim()
            ? Array.from(new Set([...targetFarm.variedades, targetDraft.variedad.trim()]))
            : targetFarm.variedades;
        const nextFechaSiembra = targetDraft.fechaSiembra || targetFarm.fechaSiembra;
        let nextFechaEstCosecha = targetDraft.fechaEstCosecha || targetFarm.fechaEstCosecha;
        if (!targetDraft.fechaEstCosecha && nextFechaSiembra) {
          const matchedVar = findVarietyInCatalog(nextVariedades, varietiesCatalog);
          const cycle =
            targetDraft.cicloDias && Number(targetDraft.cicloDias) > 0
              ? Number(targetDraft.cicloDias)
              : matchedVar?.cicloDias || 0;
          if (cycle > 0) {
            nextFechaEstCosecha =
              calculateEstimatedHarvestDate(nextFechaSiembra, cycle) || nextFechaEstCosecha;
          }
        }

        // Merge incoming camposList / single campo strictly INSIDE targetFarm.campos (never a new farm tab)
        const incomingPlots: FarmPlot[] =
          Array.isArray(targetDraft.camposList) && targetDraft.camposList.length > 0
            ? targetDraft.camposList.map((c, idx) => ({
                id: `c-${Date.now()}-${idx}`,
                nombre: String(c.nombre || '').trim() || `Campo ${targetFarm.campos.length + idx + 1}`,
                areaTareas: Number(c.areaTareas) || 0,
                variedad: c.variedad || nextVariedades[0] || '',
                etapa: c.etapa || targetDraft.etapa || targetFarm.etapaActual || '',
              }))
            : targetDraft.campo && targetDraft.campo.trim()
            ? [
                {
                  id: `c-${Date.now()}`,
                  nombre: targetDraft.campo.trim(),
                  areaTareas: Number(targetDraft.areaTotalTareas) || 0,
                  variedad: targetDraft.variedad || nextVariedades[0] || '',
                  etapa: targetDraft.etapa || targetFarm.etapaActual || '',
                },
              ]
            : [];

        const mergedCampos: FarmPlot[] = [...targetFarm.campos];
        for (const plot of incomingPlots) {
          const existingIdx = mergedCampos.findIndex(
            (c) => c.nombre.trim().toLowerCase() === plot.nombre.trim().toLowerCase()
          );
          if (existingIdx >= 0) {
            mergedCampos[existingIdx] = {
              ...mergedCampos[existingIdx],
              areaTareas:
                plot.areaTareas > 0
                  ? plot.areaTareas
                  : mergedCampos[existingIdx].areaTareas,
              variedad: plot.variedad || mergedCampos[existingIdx].variedad,
              etapa: plot.etapa || mergedCampos[existingIdx].etapa,
            };
          } else {
            mergedCampos.push(plot);
          }
        }

        const sumMergedCampos = mergedCampos.reduce(
          (acc, c) => acc + (Number(c.areaTareas) || 0),
          0
        );
        const nextAreaTotal =
          targetDraft.areaTotalTareas && Number(targetDraft.areaTotalTareas) > 0
            ? Math.max(Number(targetDraft.areaTotalTareas), sumMergedCampos)
            : incomingPlots.length > 0
            ? Math.max(Number(targetFarm.areaTotalTareas) || 0, sumMergedCampos)
            : targetFarm.areaTotalTareas;

        await api.updateFarm(targetFarm.id, {
          nombre:
            targetDraft.fincaNombre &&
            targetDraft.fincaNombre.trim() &&
            targetDraft.fincaNombre.trim() !== 'Campo actual' &&
            targetDraft.fincaNombre.trim() !== 'Finca actual'
              ? targetDraft.fincaNombre.trim()
              : targetFarm.nombre,
          areaTotalTareas: nextAreaTotal,
          campos: mergedCampos,
          encargado: targetDraft.encargado || targetFarm.encargado,
          etapaActual: targetDraft.etapa || targetFarm.etapaActual,
          variedades: nextVariedades,
          fechaSiembra: nextFechaSiembra,
          fechaEstCosecha: nextFechaEstCosecha,
          porcentajeEncargado:
            targetDraft.porcentajeEncargado !== undefined &&
            targetDraft.porcentajeEncargado !== null
              ? Number(targetDraft.porcentajeEncargado)
              : targetFarm.porcentajeEncargado,
        });
        onSaved();
        resetSession();
        onClose();
        return;
      }

      // If this open tab currently had 0 tareas and user explicitly told the assistant its area, persist it too
      if (
        targetFarm.areaTotalTareas === 0 &&
        targetDraft.areaTotalTareas &&
        Number(targetDraft.areaTotalTareas) > 0
      ) {
        await api.updateFarm(targetFarm.id, {
          areaTotalTareas: Number(targetDraft.areaTotalTareas),
        });
      }

      if (targetDraft.intent === 'aplicacion') {
        const cant = Number(targetDraft.cantidadProducto) || 0;
        const pUnit = Number(targetDraft.precioUnitarioProducto) || 0;
        const area = Number(targetDraft.areaTratada) || 0;
        const tarifa = Number(targetDraft.tarifaServicioPorTarea) || 0;
        const costoServ =
          targetDraft.costoServicioTotal !== null && targetDraft.costoServicioTotal > 0
            ? targetDraft.costoServicioTotal
            : area * tarifa;

        await api.createApplication({
          fecha: targetDraft.fecha,
          fincaId: targetFarm.id,
          campo: targetDraft.campo || targetFarm.campos[0]?.nombre || '',
          etapa: targetDraft.etapa || targetFarm.etapaActual,
          variedad: targetDraft.variedad || targetFarm.variedades[0] || '',
          productoComercial: targetDraft.productoComercial || 'Insumo agrícola',
          categoriaProducto: targetDraft.categoriaProducto || 'Agroquímicos',
          cantidadProducto: cant,
          unidadProducto: targetDraft.unidadProducto || 'funda',
          precioUnitarioProducto: pUnit,
          costoProducto: cant * pUnit,
          areaTratada: area,
          equipoUtilizado: targetDraft.equipo || '',
          tarifaServicioPorTarea: tarifa,
          costoServicio: costoServ,
          actividad: targetDraft.actividad || targetDraft.categoriaProducto || '',
          observaciones:
            targetDraft.observaciones ||
            `Registrado por voz: ${targetDraft.summaryText}`,
          sourceMethod: 'voz',
          confirmDuplicate: Boolean(options?.confirmDuplicate),
          learnRepeatable: Boolean(options?.learnRepeatable),
          stageRuleId: pendingStageDupRef.current?.rule?.id,
          stageRuleLabel: pendingStageDupRef.current?.rule?.label,
        });
      } else if (targetDraft.intent === 'gasoil') {
        const gal = Number(targetDraft.galonesConsumidos) || 0;
        const pGal = Number(targetDraft.precioPorGalon) || 0;
        await api.createGasoil({
          fecha: targetDraft.fecha,
          fincaId: targetFarm.id,
          campo: targetDraft.campo || targetFarm.campos[0]?.nombre || '',
          etapa: targetDraft.etapa || targetFarm.etapaActual,
          equipo: targetDraft.equipo || 'Bomba de riego / Tractor',
          horometroInicial: Number(targetDraft.horometroInicial) || 0,
          horometroFinal: Number(targetDraft.horometroFinal) || 0,
          galonesConsumidos: gal,
          precioPorGalon: pGal,
          areaTareas:
            Number(targetDraft.areaTratada) ||
            resolveFarmPlotMatch(targetFarm, targetDraft.campo).area,
          actividad: targetDraft.actividad || targetDraft.descripcion || 'Operación con combustible',
          observaciones: targetDraft.observaciones || 'Registrado por voz',
          sourceMethod: 'voz',
        });
      } else if (targetDraft.intent === 'produccion') {
        const qq = Number(targetDraft.quintalesProducidos) || 0;
        const pQq = Number(targetDraft.precioPorQuintal) || 0;
        await api.createProduction({
          fincaId: targetFarm.id,
          campo: targetDraft.campo || targetFarm.campos[0]?.nombre || '',
          etapa: targetDraft.etapa || targetFarm.etapaActual,
          variedad: targetDraft.variedad || targetFarm.variedades[0] || '',
          fechaCosecha: targetDraft.fecha,
          areaCosechada:
            Number(targetDraft.areaTratada) ||
            resolveFarmPlotMatch(targetFarm, targetDraft.campo).area,
          quintalesProducidos: qq,
          precioPorQuintal: pQq,
          ingresoBruto: qq * pQq,
          entregasFactoria: qq,
          montoRecuperado: 0,
          observaciones: targetDraft.observaciones || 'Registrado por voz',
        });
      } else if (targetDraft.intent === 'adelanto') {
        await api.createSettlementItem({
          fecha: targetDraft.fecha,
          fincaId: targetFarm.id,
          etapa: targetDraft.etapa || targetFarm.etapaActual,
          tipo: 'avance',
          descripcion:
            targetDraft.descripcion ||
            (targetFarm.encargado ? `Adelanto a ${targetFarm.encargado}` : 'Adelanto'),
          monto: Number(targetDraft.precioUnitarioProducto) || 0,
          observaciones: 'Registrado por voz',
        });
      } else if (targetDraft.intent === 'multi_gasto') {
        const items = Array.isArray(targetDraft.multiItems) ? targetDraft.multiItems : [];
        if (items.length === 0) {
          setError('No hay gastos en la lista para guardar.');
          setSaving(false);
          return;
        }
        const batchPayload = items.map((item) => {
          const tName = (item.fincaNombre || '').trim().toLowerCase();
          const itemFarm =
            farms.find((f) => f.id === item.fincaId) ||
            farms.find((f) => {
              const fn = f.nombre.trim().toLowerCase();
              return (
                Boolean(fn && tName) &&
                (fn === tName || fn.includes(tName) || tName.includes(fn))
              );
            }) ||
            targetFarm;
          const cant = Number(item.cantidadProducto) > 0 ? Number(item.cantidadProducto) : 1;
          const pUnit =
            item.precioUnitarioProducto !== null &&
            item.precioUnitarioProducto !== undefined &&
            Number(item.precioUnitarioProducto) >= 0
              ? Number(item.precioUnitarioProducto)
              : 0;
          return {
            fecha: item.fecha || targetDraft.fecha,
            fincaId: itemFarm.id,
            campo: item.campo || '',
            etapa: item.etapa || itemFarm.etapaActual || '',
            variedad: itemFarm.variedades[0] || '',
            actividad: item.actividad || item.categoriaGasto || 'Otros gastos',
            categoria: item.categoriaGasto || 'Otros gastos',
            descripcion: item.descripcion || item.actividad || 'Gasto operativo',
            proveedor: '',
            cantidad: cant,
            unidad: item.unidadProducto || 'unidad',
            precioUnitario: pUnit,
            importe: Math.round(cant * pUnit * 100) / 100,
            observaciones: item.observaciones || 'Registrado por voz en lote',
            sourceMethod: 'voz' as const,
          };
        });
        await api.createExpensesBatch(batchPayload);
      } else {
        const cant = Number(targetDraft.cantidadProducto) || 1;
        const pUnit = Number(targetDraft.precioUnitarioProducto) || 0;
        await api.createExpense({
          fecha: targetDraft.fecha,
          fincaId: targetFarm.id,
          campo: targetDraft.campo || '',
          etapa: targetDraft.etapa || targetFarm.etapaActual,
          variedad: targetDraft.variedad || '',
          actividad:
            targetDraft.actividad || targetDraft.categoriaGasto || 'Otros gastos',
          categoria: targetDraft.categoriaGasto || 'Otros gastos',
          descripcion:
            targetDraft.descripcion ||
            targetDraft.productoComercial ||
            'Gasto operativo',
          proveedor: targetDraft.proveedor || '',
          cantidad: cant,
          unidad: targetDraft.unidadProducto || 'unidad',
          precioUnitario: pUnit,
          importe: cant * pUnit,
          observaciones: targetDraft.observaciones || 'Registrado por voz',
          sourceMethod: 'voz',
          confirmDuplicate: Boolean(options?.confirmDuplicate),
          learnRepeatable: Boolean(options?.learnRepeatable),
          stageRuleId: pendingStageDupRef.current?.rule?.id,
          stageRuleLabel: pendingStageDupRef.current?.rule?.label,
        });
      }

      setPendingStageDup(null);
      onSaved();

      const shouldOfferReceipt =
        targetDraft.intent === 'gasto' ||
        targetDraft.intent === 'aplicacion' ||
        targetDraft.intent === 'multi_gasto' ||
        Boolean(targetDraft.quiereRecibo);

      if (shouldOfferReceipt) {
        const voucher = buildVoucherFromVoiceDraft(targetDraft, farms);
        setDraft(null);
        setLastQueryResult(null);
        setLastNavigationTarget(null);
        setRecentBatchTempIds([]);
        setExpandedMultiIdx(null);
        setReceiptNotice(null);
        setPostSaveReceipt({
          voucher,
          title: `Constancia de Pago · ${voucher.modalidadAplicacion}`,
        });
        const prompt =
          'Registro guardado. ¿Deseas descargar el recibo de pago en formato PDF 8.5×11 para imprimir o en Excel?';
        setTranscriptHistory((prev) => [
          ...prev,
          { role: 'ai' as const, text: prompt },
        ]);
        void speakAssistantReply(prompt, interactiveModeRef.current);
        return;
      }

      resetSession();
      onClose();
    } catch (err: any) {
      if (err?.duplicate && err?.duplicateType === 'stage_once') {
        const promptMsg = String(err.message || '');
        setPendingStageDup({
          draft: targetDraft,
          rule: err.stageRule || null,
          questionPrompt: promptMsg,
          matches: Array.isArray(err.existingMatches) ? err.existingMatches : [],
        });
        setTranscriptHistory((prev) => [
          ...prev,
          { role: 'ai' as const, text: promptMsg },
        ]);
        void speakAssistantReply(promptMsg, interactiveModeRef.current);
      } else {
        setError(err?.message || 'Error al guardar el registro.');
      }
    } finally {
      setSaving(false);
    }
  };

  const applyAiResponse = async (transcript: string, parsed: VoiceParsedDraft) => {
    if (pendingStageDupRef.current && (await tryResolvePendingStageReply(transcript))) {
      return;
    }

    if (await tryHandleReceiptVoiceFollowUp(transcript)) {
      return;
    }

    if (await tryHandleArtifactVoiceFollowUp(transcript)) {
      return;
    }

    if (parsed.intent === 'generar_recibo') {
      const voucher = buildVoucherFromVoiceDraft(parsed, farms);
      const reply =
        parsed.followUpQuestion ||
        `Ya preparé la constancia de pago para ${voucher.proveedor} (${voucher.modalidadAplicacion}). ¿Deseas descargar el recibo en formato PDF para imprimir o en Excel?`;
      setDraft(null);
      setLastQueryResult(null);
      setLastNavigationTarget(null);
      setReceiptNotice(null);
      setPostSaveReceipt({
        voucher,
        title: `Constancia de Pago · ${voucher.modalidadAplicacion}`,
      });
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: transcript },
        { role: 'ai' as const, text: reply },
      ]);
      await speakAssistantReply(reply, interactiveModeRef.current);
      return;
    }

    // Handle direct voice data query or AI content generation detected automatically
    if (parsed.intent === 'consulta_datos' || parsed.intent === 'generar_contenido') {
      await applyQueryResult(
        transcript,
        parsed.queryAnswerText || parsed.summaryText || 'Consulta completada.',
        parsed.querySpokenText ||
          parsed.followUpQuestion ||
          parsed.queryAnswerText ||
          parsed.summaryText ||
          'Consulta completada.',
        Array.isArray(parsed.queryMatches) ? parsed.queryMatches : [],
        parsed.generatedArtifact || null,
        parsed.intent
      );
      return;
    }

    // Handle voice workspace navigation commands
    if (parsed.intent === 'cambiar_finca') {
      const targetName = (parsed.fincaNombre || '').trim().toLowerCase();
      const matchedIdx = farms.findIndex(
        (f) =>
          f.id === parsed.fincaId ||
          (targetName &&
            f.nombre.trim() &&
            (f.nombre.toLowerCase() === targetName ||
              f.nombre.toLowerCase().includes(targetName) ||
              targetName.includes(f.nombre.toLowerCase())))
      );
      const matchedFarm = matchedIdx >= 0 ? farms[matchedIdx] : undefined;

      if (matchedFarm) {
        onSwitchWorkspace?.({ mode: 'farm', fincaId: matchedFarm.id });
        const matchedDisplay = getFarmDisplayName(matchedFarm, matchedIdx);
        const reply = `Listo, abrí la pestaña de ${matchedDisplay}. Todo lo que dictes o registres ahora se guardará únicamente en esta finca.`;
        setDraft(null);
        setTranscriptHistory((prev) => [
          ...prev,
          { role: 'user' as const, text: transcript },
          { role: 'ai' as const, text: reply },
        ]);
        await speakAssistantReply(reply, interactiveModeRef.current);
        return;
      }

      const notFoundReply = parsed.fincaNombre
        ? `No encontré la finca "${parsed.fincaNombre}". ¿Deseas abrirla como finca nueva o elegir otra finca?`
        : '¿Cuál finca deseas abrir?';
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: transcript },
        { role: 'ai' as const, text: notFoundReply },
      ]);
      await speakAssistantReply(notFoundReply, interactiveModeRef.current);
      return;
    }

    if (parsed.intent === 'navegar_app') {
      const navTarget: VoiceNavigationTarget = parsed.navigationTarget || {
        menu: 'inicio',
        subTab: null,
        fincaId: parsed.fincaId || null,
        fincaNombre: parsed.fincaNombre || null,
        scopeMode: parsed.fincaId ? 'farm' : 'keep',
        label: parsed.summaryText || 'Inicio',
        closeVoiceModal: false,
      };
      onNavigateApp?.(navTarget);
      const reply = parsed.followUpQuestion || `Abriendo ${navTarget.label || 'la vista solicitada'}.`;
      setDraft(null);
      setLastQueryResult(null);
      setLastNavigationTarget(navTarget);
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: transcript },
        { role: 'ai' as const, text: reply },
      ]);
      if (navTarget.closeVoiceModal) {
        void speakAssistantReply(reply, false);
        onClose();
        return;
      }
      await speakAssistantReply(reply, interactiveModeRef.current);
      return;
    }

    if (parsed.intent === 'ver_resumen_general') {
      onSwitchWorkspace?.({ mode: 'general_all' });
      const reply =
        'Mostrando el Resumen general de todas las fincas con las inversiones, recuperación y resultados combinados.';
      setDraft(null);
      setLastQueryResult(null);
      setLastNavigationTarget({
        menu: 'inicio',
        scopeMode: 'general_all',
        label: 'Resumen general de todas las fincas',
      });
      setTranscriptHistory((prev) => [
        ...prev,
        { role: 'user' as const, text: transcript },
        { role: 'ai' as const, text: reply },
      ]);
      await speakAssistantReply(reply, interactiveModeRef.current);
      return;
    }

    setLastQueryResult(null);
    setLastNavigationTarget(null);

    // Enforce active farm isolation and per-tarea area lookup on client too
    const patchedParsed: VoiceParsedDraft = { ...parsed };
    const activeF = activeFarmIdRef.current
      ? farms.find((f) => f.id === activeFarmIdRef.current)
      : undefined;
    if (
      patchedParsed.intent !== 'crear_finca' &&
      !patchedParsed.fincaId &&
      !patchedParsed.fincaNombre &&
      activeF
    ) {
      patchedParsed.fincaId = activeF.id;
      patchedParsed.fincaNombre = activeF.nombre;
      patchedParsed.etapa = patchedParsed.etapa || activeF.etapaActual;
    }

    const resolvedFarmCtx =
      farms.find((f) => f.id === patchedParsed.fincaId) || activeF;
    if (resolvedFarmCtx) {
      const plotHit = resolveFarmPlotMatch(
        resolvedFarmCtx,
        patchedParsed.campo,
        transcript
      );
      if (plotHit.matchedCampo && !patchedParsed.campo) {
        patchedParsed.campo = plotHit.matchedCampo;
      }
      const targetArea =
        plotHit.area > 0 ? plotHit.area : resolveEffectiveFarmArea(resolvedFarmCtx);
      if (targetArea > 0) {
        if (
          patchedParsed.intent === 'gasto' &&
          patchedParsed.unidadProducto &&
          /\btareas?\b/i.test(patchedParsed.unidadProducto) &&
          (!patchedParsed.cantidadProducto || Number(patchedParsed.cantidadProducto) <= 0)
        ) {
          patchedParsed.cantidadProducto = targetArea;
        }
        if (
          (patchedParsed.intent === 'aplicacion' ||
            patchedParsed.intent === 'gasoil' ||
            patchedParsed.intent === 'produccion') &&
          (!patchedParsed.areaTratada || Number(patchedParsed.areaTratada) <= 0)
        ) {
          patchedParsed.areaTratada = targetArea;
        }
      }
    }

    // Normalize multi_gasto items against client farms and active tab
    if (patchedParsed.intent === 'multi_gasto') {
      const rawBatch = Array.isArray(patchedParsed.multiItems) ? patchedParsed.multiItems : [];
      patchedParsed.multiItems = rawBatch.map((item, idx) => {
        let itemFarm =
          farms.find((f) => f.id === item.fincaId) ||
          farms.find((f) => {
            const target = (item.fincaNombre || '').trim().toLowerCase();
            const fn = f.nombre.trim().toLowerCase();
            return target && fn && (fn === target || fn.includes(target) || target.includes(fn));
          }) ||
          resolvedFarmCtx ||
          activeF;
        let nextCampo = item.campo || null;
        let nextQty = item.cantidadProducto;
        if (itemFarm) {
          const hit = resolveFarmPlotMatch(
            itemFarm,
            item.campo,
            `${item.descripcion} ${item.actividad || ''} ${transcript}`
          );
          if (hit.matchedCampo && !nextCampo) nextCampo = hit.matchedCampo;
          const area = hit.area > 0 ? hit.area : resolveEffectiveFarmArea(itemFarm);
          if (
            area > 0 &&
            item.unidadProducto &&
            /\btareas?\b/i.test(item.unidadProducto) &&
            (!nextQty || Number(nextQty) <= 0)
          ) {
            nextQty = area;
          }
        }
        return {
          ...item,
          tempId: item.tempId || `mg-${idx + 1}`,
          fincaId: itemFarm?.id || item.fincaId || null,
          fincaNombre: itemFarm?.nombre || item.fincaNombre || null,
          campo: nextCampo,
          etapa: item.etapa || itemFarm?.etapaActual || null,
          fecha: item.fecha || patchedParsed.fecha || new Date().toISOString().slice(0, 10),
          cantidadProducto: nextQty && Number(nextQty) > 0 ? Number(nextQty) : 1,
          unidadProducto: item.unidadProducto || 'unidad',
        };
      });
    }

    const check = evaluateDraftCompleteness(patchedParsed);
    const filteredAiMissing = (patchedParsed.missingFields || []).filter((m) => {
      const lower = m.toLowerCase();
      if (patchedParsed.fincaId && (lower === 'finca' || lower === 'finca o campo')) return false;
      if (patchedParsed.cantidadProducto && patchedParsed.cantidadProducto > 0 && lower === 'cantidad de tareas') return false;
      if (
        patchedParsed.areaTratada &&
        patchedParsed.areaTratada > 0 &&
        (lower.includes('área tratada') || lower.includes('area tratada'))
      ) {
        return false;
      }
      return true;
    });
    const normalized: VoiceParsedDraft = {
      ...patchedParsed,
      missingFields:
        filteredAiMissing.length > 0 ? filteredAiMissing : check.missingFields,
      isComplete:
        check.isComplete &&
        (filteredAiMissing.length === 0 || !patchedParsed.needsCategoryChoice) &&
        (patchedParsed.isComplete || check.isComplete),
    };
    // Ensure client completeness overrides stale Finca missing state
    if (check.isComplete && !patchedParsed.needsCategoryChoice && filteredAiMissing.length === 0) {
      normalized.isComplete = true;
    }

    if (normalized.confirmSaveRequested && normalized.isComplete) {
      skipNextStopRef.current = true;
      stopSpeechOutput();
      stopRecordingHardware(true);
      setDraft(normalized);
      await saveDraftRecord(normalized);
      return;
    }

    if (normalized.intent === 'multi_gasto') {
      const prevDraftSnapshot = draftRef.current;
      const incomingItems = normalized.multiItems || [];
      if (!prevDraftSnapshot) {
        setRecentBatchTempIds(incomingItems.map((it) => it.tempId));
      } else if (prevDraftSnapshot.intent === 'gasto') {
        const prevDesc = String(
          prevDraftSnapshot.descripcion || prevDraftSnapshot.actividad || ''
        )
          .trim()
          .toLowerCase();
        const newOnes = incomingItems
          .filter((it, idx) => idx > 0 || it.descripcion.trim().toLowerCase() !== prevDesc)
          .map((it) => it.tempId);
        setRecentBatchTempIds(newOnes.length > 0 ? newOnes : incomingItems.map((it) => it.tempId));
      } else if (prevDraftSnapshot.intent === 'multi_gasto') {
        const prevIds = new Set((prevDraftSnapshot.multiItems || []).map((it) => it.tempId));
        const prevDescs = new Set(
          (prevDraftSnapshot.multiItems || []).map(
            (it) => `${it.descripcion.trim().toLowerCase()}::${it.fincaId || ''}`
          )
        );
        const addedIds = incomingItems
          .filter(
            (it) =>
              !prevIds.has(it.tempId) &&
              !prevDescs.has(`${it.descripcion.trim().toLowerCase()}::${it.fincaId || ''}`)
          )
          .map((it) => it.tempId);
        if (addedIds.length > 0) {
          setRecentBatchTempIds(addedIds);
        }
      }
      setExpandedMultiIdx(null);
    } else {
      setRecentBatchTempIds([]);
      setExpandedMultiIdx(null);
    }

    const aiReplyText = !normalized.isComplete
      ? normalized.followUpQuestion ||
        `¿Cuál es ${normalized.missingFields[0] || 'el dato faltante'}?`
      : normalized.followUpQuestion ||
        `${normalized.summaryText}. ¿Confirmas que guarde este registro?`;

    setTranscriptHistory((prev) => [
      ...prev,
      { role: 'user' as const, text: transcript },
      { role: 'ai' as const, text: aiReplyText },
    ]);
    setDraft(normalized);

    // Speak the follow-up question aloud and automatically listen for next answer in Interactive Mode
    await speakAssistantReply(
      aiReplyText,
      interactiveModeRef.current
    );
  };

  const handleConfirmSave = async () => {
    if (!draft) return;
    skipNextStopRef.current = true;
    stopSpeechOutput();
    stopRecordingHardware(true);
    await saveDraftRecord(draft);
  };

  const selectSuggestedCategory = async (category: ExpenseCategory) => {
    const current = draftRef.current;
    if (!current) return;
    skipNextStopRef.current = true;
    stopSpeechOutput();
    stopRecordingHardware(true);

    const updatedBase: VoiceParsedDraft = {
      ...current,
      categoriaGasto: category,
      needsCategoryChoice: false,
      suggestedCategories: [],
    };
    const check = evaluateDraftCompleteness(updatedBase);
    const cantVal = Number(updatedBase.cantidadProducto) || 1;
    const precioVal = Number(updatedBase.precioUnitarioProducto) || 0;
    const isPerTarea =
      Boolean(updatedBase.unidadProducto && /\btareas?\b/i.test(updatedBase.unidadProducto)) &&
      cantVal > 0 &&
      precioVal > 0;
    const nextAiReply = check.isComplete
      ? isPerTarea
        ? `Perfecto, lo coloqué en ${category} (${formatNumber(
            cantVal,
            cantVal % 1 === 0 ? 0 : 2
          )} tareas × ${formatCurrency(precioVal)} = ${formatCurrency(
            cantVal * precioVal
          )}). ¿Confirmas que guarde este gasto?`
        : `Perfecto, lo coloqué en ${category}. ¿Confirmas que guarde este gasto?`
      : `Perfecto, lo coloqué en ${category}. ¿Cuál es ${check.missingFields[0]}?`;

    const updatedDraft: VoiceParsedDraft = {
      ...updatedBase,
      missingFields: check.missingFields,
      isComplete: check.isComplete,
      followUpQuestion: nextAiReply,
    };

    setDraft(updatedDraft);
    setTranscriptHistory((prev) => [
      ...prev,
      { role: 'user' as const, text: `Renglón elegido: ${category}` },
      { role: 'ai' as const, text: nextAiReply },
    ]);

    await speakAssistantReply(nextAiReply, interactiveModeRef.current);
  };

  if (!isOpen) return null;

  const activeFarmObj = activeFarmId
    ? farms.find((f) => f.id === activeFarmId)
    : undefined;

  const prodCost =
    (Number(draft?.cantidadProducto) || 0) *
    (Number(draft?.precioUnitarioProducto) || 0);
  const gastoCant = Number(draft?.cantidadProducto) || 1;
  const gastoPrecio = Number(draft?.precioUnitarioProducto) || 0;
  const gastoTotal = gastoCant * gastoPrecio;
  const servCost =
    draft?.costoServicioTotal && draft.costoServicioTotal > 0
      ? draft.costoServicioTotal
      : (Number(draft?.areaTratada) || 0) *
        (Number(draft?.tarifaServicioPorTarea) || 0);

  const checklist = draft ? getChecklistForDraft(draft) : [];
  const activeQuestion =
    draft && !draft.isComplete
      ? draft.followUpQuestion ||
        (draft.missingFields[0] ? `Falta indicar: ${draft.missingFields[0]}` : null)
      : draft?.isComplete
      ? 'Datos completos. Di "Confirmar y guardar" o presiona el botón verde.'
      : null;

  const updateMultiItem = (
    idx: number,
    patch: Partial<VoiceBatchExpenseItem>
  ) => {
    setDraft((prev) => {
      if (!prev || prev.intent !== 'multi_gasto') return prev;
      const list = Array.isArray(prev.multiItems) ? [...prev.multiItems] : [];
      if (!list[idx]) return prev;
      list[idx] = { ...list[idx], ...patch };
      const merged: VoiceParsedDraft = { ...prev, multiItems: list };
      const check = evaluateDraftCompleteness(merged);
      return {
        ...merged,
        missingFields: check.missingFields,
        isComplete: check.isComplete,
      };
    });
  };

  const removeMultiItem = (idx: number) => {
    setDraft((prev) => {
      if (!prev || prev.intent !== 'multi_gasto') return prev;
      const list = (prev.multiItems || []).filter((_, i) => i !== idx);
      const merged: VoiceParsedDraft = { ...prev, multiItems: list };
      const check = evaluateDraftCompleteness(merged);
      return {
        ...merged,
        missingFields: check.missingFields,
        isComplete: check.isComplete,
      };
    });
  };

  const addEmptyMultiItem = () => {
    const newId = `mg-${Date.now()}`;
    const nextIdx = draftRef.current?.intent === 'multi_gasto'
      ? (draftRef.current.multiItems || []).length
      : 0;
    setDraft((prev) => {
      if (!prev || prev.intent !== 'multi_gasto') return prev;
      const existing = Array.isArray(prev.multiItems) ? prev.multiItems : [];
      const refItem = existing[existing.length - 1];
      const fallbackFarm =
        (refItem?.fincaId ? farms.find((f) => f.id === refItem.fincaId) : undefined) ||
        activeFarmObj ||
        farms[0];
      const newItem: VoiceBatchExpenseItem = {
        tempId: newId,
        fincaId: fallbackFarm?.id || refItem?.fincaId || null,
        fincaNombre: fallbackFarm?.nombre || refItem?.fincaNombre || null,
        campo: refItem?.campo || null,
        etapa: fallbackFarm?.etapaActual || refItem?.etapa || null,
        fecha: prev.fecha || new Date().toISOString().slice(0, 10),
        categoriaGasto: 'Otros gastos',
        actividad: '',
        descripcion: '',
        cantidadProducto: 1,
        unidadProducto: 'unidad',
        precioUnitarioProducto: null,
        observaciones: null,
      };
      const merged: VoiceParsedDraft = {
        ...prev,
        multiItems: [...existing, newItem],
      };
      const check = evaluateDraftCompleteness(merged);
      return {
        ...merged,
        missingFields: check.missingFields,
        isComplete: check.isComplete,
      };
    });
    setRecentBatchTempIds((prev) => [...prev, newId]);
    setExpandedMultiIdx(nextIdx);
  };

  const multiItemsList = draft?.intent === 'multi_gasto' ? draft.multiItems || [] : [];
  const multiBatchTotal = multiItemsList.reduce((acc, it) => {
    const qty = Number(it.cantidadProducto) > 0 ? Number(it.cantidadProducto) : 1;
    const price =
      it.precioUnitarioProducto !== null &&
      it.precioUnitarioProducto !== undefined &&
      Number(it.precioUnitarioProducto) > 0
        ? Number(it.precioUnitarioProducto)
        : 0;
    return acc + qty * price;
  }, 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-t-2xl sm:rounded-xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="bg-[#1F4E23] text-white px-4 sm:px-5 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Mic className="w-5 h-5 text-[#DCE6CA] shrink-0" />
            <div>
              <h2 className="text-sm sm:text-base font-bold leading-tight">
                Asistente Interactivo por Voz
              </h2>
              <p className="text-[11px] text-[#DCE6CA]">
                Habla naturalmente; el sistema te pregunta paso a paso lo que falte
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {/* Voice Reply (TTS) Toggle */}
            <button
              type="button"
              onClick={() => {
                if (voiceReplyEnabled) stopSpeechOutput();
                setVoiceReplyEnabled((v) => !v);
              }}
              title={voiceReplyEnabled ? 'Silenciar voz del asistente' : 'Activar voz del asistente'}
              className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                voiceReplyEnabled
                  ? 'bg-[#4E7428] text-white'
                  : 'bg-black/25 text-[#DCE6CA]'
              }`}
            >
              {voiceReplyEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {voiceReplyEnabled ? 'Voz Activa' : 'Silencio'}
              </span>
            </button>

            {/* Interactive Hands-Free Toggle */}
            <button
              type="button"
              onClick={() => {
                if (interactiveMode) {
                  pauseInteractiveConversation();
                } else {
                  setInteractiveMode(true);
                }
              }}
              title="Modo conversación continua manos libres"
              className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                interactiveMode
                  ? 'bg-emerald-700 text-white'
                  : 'bg-black/25 text-[#DCE6CA]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {interactiveMode ? 'Interactivo' : 'Manual'}
              </span>
            </button>

            {draft && (
              <button
                onClick={resetSession}
                title="Reiniciar conversación"
                className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => {
                skipNextStopRef.current = true;
                stopSpeechOutput();
                stopRecordingHardware(true);
                onClose();
              }}
              className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Pinned Always-Visible Microphone & Voice Status Bar (Visible immediately on mobile without scrolling) */}
        <div className="shrink-0 bg-[#EBF2DE] border-b border-[#B8CCA0] px-3 sm:px-5 py-2.5">
          <div className="flex items-center justify-between gap-2.5 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {!recording ? (
                <button
                  type="button"
                  disabled={processing || saving}
                  onClick={() => void startRecording()}
                  aria-label="Activar micrófono"
                  className="w-12 h-12 rounded-full bg-[#1F4E23] hover:bg-[#2B632F] text-white flex items-center justify-center shadow-md active:scale-95 transition-transform cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {processing ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Mic className="w-6 h-6" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  aria-label="Detener micrófono y enviar"
                  className="relative w-12 h-12 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-md cursor-pointer shrink-0 ring-4 ring-red-200 animate-pulse"
                >
                  <Square className="w-5 h-5 fill-current" />
                </button>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-xs font-extrabold leading-tight ${
                      recording
                        ? 'text-red-700'
                        : processing
                        ? 'text-[#1F4E23]'
                        : speaking
                        ? 'text-[#4E7428]'
                        : 'text-[#1F4E23]'
                    }`}
                  >
                    {recording
                      ? `Micrófono activo · ${recordingSec}s`
                      : processing
                      ? 'Interpretando tu dictado...'
                      : speaking
                      ? 'Asistente hablando...'
                      : 'Micrófono en pausa'}
                  </span>

                  {recording && (
                    <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
                      {[0.45, 0.8, 1, 0.8, 0.45].map((scale, idx) => (
                        <span
                          key={idx}
                          className="w-1 rounded-full bg-[#4E7428] transition-all duration-75"
                          style={{
                            height: `${Math.max(4, Math.round((audioLevel / 100) * 14 * scale))}px`,
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-[#334155] leading-snug line-clamp-2 mt-0.5">
                  {recording && liveTranscript
                    ? `“${liveTranscript}”`
                    : recording && voiceDetected
                    ? voiceMode === 'consultar'
                      ? 'Voz detectada · Procesará tu consulta en cuanto termines de hablar.'
                      : 'Voz detectada · Se procesará automáticamente al terminar de hablar.'
                    : recording
                    ? voiceMode === 'consultar'
                      ? 'Escuchando... pregunta por compras o gastos de cualquier finca.'
                      : draft?.intent === 'multi_gasto' && draft.isComplete
                      ? 'Di «Sí, guardar» o «Autorizo» para ingresarlos, o dicta más gastos/correcciones.'
                      : interactiveMode
                      ? 'Escuchando... dicta uno o varios gastos y detente al terminar.'
                      : 'Habla y toca el botón rojo para enviar.'
                    : processing
                    ? voiceMode === 'consultar'
                      ? 'Buscando gastos y fechas en tus fincas...'
                      : 'Preparando resumen de gastos para validar...'
                    : speaking
                    ? 'Escucha la respuesta o toca Saltar.'
                    : draft?.intent === 'multi_gasto' && draft.isComplete
                    ? 'Revisa el resumen abajo y toca el micrófono para autorizar por voz.'
                    : voiceMode === 'consultar'
                    ? 'Toca el micrófono para preguntar por compras o gastos de cualquier finca.'
                    : 'Toca el botón verde del micrófono para hablar.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {recording && interactiveMode && (
                <button
                  type="button"
                  onClick={pauseInteractiveConversation}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B8CCA0] bg-white text-[11px] font-bold text-[#1F4E23] flex items-center gap-1 cursor-pointer"
                >
                  <PauseCircle className="w-3.5 h-3.5 text-[#4E7428]" />
                  <span>Pausar</span>
                </button>
              )}
              {!recording && !processing && (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#1F4E23] text-white text-[11px] font-bold cursor-pointer"
                >
                  Hablar
                </button>
              )}
              {speaking && (
                <button
                  type="button"
                  onClick={stopSpeechOutput}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B8CCA0] bg-white text-[11px] font-bold text-[#1F4E23] cursor-pointer"
                >
                  Saltar
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3.5 sm:p-5 space-y-3">
          {/* Voice Mode Switcher (Registrar vs Consultar Datos) */}
          <div className="bg-white border border-[#C6D4B0] rounded-xl p-2 text-[11px]">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setVoiceMode('registrar');
                  setError(null);
                }}
                className={`min-h-[40px] px-2.5 py-1.5 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                  voiceMode === 'registrar'
                    ? 'bg-[#1F4E23] text-white border-[#1F4E23]'
                    : 'bg-[#F4F8EC] text-[#1F4E23] border-[#D4DFC1] hover:bg-[#EBF2DE]'
                }`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Registrar / Dictar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoiceMode('consultar');
                  setError(null);
                }}
                className={`min-h-[40px] px-2.5 py-1.5 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 border cursor-pointer transition-colors ${
                  voiceMode === 'consultar'
                    ? 'bg-[#1F4E23] text-white border-[#1F4E23]'
                    : 'bg-[#F4F8EC] text-[#1F4E23] border-[#D4DFC1] hover:bg-[#EBF2DE]'
                }`}
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Consultar Datos</span>
              </button>
            </div>
          </div>

          {/* Active Farm Tab & Expense Prompt Mode Strip */}
          <div className="bg-[#F2F6EA] border border-[#D4DFC1] rounded-lg px-3 py-2 space-y-1.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[#475569]">Pestaña abierta:</span>
              {activeFarmName ? (
                <span className="px-2 py-0.5 rounded bg-[#1F4E23] text-white font-bold">
                  {activeFarmName}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-[#DCE6CA] text-[#1F4E23] font-semibold">
                  Resumen general de todas las fincas
                </span>
              )}
              {activeFarmObj && (() => {
                const effArea = resolveEffectiveFarmArea(activeFarmObj);
                return (
                  <span
                    className={`px-2 py-0.5 rounded font-bold border tabular-nums ${
                      effArea > 0
                        ? 'bg-white border-[#B8CCA0] text-[#1F4E23]'
                        : 'bg-amber-50 border-amber-300 text-amber-800'
                    }`}
                  >
                    {formatNumber(effArea, effArea % 1 === 0 ? 0 : 2)} ta
                  </span>
                );
              })()}
            </div>

            {voiceMode === 'registrar' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#1F4E23]">
                  Renglón en gastos individuales:
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAskExpenseMode('smart')}
                    className={`px-2.5 py-1 rounded-md font-semibold border cursor-pointer transition-colors ${
                      askExpenseMode === 'smart'
                        ? 'bg-[#1F4E23] text-white border-[#1F4E23]'
                        : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#EBF2DE]'
                    }`}
                  >
                    Inteligente
                  </button>
                  <button
                    type="button"
                    onClick={() => setAskExpenseMode('always')}
                    className={`px-2.5 py-1 rounded-md font-semibold border cursor-pointer transition-colors ${
                      askExpenseMode === 'always'
                        ? 'bg-[#1F4E23] text-white border-[#1F4E23]'
                        : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#EBF2DE]'
                    }`}
                  >
                    Preguntar siempre
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Guidance helper when fresh */}
          {transcriptHistory.length === 0 && !draft && !lastQueryResult && !lastNavigationTarget && !postSaveReceipt && (
            <div className="bg-[#EBF2DE] border border-[#C9D8B0] rounded-lg p-3.5 text-xs text-[#2F3E33] space-y-2">
              {voiceMode === 'consultar' ? (
                <>
                  <p className="font-semibold text-[#1F4E23]">
                    Pregunta por voz sobre fechas, siembra, gastos o porcentajes del costo:
                  </p>
                  <div className="space-y-1">
                    <p className="italic">
                      • “¿Cuál fue la fecha en que se hizo la compra de la semilla de {farms[0] ? getFarmDisplayName(farms[0], 0) : 'Las Gordas'}?”
                    </p>
                    <p className="italic">
                      • “¿Cuál fue la fecha en la que se sembró el campo de la 30?”
                    </p>
                    <p className="italic">
                      • “¿Qué me representa ahora mismo la semilla en porcentaje del costo general de producción?”
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-[#1F4E23]">
                      Registra gastos, navega por toda la app, consulta datos o pide cambios por voz:
                    </p>
                    <button
                      type="button"
                      onClick={createEmptyFarmDraft}
                      className="px-2.5 py-1 rounded bg-[#4E7428] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      + Abrir Finca Guiado
                    </button>
                  </div>
                  <div className="space-y-1">
                    <p className="italic">
                      • “Ingrésame un gasto en {farms[0] ? getFarmDisplayName(farms[0], 0) : 'Las Gordas'} de control de ratas, otro de caracoles y otro de nivelación con buey”
                    </p>
                    <p className="italic">
                      • “¿Qué me representa la semilla en porcentaje del costo general de producción?” · “¿Cuándo se sembró el campo de la 30?”
                    </p>
                    <p className="italic">
                      • “Genérame un plan de fertilización para {farms[0] ? getFarmDisplayName(farms[0], 0) : 'Las Gordas'}” · “Genera una tabla comparativa de costos por finca”
                    </p>
                    <p className="italic">
                      • “Llévame a Gasoil en {farms[0] ? getFarmDisplayName(farms[0], 0) : 'Las Gordas'}” · “Cambia el precio de la semilla a 3,200 pesos”
                    </p>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Voice Navigation Confirmation Banner */}
          {lastNavigationTarget && !draft && !lastQueryResult && (
            <div className="bg-white border border-[#8BAE5C] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#EBF2DE] text-[#1F4E23] flex items-center justify-center shrink-0">
                  <Navigation className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider font-extrabold text-[#4E7428]">
                    Navegación aplicada en pantalla
                  </p>
                  <p className="text-xs sm:text-sm font-bold text-[#1F4E23] truncate">
                    {lastNavigationTarget.label || lastNavigationTarget.menu}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  skipNextStopRef.current = true;
                  stopSpeechOutput();
                  stopRecordingHardware(true);
                  onClose();
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <span>Ver pantalla</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Post-Save / Voice Generated Payment Receipt Voucher Card (8.5x11) */}
          {postSaveReceipt && !draft && (
            <div className="bg-white border border-[#0A3D1F]/30 rounded-xl overflow-hidden shadow-xs">
              <div className="bg-[#0A3D1F] text-white px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold">
                <span className="flex items-center gap-1.5 min-w-0">
                  <Printer className="w-3.5 h-3.5 shrink-0 text-[#DCF0DF]" />
                  <span className="truncate">{postSaveReceipt.title}</span>
                </span>
                <span className="text-[10px] font-semibold bg-white/15 px-2 py-0.5 rounded truncate max-w-[160px]">
                  {activeReceiptTemplate.name}
                </span>
              </div>

              <div className="p-3.5 space-y-3 text-xs">
                <div className="bg-[#F1F3F5] border border-[#CBD5E1] rounded-lg p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-[#0F172A]">
                  {postSaveReceipt.voucher.receiptNumber && (
                    <div className="sm:col-span-2 text-[#0A3D1F] font-extrabold">
                      No. Recibo Único: {postSaveReceipt.voucher.receiptNumber}
                    </div>
                  )}
                  <div>
                    <span className="font-bold">Proveedor:</span>{' '}
                    {postSaveReceipt.voucher.proveedor}
                  </div>
                  <div>
                    <span className="font-bold">Fecha de Registro:</span>{' '}
                    {formatReceiptDateDDMMYYYY(postSaveReceipt.voucher.fecha)}
                  </div>
                  <div>
                    <span className="font-bold">Fincas / Destinos:</span>{' '}
                    {postSaveReceipt.voucher.fincasLabel}
                  </div>
                  <div>
                    <span className="font-bold">Modalidad:</span>{' '}
                    {postSaveReceipt.voucher.modalidadAplicacion}
                    {postSaveReceipt.voucher.tipoTerreno
                      ? ` · Terreno: ${postSaveReceipt.voucher.tipoTerreno}`
                      : ''}
                  </div>
                </div>

                <div className="border border-[#CBD5E1] rounded-lg overflow-hidden">
                  <table className="w-full text-[11px] text-left">
                    <thead className="bg-[#0A3D1F] text-white">
                      <tr>
                        <th className="px-2 py-1.5 font-bold">Ref.</th>
                        <th className="px-2 py-1.5 font-bold">Descripción</th>
                        <th className="px-2 py-1.5 font-bold text-right">Cant.</th>
                        <th className="px-2 py-1.5 font-bold text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {postSaveReceipt.voucher.items.map((item, idx) => (
                        <tr key={idx}>
                          <td className="px-2 py-1.5 tabular-nums font-semibold text-[#334155]">
                            {item.refNumber}
                          </td>
                          <td className="px-2 py-1.5 text-[#0F172A]">{item.description}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatNumber(item.quantity, item.quantity % 1 === 0 ? 0 : 2)}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums font-semibold">
                            {formatCurrency(item.total)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#DCF0DF] font-extrabold text-[#0F172A] border-t-2 border-b-2 border-[#0A3D1F]">
                        <td colSpan={3} className="px-2 py-1.5 text-center">
                          TOTAL A PAGAR (RD$)
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {formatCurrency(postSaveReceipt.voucher.totalAmount)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {receiptNotice && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-[11px] font-bold text-emerald-900 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{receiptNotice}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void issueAndExportReceiptPdf(
                        postSaveReceipt.voucher,
                        activeReceiptTemplate
                      ).then((issued) => {
                        if (issued) {
                          setPostSaveReceipt((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  voucher: {
                                    ...prev.voucher,
                                    id: issued.id,
                                    receiptNumber: issued.receiptNumber,
                                    issuedAt: issued.createdAt,
                                  },
                                }
                              : prev
                          );
                          onReceiptIssued?.(issued);
                        }
                        setReceiptNotice(
                          `PDF 8.5×11 descargado${
                            issued ? ` (${issued.receiptNumber})` : ''
                          } para imprimir y enviar al proveedor.`
                        );
                      });
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[#0A3D1F] hover:bg-[#14532D] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileDown className="w-4 h-4 shrink-0" />
                    <span>Descargar PDF (8.5×11)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void issueAndExportReceiptExcel(
                        postSaveReceipt.voucher,
                        activeReceiptTemplate
                      ).then((issued) => {
                        if (issued) {
                          setPostSaveReceipt((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  voucher: {
                                    ...prev.voucher,
                                    id: issued.id,
                                    receiptNumber: issued.receiptNumber,
                                    issuedAt: issued.createdAt,
                                  },
                                }
                              : prev
                          );
                          onReceiptIssued?.(issued);
                        }
                        setReceiptNotice(
                          `Excel (.xlsx 8.5×11) descargado${
                            issued ? ` (${issued.receiptNumber})` : ''
                          }.`
                        );
                      });
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[#1F6E38] hover:bg-[#18572C] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 shrink-0" />
                    <span>Descargar Excel (8.5×11)</span>
                  </button>

                  {onOpenReceiptVoucher && (
                    <button
                      type="button"
                      onClick={() => {
                        const voucherCopy = postSaveReceipt.voucher;
                        resetSession();
                        onClose();
                        onOpenReceiptVoucher(voucherCopy);
                      }}
                      className="min-h-[44px] px-3 py-2 rounded-lg bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] text-[#0F172A] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4 shrink-0 text-[#0A3D1F]" />
                      <span>Editar / Cambiar Plantilla</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      resetSession();
                      onClose();
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>Listo / Cerrar</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Voice Query Answer, Generated Artifact & Matching Records Card */}
          {lastQueryResult && !draft && (
            <div className="bg-white border border-[#8BAE5C] rounded-xl overflow-hidden shadow-xs">
              <div className="bg-[#1F4E23] text-white px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold">
                <span className="flex items-center gap-1.5 min-w-0">
                  {lastQueryResult.generatedArtifact ? (
                    <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#DCE6CA]" />
                  ) : (
                    <Search className="w-3.5 h-3.5 shrink-0 text-[#DCE6CA]" />
                  )}
                  <span className="truncate">
                    {lastQueryResult.generatedArtifact
                      ? lastQueryResult.generatedArtifact.title
                      : 'Resultado de consulta por finca'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  disabled={recording || processing}
                  className="px-2.5 py-1 rounded bg-[#4E7428] hover:bg-[#5E8A32] text-white text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {lastQueryResult.generatedArtifact ? 'Otro dictado' : 'Otra consulta'}
                </button>
              </div>
              <div className="p-3.5 space-y-3 text-xs">
                <div className="bg-[#F4F8EC] border border-[#D4DFC1] rounded-lg px-3 py-2.5 text-[#1F4E23] leading-relaxed whitespace-pre-line font-medium">
                  {lastQueryResult.answerText}
                </div>

                {artifactNotice && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-[11px] font-bold text-emerald-900 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{artifactNotice}</span>
                  </div>
                )}

                {lastQueryResult.generatedArtifact && (
                  <div className="border border-[#C6D4B0] rounded-xl overflow-hidden bg-[#FAFBF7]">
                    <div className="px-3 py-2 bg-[#EBF2DE] border-b border-[#C6D4B0] flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-extrabold text-[#114C20] truncate">
                          {lastQueryResult.generatedArtifact.title}
                        </div>
                        <div className="text-[10px] text-[#475569] truncate">
                          {lastQueryResult.generatedArtifact.farmName || 'Todas las fincas'}
                          {lastQueryResult.generatedArtifact.subtitle
                            ? ` · ${lastQueryResult.generatedArtifact.subtitle}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => exportAiArtifactPdf(lastQueryResult.generatedArtifact!)}
                          className="px-2.5 py-1 rounded bg-[#0A3D1F] hover:bg-[#14532D] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <FileDown className="w-3 h-3" />
                          PDF 8.5×11
                        </button>
                        <button
                          type="button"
                          onClick={() => void exportAiArtifactExcel(lastQueryResult.generatedArtifact!)}
                          className="px-2.5 py-1 rounded bg-[#1F6E38] hover:bg-[#18572C] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3 h-3" />
                          Excel 8.5×11
                        </button>
                        {lastQueryResult.generatedArtifact.table && (
                          <button
                            type="button"
                            onClick={() => exportAiArtifactCsv(lastQueryResult.generatedArtifact!)}
                            className="px-2.5 py-1 rounded bg-white border border-[#C6D4B0] text-[#114C20] hover:bg-[#F5F8F1] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3 h-3" />
                            CSV
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                formatAiArtifactPlainText(lastQueryResult.generatedArtifact!)
                              );
                              setCopiedArtifact(true);
                              setTimeout(() => setCopiedArtifact(false), 1800);
                            } catch {
                              // ignore
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-white border border-[#C6D4B0] text-[#334155] hover:bg-[#F5F8F1] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          {copiedArtifact ? (
                            <Check className="w-3 h-3 text-[#54AB2E]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedArtifact ? 'Copiado' : 'Copiar'}
                        </button>
                        <button
                          type="button"
                          disabled={savingArtifactLog}
                          onClick={() => void saveArtifactToDailyLog(lastQueryResult.generatedArtifact!)}
                          className="px-2.5 py-1 rounded bg-white border border-[#C6D4B0] text-[#114C20] hover:bg-[#F5F8F1] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <BookMarked className="w-3 h-3" />
                          {savingArtifactLog ? 'Guardando...' : 'Bitácora'}
                        </button>
                        {lastQueryResult.generatedArtifact.suggestedAction === 'download_pdf' &&
                          onDownloadFullPdf && (
                            <button
                              type="button"
                              onClick={onDownloadFullPdf}
                              className="px-2.5 py-1 rounded bg-[#54AB2E] hover:bg-[#449123] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <FileText className="w-3 h-3" />
                              Centro PDF
                            </button>
                          )}
                        {lastQueryResult.generatedArtifact.suggestedAction === 'download_excel' &&
                          onDownloadExcelBackup && (
                            <button
                              type="button"
                              onClick={onDownloadExcelBackup}
                              className="px-2.5 py-1 rounded bg-[#54AB2E] hover:bg-[#449123] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3 h-3" />
                              backup finca.xlsx
                            </button>
                          )}
                        {onOpenAiAnalyst && (
                          <button
                            type="button"
                            onClick={() => onOpenAiAnalyst()}
                            className="px-2.5 py-1 rounded bg-white border border-[#C6D4B0] text-[#114C20] hover:bg-[#F5F8F1] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            Consultas IA
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="p-3 space-y-2.5 max-h-72 overflow-y-auto">
                      {lastQueryResult.generatedArtifact.sections.map((sec, sIdx) => (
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

                      {lastQueryResult.generatedArtifact.table &&
                        lastQueryResult.generatedArtifact.table.rows.length > 0 && (
                          <div className="overflow-x-auto border border-[#DCE6D0] rounded-lg bg-white">
                            <table className="w-full text-[11px] text-left">
                              <thead className="bg-[#F4F8EC] text-[#114C20] border-b border-[#DCE6D0]">
                                <tr>
                                  {lastQueryResult.generatedArtifact.table.headers.map((h, hIdx) => (
                                    <th key={hIdx} className="px-2.5 py-1.5 font-bold whitespace-nowrap">
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#EEF3E4]">
                                {lastQueryResult.generatedArtifact.table.rows.map((row, rIdx) => (
                                  <tr key={rIdx}>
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

                {lastQueryResult.matches.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
                      <span>
                        Registros encontrados ({lastQueryResult.matches.length})
                      </span>
                      <span className="tabular-nums text-[#1F4E23]">
                        Total:{' '}
                        {formatCurrency(
                          lastQueryResult.matches.reduce(
                            (acc, m) => acc + (Number(m.monto) || 0),
                            0
                          )
                        )}
                      </span>
                    </div>

                    <div className="border border-[#E2E8F0] rounded-lg overflow-hidden">
                      <div className="hidden sm:grid grid-cols-12 gap-2 bg-[#F8FAFC] border-b border-[#E2E8F0] px-2.5 py-1.5 text-[10px] uppercase tracking-wide font-bold text-[#64748B]">
                        <span className="col-span-2">Fecha</span>
                        <span className="col-span-3">Finca / Campo</span>
                        <span className="col-span-3">Concepto</span>
                        <span className="col-span-2 text-right">Cantidad</span>
                        <span className="col-span-2 text-right">Monto</span>
                      </div>
                      <div className="divide-y divide-[#F1F5F9] max-h-56 overflow-y-auto">
                        {lastQueryResult.matches.map((m, idx) => (
                          <div
                            key={`${m.fecha}-${m.concepto}-${idx}`}
                            className="px-2.5 py-2 text-[11px] grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-2 items-center"
                          >
                            <span className="sm:col-span-2 font-semibold text-[#334155] tabular-nums">
                              {formatDateDisplay(m.fecha)}
                            </span>
                            <span className="sm:col-span-3 text-[#1F4E23] font-semibold truncate">
                              {m.fincaNombre}
                              {m.campo ? ` · ${m.campo}` : ''}
                            </span>
                            <span className="sm:col-span-3 text-[#334155] truncate">
                              {m.concepto}
                            </span>
                            <span className="sm:col-span-2 sm:text-right text-[#475569] tabular-nums">
                              {m.cantidad}
                            </span>
                            <span className="sm:col-span-2 sm:text-right font-bold text-[#1F4E23] tabular-nums">
                              {formatCurrency(Number(m.monto) || 0)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Active Question Prompt Spotlight */}
          {activeQuestion && (
            <div
              className={`rounded-xl p-3 border text-xs flex items-center justify-between gap-3 ${
                draft?.isComplete
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-[#EBF2DE] border-[#8BAE5C] text-[#1F4E23]'
              }`}
            >
              <div className="space-y-0.5">
                <span className="text-[10px] uppercase tracking-wider font-bold opacity-80 block">
                  {speaking
                    ? 'Asistente preguntando en voz alta...'
                    : draft?.isComplete
                    ? 'Registro completo'
                    : 'Pregunta actual del asistente'}
                </span>
                <p className="text-sm font-bold leading-snug">{activeQuestion}</p>
              </div>
              {speaking && (
                <button
                  type="button"
                  onClick={stopSpeechOutput}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-[#B8CCA0] text-[#1F4E23] text-[11px] font-semibold shrink-0 cursor-pointer"
                >
                  Saltar voz
                </button>
              )}
            </div>
          )}

          {/* Checklist of required fields */}
          {draft && checklist.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {checklist.map((item) => (
                <span
                  key={item.label}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                    item.done
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-amber-50 border-amber-300 text-amber-900'
                  }`}
                >
                  {item.done ? (
                    <Check className="w-3 h-3 text-emerald-700" />
                  ) : (
                    <Circle className="w-3 h-3 text-amber-600" />
                  )}
                  {item.label}
                </span>
              ))}
            </div>
          )}

          {/* Conversation transcript */}
          {transcriptHistory.length > 0 && (
            <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
              {transcriptHistory.map((item, idx) => (
                <div
                  key={idx}
                  className={`p-2.5 rounded-lg text-xs leading-relaxed ${
                    item.role === 'user'
                      ? 'bg-white border border-[#D4DFC1] text-[#2F3E33] ml-6'
                      : 'bg-[#F4F8EC] border border-[#C6D4B0] text-[#1F4E23] mr-6 font-medium'
                  }`}
                >
                  <span className="block text-[10px] uppercase tracking-wide font-bold opacity-70 mb-0.5">
                    {item.role === 'user' ? 'Tú dijiste' : 'Asistente Agrícola'}
                  </span>
                  {item.text}
                </div>
              ))}
            </div>
          )}

          {/* Live transcript preview while speaking */}
          {recording && liveTranscript && (
            <div className="p-2.5 rounded-lg bg-[#F4F8EC] border border-[#B8CCA0] text-xs text-[#1F4E23] italic">
              Escuchando: “{liveTranscript}”
            </div>
          )}

          {/* Error banner */}
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Structured Editable Draft Card */}
          {draft && (
            <div className="bg-white border border-[#B8CCA0] rounded-xl overflow-hidden">
              <div className="bg-[#4E7428] text-white px-4 py-2 flex items-center justify-between text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  <Edit3 className="w-3.5 h-3.5" />
                  {INTENT_LABELS[draft.intent]}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] ${
                    draft.isComplete
                      ? 'bg-emerald-900/50 text-emerald-100'
                      : 'bg-amber-500 text-amber-950'
                  }`}
                >
                  {draft.isComplete ? 'Listo para guardar' : 'Completando por voz...'}
                </span>
              </div>

              {draft.intent === 'modificar_registro' ? (
                <div className="p-3.5 space-y-3 text-xs">
                  {draft.modificationSpec?.status === 'ready' ? (
                    <>
                      <div className="bg-[#F4F8EC] border border-[#C6D4B0] rounded-lg px-3 py-2.5">
                        <p className="text-[10px] uppercase tracking-wider font-extrabold text-[#4E7428]">
                          Registro identificado para modificar
                        </p>
                        <p className="text-sm font-bold text-[#1F4E23] mt-0.5">
                          {draft.modificationSpec.recordLabel}
                        </p>
                        {draft.modificationSpec.fincaNombre && (
                          <p className="text-[11px] text-[#475569]">
                            Finca: <strong>{draft.modificationSpec.fincaNombre}</strong>
                          </p>
                        )}
                      </div>

                      <div className="border border-[#E2E8F0] rounded-lg overflow-hidden divide-y divide-[#F1F5F9]">
                        {draft.modificationSpec.changes.map((chg) => (
                          <div
                            key={chg.fieldKey}
                            className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-white"
                          >
                            <span className="font-bold text-[#334155]">{chg.fieldLabel}</span>
                            <div className="flex items-center gap-2 tabular-nums">
                              <span className="px-2 py-0.5 rounded bg-red-50 text-red-800 line-through">
                                {chg.oldValue}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 font-bold border border-emerald-200">
                                {chg.newValue}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <p className="text-[11px] text-[#4E7428] font-medium">
                        Di <strong>«Sí, confirma»</strong> para aplicar el cambio, o indica otro ajuste.
                      </p>
                    </>
                  ) : draft.modificationSpec?.status === 'ambiguous' &&
                    Array.isArray(draft.modificationSpec.candidates) &&
                    draft.modificationSpec.candidates.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold text-[#1F4E23]">
                        Se encontraron varios registros parecidos. Toca uno o menciona su fecha por voz:
                      </p>
                      <div className="space-y-1.5">
                        {draft.modificationSpec.candidates.map((cand) => (
                          <button
                            key={cand.id}
                            type="button"
                            disabled={processing}
                            onClick={() =>
                              void handleParsedTextSubmit(
                                `El registro ${cand.label} de ${cand.fincaNombre} del ${cand.fecha}`
                              )
                            }
                            className="w-full text-left px-3 py-2 rounded-lg border border-[#C6D4B0] bg-[#FAFBF7] hover:bg-[#EBF2DE] flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-[#1F4E23] truncate">{cand.label}</p>
                              <p className="text-[11px] text-[#475569] tabular-nums">
                                {formatDateDisplay(cand.fecha)} · {cand.fincaNombre}
                                {cand.campo ? ` · ${cand.campo}` : ''}
                              </p>
                            </div>
                            {cand.monto !== undefined && (
                              <span className="font-bold text-[#1F4E23] tabular-nums shrink-0">
                                {formatCurrency(cand.monto)}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 text-amber-950">
                      {draft.followUpQuestion ||
                        'No se encontró el registro exacto. Menciona el nombre de la finca, el gasto o dato y el nuevo valor.'}
                    </div>
                  )}
                </div>
              ) : draft.intent === 'multi_gasto' ? (
                <div className="p-3 sm:p-3.5 space-y-2.5 text-xs">
                  {/* Validation Summary Header */}
                  <div className="bg-[#F4F8EC] border border-[#C6D4B0] rounded-lg px-3 py-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] uppercase tracking-wide font-extrabold text-[#4E7428]">
                          Resumen de gastos nuevos por validar
                        </p>
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 mt-0.5">
                          <span className="font-bold text-sm text-[#1F4E23] tabular-nums">
                            {multiItemsList.length}{' '}
                            {multiItemsList.length === 1 ? 'gasto nuevo' : 'gastos nuevos'}
                          </span>
                          <span className="text-[#475569]">
                            Total:{' '}
                            <strong className="text-[#1F4E23] tabular-nums text-sm">
                              {formatCurrency(multiBatchTotal)}
                            </strong>
                          </span>
                          {multiItemsList.some(
                            (it) =>
                              it.precioUnitarioProducto === null ||
                              it.precioUnitarioProducto === undefined ||
                              Number(it.precioUnitarioProducto) <= 0
                          ) && (
                            <span className="text-[11px] font-semibold text-amber-800">
                              {
                                multiItemsList.filter(
                                  (it) =>
                                    it.precioUnitarioProducto === null ||
                                    it.precioUnitarioProducto === undefined ||
                                    Number(it.precioUnitarioProducto) <= 0
                                ).length
                              }{' '}
                              sin monto definido
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setShowAllMultiEditors((v) => !v);
                            setExpandedMultiIdx(null);
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#B8CCA0] bg-white hover:bg-[#FAFBF7] text-[#1F4E23] text-[11px] font-bold cursor-pointer"
                        >
                          {showAllMultiEditors ? 'Ver resumen' : 'Editar todos'}
                        </button>
                        <button
                          type="button"
                          onClick={addEmptyMultiItem}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#4E7428] hover:bg-[#3D5E1E] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Agregar otro
                        </button>
                      </div>
                    </div>

                    {draft.isComplete && (
                      <div className="bg-white/85 border border-[#C6D4B0] rounded-md px-2.5 py-1.5 text-[11px] text-[#1F4E23] leading-snug">
                        <strong>Validación por voz:</strong> Verifica la lista abajo para confirmar que no haya errores. Cuando esté lista, di{' '}
                        <strong>«Sí, guardar»</strong> o <strong>«Autorizo»</strong> para ingresarlos, o dicta correcciones (ej. «agrega otro de...» o «quita el 3»).
                      </div>
                    )}
                  </div>

                  <datalist id="voice-multi-cats">
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <datalist id="voice-multi-units">
                    <option value="unidad" />
                    <option value="tarea" />
                    <option value="día" />
                    <option value="jornal" />
                    <option value="funda" />
                    <option value="litro" />
                    <option value="galón" />
                    <option value="saco" />
                  </datalist>

                  {/* Scannable Pre-Save Validation List (compact by default for 10-12+ items, inline-expandable per row) */}
                  <div className="border border-[#C6D4B0] rounded-lg overflow-hidden divide-y divide-[#E2E8F0] bg-white">
                    {multiItemsList.map((item, idx) => {
                      const qty = Number(item.cantidadProducto) > 0 ? Number(item.cantidadProducto) : 1;
                      const price =
                        item.precioUnitarioProducto !== null &&
                        item.precioUnitarioProducto !== undefined &&
                        Number(item.precioUnitarioProducto) >= 0
                          ? Number(item.precioUnitarioProducto)
                          : null;
                      const sub = price !== null ? qty * price : 0;
                      const isNewlyAdded = recentBatchTempIds.includes(item.tempId);
                      const isRowExpanded = showAllMultiEditors || expandedMultiIdx === idx;

                      return (
                        <div
                          key={item.tempId || idx}
                          className={`transition-colors ${
                            isNewlyAdded ? 'bg-[#FAFBF5]' : 'bg-white'
                          }`}
                        >
                          {/* Compact Validation Row */}
                          <div className="px-3 py-2 flex items-center justify-between gap-2 min-h-[46px]">
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <span className="w-5 h-5 mt-0.5 rounded-full bg-[#1F4E23] text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                {idx + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-[#1F4E23] truncate">
                                    {item.descripcion || item.actividad || `Gasto #${idx + 1}`}
                                  </span>
                                  {isNewlyAdded && (
                                    <span className="text-[10px] font-extrabold uppercase tracking-wide text-[#4E7428]">
                                      · Nuevo
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[#475569] leading-snug truncate">
                                  {item.fincaNombre || 'Sin finca'}
                                  {item.campo ? ` (${item.campo})` : ''} ·{' '}
                                  <span className="font-medium text-[#334155]">
                                    {item.categoriaGasto || 'Otros gastos'}
                                  </span>{' '}
                                  ·{' '}
                                  <span className="tabular-nums">
                                    {formatNumber(qty, qty % 1 === 0 ? 0 : 2)} {item.unidadProducto || 'unidad'}
                                    {price !== null && price > 0 ? ` × ${formatCurrency(price)}` : ''}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <span
                                className={`text-xs font-bold tabular-nums mr-1 ${
                                  price !== null && price > 0 ? 'text-[#1F4E23]' : 'text-amber-700'
                                }`}
                              >
                                {price !== null && price > 0 ? formatCurrency(sub) : 'Sin monto'}
                              </span>
                              {!showAllMultiEditors && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedMultiIdx((curr) => (curr === idx ? null : idx))
                                  }
                                  title={isRowExpanded ? 'Cerrar edición' : 'Editar este gasto'}
                                  className={`min-h-[32px] px-2 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                                    isRowExpanded
                                      ? 'bg-[#1F4E23] text-white'
                                      : 'hover:bg-[#EBF2DE] text-[#1F4E23]'
                                  }`}
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span className="hidden sm:inline">
                                    {isRowExpanded ? 'Listo' : 'Editar'}
                                  </span>
                                </button>
                              )}
                              {multiItemsList.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (expandedMultiIdx === idx) setExpandedMultiIdx(null);
                                    removeMultiItem(idx);
                                  }}
                                  title="Quitar gasto"
                                  className="min-w-[32px] min-h-[32px] rounded hover:bg-red-50 text-red-600 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Expandable Inline Field Editor */}
                          {isRowExpanded && (
                            <div className="px-3 pb-3 pt-2 bg-[#F4F8EC]/60 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-[#475569] mb-0.5">
                                  Finca *
                                </label>
                                <select
                                  value={item.fincaId || ''}
                                  onChange={(e) => {
                                    const fIdx = farms.findIndex((f) => f.id === e.target.value);
                                    const found = fIdx >= 0 ? farms[fIdx] : undefined;
                                    updateMultiItem(idx, {
                                      fincaId: e.target.value || null,
                                      fincaNombre: found ? getFarmDisplayName(found, fIdx) : item.fincaNombre,
                                      etapa: found?.etapaActual || item.etapa,
                                    });
                                  }}
                                  className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded bg-white font-semibold text-[#1F4E23]"
                                >
                                  <option value="">
                                    {item.fincaNombre ? `${item.fincaNombre} (elegir)` : 'Seleccionar finca...'}
                                  </option>
                                  {farms.map((f, fIdx) => (
                                    <option key={f.id} value={f.id}>
                                      {getFarmDisplayName(f, fIdx)}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="block text-[10px] font-semibold text-[#475569] mb-0.5">
                                  Renglón / Categoría *
                                </label>
                                <input
                                  type="text"
                                  list="voice-multi-cats"
                                  value={item.categoriaGasto || ''}
                                  onChange={(e) =>
                                    updateMultiItem(idx, { categoriaGasto: e.target.value })
                                  }
                                  className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded bg-white font-semibold text-[#1F4E23]"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-semibold text-[#475569] mb-0.5">
                                  Descripción / Labor *
                                </label>
                                <input
                                  type="text"
                                  value={item.descripcion || ''}
                                  onChange={(e) =>
                                    updateMultiItem(idx, {
                                      descripcion: e.target.value,
                                      actividad: e.target.value,
                                    })
                                  }
                                  placeholder="Ej. Nivelación con buey"
                                  className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded bg-white"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-semibold text-[#475569] mb-0.5">
                                  Cantidad
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={item.cantidadProducto ?? 1}
                                  onChange={(e) =>
                                    updateMultiItem(idx, {
                                      cantidadProducto: e.target.value === '' ? 1 : Number(e.target.value),
                                    })
                                  }
                                  className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded bg-white tabular-nums"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-semibold text-[#475569] mb-0.5">
                                  Unidad
                                </label>
                                <input
                                  type="text"
                                  list="voice-multi-units"
                                  value={item.unidadProducto || 'unidad'}
                                  onChange={(e) =>
                                    updateMultiItem(idx, { unidadProducto: e.target.value || 'unidad' })
                                  }
                                  className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded bg-white"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-semibold text-[#475569] mb-0.5">
                                  Precio / Tarifa (RD$)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={item.precioUnitarioProducto ?? ''}
                                  onChange={(e) =>
                                    updateMultiItem(idx, {
                                      precioUnitarioProducto:
                                        e.target.value === '' ? null : Number(e.target.value),
                                    })
                                  }
                                  placeholder="Opcional o dictar"
                                  className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded bg-white tabular-nums font-semibold"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : draft.intent === 'agregar_variedad' ? (
                <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Nombre de la variedad *
                    </label>
                    <input
                      type="text"
                      value={draft.variedad || draft.variedadesList?.[0] || ''}
                      onChange={(e) =>
                        updateDraftField({
                          variedad: e.target.value,
                          variedadesList: e.target.value.trim() ? [e.target.value.trim()] : [],
                        })
                      }
                      placeholder="Ej. Juma 6920"
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] font-semibold text-[#1F4E23]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Ciclo de la variedad (días) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={draft.cicloDias ?? ''}
                      onChange={(e) =>
                        updateDraftField({
                          cicloDias: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="Ej. 120"
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums font-semibold"
                    />
                  </div>
                </div>
              ) : draft.intent === 'crear_finca' || draft.intent === 'actualizar_finca' ? (
                <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Nombre de la finca (opcional)
                    </label>
                    <input
                      type="text"
                      value={draft.fincaNombre || ''}
                      onChange={(e) => updateDraftField({ fincaNombre: e.target.value })}
                      placeholder="Ej. Campo Norte"
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] font-semibold text-[#1F4E23]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Área total (tareas)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={draft.areaTotalTareas ?? ''}
                      onChange={(e) =>
                        updateDraftField({
                          areaTotalTareas: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="Ej. 0"
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Variedades (separadas por coma)
                    </label>
                    <input
                      type="text"
                      value={
                        draft.variedadesList && draft.variedadesList.length > 0
                          ? draft.variedadesList.join(', ')
                          : draft.variedad || ''
                      }
                      onChange={(e) => {
                        const list = e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean);
                        updateDraftField({
                          variedadesList: list,
                          variedad: list[0] || null,
                        });
                      }}
                      placeholder="Escribe libremente (ej. Juma 6920)"
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Fecha de siembra
                    </label>
                    <input
                      type="date"
                      value={draft.fechaSiembra || ''}
                      onChange={(e) => updateDraftField({ fechaSiembra: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Fecha estimada de cosecha
                    </label>
                    <input
                      type="date"
                      value={draft.fechaEstCosecha || ''}
                      onChange={(e) => updateDraftField({ fechaEstCosecha: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] font-semibold text-[#1F4E23]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Encargado
                    </label>
                    <input
                      type="text"
                      value={draft.encargado || ''}
                      onChange={(e) => updateDraftField({ encargado: e.target.value })}
                      placeholder="Nombre del encargado"
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Etapa productiva
                    </label>
                    <input
                      type="text"
                      value={draft.etapa || ''}
                      onChange={(e) => updateDraftField({ etapa: e.target.value })}
                      placeholder="Opcional (ej. Etapa 1)"
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      % Participación encargado
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={draft.porcentajeEncargado ?? 0}
                      onChange={(e) =>
                        updateDraftField({
                          porcentajeEncargado:
                            e.target.value === '' ? 0 : Number(e.target.value),
                        })
                      }
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                    />
                  </div>

                  {draft.fechaEstCosecha && (
                    <div className="sm:col-span-2 lg:col-span-3 bg-[#F4F8EC] border border-[#C6D4B0] rounded px-3 py-2 text-[11px] text-[#1F4E23] font-semibold">
                      Fecha estimada de cosecha calculada: <strong className="tabular-nums">{formatDateDisplay(draft.fechaEstCosecha)}</strong>
                      {draft.cicloDias ? ` (ciclo ${draft.cicloDias} días)` : ''}
                    </div>
                  )}

                  <div className="sm:col-span-2 lg:col-span-3 bg-[#F7FAF1] border border-[#D4DFC1] rounded-lg p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#1F4E23]">
                          Campos dentro de esta finca (exclusivos de {draft.fincaNombre || 'esta finca'})
                        </p>
                        <p className="text-[11px] text-[#546559]">
                          Se guardan dentro de la misma pestaña de la finca — nunca crean otra pestaña.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const existingList = Array.isArray(draft.camposList)
                            ? draft.camposList
                            : [];
                          updateDraftField({
                            camposList: [
                              ...existingList,
                              {
                                nombre: `Campo ${existingList.length + 1}`,
                                areaTareas: 0,
                              },
                            ],
                          });
                        }}
                        className="px-2.5 py-1 rounded bg-[#4E7428] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Agregar campo
                      </button>
                    </div>

                    {Array.isArray(draft.camposList) && draft.camposList.length > 0 ? (
                      <div className="space-y-1.5">
                        {draft.camposList.map((plot, pIdx) => (
                          <div
                            key={pIdx}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white border border-[#DCE6CA] rounded px-2.5 py-1.5"
                          >
                            <input
                              type="text"
                              value={plot.nombre}
                              onChange={(e) => {
                                const next = [...(draft.camposList || [])];
                                next[pIdx] = { ...next[pIdx], nombre: e.target.value };
                                updateDraftField({ camposList: next });
                              }}
                              placeholder="Nombre del campo"
                              className="sm:col-span-6 px-2 py-1 border border-[#CBD5E1] rounded bg-[#FAFBF7] text-xs font-semibold text-[#1F4E23]"
                            />
                            <div className="sm:col-span-4 flex items-center gap-1.5">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={plot.areaTareas || ''}
                                onChange={(e) => {
                                  const next = [...(draft.camposList || [])];
                                  next[pIdx] = {
                                    ...next[pIdx],
                                    areaTareas: Number(e.target.value) || 0,
                                  };
                                  updateDraftField({ camposList: next });
                                }}
                                placeholder="Tareas"
                                className="w-full px-2 py-1 border border-[#CBD5E1] rounded bg-[#FAFBF7] text-xs tabular-nums font-semibold"
                              />
                              <span className="text-[11px] text-[#64748B]">ta</span>
                            </div>
                            <div className="sm:col-span-2 flex justify-end">
                              <button
                                type="button"
                                onClick={() => setPendingRemovePlotIdx(pIdx)}
                                className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                                title="Quitar campo"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#64748B]">
                        Sin campos divididos aún (puedes dividir el tareaje total en 2 o más campos aquí mismo).
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Finca *
                    </label>
                    <select
                      value={draft.fincaId || ''}
                      onChange={(e) => {
                        const foundIdx = farms.findIndex((f) => f.id === e.target.value);
                        const found = foundIdx >= 0 ? farms[foundIdx] : undefined;
                        const foundArea = resolveEffectiveFarmArea(found);
                        const nextPatch: Partial<VoiceParsedDraft> = {
                          fincaId: e.target.value || null,
                          fincaNombre: found
                            ? getFarmDisplayName(found, foundIdx)
                            : draft.fincaNombre,
                          campo: null,
                        };
                        if (foundArea > 0) {
                          if (
                            draft.intent === 'aplicacion' ||
                            draft.intent === 'gasoil' ||
                            draft.intent === 'produccion'
                          ) {
                            nextPatch.areaTratada = foundArea;
                          } else if (
                            draft.intent === 'gasto' &&
                            draft.unidadProducto &&
                            /\btareas?\b/i.test(draft.unidadProducto)
                          ) {
                            nextPatch.cantidadProducto = foundArea;
                          }
                        }
                        updateDraftField(nextPatch);
                      }}
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] font-semibold text-[#1F4E23]"
                    >
                      <option value="">
                        {draft.fincaNombre ? `${draft.fincaNombre} (seleccionar)` : 'Seleccionar finca...'}
                      </option>
                      {farms.map((f, idx) => (
                        <option key={f.id} value={f.id}>
                          {getFarmDisplayName(f, idx)} ({resolveEffectiveFarmArea(f)} ta)
                        </option>
                      ))}
                    </select>
                  </div>

                  {(() => {
                    const selectedDraftFarm = farms.find((f) => f.id === draft.fincaId);
                    if (!selectedDraftFarm || selectedDraftFarm.campos.length === 0) return null;
                    return (
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Campo interno (auto-tareas)
                        </label>
                        <select
                          value={draft.campo || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            const chosenPlot = selectedDraftFarm.campos.find(
                              (c) => c.nombre === val
                            );
                            const nextArea = chosenPlot
                              ? Number(chosenPlot.areaTareas) ||
                                resolveEffectiveFarmArea(selectedDraftFarm)
                              : resolveEffectiveFarmArea(selectedDraftFarm);
                            const nextPatch: Partial<VoiceParsedDraft> = {
                              campo: val || null,
                            };
                            if (nextArea > 0) {
                              if (
                                draft.intent === 'aplicacion' ||
                                draft.intent === 'gasoil' ||
                                draft.intent === 'produccion'
                              ) {
                                nextPatch.areaTratada = nextArea;
                              } else if (
                                draft.intent === 'gasto' &&
                                draft.unidadProducto &&
                                /\btareas?\b/i.test(draft.unidadProducto)
                              ) {
                                nextPatch.cantidadProducto = nextArea;
                              }
                            }
                            updateDraftField(nextPatch);
                          }}
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] font-semibold text-[#1F4E23]"
                        >
                          <option value="">
                            Toda la finca ({resolveEffectiveFarmArea(selectedDraftFarm)} ta)
                          </option>
                          {selectedDraftFarm.campos.map((c) => (
                            <option key={c.id} value={c.nombre}>
                              {c.nombre} ({c.areaTareas} ta)
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Fecha
                    </label>
                    <input
                      type="date"
                      value={draft.fecha}
                      onChange={(e) => updateDraftField({ fecha: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                    />
                  </div>

                  {draft.intent === 'aplicacion' && (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Producto comercial *
                        </label>
                        <input
                          type="text"
                          value={draft.productoComercial || ''}
                          onChange={(e) =>
                            updateDraftField({ productoComercial: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Cantidad *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.cantidadProducto ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              cantidadProducto:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Precio unitario (RD$) *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.precioUnitarioProducto ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              precioUnitarioProducto:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Área tratada (tareas)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.areaTratada ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              areaTratada:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Tarifa servicio / tarea
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.tarifaServicioPorTarea ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              tarifaServicioPorTarea:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                    </>
                  )}

                  {draft.intent === 'gasoil' && (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Equipo *
                        </label>
                        <input
                          type="text"
                          value={draft.equipo || ''}
                          onChange={(e) => updateDraftField({ equipo: e.target.value })}
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Galones consumidos *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.galonesConsumidos ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              galonesConsumidos:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Precio por galón *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.precioPorGalon ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              precioPorGalon:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                    </>
                  )}

                  {draft.intent === 'produccion' && (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Quintales producidos *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.quintalesProducidos ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              quintalesProducidos:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Precio por quintal *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.precioPorQuintal ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              precioPorQuintal:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Área cosechada (tareas)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.areaTratada ?? ''}
                          onChange={(e) =>
                            updateDraftField({
                              areaTratada:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums"
                        />
                      </div>
                    </>
                  )}

                  {(draft.intent === 'gasto' || draft.intent === 'adelanto') && (
                    <>
                      {draft.intent === 'gasto' &&
                        (draft.needsCategoryChoice ||
                          (draft.suggestedCategories &&
                            draft.suggestedCategories.length > 0)) && (
                          <div className="sm:col-span-2 lg:col-span-3 bg-[#F4F8EC] border border-[#8BAE5C] rounded-lg p-3 space-y-2">
                            <p className="text-xs font-bold text-[#1F4E23]">
                              ¿En cuál renglón deseas colocar este gasto? (toca una opción o dilo por voz):
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              {(draft.suggestedCategories &&
                              draft.suggestedCategories.length > 0
                                ? draft.suggestedCategories
                                : (['Preparación de terreno', 'Limpieza manual', 'Otros gastos'] as ExpenseCategory[])
                              ).map((cat, idx) => (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => void selectSuggestedCategory(cat)}
                                  className={`px-3 py-2 rounded-lg border text-left text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                    draft.categoriaGasto === cat && !draft.needsCategoryChoice
                                      ? 'bg-[#1F4E23] text-white border-[#1F4E23]'
                                      : 'bg-white text-[#1F4E23] border-[#B8CCA0] hover:bg-[#EBF2DE]'
                                  }`}
                                >
                                  <span>
                                    <span className="opacity-65 mr-1">{idx + 1}.</span>
                                    {cat}
                                  </span>
                                  <Check className="w-3.5 h-3.5 opacity-60 shrink-0" />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      {draft.intent === 'gasto' && (
                        <>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                              Renglón / Categoría *
                            </label>
                            <datalist id="voice-expense-cats">
                              {EXPENSE_CATEGORIES.map((c) => (
                                <option key={c} value={c} />
                              ))}
                            </datalist>
                            <input
                              type="text"
                              list="voice-expense-cats"
                              value={draft.categoriaGasto || ''}
                              placeholder="Escribe o elige renglón"
                              onChange={(e) =>
                                updateDraftField({
                                  categoriaGasto: (e.target.value || null) as ExpenseCategory | null,
                                  needsCategoryChoice: !e.target.value.trim(),
                                  suggestedCategories: e.target.value.trim()
                                    ? []
                                    : draft.suggestedCategories,
                                })
                              }
                              className={`w-full px-2.5 py-1.5 border rounded bg-[#FAFBF7] font-semibold ${
                                draft.needsCategoryChoice || !draft.categoriaGasto
                                  ? 'border-amber-400 text-amber-900'
                                  : 'border-[#CBD5E1] text-[#1F4E23]'
                              }`}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                              Labor / Actividad (libre)
                            </label>
                            <input
                              type="text"
                              value={draft.actividad || ''}
                              onChange={(e) => updateDraftField({ actividad: e.target.value })}
                              placeholder="Escribe libremente la labor"
                              className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                            />
                          </div>
                        </>
                      )}
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          Descripción *
                        </label>
                        <input
                          type="text"
                          value={draft.descripcion || ''}
                          onChange={(e) => updateDraftField({ descripcion: e.target.value })}
                          className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                        />
                      </div>
                      {draft.intent === 'gasto' && (
                        <>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                              Cantidad {draft.unidadProducto && /\btareas?\b/i.test(draft.unidadProducto) ? '(tareas) *' : ''}
                            </label>
                            <div className="relative flex items-center">
                              <input
                                type="number"
                                step="0.01"
                                value={draft.cantidadProducto ?? ''}
                                onChange={(e) =>
                                  updateDraftField({
                                    cantidadProducto:
                                      e.target.value === '' ? null : Number(e.target.value),
                                  })
                                }
                                placeholder="Ej. 143"
                                className="w-full px-2.5 py-1.5 pr-8 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums font-semibold"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setCalcTarget({
                                    key: 'cantidadProducto',
                                    title: 'Calculadora - Cantidad / Tareas',
                                    value: Number(draft.cantidadProducto) || 0,
                                  })
                                }
                                title="Abrir calculadora"
                                className="absolute right-1.5 p-1 rounded text-[#4E7428] hover:text-[#114C20] hover:bg-[#EBF2DE] cursor-pointer"
                              >
                                <Calculator className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                              Unidad
                            </label>
                            <datalist id="voice-gasto-units">
                              <option value="tarea" />
                              <option value="unidad" />
                              <option value="día" />
                              <option value="jornal" />
                              <option value="funda" />
                              <option value="litro" />
                              <option value="galón" />
                              <option value="saco" />
                              <option value="hora" />
                            </datalist>
                            <input
                              type="text"
                              list="voice-gasto-units"
                              value={draft.unidadProducto || ''}
                              onChange={(e) =>
                                updateDraftField({ unidadProducto: e.target.value || null })
                              }
                              placeholder="tarea, unidad..."
                              className="w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-[#FAFBF7]"
                            />
                          </div>
                        </>
                      )}
                      <div>
                        <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                          {draft.intent === 'adelanto'
                            ? 'Monto del adelanto *'
                            : draft.unidadProducto && /\btareas?\b/i.test(draft.unidadProducto)
                            ? 'Tarifa por tarea (RD$) *'
                            : 'Precio unitario (RD$) *'}
                        </label>
                        <div className="relative flex items-center">
                          <input
                            type="number"
                            step="0.01"
                            value={draft.precioUnitarioProducto ?? ''}
                            onChange={(e) =>
                              updateDraftField({
                                precioUnitarioProducto:
                                  e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className="w-full px-2.5 py-1.5 pr-8 border border-[#CBD5E1] rounded bg-[#FAFBF7] tabular-nums font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCalcTarget({
                                key: 'precioUnitarioProducto',
                                title:
                                  draft.intent === 'adelanto'
                                    ? 'Calculadora - Monto'
                                    : 'Calculadora - Precio / Tarifa',
                                value: Number(draft.precioUnitarioProducto) || 0,
                              })
                            }
                            title="Abrir calculadora"
                            className="absolute right-1.5 p-1 rounded text-[#4E7428] hover:text-[#114C20] hover:bg-[#EBF2DE] cursor-pointer"
                          >
                            <Calculator className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Financial breakdown when gasto */}
              {draft.intent === 'gasto' && gastoPrecio > 0 && (
                <div className="bg-[#F4F8EC] border-t border-[#D6E2C4] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#334155]">
                    Cálculo:{' '}
                    <strong className="tabular-nums text-[#1F4E23]">
                      {formatNumber(gastoCant, gastoCant % 1 === 0 ? 0 : 2)}{' '}
                      {draft.unidadProducto || 'unidad'}
                    </strong>{' '}
                    ×{' '}
                    <strong className="tabular-nums text-[#1F4E23]">
                      {formatCurrency(gastoPrecio)}
                    </strong>
                  </span>
                  <span className="text-[#1F4E23] font-bold">
                    Total exacto:{' '}
                    <span className="tabular-nums text-sm">
                      {formatCurrency(gastoTotal)}
                    </span>
                  </span>
                </div>
              )}

              {/* Financial breakdown when application */}
              {draft.intent === 'aplicacion' && (prodCost > 0 || servCost > 0) && (
                <div className="bg-[#F4F8EC] border-t border-[#D6E2C4] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>
                    Producto ({draft.categoriaProducto || 'Agroquímicos'}):{' '}
                    <strong className="tabular-nums">{formatCurrency(prodCost)}</strong>
                  </span>
                  <span>
                    Servicio de aplicación:{' '}
                    <strong className="tabular-nums">{formatCurrency(servCost)}</strong>
                  </span>
                  <span className="text-[#1F4E23] font-bold">
                    Total:{' '}
                    <span className="tabular-nums">
                      {formatCurrency(prodCost + servCost)}
                    </span>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Text / Manual reply fallback */}
          <form onSubmit={handleSendText} className="flex items-center gap-2">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              disabled={processing || recording}
              placeholder={
                voiceMode === 'consultar'
                  ? 'O escribe tu pregunta (ej. ¿Cuántos quintales de semilla compré en Las Gordas?)...'
                  : draft && !draft.isComplete
                  ? 'O escribe tu respuesta aquí...'
                  : 'O escribe varios gastos (ej. En Las Gordas control de ratas y nivelación con buey)...'
              }
              className="flex-1 min-w-0 px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white focus:outline-none focus:border-[#4E7428]"
            />
            <button
              type="submit"
              disabled={processing || !textInput.trim()}
              className="min-w-[44px] min-h-[42px] px-3 rounded-lg bg-[#4E7428] hover:bg-[#3D5E1E] text-white flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Footer confirmation */}
        {draft && (
          <div className="shrink-0 bg-[#EBF2DE] border-t border-[#C6D4B0] px-4 sm:px-5 py-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={resetSession}
              className="min-h-[42px] px-4 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
            >
              Descartar
            </button>
            <button
              type="button"
              disabled={saving || (draft.intent !== 'crear_finca' && !draft.isComplete)}
              onClick={handleConfirmSave}
              className="min-h-[42px] px-4 sm:px-5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {draft.intent === 'crear_finca'
                ? 'Confirmar y Crear Finca'
                : draft.intent === 'actualizar_finca'
                ? 'Confirmar y Actualizar Finca'
                : draft.intent === 'agregar_variedad'
                ? 'Confirmar y Guardar Variedad'
                : draft.intent === 'modificar_registro'
                ? 'Confirmar y Aplicar Cambio'
                : draft.intent === 'multi_gasto'
                ? `Autorizar y Guardar ${multiItemsList.length} ${multiItemsList.length === 1 ? 'Gasto' : 'Gastos'}`
                : 'Confirmar y Guardar Operación'}
            </button>
          </div>
        )}
      </div>

      <FormulaCalculatorModal
        open={Boolean(calcTarget)}
        onClose={() => setCalcTarget(null)}
        title={calcTarget?.title || 'Calculadora de Fórmulas'}
        initialValue={calcTarget?.value}
        onApply={(res) => {
          if (!calcTarget) return;
          updateDraftField({ [calcTarget.key]: res } as Partial<VoiceParsedDraft>);
        }}
      />

      <ConfirmDialog
        isOpen={pendingRemovePlotIdx !== null}
        title="Quitar campo del borrador"
        message={
          pendingRemovePlotIdx !== null
            ? `¿Deseas realmente quitar el campo "${
                draft?.camposList?.[pendingRemovePlotIdx]?.nombre ||
                `Campo ${pendingRemovePlotIdx + 1}`
              }"?`
            : ''
        }
        confirmLabel="Sí, quitar campo"
        onCancel={() => setPendingRemovePlotIdx(null)}
        onConfirm={() => {
          if (pendingRemovePlotIdx === null || !draft) return;
          const next = (draft.camposList || []).filter((_, i) => i !== pendingRemovePlotIdx);
          updateDraftField({ camposList: next });
          setPendingRemovePlotIdx(null);
        }}
      />

      <StageDuplicateModal
        isOpen={Boolean(pendingStageDup)}
        rule={pendingStageDup?.rule || null}
        questionPrompt={pendingStageDup?.questionPrompt || ''}
        matches={pendingStageDup?.matches || []}
        loading={saving}
        canLearnRule
        onConfirmSupplement={() => {
          if (!pendingStageDup) return;
          void saveDraftRecord(pendingStageDup.draft, {
            confirmDuplicate: true,
            learnRepeatable: false,
          });
        }}
        onMarkRepeatableAndSave={() => {
          if (!pendingStageDup) return;
          void saveDraftRecord(pendingStageDup.draft, {
            confirmDuplicate: true,
            learnRepeatable: true,
          });
        }}
        onCancel={() => setPendingStageDup(null)}
      />
    </div>
  );
};
