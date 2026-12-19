import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Edit3, FileText, Plus, Trash2, X } from 'lucide-react';
import { CalcNumberInput, FormulaCalculatorModal } from './FormulaCalculator';
import { ConfirmDialog } from './ConfirmDialog';
import {
  AgroDataset,
  DashboardFilters,
  ProductionDrilldownFilter,
  SettlementDrilldownFilter,
  SettlementItem,
  SettlementItemType,
} from '../types/agro';
import { api } from '../utils/api';
import {
  computeDashboardMetrics,
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
} from '../utils/agroCalculations';
import { PdfReportType } from '../utils/pdfGenerator';

interface SettlementViewProps {
  dataset: AgroDataset;
  filters: DashboardFilters;
  onFiltersChange: (f: DashboardFilters) => void;
  canWrite: boolean;
  onRefresh: () => void;
  onOpenPdf: (type: PdfReportType) => void;
  drilldownFilter?: SettlementDrilldownFilter | null;
  onClearDrilldown?: () => void;
  onOpenProductionDrilldown?: (drilldown: ProductionDrilldownFilter) => void;
}

const TIPO_LABELS: Record<SettlementItemType, string> = {
  avance: 'Avance de cosecha / Adelanto',
  combustible: 'Compra de combustible descontable',
  insumo: 'Insumo descontable',
  otro_descuento: 'Otro descuento',
};

