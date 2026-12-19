import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Edit3, FileText, Plus, Trash2, X } from 'lucide-react';
import { Farm, GasoilDrilldownFilter, GasoilRecord } from '../types/agro';
import { CalcNumberInput, FormulaCalculatorModal } from './FormulaCalculator';
import { ConfirmDialog } from './ConfirmDialog';
import { api } from '../utils/api';
import {
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
} from '../utils/agroCalculations';
import { PdfReportType } from '../utils/pdfGenerator';

interface GasoilViewProps {
  gasoilLogs: GasoilRecord[];
  farms: Farm[];
  selectedFarmId: string;
  canWrite: boolean;
  onRefresh: () => void;
  onOpenPdf: (type: PdfReportType) => void;
  drilldownFilter?: GasoilDrilldownFilter | null;
  onClearDrilldown?: () => void;
}

const DEFAULT_EQUIPOS = [
  'Bomba de riego',
  'Tractor agrícola',
  'Cosechadora',
  'Motobomba',
];

const DEFAULT_GASOIL_LABORS = [
  'Bombeo de riego',
  'Preparación de terreno',
  'Fangueo / Nivelación',
  'Cosecha / Corte',
  'Transporte interno',
];

export const GasoilView: React.FC<GasoilViewProps> = ({
  gasoilLogs,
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
  const [laborCalcOpen, setLaborCalcOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<GasoilRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const defaultFarm =
    farms.find((f) => f.id === (farmFilter !== 'all' ? farmFilter : farms[0]?.id)) || farms[0];

  const [form, setForm] = useState({
    fecha: new Date().toISOString().slice(0, 10),
    fincaId: defaultFarm?.id || '',
    campo: '',
    etapa: defaultFarm?.etapaActual || '',
    equipo: '',
    horometroInicial: 0,
    horometroFinal: 0,
    galonesConsumidos: 0,
    precioPorGalon: 0,
    areaTareas: defaultFarm?.areaTotalTareas || 0,
    actividad: '',
    descontableEncargado: false,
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
        areaTareas: target?.areaTotalTareas ?? 0,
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
    gasoilLogs
      .filter((g) => (farmFilter === 'all' ? true : g.fincaId === farmFilter))
      .forEach((g) => {
        if (g.campo && g.campo.trim()) names.add(g.campo.trim());
      });
    return Array.from(names);
  }, [farms, gasoilLogs, farmFilter]);

  const filtered = useMemo(() => {
    return gasoilLogs.filter((g) => {
      const effectiveFarm =
        drilldownFilter?.fincaId && drilldownFilter.fincaId !== 'all'
          ? drilldownFilter.fincaId
          : farmFilter;
      if (effectiveFarm !== 'all' && g.fincaId !== effectiveFarm) return false;
      if (campoFilter !== 'all' && (g.campo || 'General') !== campoFilter) return false;
      if (drilldownFilter) {
        if (
          drilldownFilter.campo &&
          campoFilter === 'all' &&
          g.campo &&
          g.campo.trim().toLowerCase() !== drilldownFilter.campo.trim().toLowerCase()
        ) {
          return false;
        }
        if (drilldownFilter.etapa && g.etapa && g.etapa !== drilldownFilter.etapa) {
          return false;
        }
        const itemDate = (g.fecha || '').slice(0, 10);
        if (drilldownFilter.fechaInicio && itemDate && itemDate < drilldownFilter.fechaInicio) {
          return false;
        }
        if (drilldownFilter.fechaFin && itemDate && itemDate > drilldownFilter.fechaFin) {
          return false;
        }
      }
      return true;
    });
  }, [gasoilLogs, farmFilter, campoFilter, drilldownFilter]);

  const existingEquipos = useMemo(
    () =>
      Array.from(
        new Set([...DEFAULT_EQUIPOS, ...gasoilLogs.map((g) => g.equipo).filter(Boolean)])
      ),
    [gasoilLogs]
  );

  const existingLabors = useMemo(
    () =>
      Array.from(
        new Set([
          ...DEFAULT_GASOIL_LABORS,
          ...gasoilLogs.map((g) => g.actividad).filter(Boolean),
        ])
      ),
    [gasoilLogs]
  );

  const existingEtapas = useMemo(() => {
    const scopedFarms =
      isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms;
    const scopedLogs = isFarmIsolated
      ? gasoilLogs.filter((g) => g.fincaId === selectedFarmId)
      : gasoilLogs;
    return Array.from(
      new Set(
        [
          ...scopedFarms.map((f) => f.etapaActual),
          ...scopedFarms.flatMap((f) => f.campos.map((c) => c.etapa)),
          ...scopedLogs.map((g) => g.etapa),
        ].filter(Boolean)
      )
    );
  }, [farms, gasoilLogs, isFarmIsolated, activeIsolatedFarm, selectedFarmId]);

  const totalGal = filtered.reduce((s, g) => s + g.galonesConsumidos, 0);
  const totalCost = filtered.reduce((s, g) => s + g.costoTotal, 0);
  const totalHrs = filtered.reduce((s, g) => s + g.horasTrabajadas, 0);

  const horasCalc = Math.max(0, Number(form.horometroFinal) - Number(form.horometroInicial));
  const totalCalc = Number(form.galonesConsumidos) * Number(form.precioPorGalon);
  const galHoraCalc = horasCalc > 0 ? Number(form.galonesConsumidos) / horasCalc : 0;
  const costoTareaCalc = Number(form.areaTareas) > 0 ? totalCalc / Number(form.areaTareas) : 0;

  const resetForm = () => {
    setEditingId(null);
    const f =
      farms.find((x) => x.id === (farmFilter !== 'all' ? farmFilter : farms[0]?.id)) ||
      farms[0];
    setForm({
      fecha: new Date().toISOString().slice(0, 10),
      fincaId: f?.id || '',
      campo: '',
      etapa: f?.etapaActual || '',
      equipo: '',
      horometroInicial: 0,
      horometroFinal: 0,
      galonesConsumidos: 0,
      precioPorGalon: 0,
      areaTareas: f?.areaTotalTareas || 0,
      actividad: '',
      descontableEncargado: false,
      observaciones: '',
    });
  };

  const openEdit = (rec: GasoilRecord) => {
    setEditingId(rec.id);
    setForm({
      fecha: rec.fecha,
      fincaId: rec.fincaId,
      campo: rec.campo,
      etapa: rec.etapa,
      equipo: rec.equipo,
      horometroInicial: rec.horometroInicial,
      horometroFinal: rec.horometroFinal,
      galonesConsumidos: rec.galonesConsumidos,
      precioPorGalon: rec.precioPorGalon,
      areaTareas: rec.areaTareas,
      actividad: rec.actividad,
      descontableEncargado: rec.descontableEncargado,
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
      const payload = {
        ...form,
        horasTrabajadas: horasCalc,
        costoTotal: totalCalc,
      };
      if (editingId) {
        await api.updateGasoil(editingId, payload);
      } else {
        await api.createGasoil({
          ...payload,
          sourceMethod: 'manual',
        });
      }
      resetForm();
      setShowForm(false);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al guardar consumo de gasoil.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteGasoil = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteGasoil(pendingDelete.id);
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
            Control de Combustible (Gasoil)
          </h2>
          <p className="text-xs text-[#475569] tabular-nums">
            Total: <strong>{formatNumber(totalGal, 1)} gal</strong> ·{' '}
            <strong>{formatNumber(totalHrs, 1)} hrs</strong> · Costo:{' '}
            <strong className="text-[#1F4E23]">{formatCurrency(totalCost)}</strong>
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
              {showForm ? 'Cerrar formulario' : 'Registrar consumo'}
            </button>
          )}
          <button
            onClick={() => onOpenPdf('gasoil')}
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
            {editingId
              ? 'Editar Registro de Gasoil y Horómetro'
              : 'Nuevo Registro de Gasoil y Horómetro'}
          </h3>
          {error && (
            <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          <datalist id="gasoil-campos-list">
            {(formFarm?.campos || []).map((c) => (
              <option key={c.id} value={c.nombre} />
            ))}
          </datalist>
          <datalist id="gasoil-etapas-list">
            {existingEtapas.map((et) => (
              <option key={et} value={et} />
            ))}
          </datalist>
          <datalist id="gasoil-equipos-list">
            {existingEquipos.map((eq) => (
              <option key={eq} value={eq} />
            ))}
          </datalist>
          <datalist id="gasoil-labors-list">
            {existingLabors.map((lb) => (
              <option key={lb} value={lb} />
            ))}
          </datalist>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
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
                value={isFarmIsolated && !editingId ? selectedFarmId : form.fincaId}
                onChange={(e) => {
                  const f = farms.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    fincaId: e.target.value,
                    campo: '',
                    etapa: f?.etapaActual || '',
                    areaTareas: f?.areaTotalTareas || 0,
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
                list="gasoil-campos-list"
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
                    areaTareas:
                      matchedPlot && matchedPlot.areaTareas > 0
                        ? matchedPlot.areaTareas
                        : prev.areaTareas,
                  }));
                }}
                placeholder="General o elegir campo"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Etapa</label>
              <input
                type="text"
                list="gasoil-etapas-list"
                value={form.etapa}
                onChange={(e) => setForm({ ...form, etapa: e.target.value })}
                placeholder="Ej. Etapa 1 o ciclo"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Equipo *</label>
              <input
                type="text"
                required
                list="gasoil-equipos-list"
                value={form.equipo}
                onChange={(e) => setForm({ ...form, equipo: e.target.value })}
                placeholder="Ej. Bomba de riego / Tractor"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1 gap-1">
                <label className="block font-semibold text-[#334155]">Labor / Actividad</label>
                <button
                  type="button"
                  onClick={() => setLaborCalcOpen(true)}
                  className="text-[11px] font-bold text-[#114C20] hover:text-[#54AB2E] bg-[#EBF2DE] border border-[#B8CCA0] px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer"
                >
                  <Calculator className="w-3 h-3" />
                  Calculadora
                </button>
              </div>
              <input
                type="text"
                list="gasoil-labors-list"
                value={form.actividad}
                onChange={(e) => setForm({ ...form, actividad: e.target.value })}
                placeholder="Escribe o elige labor"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Horómetro inicial</label>
              <CalcNumberInput
                value={form.horometroInicial}
                calcTitle="Calculadora — Horómetro Inicial"
                onChangeValue={(val) => setForm({ ...form, horometroInicial: val })}
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Horómetro final</label>
              <CalcNumberInput
                value={form.horometroFinal}
                calcTitle="Calculadora — Horómetro Final"
                onChangeValue={(val) => setForm({ ...form, horometroFinal: val })}
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Galones consumidos *</label>
              <CalcNumberInput
                required
                value={form.galonesConsumidos}
                calcTitle="Calculadora — Galones Consumidos"
                onChangeValue={(val) => setForm({ ...form, galonesConsumidos: val })}
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Precio por galón (RD$) *</label>
              <CalcNumberInput
                required
                value={form.precioPorGalon}
                calcTitle="Calculadora — Precio por Galón"
                onChangeValue={(val) => setForm({ ...form, precioPorGalon: val })}
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Área trabajada (tareas)</label>
              <CalcNumberInput
                value={form.areaTareas}
                calcTitle="Calculadora — Área Trabajada"
                onChangeValue={(val) => setForm({ ...form, areaTareas: val })}
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Observaciones</label>
              <input
                type="text"
                value={form.observaciones}
                onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div className="sm:col-span-2 flex items-center pt-1">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#1F4E23] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.descontableEncargado}
                  onChange={(e) =>
                    setForm({ ...form, descontableEncargado: e.target.checked })
                  }
                  className="accent-[#1F4E23]"
                />
                Descontable al encargado en liquidación
              </label>
            </div>
            <div className="sm:col-span-2 flex items-end">
              <div className="w-full px-3 py-2 rounded-lg bg-[#EBF2DE] border border-[#B8CCA0] text-[11px] font-bold text-[#1F4E23] tabular-nums">
                {formatNumber(horasCalc, 1)} hrs · {formatNumber(galHoraCalc, 2)} gal/hr ·{' '}
                {formatCurrency(costoTareaCalc)}/ta · Total: {formatCurrency(totalCalc)}
              </div>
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
              {saving
                ? 'Guardando...'
                : editingId
                ? 'Actualizar Registro de Gasoil'
                : 'Guardar Registro de Gasoil'}
            </button>
          </div>

          <FormulaCalculatorModal
            open={laborCalcOpen}
            onClose={() => setLaborCalcOpen(false)}
            title="Calculadora de Fórmulas — Gasoil"
            targets={[
              { key: 'galonesConsumidos', label: 'Galones consumidos', currentValue: form.galonesConsumidos },
              { key: 'precioPorGalon', label: 'Precio por galón (RD$)', currentValue: form.precioPorGalon },
              { key: 'areaTareas', label: 'Área trabajada (ta)', currentValue: form.areaTareas },
              { key: 'horometroFinal', label: 'Horómetro final', currentValue: form.horometroFinal },
            ]}
            defaultTargetKey="galonesConsumidos"
            onApply={(result, _formula, targetKey) => {
              setForm((prev) => ({
                ...prev,
                [targetKey || 'galonesConsumidos']: result,
              }));
            }}
          />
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
                · Galones: <strong className="text-[#114C20]">{formatNumber(totalGal, 1)} gal</strong>
              </span>
              <span>
                · Costo: <strong className="text-[#114C20]">{formatCurrency(totalCost)}</strong>
              </span>
              {drilldownFilter.etapa ? <span>· Etapa: {drilldownFilter.etapa}</span> : null}
              {drilldownFilter.campo ? <span>· Campo: {drilldownFilter.campo}</span> : null}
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
            Ver todo el gasoil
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
                <th className="text-left px-3 py-2.5 font-semibold">Equipo / Actividad</th>
                <th className="text-right px-3 py-2.5 font-semibold">Horómetro</th>
                <th className="text-right px-3 py-2.5 font-semibold">Horas</th>
                <th className="text-right px-3 py-2.5 font-semibold">Galones</th>
                <th className="text-right px-3 py-2.5 font-semibold">Gal / Hr</th>
                <th className="text-right px-3 py-2.5 font-semibold">Costo / Tarea</th>
                <th className="text-right px-3 py-2.5 font-semibold">Costo Total</th>
                <th className="text-center px-3 py-2.5 font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[#64748B]">
                    Sin registros de combustible.
                  </td>
                </tr>
              ) : (
                filtered.map((g) => {
                  const farmIdx = farms.findIndex((x) => x.id === g.fincaId);
                  const farmDisplay = getFarmDisplayName(
                    farmIdx >= 0 ? farms[farmIdx] : { nombre: g.fincaNombre },
                    farmIdx >= 0 ? farmIdx : undefined
                  );
                  return (
                    <tr
                      key={g.id}
                      onClick={() => {
                        if (canWrite) openEdit(g);
                      }}
                      title={canWrite ? 'Toca para editar este registro' : undefined}
                      className={`hover:bg-[#F9FAF5] ${canWrite ? 'cursor-pointer' : ''}`}
                    >
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                        {formatDateDisplay(g.fecha)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#1F4E23]">{farmDisplay}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {g.campo || 'General'}
                          {g.etapa ? ` · ${g.etapa}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#1E293B]">{g.equipo}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {g.actividad || '—'}
                          {g.descontableEncargado ? ' · Descontable encargado' : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {formatNumber(g.horometroInicial, 1)} – {formatNumber(g.horometroFinal, 1)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatNumber(g.horasTrabajadas, 1)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatNumber(g.galonesConsumidos, 1)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">
                        {formatNumber(g.consumoPorHora, 2)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(g.costoPorTarea)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-[#1E293B]">
                        {formatCurrency(g.costoTotal)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {canWrite && (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                openEdit(g);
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
                                setPendingDelete(g);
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
        title="Eliminar consumo de gasoil"
        message={
          pendingDelete
            ? `¿Deseas realmente eliminar el registro de "${pendingDelete.equipo}" (${formatNumber(
                pendingDelete.galonesConsumidos,
                1
              )} gal · ${formatCurrency(pendingDelete.costoTotal)}, ${formatDateDisplay(
                pendingDelete.fecha
              )})?`
            : ''
        }
        confirmLabel="Sí, eliminar registro"
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteGasoil}
      />
    </div>
  );
};
