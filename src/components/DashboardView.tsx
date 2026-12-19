import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Calendar,
  Camera,
  ChevronRight,
  ClipboardList,
  ClipboardPlus,
  CloudCheck,
  CloudRain,
  FileText,
  MapPin,
  Mic,
  PieChart as PieChartIcon,
  Plus,
  Sprout,
  Sun,
} from 'lucide-react';
import {
  AgroDataset,
  DashboardFilters,
  ExpenseDrilldownFilter,
  FarmWeatherReport,
  GasoilDrilldownFilter,
  ProductionDrilldownFilter,
  SettlementDrilldownFilter,
} from '../types/agro';
import {
  calculateCropAgeDays,
  computeDashboardMetrics,
  filterByDashboard,
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
  resolveFarmHarvestSummary,
} from '../utils/agroCalculations';
import { PdfReportType } from '../utils/pdfGenerator';
import ricePaddyBanner from '../assets/images/rice_paddy_banner_1795657793243.jpg';

interface DashboardViewProps {
  dataset: AgroDataset;
  filters: DashboardFilters;
  onFiltersChange: (next: DashboardFilters) => void;
  onSelectFarmWorkspace?: (fincaId: string) => void;
  onOpenConsolidated?: () => void;
  onOpenRegisterField?: () => void;
  onOpenVoice: () => void;
  onOpenVoiceFarm: () => void;
  onOpenCamera: () => void;
  onOpenManual: () => void;
  onNavigateTab: (tab: string) => void;
  onOpenCategoryDrilldown?: (drilldown: ExpenseDrilldownFilter) => void;
  onOpenProductionDrilldown?: (drilldown: ProductionDrilldownFilter) => void;
  onOpenGasoilDrilldown?: (drilldown: GasoilDrilldownFilter) => void;
  onOpenSettlementDrilldown?: (drilldown: SettlementDrilldownFilter) => void;
  onOpenParcelsDrilldown?: () => void;
  onOpenPdf: (type: PdfReportType) => void;
  weatherReports?: FarmWeatherReport[];
  unreadWeatherCount?: number;
  onOpenWeather?: () => void;
  canWrite: boolean;
  isAdmin: boolean;
}

