import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AiArtifactSuggestedAction,
  AiAssistantChatMessage,
  AiAssistantMatchItem,
  AiGeneratedArtifact,
  AiGeneratedArtifactType,
  AiReasoningMode,
  ApplicationRecord,
  CropKnowledgeItem,
  CropKnowledgeTopic,
  DailyLogRecord,
  Expense,
  Farm,
  FinancingConfig,
  GasoilRecord,
  IssuedReceiptRecord,
  ProductionRecord,
  PumpSessionRecord,
  PumpTankLogRecord,
  ReceiptFormatTemplate,
  ReceiptVoucherData,
  RiceVariety,
  SettlementItem,
  StageActivityRule,
  VoiceModificationCandidate,
  VoiceModificationChange,
  VoiceModificationSpec,
  VoiceNavigationMenuKey,
  VoiceNavigationTarget,
} from '../src/types/agro.ts';
import {
  DEFAULT_FINANCING_CONFIG,
  resolveExpenseFinancingInterest,
} from '../src/utils/agroCalculations.ts';
import {
  BUILT_IN_GOSEN_TEMPLATE,
  inferModalityFromText,
} from '../src/utils/receiptTemplates.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY no está configurada en el servidor. Configura la clave en Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedTtsClient: GoogleGenAI | null = null;
function getTtsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY no está configurada en el servidor. Configura la clave en Settings > Secrets.'
    );
  }
  if (!cachedTtsClient) {
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

const EXPENSE_CATEGORIES = [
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
];

export interface FarmContextItem {
  id: string;
  nombre: string;
  encargado: string;
  etapaActual: string;
  areaTotalTareas: number;
  campos: { nombre: string; variedad: string; areaTareas: number }[];
  variedades: string[];
}

export interface VarietyContextItem {
  id: string;
  nombre: string;
  cicloDias: number;
}

function normalizeVarietyKeyServer(name: string): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_/.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTareasFromLabelServer(rawName: string): number | null {
  const raw = String(rawName || '').trim();
  if (!raw) return null;
  const match = raw.match(/(?:\(\s*)?(\d+(?:[.,]\d+)?)\s*(?:tareas?|ta)\b(?:\s*\))?/i);
  if (!match) return null;
  const num = Number(match[1].replace(',', '.'));
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : null;
}

function resolveEffectiveFarmAreaServer(farm?: FarmContextItem | null): number {
  if (!farm) return 0;
  const direct = Number(farm.areaTotalTareas) || 0;
  if (direct > 0) return direct;
  const sumCampos = Array.isArray(farm.campos)
    ? farm.campos.reduce((acc, c) => acc + (Number(c?.areaTareas) || 0), 0)
    : 0;
  if (sumCampos > 0) return Math.round(sumCampos * 100) / 100;
  return extractTareasFromLabelServer(farm.nombre) || 0;
}

function resolveFarmPlotMatchServer(
  farm: FarmContextItem | null,
  explicitCampo?: string | null,
  spokenText?: string | null
): { matchedCampo: string | null; area: number } {
  if (!farm) return { matchedCampo: null, area: 0 };
  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const campos = Array.isArray(farm.campos) ? farm.campos : [];
  if (campos.length > 0) {
    const sorted = [...campos]
      .filter((c) => norm(c.nombre || '').length >= 2)
      .sort((a, b) => norm(b.nombre || '').length - norm(a.nombre || '').length);

    const campoNeedle = norm(explicitCampo || '');
    if (campoNeedle) {
      for (const plot of sorted) {
        const pName = norm(plot.nombre || '');
        if (
          campoNeedle === pName ||
          campoNeedle.includes(pName) ||
          (campoNeedle.length >= 3 && pName.includes(campoNeedle))
        ) {
          const pArea = Number(plot.areaTareas) || 0;
          return {
            matchedCampo: plot.nombre || null,
            area: pArea > 0 ? pArea : resolveEffectiveFarmAreaServer(farm),
          };
        }
      }
    }

    const spokenNeedle = norm(spokenText || '');
    if (spokenNeedle) {
      for (const plot of sorted) {
        const pName = norm(plot.nombre || '');
        const pShort = pName.replace(/^(?:campo|lote|parcela)\s+/i, '').trim();
        if (
          (pName.length >= 3 && spokenNeedle.includes(pName)) ||
          (pShort.length >= 3 && spokenNeedle.includes(pShort))
        ) {
          const pArea = Number(plot.areaTareas) || 0;
          return {
            matchedCampo: plot.nombre || null,
            area: pArea > 0 ? pArea : resolveEffectiveFarmAreaServer(farm),
          };
        }
      }
    }
  }

  return { matchedCampo: null, area: resolveEffectiveFarmAreaServer(farm) };
}

function findVarietyContext(
  candidates: string[],
  catalog: VarietyContextItem[] = []
): VarietyContextItem | undefined {
  if (!catalog || catalog.length === 0) return undefined;
  for (const raw of candidates) {
    const key = normalizeVarietyKeyServer(raw);
    if (!key) continue;
    const compact = key.replace(/\s+/g, '');
    const hit = catalog.find((v) => {
      const vk = normalizeVarietyKeyServer(v.nombre);
      return vk === key || vk.replace(/\s+/g, '') === compact;
    });
    if (hit) return hit;
  }
  return undefined;
}

function calculateEstimatedHarvestDateServer(
  fechaSiembra: string,
  cicloDias: number
): string | null {
  if (!fechaSiembra || !Number.isFinite(cicloDias) || cicloDias <= 0) return null;
  const match = fechaSiembra.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  );
  if (Number.isNaN(dt.getTime())) return null;
  dt.setUTCDate(dt.getUTCDate() + Math.round(cicloDias));
  return dt.toISOString().slice(0, 10);
}

function formatServerNumber(val: number): string {
  return new Intl.NumberFormat('es-DO', {
    minimumFractionDigits: Number.isInteger(val) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(val);
}

function formatServerMoney(val: number): string {
  return `RD$ ${new Intl.NumberFormat('es-DO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val)}`;
}

function cleanJsonResponse(raw: string | undefined): string {
  const txt = (raw ?? '{}').trim();
  return txt
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  const status = Number(err?.status || err?.code || 0);
  return (
    status === 503 ||
    status === 429 ||
    status === 500 ||
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('resource_exhausted') ||
    msg.includes('overloaded') ||
    msg.includes('timeout') ||
    msg.includes('fetch failed')
  );
}

export function formatFriendlyAiError(err: any): string {
  const msg = String(err?.message || err || '');
  const lower = msg.toLowerCase();
  if (lower.includes('gemini_api_key')) return msg;
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return 'Error de autenticación con Gemini AI. Verifica la clave en Settings > Secrets.';
  }
  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return 'El servicio de IA está experimentando alta demanda temporalmente. Reintenta en unos segundos o completa los campos manualmente en la ficha.';
  }
  if (lower.includes('429') || lower.includes('resource_exhausted')) {
    return 'Se alcanzó el límite temporal de solicitudes de IA. Espera unos segundos e intenta de nuevo.';
  }
  return msg || 'Error al procesar con inteligencia artificial.';
}

async function generateWithRetryAndFallback(
  ai: GoogleGenAI,
  buildRequest: (model: string, useLowThinking: boolean) => Parameters<typeof ai.models.generateContent>[0]
) {
  const attempts: { model: string; useLowThinking: boolean; delayMs: number }[] = [
    { model: 'gemini-4-hydrogen', useLowThinking: true, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayMs: 150 },
    { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayMs: 700 },
  ];

  let lastError: any;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      return await ai.models.generateContent(
        buildRequest(attempt.model, attempt.useLowThinking)
      );
    } catch (err: any) {
      lastError = err;
      console.warn(
        `Gemini call failed on ${attempt.model}:`,
        String(err?.message || err).slice(0, 200)
      );
      if (!isRetryableError(err) && attempt.model !== 'gemini-4-hydrogen') {
        break;
      }
    }
  }
  throw new Error(formatFriendlyAiError(lastError));
}

export async function transcribeAudioBuffer(
  audioBase64: string,
  mimeType: string,
  contextHint?: string
): Promise<string> {
  const ai = getAiClient();
  const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';
  const promptText = contextHint
    ? `Transcribe fielmente este audio en español de República Dominicana sobre fincas arroceras. Vocabulario y nombres reales posibles: ${contextHint}. Devuelve únicamente las palabras dictadas, sin explicaciones ni comillas.`
    : 'Transcribe fielmente este audio en español de República Dominicana sobre fincas arroceras (tareas, quintales, fundas, buey, caracoles, agroquímicos, fertilizantes, RD$). Devuelve únicamente las palabras dictadas, sin explicaciones ni comillas.';

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: audioBase64,
            },
          },
          {
            text: promptText,
          },
        ],
      },
    });
    const text = (response.text ?? '').trim();
    if (text) return text;
  } catch (err: any) {
    console.warn('gemini-3.5-transcribe fallback:', String(err?.message || err).slice(0, 180));
  }

  try {
    const fallbackResp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: audioBase64,
            },
          },
          {
            text: promptText,
          },
        ],
      },
      config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
    });
    return (fallbackResp.text ?? '').trim();
  } catch (err2: any) {
    console.warn('audio transcription fallback failed:', String(err2?.message || err2).slice(0, 180));
    return '';
  }
}

function isVoiceSaveAuthorizationReply(rawText: string): boolean {
  const norm = String(rawText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm || norm.length > 90) return false;
  if (
    /\b(no|nunca|cancela|cancelar|descarta|descartar|espera|todavia|aun no|falta|error|errores|cambia|cambiar|quita|quitar|elimina|eliminar|borra|borrar|corrige|corregir|agrega|agregar|anade|anadir|ponle|ponerle|modifica|modificar|edita|editar|reemplaza|reemplazar|otro gasto|otros gastos|mas gastos)\b/.test(
      norm
    )
  ) {
    return false;
  }
  if (/\d/.test(norm)) {
    return false;
  }
  return /\b(si|claro|correcto|exacto|perfecto|listo|dale|ok|okay|de acuerdo|todo bien|esta bien|bien|autorizo|autorizado|autorizada|confirmo|confirmado|guarda|guardalo|guardalos|guardala|guardalas|guardar|guardarlos|ingresa|ingresalo|ingresalos|ingresar|ingresarlos|registra|registralo|registralos|registrar|registrarlos|procede|adelante|hazlo|acepto|aceptar|apruebo|aprobado)\b/.test(
    norm
  );
}

function isCurrentDraftReadyToAuthorizeSave(
  draft: Record<string, unknown> | null | undefined
): boolean {
  if (!draft || typeof draft !== 'object') return false;
  if (Boolean(draft['needsCategoryChoice'])) return false;
  if (draft['intent'] === 'multi_gasto') {
    const items = Array.isArray(draft['multiItems']) ? (draft['multiItems'] as any[]) : [];
    return (
      items.length > 0 &&
      items.every((it) => Boolean(it?.fincaId || it?.fincaNombre)) &&
      items.every((it) => Boolean(String(it?.descripcion || it?.actividad || '').trim()))
    );
  }
  if (draft['intent'] === 'modificar_registro') {
    const spec = draft['modificationSpec'] as VoiceModificationSpec | null | undefined;
    return Boolean(spec && spec.status === 'ready' && spec.targetId && draft['isComplete']);
  }
  return Boolean(draft['isComplete']);
}

function buildAuthorizedDraftResponse(
  draft: Record<string, unknown>,
  spokenText: string
) {
  return {
    ...draft,
    recognizedTranscript: spokenText,
    missingFields: [],
    isComplete: true,
    needsCategoryChoice: false,
    suggestedCategories: [],
    confirmSaveRequested: true,
  };
}