export const SettlementView: React.FC<SettlementViewProps> = ({
  dataset,
  filters,
  onFiltersChange,
  canWrite,
  onRefresh,
  onOpenPdf,
  drilldownFilter,
  onClearDrilldown,
  onOpenProductionDrilldown,
}) => {
  const isFarmIsolated = Boolean(filters.fincaId && filters.fincaId !== 'all');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;
  const formRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [descCalcOpen, setDescCalcOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<SettlementItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [typeFilter, setTypeFilter] = useState<SettlementItemType | 'all'>(
    drilldownFilter?.tipo || 'all'
  );

  const metrics = computeDashboardMetrics(dataset, filters);
  const liq = metrics.liquidacion;
  const activeFarmIdx =
    filters.fincaId !== 'all'
      ? dataset.farms.findIndex((f) => f.id === filters.fincaId)
      : dataset.farms.length > 0
      ? 0
      : -1;
  const activeFarm = activeFarmIdx >= 0 ? dataset.farms[activeFarmIdx] : undefined;

  const [form, setForm] = useState({
    fecha: new Date().toISOString().slice(0, 10),
    fincaId: activeFarm?.id || dataset.farms[0]?.id || '',
    etapa: activeFarm?.etapaActual || '',
    tipo: 'avance' as SettlementItemType,
    descripcion: '',
    monto: 0,
    observaciones: '',
  });

  useEffect(() => {
    if (!editingIdRef.current && filters.fincaId && filters.fincaId !== 'all') {
      const target = dataset.farms.find((f) => f.id === filters.fincaId);
      setForm((prev) => ({
        ...prev,
        fincaId: filters.fincaId,
        etapa: target?.etapaActual ?? '',
      }));
    }
  }, [filters.fincaId, dataset.farms]);

  useEffect(() => {
    setTypeFilter(drilldownFilter?.tipo || 'all');
  }, [drilldownFilter]);

  const filteredItems = useMemo(() => {
    return dataset.settlementItems.filter((item) => {
      const effectiveFarm =
        drilldownFilter?.fincaId && drilldownFilter.fincaId !== 'all'
          ? drilldownFilter.fincaId
          : filters.fincaId;
      if (effectiveFarm !== 'all' && item.fincaId !== effectiveFarm) return false;
      const effectiveEtapa = drilldownFilter?.etapa || (filters.etapa !== 'all' ? filters.etapa : '');
      if (effectiveEtapa && item.etapa && item.etapa !== effectiveEtapa) return false;
      if (typeFilter !== 'all' && item.tipo !== typeFilter) return false;
      return true;
    });
  }, [dataset.settlementItems, filters, drilldownFilter, typeFilter]);

  const allEtapas = useMemo(() => {
    const scopedFarms =
      isFarmIsolated && activeFarm ? [activeFarm] : dataset.farms;
    const scopedItems = isFarmIsolated
      ? dataset.settlementItems.filter((s) => s.fincaId === filters.fincaId)
      : dataset.settlementItems;
    return Array.from(
      new Set(
        [
          ...scopedFarms.map((f) => f.etapaActual),
          ...scopedFarms.flatMap((f) => f.campos.map((c) => c.etapa)),
          ...scopedItems.map((s) => s.etapa),
        ].filter(Boolean)
      )
    );
  }, [dataset.farms, dataset.settlementItems, isFarmIsolated, activeFarm, filters.fincaId]);

  const resetForm = () => {
    setEditingId(null);
    const f =
      filters.fincaId !== 'all'
        ? dataset.farms.find((x) => x.id === filters.fincaId)
        : dataset.farms[0];
    setForm({
      fecha: new Date().toISOString().slice(0, 10),
      fincaId: f?.id || dataset.farms[0]?.id || '',
      etapa: f?.etapaActual || '',
      tipo: 'avance',
      descripcion: '',
      monto: 0,
      observaciones: '',
    });
  };

  const openEdit = (item: SettlementItem) => {
    setEditingId(item.id);
    setForm({
      fecha: item.fecha,
      fincaId: item.fincaId,
      etapa: item.etapa,
      tipo: item.tipo,
      descripcion: item.descripcion,
      monto: item.monto,
      observaciones: item.observaciones,
    });
    setShowForm(true);
    setError(null);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editingId) {
        await api.updateSettlementItem(editingId, form);
      } else {
        await api.createSettlementItem(form);
      }
      resetForm();
      setShowForm(false);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al guardar movimiento de liquidación.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteSettlement = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteSettlementItem(pendingDelete.id);
      setPendingDelete(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar movimiento.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#EBF2DE] border border-[#C6D4B0] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#1F4E23]">
            Liquidación del Encargado
          </h2>
          <p className="text-xs text-[#475569]">
            Encargado: <strong>{activeFarm?.encargado || 'Todas las fincas'}</strong> · Participación:{' '}
            <strong className="tabular-nums">{formatNumber(liq.porcentajeEncargado)}%</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFarmIsolated && activeFarm ? (
            <span className="h-10 px-3 text-xs bg-white border border-[#B8CCA0] rounded-lg font-bold text-[#1F4E23] flex items-center">
              Finca abierta: {getFarmDisplayName(activeFarm, activeFarmIdx)}
            </span>
          ) : (
            <select
              value={filters.fincaId}
              onChange={(e) =>
                onFiltersChange({ ...filters, fincaId: e.target.value, campo: 'all' })
              }
              className="h-10 px-2.5 text-xs bg-white border border-[#B8CCA0] rounded-lg"
            >
              <option value="all">Todas las fincas</option>
              {dataset.farms.map((f, idx) => (
                <option key={f.id} value={f.id}>
                  {getFarmDisplayName(f, idx)}
                </option>
              ))}
            </select>
          )}

          {canWrite && (
            <button
              onClick={() => {
                if (showForm) {
                  setShowForm(false);
                  resetForm();
                } else {
                  resetForm();
                  setShowForm(true);
                }
              }}
              className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-white border border-[#4E7428] text-[#1F4E23] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {showForm ? 'Cerrar' : 'Registrar avance / descuento'}
            </button>
          )}
          <button
            onClick={() => onOpenPdf('liquidacion')}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            GENERAR INFORME PDF
          </button>
        </div>
      </div>

      {/* Summary Statement Card + Neto a Pagar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-[#D4DFC1] rounded-lg overflow-hidden">
          <div className="bg-[#1F4E23] text-white px-4 py-2 text-sm font-bold flex items-center justify-between gap-2">
            <span>Estado de Liquidación Automática y Verificable</span>
            <span className="text-[11px] font-normal text-[#DCE6CA]">
              Toca cualquier línea para filtrar su origen
            </span>
          </div>
          <div className="divide-y divide-[#E2E8F0] text-xs">
            <button
              type="button"
              onClick={() =>
                onOpenProductionDrilldown?.({
                  label: 'Producción que origina la participación del encargado',
                  fincaId: filters.fincaId || 'all',
                  etapa: filters.etapa !== 'all' ? filters.etapa : undefined,
                  sourceAmount: metrics.ingresoBruto,
                })
              }
              title="Ver las cosechas e ingresos brutos que generan esta participación"
              className="w-full px-4 py-2.5 flex justify-between items-center bg-[#FAFBF7] hover:bg-[#E1EEF9] transition-colors text-left cursor-pointer"
            >
              <span className="font-semibold text-[#1E293B]">
                Ganancia bruta del encargado ({formatNumber(liq.porcentajeEncargado)}% sobre{' '}
                {formatCurrency(metrics.ingresoBruto)})
              </span>
              <span className="font-bold text-sm text-[#1F4E23] tabular-nums underline decoration-[#B8CCA0]">
                {formatCurrency(liq.gananciaBrutaEncargado)}
              </span>
            </button>
            {(
              [
                {
                  tipo: 'avance' as SettlementItemType,
                  label: '(-) Avances de cosecha / Adelantos',
                  amount: liq.avancesCosecha,
                },
                {
                  tipo: 'combustible' as SettlementItemType,
                  label: '(-) Compras de combustible descontables',
                  amount: liq.comprasCombustible,
                },
                {
                  tipo: 'insumo' as SettlementItemType,
                  label: '(-) Insumos descontables',
                  amount: liq.insumosDescontables,
                },
                {
                  tipo: 'otro_descuento' as SettlementItemType,
                  label: '(-) Otros descuentos',
                  amount: liq.otrosDescuentos,
                },
              ] as const
            ).map((row) => {
              const active = typeFilter === row.tipo;
              return (
                <button
                  key={row.tipo}
                  type="button"
                  onClick={() => {
                    setTypeFilter((prev) => (prev === row.tipo ? 'all' : row.tipo));
                    document
                      .getElementById('settlement-movimientos-table')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }}
                  className={`w-full px-4 py-2.5 flex justify-between items-center transition-colors text-left cursor-pointer ${
                    active ? 'bg-[#E3F3DD]' : 'hover:bg-[#F7FAF2]'
                  }`}
                >
                  <span className={active ? 'font-bold text-[#114C20]' : 'text-[#475569]'}>
                    {row.label}
                  </span>
                  <span className="font-semibold text-red-700 tabular-nums underline decoration-red-200">
                    -{formatCurrency(row.amount)}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setTypeFilter('all');
                document
                  .getElementById('settlement-movimientos-table')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
              className="w-full px-4 py-2.5 flex justify-between items-center bg-[#F4F8EC] hover:bg-[#E7F1DA] font-bold transition-colors text-left cursor-pointer"
            >
              <span className="text-[#334155]">Total de descuentos</span>
              <span className="text-red-800 tabular-nums underline decoration-red-300">
                -{formatCurrency(liq.totalDescuentos)}
              </span>
            </button>
          </div>
        </div>

        <div className="bg-[#D4DFBD] border border-[#9EB57C] rounded-lg p-6 flex flex-col items-center justify-center text-center">
          <div className="text-sm font-bold text-[#1F4E23] uppercase tracking-wide border-b border-[#8BAE5C] pb-2 w-full">
            Neto a Pagar al Encargado
          </div>
          <div
            className={`text-3xl font-extrabold tabular-nums my-4 ${
              liq.netoAPagar < 0 ? 'text-red-800' : 'text-[#1E293B]'
            }`}
          >
            {formatCurrency(liq.netoAPagar)}
          </div>
          <p className="text-[11px] text-[#334155]">
            Cálculo: Ganancia bruta ({formatCurrency(liq.gananciaBrutaEncargado)}) − Descuentos ({formatCurrency(liq.totalDescuentos)}).
          </p>
        </div>
      </div>

      {showForm && canWrite && (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="bg-white border border-[#B8CCA0] rounded-xl p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-[#1F4E23]">
            {editingId
              ? 'Editar Avance o Descuento de Liquidación'
              : 'Agregar Avance o Descuento de Liquidación'}
          </h3>
          {error && (
            <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          <datalist id="settlement-etapas-list">
            {allEtapas.map((et) => (
              <option key={et} value={et} />
            ))}
          </datalist>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Fecha *</label>
              <input
                type="date"
                required
                value={form.fecha}
                onChange={(e) => setForm({ ...form, fecha: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Finca *{isFarmIsolated && !editingId ? ' (pestaña activa)' : ''}
              </label>
              <select
                disabled={isFarmIsolated && !editingId}
                value={isFarmIsolated && !editingId ? filters.fincaId : form.fincaId}
                onChange={(e) => {
                  const f = dataset.farms.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    fincaId: e.target.value,
                    etapa: f?.etapaActual || '',
                  });
                }}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] disabled:bg-[#EBF2DE] disabled:text-[#1F4E23] disabled:font-bold"
              >
                {dataset.farms.map((f, idx) => (
                  <option key={f.id} value={f.id}>
                    {getFarmDisplayName(f, idx)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Etapa</label>
              <input
                type="text"
                list="settlement-etapas-list"
                value={form.etapa}
                onChange={(e) => setForm({ ...form, etapa: e.target.value })}
                placeholder="Ej. Etapa 1 o ciclo"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Tipo *</label>
              <select
                value={form.tipo}
                onChange={(e) =>
                  setForm({ ...form, tipo: e.target.value as SettlementItemType })
                }
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              >
                {Object.entries(TIPO_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Monto (RD$) *</label>
              <CalcNumberInput
                required
                value={form.monto}
                calcTitle="Calculadora — Monto (RD$)"
                onChangeValue={(val) => setForm({ ...form, monto: val })}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <div className="flex items-center justify-between mb-1 gap-2">
                <label className="block font-semibold text-[#334155]">Descripción *</label>
                <button
                  type="button"
                  onClick={() => setDescCalcOpen(true)}
                  className="text-[11px] font-bold text-[#114C20] hover:text-[#54AB2E] bg-[#EBF2DE] border border-[#B8CCA0] px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer"
                >
                  <Calculator className="w-3 h-3" />
                  Calculadora con fórmulas
                </button>
              </div>
              <input
                type="text"
                required
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                placeholder="Ej. Adelanto en efectivo para nómina de corte"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">Observaciones</label>
              <input
                type="text"
                value={form.observaciones}
                onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
                className="min-h-[42px] px-4 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
              >
                Cancelar
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 rounded-lg bg-[#1F4E23] text-white text-xs font-bold cursor-pointer"
            >
              {saving
                ? 'Guardando...'
                : editingId
                ? 'Actualizar Movimiento'
                : 'Guardar Movimiento'}
            </button>
          </div>

          <FormulaCalculatorModal
            open={descCalcOpen}
            onClose={() => setDescCalcOpen(false)}
            title="Calculadora de Fórmulas — Liquidación"
            initialValue={form.monto}
            allowAppendDescription
            onApply={(result, formulaUsed, _targetKey, appendToDesc) => {
              setForm((prev) => ({
                ...prev,
                monto: result,
                descripcion:
                  appendToDesc && formulaUsed
                    ? prev.descripcion.trim()
                      ? `${prev.descripcion.trim()} (${formulaUsed} = ${result})`
                      : `Cálculo (${formulaUsed} = ${result})`
                    : prev.descripcion,
              }));
            }}
          />
        </form>
      )}

      {(drilldownFilter || typeFilter !== 'all') && (
        <div className="bg-[#E3F3DD] border border-[#96C782] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-extrabold text-[#114C20]">
              Origen de datos:{' '}
              {drilldownFilter?.label ||
                (typeFilter !== 'all' ? TIPO_LABELS[typeFilter] : 'Liquidación')}
            </div>
            <div className="text-[#334155] tabular-nums">
              Mostrando <strong className="text-[#114C20]">{filteredItems.length}</strong>{' '}
              {filteredItems.length === 1 ? 'movimiento' : 'movimientos'} · Total filtrado:{' '}
              <strong className="text-red-700">
                {formatCurrency(
                  filteredItems.reduce((s, item) => s + (Number(item.monto) || 0), 0)
                )}
              </strong>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setTypeFilter('all');
              onClearDrilldown?.();
            }}
            className="px-3 py-1.5 rounded-lg bg-white border border-[#96C782] text-[#114C20] hover:bg-[#F7FBF3] font-bold flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Ver todos los movimientos
          </button>
        </div>
      )}

      {/* Movimientos table */}
      <div
        id="settlement-movimientos-table"
        className="bg-white border border-[#D4DFC1] rounded-lg overflow-hidden"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#1F4E23] text-white">
                <th className="text-left px-3 py-2.5 font-semibold">Fecha</th>
                <th className="text-left px-3 py-2.5 font-semibold">Finca / Etapa</th>
                <th className="text-left px-3 py-2.5 font-semibold">Concepto</th>
                <th className="text-left px-3 py-2.5 font-semibold">Descripción</th>
                <th className="text-right px-3 py-2.5 font-semibold">Monto</th>
                <th className="text-center px-3 py-2.5 font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#64748B]">
                    Sin adelantos ni descuentos registrados.
                  </td>
                </tr>
              ) : (
                filteredItems.map((s) => {
                  const farmIdx = dataset.farms.findIndex((x) => x.id === s.fincaId);
                  const farmDisplay = getFarmDisplayName(
                    farmIdx >= 0 ? dataset.farms[farmIdx] : { nombre: s.fincaNombre },
                    farmIdx >= 0 ? farmIdx : undefined
                  );
                  return (
                    <tr
                      key={s.id}
                      onClick={() => {
                        if (canWrite) openEdit(s);
                      }}
                      title={canWrite ? 'Toca para editar este movimiento' : undefined}
                      className={`hover:bg-[#F9FAF5] ${canWrite ? 'cursor-pointer' : ''}`}
                    >
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                        {formatDateDisplay(s.fecha)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#1F4E23]">{farmDisplay}</div>
                        <div className="text-[11px] text-[#64748B]">{s.etapa || '—'}</div>
                      </td>
                      <td className="px-3 py-2 font-medium text-[#334155]">
                        {TIPO_LABELS[s.tipo]}
                      </td>
                      <td className="px-3 py-2 text-[#1E293B]">{s.descripcion}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-red-700">
                        {formatCurrency(s.monto)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {canWrite && (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                openEdit(s);
                              }}
                              title="Editar movimiento"
                              className="px-2.5 py-1 rounded-lg bg-[#EBF2DE] hover:bg-[#D8E7BF] border border-[#B8CCA0] text-[#1F4E23] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setPendingDelete(s);
                              }}
                              title="Eliminar movimiento"
                              className="p-1.5 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title="Eliminar movimiento de liquidación"
        message={
          pendingDelete
            ? `¿Deseas realmente eliminar "${pendingDelete.descripcion}" (${formatCurrency(
                pendingDelete.monto
              )}, ${formatDateDisplay(pendingDelete.fecha)}) de la liquidación del encargado?`
            : ''
        }
        confirmLabel="Sí, eliminar movimiento"
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteSettlement}
      />
    </div>
  );
};