const CHART_PALETTE = [
  '#54B22C',
  '#0E7AE6',
  '#FA8C00',
  '#8B5CF6',
  '#14B8A6',
  '#D946EF',
  '#E11D48',
  '#64748B',
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  dataset,
  filters,
  onFiltersChange,
  onSelectFarmWorkspace,
  onOpenConsolidated,
  onOpenRegisterField,
  onOpenVoice,
  onOpenVoiceFarm,
  onOpenCamera,
  onOpenManual,
  onNavigateTab,
  onOpenCategoryDrilldown,
  onOpenProductionDrilldown,
  onOpenSettlementDrilldown,
  onOpenParcelsDrilldown,
  onOpenPdf,
  weatherReports = [],
  unreadWeatherCount = 0,
  onOpenWeather,
  canWrite,
  isAdmin,
}) => {
  const [showNetProfitModal, setShowNetProfitModal] = useState(false);
  const metrics = computeDashboardMetrics(dataset, filters);

  const selectedFarmObj =
    filters.fincaId !== 'all'
      ? dataset.farms.find((f) => f.id === filters.fincaId)
      : metrics.selectedFarm;

  // Show up to 7 individual category bars before grouping remaining ones into "Otros"
  const { categoryBreakdown, otherCategoryNames } = useMemo(() => {
    const items = metrics.distribucionGastos;
    if (items.length <= 8) {
      return { categoryBreakdown: items, otherCategoryNames: [] as string[] };
    }
    const topItems = items.slice(0, 7);
    const rest = items.slice(7);
    const restMonto = rest.reduce((s, i) => s + i.monto, 0);
    const restPct = rest.reduce((s, i) => s + i.porcentaje, 0);
    return {
      categoryBreakdown: [
        ...topItems,
        {
          label: 'Otros',
          monto: restMonto,
          porcentaje: restPct,
        },
      ],
      otherCategoryNames: rest.map((r) => r.label),
    };
  }, [metrics.distribucionGastos]);

  const handleCategoryChartClick = (label: string, monto: number) => {
    if (label === 'Adelanto encargado') {
      if (onOpenSettlementDrilldown) {
        onOpenSettlementDrilldown({
          label: 'Adelantos al encargado',
          fincaId: filters.fincaId || 'all',
          tipo: 'avance',
          etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
        });
      } else {
        onNavigateTab('liquidacion');
      }
      return;
    }
    if (
      label === 'Financiamiento' &&
      metrics.financiamientoManualTotal === 0 &&
      metrics.financiamientoCalculadoTotal > 0
    ) {
      onNavigateTab('financiamiento');
      return;
    }
    if (!onOpenCategoryDrilldown) {
      onNavigateTab('gastos');
      return;
    }
    const categories =
      label === 'Otros' && otherCategoryNames.length > 0
        ? otherCategoryNames
        : [label];
    onOpenCategoryDrilldown({
      label,
      categories,
      fincaId: filters.fincaId || 'all',
      campo: filters.campo !== 'all' ? filters.campo : undefined,
      etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
      variedad: filters.variedad !== 'all' ? filters.variedad : undefined,
      fechaInicio: filters.fechaInicio || undefined,
      fechaFin: filters.fechaFin || undefined,
      sourceChartAmount: monto,
    });
  };

  const handleOpenTotalInvestmentDrilldown = (excludeManualFinancing = false) => {
    if (!onOpenCategoryDrilldown) {
      onNavigateTab('gastos');
      return;
    }
    onOpenCategoryDrilldown({
      label: excludeManualFinancing
        ? 'Costos Operativos Directos'
        : 'Total Gastos (Inversión)',
      categories: [],
      ...(excludeManualFinancing ? { excludeCategories: ['Financiamiento'] } : {}),
      fincaId: filters.fincaId || 'all',
      campo: filters.campo !== 'all' ? filters.campo : undefined,
      etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
      variedad: filters.variedad !== 'all' ? filters.variedad : undefined,
      fechaInicio: filters.fechaInicio || undefined,
      fechaFin: filters.fechaFin || undefined,
      sourceChartAmount: excludeManualFinancing
        ? metrics.costosOperativosDirectos
        : metrics.inversionTotal,
      calculatedInterestAmount: excludeManualFinancing
        ? 0
        : metrics.financiamientoCalculadoTotal,
      fromDashboardTotal: true,
    });
  };

  const handleOpenIncomeDrilldown = (
    label: string,
    sourceAmount: number,
    onlyReceivable = false
  ) => {
    if (!onOpenProductionDrilldown) {
      onNavigateTab('produccion');
      return;
    }
    onOpenProductionDrilldown({
      label,
      fincaId: filters.fincaId || 'all',
      campo: filters.campo !== 'all' ? filters.campo : undefined,
      etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
      variedad: filters.variedad !== 'all' ? filters.variedad : undefined,
      fechaInicio: filters.fechaInicio || undefined,
      fechaFin: filters.fechaFin || undefined,
      onlyReceivable,
      sourceAmount,
    });
  };

  const handleActivityRowClick = (actividad: string, monto: number) => {
    if (actividad === 'Interés por Financiamiento (Módulo)') {
      onNavigateTab('financiamiento');
      return;
    }
    if (actividad.startsWith('Adelanto ')) {
      if (onOpenSettlementDrilldown) {
        onOpenSettlementDrilldown({
          label: actividad,
          fincaId: filters.fincaId || 'all',
          tipo: 'avance',
          etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
        });
      } else {
        onNavigateTab('liquidacion');
      }
      return;
    }
    if (!onOpenCategoryDrilldown) {
      onNavigateTab('gastos');
      return;
    }
    onOpenCategoryDrilldown({
      label: `Actividad: ${actividad}`,
      categories: [],
      activity: actividad,
      fincaId: filters.fincaId || 'all',
      campo: filters.campo !== 'all' ? filters.campo : undefined,
      etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
      variedad: filters.variedad !== 'all' ? filters.variedad : undefined,
      fechaInicio: filters.fechaInicio || undefined,
      fechaFin: filters.fechaFin || undefined,
      sourceChartAmount: monto,
      fromDashboardTotal: true,
    });
  };

  // Vertical bar chart ceiling
  const maxBarAmount = useMemo(() => {
    const rawMax = Math.max(1000, ...categoryBreakdown.map((d) => d.monto));
    const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
    const step = magnitude >= 1000 ? Math.ceil(rawMax / (4 * (magnitude / 2))) * (magnitude / 2) : 250;
    return Math.max(step * 4, rawMax * 1.12);
  }, [categoryBreakdown]);

  // Multi-slice SVG Donut geometry (matching reference image)
  const donutSize = 188;
  const strokeWidth = 34;
  const radius = (donutSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const donutSegments = useMemo(() => {
    let accumulated = 0;
    return categoryBreakdown.map((item, idx) => {
      const fraction =
        metrics.inversionTotal > 0 ? item.monto / metrics.inversionTotal : 0;
      const len = fraction * circumference;
      const offset = -accumulated;
      accumulated += len;
      return {
        ...item,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
        len,
        offset,
      };
    });
  }, [categoryBreakdown, metrics.inversionTotal, circumference]);

  // Latest filtered records for "Últimos Registros" table
  const latestRecords = useMemo(() => {
    const filteredExpenses = filterByDashboard(dataset.expenses, filters);
    return [...filteredExpenses]
      .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
      .slice(0, 5);
  }, [dataset.expenses, filters]);

  // Parcels list for "Mis Parcelas" / "Campos de la finca" card
  const parcelCards = useMemo(() => {
    if (filters.fincaId !== 'all' && selectedFarmObj) {
      const farmIdx = dataset.farms.findIndex((f) => f.id === selectedFarmObj.id);
      const sumCampos = selectedFarmObj.campos.reduce(
        (acc, c) => acc + (Number(c.areaTareas) || 0),
        0
      );
      const baseTareas = Math.max(selectedFarmObj.areaTotalTareas || 0, sumCampos);
      if (selectedFarmObj.campos.length > 0) {
        return selectedFarmObj.campos.map((c) => {
          const plotSpent = dataset.expenses
            .filter(
              (e) =>
                e.fincaId === selectedFarmObj.id &&
                e.campo.trim().toLowerCase() === c.nombre.trim().toLowerCase()
            )
            .reduce((s, e) => s + (Number(e.importe) || 0), 0);
          const sharePct =
            baseTareas > 0
              ? Math.round(((Number(c.areaTareas) || 0) / baseTareas) * 1000) / 10
              : 0;
          return {
            id: c.id,
            farmId: selectedFarmObj.id,
            name: c.nombre || 'Campo',
            areaTareas: c.areaTareas,
            sharePct,
            spent: plotSpent,
            estado: c.etapa || selectedFarmObj.etapaActual || 'Sin etapa',
            variedad: c.variedad,
            isSubCampo: true,
          };
        });
      }
      return [
        {
          id: selectedFarmObj.id,
          farmId: selectedFarmObj.id,
          name: getFarmDisplayName(selectedFarmObj, farmIdx >= 0 ? farmIdx : undefined),
          areaTareas: selectedFarmObj.areaTotalTareas,
          sharePct: 100,
          spent: metrics.inversionTotal,
          estado: selectedFarmObj.etapaActual || 'Sin etapa',
          variedad: selectedFarmObj.variedades[0] || '',
          isSubCampo: false,
        },
      ];
    }
    return dataset.farms.map((f, idx) => ({
      id: f.id,
      farmId: f.id,
      name: getFarmDisplayName(f, idx),
      areaTareas: f.areaTotalTareas,
      sharePct: 100,
      spent: 0,
      estado: f.etapaActual || 'Sin etapa',
      variedad: f.variedades[0] || '',
      isSubCampo: false,
    }));
  }, [dataset.farms, dataset.expenses, filters.fincaId, selectedFarmObj, metrics.inversionTotal]);

  const recoveryBarPct =
    metrics.inversionTotal > 0
      ? Math.min(100, (metrics.dineroRecuperado / metrics.inversionTotal) * 100)
      : 0;

  const formatCompactTick = (val: number) => {
    if (val === 0) return '0';
    if (val >= 1000) return `${Math.round(val / 1000)}k`;
    return `${Math.round(val)}`;
  };

  const activeHarvestSummary = useMemo(() => {
    if (!selectedFarmObj) return null;
    const idx = dataset.farms.findIndex((f) => f.id === selectedFarmObj.id);
    return {
      farm: selectedFarmObj,
      farmName: getFarmDisplayName(selectedFarmObj, idx >= 0 ? idx : undefined),
      ...resolveFarmHarvestSummary(selectedFarmObj, dataset.varietiesCatalog || []),
    };
  }, [selectedFarmObj, dataset.farms, dataset.varietiesCatalog]);

  const activeWeatherReport = useMemo(() => {
    if (!selectedFarmObj) return null;
    return weatherReports.find((r) => r.farmId === selectedFarmObj.id) || null;
  }, [selectedFarmObj, weatherReports]);

  return (
    <div className="space-y-4">
      {/* Clean Period & Quick Action Strip (Farm name, varieties, and stages kept internal) */}
      <section className="bg-white border border-[#DCE6D0] rounded-xl px-3.5 py-2.5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
          <div className="w-full sm:w-auto sm:min-w-[300px]">
            <label className="block text-[11px] font-bold text-[#334155] mb-1">
              Período (Desde / Hasta):
            </label>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Calendar className="w-3.5 h-3.5 text-[#64748B] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none hidden sm:block" />
                <input
                  type="date"
                  value={filters.fechaInicio}
                  onChange={(e) =>
                    onFiltersChange({ ...filters, fechaInicio: e.target.value })
                  }
                  aria-label="Fecha inicio"
                  className="w-full h-9 px-2 sm:pl-7 text-xs bg-[#FAFBF7] border border-[#CBD8B8] rounded-lg text-[#1E293B]"
                />
              </div>
              <input
                type="date"
                value={filters.fechaFin}
                onChange={(e) =>
                  onFiltersChange({ ...filters, fechaFin: e.target.value })
                }
                aria-label="Fecha fin"
                className="flex-1 h-9 px-2 text-xs bg-[#FAFBF7] border border-[#CBD8B8] rounded-lg text-[#1E293B]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenRegisterField
                  ? onOpenRegisterField()
                  : onNavigateTab('fincas')
              }
              className="h-9 px-3 rounded-lg border border-[#B8CCA0] bg-[#FAFBF7] hover:bg-[#EBF2DE] text-[#114C20] text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[#54AB2E]" />
              {selectedFarmObj
                ? selectedFarmObj.campos.length > 0
                  ? 'Campos de esta finca'
                  : '+ Agregar campos en finca'
                : 'Registrar / Ver Campos'}
            </button>
            <button
              type="button"
              onClick={() => onOpenPdf('resumen_general')}
              className="h-9 px-3.5 rounded-lg bg-[#114C20] hover:bg-[#18662B] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              Informe PDF
            </button>
          </div>
        </div>

        {/* Distribución exclusiva de campos internos de la finca abierta */}
        {filters.fincaId !== 'all' && selectedFarmObj && selectedFarmObj.campos.length > 0 && (
          <div className="mt-2.5 pt-2.5 border-t border-[#E6EEDF] flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-bold text-[#114C20] mr-1">
              Campos de {getFarmDisplayName(selectedFarmObj)}:
            </span>
            <button
              type="button"
              onClick={() => onFiltersChange({ ...filters, campo: 'all' })}
              className={`px-2.5 py-1 rounded-md font-bold border cursor-pointer transition-colors ${
                filters.campo === 'all'
                  ? 'bg-[#114C20] text-white border-[#114C20]'
                  : 'bg-[#FAFBF7] text-[#334155] border-[#CBD8B8] hover:bg-[#EBF2DE]'
              }`}
            >
              Todos ({formatNumber(selectedFarmObj.areaTotalTareas, 0)} ta)
            </button>
            {parcelCards.map((p) => {
              const activeCampo = filters.campo === p.name;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    onFiltersChange({
                      ...filters,
                      campo: activeCampo ? 'all' : p.name,
                    })
                  }
                  className={`px-2.5 py-1 rounded-md font-semibold border cursor-pointer transition-colors tabular-nums ${
                    activeCampo
                      ? 'bg-[#54AB2E] text-white border-[#449123]'
                      : 'bg-white text-[#114C20] border-[#B8CCA0] hover:bg-[#EBF2DE]'
                  }`}
                >
                  {p.name} · {formatNumber(p.areaTareas, 0)} ta ({p.sharePct}%)
                </button>
              );
            })}
          </div>
        )}

        {(isAdmin || (onOpenConsolidated && dataset.farms.length > 1)) && (
          <div className="mt-2 pt-2 border-t border-[#E6EEDF] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('configuracion')}
                  className="text-[#114C20] font-semibold flex items-center gap-1.5 hover:underline cursor-pointer"
                >
                  <CloudCheck className="w-3.5 h-3.5 text-[#54AB2E]" />
                  Respaldo automático en la nube activo
                </button>
              )}
              {onOpenConsolidated && dataset.farms.length > 1 && (
                <button
                  type="button"
                  onClick={onOpenConsolidated}
                  className="px-2.5 py-1 rounded-md bg-[#114C20] hover:bg-[#19662D] text-white font-semibold cursor-pointer"
                >
                  Ver Resumen General de Todas las Fincas →
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Mobile Quick-Action Launcher */}
      <section className="md:hidden bg-[#EBF2DE] border border-[#C6D4B0] rounded-xl p-3 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          {canWrite && (
            <>
              <button
                onClick={onOpenVoice}
                className="min-h-[46px] px-3 py-2 rounded-xl bg-[#114C20] text-white font-semibold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Mic className="w-4 h-4 shrink-0 text-[#DCE6CA]" />
                <span>Registrar por Voz</span>
              </button>
              <button
                onClick={onOpenCamera}
                className="min-h-[46px] px-3 py-2 rounded-xl bg-[#54AB2E] text-white font-semibold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>Fotografiar Factura</span>
              </button>
              <button
                onClick={onOpenManual}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-[#B8CCA0] text-[#114C20] font-semibold text-xs flex items-center gap-2 cursor-pointer"
              >
                <ClipboardPlus className="w-4 h-4 shrink-0 text-[#54AB2E]" />
                <span>Registro Manual</span>
              </button>
            </>
          )}
          <button
            onClick={() => onNavigateTab('aplicaciones')}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-[#B8CCA0] text-[#114C20] font-semibold text-xs flex items-center gap-2 cursor-pointer"
          >
            <Sprout className="w-4 h-4 shrink-0 text-[#54AB2E]" />
            <span>Ver Aplicaciones</span>
          </button>
        </div>
      </section>

      {/* Zero-State Field Trial Launcher */}
      {dataset.farms.length === 0 && (
        <section className="bg-white border border-[#B8CCA0] rounded-xl p-4 sm:p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#114C20]">
              Valores en cero listos para tu prueba real de campo
            </h3>
            <p className="text-xs text-[#475569] max-w-2xl">
              Empieza dictando tu primera finca por voz (nombre, cantidad de tareas, variedad, encargado y fecha de siembra). Si falta algún dato, el asistente te lo preguntará automáticamente.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canWrite && (
              <button
                type="button"
                onClick={onOpenVoiceFarm}
                className="min-h-[42px] px-4 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Crear Finca por Voz
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('fincas')}
              className="min-h-[42px] px-4 rounded-lg bg-[#54AB2E] hover:bg-[#469624] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Crear Manualmente
            </button>
          </div>
        </section>
      )}

      {/* ROW 1: 4 Pastel KPI Cards (Matches Reference Image Cards 1:1) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* Card 1: Total Gastos / Inversión */}
        <button
          type="button"
          onClick={() => handleOpenTotalInvestmentDrilldown(false)}
          title="Ver todos los gastos que suman el total invertido"
          className="text-left bg-[#E3F3DD] hover:bg-[#D7EDCF] border border-[#C6E4BA] hover:border-[#8BC379] rounded-2xl px-4 py-3.5 flex items-center gap-3.5 shadow-2xs transition-colors cursor-pointer group"
        >
          <div className="w-12 h-12 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 48 48" className="w-11 h-11" aria-hidden="true">
              <ellipse cx="22" cy="14" rx="11" ry="4.5" fill="#4DB32F" />
              <path d="M11 14 v6 c0 2.5 4.9 4.5 11 4.5 s11-2 11-4.5 v-6" fill="#3B9B23" />
              <ellipse cx="22" cy="20" rx="11" ry="4.5" fill="#5AC43B" />
              <path d="M11 21 v6 c0 2.5 4.9 4.5 11 4.5 s11-2 11-4.5 v-6" fill="#338E1E" />
              <ellipse cx="22" cy="27" rx="11" ry="4.5" fill="#50B834" />
              <path d="M11 28 v6 c0 2.5 4.9 4.5 11 4.5 s11-2 11-4.5 v-6" fill="#2A7B18" />
              <ellipse cx="32" cy="34" rx="9.5" ry="4" fill="#63CF42" />
              <path d="M22.5 34 v5 c0 2.2 4.3 4 9.5 4 s9.5-1.8 9.5-4 v-5" fill="#2E861A" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs sm:text-[13px] font-bold text-[#142D1C]">
              Total Gastos{' '}
              <span className="font-medium text-[#3E5C45]">(Inversión)</span>
            </div>
            <div className="text-xl sm:text-[22px] font-extrabold text-[#0F1F14] tabular-nums leading-tight mt-0.5 truncate">
              {formatCurrency(metrics.inversionTotal)}
            </div>
            <div className="text-[11px] font-semibold text-[#237A1E] tabular-nums mt-0.5 flex items-center justify-between gap-1">
              <span className="truncate">▲ Costo/tarea: {formatCurrency(metrics.costoPorTarea)}</span>
              <span className="text-[10px] font-bold text-[#114C20] group-hover:underline shrink-0">
                Ver datos →
              </span>
            </div>
          </div>
        </button>

        {/* Card 2: Ingresos / Dinero Recuperado */}
        <button
          type="button"
          onClick={() =>
            handleOpenIncomeDrilldown(
              'Ingresos y Dinero Recuperado',
              metrics.dineroRecuperado
            )
          }
          title="Ver cosechas, entregas a factoría y cobros que generan estos ingresos"
          className="text-left bg-[#E1EEF9] hover:bg-[#D5E7F7] border border-[#BED8F2] hover:border-[#7FB4E7] rounded-2xl px-4 py-3.5 flex items-center gap-3.5 shadow-2xs transition-colors cursor-pointer group"
        >
          <div className="w-12 h-12 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 48 48" className="w-11 h-11" aria-hidden="true">
              <path
                d="M19 10 h10 l-2.5 6 h-5 z"
                fill="#1877D2"
              />
              <rect x="18" y="15" width="12" height="3.2" rx="1.6" fill="#0F5BA8" />
              <path
                d="M17 18 C11 23, 9 33, 13 39 C16 42, 32 42, 35 39 C39 33, 37 23, 31 18 Z"
                fill="#1672CB"
              />
              <text
                x="24"
                y="34"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="14"
                fontWeight="800"
              >
                $
              </text>
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs sm:text-[13px] font-bold text-[#11263B]">
              Ingresos{' '}
              <span className="font-medium text-[#3B5978]">(Recuperado)</span>
            </div>
            <div className="text-xl sm:text-[22px] font-extrabold text-[#0F172A] tabular-nums leading-tight mt-0.5 truncate">
              {formatCurrency(metrics.dineroRecuperado)}
            </div>
            <div className="text-[11px] font-semibold text-[#1868B8] tabular-nums mt-0.5 flex items-center justify-between gap-1">
              <span className="truncate">
                ▲ Bruto: {formatCurrency(metrics.ingresoBruto)} ({formatNumber(metrics.recuperacionPct, 1)}%)
              </span>
              <span className="text-[10px] font-bold text-[#0E56A3] group-hover:underline shrink-0">
                Ver datos →
              </span>
            </div>
          </div>
        </button>

        {/* Card 3: Utilidad Neta */}
        <button
          type="button"
          onClick={() => setShowNetProfitModal(true)}
          title="Ver desglose detallado de dónde surge la utilidad neta"
          className="text-left bg-[#FCF0D2] hover:bg-[#F9E7BC] border border-[#EFDBA7] hover:border-[#DBB860] rounded-2xl px-4 py-3.5 flex items-center gap-3.5 shadow-2xs transition-colors cursor-pointer group"
        >
          <div className="w-12 h-12 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 48 48" className="w-11 h-11" aria-hidden="true">
              <path
                d="M18 39 C17 26, 13 17, 7 10"
                fill="none"
                stroke="#DAA31B"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d="M24 39 C24 25, 25 15, 30 7"
                fill="none"
                stroke="#E4B126"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M29 39 C33 27, 38 19, 43 13"
                fill="none"
                stroke="#C99212"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <ellipse cx="13" cy="17" rx="2.4" ry="4.5" transform="rotate(-35 13 17)" fill="#EAB92E" />
              <ellipse cx="26" cy="16" rx="2.6" ry="5" transform="rotate(14 26 16)" fill="#F3C73B" />
              <ellipse cx="37" cy="21" rx="2.3" ry="4.5" transform="rotate(38 37 21)" fill="#DFAB22" />
              <path d="M10 38 C18 32, 30 32, 38 39 C29 41, 19 41, 10 38 Z" fill="#5CB232" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs sm:text-[13px] font-bold text-[#2D2411]">
              Utilidad Neta
            </div>
            <div
              className={`text-xl sm:text-[22px] font-extrabold tabular-nums leading-tight mt-0.5 truncate ${
                metrics.beneficioNeto < 0 ? 'text-red-700' : 'text-[#111827]'
              }`}
            >
              {formatCurrency(metrics.beneficioNeto)}
            </div>
            <div className="text-[11px] font-semibold text-[#8A6112] tabular-nums mt-0.5 flex items-center justify-between gap-1">
              <span className="truncate">
                Beneficio bruto: {formatCurrency(metrics.beneficioBruto)}
              </span>
              <span className="text-[10px] font-bold text-[#714D08] group-hover:underline shrink-0">
                Desglose →
              </span>
            </div>
          </div>
        </button>

        {/* Card 4: Área Registrada */}
        <button
          type="button"
          onClick={() =>
            onOpenParcelsDrilldown
              ? onOpenParcelsDrilldown()
              : onNavigateTab('fincas')
          }
          title="Ver finca y distribución de campos por tareas"
          className="text-left bg-[#EBE8F8] hover:bg-[#E1DCF5] border border-[#D3CEF0] hover:border-[#ACA2DF] rounded-2xl px-4 py-3.5 flex items-center gap-3.5 shadow-2xs transition-colors cursor-pointer group"
        >
          <div className="w-12 h-12 rounded-full bg-[#DCE6FC] shrink-0 overflow-hidden flex items-center justify-center">
            <svg viewBox="0 0 48 48" className="w-12 h-12" aria-hidden="true">
              <circle cx="24" cy="24" r="24" fill="#D5E0F8" />
              <path d="M4 34 C14 22, 26 24, 44 35 L44 48 L4 48 Z" fill="#63B435" />
              <path d="M8 38 C20 28, 34 30, 44 40 L44 48 L8 48 Z" fill="#3D8E22" />
              <path d="M24 27 L24 44 M18 33 L16 44 M30 33 L32 44" stroke="#85D252" strokeWidth="1.6" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs sm:text-[13px] font-bold text-[#1E1B38]">
              Área Registrada
            </div>
            <div className="text-xl sm:text-[22px] font-extrabold text-[#0F172A] tabular-nums leading-tight mt-0.5 truncate">
              {formatNumber(metrics.areaSembradaTareas, 2).replace(/\.00$/, '')} Tareas
            </div>
            <div className="text-[11px] font-medium text-[#475569] tabular-nums mt-0.5 flex items-center justify-between gap-1">
              <span className="truncate">
                ≈ {formatNumber(metrics.areaSembradaTareas * 0.062886, 2)} ha ·{' '}
                {filters.campo !== 'all'
                  ? filters.campo
                  : selectedFarmObj
                  ? getFarmDisplayName(
                      selectedFarmObj,
                      dataset.farms.findIndex((f) => f.id === selectedFarmObj.id)
                    )
                  : 'Total'}
              </span>
              <span className="text-[10px] font-bold text-[#312B66] group-hover:underline shrink-0">
                Ver campos →
              </span>
            </div>
          </div>
        </button>
      </section>

      {/* Renglón / Casilla de Fecha Estimada de Cosecha según Ciclo de Variedad */}
      {activeHarvestSummary && (
        <section
          aria-label="Fecha estimada de cosecha"
          className="bg-white border border-[#B8CCA0] rounded-2xl px-4 py-3 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E3F3DD] border border-[#B2D6A4] text-[#114C20] flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wide text-[#114C20]">
                  Fecha estimada de cosecha
                </span>
                {activeHarvestSummary.cicloDias && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#EBF2DE] text-[#1F4E23] border border-[#C6D4B0] tabular-nums">
                    Ciclo {activeHarvestSummary.cicloDias} días
                  </span>
                )}
                {activeHarvestSummary.isAutoCalculated && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#E1EEF9] text-[#114378]">
                    Cálculo automático
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-[#1E293B]">
                <strong className="text-[#114C20]">{activeHarvestSummary.farmName}</strong>{' '}
                (<span className="tabular-nums font-semibold">{formatNumber(activeHarvestSummary.farm.areaTotalTareas, activeHarvestSummary.farm.areaTotalTareas % 1 === 0 ? 0 : 2)} tareas</span>)
                {activeHarvestSummary.varietyLabel ? (
                  <>
                    {' '}· Variedad: <strong>{activeHarvestSummary.varietyLabel}</strong>
                  </>
                ) : null}
                {activeHarvestSummary.fechaSiembra ? (
                  <>
                    {' '}· Siembra: <strong className="tabular-nums">{formatDateDisplay(activeHarvestSummary.fechaSiembra)}</strong>{' '}
                    ({calculateCropAgeDays(activeHarvestSummary.fechaSiembra)} días)
                  </>
                ) : (
                  <span className="text-[#64748B]"> · Sin fecha de siembra registrada aún</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
            {activeHarvestSummary.fechaEstCosecha ? (
              <div className="bg-[#E3F3DD] border border-[#9AC78A] rounded-xl px-3.5 py-2 flex items-center gap-3">
                <div>
                  <span className="block text-[10px] font-bold uppercase text-[#237A1E]">
                    Cosecha prevista
                  </span>
                  <span className="text-sm sm:text-base font-extrabold text-[#0F2417] tabular-nums">
                    {formatDateDisplay(activeHarvestSummary.fechaEstCosecha)}
                  </span>
                </div>
                {activeHarvestSummary.daysRemaining !== null && (
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums ${
                      activeHarvestSummary.daysRemaining > 0
                        ? 'bg-[#114C20] text-white'
                        : activeHarvestSummary.daysRemaining === 0
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {activeHarvestSummary.daysRemaining > 0
                      ? `Faltan ${activeHarvestSummary.daysRemaining} días`
                      : activeHarvestSummary.daysRemaining === 0
                      ? 'Hoy'
                      : `Hace ${Math.abs(activeHarvestSummary.daysRemaining)} días`}
                  </span>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onOpenRegisterField ? onOpenRegisterField() : onNavigateTab('fincas')
                }
                className="px-3 py-2 rounded-lg border border-[#B8CCA0] bg-[#FAFBF7] hover:bg-[#EBF2DE] text-[#114C20] text-xs font-bold cursor-pointer transition-colors"
              >
                Configurar variedad, ciclo y siembra →
              </button>
            )}
          </div>
        </section>
      )}

      {/* Monitor Climático Compacto por Coordenadas */}
      {selectedFarmObj && (
        <section
          aria-label="Monitor climático y predictor de lluvias"
          className={`rounded-2xl px-4 py-3 border shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
            activeWeatherReport?.alerts.isRainingNow
              ? 'bg-red-50 border-red-300'
              : activeWeatherReport?.alerts.hasHighRainToday
              ? 'bg-[#FCF6E3] border-[#E7CF8B]'
              : activeWeatherReport?.alerts.hasAdvance2DayAlert
              ? 'bg-[#E1EEF9] border-[#70ADE8]'
              : 'bg-white border-[#DCE6D0]'
          }`}
        >
          {activeWeatherReport ? (
            <>
              <div className="flex items-start sm:items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                    activeWeatherReport.alerts.isRainingNow
                      ? 'bg-red-100 border-red-300 text-red-700'
                      : activeWeatherReport.alerts.hasAdvance2DayAlert ||
                        activeWeatherReport.alerts.hasHighRainToday
                      ? 'bg-white border-[#9EC8F0] text-[#0E56A3]'
                      : 'bg-[#E3F3DD] border-[#B2D6A4] text-[#114C20]'
                  }`}
                >
                  {activeWeatherReport.alerts.isRainingNow ||
                  activeWeatherReport.alerts.hasHighRainToday ||
                  activeWeatherReport.alerts.hasAdvance2DayAlert ? (
                    <CloudRain className="w-5 h-5" />
                  ) : (
                    <Sun className="w-5 h-5 text-amber-500" />
                  )}
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-[#0F2417] uppercase tracking-wide">
                      Predictor Climático ({activeWeatherReport.farmName})
                    </span>
                    {activeWeatherReport.alerts.isRainingNow ? (
                      <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">
                        Lloviendo ahora
                      </span>
                    ) : activeWeatherReport.alerts.hasHighRainToday ? (
                      <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold">
                        Prob. alta hoy ({activeWeatherReport.alerts.peakTodayProbPct}%)
                      </span>
                    ) : activeWeatherReport.alerts.hasAdvance2DayAlert ? (
                      <span className="px-2 py-0.5 rounded bg-[#0E7AE6] text-white text-[10px] font-bold">
                        Aviso 2 días antes ({activeWeatherReport.alerts.day2ProbPct}%)
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-[#E3F3DD] text-[#114C20] text-[10px] font-bold">
                        Clima favorable
                      </span>
                    )}
                  </div>
                  <p className="text-[#334155] tabular-nums">
                    Ahora: <strong>{Math.round(activeWeatherReport.current.temperatureC)}°C</strong> ·{' '}
                    {activeWeatherReport.current.conditionLabel} · Hoy máx.:{' '}
                    <strong>{activeWeatherReport.alerts.peakTodayProbPct}%</strong> ({activeWeatherReport.alerts.todayRainMm} mm) ·{' '}
                    En 2 días (48h): <strong>{activeWeatherReport.alerts.day2ProbPct}%</strong> ({activeWeatherReport.alerts.day2RainMm} mm)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onOpenWeather ? onOpenWeather() : onNavigateTab('clima')
                  }
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <CloudRain className="w-3.5 h-3.5" />
                  Ver gráfica y alertas
                  {unreadWeatherCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-red-500 text-white text-[10px] tabular-nums">
                      {unreadWeatherCount}
                    </span>
                  )}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 text-xs">
                <div className="w-9 h-9 rounded-xl bg-[#F5F8F1] border border-[#DCE6D0] text-[#4E7428] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <span className="font-bold text-[#114C20] block">
                    Predictor Climático y Alertas de Lluvia por Coordenadas
                  </span>
                  <span className="text-[#475569]">
                    Ubica las coordenadas de esta finca en el mapa para recibir avisos si está lloviendo o si lloverá con 2 días de antelación.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onOpenWeather ? onOpenWeather() : onNavigateTab('clima')
                }
                className="min-h-[36px] px-3.5 py-1.5 rounded-lg border border-[#B8CCA0] bg-[#FAFBF7] hover:bg-[#EBF2DE] text-[#114C20] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ubicar y ver clima →
              </button>
            </>
          )}
        </section>
      )}

      {/* ROW 2: Vertical Bar Chart (Gastos por Categoría) + Donut Chart (Distribución de Gastos) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Gastos por Categoría (Vertical Colored Columns matching Reference Image) */}
        <div className="lg:col-span-7 bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-[#0F2417] flex items-center gap-2">
              <BarChart2 className="w-5 h-5 text-[#114C20]" />
              Gastos por Categoría
            </h2>
            <span className="text-[11px] text-[#4E7428] font-semibold">
              Toca cualquier barra para ver sus registros · Valores en RD$
            </span>
          </div>

          {categoryBreakdown.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-12 text-xs text-[#64748B]">
              Sin gastos registrados para los filtros seleccionados.
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-end">
              <div className="relative h-56 flex items-end gap-2 sm:gap-4 pl-10 pr-2 pb-1 border-b border-[#CBD5E1]">
                {/* Y-axis gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
                  <div
                    key={ratio}
                    className="absolute left-0 right-0 flex items-center pointer-events-none"
                    style={{ bottom: `${ratio * 100}%` }}
                  >
                    <span className="w-9 text-right pr-2 text-[11px] text-[#64748B] tabular-nums -translate-y-1/2">
                      {formatCompactTick(maxBarAmount * ratio)}
                    </span>
                    <div className="flex-1 border-t border-dashed border-[#E2E8F0]" />
                  </div>
                ))}

                {/* Bars */}
                {categoryBreakdown.map((item, idx) => {
                  const pctHeight = Math.max(
                    4,
                    Math.min(100, (item.monto / maxBarAmount) * 100)
                  );
                  const color = CHART_PALETTE[idx % CHART_PALETTE.length];
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => handleCategoryChartClick(item.label, item.monto)}
                      title={`Ver registros de ${item.label} (${formatCurrency(item.monto)})`}
                      className="group relative z-10 flex-1 h-full flex flex-col items-center justify-end cursor-pointer focus:outline-none"
                    >
                      <span className="text-[11px] sm:text-xs font-bold text-[#1E293B] group-hover:text-[#114C20] tabular-nums mb-1 whitespace-nowrap">
                        {formatNumber(item.monto, 0)}
                      </span>
                      <div
                        className="w-full max-w-[68px] rounded-t-md transition-all duration-200 group-hover:brightness-110 group-hover:scale-y-[1.03] group-focus-visible:ring-2 group-focus-visible:ring-[#114C20] origin-bottom"
                        style={{
                          height: `${pctHeight}%`,
                          backgroundColor: color,
                        }}
                      />
                    </button>
                  );
                })}
              </div>

              {/* X-axis Labels */}
              <div className="flex items-start gap-2 sm:gap-4 pl-10 pr-2 pt-2">
                {categoryBreakdown.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => handleCategoryChartClick(item.label, item.monto)}
                    className="flex-1 text-center text-[11px] font-semibold text-[#334155] hover:text-[#114C20] hover:underline leading-tight break-words cursor-pointer"
                    title={`Abrir detalle de ${item.label}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Distribución de Gastos (Multi-color Donut matching Reference Image) */}
        <div className="lg:col-span-5 bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-base font-bold text-[#0F2417] flex items-center gap-2">
              <PieChartIcon className="w-5 h-5 text-[#114C20]" />
              Distribución de Gastos
            </h2>
            <span className="text-[11px] text-[#64748B] font-medium">
              Clic para abrir
            </span>
          </div>

          <div className="flex-1 flex flex-col sm:flex-row items-center justify-center gap-5">
            <div className="relative w-[188px] h-[188px] shrink-0">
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
                {metrics.inversionTotal > 0 &&
                  donutSegments.map((seg) => (
                    <circle
                      key={seg.label}
                      cx={donutSize / 2}
                      cy={donutSize / 2}
                      r={radius}
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth={strokeWidth}
                      strokeDasharray={`${seg.len} ${circumference}`}
                      strokeDashoffset={seg.offset}
                      onClick={() => handleCategoryChartClick(seg.label, seg.monto)}
                      className="cursor-pointer hover:opacity-80 transition-opacity"
                    >
                      <title>{`Ver detalle de ${seg.label}: ${formatCurrency(seg.monto)}`}</title>
                    </circle>
                  ))}
              </svg>
              <button
                type="button"
                onClick={() => handleOpenTotalInvestmentDrilldown(false)}
                title="Ver todos los gastos que suman el total invertido"
                className="absolute inset-0 m-auto w-[108px] h-[108px] rounded-full flex flex-col items-center justify-center text-center px-2 hover:bg-[#F4F8EC]/80 transition-colors cursor-pointer"
              >
                <span className="text-sm sm:text-base font-extrabold text-[#0F172A] tabular-nums leading-tight">
                  {formatCurrency(metrics.inversionTotal)}
                </span>
                <span className="text-[11px] font-bold text-[#114C20] mt-0.5 underline">
                  Total
                </span>
              </button>
            </div>

            <div className="w-full sm:w-auto flex-1 space-y-1.5 text-xs">
              {donutSegments.length === 0 ? (
                <p className="text-[#64748B] text-center sm:text-left">
                  Sin datos registrados aún.
                </p>
              ) : (
                donutSegments.map((seg) => (
                  <button
                    key={seg.label}
                    type="button"
                    onClick={() => handleCategoryChartClick(seg.label, seg.monto)}
                    title={`Ir a los registros de ${seg.label}`}
                    className="w-full flex items-center justify-between gap-2 px-1.5 py-1 rounded-md hover:bg-[#F2F6EA] transition-colors cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span
                        className="font-medium text-[#334155] hover:text-[#114C20] truncate"
                        title={seg.label}
                      >
                        {seg.label}
                      </span>
                    </div>
                    <span className="font-bold text-[#0F172A] tabular-nums shrink-0">
                      {formatNumber(seg.porcentaje, 1)}%
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ROW 3: Últimos Registros + Mis Parcelas (Matches Reference Image Bottom Tables) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Últimos Registros */}
        <div className="lg:col-span-7 bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-base font-bold text-[#0F2417] flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-[#114C20]" />
              Últimos Registros
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('gastos')}
              className="text-xs font-bold text-[#114C20] hover:text-[#54AB2E] flex items-center gap-0.5 cursor-pointer"
            >
              Ver todos
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[#475569]">
                  <th className="text-left py-2 pr-3 font-bold">Fecha</th>
                  <th className="text-left py-2 pr-3 font-bold">Concepto</th>
                  <th className="text-left py-2 pr-3 font-bold">Categoría</th>
                  <th className="text-right py-2 font-bold">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {latestRecords.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[#64748B]">
                      No hay registros recientes en esta finca.
                    </td>
                  </tr>
                ) : (
                  latestRecords.map((exp) => (
                    <tr
                      key={exp.id}
                      onClick={() => {
                        if (!onOpenCategoryDrilldown) {
                          onNavigateTab('gastos');
                          return;
                        }
                        onOpenCategoryDrilldown({
                          label: `Registro: ${exp.descripcion || exp.actividad || exp.categoria}`,
                          categories: [],
                          expenseId: exp.id,
                          fincaId: filters.fincaId || 'all',
                          sourceChartAmount: exp.importe,
                        });
                      }}
                      title="Toca para abrir este registro en Gastos Operativos"
                      className="hover:bg-[#EBF5E5] cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pr-3 text-[#1E3A8A] font-medium tabular-nums whitespace-nowrap">
                        {formatDateDisplay(exp.fecha)}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-[#0F172A]">
                        {exp.descripcion || exp.actividad || 'Gasto operativo'}
                      </td>
                      <td className="py-2.5 pr-3 text-[#475569]">
                        {exp.categoria}
                      </td>
                      <td className="py-2.5 text-right font-bold text-[#114C20] tabular-nums whitespace-nowrap underline decoration-[#B8CCA0]">
                        {formatCurrency(exp.importe)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Campos de la finca abierta */}
        <div className="lg:col-span-5 bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-base font-bold text-[#0F2417] flex items-center gap-2">
              <Sprout className="w-5 h-5 text-[#114C20]" />
              {selectedFarmObj
                ? `Campos de ${getFarmDisplayName(selectedFarmObj)}`
                : 'Mis Parcelas'}
            </h2>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#114C20] bg-[#E3F3DD] px-2.5 py-1 rounded-lg tabular-nums">
                {parcelCards.length}{' '}
                {selectedFarmObj && selectedFarmObj.campos.length > 0
                  ? parcelCards.length === 1
                    ? 'Campo'
                    : 'Campos'
                  : parcelCards.length === 1
                  ? 'Parcela Activa'
                  : 'Parcelas Activas'}
              </span>
              {canWrite && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenRegisterField
                      ? onOpenRegisterField()
                      : onNavigateTab('fincas')
                  }
                  className="text-xs font-bold text-white bg-[#114C20] hover:bg-[#19662D] px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Agregar campo
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5 flex-1 max-h-[340px] overflow-y-auto pr-0.5">
            {parcelCards.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#64748B]">
                No hay campos registrados en esta finca todavía.
              </div>
            ) : (
              parcelCards.map((parcel) => {
                const isSelectedCampo = parcel.isSubCampo && filters.campo === parcel.name;
                return (
                  <button
                    key={parcel.id}
                    type="button"
                    onClick={() => {
                      if (parcel.isSubCampo) {
                        onFiltersChange({
                          ...filters,
                          campo: isSelectedCampo ? 'all' : parcel.name,
                        });
                      } else if (filters.fincaId === 'all' && onSelectFarmWorkspace) {
                        onSelectFarmWorkspace(parcel.farmId);
                      } else {
                        onNavigateTab('fincas');
                      }
                    }}
                    className={`w-full p-2.5 rounded-xl border flex items-center gap-3 text-left transition-colors cursor-pointer ${
                      isSelectedCampo
                        ? 'border-[#114C20] bg-[#EBF5E5] ring-1 ring-[#54AB2E]'
                        : 'border-[#E2E8F0] hover:border-[#54AB2E] bg-[#FAFBF7] hover:bg-[#F4F9EE]'
                    }`}
                  >
                    <img
                      src={ricePaddyBanner}
                      alt={parcel.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-12 rounded-lg object-cover shrink-0 border border-[#D4DFC1]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#0F2417] truncate">
                        {parcel.name}
                      </div>
                      <div className="text-[11px] text-[#475569] tabular-nums">
                        {formatNumber(parcel.areaTareas, 0)} Tareas (
                        {formatNumber(parcel.areaTareas * 0.062886, 2)} ha)
                        {parcel.isSubCampo ? ` · ${parcel.sharePct}%` : ''}
                      </div>
                      {parcel.isSubCampo && parcel.spent > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!onOpenCategoryDrilldown) {
                              onNavigateTab('gastos');
                              return;
                            }
                            onOpenCategoryDrilldown({
                              label: `Campo: ${parcel.name}`,
                              categories: [],
                              fincaId: parcel.farmId,
                              campo: parcel.name,
                              strictCampo: true,
                              sourceChartAmount: parcel.spent,
                            });
                          }}
                          title={`Ver los gastos registrados en ${parcel.name}`}
                          className="text-[10px] font-bold text-[#114C20] hover:underline tabular-nums cursor-pointer"
                        >
                          Invertido en campo: {formatCurrency(parcel.spent)} →
                        </button>
                      )}
                    </div>
                    <span className="hidden sm:inline-block text-[11px] font-semibold text-[#114C20] bg-[#E3F3DD] px-2 py-0.5 rounded shrink-0">
                      {parcel.variedad || parcel.estado}
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#64748B] shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Detailed Financial Table, Farm Info & Liquidation Panel (Preserved 100% Intact) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-9 flex flex-col gap-3.5">
          {/* Tabla de resultado y costos por actividad */}
          <div className="bg-white border border-[#DCE6D0] rounded-2xl overflow-hidden shadow-2xs">
            <div className="bg-[#114C20] text-white px-4 py-2 text-sm font-bold flex items-center justify-between">
              <span>Resultado y liquidación por actividad</span>
              <span className="text-[11px] font-normal text-[#DCE6CA]">
                Costo detallado / tarea
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#EBF2DE] text-[#114C20] border-b border-[#C6D4B0]">
                    <th className="text-left px-3 py-2 font-bold">Actividad</th>
                    <th className="text-right px-3 py-2 font-bold">Monto</th>
                    <th className="text-right px-3 py-2 font-bold">
                      Costos / tarea / actividad
                    </th>
                    <th className="text-right px-3 py-2 font-bold">Porcentaje</th>
                    <th className="text-right px-3 py-2 font-bold">
                      Costo / tarea General
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {metrics.tablaActividades.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3 py-6 text-center text-[#64748B]"
                      >
                        No hay actividades financieras registradas en este filtro.
                      </td>
                    </tr>
                  ) : (
                    metrics.tablaActividades.map((row) => (
                      <tr
                        key={row.actividad}
                        onClick={() => handleActivityRowClick(row.actividad, row.monto)}
                        title={`Ver registros de "${row.actividad}"`}
                        className="hover:bg-[#EBF5E5] cursor-pointer transition-colors"
                      >
                        <td className="px-3 py-1.5 font-semibold text-[#114C20] hover:underline">
                          {row.actividad}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums font-bold text-[#1E293B]">
                          {formatCurrency(row.monto)}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-[#475569]">
                          {formatCurrency(row.costoPorTareaActividad)}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-[#475569]">
                          {formatNumber(row.porcentaje)}%
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-[#94A3B8]">
                          -
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr
                    onClick={() => handleOpenTotalInvestmentDrilldown(false)}
                    title="Ver todos los registros que conforman el Total Inversión"
                    className="bg-[#EBF2DE] hover:bg-[#DCE9C8] border-t-2 border-[#54AB2E] font-bold text-[#1E293B] cursor-pointer transition-colors"
                  >
                    <td className="px-3 py-2 underline">Total inversión →</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrency(metrics.inversionTotal)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrency(metrics.costoPorTarea)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">100.00%</td>
                    <td className="px-3 py-2 text-right tabular-nums bg-[#114C20] text-white">
                      {formatCurrency(metrics.costoPorTarea)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Comparación de inversión y recuperación */}
          <div className="bg-white border border-[#DCE6D0] rounded-2xl p-4 space-y-2 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#114C20]">
                Comparación de Inversión vs Recuperación de Capital
              </span>
              <span className="text-[#475569] tabular-nums flex flex-wrap items-center gap-1">
                <span>Recuperado:</span>
                <button
                  type="button"
                  onClick={() =>
                    handleOpenIncomeDrilldown(
                      'Cobros y Dinero Recuperado',
                      metrics.dineroRecuperado
                    )
                  }
                  className="font-bold text-[#114C20] hover:underline cursor-pointer"
                >
                  {formatCurrency(metrics.dineroRecuperado)}
                </button>
                <span>de</span>
                <button
                  type="button"
                  onClick={() => handleOpenTotalInvestmentDrilldown(false)}
                  className="font-bold text-[#114C20] hover:underline cursor-pointer"
                >
                  {formatCurrency(metrics.inversionTotal)}
                </button>
                <span>({formatNumber(metrics.recuperacionPct, 1)}%) · Por cobrar en factoría:</span>
                <button
                  type="button"
                  onClick={() =>
                    handleOpenIncomeDrilldown(
                      'Saldo por Cobrar en Factoría',
                      metrics.saldoPorCobrar,
                      true
                    )
                  }
                  className="font-bold text-[#0E56A3] hover:underline cursor-pointer"
                >
                  {formatCurrency(metrics.saldoPorCobrar)}
                </button>
              </span>
            </div>
            <div className="w-full h-3.5 bg-[#EBF2DE] rounded-full overflow-hidden border border-[#C6D4B0]">
              <div
                className="h-full bg-[#54AB2E] transition-all duration-300"
                style={{ width: `${recoveryBarPct}%` }}
              />
            </div>
            <p className="text-[11px] text-[#546559]">
              Nota contable: El dinero recuperado refleja cobros reales recibidos de factoría y no se confunde con utilidad neta (
              <button
                type="button"
                onClick={() => setShowNetProfitModal(true)}
                className="font-semibold tabular-nums text-[#114C20] hover:underline cursor-pointer"
              >
                {formatCurrency(metrics.beneficioNeto)}
              </button>
              ).
            </p>
          </div>
        </div>

        {/* Right Column: Monto neto a pagar */}
        <div className="lg:col-span-3 flex flex-col gap-3.5">

          <div
            onClick={() => onNavigateTab('liquidacion')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onNavigateTab('liquidacion');
            }}
            className="flex-1 bg-[#E3F3DD] border border-[#B2D6A4] rounded-2xl p-4 flex flex-col justify-between items-center text-center cursor-pointer hover:bg-[#D8ECCF] transition-colors"
          >
            <div className="w-full">
              <h3 className="text-sm font-bold text-[#114C20] pb-1.5 border-b border-[#9AC78A]">
                Monto neto a pagar
              </h3>
              <p className="text-[11px] text-[#334155] mt-1.5">
                Encargado: <strong>{selectedFarmObj?.encargado || '—'}</strong>
              </p>
            </div>

            <div className="py-3">
              <div
                className={`text-2xl font-extrabold tabular-nums tracking-tight ${
                  metrics.liquidacion.netoAPagar < 0
                    ? 'text-red-800'
                    : 'text-[#0F2417]'
                }`}
              >
                {formatCurrency(metrics.liquidacion.netoAPagar)}
              </div>
              <div className="text-[11px] text-[#334155] mt-1.5 space-y-0.5 tabular-nums">
                <div>
                  Ganancia bruta: {formatCurrency(metrics.liquidacion.gananciaBrutaEncargado)}
                </div>
                <div>
                  Total descuentos: -{formatCurrency(metrics.liquidacion.totalDescuentos)}
                </div>
              </div>
            </div>

            <div className="w-full text-[11px] font-bold text-[#114C20] underline">
              Ver desglose de liquidación →
            </div>
          </div>
        </div>
      </section>

      {/* Net Profit Origin Breakdown Modal */}
      {showNetProfitModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowNetProfitModal(false)}
        >
          <div
            className="bg-white border border-[#C6D4B0] rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div>
                <h3 className="text-base font-extrabold text-[#114C20]">
                  Origen de la Utilidad Neta
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Toca cualquier componente para ir directo a los registros que lo generan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNetProfitModal(false)}
                className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] text-[#475569] font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cerrar
              </button>
            </div>

            <div className="divide-y divide-[#E2E8F0] border border-[#DCE6D0] rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setShowNetProfitModal(false);
                  handleOpenIncomeDrilldown(
                    'Ingreso Bruto de Cosechas',
                    metrics.ingresoBruto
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
                  {formatCurrency(metrics.ingresoBruto)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowNetProfitModal(false);
                  handleOpenTotalInvestmentDrilldown(true);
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
                  -{formatCurrency(metrics.costosOperativosDirectos)}
                </span>
              </button>

              <div className="px-3.5 py-2 bg-[#F8FAFC] flex items-center justify-between text-[11px] font-bold text-[#475569]">
                <span>(=) Beneficio bruto</span>
                <span className="tabular-nums text-[#0F172A]">
                  {formatCurrency(metrics.beneficioBruto)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowNetProfitModal(false);
                  if (
                    metrics.financiamientoManualTotal > 0 &&
                    metrics.financiamientoCalculadoTotal === 0 &&
                    onOpenCategoryDrilldown
                  ) {
                    onOpenCategoryDrilldown({
                      label: 'Financiamiento',
                      categories: ['Financiamiento'],
                      fincaId: filters.fincaId || 'all',
                      campo: filters.campo !== 'all' ? filters.campo : undefined,
                      etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
                      variedad: filters.variedad !== 'all' ? filters.variedad : undefined,
                      fechaInicio: filters.fechaInicio || undefined,
                      fechaFin: filters.fechaFin || undefined,
                      sourceChartAmount: metrics.financiamientoManualTotal,
                    });
                  } else {
                    onNavigateTab('financiamiento');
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
                  -{formatCurrency(metrics.financiamientoTotal)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowNetProfitModal(false);
                  if (onOpenSettlementDrilldown) {
                    onOpenSettlementDrilldown({
                      label: 'Participación del Encargado',
                      fincaId: filters.fincaId || 'all',
                      tipo: 'all',
                      etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
                    });
                  } else {
                    onNavigateTab('liquidacion');
                  }
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white hover:bg-[#E3F3DD] transition-colors text-left cursor-pointer"
              >
                <div>
                  <div className="font-bold text-[#0F172A]">
                    (-) Participación bruta encargado ({formatNumber(metrics.liquidacion.porcentajeEncargado)}%)
                  </div>
                  <div className="text-[11px] text-[#114C20] font-semibold">
                    Ver liquidación del encargado →
                  </div>
                </div>
                <span className="font-extrabold text-sm text-red-700 tabular-nums">
                  -{formatCurrency(metrics.liquidacion.gananciaBrutaEncargado)}
                </span>
              </button>

              <div className="px-3.5 py-3 flex items-center justify-between bg-[#FCF0D2] font-extrabold text-sm">
                <span className="text-[#2D2411]">(=) Utilidad Neta</span>
                <span
                  className={`tabular-nums ${
                    metrics.beneficioNeto < 0 ? 'text-red-800' : 'text-[#114C20]'
                  }`}
                >
                  {formatCurrency(metrics.beneficioNeto)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