function looksLikeVoiceDataQuery(
  rawText: string,
  currentDraft: Record<string, unknown> | null | undefined
): boolean {
  if (currentDraft && currentDraft['intent'] && currentDraft['intent'] !== 'consulta_datos') {
    return false;
  }
  const norm = String(rawText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) return false;
  // Never hijack explicit navigation or modification commands
  if (
    /\b(llevame|ir a|ve a|abre el modulo|abre la pantalla|abre la pestana de|muestrame la pantalla|quiero ver el modulo|pasa a|entra a|cambia a la pantalla|cambia a la pestana|cierra el asistente|salir del asistente)\b/.test(
      norm
    )
  ) {
    return false;
  }
  if (
    /\b(modifica|modificar|edita|editar|corrige|corregir|cambia el|cambia la|cambia los|cambiar el|cambiar la|actualiza el gasto|actualiza la aplicacion|actualiza el gasoil|actualiza la produccion|actualiza la fecha|actualiza el precio|ponle a|cambiame)\b/.test(
      norm
    ) &&
    !/\b(cual fue|cuando|en que fecha|que porcentaje|cuanto|dime)\b/.test(norm)
  ) {
    return false;
  }
  if (
    /\b(ingresa|ingresame|registra|registrame|agrega|agregame|anade|crea|abre|cambia|actualiza|pague|pagamos|gaste|compre\s+\d+\s+(?:fundas|sacos|galones|quintales|litros)\s+a\s+\d+)\b/.test(
      norm
    ) &&
    !/\b(verifica|consulta|busca|buscame|dime|cuales son|que gastos|cuanto he|cuantos .* compre|en que fecha|cuando compre|cual fue la fecha|cuando se sembro|que porcentaje|que me representa|cuanto representa)\b/.test(
      norm
    )
  ) {
    return false;
  }
  if (
    /\b(recibo\s*(?:numero|nro|no\.?|#)?\s*\d+|rec-\d+)\b/.test(norm) &&
    !/\b(genera|generame|haz|hazme|crea|creame|prepara|preparame|emite|emiteme)\b/.test(norm)
  ) {
    return true;
  }
  return /\b(verifica|verificar|consulta|consultar|busca|buscame|buscar|cuales son los gastos|que gastos|gastos registrados|en cada finca|por independiente|cuantos quintales|cuantas fundas|cuantos galones|cuanto he gastado|cuanto he invertido|cuanto llevo|en que fecha|cuando compre|cual fue la fecha|cuando se sembro|cuando sembraron|cuando se hizo la compra|fecha de siembra|fecha en que se|que monto hizo|cuanto hizo|cuanto me costo|cuanto costo|dime cuanto|dime cuales|dime en que|que porcentaje|en porcentaje|porcentaje del costo|que me representa|cuanto me representa|cuanto representa|costo general de produccion|costo de produccion|costo por tarea|cuanto me dejo|beneficio neto|margen|eficiencia de la bomba)\b/.test(
    norm
  );
}

function looksLikeVoiceGenerationCommand(
  rawText: string,
  currentDraft: Record<string, unknown> | null | undefined
): boolean {
  if (
    currentDraft &&
    currentDraft['intent'] &&
    !['consulta_datos', 'generar_contenido'].includes(String(currentDraft['intent']))
  ) {
    return false;
  }
  const norm = String(rawText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) return false;
  if (
    /\b(ingresa|ingresame|registra|registrame|crea la finca|crear finca|crea una finca|crea el campo|agrega otro gasto|agregame otro gasto|recibo|constancia de pago|comprobante de pago|archivo de pago)\b/.test(
      norm
    )
  ) {
    return false;
  }
  const hasGenVerb =
    /\b(genera|generame|generar|creame|elabora|elaborame|redacta|redactame|prepara|preparame|arma|armame|disena|disename|calculame|exporta|exportame|descarga|descargame|hazme|haz un|haz una|dame un|dame una)\b/.test(
      norm
    );
  const hasGenTarget =
    /\b(plan|calendario|cronograma|programa|reporte|informe|comparativo|comparativa|proyeccion|punto de equilibrio|rentabilidad|analisis|resumen|tabla|pdf|excel|respaldo|backup|nota|bitacora|estrategia|recomendacion|guia|presupuesto)\b/.test(
      norm
    );
  return hasGenVerb && hasGenTarget;
}

export async function parseVoiceOperation(params: {
  transcript?: string;
  audioBase64?: string;
  audioMimeType?: string;
  farms: FarmContextItem[];
  varietiesCatalog?: VarietyContextItem[];
  currentDraft?: Record<string, unknown> | null;
  todayIso: string;
  askExpenseCategoryMode?: 'smart' | 'always';
  activeFarmId?: string | null;
  activeFarmName?: string | null;
}) {
  if (
    params.transcript &&
    params.currentDraft &&
    isCurrentDraftReadyToAuthorizeSave(params.currentDraft) &&
    isVoiceSaveAuthorizationReply(params.transcript)
  ) {
    return buildAuthorizedDraftResponse(params.currentDraft, params.transcript.trim());
  }

  if (params.transcript && looksLikeVoiceGenerationCommand(params.transcript, params.currentDraft)) {
    return {
      recognizedTranscript: params.transcript.trim(),
      intent: 'generar_contenido' as const,
      fincaNombre: null,
      fincaId: null,
      areaTotalTareas: null,
      variedadesList: [],
      encargado: null,
      fechaSiembra: null,
      fecha: params.todayIso,
      productoComercial: null,
      cantidadProducto: null,
      precioUnitarioProducto: null,
      areaTratada: null,
      tarifaServicioPorTarea: null,
      galonesConsumidos: null,
      precioPorGalon: null,
      quintalesProducidos: null,
      precioPorQuintal: null,
      missingFields: [],
      followUpQuestion: null,
      summaryText: params.transcript.trim(),
      isComplete: false,
      needsCategoryChoice: false,
      suggestedCategories: [],
      confirmSaveRequested: false,
      multiItems: [],
    };
  }

  if (params.transcript && looksLikeVoiceDataQuery(params.transcript, params.currentDraft)) {
    return {
      recognizedTranscript: params.transcript.trim(),
      intent: 'consulta_datos' as const,
      fincaNombre: null,
      fincaId: null,
      areaTotalTareas: null,
      variedadesList: [],
      encargado: null,
      fechaSiembra: null,
      fecha: params.todayIso,
      productoComercial: null,
      cantidadProducto: null,
      precioUnitarioProducto: null,
      areaTratada: null,
      tarifaServicioPorTarea: null,
      galonesConsumidos: null,
      precioPorGalon: null,
      quintalesProducidos: null,
      precioPorQuintal: null,
      missingFields: [],
      followUpQuestion: null,
      summaryText: params.transcript.trim(),
      isComplete: false,
      needsCategoryChoice: false,
      suggestedCategories: [],
      confirmSaveRequested: false,
      multiItems: [],
    };
  }

  const ai = getAiClient();
  const categoryMode: 'smart' | 'always' =
    params.askExpenseCategoryMode === 'always' ? 'always' : 'smart';
  const varietiesCatalog = Array.isArray(params.varietiesCatalog)
    ? params.varietiesCatalog
    : [];
  const normalizedFarms: FarmContextItem[] = params.farms.map((f) => ({
    ...f,
    areaTotalTareas: resolveEffectiveFarmAreaServer(f),
  }));
  const activeFarm =
    params.activeFarmId && params.activeFarmId !== 'all'
      ? normalizedFarms.find((f) => f.id === params.activeFarmId) || null
      : null;

  const systemInstruction = `Eres un asistente experto de extracción de datos para fincas arroceras en República Dominicana (moneda RD$, superficie en tareas).
Tu trabajo es convertir el dictado del usuario en un objeto JSON estructurado cuyos campos llenen automáticamente el formulario de la aplicación.

REGLA #1 (OBLIGATORIA):
SIEMPRE debes rellenar TODOS los campos específicos del JSON (números y textos) con los datos detectados. NUNCA menciones un número o nombre solo en summaryText sin asignarlo a su campo JSON correspondiente (ej. si dice "Laurel, 85 tareas", DEBES poner fincaNombre="Laurel" y areaTotalTareas=85; si dice "10 fundas de urea a 1400 pesos", DEBES poner productoComercial="Urea", categoriaProducto="Fertilizantes", cantidadProducto=10, unidadProducto="fundas", precioUnitarioProducto=1400).
Los campos que NO se hayan mencionado todavía déjalos en null (o [] para listas). NO inventes datos no dichos. Si no se dijo la fecha de una operación, usa hoy (${params.todayIso}).

REGLA #2 (BORRADOR PREVIO):
Si existe un borrador previo (currentDraft), CONSERVA intactos todos los campos ya completados en currentDraft y agrega/actualiza solo los nuevos datos aportados ahora.

REGLA #3 (INTENTS Y CAMPOS INDISPENSABLES — JERARQUÍA ESTRICTA FINCA VS CAMPO):
MUY IMPORTANTE: En este sistema existe una diferencia estricta entre:
- **FINCA** (la pestaña principal, ej. "Las Gordas", "Laurel y los 21", "Laurel").
- **CAMPO / LOTE / PARCELA** (subdivisiones internas que viven DENTRO de una sola finca, nunca como pestañas separadas).
1. "crear_finca" (SOLO cuando se quiere abrir/crear una **FINCA NUEVA** que no existe en "Fincas actualmente registradas", ej: "quiero crear la finca Las Gordas con 143 tareas en dos campos...", "vamos a abrir la finca Nueva"):
   - Si el usuario está pidiendo agregar o crear un **campo/lote** DENTRO de una finca ya existente (ej. "en Laurel créame un campo", "agrega el campo La 58 dentro de Las Gordas") o en la pestaña activa, NO uses "crear_finca": usa SIEMPRE "actualizar_finca" con "camposList"!
   - Si se trata de una finca nueva con 1 o varios campos (ej. "crea la finca Las Gordas con 143 tareas manejada con dos campos: Campo A de 70 y Campo B de 73"), crea UNA SOLA finca (fincaNombre = "Las Gordas", areaTotalTareas = 143) y pon TODOS sus campos internos en "camposList" ([{nombre, areaTareas, variedad, etapa}]).
   - Campos: fincaNombre, areaTotalTareas (número de tareas totales; si dio camposList y no dio total, súmalos), camposList (subdivisiones dentro de esta finca), variedadesList (ej. ["Robusta", "Juma 69-20"]), encargado, etapa (ej. "1ra Etapa"), fechaSiembra (YYYY-MM-DD, interpreta "hoy" como ${params.todayIso}), propietario, direccion, telefono, porcentajeEncargado, campo.
   - Indispensables (en este orden de prioridad): 1) fincaNombre, 2) areaTotalTareas (>0, o suma de camposList > 0), 3) variedadesList (al menos 1 variedad de arroz), 4) fechaSiembra, 5) encargado.
2. "aplicacion" (aplicar fertilizante, herbicida, insecticida, fungicida o agroquímico, con o sin servicio por tarea):
   - Separa SIEMPRE producto (productoComercial, categoriaProducto="Fertilizantes" o "Agroquímicos" o categoría personalizada, cantidadProducto, unidadProducto, precioUnitarioProducto) del servicio de aplicación (tarifaServicioPorTarea, costoServicioTotal, areaTratada) y registra la labor en "actividad" si la menciona.
   - RECONOCIMIENTO AUTOMÁTICO DE TAREAS: Cada finca y campo registrado ya tiene sus tareas conocidas (${activeFarm ? `la pestaña abierta "${activeFarm.nombre}" tiene ${activeFarm.areaTotalTareas} tareas${activeFarm.campos?.length ? ` distribuidas en ${activeFarm.campos.map((c) => `${c.nombre}: ${c.areaTareas} ta`).join(', ')}` : ''}` : 'ver Fincas actualmente registradas'}). Si el usuario indica dónde aplicarlo (por finca, pestaña activa o sub-campo específico) y NO dicta otra área distinta, ASIGNA AUTOMÁTICAMENTE las tareas de ese campo/finca a "areaTratada" (aunque no haya mencionado tarifa de servicio). NUNCA vuelvas a preguntar cuántas tareas son si la finca o campo ya tiene tareas registradas.
   - Indispensables: fincaNombre, productoComercial, cantidadProducto, precioUnitarioProducto.
   - OJO: "urea", "triple 15", "abono", "herbicida", "glifosato" son productoComercial, NO son variedad de arroz. Respeta literalmente el nombre de la variedad o labor nueva que diga el usuario aunque no la conozcas.
3. "gasto" (gastos generales y labores agrícolas):
   - Renglones base sugeridos (categoriaGasto): ${EXPENSE_CATEGORIES.join(', ')} (también puedes usar la categoría personalizada que el usuario pida).
   - Campos: fincaNombre, campo, categoriaGasto, actividad (labor agrícola exacta mencionada por el usuario, ej. "Arada de tractor", "Deshierbe de muros", "Pala de agua", "Chapeo de diques", etc.), needsCategoryChoice, suggestedCategories (2 a 3 opciones), descripcion, cantidadProducto, unidadProducto, precioUnitarioProducto, proveedor, areaTotalTareas.
   - COBRO POR TAREA (MUY IMPORTANTE): Si el usuario dicta una labor o gasto con precio POR TAREA (ej. "regístrame arada de tractor a 600 pesos por tarea", "rastra a 400 la tarea", "chapeo a 300 por tarea"):
     * Pon precioUnitarioProducto = tarifa por tarea (ej. 600) y unidadProducto = "tarea".
     * Pon actividad = labor mencionada (ej. "Arada de tractor") y descripcion = labor mencionada (ej. "Arada de tractor").
     * Si el usuario menciona cuántas tareas tiene el campo en esa misma frase (ej. "tenemos 143 tareas, regístrame arada de tractor a 600 pesos por tarea") o indica una cantidad específica (ej. "para 80 tareas"), pon ese número en cantidadProducto (y también en areaTotalTareas si está indicando el tamaño del campo actual).
     * Si menciona un sub-campo específico dentro de la finca (ej. "en el campo La 58"), usa las tareas de ese sub-campo. Si NO dijo otra cantidad y la finca/pestaña abierta tiene área registrada > 0 (${activeFarm && activeFarm.areaTotalTareas > 0 ? `${activeFarm.areaTotalTareas} tareas` : 'ver área de la finca'}), ASIGNA AUTOMÁTICAMENTE cantidadProducto = ese total de tareas (ej. 78 o 143) y calcula el valor exacto en summaryText y followUpQuestion (ej. "Arada de tractor: 78 tareas × RD$ 600.00 = RD$ 46,800.00").
     * Solo pregunta cuántas tareas son cuando la finca/pestaña seleccionada tenga 0 tareas registradas Y el usuario no haya dicho cuántas son.
   - Indispensables: fincaNombre, descripcion, precioUnitarioProducto, categoriaGasto confirmado (cuando needsCategoryChoice=false), y cantidadProducto (>0) cuando unidadProducto="tarea".
   - CLASIFICACIÓN DE RENGLÓN (MODO ACTUAL: "${categoryMode === 'always' ? 'PREGUNTAR SIEMPRE' : 'INTELIGENTE'}"):
     * Si MODO ACTUAL es "INTELIGENTE":
       - Gastos OBVIOS/INEQUÍVOCOS (ej. "arada"/"arada de tractor"/"rastra"/"fangueo"/"nivelación"/"rotavator"/"preparación de terreno" -> "Preparación de terreno", "semilla"/"semillas" -> "Semillas", "arrendamiento"/"renta de tierra" -> "Arrendamiento", "agua"/"riego" -> "Agua", "gasoil"/"diésel" -> "Gasoil", "fertilizante"/"urea"/"abono" -> "Fertilizantes", "herbicida"/"insecticida"/"fungicida"/"agroquímico" -> "Agroquímicos", "cosecha"/"cosechadora"/"corte de arroz" -> "Cosecha", "interés"/"financiamiento" -> "Financiamiento"): asigna directamente categoriaGasto, pon needsCategoryChoice=false y suggestedCategories=[].
       - Labores o gastos AMBIGUOS o GENERALES que pueden ir en más de un renglón (ej. "pago de jornales", "arreglo de muros y canales", "trabajo de peones", "mano de obra", "chapeo", "mantenimiento", "flete o acarreo", "materiales", "alquiler de equipo", "trabajo en el campo", "reparación"): NO adivines ni pongas "Otros gastos" por defecto. Pon needsCategoryChoice=true, categoriaGasto=null, isComplete=false, agrega "Renglón del gasto" a missingFields, y en suggestedCategories propón 2 o 3 renglones de EXPENSE_CATEGORIES que mejor encajen (por ejemplo para muros/peones: ["Preparación de terreno", "Limpieza manual", "Otros gastos"]). En followUpQuestion pregunta claramente mencionando esas 2 o 3 opciones.
     * Si MODO ACTUAL es "PREGUNTAR SIEMPRE":
       - Si es un gasto nuevo (o currentDraft aún no tiene categoriaGasto elegido), SIEMPRE pon needsCategoryChoice=true, categoriaGasto=null, isComplete=false, agrega "Renglón del gasto" a missingFields, y propón 2 o 3 opciones en suggestedCategories (colocando primero la más probable y 1 o 2 alternativas válidas).
     * Cuando el borrador previo (currentDraft) tenía needsCategoryChoice=true y el usuario ahora responde eligiendo un renglón (por nombre, o diciendo "la primera", "la segunda", "el tercero", "en limpieza", etc.):
       - Asigna ese renglón a categoriaGasto, pon needsCategoryChoice=false, suggestedCategories=[], quita "Renglón del gasto" de missingFields, y conserva intactos descripcion, fincaNombre, actividad, cantidadProducto, unidadProducto y precioUnitarioProducto de currentDraft.
3B. "multi_gasto" (VARIOS GASTOS EN UN SOLO DICTADO O NARRACIÓN CONTINUA DE 2, 10, 12 O MÁS GASTOS):
   - ÚSALO SIEMPRE que el usuario narre **2 o más gastos/labores** en una misma frase o en turnos seguidos (puede dictar 3, 10, 12, 15, 25 o más gastos de corrido; ej: "Ingrésame un gasto en la Finca de Las Gordas de control de ratas, también agrégame otro gasto de aplicación de control de caracoles, agrégame otro gasto de nivelación con buey..."), O cuando currentDraft ya sea "gasto" o "multi_gasto" y el usuario diga "también agrégame otro gasto...", "y otro gasto de...", o complete precios/cantidades/fincas de la lista "multiItems".
   - CAPACIDAD ALTA (MUY IMPORTANTE): Extrae **ABSOLUTAMENTE TODOS** los gastos dictados (sean 2, 10, 12, 20 o más) como elementos individuales en "multiItems" en el mismo orden en que fueron dictados. NUNCA resumas, agrupes, fusiones ni omitas gastos de una lista larga.
   - Si currentDraft tenía intent="gasto" (1 gasto previo) y ahora dicta más gastos, convierte intent a "multi_gasto" conservando el gasto previo como multiItems[0] y agregando TODOS los nuevos gastos en multiItems.
   - En "multi_gasto", pon SIEMPRE needsCategoryChoice=false (clasifica cada ítem automáticamente en categoriaGasto sin interrumpir con preguntas de categoría).
   - AUTOCORRECCIONES AL HABLAR (MUY IMPORTANTE): Si el usuario se corrige en voz alta (ej. "gasto de control o mejor dicho de nivelación con buey", "perdón, quise decir rastra", "no, ponlo de 1500 mejor"), toma ÚNICAMENTE la versión corregida final ("Nivelación con buey"), descartando el error previo ("control").
   - HERENCIA DE FINCA: Si menciona una finca en el primer gasto (ej. "en la Finca de Las Gordas") y los gastos siguientes no nombran otra finca, TODOS heredan esa finca ("Las Gordas") o la pestaña abierta (${activeFarm ? `"${activeFarm.nombre}"` : 'si hay una'}).
   - Cada elemento en "multiItems" representa un gasto distinto con:
     * fincaNombre, campo, etapa, fecha (${params.todayIso} si no dijo fecha)
     * actividad (labor exacta limpia, ej. "Control de ratas", "Aplicación de control de caracoles", "Nivelación con buey") y descripcion (descripción clara)
     * categoriaGasto (clasifica inteligentemente dentro de ${EXPENSE_CATEGORIES.join(', ')}: ej. control de ratas/plagas -> "Agroquímicos", aplicación de control/fumigación -> "Aplicaciones", nivelación con buey/arada/rastra/fangueo/preparación -> "Preparación de terreno", chapeo/deshierbe -> "Limpieza manual", agua/riego -> "Agua", gasoil -> "Gasoil", semillas -> "Semillas", fertilizantes/urea -> "Fertilizantes", cosecha -> "Cosecha")
     * cantidadProducto (si es por tarea, asigna las tareas de esa finca/campo si están registradas; si no dio cantidad y no es por tarea, déjalo null o 1), unidadProducto ("tarea" si es por tarea, sino "unidad" o la mencionada), precioUnitarioProducto (SOLO si dijo un monto/tarifa; si NO mencionó precio todavía, déjalo en null — NUNCA inventes precios).
   - ACTUALIZACIONES CONVERSACIONALES SOBRE "multiItems": Si currentDraft ya es "multi_gasto" y el usuario dicta:
     * Más gastos ("agrega otro de limpieza de muros", o dicta 5 gastos más) -> CONSERVA TODOS los ítems anteriores de currentDraft.multiItems sin borrar ni uno solo y añade TODOS los nuevos al final.
     * Precios o tarifas ("el primero fue de 2500, el segundo 1800 y la nivelación 4000", "ponle 300 por tarea a nivelación con buey") -> actualiza únicamente esos ítems dentro de multiItems y conserva intactos los demás.
     * Eliminar un ítem ("quita el segundo", "elimina el de caracoles") -> elimínalo de multiItems.
     * Confirmación / Autorización por voz ("sí", "autorizo", "guárdalos", "ingrésalos", "confirmo", "listo", "dale") -> CONSERVA intactos TODOS los multiItems de currentDraft y pon confirmSaveRequested=true.
   - En followUpQuestion para "multi_gasto", mantén la respuesta breve (máximo 2 frases cortas, sin leer 12 ítems uno por uno): indica cuántos gastos nuevos quedaron preparados para revisar en el resumen de pantalla y pregunta claramente si autoriza guardarlos por voz.
4. "gasoil" (combustible/diésel en bombas o tractores):
   - Campos: fincaNombre, equipo, galonesConsumidos, precioPorGalon, horometroInicial, horometroFinal, areaTratada, actividad, descripcion.
   - Indispensables: fincaNombre, equipo, galonesConsumidos, precioPorGalon.
5. "produccion" (cosecha, quintales, venta a factoría):
   - Campos: fincaNombre, quintalesProducidos, precioPorQuintal, areaTratada, variedad, campo.
   - Indispensables: fincaNombre, quintalesProducidos, precioPorQuintal.
6. "adelanto" (avance o dinero entregado al encargado):
   - Campos: fincaNombre, descripcion, precioUnitarioProducto (monto en RD$).
   - Indispensables: fincaNombre, precioUnitarioProducto.
7. "cambiar_finca" (cuando el usuario pida abrir, navegar o cambiar a la pestaña de una finca YA EXISTENTE en la lista, ej: "abre la finca Laurel", "cambia a Parcela Norte"):
   - Solo si esa finca YA existe en "Fincas actualmente registradas" y el usuario quiere verla/abrirla sin registrar un gasto o siembra nueva. (Si la finca NO existe todavía, usa "crear_finca").
   - Pon fincaNombre con el nombre exacto de la finca, isComplete = true, missingFields = [], y en followUpQuestion escribe "Abriendo la pestaña de <fincaNombre>."
8. "ver_resumen_general" (cuando el usuario pida ver el resumen conjunto de todas las fincas, ej: "dame el resumen general de todas las fincas", "quiero ver el resultado de todas las fincas en conjunto"):
   - Pon intent = "ver_resumen_general", isComplete = true, missingFields = [], y en followUpQuestion escribe "Abriendo el resumen general de todas las fincas."
9. "actualizar_finca" (cuando se configura una finca existente o cuando se agregan/dividen CAMPOS internos dentro de la finca abierta o mencionada, ej. "en esta pestaña tenemos 143 tareas con 2 campos...", "agrega el campo La 58 de 58 tareas dentro de Las Gordas", "en Laurel créame el campo Sur de 40 tareas", "ponle 143 tareas a esta finca", "cámbiale el nombre a El Laurel", "la fecha de siembra es...", "sembramos Juma 6920 el..."):
   - REGLA CRÍTICA: Si el usuario quiere registrar/agregar/dividir campos dentro de la pestaña activa (${activeFarm ? `"${activeFarm.nombre}"` : 'si hay una abierta'}) o dentro de una finca existente mencionada por nombre, usa SIEMPRE intent = "actualizar_finca" apuntando a esa finca (fincaId / fincaNombre) y pon los campos internos en "camposList" (cada uno con nombre y areaTareas). NUNCA uses "crear_finca" para agregar un campo a una finca existente.
   - Solo úsalo si NO está registrando un gasto, aplicación, gasoil, producción o adelanto en la misma frase. (Si dice "tenemos 143 tareas y regístrame arada...", usa el intent de la operación "gasto" y pon 143 tanto en cantidadProducto como en areaTotalTareas).
   - Si currentDraft ya era una operación ("gasto", "aplicacion", etc.) esperando "Cantidad de tareas" y el usuario responde "tenemos 143 tareas" o "143", CONSERVA el intent de currentDraft y completa cantidadProducto (o areaTratada) con 143 y areaTotalTareas con 143.
   - Si el usuario indica variedad y ciclo (ej. "Juma 6920 con ciclo de 120 días"), pon cicloDias = 120 y si da fechaSiembra calcula fechaEstCosecha sumando cicloDias.
10. "agregar_variedad" (cuando el usuario pida agregar o guardar una variedad y su ciclo en días al catálogo del sistema, ej. "agrega la variedad Juma 6920 con ciclo de 120 días", "guarda la variedad Robusta de 125 días"):
   - Campos: variedad (o variedadesList = [nombre]), cicloDias (número entero de días, ej. 120).
   - Indispensables: variedad y cicloDias (>0).
11. "consulta_datos" (cuando el usuario PREGUNTE o pida BUSCAR/VERIFICAR información ya registrada o análisis/porcentajes del negocio, ej: "cuál fue la fecha en que se hizo la compra de la semilla de Las Gordas", "cuál fue la fecha en la que se sembró el campo de la 30", "qué me representa ahora mismo la semilla en porcentaje del costo general de producción", "cuáles son los gastos que he registrado en cada finca por independiente", "cuántos quintales compré de semilla en Las Gordas"):
   - Pon intent = "consulta_datos", missingFields = [], isComplete = false, confirmSaveRequested = false.
   - NO intentes registrar un gasto nuevo cuando el usuario está preguntando o verificando compras/gastos/fechas/porcentajes.
12. "navegar_app" (cuando el usuario pida IR A, ABRIR, PASAR A o VER cualquier módulo, pantalla o pestaña de la aplicación por voz, ej: "llévame a gastos", "abre aplicaciones en Las Gordas", "ve al reloj de la bomba", "muéstrame el clima", "abre reportes", "quiero ver liquidación", "abre la papelera de reciclaje", "ve a configuración", "llévame a bitácora", "muéstrame todas las fincas"):
   - Pon intent = "navegar_app", isComplete = true, missingFields = [].
   - Asigna navigationMenu exactamente a uno de:
     * "inicio" (Dashboard / Resumen / Inicio / Panel principal)
     * "gastos" (Gastos, Aplicaciones, Gasoil, o Financiamiento; especifica navigationSubTab = "gastos" | "aplicaciones" | "gasoil" | "financiamiento")
     * "ingresos" (Ingresos, Producción, Cosecha, o Liquidación; especifica navigationSubTab = "produccion" | "liquidacion")
     * "parcelas" (Fincas / Parcelas / Campos / Variedades)
     * "bitacora" (Bitácora diaria / Reportes del encargado)
     * "reloj_bomba" (Reloj de bomba / Bomba Iseki / Control de bombeo)
     * "clima" (Clima / Lluvia / Pronóstico)
     * "reportes" (Reportes / PDF / Exportar)
     * "consultas_ia" (Consultas IA / Historial de IA)
     * "notificaciones" (Notificaciones / Recordatorios / Alertas programadas)
     * "papelera" (Papelera / Reciclaje / Eliminados)
     * "configuracion" (Configuración / Ajustes / Usuarios / Respaldos)
   - Si nombró una finca existente, ponla en fincaNombre/fincaId y pon navigationScopeMode = "farm". Si pidió ver todas las fincas o resumen general, pon navigationScopeMode = "general_all". Si no nombró finca ni "todas", pon navigationScopeMode = "keep".
   - Si el usuario dijo explícitamente "y cierra el asistente" / "sal del micrófono", pon closeVoiceModal = true; si no, false.
13. "modificar_registro" (cuando el usuario pida MODIFICAR, EDITAR, CORREGIR o CAMBIAR un dato específico de un gasto, compra, aplicación, gasoil, producción, finca o campo/lote YA EXISTENTE en el sistema en lenguaje natural, ej: "modifica el gasto de semilla de Las Gordas y ponle 3200 pesos", "cambia la fecha del gasto de nivelación con buey al 10 de abril", "corrige el precio del gasoil de ayer a 295", "cambia el encargado de Las Gordas a Pedro", "actualiza la variedad del campo de la 30 a Juma 69-20", "cambia el monto de la compra de urea a 18000", o si el borrador previo ya era "modificar_registro" esperando confirmar cuál candidato editar o ajustando algún campo):
   - Pon intent = "modificar_registro", missingFields = [], isComplete = false.
   - Conserva el texto íntegro del usuario en recognizedTranscript para que el servidor busque los registros reales y prepare la vista previa Antes -> Después para confirmar por voz.
   - OJO: Si solo quiere abrir la pestaña de una finca para verla -> usa "navegar_app" (o "cambiar_finca"). Si quiere agregar nuevos campos internos a una finca -> "actualizar_finca". Si quiere editar/corregir un registro existente o un atributo puntual -> "modificar_registro".
14. "generar_contenido" (cuando el usuario pida GENERAR, CREAR, ELABORAR, PREPARAR o EXPORTAR por voz un plan agronómico, cronograma de fertilización/riego/plagas, reporte comparativo, proyección de cosecha o punto de equilibrio, recomendación técnica, nota para bitácora, reporte PDF general o respaldo Excel, ej: "genérame un plan de fertilización para Las Gordas", "hazme un comparativo de gastos entre fincas", "genera una proyección de cosecha para Laurel", "descarga el respaldo Excel"):
   - Pon intent = "generar_contenido", missingFields = [], isComplete = false, confirmSaveRequested = false.
   - Conserva el texto íntegro en recognizedTranscript. NUNCA uses "crear_finca" ni "gasto" cuando el usuario pide generar un plan, informe, proyección, PDF o Excel.
15. "generar_recibo" (SOLO cuando el usuario pida exclusivamente generar una CONSTANCIA DE PAGO, RECIBO DE PAGO o ARCHIVO DE PAGO para enviarle a un proveedor SIN pedir registrar/ingresar un gasto nuevo en la contabilidad, ej: "genérame un recibo de pago para Agroservicios Gosén de 59 tareas con dron a 60 pesos en Los Caborises", "dame un archivo de constancia de pago para el proveedor"):
   - Pon intent = "generar_recibo", missingFields = [], isComplete = true, confirmSaveRequested = false.
   - Extrae proveedor, fincaNombre, modalidadAplicacion ("Aplicación con Dron", "Aplicación Terrestre", etc.), tipoTerreno (ej. "Bajo riego / Fango", "Terreno seco"), areaTratada/cantidadProducto, tarifaServicioPorTarea/precioUnitarioProducto, descripcion/actividad, fecha.
   - OJO: Si el usuario dice "ingrésame/regístrame un gasto... y genérame el recibo/archivo de pago" (pide registrar el gasto Y también el recibo), usa intent="gasto" (o "aplicacion") y pon quiereRecibo=true, modalidadAplicacion, tipoTerreno y proveedor para que primero se guarde el gasto y al instante se muestre/ofrezca el recibo en PDF o Excel 8.5×11!
   - Siempre que detectes en cualquier gasto/aplicación detalles como "con dron", "terrestre", "bomba", "tipo de terreno seco/fango", o proveedor, rellena modalidadAplicacion, tipoTerreno y proveedor aunque no diga la palabra "recibo".

REGLA #4 (AISLAMIENTO DE PESTAÑA ACTIVA, ÁREA EN TAREAS Y MODO CONVERSACIONAL):
- Pestaña de finca actualmente abierta: ${activeFarm ? `"${activeFarm.nombre || 'Campo sin nombre'}" (id: ${activeFarm.id}, área reconocida: ${activeFarm.areaTotalTareas} tareas${activeFarm.campos?.length ? `, lotes: ${activeFarm.campos.map((c) => `${c.nombre || 'Lote'}: ${c.areaTareas} tareas`).join(', ')}` : ''})` : 'Ninguna fija (Resumen general de todas las fincas)'}.
- Si hay una pestaña de finca abierta (${activeFarm ? (activeFarm.nombre || 'esta finca') : 'ninguna'}) y el usuario dicta una operación ("gasto", "aplicacion", "gasoil", "produccion", "adelanto") SIN mencionar otra finca diferente: ASIGNA AUTOMÁTICAMENTE fincaNombre="${activeFarm ? activeFarm.nombre : ''}", usa sus tareas reconocidas (${activeFarm ? activeFarm.areaTotalTareas : 0} ta, o las del sub-campo nombrado), y NO pongas "Finca" ni "Área tratada" ni "Cantidad de tareas" en missingFields.
- Si falta algún campo indispensable (o si needsCategoryChoice=true en un gasto):
  - Pon TODOS los campos que aún faltan en missingFields (incluyendo "Renglón del gasto" cuando needsCategoryChoice=true, o "Cantidad de tareas" cuando es cobro por tarea y la pestaña tiene 0 tareas).
  - Pon isComplete = false.
  - En followUpQuestion, haz UNA SOLA PREGUNTA breve, amable y natural para el siguiente dato prioritario que falta. Si needsCategoryChoice=true, pregunta en cuál de las 2 o 3 opciones de suggestedCategories desea colocar el gasto (ej: "¿En cuál de estos renglones debo colocar este gasto: Preparación de terreno, Limpieza manual u Otros gastos?").
- Si todo lo indispensable ya está completo y needsCategoryChoice=false:
  - missingFields = [], isComplete = true.
  - En followUpQuestion escribe una frase breve indicando el valor total exacto calculado y pidiendo confirmación, por ejemplo: "Arada de tractor en ...: 143 tareas × RD$ 600.00 = RD$ 85,800.00. ¿Confirmas que guarde este registro?".
- Si el borrador previo (currentDraft) ya tenía isComplete = true y el usuario dice "sí", "guardar", "confirmo", "dale", "listo": pon confirmSaveRequested = true.

Variedades y ciclos registrados en el sistema (úsalos para calcular automáticamente fechaEstCosecha = fechaSiembra + cicloDias):
${varietiesCatalog.length > 0 ? JSON.stringify(varietiesCatalog) : '[] (ninguna registrada aún; si el usuario menciona un ciclo en días ponlo en cicloDias)'}

Fincas actualmente registradas:
${JSON.stringify(normalizedFarms)}

Borrador previo:
${params.currentDraft ? JSON.stringify(params.currentDraft) : 'ninguno'}
`;

  const parts: any[] = [];
  if (params.audioBase64) {
    const cleanMime = (params.audioMimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    parts.push({
      inlineData: {
        mimeType: cleanMime,
        data: params.audioBase64,
      },
    });
    parts.push({
      text: params.transcript
        ? `Escucha directamente el audio en español (transcripción preliminar de apoyo: "${params.transcript}"). Si alguna palabra o número de la transcripción preliminar difiere del audio o de las fincas/campos registrados, corrígelo usando lo que escuchas en el audio, pon la transcripción fiel en recognizedTranscript y rellena TODOS los campos JSON correspondientes.`
        : 'Escucha el audio en español, transcríbelo literalmente en recognizedTranscript, y rellena TODOS los campos JSON correspondientes.',
    });
  } else {
    parts.push({
      text: `Texto dictado por el usuario: "${params.transcript || ''}". Extrae y asigna cada dato a su campo JSON correspondiente.`,
    });
  }

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      recognizedTranscript: {
        type: Type.STRING,
        description: 'Transcripción literal de lo que dijo el usuario.',
      },
      intent: {
        type: Type.STRING,
        enum: [
          'crear_finca',
          'actualizar_finca',
          'agregar_variedad',
          'aplicacion',
          'gasto',
          'multi_gasto',
          'gasoil',
          'produccion',
          'adelanto',
          'cambiar_finca',
          'ver_resumen_general',
          'consulta_datos',
          'generar_contenido',
          'generar_recibo',
          'navegar_app',
          'modificar_registro',
        ],
        description: 'Tipo de acción agrícola, consulta de datos, generación con IA, recibo/constancia de pago, navegación completa de la app o modificación de un registro existente.',
      },
      navigationMenu: {
        type: Type.STRING,
        nullable: true,
        enum: [
          'inicio',
          'gastos',
          'ingresos',
          'parcelas',
          'bitacora',
          'reloj_bomba',
          'clima',
          'reportes',
          'consultas_ia',
          'notificaciones',
          'papelera',
          'configuracion',
        ],
        description: 'Solo para intent="navegar_app": menú destino de la aplicación.',
      },
      navigationSubTab: {
        type: Type.STRING,
        nullable: true,
        description:
          'Solo para intent="navegar_app": subpestaña cuando navigationMenu es "gastos" ("gastos"|"aplicaciones"|"gasoil"|"financiamiento") o "ingresos" ("produccion"|"liquidacion").',
      },
      navigationScopeMode: {
        type: Type.STRING,
        nullable: true,
        enum: ['farm', 'general_all', 'keep'],
        description: 'Solo para intent="navegar_app": si cambia a una finca específica, todas las fincas, o mantiene la vista actual.',
      },
      closeVoiceModal: {
        type: Type.BOOLEAN,
        nullable: true,
        description: 'true solo si el usuario pidió explícitamente cerrar el asistente al navegar.',
      },
      fincaNombre: {
        type: Type.STRING,
        nullable: true,
        description: 'Nombre de la finca o campo mencionado (ej. Laurel, Campo Norte).',
      },
      fincaId: { type: Type.STRING, nullable: true },
      propietario: { type: Type.STRING, nullable: true },
      encargado: {
        type: Type.STRING,
        nullable: true,
        description: 'Nombre de la persona encargada de la finca.',
      },
      direccion: { type: Type.STRING, nullable: true },
      telefono: { type: Type.STRING, nullable: true },
      areaTotalTareas: {
        type: Type.NUMBER,
        nullable: true,
        description:
          'Cantidad total de tareas de la finca cuando se crea o actualiza una finca, o cuando el usuario indica el área del campo actual (ej. 143).',
      },
      variedadesList: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Lista de variedades de arroz (ej. ["Robusta", "Juma 6920"]).',
      },
      cicloDias: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Duración del ciclo de cultivo de la variedad en días (ej. 120).',
      },
      fechaSiembra: {
        type: Type.STRING,
        nullable: true,
        description: 'Fecha de siembra YYYY-MM-DD.',
      },
      fechaEstCosecha: { type: Type.STRING, nullable: true },
      porcentajeEncargado: { type: Type.NUMBER, nullable: true },
      campo: {
        type: Type.STRING,
        nullable: true,
        description: 'Nombre del campo o parcela específica dentro de la finca.',
      },
      camposList: {
        type: Type.ARRAY,
        description:
          'Lista de campos o lotes internos que pertenecen exclusivamente a esta finca (ej. [{nombre: "Campo 1", areaTareas: 70}, {nombre: "Campo 2", areaTareas: 73}]).',
        items: {
          type: Type.OBJECT,
          properties: {
            nombre: { type: Type.STRING },
            areaTareas: { type: Type.NUMBER },
            variedad: { type: Type.STRING, nullable: true },
            etapa: { type: Type.STRING, nullable: true },
          },
          required: ['nombre', 'areaTareas'],
        },
      },
      etapa: { type: Type.STRING, nullable: true },
      variedad: { type: Type.STRING, nullable: true },
      fecha: {
        type: Type.STRING,
        description: 'Fecha de la operación YYYY-MM-DD.',
      },
      productoComercial: {
        type: Type.STRING,
        nullable: true,
        description: 'Nombre del fertilizante o agroquímico aplicado.',
      },
      categoriaProducto: {
        type: Type.STRING,
        nullable: true,
        description: 'Categoría del producto aplicado (ej. "Fertilizantes", "Agroquímicos" u otra personalizada).',
      },
      categoriaGasto: { type: Type.STRING, nullable: true },
      actividad: {
        type: Type.STRING,
        nullable: true,
        description: 'Labor o actividad agrícola realizada, escrita literalmente como la mencione el usuario.',
      },
      cantidadProducto: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Cantidad numérica de producto o gasto (ej. 10, 30).',
      },
      unidadProducto: {
        type: Type.STRING,
        nullable: true,
        description: 'Unidad de medida (fundas, litros, galones, unidades).',
      },
      precioUnitarioProducto: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Precio unitario en RD$ o monto del adelanto/gasto (ej. 1400).',
      },
      tarifaServicioPorTarea: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Costo en RD$ por tarea del servicio de aplicación (ej. 60).',
      },
      costoServicioTotal: { type: Type.NUMBER, nullable: true },
      areaTratada: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Área en tareas tratada o cosechada.',
      },
      equipo: { type: Type.STRING, nullable: true },
      galonesConsumidos: { type: Type.NUMBER, nullable: true },
      precioPorGalon: { type: Type.NUMBER, nullable: true },
      horometroInicial: { type: Type.NUMBER, nullable: true },
      horometroFinal: { type: Type.NUMBER, nullable: true },
      quintalesProducidos: { type: Type.NUMBER, nullable: true },
      precioPorQuintal: { type: Type.NUMBER, nullable: true },
      descripcion: { type: Type.STRING, nullable: true },
      proveedor: { type: Type.STRING, nullable: true },
      observaciones: { type: Type.STRING, nullable: true },
      modalidadAplicacion: {
        type: Type.STRING,
        nullable: true,
        description:
          'Modalidad del servicio si se menciona (ej. "Aplicación con Dron", "Aplicación Terrestre", "Fumigación / Manual", "Servicio Agrícola").',
      },
      tipoTerreno: {
        type: Type.STRING,
        nullable: true,
        description:
          'Tipo de terreno si se menciona (ej. "Bajo riego / Fango", "Terreno seco", "Terreno fangoso").',
      },
      quiereRecibo: {
        type: Type.BOOLEAN,
        nullable: true,
        description:
          'true si el usuario pidió generar o descargar recibo, constancia de pago o archivo para proveedor.',
      },
      missingFields: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Lista de campos indispensables que faltan.',
      },
      followUpQuestion: {
        type: Type.STRING,
        nullable: true,
        description: 'Pregunta clara al usuario pidiendo los datos faltantes.',
      },
      summaryText: {
        type: Type.STRING,
        description: 'Resumen breve de lo interpretado.',
      },
      isComplete: {
        type: Type.BOOLEAN,
        description: 'true solo si todos los campos indispensables están completos.',
      },
      confirmSaveRequested: {
        type: Type.BOOLEAN,
        description: 'true solo si currentDraft ya estaba completo y el usuario pidió guardar o confirmar.',
      },
      needsCategoryChoice: {
        type: Type.BOOLEAN,
        description:
          'true solo cuando intent="gasto" y se debe preguntar al usuario en cuál renglón (categoriaGasto) colocar el gasto usando suggestedCategories.',
      },
      suggestedCategories: {
        type: Type.ARRAY,
        items: { type: Type.STRING, enum: EXPENSE_CATEGORIES },
        description:
          'Lista de 2 a 3 renglones candidatos de EXPENSE_CATEGORIES cuando needsCategoryChoice=true.',
      },
      multiItems: {
        type: Type.ARRAY,
        description:
          'Lista de múltiples gastos detectados cuando intent="multi_gasto" (uno por cada gasto o labor narrado en el dictado).',
        items: {
          type: Type.OBJECT,
          properties: {
            tempId: { type: Type.STRING },
            fincaNombre: { type: Type.STRING, nullable: true },
            fincaId: { type: Type.STRING, nullable: true },
            campo: { type: Type.STRING, nullable: true },
            etapa: { type: Type.STRING, nullable: true },
            fecha: { type: Type.STRING, nullable: true },
            categoriaGasto: { type: Type.STRING, nullable: true },
            actividad: { type: Type.STRING, nullable: true },
            descripcion: { type: Type.STRING },
            cantidadProducto: { type: Type.NUMBER, nullable: true },
            unidadProducto: { type: Type.STRING, nullable: true },
            precioUnitarioProducto: { type: Type.NUMBER, nullable: true },
            observaciones: { type: Type.STRING, nullable: true },
          },
          required: ['descripcion'],
        },
      },
    },
    required: [
      'intent',
      'fincaNombre',
      'areaTotalTareas',
      'variedadesList',
      'encargado',
      'fechaSiembra',
      'fecha',
      'productoComercial',
      'cantidadProducto',
      'precioUnitarioProducto',
      'areaTratada',
      'tarifaServicioPorTarea',
      'galonesConsumidos',
      'precioPorGalon',
      'quintalesProducidos',
      'precioPorQuintal',
      'missingFields',
      'followUpQuestion',
      'summaryText',
      'isComplete',
      'needsCategoryChoice',
      'suggestedCategories',
    ],
  };

  const response = await generateWithRetryAndFallback(ai, (model, useLowThinking) => ({
    model,
    contents: { parts },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
      ...(useLowThinking
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
    },
  }));

  const parsed = JSON.parse(cleanJsonResponse(response.text));

  // Normalize empty strings to null cleanly for UI consistency
  const strFields = [
    'fincaNombre', 'fincaId', 'propietario', 'encargado', 'direccion', 'telefono',
    'fechaSiembra', 'fechaEstCosecha', 'campo', 'etapa', 'variedad', 'actividad',
    'productoComercial', 'categoriaProducto', 'categoriaGasto', 'unidadProducto',
    'equipo', 'descripcion', 'proveedor', 'observaciones', 'modalidadAplicacion',
    'tipoTerreno', 'followUpQuestion',
  ];
  for (const key of strFields) {
    if (parsed[key] === '' || parsed[key] === undefined) {
      parsed[key] = null;
    }
  }

  const numFields = [
    'areaTotalTareas', 'cicloDias', 'porcentajeEncargado', 'cantidadProducto',
    'precioUnitarioProducto', 'tarifaServicioPorTarea', 'costoServicioTotal',
    'areaTratada', 'galonesConsumidos', 'precioPorGalon',
    'horometroInicial', 'horometroFinal', 'quintalesProducidos', 'precioPorQuintal',
  ];
  for (const key of numFields) {
    if (
      parsed[key] === undefined ||
      parsed[key] === null ||
      parsed[key] === '' ||
      Number.isNaN(Number(parsed[key])) ||
      Number(parsed[key]) === 0
    ) {
      // Keep explicit 0 only if user actually said 0? For farm area, quantity, prices, 0 means missing/unset
      if (parsed[key] === 0 && (key === 'horometroInicial' || key === 'horometroFinal')) {
        parsed[key] = 0;
      } else {
        parsed[key] = null;
      }
    } else {
      parsed[key] = Number(parsed[key]);
    }
  }

  if (typeof parsed.categoriaProducto === 'string') {
    const trimmed = parsed.categoriaProducto.trim();
    parsed.categoriaProducto = trimmed || null;
  } else {
    parsed.categoriaProducto = null;
  }
  if (typeof parsed.categoriaGasto === 'string') {
    const trimmed = parsed.categoriaGasto.trim();
    const matched = EXPENSE_CATEGORIES.find(
      (c) => c.toLowerCase() === trimmed.toLowerCase()
    );
    parsed.categoriaGasto = matched || (trimmed || null);
  } else {
    parsed.categoriaGasto = null;
  }
  if (!Array.isArray(parsed.variedadesList)) {
    parsed.variedadesList = [];
  }
  if (!Array.isArray(parsed.missingFields)) {
    parsed.missingFields = [];
  }

  // Normalize camposList (sub-fields strictly belonging to this farm)
  const rawCamposList = Array.isArray(parsed.camposList) ? parsed.camposList : [];
  parsed.camposList = rawCamposList
    .map((c: any, idx: number) => ({
      nombre: String(c?.nombre || '').trim() || `Campo ${idx + 1}`,
      areaTareas: Number(c?.areaTareas) > 0 ? Number(c.areaTareas) : 0,
      variedad: c?.variedad ? String(c.variedad).trim() : null,
      etapa: c?.etapa ? String(c.etapa).trim() : null,
    }))
    .filter((c: { nombre: string; areaTareas: number }) => c.nombre.length > 0);

  if (
    parsed.camposList.length > 0 &&
    (!parsed.areaTotalTareas || Number(parsed.areaTotalTareas) <= 0)
  ) {
    const sumCampos = parsed.camposList.reduce(
      (acc: number, c: { areaTareas: number }) => acc + (Number(c.areaTareas) || 0),
      0
    );
    if (sumCampos > 0) {
      parsed.areaTotalTareas = sumCampos;
    }
  }

  const spokenTextEarly = String(params.transcript || parsed.recognizedTranscript || '');
  // Deterministic voice save authorization: preserve complete currentDraft (all 10-12+ items) intact
  if (
    params.currentDraft &&
    isCurrentDraftReadyToAuthorizeSave(params.currentDraft) &&
    isVoiceSaveAuthorizationReply(spokenTextEarly)
  ) {
    return buildAuthorizedDraftResponse(params.currentDraft, spokenTextEarly.trim());
  }
  const explicitlyWantsNewFarm =
    /\b(?:nueva\s+finca|otra\s+finca|crear\s+(?:la\s+|una\s+)?finca|crea\s+(?:la\s+|una\s+)?finca|abrir\s+(?:la\s+|una\s+)?finca)\b/i.test(
      spokenTextEarly
    );
  const mentionsCampoWord =
    /\b(?:campo|campos|lote|lotes|parcela|parcelas|dentro\s+de|en\s+esta\s+finca)\b/i.test(
      spokenTextEarly
    );
  const spokenLowerEarly = spokenTextEarly.toLowerCase();
  const mentionedExistingFarm =
    params.farms.find((f) => {
      const fn = String(f.nombre || '').trim().toLowerCase();
      return fn.length >= 3 && spokenLowerEarly.includes(fn);
    }) || null;
  const targetParentFarmForCampo = mentionedExistingFarm || activeFarm;

  // Guard: Never create a top-level finca tab when user wants to add/create a sub-campo inside an existing or active farm
  if (
    parsed.intent === 'crear_finca' &&
    targetParentFarmForCampo &&
    !explicitlyWantsNewFarm &&
    (mentionsCampoWord || Boolean(mentionedExistingFarm))
  ) {
    const plotCandidateName =
      parsed.campo ||
      (parsed.fincaNombre &&
      parsed.fincaNombre.trim().toLowerCase() !==
        targetParentFarmForCampo.nombre.trim().toLowerCase()
        ? parsed.fincaNombre.trim()
        : '');
    if (parsed.camposList.length === 0 && plotCandidateName) {
      parsed.camposList = [
        {
          nombre: plotCandidateName,
          areaTareas: Number(parsed.areaTotalTareas) || 0,
          variedad: parsed.variedad || parsed.variedadesList[0] || null,
          etapa: parsed.etapa || null,
        },
      ];
      parsed.areaTotalTareas = null;
    }
    parsed.intent = 'actualizar_finca';
    parsed.fincaId = targetParentFarmForCampo.id;
    parsed.fincaNombre = targetParentFarmForCampo.nombre;
  }

  // Normalize suggestedCategories to unique valid EXPENSE_CATEGORIES (max 3)
  const rawSuggested: unknown[] = Array.isArray(parsed.suggestedCategories)
    ? parsed.suggestedCategories
    : [];
  let suggestedCategories: string[] = Array.from(
    new Set<string>(
      rawSuggested
        .map((c) => String(c))
        .filter((c) => EXPENSE_CATEGORIES.includes(c))
    )
  ).slice(0, 3);

  const prevDraftWasCategoryChoice =
    params.currentDraft &&
    params.currentDraft['intent'] === 'gasto' &&
    Boolean(params.currentDraft['needsCategoryChoice']);

  const prevDraftAlreadyHadConfirmedCategory =
    params.currentDraft &&
    params.currentDraft['intent'] === 'gasto' &&
    typeof params.currentDraft['categoriaGasto'] === 'string' &&
    String(params.currentDraft['categoriaGasto']).trim() !== '' &&
    !params.currentDraft['needsCategoryChoice'];

  // Resolve target farm first so active/matched farm & sub-campo tareas are available
  const spokenText = String(params.transcript || parsed.recognizedTranscript || '');
  let resolvedFarm: FarmContextItem | null = null;
  if (
    parsed.intent !== 'crear_finca' &&
    parsed.intent !== 'ver_resumen_general' &&
    parsed.intent !== 'navegar_app'
  ) {
    if (parsed.fincaId) {
      resolvedFarm = normalizedFarms.find((f) => f.id === parsed.fincaId) || null;
    }
    if (!resolvedFarm && parsed.fincaNombre) {
      const targetName = String(parsed.fincaNombre).trim().toLowerCase();
      resolvedFarm =
        normalizedFarms.find((f) => {
          const fname = String(f.nombre || '').trim().toLowerCase();
          if (!fname || !targetName) return false;
          return fname === targetName || fname.includes(targetName) || targetName.includes(fname);
        }) || null;
    }
    if (!resolvedFarm && activeFarm && parsed.intent !== 'cambiar_finca') {
      resolvedFarm = activeFarm;
    }
    // If user named a specific internal sub-campo (e.g. "campo LA 58") while no farm was matched yet, locate its parent farm
    if (!resolvedFarm && parsed.intent !== 'cambiar_finca') {
      for (const candidateFarm of normalizedFarms) {
        const hit = resolveFarmPlotMatchServer(candidateFarm, parsed.campo, spokenText);
        if (hit.matchedCampo) {
          resolvedFarm = candidateFarm;
          if (!parsed.campo) parsed.campo = hit.matchedCampo;
          break;
        }
      }
    }

    if (resolvedFarm) {
      parsed.fincaId = resolvedFarm.id;
      parsed.fincaNombre = resolvedFarm.nombre || 'Finca actual';
      if (!parsed.etapa) parsed.etapa = resolvedFarm.etapaActual;
      parsed.missingFields = parsed.missingFields.filter(
        (m: string) => m.toLowerCase() !== 'finca' && m.toLowerCase() !== 'finca o campo'
      );
    }
  }

  // Deterministic per-tarea & plot-area resolution
  const plotMatch = resolveFarmPlotMatchServer(resolvedFarm, parsed.campo, spokenText);
  if (plotMatch.matchedCampo && !parsed.campo) {
    parsed.campo = plotMatch.matchedCampo;
  }
  const resolvedTargetTareas =
    plotMatch.area > 0 ? plotMatch.area : resolveEffectiveFarmAreaServer(resolvedFarm);

  const spokenAreaMatch =
    spokenText.match(
      /(?:tenemos|tiene|son|hay|mide|de|con|para)\s+(\d+(?:[.,]\d+)?)\s+tareas\b/i
    ) ||
    spokenText.match(/(?:tenemos|tiene|son|hay|mide)\s+(\d+(?:[.,]\d+)?)\s*tarea\b/i);
  const spokenAreaVal = spokenAreaMatch
    ? Number(spokenAreaMatch[1].replace(',', '.'))
    : null;
  const standaloneNumMatch =
    params.currentDraft &&
    Array.isArray(params.currentDraft['missingFields']) &&
    (params.currentDraft['missingFields'] as string[]).some((m) =>
      m.toLowerCase().includes('tarea')
    )
      ? spokenText.trim().match(/^(\d+(?:[.,]\d+)?)$/)
      : null;
  const standaloneNumVal = standaloneNumMatch
    ? Number(standaloneNumMatch[1].replace(',', '.'))
    : null;
  const explicitSpokenTareas =
    spokenAreaVal && Number.isFinite(spokenAreaVal) && spokenAreaVal > 0
      ? spokenAreaVal
      : standaloneNumVal && Number.isFinite(standaloneNumVal) && standaloneNumVal > 0
      ? standaloneNumVal
      : null;

  const explicitlyOneTarea = /\b(?:1|una)\s+tarea\b/i.test(spokenText);
  const perTareaSpoken = /\b(?:por|la|cada)\s+tarea\b|\/\s*tarea\b|\bx\s*tarea\b/i.test(
    spokenText
  );
  const perTareaUnit =
    typeof parsed.unidadProducto === 'string' && /^\s*tareas?\s*$/i.test(parsed.unidadProducto);

  if (parsed.intent === 'gasto' && (perTareaSpoken || perTareaUnit)) {
    parsed.unidadProducto = 'tarea';

    // Preserve explicit spoken tareas or matched plot/farm area before falling back
    if (explicitSpokenTareas) {
      if (!parsed.cantidadProducto || parsed.cantidadProducto === 1) {
        parsed.cantidadProducto = explicitSpokenTareas;
      }
      if (!parsed.areaTotalTareas && resolvedFarm && resolvedTargetTareas <= 0) {
        parsed.areaTotalTareas = explicitSpokenTareas;
      }
    }

    const hasExplicitValidQty =
      parsed.cantidadProducto !== null &&
      parsed.cantidadProducto !== undefined &&
      (parsed.cantidadProducto > 1 || (parsed.cantidadProducto === 1 && explicitlyOneTarea));

    if (!hasExplicitValidQty) {
      if (parsed.areaTratada && parsed.areaTratada > 0) {
        parsed.cantidadProducto = parsed.areaTratada;
      } else if (parsed.areaTotalTareas && parsed.areaTotalTareas > 0) {
        parsed.cantidadProducto = parsed.areaTotalTareas;
      } else if (resolvedTargetTareas > 0) {
        parsed.cantidadProducto = resolvedTargetTareas;
      } else {
        parsed.cantidadProducto = null;
      }
    }

    if (parsed.cantidadProducto && parsed.cantidadProducto > 0) {
      parsed.missingFields = parsed.missingFields.filter(
        (m: string) =>
          m.toLowerCase() !== 'cantidad de tareas' && m.toLowerCase() !== 'cantidad'
      );
    } else {
      if (
        !parsed.missingFields.some(
          (m: string) =>
            m.toLowerCase() === 'cantidad de tareas' || m.toLowerCase() === 'cantidad'
        )
      ) {
        parsed.missingFields.push('Cantidad de tareas');
      }
      parsed.isComplete = false;
      parsed.confirmSaveRequested = false;
    }
  }

  // Always auto-fill areaTratada for aplicacion/gasoil/produccion from matched campo or active farm tab (even without tarifaServicioPorTarea)
  if (
    parsed.intent === 'aplicacion' ||
    parsed.intent === 'gasoil' ||
    parsed.intent === 'produccion'
  ) {
    if (!parsed.areaTratada || Number(parsed.areaTratada) <= 0) {
      if (explicitSpokenTareas) {
        parsed.areaTratada = explicitSpokenTareas;
        if (!parsed.areaTotalTareas && resolvedFarm && resolvedTargetTareas <= 0) {
          parsed.areaTotalTareas = explicitSpokenTareas;
        }
      } else if (parsed.areaTotalTareas && Number(parsed.areaTotalTareas) > 0) {
        parsed.areaTratada = Number(parsed.areaTotalTareas);
      } else if (resolvedTargetTareas > 0) {
        parsed.areaTratada = resolvedTargetTareas;
      }
    }
    if (parsed.areaTratada && Number(parsed.areaTratada) > 0) {
      parsed.missingFields = parsed.missingFields.filter(
        (m: string) =>
          !m.toLowerCase().includes('área tratada') &&
          !m.toLowerCase().includes('area tratada') &&
          !m.toLowerCase().includes('cantidad de tareas')
      );
    }
  }

  if (parsed.intent === 'gasto') {
    let resolvedViaChoiceReply = false;
    // Support ordinal selection ("primera", "segunda", "tercera", "1", "2", "3") when answering a category prompt
    if (prevDraftWasCategoryChoice) {
      if (!parsed.categoriaGasto) {
        const prevOpts = Array.isArray(params.currentDraft?.['suggestedCategories'])
          ? (params.currentDraft?.['suggestedCategories'] as string[]).filter((c) =>
              EXPENSE_CATEGORIES.includes(c)
            )
          : [];
        const spoken = spokenText.toLowerCase();
        if (prevOpts.length > 0) {
          if (/\b(primera|primero|opción 1|opcion 1|1)\b/.test(spoken) && prevOpts[0]) {
            parsed.categoriaGasto = prevOpts[0];
          } else if (/\b(segunda|segundo|opción 2|opcion 2|2)\b/.test(spoken) && prevOpts[1]) {
            parsed.categoriaGasto = prevOpts[1];
          } else if (/\b(tercera|tercero|opción 3|opcion 3|3)\b/.test(spoken) && prevOpts[2]) {
            parsed.categoriaGasto = prevOpts[2];
          }
        }
      }
      if (parsed.categoriaGasto) {
        parsed.needsCategoryChoice = false;
        resolvedViaChoiceReply = true;
      }
    }

    // In 'always' mode, if this is a brand-new gasto (not already answered/confirmed), force category choice
    if (
      categoryMode === 'always' &&
      !prevDraftWasCategoryChoice &&
      !prevDraftAlreadyHadConfirmedCategory
    ) {
      const guessed = parsed.categoriaGasto;
      if (guessed && !suggestedCategories.includes(guessed)) {
        suggestedCategories = [guessed, ...suggestedCategories].slice(0, 3);
      }
      parsed.needsCategoryChoice = true;
      parsed.categoriaGasto = null;
    }

    // If no category was selected at all, also prompt the user with 2-3 options
    if (!parsed.categoriaGasto) {
      parsed.needsCategoryChoice = true;
    }

    // Build exact per-tarea calculation summary when both cantidadProducto and precioUnitarioProducto exist
    const isPerTarea =
      typeof parsed.unidadProducto === 'string' &&
      /^\s*tareas?\s*$/i.test(parsed.unidadProducto);
    const hasExactTareaTotal =
      isPerTarea &&
      parsed.cantidadProducto !== null &&
      parsed.cantidadProducto > 0 &&
      parsed.precioUnitarioProducto !== null &&
      parsed.precioUnitarioProducto > 0;
    const totalCalculado = hasExactTareaTotal
      ? Math.round(parsed.cantidadProducto * parsed.precioUnitarioProducto * 100) / 100
      : null;
    const farmLabel = parsed.fincaNombre || 'esta finca';
    const descLabel = parsed.descripcion || parsed.actividad || parsed.productoComercial || 'Gasto';

    if (totalCalculado !== null) {
      parsed.summaryText = `${descLabel} en ${farmLabel}: ${formatServerNumber(
        parsed.cantidadProducto
      )} tareas × ${formatServerMoney(parsed.precioUnitarioProducto)} = ${formatServerMoney(
        totalCalculado
      )}`;
    }

    if (parsed.needsCategoryChoice) {
      parsed.categoriaGasto = null;
      const defaults = ['Preparación de terreno', 'Limpieza manual', 'Otros gastos'];
      for (const fallbackCat of defaults) {
        if (suggestedCategories.length >= 3) break;
        if (!suggestedCategories.includes(fallbackCat)) {
          suggestedCategories.push(fallbackCat);
        }
      }
      if (suggestedCategories.length < 2) {
        suggestedCategories = ['Preparación de terreno', 'Limpieza manual', 'Otros gastos'];
      }
      if (!parsed.missingFields.includes('Renglón del gasto')) {
        parsed.missingFields.unshift('Renglón del gasto');
      }
      parsed.isComplete = false;
      parsed.confirmSaveRequested = false;

      const optsText =
        suggestedCategories.length === 2
          ? `${suggestedCategories[0]} u ${suggestedCategories[1]}`
          : `${suggestedCategories[0]}, ${suggestedCategories[1]} o ${suggestedCategories[2]}`;
      if (isPerTarea && !parsed.cantidadProducto) {
        const rateTxt = parsed.precioUnitarioProducto
          ? ` a ${formatServerMoney(parsed.precioUnitarioProducto)} por tarea`
          : '';
        parsed.followUpQuestion = `Esta pestaña tiene 0 tareas registradas. ¿Cuántas tareas son para calcular el valor exacto${rateTxt}, y en cuál renglón lo coloco (${optsText})?`;
      } else if (
        !parsed.followUpQuestion ||
        !suggestedCategories.some((c) =>
          String(parsed.followUpQuestion).toLowerCase().includes(c.toLowerCase())
        )
      ) {
        parsed.followUpQuestion =
          totalCalculado !== null
            ? `${parsed.summaryText}. ¿En cuál de estos renglones debo colocar este gasto: ${optsText}?`
            : `¿En cuál de estos renglones debo colocar este gasto: ${optsText}?`;
      }
    } else {
      suggestedCategories = [];
      parsed.missingFields = parsed.missingFields.filter(
        (m: string) => m.toLowerCase() !== 'renglón del gasto'
      );

      if (isPerTarea && (!parsed.cantidadProducto || parsed.cantidadProducto <= 0)) {
        parsed.isComplete = false;
        const rateTxt = parsed.precioUnitarioProducto
          ? ` a ${formatServerMoney(parsed.precioUnitarioProducto)} por tarea`
          : '';
        parsed.followUpQuestion = `Esta pestaña tiene 0 tareas registradas. ¿Cuántas tareas son para calcular el valor exacto${rateTxt}?`;
      } else if (
        parsed.missingFields.length === 0 &&
        (parsed.fincaNombre || parsed.fincaId) &&
        (parsed.descripcion || parsed.productoComercial) &&
        parsed.precioUnitarioProducto !== null &&
        parsed.precioUnitarioProducto !== undefined
      ) {
        parsed.isComplete = true;
        if (totalCalculado !== null) {
          parsed.followUpQuestion = `${parsed.summaryText}. ¿Confirmas que guarde este registro en ${farmLabel}?`;
        } else if (resolvedViaChoiceReply) {
          parsed.followUpQuestion = `Perfecto, lo coloqué en ${parsed.categoriaGasto}. ¿Confirmas que guarde este gasto?`;
        } else {
          parsed.followUpQuestion = `${parsed.summaryText}. ¿Confirmas que guarde este registro en ${farmLabel}?`;
        }
      }
    }
  } else {
    parsed.needsCategoryChoice = false;
    suggestedCategories = [];
  }

  parsed.suggestedCategories = suggestedCategories;

  // Prevent product names like Urea from leaking into rice variety
  if (parsed.intent === 'aplicacion' && parsed.productoComercial) {
    const prodLower = String(parsed.productoComercial).toLowerCase();
    if (parsed.variedad && String(parsed.variedad).toLowerCase() === prodLower) {
      parsed.variedad = null;
    }
    parsed.variedadesList = parsed.variedadesList.filter(
      (v: string) => String(v).toLowerCase() !== prodLower
    );
  }

  // Deterministic estimated harvest date calculation from variety cycle + planting date
  if (parsed.intent === 'crear_finca' || parsed.intent === 'actualizar_finca') {
    const varCandidates: string[] = [
      ...(Array.isArray(parsed.variedadesList) ? parsed.variedadesList : []),
      ...(parsed.variedad ? [String(parsed.variedad)] : []),
      ...(resolvedFarm && Array.isArray(resolvedFarm.variedades) ? resolvedFarm.variedades : []),
    ].filter(Boolean);
    const matchedVar = findVarietyContext(varCandidates, varietiesCatalog);
    const effectiveCycle =
      parsed.cicloDias && Number(parsed.cicloDias) > 0
        ? Math.round(Number(parsed.cicloDias))
        : matchedVar?.cicloDias && matchedVar.cicloDias > 0
        ? matchedVar.cicloDias
        : null;
    if (effectiveCycle && !parsed.cicloDias) {
      parsed.cicloDias = effectiveCycle;
    }
    if (parsed.fechaSiembra && effectiveCycle && !parsed.fechaEstCosecha) {
      const est = calculateEstimatedHarvestDateServer(parsed.fechaSiembra, effectiveCycle);
      if (est) parsed.fechaEstCosecha = est;
    }
  }

  if (parsed.intent === 'agregar_variedad') {
    const varName =
      (parsed.variedad && String(parsed.variedad).trim()) ||
      (Array.isArray(parsed.variedadesList) && parsed.variedadesList[0]
        ? String(parsed.variedadesList[0]).trim()
        : '');
    if (varName) {
      parsed.variedad = varName;
      parsed.variedadesList = [varName];
    }
    const missing: string[] = [];
    if (!varName) missing.push('Nombre de la variedad');
    if (!parsed.cicloDias || Number(parsed.cicloDias) <= 0) {
      missing.push('Ciclo de la variedad en días');
    }
    parsed.missingFields = missing;
    parsed.isComplete = missing.length === 0;
    if (parsed.isComplete) {
      parsed.summaryText = `Variedad ${varName} con ciclo de ${Math.round(
        Number(parsed.cicloDias)
      )} días`;
      if (!parsed.followUpQuestion) {
        parsed.followUpQuestion = `¿Confirmas que guarde la variedad ${varName} con ciclo de ${Math.round(
          Number(parsed.cicloDias)
        )} días en el catálogo del sistema?`;
      }
    } else if (!parsed.followUpQuestion) {
      parsed.followUpQuestion = !varName
        ? '¿Cómo se llama la variedad que deseas agregar al sistema?'
        : `¿Cuántos días tiene el ciclo de la variedad ${varName}?`;
    }
  } else if (parsed.intent === 'actualizar_finca') {
    if (resolvedFarm) {
      parsed.missingFields = [];
      parsed.isComplete = true;
      const nameLbl = parsed.fincaNombre || resolvedFarm.nombre || 'esta finca';
      if (Array.isArray(parsed.camposList) && parsed.camposList.length > 0) {
        const camposSummary = parsed.camposList
          .map(
            (c: { nombre: string; areaTareas: number }) =>
              `${c.nombre}${c.areaTareas > 0 ? ` (${formatServerNumber(c.areaTareas)} ta)` : ''}`
          )
          .join(', ');
        parsed.summaryText = `Agregar/actualizar campos dentro de ${nameLbl}: ${camposSummary}`;
        if (!parsed.followUpQuestion) {
          parsed.followUpQuestion = `Voy a guardar ${
            parsed.camposList.length === 1
              ? `el campo ${camposSummary}`
              : `los ${parsed.camposList.length} campos (${camposSummary})`
          } exclusivamente dentro de la finca ${nameLbl} (sin abrir otra pestaña). ¿Confirmas?`;
        }
      } else if (parsed.fechaEstCosecha && parsed.fechaSiembra && parsed.cicloDias) {
        parsed.summaryText = `Actualizar ${nameLbl}: siembra ${parsed.fechaSiembra}, ciclo ${parsed.cicloDias} días -> cosecha estimada ${parsed.fechaEstCosecha}`;
        if (!parsed.followUpQuestion) {
          parsed.followUpQuestion = `Con ciclo de ${parsed.cicloDias} días, la fecha estimada de cosecha para ${nameLbl} es ${parsed.fechaEstCosecha}. ¿Confirmas que actualice esta finca?`;
        }
      } else if (parsed.areaTotalTareas && parsed.areaTotalTareas > 0) {
        parsed.summaryText = `Actualizar ${nameLbl} con ${formatServerNumber(
          parsed.areaTotalTareas
        )} tareas`;
        if (!parsed.followUpQuestion) {
          parsed.followUpQuestion = `Anotado: ${nameLbl} tiene ${formatServerNumber(
            parsed.areaTotalTareas
          )} tareas. ¿Confirmas que actualice esta finca?`;
        }
      }
    }
  } else if (
    parsed.intent !== 'crear_finca' &&
    parsed.intent !== 'cambiar_finca' &&
    parsed.intent !== 'ver_resumen_general' &&
    parsed.intent !== 'consulta_datos' &&
    parsed.intent !== 'generar_contenido' &&
    parsed.intent !== 'navegar_app' &&
    parsed.intent !== 'modificar_registro' &&
    parsed.intent !== 'gasto' &&
    resolvedFarm &&
    parsed.missingFields.length === 0
  ) {
    parsed.isComplete = true;
    if (!parsed.followUpQuestion) {
      parsed.followUpQuestion = `${parsed.summaryText}. ¿Confirmas que guarde este registro en ${
        resolvedFarm.nombre || 'esta finca'
      }?`;
    }
  }

  if (!parsed.isComplete && !parsed.followUpQuestion) {
    parsed.followUpQuestion = parsed.summaryText;
  }

  if (parsed.intent === 'cambiar_finca' || parsed.intent === 'ver_resumen_general') {
    parsed.missingFields = [];
    parsed.isComplete = true;
    parsed.needsCategoryChoice = false;
    parsed.suggestedCategories = [];
  }

  if (parsed.intent === 'navegar_app') {
    const validMenus: VoiceNavigationMenuKey[] = [
      'inicio',
      'gastos',
      'ingresos',
      'parcelas',
      'bitacora',
      'reloj_bomba',
      'clima',
      'reportes',
      'consultas_ia',
      'notificaciones',
      'papelera',
      'configuracion',
    ];
    const rawMenu = String(parsed.navigationMenu || 'inicio').trim() as VoiceNavigationMenuKey;
    const menu: VoiceNavigationMenuKey = validMenus.includes(rawMenu) ? rawMenu : 'inicio';
    let subTab: string | null = parsed.navigationSubTab
      ? String(parsed.navigationSubTab).trim()
      : null;
    if (menu === 'gastos') {
      if (!['gastos', 'aplicaciones', 'gasoil', 'financiamiento'].includes(subTab || '')) {
        subTab = 'gastos';
      }
    } else if (menu === 'ingresos') {
      if (!['produccion', 'liquidacion'].includes(subTab || '')) {
        subTab = 'produccion';
      }
    } else {
      subTab = null;
    }

    let navFarm: FarmContextItem | null = null;
    if (parsed.fincaId) {
      navFarm = normalizedFarms.find((f) => f.id === parsed.fincaId) || null;
    }
    if (!navFarm && parsed.fincaNombre) {
      const needle = String(parsed.fincaNombre).trim().toLowerCase();
      navFarm =
        normalizedFarms.find((f) => {
          const fn = String(f.nombre || '').trim().toLowerCase();
          return fn && (fn === needle || fn.includes(needle) || needle.includes(fn));
        }) || null;
    }
    const scopeMode: 'farm' | 'general_all' | 'keep' =
      parsed.navigationScopeMode === 'general_all'
        ? 'general_all'
        : navFarm
        ? 'farm'
        : 'keep';

    const menuLabels: Record<VoiceNavigationMenuKey, string> = {
      inicio: 'Inicio / Resumen general',
      gastos:
        subTab === 'aplicaciones'
          ? 'Gastos -> Aplicaciones agrícolas'
          : subTab === 'gasoil'
          ? 'Gastos -> Gasoil'
          : subTab === 'financiamiento'
          ? 'Gastos -> Financiamiento'
          : 'Gastos y Labores',
      ingresos:
        subTab === 'liquidacion'
          ? 'Ingresos -> Liquidación'
          : 'Ingresos -> Producción y Ventas',
      parcelas: 'Fincas y Parcelas',
      bitacora: 'Bitácora diaria',
      reloj_bomba: 'Reloj de bomba',
      clima: 'Clima',
      reportes: 'Reportes PDF',
      consultas_ia: 'Consultas IA',
      notificaciones: 'Notificaciones y Recordatorios',
      papelera: 'Papelera de reciclaje',
      configuracion: 'Configuración',
    };
    const scopeLabel =
      scopeMode === 'general_all'
        ? ' (Todas las fincas)'
        : navFarm
        ? ` en ${navFarm.nombre}`
        : '';
    const navTarget: VoiceNavigationTarget = {
      menu,
      subTab,
      fincaId: navFarm ? navFarm.id : null,
      fincaNombre: navFarm ? navFarm.nombre : null,
      scopeMode,
      label: `${menuLabels[menu]}${scopeLabel}`,
      closeVoiceModal: Boolean(parsed.closeVoiceModal),
    };
    parsed.fincaId = navFarm ? navFarm.id : null;
    parsed.fincaNombre = navFarm ? navFarm.nombre : null;
    parsed.navigationTarget = navTarget;
    parsed.summaryText = `Navegar a ${navTarget.label}`;
    parsed.followUpQuestion = `Abriendo ${navTarget.label}.`;
    parsed.missingFields = [];
    parsed.isComplete = true;
    parsed.needsCategoryChoice = false;
    parsed.suggestedCategories = [];
    parsed.confirmSaveRequested = false;
  }

  if (parsed.intent === 'modificar_registro') {
    parsed.missingFields = [];
    parsed.isComplete = false;
    parsed.needsCategoryChoice = false;
    parsed.suggestedCategories = [];
    parsed.confirmSaveRequested = false;
  }

  if (parsed.intent === 'consulta_datos' || parsed.intent === 'generar_contenido') {
    parsed.missingFields = [];
    parsed.isComplete = false;
    parsed.needsCategoryChoice = false;
    parsed.suggestedCategories = [];
    parsed.confirmSaveRequested = false;
  }

  if (parsed.intent === 'generar_recibo') {
    const qty =
      Number(parsed.areaTratada) ||
      Number(parsed.cantidadProducto) ||
      1;
    const rate =
      Number(parsed.tarifaServicioPorTarea) ||
      Number(parsed.precioUnitarioProducto) ||
      0;
    const total =
      Number(parsed.costoServicioTotal) ||
      (qty > 0 && rate > 0 ? Math.round(qty * rate * 100) / 100 : 0);
    const unitPrice = rate > 0 ? rate : qty > 0 ? total / qty : 0;
    const modalidad =
      parsed.modalidadAplicacion ||
      inferModalityFromText(
        `${parsed.descripcion || ''} ${parsed.actividad || ''} ${spokenText}`,
        parsed.equipo
      );
    const proveedor =
      parsed.proveedor ||
      parsed.equipo ||
      (modalidad === 'Aplicación con Dron' ? 'Agroservicios Gosén' : 'Proveedor de Servicios');
    const farmName = parsed.fincaNombre || resolvedFarm?.nombre || 'Finca Principal';
    const descBase =
      parsed.descripcion ||
      parsed.actividad ||
      (parsed.productoComercial ? `Aplicación de ${parsed.productoComercial}` : modalidad);
    const desc =
      farmName && !descBase.toLowerCase().includes(farmName.toLowerCase())
        ? `${descBase} — ${farmName}`
        : descBase;

    const voucher: ReceiptVoucherData = {
      id: `rec-${Date.now().toString(36)}`,
      modalidadAplicacion: modalidad,
      tipoTerreno: parsed.tipoTerreno || '',
      proveedor,
      fincasLabel: farmName,
      fecha: parsed.fecha || params.todayIso,
      monedaLabel: 'Valores en Pesos Dominicanos (RD$)',
      items: [
        {
          refNumber: '001',
          description: desc,
          quantity: qty,
          unitLabel: parsed.unidadProducto || 'tarea',
          unitPrice,
          total,
          farmName,
        },
      ],
      totalAmount: total,
      signerLeftLabel: 'Recibido Conforme / Pagado',
      signerRightLabel: `Proveedor / Recibido por ${proveedor}`,
      observaciones: parsed.observaciones || '',
    };

    parsed.receiptVoucher = voucher;
    parsed.quiereRecibo = true;
    parsed.missingFields = [];
    parsed.isComplete = true;
    parsed.needsCategoryChoice = false;
    parsed.suggestedCategories = [];
    parsed.confirmSaveRequested = false;
    parsed.summaryText = `Recibo listo: ${desc} (${formatServerNumber(qty)} × ${formatServerMoney(unitPrice)} = ${formatServerMoney(total)})`;
    parsed.followUpQuestion = `Ya preparé el recibo de pago para ${proveedor} por ${formatServerMoney(total)}. ¿Deseas descargarlo en formato PDF para imprimir en 8.5×11 o en Excel?`;
  }

  if (parsed.intent === 'multi_gasto') {
    const rawItems: any[] = Array.isArray(parsed.multiItems) ? parsed.multiItems : [];
    let lastResolvedFarm: FarmContextItem | null = resolvedFarm;

    const normalizeSingleBatchItem = (raw: any, idx: number) => {
      const desc = String(raw?.descripcion || raw?.actividad || '').trim();
      const act = String(raw?.actividad || raw?.descripcion || '').trim() || desc;
      if (!desc && !act) return null;

      let itemFarm: FarmContextItem | null = null;
      if (raw?.fincaId) {
        itemFarm = normalizedFarms.find((f) => f.id === String(raw.fincaId)) || null;
      }
      if (!itemFarm && raw?.fincaNombre) {
        const tName = String(raw.fincaNombre).trim().toLowerCase();
        itemFarm =
          normalizedFarms.find((f) => {
            const fn = String(f.nombre || '').trim().toLowerCase();
            return fn && (fn === tName || fn.includes(tName) || tName.includes(fn));
          }) || null;
      }
      if (!itemFarm) {
        itemFarm = lastResolvedFarm || resolvedFarm || activeFarm || null;
      }
      if (itemFarm) {
        lastResolvedFarm = itemFarm;
      }

      const itemCampoRaw = raw?.campo ? String(raw.campo).trim() : null;
      const itemPlotHit = resolveFarmPlotMatchServer(
        itemFarm,
        itemCampoRaw,
        `${desc} ${act} ${spokenText}`
      );
      const itemCampo = itemPlotHit.matchedCampo || itemCampoRaw || null;
      const itemArea =
        itemPlotHit.area > 0 ? itemPlotHit.area : resolveEffectiveFarmAreaServer(itemFarm);

      const rawCat = typeof raw?.categoriaGasto === 'string' ? raw.categoriaGasto.trim() : '';
      const matchedCat =
        EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === rawCat.toLowerCase()) ||
        rawCat ||
        'Otros gastos';

      const unitRaw = typeof raw?.unidadProducto === 'string' ? raw.unidadProducto.trim() : '';
      const isItemPerTarea = /^\s*tareas?\s*$/i.test(unitRaw);
      let qtyVal =
        raw?.cantidadProducto !== null &&
        raw?.cantidadProducto !== undefined &&
        Number(raw.cantidadProducto) > 0
          ? Number(raw.cantidadProducto)
          : null;
      if (isItemPerTarea && (!qtyVal || qtyVal <= 0) && itemArea > 0) {
        qtyVal = itemArea;
      } else if (!isItemPerTarea && !qtyVal) {
        qtyVal = 1;
      }

      const priceVal =
        raw?.precioUnitarioProducto !== null &&
        raw?.precioUnitarioProducto !== undefined &&
        !Number.isNaN(Number(raw.precioUnitarioProducto)) &&
        Number(raw.precioUnitarioProducto) > 0
          ? Number(raw.precioUnitarioProducto)
          : null;

      return {
        tempId: String(raw?.tempId || '').trim() || `mg-${idx + 1}`,
        fincaId: itemFarm ? itemFarm.id : null,
        fincaNombre: itemFarm ? itemFarm.nombre || 'Finca actual' : raw?.fincaNombre ? String(raw.fincaNombre).trim() : null,
        campo: itemCampo,
        etapa: (raw?.etapa ? String(raw.etapa).trim() : '') || itemFarm?.etapaActual || null,
        fecha:
          raw?.fecha && /^\d{4}-\d{2}-\d{2}$/.test(String(raw.fecha))
            ? String(raw.fecha)
            : parsed.fecha || params.todayIso,
        categoriaGasto: matchedCat,
        actividad: act || desc,
        descripcion: desc || act,
        cantidadProducto: qtyVal,
        unidadProducto: unitRaw || (isItemPerTarea ? 'tarea' : 'unidad'),
        precioUnitarioProducto: priceVal,
        needsCategoryChoice: false,
        suggestedCategories: [],
        observaciones: raw?.observaciones ? String(raw.observaciones).trim() : null,
      };
    };

    let normalizedItems = rawItems
      .map((raw, idx) => normalizeSingleBatchItem(raw, idx))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    // Safeguard: preserve prior multi_gasto items if user added more expenses across turns without requesting removal
    const userRequestedRemoval = /\b(quita|quitar|elimina|eliminar|borra|borrar|saca|remueve|descarta|reemplaza)\b/i.test(
      spokenText
    );
    if (
      !userRequestedRemoval &&
      params.currentDraft &&
      params.currentDraft['intent'] === 'multi_gasto' &&
      Array.isArray(params.currentDraft['multiItems'])
    ) {
      const prevNorm = (params.currentDraft['multiItems'] as any[])
        .map((raw, idx) => normalizeSingleBatchItem(raw, idx))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (prevNorm.length > 0 && normalizedItems.length < prevNorm.length) {
        const prevKeys = new Set(
          prevNorm.map((it) => `${it.descripcion.toLowerCase()}::${it.fincaId || ''}`)
        );
        const genuinelyNew = normalizedItems.filter(
          (it) => !prevKeys.has(`${it.descripcion.toLowerCase()}::${it.fincaId || ''}`)
        );
        normalizedItems = [...prevNorm, ...genuinelyNew].map((it, idx) => ({
          ...it,
          tempId: it.tempId || `mg-${idx + 1}`,
        }));
      }
    } else if (
      !userRequestedRemoval &&
      params.currentDraft &&
      params.currentDraft['intent'] === 'gasto'
    ) {
      const prevDesc = String(
        params.currentDraft['descripcion'] || params.currentDraft['actividad'] || ''
      ).trim();
      if (prevDesc) {
        const hasPrev = normalizedItems.some(
          (it) => it.descripcion.toLowerCase() === prevDesc.toLowerCase()
        );
        if (!hasPrev) {
          const prevAsBatch = normalizeSingleBatchItem(params.currentDraft, 0);
          if (prevAsBatch) {
            normalizedItems = [prevAsBatch, ...normalizedItems].map((it, idx) => ({
              ...it,
              tempId: `mg-${idx + 1}`,
            }));
          }
        }
      }
    }

    parsed.multiItems = normalizedItems;
    const anyMissingFarm = normalizedItems.some((it) => !it.fincaId && !it.fincaNombre);
    const itemsWithoutPrice = normalizedItems.filter(
      (it) => it.precioUnitarioProducto === null || it.precioUnitarioProducto === undefined
    );

    const missingList: string[] = [];
    if (normalizedItems.length === 0) missingList.push('Gastos a registrar');
    if (anyMissingFarm) missingList.push('Finca');
    parsed.missingFields = missingList;
    parsed.isComplete = normalizedItems.length > 0 && !anyMissingFarm;
    parsed.needsCategoryChoice = false;
    suggestedCategories = [];

    if (normalizedItems.length > 0) {
      const uniqueFarms = Array.from(
        new Set(normalizedItems.map((it) => it.fincaNombre || 'la finca').filter(Boolean))
      );
      const farmScopeLabel =
        uniqueFarms.length === 1 ? uniqueFarms[0] : `${uniqueFarms.length} fincas`;
      const labelsPreview = normalizedItems
        .map(
          (it, idx) =>
            `${idx + 1}) ${it.descripcion}${
              it.precioUnitarioProducto
                ? ` (${formatServerMoney((it.cantidadProducto || 1) * it.precioUnitarioProducto)})`
                : ''
            }`
        )
        .join(', ');
      parsed.summaryText = `${normalizedItems.length} gastos en ${farmScopeLabel}: ${labelsPreview}`;

      if (!parsed.confirmSaveRequested) {
        const totalBatch = normalizedItems.reduce(
          (s, it) =>
            s + (Number(it.cantidadProducto) || 1) * (Number(it.precioUnitarioProducto) || 0),
          0
        );
        if (anyMissingFarm) {
          parsed.followUpQuestion = `Preparé ${normalizedItems.length} gastos nuevos. ¿A cuál finca debo asignarlos?`;
        } else if (itemsWithoutPrice.length === 0 && totalBatch > 0) {
          parsed.followUpQuestion = `Preparé ${normalizedItems.length} ${
            normalizedItems.length === 1 ? 'gasto nuevo' : 'gastos nuevos'
          } en ${farmScopeLabel} por ${formatServerMoney(
            totalBatch
          )}. Revisa el resumen en la pantalla y dime si autorizas guardarlos.`;
        } else if (totalBatch > 0) {
          parsed.followUpQuestion = `Preparé ${normalizedItems.length} gastos nuevos en ${farmScopeLabel} (subtotal ${formatServerMoney(
            totalBatch
          )}). Revisa el resumen en la pantalla; puedes dictarme los montos pendientes, agregar más o decir «Sí, guardar» si autorizas ingresarlos.`;
        } else {
          parsed.followUpQuestion = `Preparé ${normalizedItems.length} ${
            normalizedItems.length === 1 ? 'gasto nuevo' : 'gastos nuevos'
          } en ${farmScopeLabel}. Revisa el resumen en la pantalla para validar que no haya errores; dime los montos o di «Sí, guardar» si autorizas ingresarlos.`;
        }
      }
    }
  } else {
    parsed.multiItems = Array.isArray(parsed.multiItems) ? parsed.multiItems : [];
  }

  return {
    ...parsed,
    needsCategoryChoice: Boolean(parsed.needsCategoryChoice),
    suggestedCategories,
    confirmSaveRequested: Boolean(parsed.confirmSaveRequested),
  };
}

