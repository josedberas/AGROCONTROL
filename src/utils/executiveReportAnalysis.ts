import {
  AgroDataset,
  ApplicationRecord,
  DashboardFilters,
  Expense,
  Farm,
  GasoilRecord,
  ProductionRecord,
} from '../types/agro';
import {
  calculateCropAgeDays,
  computeDashboardMetrics,
  DashboardMetrics,
  filterByDashboard,
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
  resolveFarmHarvestSummary,
} from './agroCalculations';

export const DEFAULT_BENCHMARK_PER_TAREA = 8500;

export type BenchmarkVerdict = 'bajo' | 'en_rango' | 'alto' | 'sin_datos';

export interface ExecutiveReportData {
  generatedAtIso: string;
  generatedAtLabel: string;
  isConsolidated: boolean;
  farmLabel: string;
  etapaLabel: string;
  periodLabel: string;
  encargadoLabel: string;
  propietarioLabel: string;
  varietyLabel: string;
  cicloDias: number;
  cicloEsEstimado: boolean;
  fechaSiembra: string;
  fechaEstCosecha: string;
  cropAgeDays: number;
  daysRemaining: number | null;
  cycleProgressPct: number;
  isHarvestFinished: boolean;
  hasPartialHarvest: boolean;
  areaTareas: number;
  benchmarkPerTarea: number;
  currentCostPerTarea: number;
  projectedCostPerTarea: number;
  projectedTotalCost: number;
  expectedCostAtStagePerTarea: number;
  dailyBurnPerTarea: number;
  deltaVsBenchmarkPerTarea: number;
  deltaVsBenchmarkPct: number;
  projectedTotalVariance: number;
  verdict: BenchmarkVerdict;
  verdictBadge: string;
  verdictTitle: string;
  metrics: DashboardMetrics;
  topCategories: {
    label: string;
    monto: number;
    porcentaje: number;
    costoPorTarea: number;
  }[];
  topActivities: {
    actividad: string;
    monto: number;
    porcentaje: number;
    costoPorTarea: number;
  }[];
  productionSummary: {
    recordsCount: number;
    areaCosechada: number;
    quintalesProducidos: number;
    rendimientoQqPorTarea: number;
    precioPromedioQq: number;
    costoPorQuintal: number;
    puntoEquilibrioQqPorTarea: number;
    entregasFactoria: number;
  };
  gasoilSummary: {
    recordsCount: number;
    galonesTotales: number;
    horasTotales: number;
    costoTotal: number;
    galonesPorTarea: number;
    pctSobreInversion: number;
    equipoPrincipal: string;
  };
  applicationsSummary: {
    recordsCount: number;
    costoProductos: number;
    costoServicios: number;
    costoTotal: number;
    productoPrincipal: string;
  };
  perFarmComparison: FarmComparisonEntry[];
  allFarmsComparison: FarmComparisonEntry[];
  profitabilityAnalysis: ProfitabilityWinnerAnalysis;
  narrative: {
    evaluacionActualYProyeccion: string;
    analisisEnQueYPorQue: string;
    puntosDeMejora: string[];
    emailSubject: string;
    emailBody: string;
  };
}

export interface FarmComparisonEntry {
  farmId: string;
  nombre: string;
  encargado: string;
  etapa: string;
  variedad: string;
  areaTareas: number;
  inversionTotal: number;
  costoPorTarea: number;
  ingresoBruto: number;
  dineroRecuperado: number;
  beneficioBruto: number;
  beneficioNeto: number;
  beneficioNetoPorTarea: number;
  roiPct: number;
  recuperacionPct: number;
  netoEncargado: number;
  quintales: number;
  rendimientoQqPorTarea: number;
  precioPromedioQq: number;
  costoPorQuintal: number;
  agroquimicosPct: number;
  gasoilGalones: number;
  gasoilGalonesPorTarea: number;
  gasoilPct: number;
  financiamientoTotal: number;
}

export interface ProfitabilityWinnerAnalysis {
  hasMultipleFarmsWithData: boolean;
  hasHarvestRevenue: boolean;
  winnerFarmId: string | null;
  winnerFarmName: string;
  winnerBadge: string;
  winnerNetProfit: number;
  winnerNetProfitPerTarea: number;
  winnerRoiPct: number;
  winnerCostPerTarea: number;
  winnerYieldQqPerTarea: number;
  highestEfficiencyFarmId: string | null;
  highestEfficiencyFarmName: string | null;
  summaryHeadline: string;
  summaryDescription: string;
  keyReasons: string[];
}

/**
 * Standard Dominican irrigated rice cumulative expense curve by cycle progress (0..1).
 * Accounts for front-loaded land prep/seed (~32%) and end-loaded harvest (~12%).
 */
function expectedRiceSpendWeight(progressRatio: number): number {
  const p = Math.max(0, Math.min(1, progressRatio));
  if (p <= 0) return 0;
  if (p <= 0.15) {
    // Land preparation, leveling, seeding, pre-emergent
    return 0.12 + (p / 0.15) * 0.22; // 12% -> 34%
  }
  if (p <= 0.55) {
    // Tillering, urea/NPK fertilizations, weed control, irrigation & diesel
    return 0.34 + ((p - 0.15) / 0.4) * 0.42; // 34% -> 76%
  }
  if (p <= 0.88) {
    // Panicle initiation, fungicide/insecticide protection, final drainage
    return 0.76 + ((p - 0.55) / 0.33) * 0.12; // 76% -> 88%
  }
  // Combine harvest & transport
  return 0.88 + ((p - 0.88) / 0.12) * 0.12; // 88% -> 100%
}

function summarizeTopItem(
  items: { key: string; weight: number }[]
): string {
  if (items.length === 0) return '—';
  const map = new Map<string, number>();
  for (const it of items) {
    const k = it.key.trim();
    if (!k) continue;
    map.set(k, (map.get(k) || 0) + it.weight);
  }
  let best = '—';
  let bestVal = -1;
  for (const [k, v] of map.entries()) {
    if (v > bestVal) {
      bestVal = v;
      best = k;
    }
  }
  return best;
}

