import React from 'react';
import {
  ExecutiveReportData,
} from '../utils/executiveReportAnalysis';
import {
  formatCurrency,
  formatDateDisplay,
  formatNumber,
} from '../utils/agroCalculations';

interface ExecutiveReportSheetProps {
  data: ExecutiveReportData;
  reportTitle: string;
  includeChartsSummary: boolean;
  includeDetailTable: boolean;
  includeObservations: boolean;
  includeFarmComparison?: boolean;
  customExecutiveNote?: string;
}

const CHART_COLORS = [
  '#166534',
  '#1D6FD8',
  '#D97706',
  '#6D28D9',
  '#0F766E',
  '#64748B',
];

export const ExecutiveReportSheet: React.FC<ExecutiveReportSheetProps> = ({
  data,
  reportTitle,
  includeChartsSummary,
  includeDetailTable,
  includeObservations,
  includeFarmComparison = true,
  customExecutiveNote,
}) => {
  const { metrics } = data;

  const chartCategories = (() => {
    const all = metrics.distribucionGastos;
    if (all.length <= 5) return all;
    const top4 = all.slice(0, 4);
    const rest = all.slice(4);
    return [
      ...top4,
      {
        label: 'Otros',
        monto: rest.reduce((s, r) => s + r.monto, 0),
        porcentaje: rest.reduce((s, r) => s + r.porcentaje, 0),
      },
    ];
  })();

  const maxChartVal = Math.max(100, ...chartCategories.map((c) => c.monto)) * 1.15;

  // Benchmark gauge scale
  const scaleMax = Math.max(
    data.benchmarkPerTarea * 1.4,
    data.projectedCostPerTarea * 1.15,
    data.currentCostPerTarea * 1.15,
    1000
  );
  const currentBarPct = Math.min(100, Math.max(0, (data.currentCostPerTarea / scaleMax) * 100));
  const projMarkerPct = Math.min(100, Math.max(0, (data.projectedCostPerTarea / scaleMax) * 100));
  const benchMarkerPct = Math.min(100, Math.max(0, (data.benchmarkPerTarea / scaleMax) * 100));

  const verdictStyle =
    data.verdict === 'alto'
      ? { text: 'text-[#B91C1C]', bar: 'bg-[#B91C1C]', surface: 'bg-[#FEF2F2] border-[#FECACA]' }
      : data.verdict === 'bajo'
      ? { text: 'text-[#166534]', bar: 'bg-[#166534]', surface: 'bg-[#F0FDF4] border-[#BBF7D0]' }
      : data.verdict === 'en_rango'
      ? { text: 'text-[#1F4E23]', bar: 'bg-[#4E7428]', surface: 'bg-[#F6F9F1] border-[#C6D4B0]' }
      : { text: 'text-[#475569]', bar: 'bg-[#64748B]', surface: 'bg-[#F8FAFC] border-[#CBD5E1]' };

  // Donut SVG math
  const donutSize = 132;
  const strokeW = 24;
  const radius = (donutSize - strokeW) / 2;
  const circumference = 2 * Math.PI * radius;
  const totalDonut = chartCategories.reduce((s, c) => s + c.monto, 0) || 1;
  let runningOffset = 0;
  const donutSegments = chartCategories.map((cat, idx) => {
    const frac = metrics.inversionTotal > 0 ? cat.monto / totalDonut : 0;
    const len = frac * circumference;
    const offset = -runningOffset;
    runningOffset += len;
    return {
      ...cat,
      color: CHART_COLORS[idx % CHART_COLORS.length],
      len,
      offset,
    };
  });

  return (
    <article
      id="executive-letter-sheet"
      className="w-full max-w-[8.5in] min-h-[10.4in] mx-auto bg-white text-[#1E293B] border border-[#CBD8B8] shadow-xl print:shadow-none print:border-0 print:max-w-none print:w-full print:min-h-0 flex flex-col justify-between overflow-hidden"
    >
      <div>
        {/* INSTITUTIONAL LETTERHEAD */}
        <header className="bg-[#114C20] text-white px-5 py-3.5 border-b-2 border-[#8BAE5C] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[15px] font-extrabold tracking-tight leading-tight">
              CONTROL INTEGRAL DE FINCA ARROCERA
            </h1>
            <p className="text-[11px] font-medium text-[#DCE6CA] mt-0.5">
              {reportTitle} · Formato Carta 8.5 × 11 pulg.
            </p>
          </div>
          <div className="text-right text-[10.5px] leading-snug">
            <div className="font-bold text-white">Finca: {data.farmLabel}</div>
            <div className="text-[#DCE6CA]">
              Etapa: {data.etapaLabel} · Período: {data.periodLabel}
            </div>
          </div>
        </header>

        <div className="p-4 sm:p-5 print:p-3.5 space-y-3">
          {/* STRIP 1: FARM & HARVEST METADATA */}
          <section className="grid grid-cols-2 sm:grid-cols-5 border border-[#C6D4B0] rounded-lg bg-[#FAFBF7] divide-y sm:divide-y-0 sm:divide-x divide-[#DCE6D0] text-[10.5px]">
            <div className="px-2.5 py-2">
              <div className="text-[9px] font-bold text-[#4E7428] tracking-wide">
                FINCA Y SUPERFICIE
              </div>
              <div className="font-bold text-[#0F2417] truncate mt-0.5 tabular-nums">
                {data.farmLabel} · {formatNumber(data.areaTareas, data.areaTareas % 1 === 0 ? 0 : 1)} ta
              </div>
            </div>
            <div className="px-2.5 py-2">
              <div className="text-[9px] font-bold text-[#4E7428] tracking-wide">
                VARIEDAD Y CICLO
              </div>
              <div className="font-bold text-[#0F2417] truncate mt-0.5 tabular-nums">
                {data.varietyLabel} ({data.cicloDias} días)
              </div>
            </div>
            <div className="px-2.5 py-2">
              <div className="text-[9px] font-bold text-[#4E7428] tracking-wide">
                SIEMBRA / EDAD
              </div>
              <div className="font-bold text-[#0F2417] truncate mt-0.5 tabular-nums">
                {data.fechaSiembra
                  ? `${formatDateDisplay(data.fechaSiembra)} (${data.cropAgeDays}d)`
                  : 'Sin registrar'}
              </div>
            </div>
            <div className="px-2.5 py-2">
              <div className="text-[9px] font-bold text-[#4E7428] tracking-wide">
                COSECHA ESTIMADA
              </div>
              <div className="font-bold text-[#0F2417] truncate mt-0.5 tabular-nums">
                {data.fechaEstCosecha
                  ? formatDateDisplay(data.fechaEstCosecha)
                  : data.isHarvestFinished
                  ? 'Finalizada'
                  : 'Por definir'}
              </div>
            </div>
            <div className="px-2.5 py-2 col-span-2 sm:col-span-1">
              <div className="text-[9px] font-bold text-[#4E7428] tracking-wide">
                ENCARGADO / ETAPA
              </div>
              <div className="font-bold text-[#0F2417] truncate mt-0.5">
                {data.encargadoLabel} · {data.etapaLabel}
              </div>
            </div>
          </section>

          {/* STRIP 2: 5 EXECUTIVE KPI CARDS */}
          <section className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="rounded-lg border border-[#C6E4BA] bg-[#EBF7E6] px-2.5 py-2">
              <div className="text-[9px] font-bold text-[#3E5C45]">INVERSIÓN TOTAL</div>
              <div className="text-[13.5px] font-extrabold text-[#114C20] tabular-nums mt-0.5 truncate">
                {formatCurrency(metrics.inversionTotal)}
              </div>
              <div className="text-[9.5px] text-[#3E5C45] tabular-nums">
                {formatNumber(data.areaTareas, 0)} tareas registradas
              </div>
            </div>

            <div className="rounded-lg border border-[#CBD5E1] bg-[#FAFBF7] px-2.5 py-2">
              <div className="text-[9px] font-bold text-[#64748B]">COSTO / TAREA ACTUAL</div>
              <div className={`text-[13.5px] font-extrabold tabular-nums mt-0.5 truncate ${verdictStyle.text}`}>
                {formatCurrency(data.currentCostPerTarea)}
              </div>
              <div className="text-[9.5px] text-[#64748B] tabular-nums">
                Estándar: {formatCurrency(data.benchmarkPerTarea)}/ta
              </div>
            </div>

            <div className="rounded-lg border border-[#CBD5E1] bg-[#FAFBF7] px-2.5 py-2">
              <div className="text-[9px] font-bold text-[#64748B]">
                {data.isHarvestFinished ? 'COSTO / QUINTAL' : 'PROYECCIÓN CIERRE / TA'}
              </div>
              <div
                className={`text-[13.5px] font-extrabold tabular-nums mt-0.5 truncate ${
                  data.verdict === 'alto' ? 'text-[#B91C1C]' : 'text-[#0F172A]'
                }`}
              >
                {data.isHarvestFinished
                  ? data.productionSummary.quintalesProducidos > 0
                    ? formatCurrency(data.productionSummary.costoPorQuintal)
                    : formatCurrency(data.currentCostPerTarea)
                  : formatCurrency(data.projectedCostPerTarea)}
              </div>
              <div className="text-[9.5px] text-[#64748B] tabular-nums">
                {data.isHarvestFinished
                  ? `${formatNumber(data.productionSummary.rendimientoQqPorTarea, 2)} qq/ta`
                  : `${data.deltaVsBenchmarkPerTarea >= 0 ? '+' : ''}${formatNumber(
                      data.deltaVsBenchmarkPct,
                      1
                    )}% vs estándar`}
              </div>
            </div>

            <div className="rounded-lg border border-[#BED8F2] bg-[#EBF4FC] px-2.5 py-2">
              <div className="text-[9px] font-bold text-[#3B5978]">RECUPERADO / INGRESO</div>
              <div className="text-[13.5px] font-extrabold text-[#0F5BA8] tabular-nums mt-0.5 truncate">
                {formatCurrency(metrics.dineroRecuperado)}
              </div>
              <div className="text-[9.5px] text-[#3B5978] tabular-nums truncate">
                Bruto: {formatCurrency(metrics.ingresoBruto)}
              </div>
            </div>

            <div className="rounded-lg border border-[#EFDBA7] bg-[#FCF4DF] px-2.5 py-2 col-span-2 sm:col-span-1">
              <div className="text-[9px] font-bold text-[#8A6112]">UTILIDAD NETA</div>
              <div
                className={`text-[13.5px] font-extrabold tabular-nums mt-0.5 truncate ${
                  metrics.beneficioNeto < 0 ? 'text-[#B91C1C]' : 'text-[#166534]'
                }`}
              >
                {formatCurrency(metrics.beneficioNeto)}
              </div>
              <div className="text-[9.5px] text-[#8A6112] tabular-nums">
                Recuperado: {formatNumber(metrics.recuperacionPct, 1)}%
              </div>
            </div>
          </section>

          {/* STRIP 3: RD$ 8,500 BENCHMARK GAUGE + CYCLE PROGRESS */}
          <section className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 break-inside-avoid">
            <div className="sm:col-span-7 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="font-bold text-[#114C20]">
                  Comparativa Costo/Tarea vs Estándar ({formatCurrency(data.benchmarkPerTarea)})
                </span>
                <span className={`text-[9.5px] font-extrabold ${verdictStyle.text}`}>
                  {data.verdictBadge}
                </span>
              </div>

              <div className="relative h-4 my-2 bg-[#EEF2E8] rounded-full overflow-visible">
                <div
                  className={`h-full rounded-full ${verdictStyle.bar}`}
                  style={{ width: `${currentBarPct}%` }}
                />
                {!data.isHarvestFinished && data.projectedCostPerTarea > data.currentCostPerTarea && (
                  <div
                    title={`Proyección cierre: ${formatCurrency(data.projectedCostPerTarea)}`}
                    className="absolute top-[-2px] bottom-[-2px] w-0.5 bg-[#D97706]"
                    style={{ left: `${projMarkerPct}%` }}
                  />
                )}
                <div
                  title={`Estándar de referencia: ${formatCurrency(data.benchmarkPerTarea)}`}
                  className="absolute top-[-3px] bottom-[-3px] border-l-2 border-dashed border-[#0F172A]"
                  style={{ left: `${benchMarkerPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-[#475569] tabular-nums">
                <span>
                  Actual: <strong className="text-[#0F172A]">{formatCurrency(data.currentCostPerTarea)}/ta</strong>
                </span>
                {!data.isHarvestFinished && data.projectedCostPerTarea > 0 && (
                  <span className="text-[#B45309] font-semibold">
                    Proy. cierre: <strong>{formatCurrency(data.projectedCostPerTarea)}/ta</strong>
                  </span>
                )}
                <span className="font-bold text-[#0F172A]">
                  Ref. promedio: {formatCurrency(data.benchmarkPerTarea)}/ta
                </span>
              </div>
            </div>

            <div className="sm:col-span-5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 flex flex-col justify-between gap-2">
              <div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold text-[#114C20]">Avance del Ciclo Agrícola</span>
                  <span className="font-bold text-[#0F172A] tabular-nums">
                    {data.isHarvestFinished
                      ? 'Cosechado (100%)'
                      : data.fechaSiembra
                      ? `Día ${data.cropAgeDays}/${data.cicloDias} (${formatNumber(data.cycleProgressPct, 0)}%)`
                      : 'Sin siembra'}
                  </span>
                </div>
                <div className="h-2 bg-[#EBF2DE] rounded-full overflow-hidden mt-1">
                  <div
                    className="h-full bg-[#4E7428]"
                    style={{ width: `${Math.min(100, data.cycleProgressPct)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold text-[#1D6FD8]">Recuperación de Capital</span>
                  <span className="font-bold text-[#0F172A] tabular-nums">
                    {formatNumber(metrics.recuperacionPct, 1)}% ({formatCurrency(metrics.dineroRecuperado)})
                  </span>
                </div>
                <div className="h-2 bg-[#E1EEF9] rounded-full overflow-hidden mt-1">
                  <div
                    className="h-full bg-[#1D6FD8]"
                    style={{ width: `${Math.min(100, metrics.recuperacionPct)}%` }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* STRIP 4: DUAL VECTOR SVG CHARTS */}
          {includeChartsSummary && (
            <section className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 break-inside-avoid">
              {/* Bar Chart */}
              <div className="sm:col-span-7 rounded-lg border border-[#CBD5E1] bg-white p-3 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-[11px] font-bold text-[#114C20]">
                    Gráfica de Inversión por Categoría (RD$)
                  </h2>
                  <span className="text-[9.5px] text-[#64748B]">Principales rubros</span>
                </div>

                {chartCategories.length === 0 || metrics.inversionTotal <= 0 ? (
                  <div className="h-36 flex items-center justify-center text-[11px] text-[#64748B]">
                    Sin gastos registrados para graficar en este período.
                  </div>
                ) : (
                  <div>
                    <div className="relative h-32 flex items-end gap-2.5 pl-9 pr-1 border-b border-[#CBD5E1]">
                      {[0, 0.33, 0.66, 1].map((r) => (
                        <div
                          key={r}
                          className="absolute left-0 right-0 flex items-center pointer-events-none"
                          style={{ bottom: `${r * 100}%` }}
                        >
                          <span className="w-8 text-right pr-1.5 text-[9px] text-[#64748B] tabular-nums -translate-y-1/2">
                            {maxChartVal * r >= 1000
                              ? `${Math.round((maxChartVal * r) / 1000)}k`
                              : Math.round(maxChartVal * r)}
                          </span>
                          <div className="flex-1 border-t border-dashed border-[#E2E8F0]" />
                        </div>
                      ))}

                      {chartCategories.map((cat, idx) => {
                        const pctH = Math.max(4, Math.min(100, (cat.monto / maxChartVal) * 100));
                        const color = CHART_COLORS[idx % CHART_COLORS.length];
                        return (
                          <div
                            key={cat.label}
                            className="relative z-10 flex-1 h-full flex flex-col items-center justify-end"
                          >
                            <span className="text-[9.5px] font-bold text-[#0F172A] tabular-nums mb-0.5 whitespace-nowrap">
                              {cat.monto >= 1000
                                ? `${formatNumber(cat.monto / 1000, 1)}k`
                                : formatNumber(cat.monto, 0)}
                            </span>
                            <div
                              className="w-full max-w-[44px] rounded-t-xs"
                              style={{ height: `${pctH}%`, backgroundColor: color }}
                            />
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-start gap-2.5 pl-9 pr-1 pt-1.5">
                      {chartCategories.map((cat) => (
                        <div
                          key={cat.label}
                          className="flex-1 text-center text-[9.5px] font-medium text-[#334155] leading-tight break-words"
                        >
                          {cat.label}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Donut Chart */}
              <div className="sm:col-span-5 rounded-lg border border-[#CBD5E1] bg-white p-3 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-1">
                  <h2 className="text-[11px] font-bold text-[#114C20]">
                    Composición del Gasto (%)
                  </h2>
                </div>

                {chartCategories.length === 0 || metrics.inversionTotal <= 0 ? (
                  <div className="h-36 flex items-center justify-center text-[11px] text-[#64748B]">
                    Sin datos registrados aún.
                  </div>
                ) : (
                  <div className="flex items-center gap-3 my-auto">
                    <div className="relative w-[132px] h-[132px] shrink-0">
                      <svg
                        width={donutSize}
                        height={donutSize}
                        viewBox={`0 0 ${donutSize} ${donutSize}`}
                        className="-rotate-90"
                      >
                        <circle
                          cx={donutSize / 2}
                          cy={donutSize / 2}
                          r={radius}
                          fill="transparent"
                          stroke="#EBF2DE"
                          strokeWidth={strokeW}
                        />
                        {donutSegments.map((seg) => (
                          <circle
                            key={seg.label}
                            cx={donutSize / 2}
                            cy={donutSize / 2}
                            r={radius}
                            fill="transparent"
                            stroke={seg.color}
                            strokeWidth={strokeW}
                            strokeDasharray={`${seg.len} ${circumference}`}
                            strokeDashoffset={seg.offset}
                          />
                        ))}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                        <span className="text-[10.5px] font-extrabold text-[#0F172A] tabular-nums leading-tight">
                          {metrics.inversionTotal >= 1000
                            ? `RD$${formatNumber(metrics.inversionTotal / 1000, 1)}k`
                            : formatCurrency(metrics.inversionTotal)}
                        </span>
                        <span className="text-[8.5px] font-semibold text-[#64748B]">Total</span>
                      </div>
                    </div>

                    <div className="flex-1 min-w-0 space-y-1.5 text-[9.5px]">
                      {donutSegments.map((seg) => (
                        <div key={seg.label} className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: seg.color }}
                            />
                            <span className="text-[#334155] truncate">{seg.label}</span>
                          </div>
                          <span className="font-bold text-[#0F172A] tabular-nums shrink-0">
                            {formatNumber(seg.porcentaje, 1)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* STRIP 5: EXECUTIVE DIAGNOSTIC & RECOMMENDATIONS BOX */}
          {includeObservations && (
            <section className="rounded-lg border border-[#8BAE5C] bg-white overflow-hidden break-inside-avoid">
              <div className="bg-[#F2F7EA] border-b border-[#C6D4B0] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[11px] font-extrabold text-[#114C20] tracking-wide">
                  RECUADRO DE ANÁLISIS EJECUTIVO, PROYECCIÓN Y PUNTOS DE MEJORA
                </h2>
                <span className={`text-[10px] font-extrabold ${verdictStyle.text}`}>
                  {data.isHarvestFinished ? 'CIERRE DE COSECHA · ' : ''}
                  {data.verdictBadge}
                </span>
              </div>

              <div className="p-3.5 space-y-2.5 text-[10.5px] leading-relaxed text-[#1E293B]">
                <div>
                  <h3 className="text-[10px] font-bold text-[#114C20]">
                    {data.isHarvestFinished
                      ? '1. Resultado Final frente al Estándar (RD$ 8,500/tarea)'
                      : '1. Situación a la Fecha y Proyección de Costo/Tarea'}
                  </h3>
                  <p className="mt-0.5 text-[#334155] tabular-nums">
                    {data.narrative.evaluacionActualYProyeccion}
                  </p>
                </div>

                <div className="pt-1.5 border-t border-[#E8EFE0]">
                  <h3 className="text-[10px] font-bold text-[#114C20]">
                    2. En Qué y Por Qué se Gastó (Estructura Operativa)
                  </h3>
                  <p className="mt-0.5 text-[#334155] tabular-nums">
                    {data.narrative.analisisEnQueYPorQue}
                  </p>
                </div>

                <div className="pt-1.5 border-t border-[#E8EFE0]">
                  <h3 className="text-[10px] font-bold text-[#114C20]">
                    3. Puntos de Mejora y Sugerencias Directivas
                  </h3>
                  <ul className="mt-1 space-y-1 text-[#334155]">
                    {data.narrative.puntosDeMejora.map((pt, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="text-[#114C20] font-bold">•</span>
                        <span className="tabular-nums">{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {customExecutiveNote?.trim() && (
                  <div className="pt-1.5 border-t border-[#E8EFE0] text-[#3E5C26] italic">
                    <strong>Nota directiva:</strong> {customExecutiveNote.trim()}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* STRIP 6: MULTI-FARM COMPARISON & MOST PROFITABLE FARM ANALYSIS */}
          {includeFarmComparison && data.allFarmsComparison.length > 1 && (
            <section className="rounded-lg border border-[#9EB57C] bg-white overflow-hidden break-inside-avoid">
              <div className="bg-[#114C20] text-white px-3 py-1.5 text-[10.5px] font-bold flex flex-wrap items-center justify-between gap-2">
                <span>Comparativo de Fincas y Análisis de Rentabilidad</span>
                <span className="text-[9.5px] font-semibold text-[#DCE6CA]">
                  {data.profitabilityAnalysis.winnerBadge}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-[9.5px] border-collapse">
                  <thead>
                    <tr className="bg-[#EBF2DE] text-[#114C20] border-b border-[#C6D4B0]">
                      <th className="text-left px-2.5 py-1.5 font-bold">Finca</th>
                      <th className="text-right px-2 py-1.5 font-bold">Área (ta)</th>
                      <th className="text-right px-2 py-1.5 font-bold">Inversión</th>
                      <th className="text-right px-2 py-1.5 font-bold">Costo/Ta</th>
                      <th className="text-right px-2 py-1.5 font-bold">Rend.</th>
                      <th className="text-right px-2 py-1.5 font-bold">Ingresos</th>
                      <th className="text-right px-2 py-1.5 font-bold">Utilidad Neta</th>
                      <th className="text-right px-2.5 py-1.5 font-bold">ROI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {data.allFarmsComparison.map((row) => {
                      const isWinner =
                        data.profitabilityAnalysis.hasMultipleFarmsWithData &&
                        data.profitabilityAnalysis.winnerFarmId === row.farmId;
                      return (
                        <tr
                          key={row.farmId}
                          className={isWinner ? 'bg-[#F2F9EC]' : ''}
                        >
                          <td className="px-2.5 py-1.5 font-semibold text-[#0F2417]">
                            {row.nombre}
                            {isWinner && (
                              <span className="ml-1.5 text-[8.5px] font-extrabold text-[#166534] uppercase">
                                · Más rentable
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatNumber(row.areaTareas, 0)}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatCurrency(row.inversionTotal)}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatCurrency(row.costoPorTarea)}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {row.rendimientoQqPorTarea > 0
                              ? `${formatNumber(row.rendimientoQqPorTarea, 2)} qq/ta`
                              : '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatCurrency(row.ingresoBruto)}
                          </td>
                          <td
                            className={`px-2 py-1.5 text-right font-bold tabular-nums ${
                              row.beneficioNeto < 0 ? 'text-[#B91C1C]' : 'text-[#166534]'
                            }`}
                          >
                            {formatCurrency(row.beneficioNeto)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold">
                            {row.inversionTotal > 0 ? `${formatNumber(row.roiPct, 1)}%` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="bg-[#FAFBF7] border-t border-[#D4DFC1] px-3.5 py-2.5 text-[10px] leading-relaxed text-[#1E293B] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-extrabold text-[#114C20]">
                    {data.profitabilityAnalysis.summaryHeadline}
                  </h3>
                  {data.profitabilityAnalysis.hasMultipleFarmsWithData && (
                    <span className="text-[9.5px] font-bold text-[#166534] tabular-nums">
                      Utilidad: {formatCurrency(data.profitabilityAnalysis.winnerNetProfit)} (
                      {formatCurrency(data.profitabilityAnalysis.winnerNetProfitPerTarea)}/ta)
                    </span>
                  )}
                </div>
                <p className="text-[#334155] tabular-nums">
                  {data.profitabilityAnalysis.summaryDescription}
                </p>
                {data.profitabilityAnalysis.keyReasons.length > 0 && (
                  <ul className="space-y-0.5 text-[9.5px] text-[#334155] pt-0.5">
                    {data.profitabilityAnalysis.keyReasons.map((r, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="text-[#114C20] font-bold">•</span>
                        <span className="tabular-nums">{r}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {/* STRIP 7: ACTIVITIES & OPERATIONAL / SETTLEMENT SUMMARY */}
          {includeDetailTable && (
            <section className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
              <div className="sm:col-span-7 rounded-lg border border-[#CBD5E1] overflow-hidden">
                <div className="bg-[#114C20] text-white px-3 py-1.5 text-[10.5px] font-bold flex items-center justify-between">
                  <span>Desglose de Inversión por Actividad</span>
                  <span className="text-[9px] font-normal text-[#DCE6CA]">
                    {metrics.tablaActividades.length} rubros
                  </span>
                </div>
                <table className="w-full text-[9.5px] border-collapse">
                  <thead>
                    <tr className="bg-[#EBF2DE] text-[#114C20] border-b border-[#C6D4B0]">
                      <th className="text-left px-2.5 py-1.5 font-bold">Actividad</th>
                      <th className="text-right px-2 py-1.5 font-bold">Monto</th>
                      <th className="text-right px-2 py-1.5 font-bold">RD$/ta</th>
                      <th className="text-right px-2.5 py-1.5 font-bold">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {metrics.tablaActividades.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-2.5 py-3 text-center text-[#64748B]">
                          Sin actividades registradas en este filtro.
                        </td>
                      </tr>
                    ) : (
                      metrics.tablaActividades.map((row) => (
                        <tr key={row.actividad}>
                          <td className="px-2.5 py-1 font-medium text-[#1E293B]">
                            {row.actividad}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums">
                            {formatCurrency(row.monto)}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums text-[#475569]">
                            {formatCurrency(row.costoPorTareaActividad)}
                          </td>
                          <td className="px-2.5 py-1 text-right tabular-nums text-[#475569]">
                            {formatNumber(row.porcentaje, 1)}%
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#EBF2DE] border-t border-[#54AB2E] font-bold text-[#114C20]">
                      <td className="px-2.5 py-1.5">TOTAL</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {formatCurrency(metrics.inversionTotal)}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">
                        {formatCurrency(metrics.costoPorTarea)}
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">100%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="sm:col-span-5 rounded-lg border border-[#CBD5E1] overflow-hidden break-inside-avoid">
                <div className="bg-[#4E7428] text-white px-3 py-1.5 text-[10.5px] font-bold">
                  Producción, Gasoil y Liquidación
                </div>
                <table className="w-full text-[9.5px] border-collapse">
                  <tbody className="divide-y divide-[#E2E8F0]">
                    <tr>
                      <td className="px-2.5 py-1.5 text-[#475569]">Producción cosechada</td>
                      <td className="px-2.5 py-1.5 text-right font-bold tabular-nums">
                        {data.productionSummary.quintalesProducidos > 0
                          ? `${formatNumber(data.productionSummary.quintalesProducidos, 1)} qq (${formatNumber(
                              data.productionSummary.rendimientoQqPorTarea,
                              2
                            )} qq/ta)`
                          : 'Sin cosecha'}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-1.5 text-[#475569]">Saldo por cobrar factoría</td>
                      <td className="px-2.5 py-1.5 text-right font-semibold tabular-nums">
                        {formatCurrency(metrics.saldoPorCobrar)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-1.5 text-[#475569]">Consumo de gasoil</td>
                      <td className="px-2.5 py-1.5 text-right font-semibold tabular-nums">
                        {formatNumber(data.gasoilSummary.galonesTotales, 1)} gal ·{' '}
                        {formatCurrency(data.gasoilSummary.costoTotal)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-1.5 text-[#475569]">
                        Participación encargado ({formatNumber(metrics.liquidacion.porcentajeEncargado, 0)}%)
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-semibold tabular-nums">
                        {formatCurrency(metrics.liquidacion.gananciaBrutaEncargado)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-1.5 text-[#475569]">(-) Avances y descuentos</td>
                      <td className="px-2.5 py-1.5 text-right font-semibold tabular-nums">
                        -{formatCurrency(metrics.liquidacion.totalDescuentos)}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#E3F3DD] border-t border-[#8BAE5C] font-extrabold text-[#114C20]">
                      <td className="px-2.5 py-1.5">NETO A PAGAR ENCARGADO</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">
                        {formatCurrency(metrics.liquidacion.netoAPagar)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* SHEET FOOTER */}
      <footer className="border-t border-[#DCE6D0] bg-[#FAFBF7] px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-[#64748B]">
        <span>Control Integral de Finca Arrocera · Resumen Ejecutivo para Directivos</span>
        <span className="tabular-nums">Generado: {data.generatedAtLabel} · Estándar Ref. {formatCurrency(data.benchmarkPerTarea)}/ta</span>
      </footer>
    </article>
  );
};