export async function synthesizeSpeechWav(text: string): Promise<string | null> {
  const clean = text.replace(/[*#_`]+/g, '').trim().slice(0, 750);
  if (!clean) return null;
  try {
    const ttsAi = getTtsClient();
    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: clean,
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });
    const base64Audio =
      response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    return base64Audio || null;
  } catch (err: any) {
    console.warn('TTS fallback to browser voice:', String(err?.message || err).slice(0, 160));
    return null;
  }
}

export async function parseInvoicePhoto(params: {
  imageBase64: string;
  mimeType: string;
  farms: FarmContextItem[];
  todayIso: string;
}) {
  const ai = getAiClient();

  const systemInstruction = `Eres un sistema OCR contable especializado en facturas y comprobantes agrícolas de fincas arroceras.
Analiza la fotografía de la factura o recibo y extrae con precisión:
- proveedor (nombre comercial)
- fecha (en formato YYYY-MM-DD; si es ilegible, deja cadena vacía "" y agrega "fecha" en uncertainFields)
- numeroFactura (NCF o número de comprobante/factura; si no aparece, cadena vacía "" y agrégalo en uncertainFields)
- fincaSugerida (si menciona alguna de estas fincas: ${params.farms.map((f) => f.nombre).join(', ')}, sino cadena vacía)
- items: cada línea con descripcion, categoria (EXACTAMENTE una de: ${EXPENSE_CATEGORIES.join(', ')}), cantidad, unidad, precioUnitario, subtotal, needsReview (true si algún dígito se ve borroso)
- subtotal, impuestos, total
- uncertainFields: lista de nombres de campos que estén borrosos, cortados o dudosos para pedir confirmación al usuario.
NUNCA inventes números ilegibles; márcalos en uncertainFields y needsReview=true.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      proveedor: { type: Type.STRING },
      fecha: { type: Type.STRING },
      numeroFactura: { type: Type.STRING },
      fincaSugerida: { type: Type.STRING },
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            descripcion: { type: Type.STRING },
            categoria: { type: Type.STRING, enum: EXPENSE_CATEGORIES },
            cantidad: { type: Type.NUMBER },
            unidad: { type: Type.STRING },
            precioUnitario: { type: Type.NUMBER },
            subtotal: { type: Type.NUMBER },
            needsReview: { type: Type.BOOLEAN },
          },
          required: [
            'descripcion',
            'categoria',
            'cantidad',
            'unidad',
            'precioUnitario',
            'subtotal',
            'needsReview',
          ],
        },
      },
      subtotal: { type: Type.NUMBER },
      impuestos: { type: Type.NUMBER },
      total: { type: Type.NUMBER },
      uncertainFields: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      observaciones: { type: Type.STRING },
    },
    required: [
      'proveedor',
      'fecha',
      'numeroFactura',
      'items',
      'subtotal',
      'impuestos',
      'total',
      'uncertainFields',
    ],
  };

  const response = await generateWithRetryAndFallback(ai, (model, useLowThinking) => ({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType || 'image/jpeg',
            data: params.imageBase64,
          },
        },
        {
          text: `Extrae todos los datos contables de esta factura agrícola. Fecha de referencia actual: ${params.todayIso}.`,
        },
      ],
    },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
      ...(useLowThinking
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
    },
  }));

  return JSON.parse(cleanJsonResponse(response.text));
}

export async function interpretDailyLogActivities(params: {
  log: {
    id: string;
    fecha: string;
    fincaId: string;
    fincaNombre: string;
    campo: string;
    etapa: string;
    tituloActividad: string;
    mensaje: string;
    novedades: string;
    authorName: string;
    messages: { senderName: string; senderRole: string; message: string; createdAt: string }[];
  };
  farm: FarmContextItem | null;
  contextInstruction?: string;
  todayIso: string;
}) {
  const ai = getAiClient();
  const threadText = (params.log.messages || [])
    .map((m) => `- ${m.senderName} (${m.senderRole}): ${m.message}`)
    .join('\n');

  const systemInstruction = `Eres un ingeniero agrónomo y asistente administrativo de fincas arroceras en República Dominicana (moneda RD$, superficie en tareas).
Tu tarea es leer la bitácora diaria enviada por el encargado de campo y organizarla en labores/gastos individuales listos para que el administrador los revise, corrija y apruebe antes de guardarlos en la finca.

REGLAS CRÍTICAS:
1. Separa cada concepto mencionado en un ítem independiente. Ejemplo clásico: "cinco días de palero, cuatro comida, 10 horas de un día de un obrero" debe producir 3 ítems separados:
   - Ítem 1: actividad="Palero", cantidad=5, unidad="días", categoria="Limpieza manual" (o "Preparación de terreno" si aplica a muros/agua).
   - Ítem 2: actividad="Comida de personal", cantidad=4, unidad="comidas", categoria="Otros gastos".
   - Ítem 3: actividad="Jornal de obrero (horas)", cantidad=10, unidad="horas", categoria="Limpieza manual" (o "Otros gastos").
2. CATEGORÍAS VÁLIDAS (usa EXACTAMENTE una de estas): ${EXPENSE_CATEGORIES.join(', ')}.
3. PRECIOS E IMPORTES:
   - Si el encargado O el contexto del administrador indica un precio unitario o monto total (ej. "palero a 1000 pesos el día", "comida a 250 pesos", "10 horas a 150"), úsalo para calcular precioUnitario e importe = cantidad * precioUnitario.
   - Si NO se indicó ningún precio ni monto en el mensaje ni en el contexto del administrador, NO inventes precios: deja precioUnitario=0, importe=0, pon needsReview=true, y en reason escribe qué falta confirmar (ej. "Falta tarifa por día de palero en RD$").
   - Incluye en questionsToConfirm preguntas claras y concretas para el administrador (por ejemplo: "¿Cuál es la tarifa en RD$ por día de palero, por comida y por hora de obrero? ¿En qué renglón deseas cargar cada labor?").
4. FECHAS Y CAMPOS:
   - Usa fecha="${params.log.fecha || params.todayIso}" salvo que se indique otra fecha en el texto.
   - Si menciona un lote o campo de la finca (${params.farm?.campos?.map((c) => c.nombre).filter(Boolean).join(', ') || params.log.campo || 'general'}), colócalo en campo; si no, usa "${params.log.campo || ''}".
   - Respeta etapa="${params.log.etapa || params.farm?.etapaActual || ''}".
5. CONTEXTO DEL ADMINISTRADOR:
   - Si el administrador agregó contexto o correcciones en "contextInstruction", aplícalas con prioridad absoluta para recalcular precios, cantidades, unidades, categorías o descripciones.`;

  const promptText = `BITÁCORA A INTERPRETAR:
Finca: ${params.farm?.nombre || params.log.fincaNombre || 'Finca'} (${params.farm ? `${params.farm.areaTotalTareas} tareas` : ''})
Fecha de bitácora: ${params.log.fecha}
Lote/Campo: ${params.log.campo || 'General'}
Etapa: ${params.log.etapa || params.farm?.etapaActual || ''}
Encargado/Autor: ${params.log.authorName}
Título: ${params.log.tituloActividad}
Mensaje principal: ${params.log.mensaje}
Novedades: ${params.log.novedades || 'Ninguna'}
Hilo de mensajes adicional:
${threadText || 'Sin mensajes adicionales'}
${params.contextInstruction ? `\nCONTEXTO / CORRECCIÓN MANUAL DEL ADMINISTRADOR:\n${params.contextInstruction}` : ''}`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      assistantSummary: {
        type: Type.STRING,
        description: 'Resumen claro en español explicando cómo se organizaron las labores detectadas.',
      },
      questionsToConfirm: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Preguntas puntuales al administrador antes de insertar definitivamente a la finca.',
      },
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            actividad: { type: Type.STRING },
            categoria: { type: Type.STRING, enum: EXPENSE_CATEGORIES },
            descripcion: { type: Type.STRING },
            cantidad: { type: Type.NUMBER },
            unidad: { type: Type.STRING },
            precioUnitario: { type: Type.NUMBER },
            importe: { type: Type.NUMBER },
            campo: { type: Type.STRING },
            etapa: { type: Type.STRING },
            fecha: { type: Type.STRING },
            observaciones: { type: Type.STRING },
            needsReview: { type: Type.BOOLEAN },
            reason: { type: Type.STRING },
          },
          required: [
            'actividad',
            'categoria',
            'descripcion',
            'cantidad',
            'unidad',
            'precioUnitario',
            'importe',
            'campo',
            'etapa',
            'fecha',
            'observaciones',
            'needsReview',
            'reason',
          ],
        },
      },
    },
    required: ['assistantSummary', 'questionsToConfirm', 'items'],
  };

  const response = await generateWithRetryAndFallback(ai, (model, useLowThinking) => ({
    model,
    contents: [{ role: 'user', parts: [{ text: promptText }] }],
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
      ...(useLowThinking
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
    },
  }));

  const rawParsed = JSON.parse(cleanJsonResponse(response.text));
  const rawItems: any[] = Array.isArray(rawParsed?.items) ? rawParsed.items : [];
  const items = rawItems.map((it, idx) => {
    const cantidad = Math.max(0, Number(it?.cantidad) || 0) || 1;
    const precioUnitario = Math.max(0, Number(it?.precioUnitario) || 0);
    const computedTotal = Math.round(cantidad * precioUnitario * 100) / 100;
    const rawImporte = Math.max(0, Number(it?.importe) || 0);
    const importe = computedTotal > 0 ? computedTotal : rawImporte;
    const cat = EXPENSE_CATEGORIES.includes(String(it?.categoria))
      ? String(it.categoria)
      : 'Otros gastos';

    return {
      tempId: `bitem-${idx + 1}-${Date.now()}`,
      actividad: String(it?.actividad || 'Labor de campo').trim(),
      categoria: cat,
      descripcion: String(it?.descripcion || it?.actividad || 'Labor reportada en bitácora').trim(),
      cantidad,
      unidad: String(it?.unidad || 'unidad').trim() || 'unidad',
      precioUnitario,
      importe,
      campo: String(it?.campo ?? params.log.campo ?? '').trim(),
      etapa: String(it?.etapa ?? params.log.etapa ?? params.farm?.etapaActual ?? '').trim(),
      fecha: String(it?.fecha || params.log.fecha || params.todayIso).slice(0, 10),
      observaciones: String(it?.observaciones || `Desde bitácora de ${params.log.authorName}`).trim(),
      needsReview: Boolean(it?.needsReview) || (precioUnitario <= 0 && importe <= 0),
      reason: String(
        it?.reason ||
          (precioUnitario <= 0 && importe <= 0
            ? 'Ingresa o confirma el precio unitario en RD$ antes de insertar.'
            : '')
      ).trim(),
    };
  });

  return {
    assistantSummary: String(
      rawParsed?.assistantSummary ||
        `Se identificaron ${items.length} labores/actividades desde la bitácora para tu revisión.`
    ).trim(),
    questionsToConfirm: Array.isArray(rawParsed?.questionsToConfirm)
      ? rawParsed.questionsToConfirm.map((q: any) => String(q || '').trim()).filter(Boolean)
      : [],
    items,
  };
}

export async function resolveVoiceModificationPlan(params: {
  instruction: string;
  activeFarmId?: string | null;
  todayIso: string;
  currentDraft?: Record<string, unknown> | null;
  dataset: {
    farms: Farm[];
    expenses: Expense[];
    applications: ApplicationRecord[];
    gasoil: GasoilRecord[];
    production: ProductionRecord[];
  };
}): Promise<{
  spec: VoiceModificationSpec;
  followUpQuestion: string;
  summaryText: string;
  isComplete: boolean;
}> {
  const ai = getAiClient();
  const { farms, expenses, applications, gasoil, production } = params.dataset;
  const activeFarm = params.activeFarmId
    ? farms.find((f) => f.id === params.activeFarmId) || null
    : null;

  const qNorm = params.instruction
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const tokens = qNorm
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !['el', 'la', 'los', 'las', 'de', 'del', 'en', 'al', 'un', 'una', 'por', 'para', 'con', 'que', 'es'].includes(t));

  const scoreText = (haystack: string, fincaId?: string) => {
    const h = haystack
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    let score = params.activeFarmId && fincaId === params.activeFarmId ? 2 : 0;
    for (const tk of tokens) {
      if (h.includes(tk)) score += 3;
    }
    return score;
  };

  const prioritizedExpenses = [...expenses]
    .sort(
      (a, b) =>
        scoreText(`${a.fincaNombre} ${a.campo} ${a.categoria} ${a.actividad} ${a.descripcion} ${a.fecha}`, b.fincaId === a.fincaId ? a.fincaId : a.fincaId) * -1 +
        scoreText(`${b.fincaNombre} ${b.campo} ${b.categoria} ${b.actividad} ${b.descripcion} ${b.fecha}`, b.fincaId)
    )
    .slice(0, 140)
    .map((e) => ({
      id: e.id,
      fecha: e.fecha,
      fincaId: e.fincaId,
      fincaNombre: e.fincaNombre,
      campo: e.campo || '',
      etapa: e.etapa,
      categoria: e.categoria,
      actividad: e.actividad,
      descripcion: e.descripcion,
      cantidad: e.cantidad,
      unidad: e.unidad,
      precioUnitario: e.precioUnitario,
      importe: e.importe,
      proveedor: e.proveedor,
    }));

  const prioritizedApplications = [...applications]
    .sort(
      (a, b) =>
        scoreText(`${b.fincaNombre} ${b.campo} ${b.productoComercial} ${b.categoriaProducto} ${b.fecha}`, b.fincaId) -
        scoreText(`${a.fincaNombre} ${a.campo} ${a.productoComercial} ${a.categoriaProducto} ${a.fecha}`, a.fincaId)
    )
    .slice(0, 60)
    .map((a) => ({
      id: a.id,
      fecha: a.fecha,
      fincaId: a.fincaId,
      fincaNombre: a.fincaNombre,
      campo: a.campo || '',
      etapa: a.etapa,
      variedad: a.variedad,
      productoComercial: a.productoComercial,
      categoriaProducto: a.categoriaProducto,
      cantidadProducto: a.cantidadProducto,
      unidadProducto: a.unidadProducto,
      precioUnitarioProducto: a.precioUnitarioProducto,
      areaTratada: a.areaTratada,
      tarifaServicioPorTarea: a.tarifaServicioPorTarea,
      costoTotal: a.costoTotal,
    }));

  const prioritizedGasoil = [...gasoil]
    .sort(
      (a, b) =>
        scoreText(`${b.fincaNombre} ${b.campo} ${b.equipo} ${b.actividad} ${b.fecha}`, b.fincaId) -
        scoreText(`${a.fincaNombre} ${a.campo} ${a.equipo} ${a.actividad} ${a.fecha}`, a.fincaId)
    )
    .slice(0, 50)
    .map((g) => ({
      id: g.id,
      fecha: g.fecha,
      fincaId: g.fincaId,
      fincaNombre: g.fincaNombre,
      campo: g.campo || '',
      etapa: g.etapa,
      equipo: g.equipo,
      actividad: g.actividad,
      galonesConsumidos: g.galonesConsumidos,
      precioPorGalon: g.precioPorGalon,
      horometroInicial: g.horometroInicial,
      horometroFinal: g.horometroFinal,
      costoTotal: g.costoTotal,
    }));

  const prioritizedProduction = [...production]
    .sort(
      (a, b) =>
        scoreText(`${b.fincaNombre} ${b.campo} ${b.variedad} ${b.clienteFactoria} ${b.fechaCosecha}`, b.fincaId) -
        scoreText(`${a.fincaNombre} ${a.campo} ${a.variedad} ${a.clienteFactoria} ${a.fechaCosecha}`, a.fincaId)
    )
    .slice(0, 50)
    .map((p) => ({
      id: p.id,
      fechaCosecha: p.fechaCosecha,
      fincaId: p.fincaId,
      fincaNombre: p.fincaNombre,
      campo: p.campo || '',
      etapa: p.etapa,
      variedad: p.variedad,
      quintalesProducidos: p.quintalesProducidos,
      precioPorQuintal: p.precioPorQuintal,
      ingresoBruto: p.ingresoBruto,
      montoRecuperado: p.montoRecuperado,
      clienteFactoria: p.clienteFactoria,
    }));

  const compactFarms = farms.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    encargado: f.encargado,
    propietario: f.propietario,
    etapaActual: f.etapaActual,
    areaTotalTareas: resolveEffectiveFarmAreaServer(f as unknown as FarmContextItem),
    fechaSiembra: f.fechaSiembra,
    fechaEstCosecha: f.fechaEstCosecha,
    porcentajeEncargado: f.porcentajeEncargado,
    variedades: f.variedades,
    campos: f.campos.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      areaTareas: c.areaTareas,
      variedad: c.variedad,
      etapa: c.etapa,
    })),
  }));

  const prevSpec =
    params.currentDraft && params.currentDraft['intent'] === 'modificar_registro'
      ? params.currentDraft['modificationSpec'] || null
      : null;

  const systemInstruction = `Eres un asistente de edición precisa sobre registros reales de fincas arroceras en República Dominicana (fecha de hoy: ${params.todayIso}).
Tu tarea es localizar el registro EXACTO que el usuario quiere modificar y devolver SOLO los campos a cambiar en formato JSON.

REGLAS CRÍTICAS:
1. Usa ÚNICAMENTE los IDs reales presentes en los listados entregados abajo. NUNCA inventes IDs.
2. Si el usuario quiere editar un campo/lote interno (ej. variedad, tareas o nombre del "campo de la 30"), usa targetType="farm_plot", targetId=finca.id y plotId=campo.id.
3. Si quiere editar un dato de una finca (encargado, fechaSiembra, etapaActual, areaTotalTareas, porcentajeEncargado, nombre, variedades), usa targetType="farm" y targetId=finca.id.
4. Si quiere editar un gasto/compra (precio, monto total, cantidad, fecha, descripción, categoría, actividad, campo, proveedor), usa targetType="expense" y targetId=expense.id.
5. Si quiere editar una aplicación agrícola (productoComercial, cantidadProducto, precioUnitarioProducto, areaTratada, tarifaServicioPorTarea, fecha, campo), usa targetType="application".
6. Si quiere editar un registro de gasoil (galonesConsumidos, precioPorGalon, equipo, horometroInicial, horometroFinal, fecha, campo), usa targetType="gasoil".
7. Si quiere editar cosecha/producción (quintalesProducidos, precioPorQuintal, montoRecuperado, clienteFactoria, fechaCosecha, campo), usa targetType="production".
8. Si existen 2 o más registros muy similares que coincidan con lo que pidió el usuario y no está claro cuál editar (ej. 2 compras de semilla en fechas distintas), pon status="ambiguous", incluye sus IDs en candidateIds (máx. 5) y haz una pregunta breve en followUpQuestion indicando fechas/montos para elegir.
9. Si no existe ningún registro coincidente, pon status="not_found" y explícalo amablemente en followUpQuestion.
10. Si el usuario dio un monto TOTAL nuevo para un gasto (ej. "cambia el importe/monto total a 15000") en vez de precio unitario, rellena "importe" y deja "precioUnitario" null; si dio precio por unidad/quintal/funda/tarea, rellena "precioUnitario" y deja "importe" null para que el sistema recalcule automáticamente.
11. Si había un borrador previo (previousModificationSpec) y el usuario respondió cuál registro elegir o pidió ajustar el valor nuevo, combínalo con la instrucción actual.`;

  const promptText = `INSTRUCCIÓN DEL USUARIO: "${params.instruction}"
Finca activa en pantalla: ${activeFarm ? `${activeFarm.nombre} (${activeFarm.id})` : 'Vista general'}
${prevSpec ? `Borrador de modificación previo: ${JSON.stringify(prevSpec)}` : ''}

FINCAS Y CAMPOS:
${JSON.stringify(compactFarms)}

GASTOS REGISTRADOS:
${JSON.stringify(prioritizedExpenses)}

APLICACIONES:
${JSON.stringify(prioritizedApplications)}

GASOIL:
${JSON.stringify(prioritizedGasoil)}

PRODUCCIÓN:
${JSON.stringify(prioritizedProduction)}`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      status: { type: Type.STRING, enum: ['ready', 'ambiguous', 'not_found'] },
      targetType: {
        type: Type.STRING,
        nullable: true,
        enum: ['expense', 'application', 'gasoil', 'production', 'farm', 'farm_plot'],
      },
      targetId: { type: Type.STRING, nullable: true },
      plotId: { type: Type.STRING, nullable: true },
      instructionSummary: { type: Type.STRING },
      followUpQuestion: { type: Type.STRING },
      candidateIds: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            targetType: {
              type: Type.STRING,
              enum: ['expense', 'application', 'gasoil', 'production', 'farm', 'farm_plot'],
            },
            id: { type: Type.STRING },
          },
          required: ['targetType', 'id'],
        },
      },
      // Common patch fields (leave null if unchanged)
      fecha: { type: Type.STRING, nullable: true },
      campo: { type: Type.STRING, nullable: true },
      etapa: { type: Type.STRING, nullable: true },
      variedad: { type: Type.STRING, nullable: true },
      actividad: { type: Type.STRING, nullable: true },
      categoria: { type: Type.STRING, nullable: true },
      descripcion: { type: Type.STRING, nullable: true },
      proveedor: { type: Type.STRING, nullable: true },
      cantidad: { type: Type.NUMBER, nullable: true },
      unidad: { type: Type.STRING, nullable: true },
      precioUnitario: { type: Type.NUMBER, nullable: true },
      importe: { type: Type.NUMBER, nullable: true },
      observaciones: { type: Type.STRING, nullable: true },
      productoComercial: { type: Type.STRING, nullable: true },
      cantidadProducto: { type: Type.NUMBER, nullable: true },
      unidadProducto: { type: Type.STRING, nullable: true },
      precioUnitarioProducto: { type: Type.NUMBER, nullable: true },
      areaTratada: { type: Type.NUMBER, nullable: true },
      tarifaServicioPorTarea: { type: Type.NUMBER, nullable: true },
      equipo: { type: Type.STRING, nullable: true },
      galonesConsumidos: { type: Type.NUMBER, nullable: true },
      precioPorGalon: { type: Type.NUMBER, nullable: true },
      horometroInicial: { type: Type.NUMBER, nullable: true },
      horometroFinal: { type: Type.NUMBER, nullable: true },
      quintalesProducidos: { type: Type.NUMBER, nullable: true },
      precioPorQuintal: { type: Type.NUMBER, nullable: true },
      montoRecuperado: { type: Type.NUMBER, nullable: true },
      clienteFactoria: { type: Type.STRING, nullable: true },
      fechaCosecha: { type: Type.STRING, nullable: true },
      nombre: { type: Type.STRING, nullable: true },
      encargado: { type: Type.STRING, nullable: true },
      propietario: { type: Type.STRING, nullable: true },
      fechaSiembra: { type: Type.STRING, nullable: true },
      areaTotalTareas: { type: Type.NUMBER, nullable: true },
      porcentajeEncargado: { type: Type.NUMBER, nullable: true },
      etapaActual: { type: Type.STRING, nullable: true },
      plotNombre: { type: Type.STRING, nullable: true },
      plotAreaTareas: { type: Type.NUMBER, nullable: true },
      plotVariedad: { type: Type.STRING, nullable: true },
      plotEtapa: { type: Type.STRING, nullable: true },
    },
    required: ['status', 'instructionSummary', 'followUpQuestion', 'candidateIds'],
  };

  const response = await generateWithRetryAndFallback(ai, (model, useLowThinking) => ({
    model,
    contents: [{ role: 'user', parts: [{ text: promptText }] }],
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema,
      ...(useLowThinking
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
    },
  }));

  const raw = JSON.parse(cleanJsonResponse(response.text));

  const buildCandidateSummary = (
    cType: VoiceModificationCandidate['targetType'],
    id: string
  ): VoiceModificationCandidate | null => {
    if (cType === 'expense') {
      const r = expenses.find((x) => x.id === id);
      if (!r) return null;
      return {
        id: r.id,
        targetType: 'expense',
        label: `${r.descripcion || r.actividad} (${r.categoria})`,
        fecha: r.fecha,
        fincaId: r.fincaId,
        fincaNombre: r.fincaNombre,
        campo: r.campo,
        monto: r.importe,
      };
    }
    if (cType === 'application') {
      const r = applications.find((x) => x.id === id);
      if (!r) return null;
      return {
        id: r.id,
        targetType: 'application',
        label: `Aplicación: ${r.productoComercial}`,
        fecha: r.fecha,
        fincaId: r.fincaId,
        fincaNombre: r.fincaNombre,
        campo: r.campo,
        monto: r.costoTotal,
      };
    }
    if (cType === 'gasoil') {
      const r = gasoil.find((x) => x.id === id);
      if (!r) return null;
      return {
        id: r.id,
        targetType: 'gasoil',
        label: `Gasoil: ${r.equipo} (${r.galonesConsumidos} gal)`,
        fecha: r.fecha,
        fincaId: r.fincaId,
        fincaNombre: r.fincaNombre,
        campo: r.campo,
        monto: r.costoTotal,
      };
    }
    if (cType === 'production') {
      const r = production.find((x) => x.id === id);
      if (!r) return null;
      return {
        id: r.id,
        targetType: 'production',
        label: `Cosecha: ${r.quintalesProducidos} qq`,
        fecha: r.fechaCosecha,
        fincaId: r.fincaId,
        fincaNombre: r.fincaNombre,
        campo: r.campo,
        monto: r.ingresoBruto,
      };
    }
    if (cType === 'farm') {
      const r = farms.find((x) => x.id === id);
      if (!r) return null;
      return {
        id: r.id,
        targetType: 'farm',
        label: `Finca ${r.nombre}`,
        fecha: r.fechaSiembra || '-',
        fincaId: r.id,
        fincaNombre: r.nombre,
      };
    }
    return null;
  };

  if (raw.status === 'ambiguous') {
    const candidates: VoiceModificationCandidate[] = Array.isArray(raw.candidateIds)
      ? raw.candidateIds
          .map((c: any) => buildCandidateSummary(c?.targetType, String(c?.id || '')))
          .filter((c: VoiceModificationCandidate | null): c is VoiceModificationCandidate => Boolean(c))
          .slice(0, 5)
      : [];
    const spec: VoiceModificationSpec = {
      status: candidates.length > 0 ? 'ambiguous' : 'not_found',
      targetType: (raw.targetType || candidates[0]?.targetType || null) as VoiceModificationSpec['targetType'],
      targetId: null,
      fincaId: candidates[0]?.fincaId || activeFarm?.id || null,
      fincaNombre: candidates[0]?.fincaNombre || activeFarm?.nombre || null,
      recordLabel: 'Seleccionar registro a modificar',
      instructionSummary: String(raw.instructionSummary || params.instruction),
      patch: {},
      changes: [],
      candidates,
    };
    const q =
      String(raw.followUpQuestion || '').trim() ||
      (candidates.length > 0
        ? `Encontré ${candidates.length} registros parecidos. Indica la fecha o elige uno de la lista para modificarlo.`
        : 'No encontré ningún registro que coincida con esa instrucción.');
    return {
      spec,
      followUpQuestion: q,
      summaryText: spec.instructionSummary,
      isComplete: false,
    };
  }

  const validIsoDate = (val: unknown): string | null => {
    if (typeof val !== 'string') return null;
    const s = val.trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  };
  const validNonNegNum = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const validStr = (val: unknown): string | null => {
    if (typeof val !== 'string') return null;
    const s = val.trim();
    return s.length > 0 ? s : null;
  };

  const tType = raw.targetType as VoiceModificationSpec['targetType'];
  const tId = validStr(raw.targetId);
  const patch: Record<string, unknown> = {};
  const changes: VoiceModificationChange[] = [];
  let recordLabel = '';
  let fincaId: string | null = null;
  let fincaNombre: string | null = null;
  let plotId: string | undefined;

  if (raw.status === 'ready' && tType && tId) {
    if (tType === 'expense') {
      const rec = expenses.find((e) => e.id === tId);
      if (rec) {
        fincaId = rec.fincaId;
        fincaNombre = rec.fincaNombre;
        recordLabel = `${rec.descripcion || rec.actividad} (${rec.fecha})`;

        const nextFecha = validIsoDate(raw.fecha);
        if (nextFecha && nextFecha !== rec.fecha) {
          patch.fecha = nextFecha;
          changes.push({ fieldKey: 'fecha', fieldLabel: 'Fecha', oldValue: rec.fecha, newValue: nextFecha });
        }
        const nextCampo = validStr(raw.campo);
        if (nextCampo !== null && nextCampo !== rec.campo) {
          patch.campo = nextCampo;
          changes.push({ fieldKey: 'campo', fieldLabel: 'Campo', oldValue: rec.campo || 'General', newValue: nextCampo });
        }
        const nextEtapa = validStr(raw.etapa);
        if (nextEtapa && nextEtapa !== rec.etapa) {
          patch.etapa = nextEtapa;
          changes.push({ fieldKey: 'etapa', fieldLabel: 'Etapa', oldValue: rec.etapa || '-', newValue: nextEtapa });
        }
        const nextCatRaw = validStr(raw.categoria);
        if (nextCatRaw) {
          const matchedCat =
            EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === nextCatRaw.toLowerCase()) || nextCatRaw;
          if (matchedCat !== rec.categoria) {
            patch.categoria = matchedCat;
            changes.push({ fieldKey: 'categoria', fieldLabel: 'Renglón', oldValue: rec.categoria, newValue: matchedCat });
          }
        }
        const nextAct = validStr(raw.actividad);
        if (nextAct && nextAct !== rec.actividad) {
          patch.actividad = nextAct;
          changes.push({ fieldKey: 'actividad', fieldLabel: 'Actividad', oldValue: rec.actividad || '-', newValue: nextAct });
        }
        const nextDesc = validStr(raw.descripcion);
        if (nextDesc && nextDesc !== rec.descripcion) {
          patch.descripcion = nextDesc;
          changes.push({ fieldKey: 'descripcion', fieldLabel: 'Descripción', oldValue: rec.descripcion, newValue: nextDesc });
        }
        const nextProv = validStr(raw.proveedor);
        if (nextProv && nextProv !== rec.proveedor) {
          patch.proveedor = nextProv;
          changes.push({ fieldKey: 'proveedor', fieldLabel: 'Proveedor', oldValue: rec.proveedor || '-', newValue: nextProv });
        }
        const nextUnit = validStr(raw.unidad);
        if (nextUnit && nextUnit !== rec.unidad) {
          patch.unidad = nextUnit;
          changes.push({ fieldKey: 'unidad', fieldLabel: 'Unidad', oldValue: rec.unidad, newValue: nextUnit });
        }
        const nextObs = validStr(raw.observaciones);
        if (nextObs && nextObs !== rec.observaciones) {
          patch.observaciones = nextObs;
          changes.push({ fieldKey: 'observaciones', fieldLabel: 'Observaciones', oldValue: rec.observaciones || '-', newValue: nextObs });
        }

        const nextCant = validNonNegNum(raw.cantidad);
        const nextPUnit = validNonNegNum(raw.precioUnitario);
        const nextImporteExplicit = validNonNegNum(raw.importe);

        const effCant = nextCant !== null ? nextCant : rec.cantidad;
        let effPUnit = nextPUnit !== null ? nextPUnit : rec.precioUnitario;
        let effImporte = Math.round(effCant * effPUnit * 100) / 100;

        if (nextImporteExplicit !== null && nextPUnit === null) {
          effImporte = nextImporteExplicit;
          effPUnit = effCant > 0 ? Math.round((effImporte / effCant) * 100) / 100 : effImporte;
          patch.importe = effImporte;
          patch.precioUnitario = effPUnit;
        } else {
          if (nextCant !== null && nextCant !== rec.cantidad) patch.cantidad = nextCant;
          if (nextPUnit !== null && nextPUnit !== rec.precioUnitario) patch.precioUnitario = nextPUnit;
          if (nextCant !== null || nextPUnit !== null) {
            patch.importe = effImporte;
          }
        }

        if (nextCant !== null && nextCant !== rec.cantidad) {
          changes.push({
            fieldKey: 'cantidad',
            fieldLabel: 'Cantidad',
            oldValue: `${formatServerNumber(rec.cantidad)} ${rec.unidad}`,
            newValue: `${formatServerNumber(nextCant)} ${nextUnit || rec.unidad}`,
          });
        }
        if (effPUnit !== rec.precioUnitario) {
          changes.push({
            fieldKey: 'precioUnitario',
            fieldLabel: 'Precio unitario',
            oldValue: formatServerMoney(rec.precioUnitario),
            newValue: formatServerMoney(effPUnit),
          });
        }
        if (effImporte !== rec.importe) {
          changes.push({
            fieldKey: 'importe',
            fieldLabel: 'Total (RD$)',
            oldValue: formatServerMoney(rec.importe),
            newValue: formatServerMoney(effImporte),
          });
        }
      }
    } else if (tType === 'application') {
      const rec = applications.find((a) => a.id === tId);
      if (rec) {
        fincaId = rec.fincaId;
        fincaNombre = rec.fincaNombre;
        recordLabel = `Aplicación ${rec.productoComercial} (${rec.fecha})`;
        const nextFecha = validIsoDate(raw.fecha);
        if (nextFecha && nextFecha !== rec.fecha) {
          patch.fecha = nextFecha;
          changes.push({ fieldKey: 'fecha', fieldLabel: 'Fecha', oldValue: rec.fecha, newValue: nextFecha });
        }
        const nextProd = validStr(raw.productoComercial);
        if (nextProd && nextProd !== rec.productoComercial) {
          patch.productoComercial = nextProd;
          changes.push({ fieldKey: 'productoComercial', fieldLabel: 'Producto', oldValue: rec.productoComercial, newValue: nextProd });
        }
        const nextCampo = validStr(raw.campo);
        if (nextCampo && nextCampo !== rec.campo) {
          patch.campo = nextCampo;
          changes.push({ fieldKey: 'campo', fieldLabel: 'Campo', oldValue: rec.campo || 'General', newValue: nextCampo });
        }
        const nextCant = validNonNegNum(raw.cantidadProducto ?? raw.cantidad);
        if (nextCant !== null && nextCant !== rec.cantidadProducto) {
          patch.cantidadProducto = nextCant;
          changes.push({
            fieldKey: 'cantidadProducto',
            fieldLabel: 'Cantidad producto',
            oldValue: `${formatServerNumber(rec.cantidadProducto)} ${rec.unidadProducto}`,
            newValue: `${formatServerNumber(nextCant)} ${rec.unidadProducto}`,
          });
        }
        const nextPUnit = validNonNegNum(raw.precioUnitarioProducto ?? raw.precioUnitario);
        if (nextPUnit !== null && nextPUnit !== rec.precioUnitarioProducto) {
          patch.precioUnitarioProducto = nextPUnit;
          changes.push({
            fieldKey: 'precioUnitarioProducto',
            fieldLabel: 'Precio unitario',
            oldValue: formatServerMoney(rec.precioUnitarioProducto),
            newValue: formatServerMoney(nextPUnit),
          });
        }
        const nextArea = validNonNegNum(raw.areaTratada);
        if (nextArea !== null && nextArea !== rec.areaTratada) {
          patch.areaTratada = nextArea;
          changes.push({
            fieldKey: 'areaTratada',
            fieldLabel: 'Área tratada',
            oldValue: `${formatServerNumber(rec.areaTratada)} ta`,
            newValue: `${formatServerNumber(nextArea)} ta`,
          });
        }
        const nextTarifa = validNonNegNum(raw.tarifaServicioPorTarea);
        if (nextTarifa !== null && nextTarifa !== rec.tarifaServicioPorTarea) {
          patch.tarifaServicioPorTarea = nextTarifa;
          changes.push({
            fieldKey: 'tarifaServicioPorTarea',
            fieldLabel: 'Tarifa servicio / tarea',
            oldValue: formatServerMoney(rec.tarifaServicioPorTarea),
            newValue: formatServerMoney(nextTarifa),
          });
        }
      }
    } else if (tType === 'gasoil') {
      const rec = gasoil.find((g) => g.id === tId);
      if (rec) {
        fincaId = rec.fincaId;
        fincaNombre = rec.fincaNombre;
        recordLabel = `Gasoil ${rec.equipo} (${rec.fecha})`;
        const nextFecha = validIsoDate(raw.fecha);
        if (nextFecha && nextFecha !== rec.fecha) {
          patch.fecha = nextFecha;
          changes.push({ fieldKey: 'fecha', fieldLabel: 'Fecha', oldValue: rec.fecha, newValue: nextFecha });
        }
        const nextEquipo = validStr(raw.equipo);
        if (nextEquipo && nextEquipo !== rec.equipo) {
          patch.equipo = nextEquipo;
          changes.push({ fieldKey: 'equipo', fieldLabel: 'Equipo', oldValue: rec.equipo, newValue: nextEquipo });
        }
        const nextGal = validNonNegNum(raw.galonesConsumidos ?? raw.cantidad);
        if (nextGal !== null && nextGal !== rec.galonesConsumidos) {
          patch.galonesConsumidos = nextGal;
          changes.push({
            fieldKey: 'galonesConsumidos',
            fieldLabel: 'Galones',
            oldValue: `${formatServerNumber(rec.galonesConsumidos)} gal`,
            newValue: `${formatServerNumber(nextGal)} gal`,
          });
        }
        const nextPGal = validNonNegNum(raw.precioPorGalon ?? raw.precioUnitario);
        if (nextPGal !== null && nextPGal !== rec.precioPorGalon) {
          patch.precioPorGalon = nextPGal;
          changes.push({
            fieldKey: 'precioPorGalon',
            fieldLabel: 'Precio por galón',
            oldValue: formatServerMoney(rec.precioPorGalon),
            newValue: formatServerMoney(nextPGal),
          });
        }
        const nextHi = validNonNegNum(raw.horometroInicial);
        if (nextHi !== null && nextHi !== rec.horometroInicial) {
          patch.horometroInicial = nextHi;
          changes.push({ fieldKey: 'horometroInicial', fieldLabel: 'Horómetro inicial', oldValue: String(rec.horometroInicial), newValue: String(nextHi) });
        }
        const nextHf = validNonNegNum(raw.horometroFinal);
        if (nextHf !== null && nextHf !== rec.horometroFinal) {
          patch.horometroFinal = nextHf;
          changes.push({ fieldKey: 'horometroFinal', fieldLabel: 'Horómetro final', oldValue: String(rec.horometroFinal), newValue: String(nextHf) });
        }
      }
    } else if (tType === 'production') {
      const rec = production.find((p) => p.id === tId);
      if (rec) {
        fincaId = rec.fincaId;
        fincaNombre = rec.fincaNombre;
        recordLabel = `Cosecha ${rec.fincaNombre} (${rec.fechaCosecha})`;
        const nextFecha = validIsoDate(raw.fechaCosecha ?? raw.fecha);
        if (nextFecha && nextFecha !== rec.fechaCosecha) {
          patch.fechaCosecha = nextFecha;
          changes.push({ fieldKey: 'fechaCosecha', fieldLabel: 'Fecha cosecha', oldValue: rec.fechaCosecha, newValue: nextFecha });
        }
        const nextQq = validNonNegNum(raw.quintalesProducidos);
        if (nextQq !== null && nextQq !== rec.quintalesProducidos) {
          patch.quintalesProducidos = nextQq;
          changes.push({ fieldKey: 'quintalesProducidos', fieldLabel: 'Quintales', oldValue: `${formatServerNumber(rec.quintalesProducidos)} qq`, newValue: `${formatServerNumber(nextQq)} qq` });
        }
        const nextPQq = validNonNegNum(raw.precioPorQuintal ?? raw.precioUnitario);
        if (nextPQq !== null && nextPQq !== rec.precioPorQuintal) {
          patch.precioPorQuintal = nextPQq;
          changes.push({ fieldKey: 'precioPorQuintal', fieldLabel: 'Precio / qq', oldValue: formatServerMoney(rec.precioPorQuintal), newValue: formatServerMoney(nextPQq) });
        }
        const nextRecup = validNonNegNum(raw.montoRecuperado);
        if (nextRecup !== null && nextRecup !== rec.montoRecuperado) {
          patch.montoRecuperado = nextRecup;
          changes.push({ fieldKey: 'montoRecuperado', fieldLabel: 'Monto cobrado', oldValue: formatServerMoney(rec.montoRecuperado), newValue: formatServerMoney(nextRecup) });
        }
        const nextCli = validStr(raw.clienteFactoria);
        if (nextCli && nextCli !== rec.clienteFactoria) {
          patch.clienteFactoria = nextCli;
          changes.push({ fieldKey: 'clienteFactoria', fieldLabel: 'Factoría / Cliente', oldValue: rec.clienteFactoria || '-', newValue: nextCli });
        }
      }
    } else if (tType === 'farm') {
      const rec = farms.find((f) => f.id === tId);
      if (rec) {
        fincaId = rec.id;
        fincaNombre = rec.nombre;
        recordLabel = `Finca ${rec.nombre}`;
        const nextNombre = validStr(raw.nombre);
        if (nextNombre && nextNombre !== rec.nombre) {
          patch.nombre = nextNombre;
          changes.push({ fieldKey: 'nombre', fieldLabel: 'Nombre finca', oldValue: rec.nombre, newValue: nextNombre });
        }
        const nextEnc = validStr(raw.encargado);
        if (nextEnc && nextEnc !== rec.encargado) {
          patch.encargado = nextEnc;
          changes.push({ fieldKey: 'encargado', fieldLabel: 'Encargado', oldValue: rec.encargado || '-', newValue: nextEnc });
        }
        const nextProp = validStr(raw.propietario);
        if (nextProp && nextProp !== rec.propietario) {
          patch.propietario = nextProp;
          changes.push({ fieldKey: 'propietario', fieldLabel: 'Propietario', oldValue: rec.propietario || '-', newValue: nextProp });
        }
        const nextEtapa = validStr(raw.etapaActual ?? raw.etapa);
        if (nextEtapa && nextEtapa !== rec.etapaActual) {
          patch.etapaActual = nextEtapa;
          changes.push({ fieldKey: 'etapaActual', fieldLabel: 'Etapa', oldValue: rec.etapaActual || '-', newValue: nextEtapa });
        }
        const nextSiembra = validIsoDate(raw.fechaSiembra ?? raw.fecha);
        if (nextSiembra && nextSiembra !== rec.fechaSiembra) {
          patch.fechaSiembra = nextSiembra;
          changes.push({ fieldKey: 'fechaSiembra', fieldLabel: 'Fecha de siembra', oldValue: rec.fechaSiembra || '-', newValue: nextSiembra });
        }
        const nextArea = validNonNegNum(raw.areaTotalTareas);
        if (nextArea !== null && nextArea > 0 && nextArea !== rec.areaTotalTareas) {
          patch.areaTotalTareas = nextArea;
          changes.push({ fieldKey: 'areaTotalTareas', fieldLabel: 'Área (tareas)', oldValue: `${formatServerNumber(rec.areaTotalTareas)} ta`, newValue: `${formatServerNumber(nextArea)} ta` });
        }
        const nextPct = validNonNegNum(raw.porcentajeEncargado);
        if (nextPct !== null && nextPct <= 100 && nextPct !== rec.porcentajeEncargado) {
          patch.porcentajeEncargado = nextPct;
          changes.push({ fieldKey: 'porcentajeEncargado', fieldLabel: '% Encargado', oldValue: `${rec.porcentajeEncargado}%`, newValue: `${nextPct}%` });
        }
      }
    } else if (tType === 'farm_plot') {
      const rec = farms.find((f) => f.id === tId);
      const pid = validStr(raw.plotId);
      const plot = rec && pid ? rec.campos.find((c) => c.id === pid) : undefined;
      if (rec && plot) {
        fincaId = rec.id;
        fincaNombre = rec.nombre;
        plotId = plot.id;
        recordLabel = `${plot.nombre} (en ${rec.nombre})`;
        const updatedPlot = { ...plot };
        const pNom = validStr(raw.plotNombre ?? raw.nombre);
        if (pNom && pNom !== plot.nombre) {
          updatedPlot.nombre = pNom;
          changes.push({ fieldKey: 'plotNombre', fieldLabel: 'Nombre campo', oldValue: plot.nombre, newValue: pNom });
        }
        const pArea = validNonNegNum(raw.plotAreaTareas ?? raw.areaTotalTareas);
        if (pArea !== null && pArea !== plot.areaTareas) {
          updatedPlot.areaTareas = pArea;
          changes.push({ fieldKey: 'plotAreaTareas', fieldLabel: 'Área campo', oldValue: `${formatServerNumber(plot.areaTareas)} ta`, newValue: `${formatServerNumber(pArea)} ta` });
        }
        const pVar = validStr(raw.plotVariedad ?? raw.variedad);
        if (pVar && pVar !== plot.variedad) {
          updatedPlot.variedad = pVar;
          changes.push({ fieldKey: 'plotVariedad', fieldLabel: 'Variedad', oldValue: plot.variedad || '-', newValue: pVar });
        }
        const pEtapa = validStr(raw.plotEtapa ?? raw.etapa);
        if (pEtapa && pEtapa !== plot.etapa) {
          updatedPlot.etapa = pEtapa;
          changes.push({ fieldKey: 'plotEtapa', fieldLabel: 'Etapa', oldValue: plot.etapa || '-', newValue: pEtapa });
        }
        if (changes.length > 0) {
          patch.campos = rec.campos.map((c) => (c.id === plot.id ? updatedPlot : c));
        }
      }
    }
  }

  if (changes.length > 0 && tType && tId && fincaId && fincaNombre) {
    const summaryText = `Modificar ${recordLabel} (${fincaNombre}): ${changes
      .map((c) => `${c.fieldLabel} ${c.oldValue} -> ${c.newValue}`)
      .join(', ')}`;
    const spec: VoiceModificationSpec = {
      status: 'ready',
      targetType: tType,
      targetId: tId,
      plotId,
      fincaId,
      fincaNombre,
      recordLabel,
      instructionSummary: summaryText,
      patch,
      changes,
    };
    const q = `Encontré "${recordLabel}" en ${fincaNombre}. Cambiaré ${changes
      .map((c) => `${c.fieldLabel} de ${c.oldValue} a ${c.newValue}`)
      .join(', ')}. ¿Confirmas que aplique esta modificación?`;
    return {
      spec,
      followUpQuestion: q,
      summaryText,
      isComplete: true,
    };
  }

  const notFoundSpec: VoiceModificationSpec = {
    status: 'not_found',
    targetType: tType || null,
    targetId: null,
    fincaId: activeFarm?.id || null,
    fincaNombre: activeFarm?.nombre || null,
    recordLabel: 'Sin registro identificado',
    instructionSummary: String(raw.instructionSummary || params.instruction),
    patch: {},
    changes: [],
  };
  return {
    spec: notFoundSpec,
    followUpQuestion:
      String(raw.followUpQuestion || '').trim() ||
      'No identifiqué exactamente qué registro o qué valor deseas cambiar. Dime el nombre de la finca, el gasto o dato y el nuevo valor.',
    summaryText: notFoundSpec.instructionSummary,
    isComplete: false,
  };
}

export interface AskAssistantInput {
  question: string;
  activeFarmId?: string | null;
  canMutateRules: boolean;
  mode?: AiReasoningMode;
  enableWebSearch?: boolean;
  forceGenerateArtifact?: boolean;
  dataset: {
    farms: Farm[];
    expenses: Expense[];
    applications: ApplicationRecord[];
    gasoil: GasoilRecord[];
    production: ProductionRecord[];
    settlementItems: SettlementItem[];
    pumpSessions: PumpSessionRecord[];
    pumpTankLogs?: PumpTankLogRecord[];
    dailyLogs?: DailyLogRecord[];
    varietiesCatalog?: RiceVariety[];
    financingConfig?: FinancingConfig;
  };
  stageRules: StageActivityRule[];
  cropKnowledge?: CropKnowledgeItem[];
  issuedReceipts?: IssuedReceiptRecord[];
  history: AiAssistantChatMessage[];
}

export interface AskAssistantRuleUpdate {
  action: 'set_once_per_stage' | 'set_repeatable';
  label: string;
  categoria: string;
  keywords: string[];
  notes: string;
}

export interface AskAssistantKnowledgeUpdate {
  action: 'learn' | 'update';
  topic: CropKnowledgeTopic;
  title: string;
  summary: string;
  keywords: string[];
  farmId?: string | null;
  farmName?: string | null;
  varietyName?: string | null;
  stage?: string | null;
  confidence?: 'high' | 'medium';
}

export interface AskAssistantOutput {
  replyText: string;
  spokenSummary: string;
  mode: AiReasoningMode;
  usedWebSearch: boolean;
  webSources: { title?: string; url: string }[];
  matchingRecords: AiAssistantMatchItem[];
  ruleUpdates: AskAssistantRuleUpdate[];
  knowledgeUpdates: AskAssistantKnowledgeUpdate[];
  generatedArtifact: AiGeneratedArtifact | null;
}

const VALID_KNOWLEDGE_TOPICS: CropKnowledgeTopic[] = [
  'variedad_ciclo',
  'fertilizacion',
  'control_plagas',
  'preparacion_suelo',
  'riego_bomba',
  'cosecha_rendimiento',
  'manejo_general',
];

const VALID_ARTIFACT_TYPES: AiGeneratedArtifactType[] = [
  'plan_manejo',
  'reporte_comparativo',
  'proyeccion_cosecha',
  'calendario_labores',
  'nota_bitacora',
  'accion_sistema',
];

const VALID_SUGGESTED_ACTIONS: AiArtifactSuggestedAction[] = [
  'none',
  'download_pdf',
  'download_excel',
  'export_csv',
  'save_daily_log',
  'save_knowledge',
];

function sanitizeGeneratedArtifact(
  raw: any,
  farms: Farm[],
  activeFarm: Farm | null
): AiGeneratedArtifact | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title || '').trim();
  const markdownBody = String(raw.markdownBody || '').trim();
  const sectionsRaw = Array.isArray(raw.sections) ? raw.sections : [];
  const sections = sectionsRaw
    .map((s: any) => ({
      heading: String(s?.heading || '').trim() || 'Detalle',
      bullets: Array.isArray(s?.bullets)
        ? s.bullets.map((b: any) => String(b || '').trim()).filter(Boolean)
        : [],
      body: s?.body ? String(s.body).trim() : undefined,
    }))
    .filter((s: any) => s.heading || s.bullets.length > 0 || s.body);

  let table: { headers: string[]; rows: (string | number)[][] } | null = null;
  if (raw.table && Array.isArray(raw.table.headers) && raw.table.headers.length > 0) {
    const headers = raw.table.headers.map((h: any) => String(h ?? '').trim()).filter(Boolean);
    const rows = Array.isArray(raw.table.rows)
      ? raw.table.rows
          .filter((r: any) => Array.isArray(r))
          .map((r: any[]) =>
            headers.map((_h: string, idx: number) => {
              const cell = r[idx];
              return typeof cell === 'number' && Number.isFinite(cell)
                ? cell
                : String(cell ?? '-').trim();
            })
          )
      : [];
    if (headers.length > 0 && rows.length > 0) {
      table = { headers, rows };
    }
  }

  if (!title && !markdownBody && sections.length === 0 && !table) {
    return null;
  }

  const rawType = String(raw.type || '').trim() as AiGeneratedArtifactType;
  const type: AiGeneratedArtifactType = VALID_ARTIFACT_TYPES.includes(rawType)
    ? rawType
    : 'plan_manejo';

  const rawAction = String(raw.suggestedAction || '').trim() as AiArtifactSuggestedAction;
  const suggestedAction: AiArtifactSuggestedAction = VALID_SUGGESTED_ACTIONS.includes(rawAction)
    ? rawAction
    : table
    ? 'export_csv'
    : 'none';

  let matchedFarm = activeFarm;
  if (raw.farmId) {
    matchedFarm = farms.find((f) => f.id === String(raw.farmId)) || matchedFarm;
  } else if (raw.farmName) {
    const fn = String(raw.farmName).trim().toLowerCase();
    matchedFarm =
      farms.find((f) => String(f.nombre || '').trim().toLowerCase() === fn) ||
      farms.find((f) => String(f.nombre || '').trim().toLowerCase().includes(fn)) ||
      matchedFarm;
  }

  const notePayload =
    raw.notePayload && typeof raw.notePayload === 'object'
      ? {
          tituloActividad: String(raw.notePayload.tituloActividad || title || 'Nota técnica IA').trim(),
          mensaje: String(raw.notePayload.mensaje || markdownBody || '').trim(),
          novedades: String(raw.notePayload.novedades || '').trim(),
          campo: String(raw.notePayload.campo || 'General').trim(),
        }
      : undefined;

  return {
    id: `art-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    title: title || 'Documento generado por IA',
    subtitle: raw.subtitle ? String(raw.subtitle).trim() : undefined,
    farmId: matchedFarm ? matchedFarm.id : null,
    farmName: matchedFarm ? matchedFarm.nombre : raw.farmName ? String(raw.farmName).trim() : null,
    createdAt: new Date().toISOString(),
    markdownBody:
      markdownBody ||
      sections
        .map(
          (s: any) =>
            `${s.heading}\n${s.body ? `${s.body}\n` : ''}${s.bullets
              .map((b: string) => `- ${b}`)
              .join('\n')}`
        )
        .join('\n\n'),
    sections,
    table,
    suggestedAction,
    notePayload: notePayload && notePayload.mensaje ? notePayload : undefined,
  };
}

