import React, { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Droplets,
  FileText,
  Layers,
  MapPin,
  Mic,
  Wheat,
} from 'lucide-react';
import {
  AgroDataset,
  DashboardFilters,
  ExpenseDrilldownFilter,
  GasoilDrilldownFilter,
  ProductionDrilldownFilter,
  SettlementDrilldownFilter,
} from '../types/agro';
import {
  DashboardMetrics,
  computeDashboardMetrics,
  filterByDashboard,
  formatCurrency,
  formatNumber,
  getFarmDisplayName,
} from '../utils/agroCalculations';
import {
  analyzeFarmProfitabilityComparison,
  buildPerFarmComparisonList,
} from '../utils/executiveReportAnalysis';
import { PdfReportType } from '../utils/pdfGenerator';

interface ConsolidatedSummaryViewProps {
  dataset: AgroDataset;
  filters: DashboardFilters;
  onFiltersChange: (next: DashboardFilters) => void;
  onOpenFarmTab: (farmId: string) => void;
  onOpenCategoryDrilldown?: (drilldown: ExpenseDrilldownFilter) => void;
  onOpenProductionDrilldown?: (drilldown: ProductionDrilldownFilter) => void;
  onOpenGasoilDrilldown?: (drilldown: GasoilDrilldownFilter) => void;
  onOpenSettlementDrilldown?: (drilldown: SettlementDrilldownFilter) => void;
  onOpenParcelsDrilldown?: (fincaId?: string) => void;
  onNavigateTab?: (tab: string) => void;
  onOpenPdf: (type: PdfReportType) => void;
  onOpenVoice: () => void;
  canWrite: boolean;
}