export function buildExecutiveReportData(
  dataset: AgroDataset,
  filters: DashboardFilters,
  benchmarkPerTarea = DEFAULT_BENCHMARK_PER_TAREA
): ExecutiveReportData {
  const safeBenchmark =
    Number.isFinite(benchmarkPerTarea) && benchmarkPerTarea > 0
      ? benchmarkPerTarea
      : DEFAULT_BENCHMARK_PER_TAREA;

  const metrics = computeDashboardMetrics(dataset, filters);
  const isConsolidated = filters.fincaId === 'all' && dataset.farms.length > 1;
  const activeFarms: Farm[] =
    filters.fincaId && filters.fincaId !== 'all'
      ? dataset.farms.filter((f) => f.id === filters.fincaId)
      : dataset.farms;

  const primaryFarm =
    filters.fincaId !== 'all'
      ? activeFarms[0] || null
      : activeFarms.length === 1
      ? activeFarms[0]
      : null;

  const farmIdx = primaryFarm
    ? dataset.farms.findIndex((f) => f.id === primaryFarm.id)
    : -1;

  const farmLabel = isConsolidated
    ? `Consolidado General (${activeFarms.length} Fincas)`
    : primaryFarm
    ? getFarmDisplayName(primaryFarm, farmIdx >= 0 ? farmIdx : undefined)
    : 'Todas las Fincas';

  const etapaLabel =
    filters.etapa !== 'all'
      ? filters.etapa
      : primaryFarm?.etapaActual || (isConsolidated ? 'Multietapa' : 'Sin etapa');

  const periodLabel =
    filters.fechaInicio || filters.fechaFin
      ? `${filters.fechaInicio ? formatDateDisplay(filters.fechaInicio) : 'Inicio'} al ${
          filters.fechaFin ? formatDateDisplay(filters.fechaFin) : 'Hoy'
        }`
      : 'Campaña completa';

  const encargadoLabel = primaryFarm
    ? primaryFarm.encargado || '—'
    : Array.from(new Set(activeFarms.map((f) => f.encargado).filter(Boolean))).join(', ') || '—';

  const propietarioLabel = primaryFarm
    ? primaryFarm.propietario || '—'
    : Array.from(new Set(activeFarms.map((f) => f.propietario).filter(Boolean))).join(', ') || '—';

  const catalog = dataset.varietiesCatalog || [];
  const harvestInfo = primaryFarm ? resolveFarmHarvestSummary(primaryFarm, catalog) : null;

  const varietyLabel = primaryFarm
    ? harvestInfo?.varietyLabel || primaryFarm.variedades.join(', ') || 'Sin especificar'
    : Array.from(
        new Set(activeFarms.flatMap((f) => f.variedades).filter(Boolean))
      ).join(', ') || 'Varias / Mixto';

  const cicloDias = harvestInfo?.cicloDias || 120;
  const cicloEsEstimado = !(harvestInfo?.cicloDias && harvestInfo.cicloDias > 0);
  const fechaSiembra = primaryFarm?.fechaSiembra || '';
  const fechaEstCosecha = harvestInfo?.fechaEstCosecha || primaryFarm?.fechaEstCosecha || '';
  const cropAgeDays = fechaSiembra ? calculateCropAgeDays(fechaSiembra) : 0;
  const daysRemaining = harvestInfo?.daysRemaining ?? null;

  const filteredExpenses: Expense[] = filterByDashboard(dataset.expenses, filters);
  const filteredProds: ProductionRecord[] = filterByDashboard(dataset.production, filters);
  const filteredGasoil: GasoilRecord[] = filterByDashboard(dataset.gasoil, filters);
  const filteredApps: ApplicationRecord[] = filterByDashboard(dataset.applications, filters);

  const areaTareas = metrics.areaSembradaTareas;
  const areaCosechada = filteredProds.reduce((s, p) => s + (Number(p.areaCosechada) || 0), 0);
  const quintalesProducidos = filteredProds.reduce(
    (s, p) => s + (Number(p.quintalesProducidos) || 0),
    0
  );
  const entregasFactoria = filteredProds.reduce(
    (s, p) => s + (Number(p.entregasFactoria) || 0),
    0
  );

  const hasProduction = filteredProds.length > 0 && quintalesProducidos > 0;
  const stageSaysFinished = /cosecha\s*(final|complet|termin)|finalizad|terminad|cerrad|liquidad/i.test(
    primaryFarm?.etapaActual || ''
  );
  const harvestedMostArea = areaTareas > 0 && areaCosechada >= areaTareas * 0.75;
  const cycleEndedWithProduction = daysRemaining !== null && daysRemaining <= 0 && hasProduction;
  const isHarvestFinished =
    (hasProduction && (harvestedMostArea || stageSaysFinished || cycleEndedWithProduction)) ||
    (stageSaysFinished && metrics.inversionTotal > 0);
  const hasPartialHarvest = hasProduction && !isHarvestFinished;

  const cycleProgressPct = isHarvestFinished
    ? 100
    : fechaSiembra && cicloDias > 0
    ? Math.max(0, Math.min(100, (cropAgeDays / cicloDias) * 100))
    : 0;

  const currentCostPerTarea = metrics.costoPorTarea;
  const dailyBurnPerTarea =
    cropAgeDays > 0 && currentCostPerTarea > 0
      ? currentCostPerTarea / Math.min(cropAgeDays, isHarvestFinished ? cicloDias : cropAgeDays)
      : 0;

  // Check recorded cost phases
  const byCatMap = new Map<string, number>();
  for (const e of filteredExpenses) {
    const key = e.categoria || 'Otros gastos';
    byCatMap.set(key, (byCatMap.get(key) || 0) + (Number(e.importe) || 0));
  }
  const hasHarvestExpense = (byCatMap.get('Cosecha') || 0) > 0;

  let expectedWeight = expectedRiceSpendWeight(cycleProgressPct / 100);
  if (hasHarvestExpense && expectedWeight < 0.96) {
    expectedWeight = Math.min(1, expectedWeight + 0.1);
  }
  const expectedCostAtStagePerTarea =
    fechaSiembra && cicloDias > 0 ? safeBenchmark * expectedWeight : safeBenchmark;

  let projectedCostPerTarea = currentCostPerTarea;
  if (metrics.inversionTotal <= 0) {
    projectedCostPerTarea = 0;
  } else if (isHarvestFinished) {
    projectedCostPerTarea = currentCostPerTarea;
  } else if (fechaSiembra && cicloDias > 0) {
    const progressRatio = cycleProgressPct / 100;
    const stageVariance = currentCostPerTarea - expectedCostAtStagePerTarea;
    const additiveProj = Math.max(currentCostPerTarea, safeBenchmark + stageVariance);
    if (progressRatio >= 0.2 && expectedWeight >= 0.35) {
      const proportionalProj = currentCostPerTarea / expectedWeight;
      projectedCostPerTarea = Math.max(
        currentCostPerTarea,
        proportionalProj * 0.55 + additiveProj * 0.45
      );
    } else {
      projectedCostPerTarea = additiveProj;
    }
  } else {
    // No planting date recorded yet: compare current spend vs benchmark directly,
    // adding standard harvest allowance if harvest isn't logged yet
    projectedCostPerTarea = hasHarvestExpense
      ? currentCostPerTarea
      : Math.max(currentCostPerTarea, currentCostPerTarea + (currentCostPerTarea < safeBenchmark * 0.85 ? safeBenchmark * 0.12 : 0));
  }

  const projectedTotalCost =
    areaTareas > 0 ? projectedCostPerTarea * areaTareas : metrics.inversionTotal;

  const deltaVsBenchmarkPerTarea =
    metrics.inversionTotal > 0 ? projectedCostPerTarea - safeBenchmark : 0;
  const deltaVsBenchmarkPct =
    safeBenchmark > 0 ? (deltaVsBenchmarkPerTarea / safeBenchmark) * 100 : 0;
  const projectedTotalVariance =
    areaTareas > 0 ? deltaVsBenchmarkPerTarea * areaTareas : 0;

  let verdict: BenchmarkVerdict = 'sin_datos';
  let verdictBadge = 'SIN REGISTROS';
  let verdictTitle = 'Pendiente de datos operativos';

  if (metrics.inversionTotal > 0) {
    if (currentCostPerTarea > safeBenchmark * 1.05 || projectedCostPerTarea > safeBenchmark * 1.05) {
      verdict = 'alto';
      verdictBadge = 'COSTO ALTO · ALERTA';
      verdictTitle = isHarvestFinished
        ? 'Cierre por encima del estándar objetivo'
        : 'Tendencia por encima del promedio esperado';
    } else if (projectedCostPerTarea < safeBenchmark * 0.92) {
      verdict = 'bajo';
      verdictBadge = 'COSTO BAJO · EFICIENTE';
      verdictTitle = isHarvestFinished
        ? 'Cierre eficiente por debajo del estándar'
        : 'Ejecución económica por debajo del estándar';
    } else {
      verdict = 'en_rango';
      verdictBadge = 'COSTO EN RANGO';
      verdictTitle = isHarvestFinished
        ? 'Cierre alineado con el estándar arrocero'
        : 'Ejecución controlada dentro del presupuesto';
    }
  }

  const topCategories = metrics.distribucionGastos.slice(0, 5).map((d) => ({
    label: d.label,
    monto: d.monto,
    porcentaje: d.porcentaje,
    costoPorTarea: areaTareas > 0 ? d.monto / areaTareas : 0,
  }));

  const topActivities = metrics.tablaActividades.slice(0, 5).map((a) => ({
    actividad: a.actividad,
    monto: a.monto,
    porcentaje: a.porcentaje,
    costoPorTarea: a.costoPorTareaActividad,
  }));

  const rendimientoQqPorTarea =
    areaCosechada > 0
      ? quintalesProducidos / areaCosechada
      : areaTareas > 0 && quintalesProducidos > 0
      ? quintalesProducidos / areaTareas
      : 0;
  const precioPromedioQq =
    quintalesProducidos > 0 ? metrics.ingresoBruto / quintalesProducidos : 0;
  const costoPorQuintal =
    quintalesProducidos > 0 ? metrics.inversionTotal / quintalesProducidos : 0;
  const puntoEquilibrioQqPorTarea =
    precioPromedioQq > 0 ? currentCostPerTarea / precioPromedioQq : 0;

  const galonesTotales = filteredGasoil.reduce(
    (s, g) => s + (Number(g.galonesConsumidos) || 0),
    0
  );
  const horasTotales = filteredGasoil.reduce(
    (s, g) => s + (Number(g.horasTrabajadas) || 0),
    0
  );
  const costoTotalGasoil = filteredGasoil.reduce(
    (s, g) => s + (Number(g.costoTotal) || 0),
    0
  );
  const gasoilEnGastos = byCatMap.get('Gasoil') || 0;
  const effectiveGasoilCost = Math.max(costoTotalGasoil, gasoilEnGastos);

  const equipoPrincipal = summarizeTopItem(
    filteredGasoil.map((g) => ({ key: g.equipo, weight: g.costoTotal || g.galonesConsumidos }))
  );

  const costoProductosApps = filteredApps.reduce(
    (s, a) => s + (Number(a.costoProducto) || 0),
    0
  );
  const costoServiciosApps = filteredApps.reduce(
    (s, a) => s + (Number(a.costoServicio) || 0),
    0
  );
  const productoPrincipal = summarizeTopItem(
    filteredApps.map((a) => ({ key: a.productoComercial, weight: a.costoTotal || 1 }))
  );

  const allFarmsComparison = buildPerFarmComparisonList(dataset, filters);
  const perFarmComparison =
    filters.fincaId && filters.fincaId !== 'all'
      ? allFarmsComparison.filter((f) => f.farmId === filters.fincaId)
      : allFarmsComparison;
  const profitabilityAnalysis = analyzeFarmProfitabilityComparison(
    allFarmsComparison,
    safeBenchmark
  );

  // =========================================================================
  // EXECUTIVE NARRATIVE GENERATION
  // =========================================================================
  const areaTxt =
    areaTareas > 0
      ? `${formatNumber(areaTareas, areaTareas % 1 === 0 ? 0 : 2)} tareas`
      : 'área pendiente de definir';

  let evaluacionActualYProyeccion = '';
  if (metrics.inversionTotal <= 0) {
    evaluacionActualYProyeccion = `A la fecha no se registran gastos operativos en ${farmLabel} (${areaTxt}). Una vez se carguen las labores de preparación, insumos y combustible, el tablero evaluará automáticamente el consumo real por tarea y proyectará el cierre frente al estándar de referencia de ${formatCurrency(safeBenchmark)}/tarea.`;
  } else if (isHarvestFinished) {
    const diffAbs = Math.abs(currentCostPerTarea - safeBenchmark);
    const diffPct = safeBenchmark > 0 ? (diffAbs / safeBenchmark) * 100 : 0;
    const totalDiffAbs = Math.abs((currentCostPerTarea - safeBenchmark) * areaTareas);
    const dirWord =
      currentCostPerTarea > safeBenchmark * 1.05
        ? `alto, superando en ${formatCurrency(diffAbs)}/tarea (+${formatNumber(diffPct, 1)}%)`
        : currentCostPerTarea < safeBenchmark * 0.92
        ? `bajo y eficiente, logrando un ahorro de ${formatCurrency(diffAbs)}/tarea (-${formatNumber(diffPct, 1)}%)`
        : `alineado dentro del rango esperado (diferencia de ${formatCurrency(diffAbs)}/tarea, ${formatNumber(diffPct, 1)}%)`;

    evaluacionActualYProyeccion = `Campaña finalizada en ${farmLabel} (${areaTxt}${varietyLabel !== 'Sin especificar' ? `, variedad ${varietyLabel}` : ''}). La inversión acumulada cerró en ${formatCurrency(metrics.inversionTotal)}, equivalente a un costo real de ${formatCurrency(currentCostPerTarea)}/tarea. Frente al estándar de referencia de ${formatCurrency(safeBenchmark)}/tarea, el resultado fue ${dirWord}${areaTareas > 0 ? `, representando una variación neta de ${currentCostPerTarea > safeBenchmark ? '+' : '-'}${formatCurrency(totalDiffAbs)} en el lote` : ''}.`;
  } else {
    const timeContext = fechaSiembra
      ? `Al día ${cropAgeDays} de cultivo (ciclo ${cicloEsEstimado ? 'ref. ' : ''}${cicloDias} días, ${formatNumber(cycleProgressPct, 0)}% de avance${fechaEstCosecha ? ` y cosecha estimada el ${formatDateDisplay(fechaEstCosecha)}` : ''})`
      : `Con corte a la fecha actual (sin fecha de siembra registrada)`;

    const stageCompare = fechaSiembra
      ? ` (frente a un consumo esperado a esta etapa de ${formatCurrency(expectedCostAtStagePerTarea)}/tarea)`
      : '';

    const projDiff = Math.abs(projectedCostPerTarea - safeBenchmark);
    const projPct = safeBenchmark > 0 ? (projDiff / safeBenchmark) * 100 : 0;
    const projVerdictPhrase =
      verdict === 'alto'
        ? `el costo al cierre va ALTO y se proyecta en ${formatCurrency(projectedCostPerTarea)}/tarea (+${formatCurrency(projDiff)}/ta o +${formatNumber(projPct, 1)}% sobre el estándar de ${formatCurrency(safeBenchmark)}/tarea)`
        : verdict === 'bajo'
        ? `el costo al cierre va BAJO y controlado, proyectándose en ${formatCurrency(projectedCostPerTarea)}/tarea (${formatCurrency(projDiff)}/ta o ${formatNumber(projPct, 1)}% por debajo del estándar de ${formatCurrency(safeBenchmark)}/tarea)`
        : `el costo proyectado al cierre se estima en ${formatCurrency(projectedCostPerTarea)}/tarea, manteniéndose EN RANGO respecto al promedio de ${formatCurrency(safeBenchmark)}/tarea`;

    const burnNote =
      dailyBurnPerTarea > 0
        ? ` El ritmo promedio de gasto es de ${formatCurrency(dailyBurnPerTarea)}/tarea/día.`
        : '';

    evaluacionActualYProyeccion = `${timeContext}, ${farmLabel} (${areaTxt}) lleva un consumo real acumulado de ${formatCurrency(metrics.inversionTotal)}, es decir ${formatCurrency(currentCostPerTarea)}/tarea${stageCompare}.${burnNote} Con base en la estructura actual de gastos${hasHarvestExpense ? '' : ' y contemplando las labores pendientes hasta cosecha'}, ${projVerdictPhrase}.`;
  }

  // En qué y por qué se gastó
  let analisisEnQueYPorQue = '';
  if (metrics.inversionTotal <= 0) {
    analisisEnQueYPorQue =
      'Sin transacciones de gasto registradas para desglosar la composición por rubro o actividad.';
  } else {
    const top3Text = topCategories
      .slice(0, 3)
      .map(
        (c) =>
          `${c.label} con ${formatCurrency(c.monto)} (${formatNumber(c.porcentaje, 1)}%, ${formatCurrency(c.costoPorTarea)}/ta)`
      )
      .join('; ');

    const topActText = topActivities
      .slice(0, 2)
      .map((a) => `${a.actividad} (${formatCurrency(a.monto)})`)
      .join(' y ');

    const drivers: string[] = [];
    const agroShare = metrics.agroquimicosPct;
    const prepShare =
      metrics.inversionTotal > 0
        ? ((byCatMap.get('Preparación de terreno') || 0) / metrics.inversionTotal) * 100
        : 0;
    const gasoilShare =
      metrics.inversionTotal > 0 ? (effectiveGasoilCost / metrics.inversionTotal) * 100 : 0;
    const finShare =
      metrics.inversionTotal > 0
        ? (metrics.financiamientoTotal / metrics.inversionTotal) * 100
        : 0;

    if (agroShare >= 38) {
      drivers.push(
        `alta intensidad de agroquímicos y fertilización (${formatNumber(agroShare, 1)}% del total${productoPrincipal !== '—' ? `, liderado por ${productoPrincipal}` : ''})`
      );
    } else if (agroShare > 0) {
      drivers.push(
        `nutrición y protección sanitaria moderada (${formatNumber(agroShare, 1)}% en agroquímicos y fertilizantes)`
      );
    }
    if (prepShare >= 22) {
      drivers.push(
        `fuerte peso de mecanización y preparación de suelo (${formatNumber(prepShare, 1)}%)`
      );
    }
    if (gasoilShare >= 12 || galonesTotales > 0) {
      drivers.push(
        `consumo de combustible de ${formatNumber(galonesTotales, 1)} galones (${formatCurrency(effectiveGasoilCost)}, ${formatNumber(gasoilShare, 1)}%${equipoPrincipal !== '—' ? ` principalmente en ${equipoPrincipal}` : ''})`
      );
    }
    if (finShare >= 6) {
      drivers.push(
        `carga financiera de ${formatCurrency(metrics.financiamientoTotal)} (${formatNumber(finShare, 1)}%) que reduce el margen neto`
      );
    }

    const causeSentence =
      drivers.length > 0
        ? ` Las causas principales del nivel de gasto responden a ${drivers.join(', ')}.`
        : '';

    const prodSentence = hasProduction
      ? ` En producción se cosecharon ${formatNumber(quintalesProducidos, 1)} qq (${formatNumber(rendimientoQqPorTarea, 2)} qq/ta) a ${formatCurrency(precioPromedioQq)}/qq, generando ${formatCurrency(metrics.ingresoBruto)} brutos (${formatCurrency(metrics.dineroRecuperado)} cobrados, ${formatNumber(metrics.recuperacionPct, 1)}% recuperado) y una utilidad neta de ${formatCurrency(metrics.beneficioNeto)}.`
      : '';

    analisisEnQueYPorQue = `Los rubros de mayor desembolso fueron: ${top3Text}. A nivel operativo, las actividades más significativas incluyeron ${topActText || 'registros generales'}.${causeSentence}${prodSentence}`;
  }

  // Puntos de mejora y sugerencias ejecutivas
  const puntosDeMejora: string[] = [];
  if (metrics.inversionTotal <= 0) {
    puntosDeMejora.push(
      'Completar el área exacta (tareas), variedad, fecha de siembra y registrar gastos diarios para activar las alertas tempranas de desviación.'
    );
  } else {
    if (verdict === 'alto') {
      const targetSave = Math.max(0, projectedCostPerTarea - safeBenchmark);
      puntosDeMejora.push(
        `Contención de costo: auditar compras e intervenciones pendientes para recortar al menos ${formatCurrency(targetSave)}/tarea y converger hacia el objetivo de ${formatCurrency(safeBenchmark)}/ta.`
      );
    } else if (verdict === 'bajo') {
      puntosDeMejora.push(
        `Sostener disciplina de costo sin sacrificar rendimiento: verificar que el ahorro (${formatCurrency(Math.abs(deltaVsBenchmarkPerTarea))}/ta bajo estándar) no comprometa fertilización clave ni control preventivo de malezas/plagas.`
      );
    }

    if (metrics.agroquimicosPct >= 38) {
      puntosDeMejora.push(
        `Agroquímicos representan ${formatNumber(metrics.agroquimicosPct, 1)}% de la inversión: implementar compras anticipadas por volumen, calibración de dosis por umbral de plaga y evaluación técnica antes de re-aplicaciones.`
      );
    }

    if (
      effectiveGasoilCost > 0 &&
      (effectiveGasoilCost / Math.max(1, metrics.inversionTotal)) * 100 >= 12
    ) {
      puntosDeMejora.push(
        `Control de combustible: con ${formatNumber(galonesTotales, 1)} gal (${formatCurrency(effectiveGasoilCost)}), validar horómetros y optimizar turnos de bombeo de agua para reducir gal/hora.`
      );
    }

    if (metrics.saldoPorCobrar > 0) {
      puntosDeMejora.push(
        `Gestión de cobranza: dar seguimiento prioritario a ${formatCurrency(metrics.saldoPorCobrar)} pendientes por cobrar en factoría para mejorar liquidez y cerrar la liquidación (${formatCurrency(metrics.liquidacion.netoAPagar)} neto encargado).`
      );
    }

    if (hasProduction && puntoEquilibrioQqPorTarea > 0) {
      const marginQq = rendimientoQqPorTarea - puntoEquilibrioQqPorTarea;
      if (marginQq < 0.8) {
        puntosDeMejora.push(
          `Margen operativo ajustado: el punto de equilibrio es ${formatNumber(puntoEquilibrioQqPorTarea, 2)} qq/ta frente a un rendimiento de ${formatNumber(rendimientoQqPorTarea, 2)} qq/ta; revisar manejo agronómico y negociación de precio por quintal.`
        );
      } else {
        puntosDeMejora.push(
          `Productividad favorable: se superó el punto de equilibrio (${formatNumber(puntoEquilibrioQqPorTarea, 2)} qq/ta) alcanzando ${formatNumber(rendimientoQqPorTarea, 2)} qq/ta; replicar el protocolo de esta campaña como referencia en otras parcelas.`
        );
      }
    } else if (!hasProduction && precioPromedioQq === 0 && areaTareas > 0) {
      const targetQqTa = projectedCostPerTarea > 0 ? projectedCostPerTarea / 1950 : 4.4;
      puntosDeMejora.push(
        `Meta de rendimiento mínimo: al costo proyectado (${formatCurrency(projectedCostPerTarea)}/ta), se requiere un rendimiento mínimo superior a ${formatNumber(targetQqTa, 1)} qq/ta (ref. RD$ 1,950/qq) para asegurar margen positivo.`
      );
    }

    if (metrics.financiamientoTotal > 0) {
      puntosDeMejora.push(
        `Costo financiero: los intereses/financiamiento suman ${formatCurrency(metrics.financiamientoTotal)}; priorizar abonos tempranos con liquidez de cosecha para reducir carga financiera en la próxima etapa.`
      );
    }
  }

  const finalSuggestions = puntosDeMejora.slice(0, 4);
  if (finalSuggestions.length === 0) {
    finalSuggestions.push(
      'Mantener registro semanal de aplicaciones, horómetros de gasoil y entregas a factoría para preservar la trazabilidad del margen por tarea.'
    );
  }

  const generatedAtIso = new Date().toISOString();
  const generatedAtLabel = new Date().toLocaleString('es-DO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const emailSubject = `Informe Ejecutivo Arrocero · ${farmLabel} (${etapaLabel})`;
  const emailBody = [
    `Estimados directivos,`,
    ``,
    `Comparto el resumen ejecutivo actualizado de ${farmLabel} (${areaTxt}, variedad ${varietyLabel}).`,
    ``,
    `- Inversión acumulada: ${formatCurrency(metrics.inversionTotal)} (${formatCurrency(currentCostPerTarea)}/ta)`,
    `- Proyección al cierre vs estándar (${formatCurrency(safeBenchmark)}/ta): ${formatCurrency(projectedCostPerTarea)}/ta (${verdictBadge})`,
    `- Ingreso bruto / Recuperado: ${formatCurrency(metrics.ingresoBruto)} / ${formatCurrency(metrics.dineroRecuperado)}`,
    `- Utilidad neta: ${formatCurrency(metrics.beneficioNeto)}`,
    fechaEstCosecha ? `- Fecha estimada de cosecha: ${formatDateDisplay(fechaEstCosecha)}` : '',
    ``,
    `Diagnóstico:`,
    evaluacionActualYProyeccion,
    ``,
    `Adjunto el Dashboard Ejecutivo en formato PDF (Carta 8.5 × 11) con las gráficas y el detalle completo.`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    generatedAtIso,
    generatedAtLabel,
    isConsolidated,
    farmLabel,
    etapaLabel,
    periodLabel,
    encargadoLabel,
    propietarioLabel,
    varietyLabel,
    cicloDias,
    cicloEsEstimado,
    fechaSiembra,
    fechaEstCosecha,
    cropAgeDays,
    daysRemaining,
    cycleProgressPct,
    isHarvestFinished,
    hasPartialHarvest,
    areaTareas,
    benchmarkPerTarea: safeBenchmark,
    currentCostPerTarea,
    projectedCostPerTarea,
    projectedTotalCost,
    expectedCostAtStagePerTarea,
    dailyBurnPerTarea,
    deltaVsBenchmarkPerTarea,
    deltaVsBenchmarkPct,
    projectedTotalVariance,
    verdict,
    verdictBadge,
    verdictTitle,
    metrics,
    topCategories,
    topActivities,
    productionSummary: {
      recordsCount: filteredProds.length,
      areaCosechada,
      quintalesProducidos,
      rendimientoQqPorTarea,
      precioPromedioQq,
      costoPorQuintal,
      puntoEquilibrioQqPorTarea,
      entregasFactoria,
    },
    gasoilSummary: {
      recordsCount: filteredGasoil.length,
      galonesTotales,
      horasTotales,
      costoTotal: effectiveGasoilCost,
      galonesPorTarea: areaTareas > 0 ? galonesTotales / areaTareas : 0,
      pctSobreInversion:
        metrics.inversionTotal > 0
          ? (effectiveGasoilCost / metrics.inversionTotal) * 100
          : 0,
      equipoPrincipal,
    },
    applicationsSummary: {
      recordsCount: filteredApps.length,
      costoProductos: costoProductosApps,
      costoServicios: costoServiciosApps,
      costoTotal: costoProductosApps + costoServiciosApps,
      productoPrincipal,
    },
    perFarmComparison,
    allFarmsComparison,
    profitabilityAnalysis,
    narrative: {
      evaluacionActualYProyeccion,
      analisisEnQueYPorQue,
      puntosDeMejora: finalSuggestions,
      emailSubject,
      emailBody,
    },
  };
}

export function buildPerFarmComparisonList(
  dataset: AgroDataset,
  filters: DashboardFilters
): FarmComparisonEntry[] {
  return dataset.farms.map((farm, idx) => {
    const fm = computeDashboardMetrics(dataset, {
      ...filters,
      fincaId: farm.id,
      campo: 'all',
      variedad: 'all',
    });
    const fProds = filterByDashboard(dataset.production, {
      ...filters,
      fincaId: farm.id,
      campo: 'all',
      variedad: 'all',
    });
    const fGasoil = filterByDashboard(dataset.gasoil, {
      ...filters,
      fincaId: farm.id,
      campo: 'all',
      variedad: 'all',
    });
    const fExpenses = filterByDashboard(dataset.expenses, {
      ...filters,
      fincaId: farm.id,
      campo: 'all',
      variedad: 'all',
    });

    const qq = fProds.reduce((s, p) => s + (Number(p.quintalesProducidos) || 0), 0);
    const harvestedArea = fProds.reduce((s, p) => s + (Number(p.areaCosechada) || 0), 0);
    const rendimientoQqPorTarea =
      harvestedArea > 0
        ? qq / harvestedArea
        : fm.areaSembradaTareas > 0 && qq > 0
        ? qq / fm.areaSembradaTareas
        : 0;
    const precioPromedioQq = qq > 0 ? fm.ingresoBruto / qq : 0;
    const costoPorQuintal = qq > 0 ? fm.inversionTotal / qq : 0;

    const gasoilGalones = fGasoil.reduce(
      (s, g) => s + (Number(g.galonesConsumidos) || 0),
      0
    );
    const gasoilCostLogs = fGasoil.reduce((s, g) => s + (Number(g.costoTotal) || 0), 0);
    const gasoilCostExp = fExpenses
      .filter((e) => e.categoria === 'Gasoil')
      .reduce((s, e) => s + (Number(e.importe) || 0), 0);
    const effectiveGasoilCost = Math.max(gasoilCostLogs, gasoilCostExp);

    const beneficioNetoPorTarea =
      fm.areaSembradaTareas > 0 ? fm.beneficioNeto / fm.areaSembradaTareas : 0;
    const roiPct =
      fm.inversionTotal > 0 ? (fm.beneficioNeto / fm.inversionTotal) * 100 : 0;

    return {
      farmId: farm.id,
      nombre: getFarmDisplayName(farm, idx),
      encargado: farm.encargado || '—',
      etapa: farm.etapaActual || '—',
      variedad: (farm.variedades || []).join(', ') || '—',
      areaTareas: fm.areaSembradaTareas,
      inversionTotal: fm.inversionTotal,
      costoPorTarea: fm.costoPorTarea,
      ingresoBruto: fm.ingresoBruto,
      dineroRecuperado: fm.dineroRecuperado,
      beneficioBruto: fm.beneficioBruto,
      beneficioNeto: fm.beneficioNeto,
      beneficioNetoPorTarea,
      roiPct,
      recuperacionPct: fm.recuperacionPct,
      netoEncargado: fm.liquidacion.netoAPagar,
      quintales: qq,
      rendimientoQqPorTarea,
      precioPromedioQq,
      costoPorQuintal,
      agroquimicosPct: fm.agroquimicosPct,
      gasoilGalones,
      gasoilGalonesPorTarea:
        fm.areaSembradaTareas > 0 ? gasoilGalones / fm.areaSembradaTareas : 0,
      gasoilPct:
        fm.inversionTotal > 0 ? (effectiveGasoilCost / fm.inversionTotal) * 100 : 0,
      financiamientoTotal: fm.financiamientoTotal,
    };
  });
}

export function analyzeFarmProfitabilityComparison(
  entries: FarmComparisonEntry[],
  benchmarkPerTarea = DEFAULT_BENCHMARK_PER_TAREA
): ProfitabilityWinnerAnalysis {
  const active = entries.filter(
    (e) => e.inversionTotal > 0 || e.ingresoBruto > 0 || e.quintales > 0
  );

  if (active.length === 0) {
    return {
      hasMultipleFarmsWithData: false,
      hasHarvestRevenue: false,
      winnerFarmId: null,
      winnerFarmName: 'Sin datos operativos',
      winnerBadge: 'PENDIENTE DE REGISTROS',
      winnerNetProfit: 0,
      winnerNetProfitPerTarea: 0,
      winnerRoiPct: 0,
      winnerCostPerTarea: 0,
      winnerYieldQqPerTarea: 0,
      highestEfficiencyFarmId: null,
      highestEfficiencyFarmName: null,
      summaryHeadline: 'Comparativo de rentabilidad pendiente de movimientos',
      summaryDescription:
        'Aún no hay gastos ni ingresos registrados en las fincas para determinar cuál resultó más rentable. Conforme registres operaciones, producción y ventas en cada campo, esta sección identificará automáticamente la finca líder y explicará sus factores clave.',
      keyReasons: [],
    };
  }

  if (active.length === 1) {
    const only = active[0];
    const hasRev = only.ingresoBruto > 0;
    return {
      hasMultipleFarmsWithData: false,
      hasHarvestRevenue: hasRev,
      winnerFarmId: only.farmId,
      winnerFarmName: only.nombre,
      winnerBadge: hasRev ? 'ÚNICA FINCA CON COSECHA' : 'ÚNICA FINCA ACTIVA',
      winnerNetProfit: only.beneficioNeto,
      winnerNetProfitPerTarea: only.beneficioNetoPorTarea,
      winnerRoiPct: only.roiPct,
      winnerCostPerTarea: only.costoPorTarea,
      winnerYieldQqPerTarea: only.rendimientoQqPorTarea,
      highestEfficiencyFarmId: only.farmId,
      highestEfficiencyFarmName: only.nombre,
      summaryHeadline: `Solo ${only.nombre} registra movimientos activos en este período`,
      summaryDescription: hasRev
        ? `${only.nombre} (${formatNumber(only.areaTareas, 0)} tareas) acumula una inversión de ${formatCurrency(only.inversionTotal)} (${formatCurrency(only.costoPorTarea)}/ta), ingresos brutos de ${formatCurrency(only.ingresoBruto)} y una utilidad neta de ${formatCurrency(only.beneficioNeto)} (${formatNumber(only.roiPct, 1)}% ROI). Al registrar operaciones en otras fincas se habilitará el comparativo directo entre parcelas.`
        : `${only.nombre} (${formatNumber(only.areaTareas, 0)} tareas) lleva una inversión acumulada de ${formatCurrency(only.inversionTotal)} (${formatCurrency(only.costoPorTarea)}/ta). Registra datos en más fincas y sus cosechas para comparar rentabilidad entre campos.`,
      keyReasons: [],
    };
  }

  const withRevenue = active.filter((e) => e.ingresoBruto > 0 || e.quintales > 0);
  const hasHarvestRevenue = withRevenue.length > 0;

  if (hasHarvestRevenue) {
    // Primary ranking: Highest total Net Profit (tie-break by Net Profit per tarea)
    const rankedByProfit = [...withRevenue].sort((a, b) => {
      if (Math.abs(b.beneficioNeto - a.beneficioNeto) > 1) {
        return b.beneficioNeto - a.beneficioNeto;
      }
      return b.beneficioNetoPorTarea - a.beneficioNetoPorTarea;
    });
    const winner = rankedByProfit[0];
    const peers = active.filter((e) => e.farmId !== winner.farmId);
    const revPeers = withRevenue.filter((e) => e.farmId !== winner.farmId);

    const rankedByMarginPerTarea = [...withRevenue].sort(
      (a, b) => b.beneficioNetoPorTarea - a.beneficioNetoPorTarea
    );
    const topEfficiency = rankedByMarginPerTarea[0];
    const efficiencyNoteDiffers =
      topEfficiency &&
      topEfficiency.farmId !== winner.farmId &&
      topEfficiency.beneficioNetoPorTarea > winner.beneficioNetoPorTarea + 50;

    const avgPeerCostPerTa =
      peers.filter((p) => p.costoPorTarea > 0).length > 0
        ? peers
            .filter((p) => p.costoPorTarea > 0)
            .reduce((s, p) => s + p.costoPorTarea, 0) /
          peers.filter((p) => p.costoPorTarea > 0).length
        : 0;
    const avgPeerYield =
      revPeers.filter((p) => p.rendimientoQqPorTarea > 0).length > 0
        ? revPeers
            .filter((p) => p.rendimientoQqPorTarea > 0)
            .reduce((s, p) => s + p.rendimientoQqPorTarea, 0) /
          revPeers.filter((p) => p.rendimientoQqPorTarea > 0).length
        : 0;
    const avgPeerPrice =
      revPeers.filter((p) => p.precioPromedioQq > 0).length > 0
        ? revPeers
            .filter((p) => p.precioPromedioQq > 0)
            .reduce((s, p) => s + p.precioPromedioQq, 0) /
          revPeers.filter((p) => p.precioPromedioQq > 0).length
        : 0;
    const avgPeerAgroPct =
      peers.filter((p) => p.inversionTotal > 0).length > 0
        ? peers
            .filter((p) => p.inversionTotal > 0)
            .reduce((s, p) => s + p.agroquimicosPct, 0) /
          peers.filter((p) => p.inversionTotal > 0).length
        : 0;
    const avgPeerGasoilTa =
      peers.filter((p) => p.gasoilGalonesPorTarea > 0).length > 0
        ? peers
            .filter((p) => p.gasoilGalonesPorTarea > 0)
            .reduce((s, p) => s + p.gasoilGalonesPorTarea, 0) /
          peers.filter((p) => p.gasoilGalonesPorTarea > 0).length
        : 0;

    const reasons: string[] = [];

    if (
      winner.rendimientoQqPorTarea > 0 &&
      avgPeerYield > 0 &&
      winner.rendimientoQqPorTarea >= avgPeerYield * 1.03
    ) {
      reasons.push(
        `Mayor productividad física: rindió ${formatNumber(winner.rendimientoQqPorTarea, 2)} qq/ta frente a ${formatNumber(avgPeerYield, 2)} qq/ta promedio en las demás fincas${winner.variedad !== '—' ? ` (variedad ${winner.variedad})` : ''}.`
      );
    } else if (winner.quintales > 0) {
      reasons.push(
        `Sólido volumen de cosecha: aportó ${formatNumber(winner.quintales, 1)} qq (${formatNumber(winner.rendimientoQqPorTarea, 2)} qq/ta) con ingresos de ${formatCurrency(winner.ingresoBruto)}.`
      );
    }

    if (
      winner.costoPorTarea > 0 &&
      avgPeerCostPerTa > 0 &&
      winner.costoPorTarea <= avgPeerCostPerTa * 0.97
    ) {
      reasons.push(
        `Mejor control de costos: operó a ${formatCurrency(winner.costoPorTarea)}/ta, es decir ${formatCurrency(avgPeerCostPerTa - winner.costoPorTarea)}/ta menos que el promedio de las demás fincas (${formatCurrency(avgPeerCostPerTa)}/ta).`
      );
    } else if (
      winner.costoPorTarea > 0 &&
      winner.costoPorTarea <= benchmarkPerTarea
    ) {
      reasons.push(
        `Disciplina presupuestaria: mantuvo su costo en ${formatCurrency(winner.costoPorTarea)}/ta, por debajo del estándar de ${formatCurrency(benchmarkPerTarea)}/ta.`
      );
    }

    if (
      winner.precioPromedioQq > 0 &&
      avgPeerPrice > 0 &&
      winner.precioPromedioQq >= avgPeerPrice * 1.02
    ) {
      reasons.push(
        `Mejor precio de venta en factoría: obtuvo ${formatCurrency(winner.precioPromedioQq)}/qq frente a ${formatCurrency(avgPeerPrice)}/qq promedio del resto.`
      );
    }

    if (
      winner.agroquimicosPct > 0 &&
      avgPeerAgroPct > 0 &&
      winner.agroquimicosPct < avgPeerAgroPct - 3
    ) {
      reasons.push(
        `Menor presión de insumos: destinó ${formatNumber(winner.agroquimicosPct, 1)}% a agroquímicos/fertilizantes vs ${formatNumber(avgPeerAgroPct, 1)}% promedio en las otras fincas.`
      );
    }

    if (
      winner.gasoilGalonesPorTarea > 0 &&
      avgPeerGasoilTa > 0 &&
      winner.gasoilGalonesPorTarea < avgPeerGasoilTa * 0.9
    ) {
      reasons.push(
        `Eficiencia en combustible: consumió ${formatNumber(winner.gasoilGalonesPorTarea, 2)} gal/ta frente a ${formatNumber(avgPeerGasoilTa, 2)} gal/ta en los demás campos.`
      );
    }

    if (winner.recuperacionPct >= 75) {
      reasons.push(
        `Alta conversión a caja: ha cobrado el ${formatNumber(winner.recuperacionPct, 1)}% (${formatCurrency(winner.dineroRecuperado)}) de sus ventas.`
      );
    }

    if (reasons.length === 0) {
      reasons.push(
        `Obtuvo la mejor combinación entre volumen vendido (${formatCurrency(winner.ingresoBruto)}), costo operativo (${formatCurrency(winner.costoPorTarea)}/ta) y área trabajada (${formatNumber(winner.areaTareas, 0)} tareas).`
      );
    }

    const runnerUp = rankedByProfit[1];
    const diffRunner = runnerUp ? winner.beneficioNeto - runnerUp.beneficioNeto : 0;
    const vsRunnerText = runnerUp
      ? `, superando por ${formatCurrency(diffRunner)} a ${runnerUp.nombre} (${formatCurrency(runnerUp.beneficioNeto)})`
      : '';
    const perTareaNuance = efficiencyNoteDiffers
      ? ` Cabe destacar que por unidad de superficie (${formatCurrency(topEfficiency.beneficioNetoPorTarea)}/ta), ${topEfficiency.nombre} logró el margen más alto por tarea.`
      : '';

    const winnerSignText =
      winner.beneficioNeto >= 0
        ? `la finca más rentable con una utilidad neta de ${formatCurrency(winner.beneficioNeto)}`
        : `la finca con mejor resultado financiero (${formatCurrency(winner.beneficioNeto)})`;

    const summaryDescription = `Entre las ${active.length} fincas evaluadas, ${winner.nombre} (${formatNumber(winner.areaTareas, 0)} tareas${winner.variedad !== '—' ? `, variedad ${winner.variedad}` : ''}) fue ${winnerSignText} (${formatCurrency(winner.beneficioNetoPorTarea)}/ta · ROI ${formatNumber(winner.roiPct, 1)}%)${vsRunnerText}. Su ventaja se explica principalmente por ${reasons
      .slice(0, 2)
      .map((r) => r.charAt(0).toLowerCase() + r.slice(1).replace(/\.$/, ''))
      .join(' y ')}.${perTareaNuance}`;

    return {
      hasMultipleFarmsWithData: true,
      hasHarvestRevenue: true,
      winnerFarmId: winner.farmId,
      winnerFarmName: winner.nombre,
      winnerBadge:
        winner.beneficioNeto >= 0
          ? `MÁS RENTABLE · ROI ${formatNumber(winner.roiPct, 1)}%`
          : 'MEJOR RESULTADO RELATIVO',
      winnerNetProfit: winner.beneficioNeto,
      winnerNetProfitPerTarea: winner.beneficioNetoPorTarea,
      winnerRoiPct: winner.roiPct,
      winnerCostPerTarea: winner.costoPorTarea,
      winnerYieldQqPerTarea: winner.rendimientoQqPorTarea,
      highestEfficiencyFarmId: topEfficiency?.farmId || null,
      highestEfficiencyFarmName: topEfficiency?.nombre || null,
      summaryHeadline: `Finca más rentable: ${winner.nombre}`,
      summaryDescription,
      keyReasons: reasons.slice(0, 4),
    };
  }

  // No harvest revenue yet across any farm -> rank provisional cost-per-tarea efficiency
  const withCost = active
    .filter((e) => e.costoPorTarea > 0)
    .sort((a, b) => a.costoPorTarea - b.costoPorTarea);
  const leader = withCost[0] || active[0];
  const others = withCost.slice(1);
  const avgOtherCost =
    others.length > 0
      ? others.reduce((s, o) => s + o.costoPorTarea, 0) / others.length
      : leader.costoPorTarea;

  const reasons: string[] = [];
  if (others.length > 0 && leader.costoPorTarea < avgOtherCost) {
    reasons.push(
      `Menor gasto acumulado por tarea: ${formatCurrency(leader.costoPorTarea)}/ta frente a ${formatCurrency(avgOtherCost)}/ta promedio en las demás fincas.`
    );
  }
  if (leader.costoPorTarea <= benchmarkPerTarea) {
    reasons.push(
      `Margen favorable frente al estándar de ${formatCurrency(benchmarkPerTarea)}/ta (${formatNumber(((benchmarkPerTarea - leader.costoPorTarea) / benchmarkPerTarea) * 100, 1)}% por debajo del tope de referencia).`
    );
  }
  if (leader.agroquimicosPct > 0) {
    reasons.push(
      `Estructura actual: ${formatNumber(leader.agroquimicosPct, 1)}% destinado a agroquímicos/fertilizantes${leader.gasoilGalones > 0 ? ` y ${formatNumber(leader.gasoilGalonesPorTarea, 2)} gal/ta de gasoil` : ''}.`
    );
  }

  return {
    hasMultipleFarmsWithData: true,
    hasHarvestRevenue: false,
    winnerFarmId: leader.farmId,
    winnerFarmName: leader.nombre,
    winnerBadge: 'LÍDER EN EFICIENCIA (PRE-COSECHA)',
    winnerNetProfit: leader.beneficioNeto,
    winnerNetProfitPerTarea: leader.beneficioNetoPorTarea,
    winnerRoiPct: leader.roiPct,
    winnerCostPerTarea: leader.costoPorTarea,
    winnerYieldQqPerTarea: 0,
    highestEfficiencyFarmId: leader.farmId,
    highestEfficiencyFarmName: leader.nombre,
    summaryHeadline: `Mejor posicionada en costos hasta ahora: ${leader.nombre}`,
    summaryDescription: `Ninguna finca registra aún ventas o quintales cosechados para cerrar la rentabilidad definitiva. Hasta la fecha, ${leader.nombre} (${formatNumber(leader.areaTareas, 0)} tareas) lidera en eficiencia operativa con ${formatCurrency(leader.costoPorTarea)}/ta invertidos${others.length > 0 ? ` frente a ${formatCurrency(avgOtherCost)}/ta en el resto de campos` : ''}, lo que la perfila con mayor potencial de margen si mantiene el rendimiento al cosechar.`,
    keyReasons: reasons.slice(0, 3),
  };
}