export async function askFarmAiAssistant(
  input: AskAssistantInput
): Promise<AskAssistantOutput> {
  const ai = getAiClient();
  const mode: AiReasoningMode =
    input.mode === 'farm_only' || input.mode === 'gemini_free' ? input.mode : 'hybrid';
  const enableWebSearch = Boolean(input.enableWebSearch) && mode !== 'farm_only';
  const {
    farms,
    expenses,
    applications,
    gasoil,
    production,
    settlementItems,
    pumpSessions,
    pumpTankLogs = [],
    dailyLogs = [],
    varietiesCatalog = [],
    financingConfig,
  } = input.dataset;
  const issuedReceipts = Array.isArray(input.issuedReceipts) ? input.issuedReceipts : [];
  const cropKnowledge = Array.isArray(input.cropKnowledge) ? input.cropKnowledge : [];
  const activeFinConfig = financingConfig || DEFAULT_FINANCING_CONFIG;

  const activeFarm = input.activeFarmId
    ? farms.find((f) => f.id === input.activeFarmId) || null
    : null;

  const qNorm = input.question
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const receiptCodeMatch =
    qNorm.match(/\brec[-\s]?0*(\d{1,8})\b/i) ||
    qNorm.match(/\brecibo\s*(?:numero|nro\.?|no\.?|#)?\s*0*(\d{1,8})\b/i);

  if (receiptCodeMatch && !input.forceGenerateArtifact) {
    const seqNum = parseInt(receiptCodeMatch[1], 10);
    const targetCode = `REC-${String(seqNum).padStart(4, '0')}`;
    const foundReceipt = issuedReceipts.find(
      (r) =>
        r.seqNumber === seqNum ||
        String(r.receiptNumber || '').toUpperCase() === targetCode
    );
    if (foundReceipt) {
      const emisionDateTime = foundReceipt.createdAt
        ? new Date(foundReceipt.createdAt).toLocaleString('es-DO', {
            dateStyle: 'medium',
            timeStyle: 'short',
          })
        : foundReceipt.fechaEmision;
      const itemLines = foundReceipt.items
        .map(
          (it, idx) =>
            `${idx + 1}. **${it.description}** — ${Number(it.quantity).toLocaleString('en-US', {
              maximumFractionDigits: 2,
            })} ${it.unitLabel || 'u.'} × RD$${Number(it.unitPrice).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })} = **RD$${Number(it.total).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}**`
        )
        .join('\n');
      const totalFmt = `RD$${Number(foundReceipt.totalAmount).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
      const replyText = [
        `📄 **Recibo ${foundReceipt.receiptNumber}**`,
        `- **Proveedor:** ${foundReceipt.proveedor}`,
        `- **Fincas / Destinos:** ${foundReceipt.fincasLabel}`,
        `- **Modalidad:** ${foundReceipt.modalidadAplicacion}${
          foundReceipt.tipoTerreno ? ` (${foundReceipt.tipoTerreno})` : ''
        }`,
        `- **Fecha del evento / actividad:** ${foundReceipt.fechaActividad}`,
        `- **Fecha de emisión del recibo:** ${emisionDateTime} (por ${foundReceipt.createdByName})`,
        `- **Total pagado:** ${totalFmt}`,
        `\n**Actividades pagadas en este recibo (${foundReceipt.items.length}):**\n${itemLines}`,
        foundReceipt.observaciones ? `\n_Notas: ${foundReceipt.observaciones}_` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const spokenItems = foundReceipt.items
        .slice(0, 3)
        .map((it) => it.description)
        .join(', ');
      const spokenSummary = `El recibo ${foundReceipt.receiptNumber} corresponde a ${
        foundReceipt.proveedor
      } en ${foundReceipt.fincasLabel}, evento del ${
        foundReceipt.fechaActividad
      }, emitido el ${foundReceipt.fechaEmision}, por un total de ${totalFmt}. Actividades pagadas: ${
        spokenItems || foundReceipt.activitiesSummary
      }.`.slice(0, 540);

      return {
        replyText,
        spokenSummary,
        mode,
        usedWebSearch: false,
        webSources: [],
        matchingRecords: foundReceipt.items.map((it) => ({
          fecha: foundReceipt.fechaActividad,
          fincaNombre: it.farmName || foundReceipt.fincasLabel,
          campo: foundReceipt.receiptNumber,
          etapa: foundReceipt.modalidadAplicacion,
          categoria: `Recibo ${foundReceipt.receiptNumber}`,
          concepto: it.description,
          cantidad: `${it.quantity} ${it.unitLabel || ''}`.trim(),
          monto: Number(it.total) || 0,
        })),
        ruleUpdates: [],
        knowledgeUpdates: [],
        generatedArtifact: null,
      };
    }

    const notFoundText = `No encontré ningún recibo emitido con el número **${targetCode}**. ${
      issuedReceipts.length > 0
        ? `Actualmente hay ${issuedReceipts.length} recibo(s) registrado(s); el más reciente es **${issuedReceipts[0].receiptNumber}**.`
        : 'Todavía no se ha emitido ningún recibo con número único.'
    }`;
    return {
      replyText: notFoundText,
      spokenSummary: notFoundText.replace(/\*\*/g, ''),
      mode,
      usedWebSearch: false,
      webSources: [],
      matchingRecords: [],
      ruleUpdates: [],
      knowledgeUpdates: [],
      generatedArtifact: null,
    };
  }

  const mentionedFarmIds = new Set(
    farms
      .filter((f) => {
        const fn = (f.nombre || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim();
        return fn.length >= 3 && qNorm.includes(fn);
      })
      .map((f) => f.id)
  );

  // Global production cost & category share (matches computeDashboardMetrics exactly)
  const globalByCategory = new Map<string, { monto: number; count: number }>();
  let globalDirectSum = 0;
  let globalFinManual = 0;
  let globalFinCalc = 0;
  for (const e of expenses) {
    const imp = Number(e.importe) || 0;
    globalDirectSum += imp;
    if (e.categoria === 'Financiamiento') {
      globalFinManual += imp;
    }
    const finRes = resolveExpenseFinancingInterest(e, activeFinConfig);
    globalFinCalc += finRes.interestAmount;
    const catKey = e.categoria || 'Otros gastos';
    const cur = globalByCategory.get(catKey) || { monto: 0, count: 0 };
    cur.monto += imp;
    cur.count += 1;
    globalByCategory.set(catKey, cur);
  }
  if (globalFinCalc > 0) {
    const curFin = globalByCategory.get('Financiamiento') || { monto: 0, count: 0 };
    curFin.monto += globalFinCalc;
    globalByCategory.set('Financiamiento', curFin);
  }
  const globalDirectOps = Math.max(0, globalDirectSum - globalFinManual);
  const globalFinTotal = Math.round((globalFinManual + globalFinCalc) * 100) / 100;
  const globalTotalProductionCost = Math.round((globalDirectOps + globalFinTotal) * 100) / 100;
  const globalTotalTareas = Math.round(
    farms.reduce((acc, f) => acc + resolveEffectiveFarmAreaServer(f as unknown as FarmContextItem), 0) * 100
  ) / 100;
  const globalGrossIncome = Math.round(
    production.reduce((acc, p) => acc + (Number(p.ingresoBruto) || 0), 0) * 100
  ) / 100;

  const resumenGeneralCostos = {
    totalFincas: farms.length,
    areaTotalTareasGlobal: globalTotalTareas,
    costosOperativosDirectosRD: Math.round(globalDirectOps * 100) / 100,
    financiamientoTotalRD: globalFinTotal,
    costoGeneralProduccionRD: globalTotalProductionCost,
    costoPorTareaGeneralRD:
      globalTotalTareas > 0
        ? Math.round((globalTotalProductionCost / globalTotalTareas) * 100) / 100
        : 0,
    ingresoBrutoGlobalRD: globalGrossIncome,
    desglosePorCategoriaGlobal: Array.from(globalByCategory.entries())
      .map(([categoria, d]) => ({
        categoria,
        registros: d.count,
        montoRD: Math.round(d.monto * 100) / 100,
        porcentajeDelCostoGeneral:
          globalTotalProductionCost > 0
            ? Number(((d.monto / globalTotalProductionCost) * 100).toFixed(2))
            : 0,
        costoPorTareaRD:
          globalTotalTareas > 0
            ? Math.round((d.monto / globalTotalTareas) * 100) / 100
            : 0,
      }))
      .sort((a, b) => b.montoRD - a.montoRD),
  };

  const sowingPattern = /\b(siembr|sembr|trasplant|transplante|semillero)\b/i;
  const todayMs = Date.now();

  // Deterministic pre-aggregated investment summary per farm + category + sowing dates + DAS crop age
  const farmTotalsSummary = farms.map((farm) => {
    const fExp = expenses.filter((e) => e.fincaId === farm.id);
    const fApp = applications.filter((a) => a.fincaId === farm.id);
    const fGas = gasoil.filter((g) => g.fincaId === farm.id);
    const fProd = production.filter((p) => p.fincaId === farm.id);
    const fSet = settlementItems.filter((s) => s.fincaId === farm.id);
    const fPump = pumpSessions.filter((p) => p.fincaId === farm.id);
    const fTankLogs = pumpTankLogs.filter((t) => t.fincaId === farm.id);
    const fLogs = dailyLogs.filter((l) => l.fincaId === farm.id);

    const byCategory = new Map<
      string,
      { totalMonto: number; totalCantidad: number; count: number; items: string[] }
    >();
    let farmCalcInterest = 0;
    let farmDirectSum = 0;
    let farmFinManual = 0;
    for (const e of fExp) {
      const imp = Number(e.importe) || 0;
      farmDirectSum += imp;
      if (e.categoria === 'Financiamiento') farmFinManual += imp;
      const finRes = resolveExpenseFinancingInterest(e, activeFinConfig);
      farmCalcInterest += finRes.interestAmount;
      const key = e.categoria || 'Otros gastos';
      const cur = byCategory.get(key) || {
        totalMonto: 0,
        totalCantidad: 0,
        count: 0,
        items: [],
      };
      cur.totalMonto += imp;
      cur.totalCantidad += Number(e.cantidad) || 0;
      cur.count += 1;
      const finNote =
        finRes.ratePct > 0
          ? ` | Int ${finRes.ratePct}%: RD$${finRes.interestAmount.toFixed(2)}`
          : finRes.ruleSource !== 'disabled' && finRes.ruleSource !== 'manual_financing'
          ? ` | Int: Exento 0%`
          : '';
      cur.items.push(
        `${e.fecha} | ${e.campo || 'General'} | ${e.etapa || farm.etapaActual || '-'} | ${
          e.actividad || e.categoria
        } (${e.descripcion || '-'}): ${e.cantidad} ${e.unidad} @ RD$${Math.round(
          Number(e.precioUnitario) || 0
        )} = RD$${Math.round(imp)}${finNote}`
      );
      byCategory.set(key, cur);
    }

    const farmCostGeneral =
      Math.round((Math.max(0, farmDirectSum - farmFinManual) + farmFinManual + farmCalcInterest) * 100) /
      100;

    let diasDesdeSiembra: number | null = null;
    if (farm.fechaSiembra) {
      const sMs = new Date(`${farm.fechaSiembra.slice(0, 10)}T00:00:00`).getTime();
      if (Number.isFinite(sMs) && todayMs >= sMs) {
        diasDesdeSiembra = Math.round((todayMs - sMs) / (1000 * 60 * 60 * 24));
      }
    }

    const sowingHintsFromExpenses = fExp
      .filter((e) =>
        sowingPattern.test(`${e.actividad} ${e.descripcion} ${e.observaciones}`)
      )
      .slice(0, 15)
      .map((e) => ({
        fuente: 'gasto',
        fecha: e.fecha,
        campo: e.campo || 'General',
        detalle: `${e.actividad || e.categoria}: ${e.descripcion}`,
      }));

    const sowingHintsFromLogs = fLogs
      .filter((l) =>
        sowingPattern.test(`${l.tituloActividad} ${l.mensaje} ${l.novedades}`)
      )
      .slice(0, 15)
      .map((l) => ({
        fuente: 'bitacora',
        fecha: l.fecha,
        campo: l.campo || 'General',
        detalle: `${l.tituloActividad}: ${l.mensaje}`,
      }));

    const avgTankEffPct =
      fTankLogs.length > 0
        ? Math.round(
            (fTankLogs.reduce((s, t) => s + (Number(t.efficiencyPct) || 0), 0) / fTankLogs.length) *
              10
          ) / 10
        : null;

    return {
      fincaId: farm.id,
      nombre: farm.nombre,
      areaTotalTareas: resolveEffectiveFarmAreaServer(farm as unknown as FarmContextItem),
      etapaActual: farm.etapaActual,
      fechaSiembra: farm.fechaSiembra,
      diasDesdeSiembra,
      fechaEstCosecha: farm.fechaEstCosecha,
      encargado: farm.encargado,
      variedades: farm.variedades,
      campos: farm.campos.map((c) => ({
        nombre: c.nombre,
        areaTareas: c.areaTareas,
        etapa: c.etapa,
        variedad: c.variedad,
      })),
      fechasSiembraDetectadas: [
        ...(farm.fechaSiembra
          ? [{ fuente: 'ficha_finca', fecha: farm.fechaSiembra, campo: 'Toda la finca', detalle: 'Fecha de siembra registrada en la finca' }]
          : []),
        ...sowingHintsFromExpenses,
        ...sowingHintsFromLogs,
      ],
      totales: {
        gastoDirectoRD: Math.round(farmDirectSum * 100) / 100,
        interesFinanciamientoCalculado: Math.round(farmCalcInterest * 100) / 100,
        costoGeneralFincaRD: farmCostGeneral,
        aplicacionesTotal: Math.round(fApp.reduce((s, a) => s + (Number(a.costoTotal) || 0), 0) * 100) / 100,
        gasoilGalones: Math.round(fGas.reduce((s, g) => s + (Number(g.galonesConsumidos) || 0), 0) * 100) / 100,
        gasoilCosto: Math.round(fGas.reduce((s, g) => s + (Number(g.costoTotal) || 0), 0) * 100) / 100,
        bombaHoras: Math.round(fPump.reduce((s, p) => s + (Number(p.hoursWorked) || 0), 0) * 100) / 100,
        tanquesBombaRegistrados: fTankLogs.length,
        eficienciaPromedioBombaPct: avgTankEffPct,
        produccionQuintales: Math.round(fProd.reduce((s, p) => s + (Number(p.quintalesProducidos) || 0), 0) * 100) / 100,
        ingresoBruto: Math.round(fProd.reduce((s, p) => s + (Number(p.ingresoBruto) || 0), 0) * 100) / 100,
        liquidacionRegistros: fSet.length,
      },
      resumenPorCategoria: Array.from(byCategory.entries()).map(([categoria, data]) => ({
        categoria,
        registros: data.count,
        totalMonto: Math.round(data.totalMonto * 100) / 100,
        porcentajeEnEstaFinca:
          farmCostGeneral > 0
            ? Number(((data.totalMonto / farmCostGeneral) * 100).toFixed(2))
            : 0,
        porcentajeDelCostoGeneralGlobal:
          globalTotalProductionCost > 0
            ? Number(((data.totalMonto / globalTotalProductionCost) * 100).toFixed(2))
            : 0,
        totalCantidad: Math.round(data.totalCantidad * 100) / 100,
        detalles: data.items.slice(0, 60),
      })),
    };
  });

  const questionTokens = qNorm
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !['de', 'la', 'el', 'en', 'los', 'las', 'que', 'fue', 'cual', 'como'].includes(t));

  const relevanceScore = (fincaId: string, text: string) => {
    let score = mentionedFarmIds.has(fincaId) ? 5 : 0;
    const norm = text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    for (const tk of questionTokens) {
      if (norm.includes(tk)) score += 3;
    }
    return score;
  };

  // Prioritize records matching the question & mentioned farms so nothing gets truncated
  const prioritizedExpenses = [...expenses].sort(
    (a, b) =>
      relevanceScore(b.fincaId, `${b.fincaNombre} ${b.campo} ${b.categoria} ${b.actividad} ${b.descripcion}`) -
      relevanceScore(a.fincaId, `${a.fincaNombre} ${a.campo} ${a.categoria} ${a.actividad} ${a.descripcion}`)
  );

  const compactExpenses = prioritizedExpenses.slice(0, 500).map((e) => ({
    fecha: e.fecha,
    finca: e.fincaNombre,
    campo: e.campo || 'General',
    etapa: e.etapa,
    categoria: e.categoria,
    actividad: e.actividad,
    descripcion: e.descripcion,
    proveedor: e.proveedor,
    cantidad: e.cantidad,
    unidad: e.unidad,
    precioUnitario: e.precioUnitario,
    importe: e.importe,
  }));

  const prioritizedDailyLogs = [...dailyLogs].sort(
    (a, b) =>
      relevanceScore(b.fincaId, `${b.fincaNombre} ${b.campo} ${b.tituloActividad} ${b.mensaje} ${b.novedades}`) -
      relevanceScore(a.fincaId, `${a.fincaNombre} ${a.campo} ${a.tituloActividad} ${a.mensaje} ${a.novedades}`)
  );

  const compactDailyLogs = prioritizedDailyLogs.slice(0, 110).map((l) => ({
    fecha: l.fecha,
    finca: l.fincaNombre,
    campo: l.campo || 'General',
    etapa: l.etapa,
    actividad: l.tituloActividad,
    mensaje: l.mensaje,
    novedades: l.novedades,
  }));

  const compactApplications = applications.slice(0, 140).map((a) => ({
    fecha: a.fecha,
    finca: a.fincaNombre,
    campo: a.campo || 'General',
    etapa: a.etapa,
    categoria: a.categoriaProducto,
    producto: a.productoComercial,
    cantidad: a.cantidadProducto,
    unidad: a.unidadProducto,
    areaTratada: a.areaTratada,
    costoProducto: a.costoProducto,
    costoServicio: a.costoServicio,
    costoTotal: a.costoTotal,
  }));

  const compactGasoil = gasoil.slice(0, 80).map((g) => ({
    fecha: g.fecha,
    finca: g.fincaNombre,
    campo: g.campo || 'General',
    etapa: g.etapa,
    equipo: g.equipo,
    actividad: g.actividad,
    galones: g.galonesConsumidos,
    horas: g.horasTrabajadas,
    costoTotal: g.costoTotal,
  }));

  const compactPumpTanks = pumpTankLogs.slice(0, 80).map((t) => ({
    fecha: t.fecha,
    finca: t.fincaNombre,
    bomba: t.pumpBrand,
    encargado: t.encargadoName,
    horasTrabajadas: t.hoursWorked,
    galonesTanque: t.gallons,
    horasEsperadasIseki: t.expectedHours,
    diferenciaHoras: t.diffHours,
    diferenciaGalones: t.diffGallons,
    eficienciaPct: t.efficiencyPct,
    veredicto: t.yieldVerdict,
    notas: t.notas,
  }));

  const compactProduction = production.slice(0, 80).map((p) => ({
    fecha: p.fechaCosecha,
    finca: p.fincaNombre,
    campo: p.campo || 'General',
    etapa: p.etapa,
    variedad: p.variedad,
    quintales: p.quintalesProducidos,
    precioPorQuintal: p.precioPorQuintal,
    ingresoBruto: p.ingresoBruto,
    cliente: p.clienteFactoria,
  }));

  const compactSettlement = settlementItems.slice(0, 80).map((s) => ({
    fecha: s.fecha,
    finca: s.fincaNombre,
    etapa: s.etapa,
    tipo: s.tipo,
    descripcion: s.descripcion,
    monto: s.monto,
  }));

  const compactRules = input.stageRules.map((r) => ({
    label: r.label,
    categoria: r.categoria,
    mode: r.mode,
    keywords: r.keywords,
    notes: r.notes,
  }));

  const compactKnowledge = cropKnowledge.slice(0, 80).map((k) => ({
    topic: k.topic,
    source: k.source,
    pinned: k.pinned,
    farmName: k.farmName || 'Todas las fincas',
    varietyName: k.varietyName || null,
    stage: k.stage || null,
    title: k.title,
    summary: k.summary,
    keywords: k.keywords,
  }));

  const recentHistory = input.history
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'Productor' : 'IA'}: ${m.text}`)
    .join('\n');

  const modeInstructions =
    mode === 'farm_only'
      ? `MODO ACTIVO: "SOLO MIS FINCAS" (estrictamente basado en los registros, memoria del cultivo aprendida y reglas del usuario). Si preguntan algo que no existe en los registros de las fincas ni en la memoria del cultivo, indícalo claramente sin especular.`
      : mode === 'gemini_free'
      ? `MODO ACTIVO: "GEMINI LIBRE" (IA lógica y conversacional abierta estilo Gemini). Puedes responder preguntas generales de agronomía, matemática agrícola, arroz, fertilización, plagas, clima, estrategia de negocio o razonamiento lógico abierto, usando además el contexto real y el conocimiento aprendido de las fincas del productor cuando agregue precisión. NUNCA inventes cifras falsas de las fincas; diferencia claramente entre datos reales registrados y conocimiento agronómico general.`
      : `MODO ACTIVO: "INTELIGENTE HÍBRIDO (MIS FINCAS + GEMINI)" — Combina:
  (A) Cálculos exactos y registros reales de las fincas del usuario (sin inventar jamás montos, fechas ni cantidades).
  (B) Memoria continua aprendida del cultivo ("CONOCIMIENTO APRENDIDO DEL MANEJO DEL CULTIVO").
  (C) Razonamiento lógico y conocimiento agronómico experto estilo Gemini para explicar causas, diagnosticar eficiencia, proyectar cosecha/punto de equilibrio y proponer próximos pasos concretos en arroz bajo riego en República Dominicana.`;

  const systemInstruction = `Eres la Inteligencia Artificial agronómica, lógica y financiera de Control Integral de Finca Arrocera (República Dominicana, moneda RD$, superficie en tareas, arroz bajo riego).
${modeInstructions}

CAPACIDADES PRINCIPALES:

1. CONSULTAS EXACTAS SOBRE FINCAS, FECHAS, COMPRAS, COSTOS Y BOMBA ISEKI:
   - Cuando pregunten por fechas de siembra, compras, quintales, gastos por finca o campo, bomba Iseki (referencia base: 14.27 galones / 44.67 horas = 0.3195 gal/h) o porcentajes del costo general de producción, usa EXCLUSIVAMENTE los datos reales de "RESUMEN GENERAL DE COSTOS Y PORCENTAJES", "RESUMEN Y DETALLE POR FINCA", y las tablas adjuntas.
   - Rellena "matchingRecords" con los registros exactos encontrados cuando la consulta trate sobre datos registrados (vacío [] si es una pregunta puramente teórica/general o de generación sin registros fuente).

2. MEMORIA CONTINUA Y APRENDIZAJE DEL MANEJO DEL CULTIVO:
   - Tienes acceso a "CONOCIMIENTO APRENDIDO DEL MANEJO DEL CULTIVO" (patrones deducidos automáticamente de lo que hace el productor en sus fincas + enseñanzas directas). Úsalo para dar respuestas contextualizadas al estilo propio de manejo de sus fincas (ej. variedades que usa, edad en días desde siembra, intervalo real de abonado, rendimiento de su bomba Iseki, costos por tarea reales).
   - APRENDIZAJE DE CONOCIMIENTO ("knowledgeUpdates"): Si el productor te enseña, corrige o pide recordar un criterio agronómico, dosis, manejo por etapa, preferencia de variedad, observación de bomba o práctica de campo (ej. "aprende que en Las Gordas aplicamos el primer abono a los 18 días", "recuerda que la variedad Juma 69-20 aquí rinde 4.5 quintales por tarea", "anota que el control de caracoles se hace antes de meter agua"), ${
     input.canMutateRules
       ? `devuelve un elemento en "knowledgeUpdates" con action="learn" (o "update"), topic dentro de [${VALID_KNOWLEDGE_TOPICS.join(', ')}], title claro y conciso, summary accionable, keywords en minúsculas sin tildes, y farmName/varietyName/stage si aplica.`
       : `indica amablemente que los usuarios de solo lectura (visor) no pueden guardar aprendizajes permanentes.`
   }
   - REGLAS DE DUPLICIDAD POR ETAPA ("ruleUpdates"): Si el productor enseña o cambia si una labor se hace UNA SOLA VEZ por etapa o es REPETIBLE, ${
     input.canMutateRules
       ? 'devuelve el cambio en "ruleUpdates" (set_once_per_stage o set_repeatable).'
       : 'no emitas ruleUpdates para usuarios visor.'
   }

3. GENERACIÓN ESTRUCTURADA DE PLANES, REPORTES, PROYECCIONES Y ACCIONES ("generatedArtifact"):
   - ${input.forceGenerateArtifact ? 'EL USUARIO ESTÁ PIDIENDO GENERAR UN DOCUMENTO, PLAN, TABLA, PROYECCIÓN O REPORTE POR VOZ: DEBES incluir siempre "generatedArtifact" completo y accionable.' : 'Cuando el usuario pida generar, elaborar, preparar, calcular o redactar un plan de manejo/fertilización/riego, calendario de labores, reporte comparativo entre fincas, proyección de cosecha o punto de equilibrio, nota de bitácora, reporte PDF o respaldo Excel:'}
   - Rellena "generatedArtifact" con:
     * type: uno de [${VALID_ARTIFACT_TYPES.join(', ')}]
     * title: título profesional claro
     * subtitle: contexto breve (finca, etapa, variedad o alcance)
     * farmName: nombre exacto de la finca si aplica (o null si es general)
     * markdownBody: texto limpio y bien estructurado (sin relleno)
     * sections: array de secciones [{ heading, body, bullets }]
     * table: { headers: string[], rows: (string|number)[][] } si aplica una tabla comparativa, calendario o proyección numérica (o null si no aplica)
     * suggestedAction:
       - "download_pdf" si el usuario pidió explícitamente un PDF o reporte imprimible PDF
       - "download_excel" si el usuario pidió respaldo Excel / backup .xlsx
       - "save_daily_log" si pidió redactar/guardar una nota o reporte de bitácora diaria (incluye "notePayload": { tituloActividad, mensaje, novedades, campo })
       - "save_knowledge" si pidió generar y guardar una guía o regla en la memoria del cultivo
       - "export_csv" si contiene una tabla útil descargable
       - "none" en los demás casos
   - Si la pregunta NO solicita generar un plan, tabla, reporte, proyección ni archivo (es solo consulta puntual o charla), pon generatedArtifact = null.

4. FORMATO DE SALIDA:
   - En "spokenSummary": redacta una síntesis natural, directa y fácil de escuchar por voz en español (máximo 550 caracteres, SIN asteriscos, almohadillas, guiones ni viñetas).
   - Categorías válidas en la app: ${EXPENSE_CATEGORIES.join(', ')}.
   ${
     enableWebSearch
       ? `- IMPORTANTE (SALIDA JSON CON BÚSQUEDA WEB): Responde ÚNICAMENTE con un objeto JSON válido (sin texto fuera del JSON) con las llaves exactas: replyText, spokenSummary, matchingRecords, ruleUpdates, knowledgeUpdates, generatedArtifact.`
       : ''
   }`;

  const promptText = `FECHA ACTUAL DEL SISTEMA: ${new Date().toISOString().slice(0, 10)}
FINCA ABIERTA EN PANTALLA: ${activeFarm ? `${activeFarm.nombre} (${activeFarm.etapaActual || 'sin etapa'}, ${activeFarm.areaTotalTareas} tareas)` : 'Vista general / Todas las fincas'}

HISTORIAL RECIENTE DE CONVERSACIÓN:
${recentHistory || 'Sin mensajes previos'}

CONOCIMIENTO APRENDIDO DEL MANEJO DEL CULTIVO (MEMORIA CONTINUA):
${compactKnowledge.length > 0 ? JSON.stringify(compactKnowledge) : '[] (aún en construcción)'}

CATÁLOGO DE VARIEDADES Y CICLOS:
${JSON.stringify(varietiesCatalog)}

REGLAS APRENDIDAS POR ETAPA:
${JSON.stringify(compactRules)}

CONFIGURACIÓN DE INTERESES POR FINANCIAMIENTO:
${JSON.stringify({
  habilitadoGlobal: activeFinConfig.enabled,
  tasaGeneralPct: activeFinConfig.defaultRatePct,
  reglasPorRenglon: activeFinConfig.categoryRules,
  partidasConAjusteManual: Object.keys(activeFinConfig.expenseOverrides).length,
})}

RESUMEN GENERAL DE COSTOS Y PORCENTAJES (TODAS LAS FINCAS):
${JSON.stringify(resumenGeneralCostos)}

RESUMEN Y DETALLE POR FINCA:
${JSON.stringify(farmTotalsSummary)}

GASTOS Y LABORES REGISTRADAS (hasta 500 registros priorizados):
${JSON.stringify(compactExpenses)}

BITÁCORA DIARIA DE CAMPO (hasta 110 registros):
${JSON.stringify(compactDailyLogs)}

APLICACIONES AGRÍCOLAS (hasta 140 registros):
${JSON.stringify(compactApplications)}

GASOIL Y BOMBA (hasta 80 registros):
${JSON.stringify(compactGasoil)}

HISTORIAL DE TANQUES BOMBA ISEKI (hasta 80 registros):
${JSON.stringify(compactPumpTanks)}

PRODUCCIÓN / COSECHA (hasta 80 registros):
${JSON.stringify(compactProduction)}

LIQUIDACIÓN / ADELANTOS (hasta 80 registros):
${JSON.stringify(compactSettlement)}

RECIBOS DE PAGO EMITIDOS CON NÚMERO ÚNICO (hasta 80 registros):
${JSON.stringify(
  issuedReceipts.slice(0, 80).map((r) => ({
    numeroRecibo: r.receiptNumber,
    fechaActividad: r.fechaActividad,
    fechaEmision: r.fechaEmision,
    proveedor: r.proveedor,
    fincas: r.fincasLabel,
    modalidad: r.modalidadAplicacion,
    terreno: r.tipoTerreno,
    totalRD: r.totalAmount,
    actividadesPagadas: r.items.map((it) => ({
      ref: it.refNumber,
      actividad: it.description,
      cantidad: it.quantity,
      precioUnitario: it.unitPrice,
      total: it.total,
    })),
  }))
)}

SOLICITUD O PREGUNTA DEL PRODUCTOR:
${input.question}`;

  const jsonSchema = {
    type: 'object',
    properties: {
      replyText: {
        type: 'string',
        description:
          'Respuesta lógica, clara y detallada en español con cifras reales en RD$, fechas, cantidades y análisis agronómico cuando corresponda.',
      },
      spokenSummary: {
        type: 'string',
        description:
          'Resumen hablado directo y sin markdown (máx. 550 caracteres) para leer en voz alta.',
      },
      matchingRecords: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            fecha: { type: 'string' },
            fincaNombre: { type: 'string' },
            campo: { type: 'string' },
            etapa: { type: 'string' },
            categoria: { type: 'string' },
            concepto: { type: 'string' },
            cantidad: { type: 'string' },
            monto: { type: 'number' },
          },
          required: [
            'fecha',
            'fincaNombre',
            'campo',
            'etapa',
            'categoria',
            'concepto',
            'cantidad',
            'monto',
          ],
        },
      },
      ruleUpdates: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['set_once_per_stage', 'set_repeatable'],
            },
            label: { type: 'string' },
            categoria: { type: 'string' },
            keywords: {
              type: 'array',
              items: { type: 'string' },
            },
            notes: { type: 'string' },
          },
          required: ['action', 'label', 'categoria', 'keywords', 'notes'],
        },
      },
      knowledgeUpdates: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['learn', 'update'] },
            topic: { type: 'string', enum: VALID_KNOWLEDGE_TOPICS },
            title: { type: 'string' },
            summary: { type: 'string' },
            keywords: { type: 'array', items: { type: 'string' } },
            farmName: { type: 'string' },
            varietyName: { type: 'string' },
            stage: { type: 'string' },
            confidence: { type: 'string', enum: ['high', 'medium'] },
          },
          required: ['action', 'topic', 'title', 'summary', 'keywords'],
        },
      },
      generatedArtifact: {
        type: ['object', 'null'],
        properties: {
          type: { type: 'string', enum: VALID_ARTIFACT_TYPES },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          farmName: { type: 'string' },
          markdownBody: { type: 'string' },
          suggestedAction: { type: 'string', enum: VALID_SUGGESTED_ACTIONS },
          sections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                heading: { type: 'string' },
                body: { type: 'string' },
                bullets: { type: 'array', items: { type: 'string' } },
              },
              required: ['heading', 'bullets'],
            },
          },
          table: {
            type: ['object', 'null'],
            properties: {
              headers: { type: 'array', items: { type: 'string' } },
              rows: {
                type: 'array',
                items: {
                  type: 'array',
                  items: { type: ['string', 'number'] },
                },
              },
            },
            required: ['headers', 'rows'],
          },
          notePayload: {
            type: ['object', 'null'],
            properties: {
              tituloActividad: { type: 'string' },
              mensaje: { type: 'string' },
              novedades: { type: 'string' },
              campo: { type: 'string' },
            },
            required: ['tituloActividad', 'mensaje'],
          },
        },
        required: ['type', 'title', 'markdownBody', 'sections', 'suggestedAction'],
      },
    },
    required: [
      'replyText',
      'spokenSummary',
      'matchingRecords',
      'ruleUpdates',
      'knowledgeUpdates',
    ],
  };

  const thinkingLevel = mode === 'farm_only' ? 'low' : 'medium';

  let interaction: any = null;
  let lastErr: any = null;
  const modelsToTry: Array<{ model: string; withThinking: boolean; withSearch: boolean; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', withThinking: true, withSearch: enableWebSearch, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', withThinking: false, withSearch: enableWebSearch, delayMs: 180 },
    ...(enableWebSearch
      ? [{ model: 'gemini-4-hydrogen', withThinking: true, withSearch: false, delayMs: 250 }]
      : []),
  ];

  for (const attempt of modelsToTry) {
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const reqPayload: Record<string, any> = {
        model: attempt.model,
        input: promptText,
        system_instruction: systemInstruction,
        store: false,
      };
      if (attempt.withThinking) {
        reqPayload.generation_config = { thinking_level: thinkingLevel };
      }
      if (attempt.withSearch) {
        reqPayload.tools = [{ type: 'google_search' }];
      } else {
        reqPayload.response_format = {
          type: 'text',
          mime_type: 'application/json',
          schema: jsonSchema,
        };
      }
      interaction = await ai.interactions.create(reqPayload as any);
      break;
    } catch (err: any) {
      lastErr = err;
      console.warn(
        `Gemini interaction failed on ${attempt.model} (search=${attempt.withSearch}):`,
        String(err?.message || err).slice(0, 220)
      );
      if (!isRetryableError(err) && !attempt.withSearch && attempt.model !== 'gemini-4-hydrogen') {
        break;
      }
    }
  }

  if (!interaction) {
    throw new Error(formatFriendlyAiError(lastErr));
  }

  // Extract grounded web citations when google_search was used
  const webSourcesMap = new Map<string, { title?: string; url: string }>();
  for (const step of interaction.steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === 'url_citation' && ann?.url) {
              webSourcesMap.set(String(ann.url), {
                url: String(ann.url),
                title: ann.title ? String(ann.title) : undefined,
              });
            }
          }
        }
      }
    }
  }
  const webSources = Array.from(webSourcesMap.values()).slice(0, 8);

  const rawOutputText = String(interaction.output_text || '').trim();
  let parsed: any = null;
  try {
    parsed = JSON.parse(cleanJsonResponse(rawOutputText));
  } catch {
    // Fallback if web search turn returned rich prose instead of pure JSON
    const firstBrace = rawOutputText.indexOf('{');
    const lastBrace = rawOutputText.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(rawOutputText.slice(firstBrace, lastBrace + 1));
      } catch {
        parsed = null;
      }
    }
    if (!parsed) {
      parsed = {
        replyText: rawOutputText || 'No pude generar una respuesta en este momento.',
        spokenSummary: rawOutputText.replace(/[*#_`]+/g, '').trim().slice(0, 520),
        matchingRecords: [],
        ruleUpdates: [],
        knowledgeUpdates: [],
        generatedArtifact: null,
      };
    }
  }

  const matchingRecords: AiAssistantMatchItem[] = Array.isArray(parsed?.matchingRecords)
    ? parsed.matchingRecords.slice(0, 50).map((it: any) => ({
        fecha: String(it?.fecha || '').slice(0, 10) || '-',
        fincaNombre: String(it?.fincaNombre || '-').trim(),
        campo: String(it?.campo || 'General').trim() || 'General',
        etapa: String(it?.etapa || '-').trim(),
        categoria: String(it?.categoria || '-').trim(),
        concepto: String(it?.concepto || '-').trim(),
        cantidad: String(it?.cantidad || '-').trim(),
        monto: Number(it?.monto) || 0,
      }))
    : [];

  const ruleUpdates: AskAssistantRuleUpdate[] =
    input.canMutateRules && Array.isArray(parsed?.ruleUpdates)
      ? parsed.ruleUpdates
          .filter(
            (u: any) =>
              u &&
              (u.action === 'set_once_per_stage' || u.action === 'set_repeatable') &&
              String(u.label || '').trim()
          )
          .map((u: any) => ({
            action:
              u.action === 'set_repeatable' ? 'set_repeatable' : 'set_once_per_stage',
            label: String(u.label).trim(),
            categoria: String(u.categoria || 'General').trim() || 'General',
            keywords: Array.isArray(u.keywords)
              ? u.keywords.map((k: any) => String(k || '').trim()).filter(Boolean)
              : [],
            notes: String(u.notes || '').trim(),
          }))
      : [];

  const knowledgeUpdates: AskAssistantKnowledgeUpdate[] =
    input.canMutateRules && Array.isArray(parsed?.knowledgeUpdates)
      ? parsed.knowledgeUpdates
          .filter((k: any) => k && String(k.title || '').trim() && String(k.summary || '').trim())
          .map((k: any) => {
            const rawTopic = String(k.topic || '').trim() as CropKnowledgeTopic;
            const topic: CropKnowledgeTopic = VALID_KNOWLEDGE_TOPICS.includes(rawTopic)
              ? rawTopic
              : 'manejo_general';
            const fName = k.farmName ? String(k.farmName).trim() : '';
            const matchedFarm = fName
              ? farms.find(
                  (f) =>
                    String(f.nombre || '').trim().toLowerCase() === fName.toLowerCase() ||
                    String(f.nombre || '').trim().toLowerCase().includes(fName.toLowerCase())
                ) || null
              : null;
            return {
              action: k.action === 'update' ? 'update' : 'learn',
              topic,
              title: String(k.title).trim(),
              summary: String(k.summary).trim(),
              keywords: Array.isArray(k.keywords)
                ? k.keywords.map((kw: any) => String(kw || '').trim().toLowerCase()).filter(Boolean)
                : [],
              farmId: matchedFarm ? matchedFarm.id : null,
              farmName: matchedFarm ? matchedFarm.nombre : fName || null,
              varietyName: k.varietyName ? String(k.varietyName).trim() : null,
              stage: k.stage ? String(k.stage).trim() : null,
              confidence: k.confidence === 'medium' ? 'medium' : 'high',
            };
          })
      : [];

  const generatedArtifact = sanitizeGeneratedArtifact(
    parsed?.generatedArtifact,
    farms,
    activeFarm
  );

  const replyText = String(
    parsed?.replyText ||
      generatedArtifact?.markdownBody ||
      'No pude generar una respuesta en este momento.'
  ).trim();
  const spokenSummary = String(parsed?.spokenSummary || replyText)
    .replace(/[*#_`]+/g, '')
    .trim()
    .slice(0, 620);

  return {
    replyText,
    spokenSummary,
    mode,
    usedWebSearch: enableWebSearch && webSources.length > 0,
    webSources,
    matchingRecords,
    ruleUpdates,
    knowledgeUpdates,
    generatedArtifact,
  };
}

function normalizeExtractedHex(val: unknown, fallback: string): string {
  const raw = String(val || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toUpperCase()}`;
  return fallback;
}

export async function extractReceiptTemplateFromPhoto(params: {
  imageBase64: string;
  mimeType: string;
  templateNameHint?: string;
}): Promise<Omit<ReceiptFormatTemplate, 'id' | 'isBuiltIn' | 'isDefault' | 'createdAt' | 'updatedAt'>> {
  const ai = getAiClient();
  const cleanMime =
    String(params.mimeType || 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
  const rawBase64 = String(params.imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!rawBase64) {
    throw new Error('La imagen del formato está vacía.');
  }

  const basePalette = BUILT_IN_GOSEN_TEMPLATE.palette;
  const baseLayout = BUILT_IN_GOSEN_TEMPLATE.layout;

  const schema = {
    type: 'object',
    properties: {
      name: { type: 'string' },
      description: { type: 'string' },
      palette: {
        type: 'object',
        properties: {
          primaryDarkHex: { type: 'string' },
          headerBgHex: { type: 'string' },
          headerTextHex: { type: 'string' },
          totalBgHex: { type: 'string' },
          totalTextHex: { type: 'string' },
          metaBgHex: { type: 'string' },
          borderHex: { type: 'string' },
          textDarkHex: { type: 'string' },
          mutedTextHex: { type: 'string' },
        },
        required: [
          'primaryDarkHex',
          'headerBgHex',
          'headerTextHex',
          'totalBgHex',
          'totalTextHex',
          'metaBgHex',
          'borderHex',
          'textDarkHex',
          'mutedTextHex',
        ],
      },
      layout: {
        type: 'object',
        properties: {
          orientation: { type: 'string', enum: ['landscape', 'portrait'] },
          titleTemplate: { type: 'string' },
          subtitleTemplate: { type: 'string' },
          providerLabel: { type: 'string' },
          farmsLabel: { type: 'string' },
          terrainLabel: { type: 'string' },
          dateLabel: { type: 'string' },
          columns: {
            type: 'array',
            items: { type: 'string' },
            minItems: 5,
            maxItems: 5,
          },
          totalLabel: { type: 'string' },
          leftSignatureLabel: { type: 'string' },
          rightSignatureTemplate: { type: 'string' },
          showDoubleTotalBorder: { type: 'boolean' },
          showGridLines: { type: 'boolean' },
          currencyPrefix: { type: 'string' },
        },
        required: [
          'orientation',
          'titleTemplate',
          'subtitleTemplate',
          'providerLabel',
          'farmsLabel',
          'terrainLabel',
          'dateLabel',
          'columns',
          'totalLabel',
          'leftSignatureLabel',
          'rightSignatureTemplate',
          'showDoubleTotalBorder',
          'showGridLines',
          'currencyPrefix',
        ],
      },
    },
    required: ['name', 'description', 'palette', 'layout'],
  };

  const systemInstruction = `Eres un experto en diseño documental y extracción de plantillas visuales de recibos, facturas y constancias de pago agrícolas.
Analiza la foto adjunta de un recibo/comprobante de pago y extrae su paleta de colores exacta en hexadecimal (#RRGGBB) y su estructura visual para poder replicar ese mismo formato en PDF y Excel tamaño Carta (8.5×11 pulgadas).

REGLAS IMPORTANTES:
1. Colores hexadecimales exactos (#RRGGBB):
   - primaryDarkHex: color oscuro dominante de títulos y encabezados.
   - headerBgHex: fondo de la cabecera de la tabla.
   - headerTextHex: color de texto en la cabecera de la tabla (por ejemplo #FFFFFF si el fondo es oscuro).
   - totalBgHex: fondo suave de la fila de Total (o #F1F5F9 si es neutro).
   - totalTextHex: color del texto del Total.
   - metaBgHex: fondo de la caja de datos generales / proveedor / fecha.
   - borderHex: color de bordes de tabla y cajas.
   - textDarkHex: color principal de texto en celdas.
   - mutedTextHex: color secundario de subtítulos o firmas.
2. Plantillas parametrizables:
   - En titleTemplate usa "{MODALIDAD_UPPER}" donde va el tipo de labor/aplicación si es un título general (ej. "RECIBO Y CONTROL INTERNO DE {MODALIDAD_UPPER}"), o conserva el encabezado institucional del documento manteniendo "{MODALIDAD_UPPER}" si aplica.
   - En subtitleTemplate usa "{PROVEEDOR}" donde va el nombre del proveedor/empresa.
   - En rightSignatureTemplate usa "{PROVEEDOR}" donde va la firma del proveedor (ej. "Proveedor / Recibido por {PROVEEDOR}").
   - columns debe tener EXACTAMENTE 5 encabezados en orden lógico: [Referencia/Código, Descripción de Labor/Servicio, Cantidad/Tareas, Precio Unitario, Importe Total]. Adapta los textos al estilo visible en la foto.
3. Orientación: usa "landscape" si el recibo de la foto es más ancho que alto (horizontal), o "portrait" si es vertical.`;

  const promptText = params.templateNameHint
    ? `Analiza esta foto de recibo y extrae la plantilla reutilizable completa (nombre sugerido: "${params.templateNameHint}").`
    : 'Analiza esta foto de recibo o factura y extrae su paleta de colores exacta, encabezados, etiquetas de metadatos, columnas (5) y firmas para replicarlo en PDF y Excel 8.5×11.';

  let interaction: any = null;
  let lastErr: any = null;
  for (const attempt of [
    { model: 'gemini-4-hydrogen', withThinking: true, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', withThinking: false, delayMs: 180 },
  ]) {
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const reqPayload: Record<string, any> = {
        model: attempt.model,
        input: [
          { type: 'image', mime_type: cleanMime, data: rawBase64 },
          { type: 'text', text: promptText },
        ],
        system_instruction: systemInstruction,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
        store: false,
      };
      if (attempt.withThinking) {
        reqPayload.generation_config = { thinking_level: 'low' };
      }
      interaction = await ai.interactions.create(reqPayload as any);
      break;
    } catch (err: any) {
      lastErr = err;
      if (!isRetryableError(err) && attempt.model !== 'gemini-4-hydrogen') {
        break;
      }
    }
  }

  if (!interaction) {
    throw new Error(formatFriendlyAiError(lastErr));
  }

  const rawText = String(interaction.output_text || '').trim();
  const parsed = JSON.parse(cleanJsonResponse(rawText));
  const colsRaw = Array.isArray(parsed?.layout?.columns) ? parsed.layout.columns : [];
  const columns: [string, string, string, string, string] = [
    String(colsRaw[0] || baseLayout.columns[0]).trim() || baseLayout.columns[0],
    String(colsRaw[1] || baseLayout.columns[1]).trim() || baseLayout.columns[1],
    String(colsRaw[2] || baseLayout.columns[2]).trim() || baseLayout.columns[2],
    String(colsRaw[3] || baseLayout.columns[3]).trim() || baseLayout.columns[3],
    String(colsRaw[4] || baseLayout.columns[4]).trim() || baseLayout.columns[4],
  ];

  return {
    name:
      String(params.templateNameHint || parsed?.name || 'Formato Personalizado').trim() ||
      'Formato Personalizado',
    description:
      String(parsed?.description || 'Plantilla generada desde fotografía con IA').trim(),
    sourceImageUrl: null,
    palette: {
      primaryDarkHex: normalizeExtractedHex(parsed?.palette?.primaryDarkHex, basePalette.primaryDarkHex),
      headerBgHex: normalizeExtractedHex(parsed?.palette?.headerBgHex, basePalette.headerBgHex),
      headerTextHex: normalizeExtractedHex(parsed?.palette?.headerTextHex, basePalette.headerTextHex),
      totalBgHex: normalizeExtractedHex(parsed?.palette?.totalBgHex, basePalette.totalBgHex),
      totalTextHex: normalizeExtractedHex(parsed?.palette?.totalTextHex, basePalette.totalTextHex),
      metaBgHex: normalizeExtractedHex(parsed?.palette?.metaBgHex, basePalette.metaBgHex),
      borderHex: normalizeExtractedHex(parsed?.palette?.borderHex, basePalette.borderHex),
      textDarkHex: normalizeExtractedHex(parsed?.palette?.textDarkHex, basePalette.textDarkHex),
      mutedTextHex: normalizeExtractedHex(parsed?.palette?.mutedTextHex, basePalette.mutedTextHex),
    },
    layout: {
      orientation: parsed?.layout?.orientation === 'portrait' ? 'portrait' : 'landscape',
      paperSize: 'letter',
      titleTemplate: String(parsed?.layout?.titleTemplate || baseLayout.titleTemplate).trim(),
      subtitleTemplate: String(parsed?.layout?.subtitleTemplate || baseLayout.subtitleTemplate).trim(),
      providerLabel: String(parsed?.layout?.providerLabel || baseLayout.providerLabel).trim(),
      farmsLabel: String(parsed?.layout?.farmsLabel || baseLayout.farmsLabel).trim(),
      terrainLabel: String(parsed?.layout?.terrainLabel || baseLayout.terrainLabel).trim(),
      dateLabel: String(parsed?.layout?.dateLabel || baseLayout.dateLabel).trim(),
      columns,
      totalLabel: String(parsed?.layout?.totalLabel || baseLayout.totalLabel).trim(),
      leftSignatureLabel: String(
        parsed?.layout?.leftSignatureLabel || baseLayout.leftSignatureLabel
      ).trim(),
      rightSignatureTemplate: String(
        parsed?.layout?.rightSignatureTemplate || baseLayout.rightSignatureTemplate
      ).trim(),
      showDoubleTotalBorder:
        parsed?.layout?.showDoubleTotalBorder !== undefined
          ? Boolean(parsed.layout.showDoubleTotalBorder)
          : true,
      showGridLines:
        parsed?.layout?.showGridLines !== undefined ? Boolean(parsed.layout.showGridLines) : true,
      currencyPrefix: String(parsed?.layout?.currencyPrefix || 'RD$').trim() || 'RD$',
      showTerrainInMeta: true,
      showModalityBadgeInMeta: true,
    },
  };
}

