import type {
  AgroDataset,
  DashboardFilters,
  Expense,
  ExpenseInterestResolution,
  Farm,
  FinancingConfig,
  ProductionRecord,
  RiceVariety,
  SettlementItem,
} from '../types/agro.ts';

export function getFarmDisplayName(
  farm?: { nombre?: string | null } | null,
  index?: number
): string {
  const trimmed = String(farm?.nombre ?? '').trim();
  if (trimmed) return trimmed;
  return index !== undefined ? `Sin nombre ${index + 1}` : 'Sin nombre';
}

export function extractTareasFromTabName(rawName: string): {
  cleanName: string;
  tareas: number | null;
} {
  const raw = String(rawName || '').trim();
  if (!raw) return { cleanName: '', tareas: null };
  const match = raw.match(/(?:\(\s*)?(\d+(?:[.,]\d+)?)\s*(?:tareas?|ta)\b(?:\s*\))?/i);
  if (!match) return { cleanName: raw, tareas: null };
  const num = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return { cleanName: raw, tareas: null };
  const stripped = raw
    .replace(match[0], '')
    .replace(/\s*[-–·,:]\s*$/g, '')
    .replace(/^\s*[-–·,:]\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return {
    cleanName: stripped || raw,
    tareas: Math.round(num * 100) / 100,
  };
}

export function resolveEffectiveFarmArea(
  farm?: {
    nombre?: string | null;
    areaTotalTareas?: number | null;
    campos?: { areaTareas?: number | null }[] | null;
  } | null
): number {
  if (!farm) return 0;
  const direct = Number(farm.areaTotalTareas) || 0;
  if (direct > 0) return direct;
  const sumCampos = Array.isArray(farm.campos)
    ? farm.campos.reduce((acc, c) => acc + (Number(c?.areaTareas) || 0), 0)
    : 0;
  if (sumCampos > 0) return Math.round(sumCampos * 100) / 100;
  const parsed = extractTareasFromTabName(String(farm.nombre || '')).tareas;
  return parsed && parsed > 0 ? parsed : 0;
}

export function resolveFarmPlotMatch(
  farm?: {
    nombre?: string | null;
    areaTotalTareas?: number | null;
    campos?: { nombre?: string | null; areaTareas?: number | null }[] | null;
  } | null,
  explicitCampo?: string | null,
  spokenText?: string | null
): { matchedCampo: string | null; area: number } {
  if (!farm) return { matchedCampo: null, area: 0 };
  const campos = Array.isArray(farm.campos) ? farm.campos : [];
  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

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
            area: pArea > 0 ? pArea : resolveEffectiveFarmArea(farm),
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
            area: pArea > 0 ? pArea : resolveEffectiveFarmArea(farm),
          };
        }
      }
    }
  }

  return { matchedCampo: null, area: resolveEffectiveFarmArea(farm) };
}

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('es-DO', {
    style: 'currency',
    currency: 'DOP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(safe)
    .replace('DOP', 'RD$');
}

export function formatNumber(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('es-DO', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatDateDisplay(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function calculateCropAgeDays(fechaSiembra: string): number {
  if (!fechaSiembra) return 0;
  const planted = new Date(fechaSiembra + 'T00:00:00');
  if (Number.isNaN(planted.getTime())) return 0;
  const now = new Date();
  const diff = Math.floor((now.getTime() - planted.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export function normalizeVarietyKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_/.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findVarietyInCatalog(
  varietyInput: string | string[] | null | undefined,
  catalog: RiceVariety[] = []
): RiceVariety | undefined {
  if (!varietyInput || catalog.length === 0) return undefined;
  const tokens = Array.isArray(varietyInput)
    ? varietyInput
    : String(varietyInput)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

  for (const token of tokens) {
    const key = normalizeVarietyKey(token);
    if (!key) continue;
    const compactKey = key.replace(/\s+/g, '');

    const exact = catalog.find((v) => {
      const vKey = normalizeVarietyKey(v.nombre);
      return vKey === key || vKey.replace(/\s+/g, '') === compactKey;
    });
    if (exact) return exact;
  }
  return undefined;
}

export function calculateEstimatedHarvestDate(
  fechaSiembra: string,
  cicloDias: number
): string {
  if (!fechaSiembra || !Number.isFinite(cicloDias) || cicloDias <= 0) return '';
  const match = fechaSiembra.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(dt.getTime())) return '';
  dt.setUTCDate(dt.getUTCDate() + Math.round(cicloDias));
  return dt.toISOString().slice(0, 10);
}

export function calculateDaysToHarvest(fechaEstCosecha: string): number | null {
  if (!fechaEstCosecha) return null;
  const match = fechaEstCosecha.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(targetUtc)) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

export interface FarmHarvestSummary {
  matchedVariety: RiceVariety | null;
  varietyLabel: string;
  cicloDias: number | null;
  fechaSiembra: string;
  fechaEstCosecha: string;
  isAutoCalculated: boolean;
  daysRemaining: number | null;
}

export function resolveFarmHarvestSummary(
  farm: Farm,
  catalog: RiceVariety[] = []
): FarmHarvestSummary {
  const allVarieties = [
    ...(Array.isArray(farm.variedades) ? farm.variedades : []),
    ...((farm.campos || []).map((c) => c.variedad).filter(Boolean)),
  ];
  const matched = findVarietyInCatalog(allVarieties, catalog) || null;
  const cicloDias = matched && matched.cicloDias > 0 ? matched.cicloDias : null;
  const autoDate =
    farm.fechaSiembra && cicloDias
      ? calculateEstimatedHarvestDate(farm.fechaSiembra, cicloDias)
      : '';
  const fechaEstCosecha = (farm.fechaEstCosecha || '').trim() || autoDate;
  const isAutoCalculated =
    Boolean(fechaEstCosecha) &&
    Boolean(autoDate) &&
    fechaEstCosecha.slice(0, 10) === autoDate;

  return {
    matchedVariety: matched,
    varietyLabel:
      matched?.nombre ||
      allVarieties.find((v) => String(v).trim() !== '') ||
      '',
    cicloDias,
    fechaSiembra: farm.fechaSiembra || '',
    fechaEstCosecha,
    isAutoCalculated,
    daysRemaining: calculateDaysToHarvest(fechaEstCosecha),
  };
}

export function filterByDashboard<T extends {
  fincaId: string;
  etapa?: string;
  variedad?: string;
  campo?: string;
  fecha?: string;
  fechaCosecha?: string;
}>(items: T[], filters: DashboardFilters): T[] {
  return items.filter((item) => {
    if (filters.fincaId && filters.fincaId !== 'all' && item.fincaId !== filters.fincaId) {
      return false;
    }
    if (filters.etapa && filters.etapa !== 'all' && item.etapa && item.etapa !== filters.etapa) {
      return false;
    }
    if (
      filters.variedad &&
      filters.variedad !== 'all' &&
      item.variedad &&
      !item.variedad.toLowerCase().includes(filters.variedad.toLowerCase())
    ) {
      return false;
    }
    if (
      filters.campo &&
      filters.campo !== 'all' &&
      item.campo &&
      item.campo.toLowerCase() !== filters.campo.toLowerCase()
    ) {
      return false;
    }
    const itemDate = (item.fecha || item.fechaCosecha || '').slice(0, 10);
    if (filters.fechaInicio && itemDate && itemDate < filters.fechaInicio) {
      return false;
    }
    if (filters.fechaFin && itemDate && itemDate > filters.fechaFin) {
      return false;
    }
    return true;
  });
}

export interface ActivitySummaryRow {
  actividad: string;
  monto: number;
  costoPorTareaActividad: number;
  porcentaje: number;
  costoPorTareaGeneral: number | null;
}

export interface SettlementSummary {
  gananciaBrutaEncargado: number;
  avancesCosecha: number;
  comprasCombustible: number;
  insumosDescontables: number;
  otrosDescuentos: number;
  totalDescuentos: number;
  netoAPagar: number;
  porcentajeEncargado: number;
}

export const DEFAULT_FINANCING_CONFIG: FinancingConfig = {
  enabled: false,
  defaultRatePct: 1.5,
  farmSettings: {},
  categoryRules: {},
  expenseOverrides: {},
  updatedAt: '',
};

export function resolveExpenseFinancingInterest(
  expense: Pick<Expense, 'id' | 'fincaId' | 'categoria' | 'importe'>,
  config?: FinancingConfig | null
): ExpenseInterestResolution {
  const cfg = config || DEFAULT_FINANCING_CONFIG;
  const baseAmount = Number(expense.importe) || 0;

  if (expense.categoria === 'Financiamiento') {
    return {
      enabledForFarm: false,
      ratePct: 0,
      interestAmount: 0,
      ruleSource: 'manual_financing',
      ruleLabel: 'Partida manual de Financiamiento (no genera interés adicional)',
    };
  }

  const farmSetting = cfg.farmSettings?.[expense.fincaId];
  const enabledForFarm =
    farmSetting?.enabled !== undefined && farmSetting.enabled !== null
      ? Boolean(farmSetting.enabled)
      : Boolean(cfg.enabled);

  if (!enabledForFarm) {
    return {
      enabledForFarm: false,
      ratePct: 0,
      interestAmount: 0,
      ruleSource: 'disabled',
      ruleLabel: 'Interés automático deshabilitado para esta finca',
    };
  }

  const expOverride = cfg.expenseOverrides?.[expense.id];
  if (expOverride && expOverride.mode === 'exempt') {
    return {
      enabledForFarm: true,
      ratePct: 0,
      interestAmount: 0,
      ruleSource: 'expense_exempt',
      ruleLabel: 'Partida exenta manualmente (0%)',
      overrideReason: expOverride.reason,
    };
  }

  if (
    expOverride &&
    expOverride.mode === 'custom_rate' &&
    expOverride.ratePct !== null &&
    expOverride.ratePct !== undefined
  ) {
    const rate = Math.max(0, Number(expOverride.ratePct) || 0);
    return {
      enabledForFarm: true,
      ratePct: rate,
      interestAmount: Math.round(baseAmount * (rate / 100) * 100) / 100,
      ruleSource: 'expense_custom',
      ruleLabel: `Tasa manual en partida (${formatNumber(rate, 2)}%)`,
      overrideReason: expOverride.reason,
    };
  }

  const catRule = cfg.categoryRules?.[expense.categoria];
  if (catRule?.exempt) {
    return {
      enabledForFarm: true,
      ratePct: 0,
      interestAmount: 0,
      ruleSource: 'category_exempt',
      ruleLabel: `Renglón "${expense.categoria}" exento (0%)`,
    };
  }

  if (catRule && catRule.ratePct !== null && catRule.ratePct !== undefined) {
    const rate = Math.max(0, Number(catRule.ratePct) || 0);
    return {
      enabledForFarm: true,
      ratePct: rate,
      interestAmount: Math.round(baseAmount * (rate / 100) * 100) / 100,
      ruleSource: 'category_custom',
      ruleLabel: `Tasa del renglón "${expense.categoria}" (${formatNumber(rate, 2)}%)`,
    };
  }

  if (
    farmSetting &&
    farmSetting.ratePct !== null &&
    farmSetting.ratePct !== undefined
  ) {
    const rate = Math.max(0, Number(farmSetting.ratePct) || 0);
    return {
      enabledForFarm: true,
      ratePct: rate,
      interestAmount: Math.round(baseAmount * (rate / 100) * 100) / 100,
      ruleSource: 'farm_default',
      ruleLabel: `Tasa de la finca (${formatNumber(rate, 2)}%)`,
    };
  }

  const globalRate = Math.max(0, Number(cfg.defaultRatePct) || 0);
  return {
    enabledForFarm: true,
    ratePct: globalRate,
    interestAmount: Math.round(baseAmount * (globalRate / 100) * 100) / 100,
    ruleSource: 'global_default',
    ruleLabel: `Tasa general (${formatNumber(globalRate, 2)}%)`,
  };
}

export interface DashboardMetrics {
  selectedFarm: Farm | null;
  areaSembradaTareas: number;
  inversionTotal: number;
  costosOperativosDirectos: number;
  financiamientoTotal: number;
  financiamientoManualTotal: number;
  financiamientoCalculadoTotal: number;
  ingresoBruto: number;
  dineroRecuperado: number;
  saldoPorCobrar: number;
  beneficioBruto: number;
  beneficioNeto: number;
  recuperacionPct: number;
  costoPorTarea: number;
  agroquimicosTotal: number;
  agroquimicosPct: number;
  otrosGastosTotal: number;
  otrosGastosPct: number;
  distribucionGastos: { label: string; monto: number; porcentaje: number }[];
  tablaActividades: ActivitySummaryRow[];
  totalTablaActividades: number;
  liquidacion: SettlementSummary;
}

export function computeDashboardMetrics(
  dataset: AgroDataset,
  filters: DashboardFilters
): DashboardMetrics {
  const activeFarms =
    filters.fincaId && filters.fincaId !== 'all'
      ? dataset.farms.filter((f) => f.id === filters.fincaId)
      : dataset.farms;

  const selectedFarm =
    filters.fincaId && filters.fincaId !== 'all'
      ? activeFarms[0] || null
      : activeFarms.length === 1
      ? activeFarms[0]
      : null;

  // Compute area based on selected farm/plot/variety
  let areaSembradaTareas = 0;
  for (const farm of activeFarms) {
    const matchingPlots = farm.campos.filter((plot) => {
      if (filters.campo !== 'all' && plot.nombre !== filters.campo) return false;
      if (filters.variedad !== 'all' && plot.variedad !== filters.variedad) return false;
      if (filters.etapa !== 'all' && plot.etapa && plot.etapa !== filters.etapa) return false;
      return true;
    });
    if (filters.campo !== 'all') {
      areaSembradaTareas += matchingPlots.reduce((acc, p) => acc + p.areaTareas, 0);
    } else if (matchingPlots.length > 0 && filters.variedad !== 'all') {
      areaSembradaTareas += matchingPlots.reduce((acc, p) => acc + p.areaTareas, 0);
    } else if (farm.campos.length > 0) {
      const sumCampos = farm.campos.reduce((acc, p) => acc + p.areaTareas, 0);
      areaSembradaTareas += Math.max(sumCampos, resolveEffectiveFarmArea(farm));
    } else {
      areaSembradaTareas += resolveEffectiveFarmArea(farm);
    }
  }
  if (areaSembradaTareas <= 0 && selectedFarm && filters.campo === 'all') {
    areaSembradaTareas = resolveEffectiveFarmArea(selectedFarm);
  }

  const expenses: Expense[] = filterByDashboard(dataset.expenses, filters);
  const productions: ProductionRecord[] = filterByDashboard(dataset.production, filters);
  const settlementItems: SettlementItem[] = filterByDashboard(dataset.settlementItems, filters);

  const directExpensesSum = expenses.reduce((sum, e) => sum + (Number(e.importe) || 0), 0);
  const financiamientoManualTotal = expenses
    .filter((e) => e.categoria === 'Financiamiento')
    .reduce((sum, e) => sum + (Number(e.importe) || 0), 0);
  const financiamientoCalculadoTotal =
    Math.round(
      expenses.reduce(
        (sum, e) =>
          sum +
          resolveExpenseFinancingInterest(e, dataset.financingConfig).interestAmount,
        0
      ) * 100
    ) / 100;
  const financiamientoTotal =
    Math.round((financiamientoManualTotal + financiamientoCalculadoTotal) * 100) / 100;
  const costosOperativosDirectos = Math.max(0, directExpensesSum - financiamientoManualTotal);
  const inversionTotal =
    Math.round((costosOperativosDirectos + financiamientoTotal) * 100) / 100;

  const ingresoBruto = productions.reduce((sum, p) => sum + (Number(p.ingresoBruto) || 0), 0);
  const dineroRecuperado = productions.reduce((sum, p) => sum + (Number(p.montoRecuperado) || 0), 0);
  const saldoPorCobrar = Math.max(0, ingresoBruto - dineroRecuperado);

  // Gross profit = Gross production revenue - direct operational costs
  const beneficioBruto = ingresoBruto - costosOperativosDirectos;

  // Settlement calculation for manager
  const avancesCosecha = settlementItems
    .filter((s) => s.tipo === 'avance')
    .reduce((sum, s) => sum + (Number(s.monto) || 0), 0);
  const comprasCombustible = settlementItems
    .filter((s) => s.tipo === 'combustible')
    .reduce((sum, s) => sum + (Number(s.monto) || 0), 0);
  const insumosDescontables = settlementItems
    .filter((s) => s.tipo === 'insumo')
    .reduce((sum, s) => sum + (Number(s.monto) || 0), 0);
  const otrosDescuentos = settlementItems
    .filter((s) => s.tipo === 'otro_descuento')
    .reduce((sum, s) => sum + (Number(s.monto) || 0), 0);

  const totalDescuentos =
    avancesCosecha + comprasCombustible + insumosDescontables + otrosDescuentos;

  const avgPorcentajeEncargado =
    activeFarms.length > 0
      ? activeFarms.reduce((acc, f) => acc + (f.porcentajeEncargado ?? 0), 0) / activeFarms.length
      : 0;

  // Manager's gross participation is calculated from the agreed percentage of gross production income
  const gananciaBrutaEncargado =
    ingresoBruto > 0 ? ingresoBruto * (avgPorcentajeEncargado / 100) : 0;

  const netoAPagar = gananciaBrutaEncargado - totalDescuentos;

  // Net profit for owner = Gross Revenue - Total Investment (including financing) - Manager's Gross Share
  const beneficioNeto = ingresoBruto - inversionTotal - gananciaBrutaEncargado;

  const costoPorTarea = areaSembradaTareas > 0 ? inversionTotal / areaSembradaTareas : 0;
  const recuperacionPct = inversionTotal > 0 ? (dineroRecuperado / inversionTotal) * 100 : 0;

  // Group expenses by category for horizontal distribution & donut
  const byCategory = new Map<string, number>();
  for (const exp of expenses) {
    const key = exp.categoria || 'Otros gastos';
    byCategory.set(key, (byCategory.get(key) || 0) + (Number(exp.importe) || 0));
  }
  if (financiamientoCalculadoTotal > 0) {
    byCategory.set(
      'Financiamiento',
      (byCategory.get('Financiamiento') || 0) + financiamientoCalculadoTotal
    );
  }

  // Include advances in distribution chart base if needed for operational outlay view,
  // while keeping inversionTotal strictly for actual farm investment
  const distributionBase = inversionTotal + avancesCosecha;
  const distEntries: { label: string; monto: number; porcentaje: number }[] = [];
  for (const [label, monto] of byCategory.entries()) {
    distEntries.push({
      label,
      monto,
      porcentaje: distributionBase > 0 ? (monto / distributionBase) * 100 : 0,
    });
  }
  if (avancesCosecha > 0) {
    distEntries.push({
      label: 'Adelanto encargado',
      monto: avancesCosecha,
      porcentaje: distributionBase > 0 ? (avancesCosecha / distributionBase) * 100 : 0,
    });
  }
  distEntries.sort((a, b) => b.monto - a.monto);

  const agroquimicosTotal =
    (byCategory.get('Agroquímicos') || 0) + (byCategory.get('Fertilizantes') || 0);
  const otrosGastosTotal = Math.max(0, inversionTotal - agroquimicosTotal);
  const agroquimicosPct = inversionTotal > 0 ? (agroquimicosTotal / inversionTotal) * 100 : 0;
  const otrosGastosPct = inversionTotal > 0 ? (otrosGastosTotal / inversionTotal) * 100 : 0;

  // Activity table
  const byActivity = new Map<string, number>();
  for (const exp of expenses) {
    const act = exp.actividad || exp.categoria;
    byActivity.set(act, (byActivity.get(act) || 0) + (Number(exp.importe) || 0));
  }
  if (financiamientoCalculadoTotal > 0) {
    byActivity.set(
      'Interés por Financiamiento (Módulo)',
      (byActivity.get('Interés por Financiamiento (Módulo)') || 0) +
        financiamientoCalculadoTotal
    );
  }
  if (avancesCosecha > 0 && selectedFarm) {
    const labelEncargado = selectedFarm.encargado?.trim()
      ? `Adelanto ${selectedFarm.encargado.trim().toUpperCase()}`
      : 'Adelanto encargado';
    byActivity.set(labelEncargado, avancesCosecha);
  }

  const tablaActividades: ActivitySummaryRow[] = Array.from(byActivity.entries())
    .map(([actividad, monto]) => ({
      actividad,
      monto,
      costoPorTareaActividad: areaSembradaTareas > 0 ? monto / areaSembradaTareas : 0,
      porcentaje: distributionBase > 0 ? (monto / distributionBase) * 100 : 0,
      costoPorTareaGeneral: null,
    }))
    .sort((a, b) => b.monto - a.monto);

  return {
    selectedFarm,
    areaSembradaTareas,
    inversionTotal,
    costosOperativosDirectos,
    financiamientoTotal,
    financiamientoManualTotal,
    financiamientoCalculadoTotal,
    ingresoBruto,
    dineroRecuperado,
    saldoPorCobrar,
    beneficioBruto,
    beneficioNeto,
    recuperacionPct,
    costoPorTarea,
    agroquimicosTotal,
    agroquimicosPct,
    otrosGastosTotal,
    otrosGastosPct,
    distribucionGastos: distEntries,
    tablaActividades,
    totalTablaActividades: inversionTotal,
    liquidacion: {
      gananciaBrutaEncargado,
      avancesCosecha,
      comprasCombustible,
      insumosDescontables,
      otrosDescuentos,
      totalDescuentos,
      netoAPagar,
      porcentajeEncargado: avgPorcentajeEncargado,
    },
  };
}

export const ISEKI_PUMP_BRAND = 'Iseki';
export const ISEKI_REF_HOURS = 44.67;
export const ISEKI_REF_GALLONS = 14.27;
export const ISEKI_DEFAULT_GALLONS_PER_HOUR = Number(
  (ISEKI_REF_GALLONS / ISEKI_REF_HOURS).toFixed(6)
);
export const ISEKI_DEFAULT_HOURS_PER_GALLON = Number(
  (ISEKI_REF_HOURS / ISEKI_REF_GALLONS).toFixed(4)
);

export function evaluateTankPerformance(params: {
  gallons: number;
  hoursWorked: number;
  expectedRateGph?: number;
}): {
  expectedRateGph: number;
  expectedHours: number;
  actualRateGph: number;
  efficiencyPct: number;
  yieldVerdict: 'rindio' | 'no_rindio' | 'en_curso';
  diffHours: number;
  diffGallons: number;
} {
  const gallons = Math.max(0, Number(params.gallons) || 0);
  const hoursWorked = Math.max(0, Number(params.hoursWorked) || 0);
  const expectedRateGph =
    Number(params.expectedRateGph) > 0
      ? Number(params.expectedRateGph)
      : ISEKI_DEFAULT_GALLONS_PER_HOUR;
  const expectedHours =
    gallons > 0 ? Number((gallons / expectedRateGph).toFixed(2)) : 0;

  if (hoursWorked <= 0 || gallons <= 0) {
    return {
      expectedRateGph,
      expectedHours,
      actualRateGph: 0,
      efficiencyPct: 0,
      yieldVerdict: 'en_curso',
      diffHours: 0,
      diffGallons: 0,
    };
  }

  const actualRateGph = Number((gallons / hoursWorked).toFixed(4));
  const efficiencyPct =
    expectedHours > 0
      ? Number(((hoursWorked / expectedHours) * 100).toFixed(1))
      : 0;
  const diffHours = Number((hoursWorked - expectedHours).toFixed(2));
  const expectedGallonsForHours = hoursWorked * expectedRateGph;
  const diffGallons = Number((gallons - expectedGallonsForHours).toFixed(2));
  const yieldVerdict = efficiencyPct >= 95 ? 'rindio' : 'no_rindio';

  return {
    expectedRateGph,
    expectedHours,
    actualRateGph,
    efficiencyPct,
    yieldVerdict,
    diffHours,
    diffGallons,
  };
}

