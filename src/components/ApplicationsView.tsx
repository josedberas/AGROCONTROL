import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Calculator,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  FileText,
  Mic,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import {
  ApplicationRecord,
  Farm,
  IssuedReceiptRecord,
  ReceiptVoucherData,
  StageActivityRule,
  StageDuplicateMatch,
} from '../types/agro';
import { CalcNumberInput, FormulaCalculatorModal } from './FormulaCalculator';
import { ConfirmDialog } from './ConfirmDialog';
import { StageDuplicateModal } from './StageDuplicateModal';
import { api } from '../utils/api';
import {
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
} from '../utils/agroCalculations';
import { PdfReportType } from '../utils/pdfGenerator';
import {
  issueAndExportReceiptExcel,
  issueAndExportReceiptPdf,
} from '../utils/receiptExport';
import { BUILT_IN_GOSEN_TEMPLATE, buildVoucherFromApplication } from '../utils/receiptTemplates';

interface ApplicationsViewProps {
  applications: ApplicationRecord[];
  farms: Farm[];
  selectedFarmId: string;
  canWrite: boolean;
  onRefresh: () => void;
  onOpenVoice: () => void;
  onOpenPdf: (type: PdfReportType) => void;
  onOpenReceiptVoucher?: (voucher: ReceiptVoucherData) => void;
  onReceiptIssued?: (receipt: IssuedReceiptRecord) => void;
  onOpenScheduleReminder?: (prefill?: { fincaId?: string; titulo?: string }) => void;
}