export const ConsolidatedSummaryView: React.FC<ConsolidatedSummaryViewProps> = ({
  dataset,
  filters,
  onFiltersChange,
  onOpenFarmTab,
  onOpenCategoryDrilldown,
  onOpenProductionDrilldown,
  onOpenGasoilDrilldown,
  onOpenSettlementDrilldown,
  onOpenParcelsDrilldown,
  onNavigateTab,
  onOpenPdf,
  onOpenVoice,
  canWrite,
}) => {
  const [netProfitModalTarget, setNetProfitModalTarget] = useState<{
    title: string;
    fincaId: string;
    metrics: DashboardMetrics;
  } | null>(null);

  const globalFilters: DashboardFilters = {
    ...filters,
    fincaId: 'all',
    campo: 'all',
    variedad: 'all',
  };

  const globalMetrics = computeDashboardMetrics(dataset, globalFilters);

  const perFarmRows = dataset.farms.map((farm) => {
    const m = computeDashboardMetrics(dataset, {
      ...globalFilters,
      fincaId: farm.id,
    });
    return {
      farm,
      metrics: m,
    };
  });

  const comparisonEntries = buildPerFarmComparisonList(dataset, globalFilters);
  const profitabilityAnalysis = analyzeFarmProfitabilityComparison(comparisonEntries);

  const filteredProd = filterByDashboard(dataset.production, globalFilters);
  const filteredGasoil = filterByDashboard(dataset.gasoil, globalFilters);
  const totalQuintales = filteredProd.reduce(
    (s, p) => s + (Number(p.quintalesProducidos) || 0),
    0
  );
  const totalAreaCosechada = filteredProd.reduce(
    (s, p) => s + (Number(p.areaCosechada) || 0),
    0
  );
  const rendimientoProm =
    totalAreaCosechada > 0 ? totalQuintales / totalAreaCosechada : 0;
  const totalGalones = filteredGasoil.reduce(
    (s, g) => s + (Number(g.galonesConsumidos) || 0),
    0
  );
  const totalCostoGasoil = filteredGasoil.reduce(
    (s, g) => s + (Number(g.costoTotal) || 0),
    0
  );
  const totalNetoEncargados = perFarmRows.reduce(
    (s, r) => s + r.metrics.liquidacion.netoAPagar,
    0
  );

  const uniqueEtapas = Array.from(
    new Set(dataset.farms.map((f) => f.etapaActual).filter(Boolean))
  );

  const openInvestmentDrilldown = (
    label: string,
    fincaId: string,
    amount: number,
    calculatedInterestAmount: number,
    excludeManualFinancing = false
  ) => {
    if (!onOpenCategoryDrilldown) {
      onNavigateTab?.('gastos');
      return;
    }
    onOpenCategoryDrilldown({
      label,
      categories: [],
      ...(excludeManualFinancing ? { excludeCategories: ['Financiamiento'] } : {}),
      fincaId,
      etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
      fechaInicio: globalFilters.fechaInicio || undefined,
      fechaFin: globalFilters.fechaFin || undefined,
      sourceChartAmount: amount,
      calculatedInterestAmount: excludeManualFinancing ? 0 : calculatedInterestAmount,
      fromDashboardTotal: true,
    });
  };

  const openProductionDrilldownFn = (
    label: string,
    fincaId: string,
    sourceAmount: number,
    onlyReceivable = false
  ) => {
    if (!onOpenProductionDrilldown) {
      onNavigateTab?.('produccion');
      return;
    }
    onOpenProductionDrilldown({
      label,
      fincaId,
      etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
      fechaInicio: globalFilters.fechaInicio || undefined,
      fechaFin: globalFilters.fechaFin || undefined,
      onlyReceivable,
      sourceAmount,
    });
  };

  const openGasoilDrilldownFn = (
    label: string,
    fincaId: string,
    sourceAmount: number
  ) => {
    if (!onOpenGasoilDrilldown) {
      onNavigateTab?.('gasoil');
      return;
    }
    onOpenGasoilDrilldown({
      label,
      fincaId,
      etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
      fechaInicio: globalFilters.fechaInicio || undefined,
      fechaFin: globalFilters.fechaFin || undefined,
      sourceAmount,
    });
  };

  const openSettlementDrilldownFn = (label: string, fincaId: string) => {
    if (!onOpenSettlementDrilldown) {
      onNavigateTab?.('liquidacion');
      return;
    }
    onOpenSettlementDrilldown({
      label,
      fincaId,
      tipo: 'all',
      etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
    });
  };

  const openParcelsFn = (fincaId = 'all') => {
    if (onOpenParcelsDrilldown) {
      onOpenParcelsDrilldown(fincaId);
    } else {
      onNavigateTab?.('parcelas');
    }
  };

  // Donut SVG geometry
  const donutSize = 152;
  const strokeWidth = 26;
  const radius = (donutSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const agroLength = (globalMetrics.agroquimicosPct / 100) * circumference;
  const otrosLength = Math.max(0, circumference - agroLength);

  const maxExpensePct = Math.max(
    50,
    ...globalMetrics.distribucionGastos.map(
      (d) => Math.ceil(d.porcentaje / 10) * 10
    )
  );
  const maxFarmInv = Math.max(
    1,
    ...perFarmRows.map((r) => r.metrics.inversionTotal)
  );

  const winnerRow = profitabilityAnalysis.winnerFarmId
    ? perFarmRows.find((r) => r.farm.id === profitabilityAnalysis.winnerFarmId)
    : undefined;
  const winnerIdx = winnerRow
    ? dataset.farms.findIndex((f) => f.id === winnerRow.farm.id)
    : -1;
  const winnerDisplayName = winnerRow
    ? getFarmDisplayName(winnerRow.farm, winnerIdx >= 0 ? winnerIdx : undefined)
    : '';

  const openAgroquimicosSlice = () => {
    if (!onOpenCategoryDrilldown) {
      onNavigateTab?.('gastos');
      return;
    }
    onOpenCategoryDrilldown({
      label: 'Agroquímicos e Insumos (Todas las fincas)',
      categories: ['Agroquímicos', 'Fertilizantes'],
      fincaId: 'all',
      etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
      fechaInicio: globalFilters.fechaInicio || undefined,
      fechaFin: globalFilters.fechaFin || undefined,
      sourceChartAmount: globalMetrics.agroquimicosTotal,
    });
  };

  const openOtrosSlice = () => {
    if (!onOpenCategoryDrilldown) {
      onNavigateTab?.('gastos');
      return;
    }
    onOpenCategoryDrilldown({
      label: 'Otros gastos (Todas las fincas)',
      categories: [],
      excludeCategories: ['Agroquímicos', 'Fertilizantes'],
      fincaId: 'all',
      etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
      fechaInicio: globalFilters.fechaInicio || undefined,
      fechaFin: globalFilters.fechaFin || undefined,
      sourceChartAmount: globalMetrics.otrosGastosTotal,
      calculatedInterestAmount: globalMetrics.financiamientoCalculadoTotal,
      fromDashboardTotal: true,
    });
  };

  return (
    <div className="space-y-4">
      {/* Consolidated Header & Period Filters */}
      <section className="bg-[#EBF2DE] border border-[#C6D4B0] rounded-lg px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#1F4E23] text-white flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#1F4E23] tracking-tight">
                Resumen General de Todas las Fincas
              </h2>
              <p className="text-xs text-[#475569]">
                Consolidado conjunto de{' '}
                <strong className="text-[#1F4E23]">
                  {dataset.farms.length}{' '}
                  {dataset.farms.length === 1 ? 'finca registrada' : 'fincas registradas'}
                </strong>{' '}
                · Toca cualquier cifra para ver los registros que la originan
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canWrite && (
              <button
                type="button"
                onClick={onOpenVoice}
                className="min-h-[38px] px-3 rounded-lg bg-[#4E7428] hover:bg-[#3F601E] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                Asistente Voz IA
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenPdf('comparacion_fincas')}
              className="min-h-[38px] px-3.5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              COMPARATIVO PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-2 border-t border-[#D3DFC1] items-end text-xs">
          <div>
            <label className="block text-[11px] font-bold text-[#334155] mb-1">
              Etapa:
            </label>
            <select
              value={filters.etapa}
              onChange={(e) =>
                onFiltersChange({ ...filters, etapa: e.target.value })
              }
              className="w-full h-9 px-2.5 bg-white border border-[#B8CCA0] rounded text-[#1E293B]"
            >
              <option value="all">Todas las etapas</option>
              {uniqueEtapas.map((et) => (
                <option key={et} value={et}>
                  {et}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#334155] mb-1">
              Desde:
            </label>
            <div className="relative">
              <Calendar className="w-3 h-3 text-[#64748B] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={filters.fechaInicio}
                onChange={(e) =>
                  onFiltersChange({ ...filters, fechaInicio: e.target.value })
                }
                className="w-full h-9 pl-6 pr-2 bg-white border border-[#B8CCA0] rounded text-[#1E293B]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#334155] mb-1">
              Hasta:
            </label>
            <input
              type="date"
              value={filters.fechaFin}
              onChange={(e) =>
                onFiltersChange({ ...filters, fechaFin: e.target.value })
              }
              className="w-full h-9 px-2.5 bg-white border border-[#B8CCA0] rounded text-[#1E293B]"
            />
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => onOpenPdf('resumen_general')}
              className="w-full h-9 px-3 rounded bg-white border border-[#4E7428] text-[#1F4E23] hover:bg-[#F7F9F2] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Resumen General PDF
            </button>
          </div>
        </div>
      </section>

      {/* 6 Consolidated KPI Cards (All clickable to origin records) */}
      <section className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        {[
          {
            label: 'Inversión conjunta',
            value: formatCurrency(globalMetrics.inversionTotal),
            sub: `En ${dataset.farms.length} fincas · Ver gastos →`,
            accent: false,
            onClick: () =>
              openInvestmentDrilldown(
                'Inversión conjunta (Todas las fincas)',
                'all',
                globalMetrics.inversionTotal,
                globalMetrics.financiamientoCalculadoTotal
              ),
          },
          {
            label: 'Recuperado total',
            value: formatCurrency(globalMetrics.dineroRecuperado),
            sub: `${formatNumber(globalMetrics.recuperacionPct, 1)}% · Ver cobros →`,
            accent: false,
            onClick: () =>
              openProductionDrilldownFn(
                'Dinero recuperado (Todas las fincas)',
                'all',
                globalMetrics.dineroRecuperado
              ),
          },
          {
            label: 'Beneficio bruto global',
            value: formatCurrency(globalMetrics.beneficioBruto),
            sub: 'Ver desglose →',
            accent: globalMetrics.beneficioBruto < 0,
            onClick: () =>
              setNetProfitModalTarget({
                title: 'Origen del Beneficio Global',
                fincaId: 'all',
                metrics: globalMetrics,
              }),
          },
          {
            label: 'Beneficio neto global',
            value: formatCurrency(globalMetrics.beneficioNeto),
            sub: 'Ver desglose →',
            accent: globalMetrics.beneficioNeto < 0,
            onClick: () =>
              setNetProfitModalTarget({
                title: 'Origen del Beneficio Neto Global',
                fincaId: 'all',
                metrics: globalMetrics,
              }),
          },
          {
            label: 'Costo promedio / tarea',
            value: formatCurrency(globalMetrics.costoPorTarea),
            sub: 'Ver inversión base →',
            accent: false,
            onClick: () =>
              openInvestmentDrilldown(
                'Base de Costo Promedio / Tarea',
                'all',
                globalMetrics.inversionTotal,
                globalMetrics.financiamientoCalculadoTotal
              ),
          },
          {
            label: 'Área total sembrada',
            value: `${formatNumber(globalMetrics.areaSembradaTareas, 2).replace(/\.00$/, '')} tareas`,
            sub: `${dataset.farms.length} fincas · Ver lotes →`,
            accent: false,
            onClick: () => openParcelsFn('all'),
          },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.onClick}
            title={`Ir al origen de datos de ${card.label}`}
            className="bg-[#F6F3E4] hover:bg-[#EFEAD4] border border-[#C6D4B0] hover:border-[#7EA45A] rounded-lg overflow-hidden shadow-2xs flex flex-col text-center transition-colors cursor-pointer group"
          >
            <div className="w-full bg-[#516E39] group-hover:bg-[#3F592A] text-white text-center py-1.5 px-2 text-xs font-bold tracking-tight transition-colors">
              {card.label}
            </div>
            <div className="w-full px-2.5 py-3 text-center flex-1 flex flex-col justify-center">
              <div
                className={`text-base sm:text-lg font-extrabold tabular-nums tracking-tight ${
                  card.accent ? 'text-red-700' : 'text-[#1E293B]'
                }`}
              >
                {card.value}
              </div>
              <div className="text-[10px] text-[#546559] group-hover:text-[#1F4E23] mt-0.5 truncate font-semibold">
                {card.sub}
              </div>
            </div>
          </button>
        ))}
      </section>

      {/* Comparative Table Across All Farms */}
      <section className="bg-white border border-[#D4DFC1] rounded-lg overflow-hidden">
        <div className="bg-[#234B1E] text-white px-4 py-2 text-sm font-bold flex items-center justify-between gap-2">
          <span>Resultado Consolidado y Comparativo por Finca</span>
          <span className="text-[11px] font-normal text-[#DCE6CA]">
            Toca cualquier monto para ver su origen
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#E2EBD2] text-[#1F4E23] border-b border-[#C6D4B0]">
                <th className="text-left px-3 py-2.5 font-bold">Finca / Etapa</th>
                <th className="text-left px-3 py-2.5 font-bold">Encargado</th>
                <th className="text-right px-3 py-2.5 font-bold">Área (ta)</th>
                <th className="text-right px-3 py-2.5 font-bold">Inversión total</th>
                <th className="text-right px-3 py-2.5 font-bold">Costo / tarea</th>
                <th className="text-right px-3 py-2.5 font-bold">Ingreso bruto</th>
                <th className="text-right px-3 py-2.5 font-bold">Recuperado</th>
                <th className="text-right px-3 py-2.5 font-bold">Beneficio neto</th>
                <th className="text-right px-3 py-2.5 font-bold">Neto encargado</th>
                <th className="text-center px-3 py-2.5 font-bold">Pestaña</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {perFarmRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-4 py-8 text-center text-[#64748B]"
                  >
                    No hay fincas registradas todavía.
                  </td>
                </tr>
              ) : (
                perFarmRows.map(({ farm, metrics: m }, idx) => {
                  const farmDisplay = getFarmDisplayName(farm, idx);
                  const isWinner =
                    profitabilityAnalysis.hasMultipleFarmsWithData &&
                    profitabilityAnalysis.winnerFarmId === farm.id;
                  return (
                    <tr
                      key={farm.id}
                      className={isWinner ? 'bg-[#F2F9EC] hover:bg-[#E7F3DC]' : 'hover:bg-[#F9FAF5]'}
                    >
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenFarmTab(farm.id)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="font-bold text-[#1F4E23] group-hover:underline flex items-center gap-1.5 flex-wrap">
                            <MapPin className="w-3.5 h-3.5 text-[#4E7428] shrink-0" />
                            <span>{farmDisplay}</span>
                            {isWinner && (
                              <span className="text-[10px] font-extrabold text-[#166534] uppercase tracking-wide">
                                · Más rentable
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {farm.etapaActual || 'Sin etapa'}
                            {farm.variedades.length > 0
                              ? ` · ${farm.variedades.join(', ')}`
                              : ''}
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-[#334155]">
                        {farm.encargado || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium">
                        <button
                          type="button"
                          onClick={() => openParcelsFn(farm.id)}
                          title={`Ver lotes de ${farmDisplay}`}
                          className="hover:underline hover:text-[#1F4E23] cursor-pointer"
                        >
                          {formatNumber(m.areaSembradaTareas, 2).replace(/\.00$/, '')}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-bold text-[#1E293B]">
                        <button
                          type="button"
                          onClick={() =>
                            openInvestmentDrilldown(
                              `Inversión · ${farmDisplay}`,
                              farm.id,
                              m.inversionTotal,
                              m.financiamientoCalculadoTotal
                            )
                          }
                          title={`Ver gastos que suman la inversión de ${farmDisplay}`}
                          className="hover:underline text-[#1F4E23] cursor-pointer"
                        >
                          {formatCurrency(m.inversionTotal)}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#475569]">
                        <button
                          type="button"
                          onClick={() =>
                            openInvestmentDrilldown(
                              `Costo / tarea · ${farmDisplay}`,
                              farm.id,
                              m.inversionTotal,
                              m.financiamientoCalculadoTotal
                            )
                          }
                          title={`Ver gastos de ${farmDisplay}`}
                          className="hover:underline hover:text-[#1F4E23] cursor-pointer"
                        >
                          {formatCurrency(m.costoPorTarea)}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#334155]">
                        <button
                          type="button"
                          onClick={() =>
                            openProductionDrilldownFn(
                              `Ingreso bruto · ${farmDisplay}`,
                              farm.id,
                              m.ingresoBruto
                            )
                          }
                          title={`Ver cosechas y entregas de ${farmDisplay}`}
                          className="hover:underline hover:text-[#0E56A3] cursor-pointer"
                        >
                          {formatCurrency(m.ingresoBruto)}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-[#1F4E23]">
                        <button
                          type="button"
                          onClick={() =>
                            openProductionDrilldownFn(
                              `Dinero recuperado · ${farmDisplay}`,
                              farm.id,
                              m.dineroRecuperado
                            )
                          }
                          title={`Ver cobros en factoría de ${farmDisplay}`}
                          className="hover:underline cursor-pointer"
                        >
                          {formatCurrency(m.dineroRecuperado)}
                        </button>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right tabular-nums font-bold ${
                          m.beneficioNeto < 0 ? 'text-red-700' : 'text-emerald-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setNetProfitModalTarget({
                              title: `Origen de Utilidad · ${farmDisplay}`,
                              fincaId: farm.id,
                              metrics: m,
                            })
                          }
                          title={`Ver desglose de utilidad de ${farmDisplay}`}
                          className="hover:underline cursor-pointer"
                        >
                          {formatCurrency(m.beneficioNeto)}
                        </button>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right tabular-nums font-semibold ${
                          m.liquidacion.netoAPagar < 0
                            ? 'text-red-700'
                            : 'text-[#1E293B]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            openSettlementDrilldownFn(
                              `Liquidación · ${farmDisplay}`,
                              farm.id
                            )
                          }
                          title={`Ver liquidación y adelantos de ${farmDisplay}`}
                          className="hover:underline cursor-pointer"
                        >
                          {formatCurrency(m.liquidacion.netoAPagar)}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => onOpenFarmTab(farm.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE8C6] border border-[#B8CCA0] text-[#1F4E23] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          Abrir
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {perFarmRows.length > 0 && (
              <tfoot>
                <tr className="bg-[#EBF2DE] border-t-2 border-[#4E7428] font-extrabold text-[#1E293B]">
                  <td colSpan={2} className="px-3 py-2.5">
                    TOTAL CONJUNTO ({perFarmRows.length}{' '}
                    {perFarmRows.length === 1 ? 'finca' : 'fincas'})
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() => openParcelsFn('all')}
                      className="hover:underline cursor-pointer"
                    >
                      {formatNumber(globalMetrics.areaSembradaTareas, 2).replace(
                        /\.00$/,
                        ''
                      )}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        openInvestmentDrilldown(
                          'Inversión conjunta (Todas las fincas)',
                          'all',
                          globalMetrics.inversionTotal,
                          globalMetrics.financiamientoCalculadoTotal
                        )
                      }
                      className="hover:underline text-[#1F4E23] cursor-pointer"
                    >
                      {formatCurrency(globalMetrics.inversionTotal)}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        openInvestmentDrilldown(
                          'Base de Costo Promedio / Tarea',
                          'all',
                          globalMetrics.inversionTotal,
                          globalMetrics.financiamientoCalculadoTotal
                        )
                      }
                      className="hover:underline cursor-pointer"
                    >
                      {formatCurrency(globalMetrics.costoPorTarea)}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        openProductionDrilldownFn(
                          'Ingreso bruto (Todas las fincas)',
                          'all',
                          globalMetrics.ingresoBruto
                        )
                      }
                      className="hover:underline cursor-pointer"
                    >
                      {formatCurrency(globalMetrics.ingresoBruto)}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#1F4E23]">
                    <button
                      type="button"
                      onClick={() =>
                        openProductionDrilldownFn(
                          'Dinero recuperado (Todas las fincas)',
                          'all',
                          globalMetrics.dineroRecuperado
                        )
                      }
                      className="hover:underline cursor-pointer"
                    >
                      {formatCurrency(globalMetrics.dineroRecuperado)}
                    </button>
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right tabular-nums ${
                      globalMetrics.beneficioNeto < 0
                        ? 'text-red-800'
                        : 'text-emerald-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setNetProfitModalTarget({
                          title: 'Origen del Beneficio Neto Global',
                          fincaId: 'all',
                          metrics: globalMetrics,
                        })
                      }
                      className="hover:underline cursor-pointer"
                    >
                      {formatCurrency(globalMetrics.beneficioNeto)}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() =>
                        openSettlementDrilldownFn(
                          'Liquidación conjunta de encargados',
                          'all'
                        )
                      }
                      className="hover:underline cursor-pointer"
                    >
                      {formatCurrency(totalNetoEncargados)}
                    </button>
                  </td>
                  <td className="px-3 py-2.5" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {/* Comparative Profitability Diagnostic: Most Profitable Farm & Why */}
      {dataset.farms.length > 0 && (
        <section className="bg-white border border-[#B8CCA0] rounded-lg overflow-hidden shadow-2xs">
          <div className="bg-[#F2F7EA] border-b border-[#C6D4B0] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#114C20]">
                Comparativo de Rentabilidad · {profitabilityAnalysis.summaryHeadline}
              </h3>
              <p className="text-[11px] text-[#475569]">
                Evaluación integral de utilidad neta, costo por tarea, rendimiento físico y eficiencia operativa entre fincas
              </p>
            </div>
            <span className="text-[11px] font-extrabold text-[#166534] tabular-nums">
              {profitabilityAnalysis.winnerBadge}
            </span>
          </div>

          <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-8 space-y-2.5">
              <p className="text-xs sm:text-[13px] leading-relaxed text-[#1E293B] tabular-nums">
                {profitabilityAnalysis.summaryDescription}
              </p>

              {profitabilityAnalysis.keyReasons.length > 0 && (
                <div className="pt-2 border-t border-[#E6EEDF]">
                  <div className="text-[11px] font-bold text-[#114C20] mb-1.5">
                    ¿Por qué obtuvo el mejor desempeño?
                  </div>
                  <ul className="space-y-1 text-xs text-[#334155]">
                    {profitabilityAnalysis.keyReasons.map((reason, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-[#114C20] font-bold">•</span>
                        <span className="tabular-nums">{reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {profitabilityAnalysis.winnerFarmId && winnerRow && (
              <div className="lg:col-span-4 bg-[#F6F9F1] border border-[#C6D4B0] rounded-lg p-3 space-y-2 text-xs">
                <div className="text-[11px] font-bold text-[#4E7428] uppercase tracking-wide">
                  Indicadores de la Finca Líder
                </div>
                <div className="grid grid-cols-2 gap-2 tabular-nums">
                  <button
                    type="button"
                    onClick={() =>
                      setNetProfitModalTarget({
                        title: `Origen de Utilidad · ${winnerDisplayName}`,
                        fincaId: winnerRow.farm.id,
                        metrics: winnerRow.metrics,
                      })
                    }
                    className="text-left p-1.5 rounded hover:bg-[#EBF2DE] transition-colors cursor-pointer"
                  >
                    <div className="text-[10px] text-[#64748B]">Utilidad Neta</div>
                    <div
                      className={`font-extrabold text-sm underline decoration-[#C6D4B0] ${
                        profitabilityAnalysis.winnerNetProfit < 0
                          ? 'text-red-700'
                          : 'text-[#166534]'
                      }`}
                    >
                      {formatCurrency(profitabilityAnalysis.winnerNetProfit)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setNetProfitModalTarget({
                        title: `Origen de Utilidad · ${winnerDisplayName}`,
                        fincaId: winnerRow.farm.id,
                        metrics: winnerRow.metrics,
                      })
                    }
                    className="text-left p-1.5 rounded hover:bg-[#EBF2DE] transition-colors cursor-pointer"
                  >
                    <div className="text-[10px] text-[#64748B]">Margen / Tarea</div>
                    <div className="font-extrabold text-sm text-[#0F2417] underline decoration-[#C6D4B0]">
                      {formatCurrency(profitabilityAnalysis.winnerNetProfitPerTarea)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openInvestmentDrilldown(
                        `Gastos · ${winnerDisplayName}`,
                        winnerRow.farm.id,
                        winnerRow.metrics.inversionTotal,
                        winnerRow.metrics.financiamientoCalculadoTotal
                      )
                    }
                    className="text-left p-1.5 rounded hover:bg-[#EBF2DE] transition-colors cursor-pointer"
                  >
                    <div className="text-[10px] text-[#64748B]">Costo / Tarea</div>
                    <div className="font-bold text-[#1E293B] underline decoration-[#C6D4B0]">
                      {formatCurrency(profitabilityAnalysis.winnerCostPerTarea)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openProductionDrilldownFn(
                        `Producción y Rendimiento · ${winnerDisplayName}`,
                        winnerRow.farm.id,
                        winnerRow.metrics.ingresoBruto
                      )
                    }
                    className="text-left p-1.5 rounded hover:bg-[#EBF2DE] transition-colors cursor-pointer"
                  >
                    <div className="text-[10px] text-[#64748B]">Rendimiento / ROI</div>
                    <div className="font-bold text-[#1E293B] underline decoration-[#C6D4B0]">
                      {profitabilityAnalysis.winnerYieldQqPerTarea > 0
                        ? `${formatNumber(profitabilityAnalysis.winnerYieldQqPerTarea, 2)} qq/ta`
                        : `${formatNumber(profitabilityAnalysis.winnerRoiPct, 1)}% ROI`}
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Consolidated Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* 1. Inversión por Finca */}
        <div className="lg:col-span-4 bg-white border border-[#D4DFC1] rounded-lg overflow-hidden flex flex-col">
          <div className="bg-[#234B1E] text-white px-3.5 py-2 text-sm font-bold flex items-center justify-between gap-2">
            <span>Inversión por finca</span>
            <span className="text-[10px] font-normal text-[#DCE6CA]">
              Clic para ver gastos
            </span>
          </div>
          <div className="p-3.5 flex-1 flex flex-col justify-center space-y-2.5">
            {perFarmRows.length === 0 ? (
              <p className="text-xs text-[#64748B] text-center py-6">
                Sin fincas registradas.
              </p>
            ) : (
              perFarmRows.map(({ farm, metrics: m }, idx) => {
                const farmDisplay = getFarmDisplayName(farm, idx);
                const widthPct =
                  maxFarmInv > 0 ? (m.inversionTotal / maxFarmInv) * 100 : 0;
                const sharePct =
                  globalMetrics.inversionTotal > 0
                    ? (m.inversionTotal / globalMetrics.inversionTotal) * 100
                    : 0;
                return (
                  <div key={farm.id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenFarmTab(farm.id)}
                        className="font-bold text-[#1F4E23] hover:underline truncate cursor-pointer"
                      >
                        {farmDisplay}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openInvestmentDrilldown(
                            `Inversión · ${farmDisplay}`,
                            farm.id,
                            m.inversionTotal,
                            m.financiamientoCalculadoTotal
                          )
                        }
                        title={`Ver gastos de ${farmDisplay}`}
                        className="tabular-nums font-semibold text-[#1E293B] hover:text-[#1F4E23] hover:underline cursor-pointer"
                      >
                        {formatCurrency(m.inversionTotal)} ({formatNumber(sharePct, 1)}%)
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openInvestmentDrilldown(
                          `Inversión · ${farmDisplay}`,
                          farm.id,
                          m.inversionTotal,
                          m.financiamientoCalculadoTotal
                        )
                      }
                      title={`Ver gastos de ${farmDisplay}`}
                      className="w-full h-3.5 bg-[#F1F5EC] border border-[#D4DFC1] hover:border-[#4E7428] rounded-xs overflow-hidden block cursor-pointer"
                    >
                      <div
                        className="h-full bg-[#4E7428] hover:bg-[#5C8230] transition-all duration-300"
                        style={{ width: `${Math.max(widthPct, m.inversionTotal > 0 ? 3 : 0)}%` }}
                      />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 2. Distribución global de gastos */}
        <div className="lg:col-span-4 bg-white border border-[#D4DFC1] rounded-lg overflow-hidden flex flex-col">
          <div className="bg-[#234B1E] text-white px-3.5 py-2 text-sm font-bold flex items-center justify-between gap-2">
            <span>Distribución global de gastos</span>
            <span className="text-[10px] font-normal text-[#DCE6CA]">
              Clic para ver datos
            </span>
          </div>
          <div className="p-3.5 flex-1 flex flex-col justify-center">
            {globalMetrics.distribucionGastos.length === 0 ? (
              <p className="text-xs text-[#64748B] text-center py-6">
                Sin gastos registrados.
              </p>
            ) : (
              <div className="space-y-1">
                {globalMetrics.distribucionGastos.slice(0, 8).map((item) => {
                  const barWidth = Math.min(
                    100,
                    (item.porcentaje / maxExpensePct) * 100
                  );
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        if (item.label === 'Adelanto encargado') {
                          if (onOpenSettlementDrilldown) {
                            onOpenSettlementDrilldown({
                              label: 'Adelantos al encargado (Todas las fincas)',
                              fincaId: 'all',
                              tipo: 'avance',
                              etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
                            });
                          } else {
                            onNavigateTab?.('liquidacion');
                          }
                          return;
                        }
                        if (
                          item.label === 'Financiamiento' &&
                          globalMetrics.financiamientoManualTotal === 0 &&
                          globalMetrics.financiamientoCalculadoTotal > 0
                        ) {
                          onNavigateTab?.('financiamiento');
                          return;
                        }
                        onOpenCategoryDrilldown?.({
                          label: item.label,
                          categories: [item.label],
                          fincaId: 'all',
                          etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
                          fechaInicio: globalFilters.fechaInicio || undefined,
                          fechaFin: globalFilters.fechaFin || undefined,
                          sourceChartAmount: item.monto,
                        });
                      }}
                      title={`Ver registros de ${item.label} (${formatCurrency(item.monto)})`}
                      className="w-full grid grid-cols-12 items-center gap-2 text-xs px-1 py-1 rounded hover:bg-[#F2F6EA] transition-colors cursor-pointer"
                    >
                      <div
                        className="col-span-5 text-right text-[#334155] font-medium truncate"
                        title={item.label}
                      >
                        {item.label}
                      </div>
                      <div className="col-span-7 flex items-center gap-2">
                        <div className="flex-1 h-3.5 bg-[#F1F5EC] border-l border-[#CBD5E1] overflow-hidden">
                          <div
                            className="h-full bg-[#5C8230]"
                            style={{ width: `${Math.max(barWidth, 2)}%` }}
                          />
                        </div>
                        <span className="w-12 text-right font-semibold text-[#1E293B] tabular-nums text-[11px]">
                          {formatNumber(item.porcentaje, 1)}%
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 3. Composición global de la inversión */}
        <div className="lg:col-span-4 bg-white border border-[#D4DFC1] rounded-lg overflow-hidden flex flex-col">
          <div className="bg-[#234B1E] text-white px-3.5 py-2 text-sm font-bold flex items-center justify-between gap-2">
            <span>Composición global de la inversión</span>
            <span className="text-[10px] font-normal text-[#DCE6CA]">
              Clic para ver datos
            </span>
          </div>
          <div className="p-4 flex-1 flex flex-col sm:flex-row items-center justify-center gap-4">
            <div className="relative w-[152px] h-[152px] shrink-0">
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
                  strokeWidth={strokeWidth}
                />
                {globalMetrics.inversionTotal > 0 && (
                  <>
                    <circle
                      cx={donutSize / 2}
                      cy={donutSize / 2}
                      r={radius}
                      fill="transparent"
                      stroke="#3E5C26"
                      strokeWidth={strokeWidth}
                      strokeDasharray={`${agroLength} ${circumference}`}
                      strokeDashoffset={0}
                      onClick={openAgroquimicosSlice}
                      className="cursor-pointer hover:opacity-80 transition-opacity"
                    >
                      <title>{`Ver registros de Agroquímicos e Insumos (${formatCurrency(globalMetrics.agroquimicosTotal)})`}</title>
                    </circle>
                    <circle
                      cx={donutSize / 2}
                      cy={donutSize / 2}
                      r={radius}
                      fill="transparent"
                      stroke="#A9C478"
                      strokeWidth={strokeWidth}
                      strokeDasharray={`${otrosLength} ${circumference}`}
                      strokeDashoffset={-agroLength}
                      onClick={openOtrosSlice}
                      className="cursor-pointer hover:opacity-80 transition-opacity"
                    >
                      <title>{`Ver registros de Otros gastos (${formatCurrency(globalMetrics.otrosGastosTotal)})`}</title>
                    </circle>
                  </>
                )}
              </svg>
              <button
                type="button"
                onClick={() =>
                  openInvestmentDrilldown(
                    'Inversión conjunta (Todas las fincas)',
                    'all',
                    globalMetrics.inversionTotal,
                    globalMetrics.financiamientoCalculadoTotal
                  )
                }
                title="Ver todos los gastos de la inversión conjunta"
                className="absolute inset-0 m-auto w-[92px] h-[92px] rounded-full flex flex-col items-center justify-center text-center px-2 hover:bg-[#F4F8EC]/80 transition-colors cursor-pointer"
              >
                <span className="text-xs font-extrabold text-[#1E293B] tabular-nums leading-tight">
                  {formatCurrency(globalMetrics.inversionTotal)}
                </span>
                <span className="text-[11px] font-bold text-[#1F4E23] underline">
                  Conjunto
                </span>
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <button
                type="button"
                onClick={openAgroquimicosSlice}
                className="w-full flex items-start gap-2 text-left p-1.5 rounded-lg hover:bg-[#F2F6EA] transition-colors cursor-pointer"
              >
                <span className="w-3.5 h-3.5 rounded-xs bg-[#3E5C26] mt-0.5 shrink-0" />
                <div>
                  <div className="font-bold text-[#1E293B] hover:text-[#1F4E23]">
                    Agroquímicos e Insumos
                  </div>
                  <div className="text-[#475569] tabular-nums">
                    {formatNumber(globalMetrics.agroquimicosPct)}% (
                    {formatCurrency(globalMetrics.agroquimicosTotal)})
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={openOtrosSlice}
                className="w-full flex items-start gap-2 text-left p-1.5 rounded-lg hover:bg-[#F2F6EA] transition-colors cursor-pointer"
              >
                <span className="w-3.5 h-3.5 rounded-xs bg-[#A9C478] mt-0.5 shrink-0" />
                <div>
                  <div className="font-bold text-[#1E293B] hover:text-[#1F4E23]">
                    Otros gastos
                  </div>
                  <div className="text-[#475569] tabular-nums">
                    {formatNumber(globalMetrics.otrosGastosPct)}% (
                    {formatCurrency(globalMetrics.otrosGastosTotal)})
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Operational Totals: Production & Gasoil across all farms (All clickable) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <button
          type="button"
          onClick={() =>
            openProductionDrilldownFn(
              'Producción total conjunta',
              'all',
              globalMetrics.ingresoBruto
            )
          }
          title="Ver todos los registros de producción y cosechas"
          className="text-left bg-white hover:bg-[#F7FAF2] border border-[#D4DFC1] hover:border-[#8BAE5C] rounded-lg p-3.5 flex items-center gap-3 cursor-pointer transition-colors"
        >
          <div className="w-9 h-9 rounded-lg bg-[#EBF2DE] text-[#1F4E23] flex items-center justify-center shrink-0">
            <Wheat className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-[#64748B] font-semibold">
              Producción total conjunta
            </div>
            <div className="text-base font-extrabold text-[#1F4E23] tabular-nums">
              {formatNumber(totalQuintales, 1)} qq
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            openProductionDrilldownFn(
              'Rendimiento promedio global',
              'all',
              globalMetrics.ingresoBruto
            )
          }
          title="Ver cosechas y áreas cosechadas que producen el rendimiento"
          className="text-left bg-white hover:bg-[#F7FAF2] border border-[#D4DFC1] hover:border-[#8BAE5C] rounded-lg p-3.5 flex items-center gap-3 cursor-pointer transition-colors"
        >
          <div className="w-9 h-9 rounded-lg bg-[#EBF2DE] text-[#1F4E23] flex items-center justify-center shrink-0">
            <Wheat className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-[#64748B] font-semibold">
              Rendimiento promedio global
            </div>
            <div className="text-base font-extrabold text-[#1F4E23] tabular-nums">
              {formatNumber(rendimientoProm, 2)} qq/ta
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            openGasoilDrilldownFn(
              'Gasoil total consumido (Todas las fincas)',
              'all',
              totalCostoGasoil
            )
          }
          title="Ver todos los registros de consumo de gasoil"
          className="text-left bg-white hover:bg-[#F7FAF2] border border-[#D4DFC1] hover:border-[#8BAE5C] rounded-lg p-3.5 flex items-center gap-3 cursor-pointer transition-colors"
        >
          <div className="w-9 h-9 rounded-lg bg-[#EBF2DE] text-[#1F4E23] flex items-center justify-center shrink-0">
            <Droplets className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-[#64748B] font-semibold">
              Gasoil total consumido
            </div>
            <div className="text-base font-extrabold text-[#1F4E23] tabular-nums">
              {formatNumber(totalGalones, 1)} gal · {formatCurrency(totalCostoGasoil)}
            </div>
          </div>
        </button>

        <div className="bg-[#D4DFBD] border border-[#9EB57C] rounded-lg p-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              openProductionDrilldownFn(
                'Saldo por cobrar en factorías',
                'all',
                globalMetrics.saldoPorCobrar,
                true
              )
            }
            title="Ver entregas en factoría con saldo pendiente por cobrar"
            className="text-left hover:underline cursor-pointer"
          >
            <div className="text-[11px] text-[#1F4E23] font-bold">
              Por cobrar en factorías
            </div>
            <div className="text-base font-extrabold text-[#1E293B] tabular-nums">
              {formatCurrency(globalMetrics.saldoPorCobrar)}
            </div>
          </button>
          <button
            type="button"
            onClick={() =>
              openSettlementDrilldownFn(
                'Liquidación conjunta de encargados',
                'all'
              )
            }
            title="Ver liquidaciones de encargados"
            className="text-[11px] font-bold text-[#1F4E23] hover:underline tabular-nums cursor-pointer text-right"
          >
            {formatCurrency(totalNetoEncargados)} a encargados →
          </button>
        </div>
      </section>

      {/* Net Profit Origin Breakdown Modal (Global or Selected Farm) */}
      {netProfitModalTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setNetProfitModalTarget(null)}
        >
          <div
            className="bg-white border border-[#C6D4B0] rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div>
                <h3 className="text-base font-extrabold text-[#114C20]">
                  {netProfitModalTarget.title}
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Toca cualquier componente para ir directo a los registros que lo originan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNetProfitModalTarget(null)}
                className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] text-[#475569] font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cerrar
              </button>
            </div>

            <div className="divide-y divide-[#E2E8F0] border border-[#DCE6D0] rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  const target = netProfitModalTarget;
                  setNetProfitModalTarget(null);
                  openProductionDrilldownFn(
                    'Ingreso Bruto de Cosechas',
                    target.fincaId,
                    target.metrics.ingresoBruto
                  );
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[#FAFBF7] hover:bg-[#E1EEF9] transition-colors text-left cursor-pointer"
              >
                <div>
                  <div className="font-bold text-[#0F172A]">
                    (+) Ingreso bruto de cosechas
                  </div>
                  <div className="text-[11px] text-[#1868B8] font-semibold">
                    Ver entregas y producción →
                  </div>
                </div>
                <span className="font-extrabold text-sm text-[#0F172A] tabular-nums">
                  {formatCurrency(netProfitModalTarget.metrics.ingresoBruto)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = netProfitModalTarget;
                  setNetProfitModalTarget(null);
                  openInvestmentDrilldown(
                    'Costos Operativos Directos',
                    target.fincaId,
                    target.metrics.costosOperativosDirectos,
                    0,
                    true
                  );
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white hover:bg-[#E3F3DD] transition-colors text-left cursor-pointer"
              >
                <div>
                  <div className="font-bold text-[#0F172A]">
                    (-) Costos operativos directos
                  </div>
                  <div className="text-[11px] text-[#114C20] font-semibold">
                    Ver gastos operativos →
                  </div>
                </div>
                <span className="font-extrabold text-sm text-red-700 tabular-nums">
                  -{formatCurrency(netProfitModalTarget.metrics.costosOperativosDirectos)}
                </span>
              </button>

              <div className="px-3.5 py-2 bg-[#F8FAFC] flex items-center justify-between text-[11px] font-bold text-[#475569]">
                <span>(=) Beneficio bruto</span>
                <span className="tabular-nums text-[#0F172A]">
                  {formatCurrency(netProfitModalTarget.metrics.beneficioBruto)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  const target = netProfitModalTarget;
                  setNetProfitModalTarget(null);
                  if (
                    target.metrics.financiamientoManualTotal > 0 &&
                    target.metrics.financiamientoCalculadoTotal === 0 &&
                    onOpenCategoryDrilldown
                  ) {
                    onOpenCategoryDrilldown({
                      label: 'Financiamiento',
                      categories: ['Financiamiento'],
                      fincaId: target.fincaId,
                      etapa: globalFilters.etapa !== 'all' ? globalFilters.etapa : undefined,
                      fechaInicio: globalFilters.fechaInicio || undefined,
                      fechaFin: globalFilters.fechaFin || undefined,
                      sourceChartAmount: target.metrics.financiamientoManualTotal,
                    });
                  } else {
                    onNavigateTab?.('financiamiento');
                  }
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white hover:bg-[#E3F3DD] transition-colors text-left cursor-pointer"
              >
                <div>
                  <div className="font-bold text-[#0F172A]">
                    (-) Financiamiento e intereses
                  </div>
                  <div className="text-[11px] text-[#114C20] font-semibold">
                    Ver detalle de intereses →
                  </div>
                </div>
                <span className="font-extrabold text-sm text-red-700 tabular-nums">
                  -{formatCurrency(netProfitModalTarget.metrics.financiamientoTotal)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = netProfitModalTarget;
                  setNetProfitModalTarget(null);
                  openSettlementDrilldownFn(
                    'Participación y Liquidación de Encargados',
                    target.fincaId
                  );
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white hover:bg-[#E3F3DD] transition-colors text-left cursor-pointer"
              >
                <div>
                  <div className="font-bold text-[#0F172A]">
                    (-) Participación bruta encargados ({formatNumber(netProfitModalTarget.metrics.liquidacion.porcentajeEncargado)}%)
                  </div>
                  <div className="text-[11px] text-[#114C20] font-semibold">
                    Ver liquidación del encargado →
                  </div>
                </div>
                <span className="font-extrabold text-sm text-red-700 tabular-nums">
                  -{formatCurrency(netProfitModalTarget.metrics.liquidacion.gananciaBrutaEncargado)}
                </span>
              </button>

              <div className="px-3.5 py-3 flex items-center justify-between bg-[#FCF0D2] font-extrabold text-sm">
                <span className="text-[#2D2411]">(=) Beneficio Neto</span>
                <span
                  className={`tabular-nums ${
                    netProfitModalTarget.metrics.beneficioNeto < 0
                      ? 'text-red-800'
                      : 'text-[#114C20]'
                  }`}
                >
                  {formatCurrency(netProfitModalTarget.metrics.beneficioNeto)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
