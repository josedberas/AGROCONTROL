import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Edit3, FileText, Plus, Trash2, X } from 'lucide-react';
import { Farm, ProductionDrilldownFilter, ProductionRecord } from '../types/agro';
import { CalcNumberInput } from './FormulaCalculator';
import { ConfirmDialog } from './ConfirmDialog';
import { api } from '../utils/api';
import {
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
} from '../utils/agroCalculations';
import { PdfReportType } from '../utils/pdfGenerator';

interface ProductionViewProps {
  production: ProductionRecord[];
  farms: Farm[];
  selectedFarmId: string;
  canWrite: boolean;
  onRefresh: () => void;
  onOpenPdf: (type: PdfReportType) => void;
  drilldownFilter?: ProductionDrilldownFilter | null;
  onClearDrilldown?: () => void;
}

export const ProductionView: React.FC<ProductionViewProps> = ({
  production,
  farms,
  selectedFarmId,
  canWrite,
  onRefresh,
  onOpenPdf,
  drilldownFilter,
  onClearDrilldown,
}) => {
  const isFarmIsolated = Boolean(selectedFarmId && selectedFarmId !== 'all');
  const activeIsolatedFarmIdx = isFarmIsolated
    ? farms.findIndex((f) => f.id === selectedFarmId)
    : -1;
  const activeIsolatedFarm =
    activeIsolatedFarmIdx >= 0 ? farms[activeIsolatedFarmIdx] : null;

  const [farmFilter, setFarmFilter] = useState<string>(selectedFarmId || 'all');
  const [campoFilter, setCampoFilter] = useState<string>('all');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;
  const formRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ProductionRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const defaultFarm =
    farms.find((f) => f.id === (farmFilter !== 'all' ? farmFilter : farms[0]?.id)) || farms[0];

  const [form, setForm] = useState({
    fincaId: defaultFarm?.id || '',
    campo: '',
    etapa: defaultFarm?.etapaActual || '',
    variedad: defaultFarm?.variedades[0] || '',
    fechaCosecha: new Date().toISOString().slice(0, 10),
    areaCosechada: defaultFarm?.areaTotalTareas || 0,
    quintalesProducidos: 0,
    precioPorQuintal: 0,
    entregasFactoria: 0,
    montoRecuperado: 0,
    clienteFactoria: '',
    numeroConduce: '',
    observaciones: '',
  });

  useEffect(() => {
    setFarmFilter(selectedFarmId || 'all');
    setCampoFilter('all');
    if (!editingIdRef.current && selectedFarmId && selectedFarmId !== 'all') {
      const target = farms.find((f) => f.id === selectedFarmId);
      setForm((prev) => ({
        ...prev,
        fincaId: selectedFarmId,
        campo: '',
        etapa: target?.etapaActual ?? '',
        variedad: target?.variedades[0] || '',
        areaCosechada: target?.areaTotalTareas ?? 0,
      }));
    }
  }, [selectedFarmId, farms]);

  const availableCampoOptions = useMemo(() => {
    const targetFarm =
      farmFilter !== 'all' ? farms.find((f) => f.id === farmFilter) || null : null;
    const names = new Set<string>();
    targetFarm?.campos.forEach((c) => {
      if (c.nombre.trim()) names.add(c.nombre.trim());
    });
    production
      .filter((p) => (farmFilter === 'all' ? true : p.fincaId === farmFilter))
      .forEach((p) => {
        if (p.campo && p.campo.trim()) names.add(p.campo.trim());
      });
    return Array.from(names);
  }, [farms, production, farmFilter]);

  const filtered = useMemo(() => {
    return production.filter((p) => {
      const effectiveFarm =
        drilldownFilter?.fincaId && drilldownFilter.fincaId !== 'all'
          ? drilldownFilter.fincaId
          : farmFilter;
      if (effectiveFarm !== 'all' && p.fincaId !== effectiveFarm) return false;
      if (campoFilter !== 'all' && (p.campo || 'General') !== campoFilter) return false;
      if (drilldownFilter) {
        if (
          drilldownFilter.campo &&
          campoFilter === 'all' &&
          p.campo &&
          p.campo.trim().toLowerCase() !== drilldownFilter.campo.trim().toLowerCase()
        ) {
          return false;
        }
        if (drilldownFilter.etapa && p.etapa && p.etapa !== drilldownFilter.etapa) {
          return false;
        }
        if (
          drilldownFilter.variedad &&
          p.variedad &&
          !p.variedad.toLowerCase().includes(drilldownFilter.variedad.toLowerCase())
        ) {
          return false;
        }
        const itemDate = (p.fechaCosecha || '').slice(0, 10);
        if (drilldownFilter.fechaInicio && itemDate && itemDate < drilldownFilter.fechaInicio) {
          return false;
        }
        if (drilldownFilter.fechaFin && itemDate && itemDate > drilldownFilter.fechaFin) {
          return false;
        }
        if (drilldownFilter.onlyReceivable) {
          const pending = (Number(p.ingresoBruto) || 0) - (Number(p.montoRecuperado) || 0);
          if (pending <= 0.01) return false;
        }
      }
      return true;
    });
  }, [production, farmFilter, campoFilter, drilldownFilter]);

  const allVariedades = useMemo(() => {
    const scopedFarms =
      isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms;
    const scopedProd = isFarmIsolated
      ? production.filter((p) => p.fincaId === selectedFarmId)
      : production;
    return Array.from(
      new Set(
        [
          ...scopedFarms.flatMap((f) => f.variedades),
          ...scopedFarms.flatMap((f) => f.campos.map((c) => c.variedad)),
          ...scopedProd.map((p) => p.variedad),
        ].filter(Boolean)
      )
    );
  }, [farms, production, isFarmIsolated, activeIsolatedFarm, selectedFarmId]);

  const allEtapas = useMemo(() => {
    const scopedFarms =
      isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms;
    const scopedProd = isFarmIsolated
      ? production.filter((p) => p.fincaId === selectedFarmId)
      : production;
    return Array.from(
      new Set(
        [
          ...scopedFarms.map((f) => f.etapaActual),
          ...scopedFarms.flatMap((f) => f.campos.map((c) => c.etapa)),
          ...scopedProd.map((p) => p.etapa),
        ].filter(Boolean)
      )
    );
  }, [farms, production, isFarmIsolated, activeIsolatedFarm, selectedFarmId]);

  const totalQq = filtered.reduce((s, p) => s + p.quintalesProducidos, 0);
  const totalBruto = filtered.reduce((s, p) => s + p.ingresoBruto, 0);
  const totalRecuperado = filtered.reduce((s, p) => s + p.montoRecuperado, 0);
  const totalPorCobrar = Math.max(0, totalBruto - totalRecuperado);

  const resetForm = () => {
    setEditingId(null);
    const f =
      farms.find((x) => x.id === (farmFilter !== 'all' ? farmFilter : farms[0]?.id)) ||
      farms[0];
    setForm({
      fincaId: f?.id || '',
      campo: '',
      etapa: f?.etapaActual || '',
      variedad: f?.variedades[0] || '',
      fechaCosecha: new Date().toISOString().slice(0, 10),
      areaCosechada: f?.areaTotalTareas || 0,
      quintalesProducidos: 0,
      precioPorQuintal: 0,
      entregasFactoria: 0,
      montoRecuperado: 0,
      clienteFactoria: '',
      numeroConduce: '',
      observaciones: '',
    });
  };

  const openEdit = (rec: ProductionRecord) => {
    setEditingId(rec.id);
    setForm({
      fincaId: rec.fincaId,
      campo: rec.campo,
      etapa: rec.etapa,
      variedad: rec.variedad,
      fechaCosecha: rec.fechaCosecha,
      areaCosechada: rec.areaCosechada,
      quintalesProducidos: rec.quintalesProducidos,
      precioPorQuintal: rec.precioPorQuintal,
      entregasFactoria: rec.entregasFactoria,
      montoRecuperado: rec.montoRecuperado,
      clienteFactoria: rec.clienteFactoria,
      numeroConduce: rec.numeroConduce,
      observaciones: rec.observaciones,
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
      const ingresoBruto =
        Number(form.quintalesProducidos) * Number(form.precioPorQuintal);
      if (editingId) {
        await api.updateProduction(editingId, { ...form, ingresoBruto });
      } else {
        await api.createProduction({ ...form, ingresoBruto });
      }
      resetForm();
      setShowForm(false);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al guardar registro de producción.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteProduction = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteProduction(pendingDelete.id);
      setPendingDelete(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar registro.');
    } finally {
      setDeleting(false);
    }
  };

  const formFarm = farms.find((f) => f.id === form.fincaId);

  return (
    <div className="space-y-4">
      <div className="bg-[#EBF2DE] border border-[#C6D4B0] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#1F4E23]">
            Producción, Entregas a Factoría y Ventas
          </h2>
          <p className="text-xs text-[#475569] tabular-nums">
            Total cosechado: <strong>{formatNumber(totalQq, 1)} qq</strong> · Ingreso bruto:{' '}
            <strong>{formatCurrency(totalBruto)}</strong> · Dinero recuperado:{' '}
            <strong className="text-[#1F4E23]">{formatCurrency(totalRecuperado)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFarmIsolated && activeIsolatedFarm ? (
            <span className="h-10 px-3 text-xs bg-white border border-[#B8CCA0] rounded-lg font-bold text-[#1F4E23] flex items-center">
              Finca abierta: {getFarmDisplayName(activeIsolatedFarm, activeIsolatedFarmIdx)}
            </span>
          ) : (
            <select
              value={farmFilter}
              onChange={(e) => {
                setFarmFilter(e.target.value);
                setCampoFilter('all');
              }}
              className="h-10 px-2.5 text-xs bg-white border border-[#B8CCA0] rounded-lg"
            >
              <option value="all">Todas las fincas</option>
              {farms.map((f, idx) => (
                <option key={f.id} value={f.id}>
                  {getFarmDisplayName(f, idx)}
                </option>
              ))}
            </select>
          )}
          {availableCampoOptions.length > 0 && (
            <select
              value={campoFilter}
              onChange={(e) => setCampoFilter(e.target.value)}
              className="h-10 px-2.5 text-xs bg-white border border-[#B8CCA0] rounded-lg text-[#1F4E23] font-semibold"
            >
              <option value="all">Todos los campos ({availableCampoOptions.length})</option>
              {availableCampoOptions.map((c) => (
                <option key={c} value={c}>
                  Campo: {c}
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
              {showForm ? 'Cerrar formulario' : 'Registrar cosecha / venta'}
            </button>
          )}
          <button
            onClick={() => onOpenPdf('produccion')}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            GENERAR INFORME PDF
          </button>
        </div>
      </div>

      {showForm && canWrite && (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="bg-white border border-[#B8CCA0] rounded-xl p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-[#1F4E23] border-b border-[#E2E8F0] pb-2">
            {editingId ? 'Editar Cosecha / Venta' : 'Nuevo Registro de Producción y Venta'}
          </h3>
          {error && (
            <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          <datalist id="prod-campos-list">
            {(formFarm?.campos || []).map((c) => (
              <option key={c.id} value={c.nombre} />
            ))}
          </datalist>
          <datalist id="prod-variedades-list">
            {allVariedades.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id="prod-etapas-list">
            {allEtapas.map((et) => (
              <option key={et} value={et} />
            ))}
          </datalist>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Fecha cosecha *</label>
              <input
                type="date"
                required
                value={form.fechaCosecha}
                onChange={(e) => setForm({ ...form, fechaCosecha: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Finca *{isFarmIsolated && !editingId ? ' (pestaña activa)' : ''}
              </label>
              <select
                disabled={isFarmIsolated && !editingId}
                value={isFarmIsolated && !editingId ? selectedFarmId : form.fincaId}
                onChange={(e) => {
                  const f = farms.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    fincaId: e.target.value,
                    campo: '',
                    etapa: f?.etapaActual || '',
                    variedad: f?.variedades[0] || '',
                    areaCosechada: f?.areaTotalTareas || 0,
                  });
                }}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] disabled:bg-[#EBF2DE] disabled:text-[#1F4E23] disabled:font-bold"
              >
                {farms.map((f, idx) => (
                  <option key={f.id} value={f.id}>
                    {getFarmDisplayName(f, idx)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Campo / Parcela</label>
              <input
                type="text"
                list="prod-campos-list"
                value={form.campo}
                onChange={(e) => {
                  const val = e.target.value;
                  const matchedPlot = formFarm?.campos.find(
                    (c) => c.nombre.trim().toLowerCase() === val.trim().toLowerCase()
                  );
                  setForm((prev) => ({
                    ...prev,
                    campo: val,
                    etapa: matchedPlot?.etapa || prev.etapa,
                    variedad: matchedPlot?.variedad || prev.variedad,
                    areaCosechada:
                      matchedPlot && matchedPlot.areaTareas > 0
                        ? matchedPlot.areaTareas
                        : prev.areaCosechada,
                  }));
                }}
                placeholder="General o elegir campo"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Variedad</label>
              <input
                type="text"
                list="prod-variedades-list"
                value={form.variedad}
                onChange={(e) => setForm({ ...form, variedad: e.target.value })}
                placeholder="Escribe libremente la variedad"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Etapa</label>
              <input
                type="text"
                list="prod-etapas-list"
                value={form.etapa}
                onChange={(e) => setForm({ ...form, etapa: e.target.value })}
                placeholder="Ej. Etapa 1 o ciclo"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Área cosechada (ta)</label>
              <CalcNumberInput
                value={form.areaCosechada}
                calcTitle="Calculadora — Área Cosechada"
                onChangeValue={(val) => setForm({ ...form, areaCosechada: val })}
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Quintales producidos *</label>
              <CalcNumberInput
                required
                value={form.quintalesProducidos}
                calcTitle="Calculadora — Quintales Producidos"
                onChangeValue={(val) =>
                  setForm({
                    ...form,
                    quintalesProducidos: val,
                    entregasFactoria: val,
                  })
                }
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Precio por quintal (RD$) *</label>
              <CalcNumberInput
                required
                value={form.precioPorQuintal}
                calcTitle="Calculadora — Precio por Quintal"
                onChangeValue={(val) => setForm({ ...form, precioPorQuintal: val })}
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Ingreso bruto calculado</label>
              <div className="px-2.5 py-2 border border-[#B8CCA0] rounded-lg bg-[#EBF2DE] font-bold text-[#1F4E23] tabular-nums">
                {formatCurrency(Number(form.quintalesProducidos) * Number(form.precioPorQuintal))}
              </div>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Factoría / Cliente</label>
              <input
                type="text"
                value={form.clienteFactoria}
                onChange={(e) => setForm({ ...form, clienteFactoria: e.target.value })}
                placeholder="Nombre de la factoría o cliente"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">No. Conduce / Recibo</label>
              <input
                type="text"
                value={form.numeroConduce}
                onChange={(e) => setForm({ ...form, numeroConduce: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Dinero recuperado / cobrado (RD$)</label>
              <CalcNumberInput
                value={form.montoRecuperado}
                calcTitle="Calculadora — Dinero Recuperado"
                onChangeValue={(val) => setForm({ ...form, montoRecuperado: val })}
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block font-semibold text-[#334155] mb-1">Observaciones</label>
              <input
                type="text"
                value={form.observaciones}
                onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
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
              className="min-h-[42px] px-5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-bold cursor-pointer"
            >
              {saving ? 'Guardando...' : editingId ? 'Actualizar Registro' : 'Guardar Producción'}
            </button>
          </div>
        </form>
      )}

      {drilldownFilter && (
        <div className="bg-[#E3F3DD] border border-[#96C782] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-extrabold text-[#114C20]">
              Origen de datos: {drilldownFilter.label}
            </div>
            <div className="text-[#334155] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>
                Mostrando <strong className="text-[#114C20]">{filtered.length}</strong>{' '}
                {filtered.length === 1 ? 'registro' : 'registros'}
              </span>
              <span>
                · Bruto: <strong className="text-[#114C20]">{formatCurrency(totalBruto)}</strong>
              </span>
              <span>
                · Recuperado:{' '}
                <strong className="text-[#114C20]">{formatCurrency(totalRecuperado)}</strong>
              </span>
              <span>
                · Por cobrar:{' '}
                <strong className="text-[#0E56A3]">{formatCurrency(totalPorCobrar)}</strong>
              </span>
              {drilldownFilter.etapa ? <span>· Etapa: {drilldownFilter.etapa}</span> : null}
              {drilldownFilter.campo ? <span>· Campo: {drilldownFilter.campo}</span> : null}
              {drilldownFilter.variedad ? <span>· Variedad: {drilldownFilter.variedad}</span> : null}
              {drilldownFilter.fechaInicio || drilldownFilter.fechaFin ? (
                <span>
                  · Fechas: {drilldownFilter.fechaInicio || 'inicio'} a{' '}
                  {drilldownFilter.fechaFin || 'hoy'}
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setCampoFilter('all');
              onClearDrilldown?.();
            }}
            className="px-3 py-1.5 rounded-lg bg-white border border-[#96C782] text-[#114C20] hover:bg-[#F7FBF3] font-bold flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Ver toda la producción
          </button>
        </div>
      )}

      <div className="bg-white border border-[#D4DFC1] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#1F4E23] text-white">
                <th className="text-left px-3 py-2.5 font-semibold">Fecha</th>
                <th className="text-left px-3 py-2.5 font-semibold">Finca / Campo</th>
                <th className="text-left px-3 py-2.5 font-semibold">Variedad</th>
                <th className="text-right px-3 py-2.5 font-semibold">Área (ta)</th>
                <th className="text-right px-3 py-2.5 font-semibold">Quintales</th>
                <th className="text-right px-3 py-2.5 font-semibold">Rend. qq/ta</th>
                <th className="text-right px-3 py-2.5 font-semibold">Precio/qq</th>
                <th className="text-right px-3 py-2.5 font-semibold">Ingreso Bruto</th>
                <th className="text-right px-3 py-2.5 font-semibold">Recuperado</th>
                <th className="text-left px-3 py-2.5 font-semibold">Factoría</th>
                <th className="text-center px-3 py-2.5 font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-[#64748B]">
                    Sin cosechas o entregas registradas.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const farmIdx = farms.findIndex((x) => x.id === p.fincaId);
                  const farmDisplay = getFarmDisplayName(
                    farmIdx >= 0 ? farms[farmIdx] : { nombre: p.fincaNombre },
                    farmIdx >= 0 ? farmIdx : undefined
                  );
                  return (
                    <tr
                      key={p.id}
                      onClick={() => {
                        if (canWrite) openEdit(p);
                      }}
                      title={canWrite ? 'Toca para editar este registro' : undefined}
                      className={`hover:bg-[#F9FAF5] ${canWrite ? 'cursor-pointer' : ''}`}
                    >
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                        {formatDateDisplay(p.fechaCosecha)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#1F4E23]">{farmDisplay}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {p.campo || 'General'}
                          {p.etapa ? ` · ${p.etapa}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2">{p.variedad || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatNumber(p.areaCosechada, 1)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">
                        {formatNumber(p.quintalesProducidos, 1)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-[#4E7428]">
                        {p.areaCosechada > 0
                          ? formatNumber(p.quintalesProducidos / p.areaCosechada, 2)
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(p.precioPorQuintal)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold">
                        {formatCurrency(p.ingresoBruto)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-[#1F4E23]">
                        {formatCurrency(p.montoRecuperado)}
                      </td>
                      <td className="px-3 py-2">
                        <div>{p.clienteFactoria || '—'}</div>
                        {p.numeroConduce && (
                          <div className="text-[10px] text-[#64748B]">#{p.numeroConduce}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {canWrite && (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                openEdit(p);
                              }}
                              title="Editar registro"
                              className="px-2.5 py-1 rounded-lg bg-[#EBF2DE] hover:bg-[#D8E7BF] border border-[#B8CCA0] text-[#1F4E23] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setPendingDelete(p);
                              }}
                              title="Eliminar registro"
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
        title="Eliminar registro de cosecha"
        message={
          pendingDelete
            ? `¿Deseas realmente eliminar la cosecha del ${formatDateDisplay(
                pendingDelete.fechaCosecha
              )} (${formatNumber(pendingDelete.quintalesProducidos, 1)} qq · ${formatCurrency(
                pendingDelete.ingresoBruto
              )})?`
            : ''
        }
        confirmLabel="Sí, eliminar cosecha"
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteProduction}
      />
    </div>
  );
};