export const ApplicationsView: React.FC<ApplicationsViewProps> = ({
  applications,
  farms,
  selectedFarmId,
  canWrite,
  onRefresh,
  onOpenVoice,
  onOpenPdf,
  onOpenReceiptVoucher,
  onReceiptIssued,
  onOpenScheduleReminder,
}) => {
  const isFarmIsolated = Boolean(selectedFarmId && selectedFarmId !== 'all');
  const activeIsolatedFarm = isFarmIsolated
    ? farms.find((f) => f.id === selectedFarmId) || null
    : null;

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
  const [pendingDelete, setPendingDelete] = useState<ApplicationRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [postSaveVoucher, setPostSaveVoucher] = useState<ReceiptVoucherData | null>(null);
  const [pendingStageDup, setPendingStageDup] = useState<{
    rule: StageActivityRule | null;
    questionPrompt: string;
    matches: StageDuplicateMatch[];
  } | null>(null);

  const defaultFarm =
    farms.find((f) => f.id === (farmFilter !== 'all' ? farmFilter : farms[0]?.id)) || farms[0];

  const [form, setForm] = useState({
    fecha: new Date().toISOString().slice(0, 10),
    fincaId: defaultFarm?.id || '',
    campo: '',
    etapa: defaultFarm?.etapaActual || '',
    variedad: defaultFarm?.variedades[0] || '',
    actividad: '',
    productoComercial: '',
    ingredienteActivo: '',
    categoriaProducto: 'Fertilizantes',
    dosis: 0,
    unidadDosis: 'cc/tarea',
    cantidadProducto: 1,
    unidadProducto: 'funda',
    precioUnitarioProducto: 0,
    areaTratada: defaultFarm?.areaTotalTareas || 0,
    volumenAgua: 0,
    equipoUtilizado: '',
    tarifaServicioPorTarea: 0,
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
        areaTratada: target?.areaTotalTareas ?? 0,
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
    applications
      .filter((a) => (farmFilter === 'all' ? true : a.fincaId === farmFilter))
      .forEach((a) => {
        if (a.campo && a.campo.trim()) names.add(a.campo.trim());
      });
    return Array.from(names);
  }, [farms, applications, farmFilter]);

  const filtered = useMemo(() => {
    return applications.filter((a) => {
      if (farmFilter !== 'all' && a.fincaId !== farmFilter) return false;
      if (campoFilter !== 'all' && (a.campo || 'General') !== campoFilter) return false;
      return true;
    });
  }, [applications, farmFilter, campoFilter]);

  const totalProducto = filtered.reduce((s, a) => s + a.costoProducto, 0);
  const totalServicio = filtered.reduce((s, a) => s + a.costoServicio, 0);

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
      variedad: f?.variedades[0] || '',
      actividad: '',
      productoComercial: '',
      ingredienteActivo: '',
      categoriaProducto: 'Fertilizantes',
      dosis: 0,
      unidadDosis: 'cc/tarea',
      cantidadProducto: 1,
      unidadProducto: 'funda',
      precioUnitarioProducto: 0,
      areaTratada: f?.areaTotalTareas || 0,
      volumenAgua: 0,
      equipoUtilizado: '',
      tarifaServicioPorTarea: 0,
      observaciones: '',
    });
  };

  const openEdit = (app: ApplicationRecord) => {
    setEditingId(app.id);
    setForm({
      fecha: app.fecha,
      fincaId: app.fincaId,
      campo: app.campo,
      etapa: app.etapa,
      variedad: app.variedad,
      actividad: '',
      productoComercial: app.productoComercial,
      ingredienteActivo: app.ingredienteActivo,
      categoriaProducto: app.categoriaProducto,
      dosis: app.dosis,
      unidadDosis: app.unidadDosis,
      cantidadProducto: app.cantidadProducto,
      unidadProducto: app.unidadProducto,
      precioUnitarioProducto: app.precioUnitarioProducto,
      areaTratada: app.areaTratada,
      volumenAgua: app.volumenAgua,
      equipoUtilizado: app.equipoUtilizado,
      tarifaServicioPorTarea: app.tarifaServicioPorTarea,
      observaciones: app.observaciones,
    });
    setShowForm(true);
    setError(null);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const submitApplicationPayload = async (confirmDup = false, learnRepeatable = false) => {
    setSaving(true);
    setError(null);
    try {
      const costoProducto =
        Number(form.cantidadProducto) * Number(form.precioUnitarioProducto);
      const costoServicio =
        Number(form.areaTratada) * Number(form.tarifaServicioPorTarea);

      const payload = {
        ...form,
        costoProducto,
        costoServicio,
        sourceMethod: 'manual' as const,
        confirmDuplicate: confirmDup,
        learnRepeatable,
        stageRuleId: pendingStageDup?.rule?.id,
        stageRuleLabel: pendingStageDup?.rule?.label,
      };
      if (editingId) {
        const res = await api.updateApplication(editingId, payload);
        if (res?.application) {
          setPostSaveVoucher(buildVoucherFromApplication(res.application, farms));
        }
      } else {
        const res = await api.createApplication(payload);
        if (res?.application) {
          setPostSaveVoucher(buildVoucherFromApplication(res.application, farms));
        }
      }
      setPendingStageDup(null);
      setShowForm(false);
      resetForm();
      onRefresh();
    } catch (err: any) {
      if (err?.duplicate && err?.duplicateType === 'stage_once') {
        setPendingStageDup({
          rule: err.stageRule || null,
          questionPrompt: err.message,
          matches: Array.isArray(err.existingMatches) ? err.existingMatches : [],
        });
      } else {
        setError(err?.message || 'Error al guardar la aplicación.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitApplicationPayload(false, false);
  };

  const confirmDeleteApplication = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteApplication(pendingDelete.id);
      setPendingDelete(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar la aplicación.');
    } finally {
      setDeleting(false);
    }
  };

  const formFarm = farms.find((f) => f.id === form.fincaId);
  const previewProd = Number(form.cantidadProducto) * Number(form.precioUnitarioProducto);
  const previewServ = Number(form.areaTratada) * Number(form.tarifaServicioPorTarea);

  return (
    <div className="space-y-4">
      <div className="bg-[#EBF2DE] border border-[#C6D4B0] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#1F4E23]">
            Aplicaciones Agrícolas (Producto vs Servicio Separados)
          </h2>
          <p className="text-xs text-[#475569] tabular-nums">
            Productos: <strong>{formatCurrency(totalProducto)}</strong> · Servicios de aplicación:{' '}
            <strong>{formatCurrency(totalServicio)}</strong> · Total:{' '}
            <strong className="text-[#1F4E23]">{formatCurrency(totalProducto + totalServicio)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFarmIsolated && activeIsolatedFarm ? (
            <span className="h-10 px-3 text-xs bg-white border border-[#B8CCA0] rounded-lg font-bold text-[#1F4E23] flex items-center">
              Finca abierta:{' '}
              {getFarmDisplayName(
                activeIsolatedFarm,
                farms.findIndex((x) => x.id === activeIsolatedFarm.id)
              )}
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
            <>
              <button
                onClick={onOpenVoice}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#4E7428] hover:bg-[#3F601E] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Dictar por Voz
              </button>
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
                {showForm ? 'Cerrar formulario' : 'Registrar aplicación'}
              </button>
              {onOpenScheduleReminder && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenScheduleReminder({
                      fincaId: isFarmIsolated ? selectedFarmId : form.fincaId,
                      titulo: form.actividad || 'Aplicación agrícola programada',
                    })
                  }
                  className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] border border-[#8BAE5C] text-[#114C20] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <BellRing className="w-4 h-4" />
                  Programar Recordatorio
                </button>
              )}
            </>
          )}
          <button
            onClick={() => onOpenPdf('aplicaciones')}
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
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <h3 className="text-sm font-bold text-[#1F4E23]">
              {editingId ? 'Editar Aplicación Agrícola' : 'Nueva Aplicación Agrícola'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="text-xs text-[#64748B] hover:text-[#1E293B] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
          {error && (
            <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          <datalist id="apps-campos-list">
            {(formFarm?.campos || []).map((c) => (
              <option key={c.id} value={c.nombre} />
            ))}
          </datalist>
          <datalist id="apps-variedades-list">
            {Array.from(
              new Set(
                [
                  ...(isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms).flatMap(
                    (f) => f.variedades
                  ),
                  ...(isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms).flatMap(
                    (f) => f.campos.map((c) => c.variedad)
                  ),
                  ...(isFarmIsolated
                    ? applications.filter((a) => a.fincaId === selectedFarmId)
                    : applications
                  ).map((a) => a.variedad),
                ].filter(Boolean)
              )
            ).map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id="apps-etapas-list">
            {Array.from(
              new Set(
                [
                  '1ra Etapa',
                  '2da Etapa',
                  '3ra Etapa',
                  ...(isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms).map(
                    (f) => f.etapaActual
                  ),
                  ...(isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms).flatMap(
                    (f) => f.campos.map((c) => c.etapa)
                  ),
                  ...(isFarmIsolated
                    ? applications.filter((a) => a.fincaId === selectedFarmId)
                    : applications
                  ).map((a) => a.etapa),
                ].filter(Boolean)
              )
            ).map((et) => (
              <option key={et} value={et} />
            ))}
          </datalist>
          <datalist id="apps-catprod-list">
            {Array.from(
              new Set([
                'Fertilizantes',
                'Agroquímicos',
                'Herbicida',
                'Insecticida',
                'Fungicida',
                'Abono foliar',
                ...applications.map((a) => a.categoriaProducto),
              ].filter(Boolean))
            ).map((cp) => (
              <option key={cp} value={cp} />
            ))}
          </datalist>
          <datalist id="apps-labors-list">
            {Array.from(
              new Set([
                'Aplicaciones',
                'Fumigación',
                'Abonamiento / Fertilización',
                'Control de maleza',
                'Control de plagas',
              ])
            ).map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          <datalist id="apps-equipos-list">
            {Array.from(
              new Set([
                'Bomba de mochila motorizada',
                'Manual / Mochila',
                'Dron agrícola',
                'Tractor / Aguilón',
                ...applications.map((a) => a.equipoUtilizado),
              ].filter(Boolean))
            ).map((eq) => (
              <option key={eq} value={eq} />
            ))}
          </datalist>
          <datalist id="apps-unidad-dosis-list">
            {['cc/tarea', 'ml/litro', 'g/tarea', 'kg/tarea', 'copa/bomba'].map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <datalist id="apps-unidad-prod-list">
            {['funda', 'saco', 'litro', 'galón', 'kilo', 'unidad', 'frasco'].map((u) => (
              <option key={u} value={u} />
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
                    etapa: f?.etapaActual ?? form.etapa,
                    variedad: f?.variedades[0] || '',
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
              <label className="block font-semibold text-[#334155] mb-1">Campo (libre)</label>
              <input
                type="text"
                list="apps-campos-list"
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
                    areaTratada:
                      matchedPlot && matchedPlot.areaTareas > 0
                        ? matchedPlot.areaTareas
                        : prev.areaTratada,
                  }));
                }}
                placeholder="Toda la finca o elige campo..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Variedad (libre)</label>
              <input
                type="text"
                list="apps-variedades-list"
                value={form.variedad}
                onChange={(e) => setForm({ ...form, variedad: e.target.value })}
                placeholder="Escribe cualquier variedad..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Etapa (libre)</label>
              <input
                type="text"
                list="apps-etapas-list"
                value={form.etapa}
                onChange={(e) => setForm({ ...form, etapa: e.target.value })}
                placeholder="Ej. 1ra Etapa"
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
                list="apps-labors-list"
                value={form.actividad}
                onChange={(e) => setForm({ ...form, actividad: e.target.value })}
                placeholder="Escribe cualquier labor..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Producto comercial *</label>
              <input
                type="text"
                required
                value={form.productoComercial}
                onChange={(e) => setForm({ ...form, productoComercial: e.target.value })}
                placeholder="Ej. Urea 46%, Amistar Top"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Ingrediente activo</label>
              <input
                type="text"
                value={form.ingredienteActivo}
                onChange={(e) => setForm({ ...form, ingredienteActivo: e.target.value })}
                placeholder="Ej. Nitrógeno, Azoxistrobina"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Clasificación de insumo (libre)</label>
              <input
                type="text"
                list="apps-catprod-list"
                value={form.categoriaProducto}
                onChange={(e) =>
                  setForm({
                    ...form,
                    categoriaProducto: e.target.value,
                  })
                }
                placeholder="Fertilizantes, Agroquímicos..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Equipo utilizado (libre)</label>
              <input
                type="text"
                list="apps-equipos-list"
                value={form.equipoUtilizado}
                onChange={(e) => setForm({ ...form, equipoUtilizado: e.target.value })}
                placeholder="Mochila, Dron, Tractor..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Dosis</label>
              <div className="flex gap-1">
                <div className="w-1/2">
                  <CalcNumberInput
                    value={form.dosis}
                    calcTitle="Calculadora — Dosis"
                    onChangeValue={(val) => setForm({ ...form, dosis: val })}
                    className="w-full px-2 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] tabular-nums"
                  />
                </div>
                <input
                  type="text"
                  list="apps-unidad-dosis-list"
                  value={form.unidadDosis}
                  onChange={(e) => setForm({ ...form, unidadDosis: e.target.value })}
                  className="w-1/2 px-2 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Cantidad producto</label>
              <div className="flex gap-1">
                <div className="w-1/2">
                  <CalcNumberInput
                    value={form.cantidadProducto}
                    calcTitle="Calculadora — Cantidad Producto"
                    onChangeValue={(val) =>
                      setForm({ ...form, cantidadProducto: val })
                    }
                    className="w-full px-2 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] tabular-nums"
                  />
                </div>
                <input
                  type="text"
                  list="apps-unidad-prod-list"
                  value={form.unidadProducto}
                  onChange={(e) => setForm({ ...form, unidadProducto: e.target.value })}
                  className="w-1/2 px-2 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Precio unit. producto (RD$)</label>
              <CalcNumberInput
                value={form.precioUnitarioProducto}
                calcTitle="Calculadora — Precio Producto"
                onChangeValue={(val) =>
                  setForm({ ...form, precioUnitarioProducto: val })
                }
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Área tratada (tareas)</label>
              <CalcNumberInput
                value={form.areaTratada}
                calcTitle="Calculadora — Área Tratada"
                onChangeValue={(val) => setForm({ ...form, areaTratada: val })}
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Volumen agua (L)</label>
              <CalcNumberInput
                value={form.volumenAgua}
                calcTitle="Calculadora — Volumen Agua"
                onChangeValue={(val) => setForm({ ...form, volumenAgua: val })}
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Tarifa servicio / tarea (RD$)
              </label>
              <CalcNumberInput
                value={form.tarifaServicioPorTarea}
                calcTitle="Calculadora — Tarifa Servicio"
                onChangeValue={(val) =>
                  setForm({ ...form, tarifaServicioPorTarea: val })
                }
              />
            </div>

            <div className="sm:col-span-2 flex items-end">
              <div className="w-full px-3 py-2 rounded-lg bg-[#EBF2DE] border border-[#B8CCA0] flex flex-wrap justify-between gap-2 text-xs font-bold text-[#1F4E23] tabular-nums">
                <span>Producto: {formatCurrency(previewProd)}</span>
                <span>Servicio: {formatCurrency(previewServ)}</span>
                <span>Total: {formatCurrency(previewProd + previewServ)}</span>
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block font-semibold text-[#334155] mb-1">Observaciones</label>
              <input
                type="text"
                value={form.observaciones}
                onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                placeholder="Notas adicionales..."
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
              {saving
                ? 'Guardando...'
                : editingId
                ? 'Actualizar Aplicación y Desglose'
                : 'Guardar Aplicación y Desglose'}
            </button>
          </div>

          <FormulaCalculatorModal
            open={laborCalcOpen}
            onClose={() => setLaborCalcOpen(false)}
            title="Calculadora de Fórmulas — Aplicación"
            targets={[
              { key: 'cantidadProducto', label: 'Cantidad producto', currentValue: form.cantidadProducto },
              { key: 'precioUnitarioProducto', label: 'Precio producto (RD$)', currentValue: form.precioUnitarioProducto },
              { key: 'areaTratada', label: 'Área tratada (ta)', currentValue: form.areaTratada },
              { key: 'tarifaServicioPorTarea', label: 'Tarifa servicio / ta', currentValue: form.tarifaServicioPorTarea },
              { key: 'dosis', label: 'Dosis', currentValue: form.dosis },
            ]}
            defaultTargetKey="cantidadProducto"
            onApply={(result, _formula, targetKey) => {
              setForm((prev) => ({
                ...prev,
                [targetKey || 'cantidadProducto']: result,
              }));
            }}
          />
        </form>
      )}

      {postSaveVoucher && (
        <div className="bg-[#DCF0DF]/45 border border-[#0A3D1F]/30 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-[#0A3D1F] shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-[#0A3D1F]">
                Aplicación guardada — ¿Deseas generar el recibo de pago para el proveedor?
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                {postSaveVoucher.receiptNumber && (
                  <span className="font-bold text-[#0A3D1F] mr-1.5">
                    [{postSaveVoucher.receiptNumber}]
                  </span>
                )}
                {postSaveVoucher.proveedor} · {postSaveVoucher.modalidadAplicacion} ·{' '}
                <strong className="tabular-nums">{formatCurrency(postSaveVoucher.totalAmount)}</strong>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void issueAndExportReceiptPdf(postSaveVoucher, BUILT_IN_GOSEN_TEMPLATE).then(
                  (issued) => {
                    if (issued) {
                      setPostSaveVoucher((prev) =>
                        prev
                          ? { ...prev, id: issued.id, receiptNumber: issued.receiptNumber, issuedAt: issued.createdAt }
                          : prev
                      );
                      onReceiptIssued?.(issued);
                    }
                  }
                );
              }}
              className="min-h-[38px] px-3 rounded-lg bg-[#0A3D1F] hover:bg-[#114C20] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Descargar PDF 8.5×11
            </button>
            <button
              type="button"
              onClick={() => {
                void issueAndExportReceiptExcel(postSaveVoucher, BUILT_IN_GOSEN_TEMPLATE).then(
                  (issued) => {
                    if (issued) {
                      setPostSaveVoucher((prev) =>
                        prev
                          ? { ...prev, id: issued.id, receiptNumber: issued.receiptNumber, issuedAt: issued.createdAt }
                          : prev
                      );
                      onReceiptIssued?.(issued);
                    }
                  }
                );
              }}
              className="min-h-[38px] px-3 rounded-lg border border-[#0A3D1F] bg-white hover:bg-[#DCF0DF]/40 text-[#0A3D1F] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Descargar Excel
            </button>
            {onOpenReceiptVoucher && (
              <button
                type="button"
                onClick={() => onOpenReceiptVoucher(postSaveVoucher)}
                className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Editar / Ver Plantilla
              </button>
            )}
            <button
              type="button"
              onClick={() => setPostSaveVoucher(null)}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-white cursor-pointer"
              aria-label="Cerrar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-[#D4DFC1] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#1F4E23] text-white">
                <th className="text-left px-3 py-2.5 font-semibold">Fecha</th>
                <th className="text-left px-3 py-2.5 font-semibold">Finca / Campo</th>
                <th className="text-left px-3 py-2.5 font-semibold">Producto / Ingrediente</th>
                <th className="text-right px-3 py-2.5 font-semibold">Cantidad</th>
                <th className="text-right px-3 py-2.5 font-semibold">Área (ta)</th>
                <th className="text-left px-3 py-2.5 font-semibold">Equipo</th>
                <th className="text-right px-3 py-2.5 font-semibold">Costo Producto</th>
                <th className="text-right px-3 py-2.5 font-semibold">Costo Servicio</th>
                <th className="text-right px-3 py-2.5 font-semibold">Total</th>
                <th className="text-center px-3 py-2.5 font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[#64748B]">
                    Sin aplicaciones registradas.
                  </td>
                </tr>
              ) : (
                filtered.map((a) => {
                  const farmIdx = farms.findIndex((f) => f.id === a.fincaId);
                  const farmDisplay =
                    farmIdx >= 0
                      ? getFarmDisplayName(farms[farmIdx], farmIdx)
                      : a.fincaNombre || 'Sin nombre';
                  return (
                  <tr
                    key={a.id}
                    onClick={() => {
                      if (canWrite) openEdit(a);
                    }}
                    title={canWrite ? 'Toca para editar esta aplicación' : undefined}
                    className={`hover:bg-[#F9FAF5] ${canWrite ? 'cursor-pointer' : ''}`}
                  >
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                      {formatDateDisplay(a.fecha)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[#1F4E23]">{farmDisplay}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {a.campo || 'General'} · {a.variedad || '—'}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[#1E293B]">{a.productoComercial}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {a.categoriaProducto}
                        {a.ingredienteActivo ? ` · ${a.ingredienteActivo}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {formatNumber(a.cantidadProducto, 1)} {a.unidadProducto}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatNumber(a.areaTratada, 1)}
                    </td>
                    <td className="px-3 py-2 text-[#475569]">{a.equipoUtilizado || '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">
                      {formatCurrency(a.costoProducto)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-[#4E7428]">
                      {formatCurrency(a.costoServicio)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-bold text-[#1E293B]">
                      {formatCurrency(a.costoTotal)}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        {onOpenReceiptVoucher && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onOpenReceiptVoucher(buildVoucherFromApplication(a, farms));
                            }}
                            title="Generar recibo / constancia de pago 8.5×11"
                            className="px-2 py-1 rounded-lg bg-[#DCF0DF]/70 hover:bg-[#DCF0DF] border border-[#0A3D1F]/25 text-[#0A3D1F] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Recibo</span>
                          </button>
                        )}
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                openEdit(a);
                              }}
                              title="Editar aplicación y gastos vinculados"
                              className="px-2.5 py-1 rounded-lg bg-[#EBF2DE] hover:bg-[#D8E7BF] border border-[#B8CCA0] text-[#1F4E23] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setPendingDelete(a);
                              }}
                              title="Eliminar aplicación y gastos vinculados"
                              className="p-1.5 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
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
        title="Eliminar aplicación agrícola"
        message={
          pendingDelete
            ? `¿Deseas realmente eliminar la aplicación "${pendingDelete.productoComercial}" (${formatCurrency(
                pendingDelete.costoTotal
              )}, ${formatDateDisplay(pendingDelete.fecha)}) y sus gastos vinculados?`
            : ''
        }
        confirmLabel="Sí, eliminar aplicación"
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteApplication}
      />

      <StageDuplicateModal
        isOpen={Boolean(pendingStageDup)}
        rule={pendingStageDup?.rule || null}
        questionPrompt={pendingStageDup?.questionPrompt || ''}
        matches={pendingStageDup?.matches || []}
        loading={saving}
        canLearnRule={canWrite}
        onConfirmSupplement={() => void submitApplicationPayload(true, false)}
        onMarkRepeatableAndSave={() => void submitApplicationPayload(true, true)}
        onCancel={() => setPendingStageDup(null)}
      />
    </div>
  );
};
