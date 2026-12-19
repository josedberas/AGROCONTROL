import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Camera,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Landmark,
  Mic,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CalcNumberInput, FormulaCalculatorModal } from './FormulaCalculator';
import { ConfirmDialog } from './ConfirmDialog';
import { StageDuplicateModal } from './StageDuplicateModal';
import {
  EXPENSE_CATEGORIES,
  Expense,
  ExpenseDrilldownFilter,
  Farm,
  FinancingConfig,
  FinancingOverrideMode,
  IssuedReceiptRecord,
  ReceiptVoucherData,
  StageActivityRule,
  StageDuplicateMatch,
} from '../types/agro';
import { api } from '../utils/api';
import {
  DEFAULT_FINANCING_CONFIG,
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
  resolveExpenseFinancingInterest,
} from '../utils/agroCalculations';
import { PdfReportType } from '../utils/pdfGenerator';
import {
  issueAndExportReceiptExcel,
  issueAndExportReceiptPdf,
} from '../utils/receiptExport';
import { BUILT_IN_GOSEN_TEMPLATE, buildVoucherFromExpenses } from '../utils/receiptTemplates';

interface GlobalInvoiceBreakdownLine {
  index: number;
  summaryText: string;
  quantityLabel?: string;
  productName: string;
  unitPriceLabel?: string;
  subtotalLabel?: string;
  categoryLabel?: string;
}

function extractGlobalInvoiceBreakdown(observaciones?: string | null): GlobalInvoiceBreakdownLine[] {
  const raw = String(observaciones || '').trim();
  if (!raw) return [];
  const match = raw.match(/Detalle factura:\s*([\s\S]*?)(?:\s*\|\s*Notas OCR:|$)/i);
  if (!match || !match[1]) return [];
  const segment = match[1].trim();
  if (!segment) return [];

  const parts = segment
    .split(/\s*;\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  return parts.map((part, idx) => {
    const cleaned = part.replace(/^\d+\)\s*/, '');
    const catMatch = cleaned.match(/\[([^\]]+)\]\s*$/);
    const categoryLabel = catMatch ? catMatch[1].trim() : undefined;
    const withoutCat = catMatch ? cleaned.slice(0, catMatch.index).trim() : cleaned;
    const priceMatch = withoutCat.match(/@\s*(RD\$[\d,.]+)\s*=\s*(RD\$[\d,.]+)\s*$/i);
    const productCore = priceMatch ? withoutCat.slice(0, priceMatch.index).trim() : withoutCat;
    return {
      index: idx + 1,
      summaryText: cleaned,
      productName: productCore,
      unitPriceLabel: priceMatch ? priceMatch[1] : undefined,
      subtotalLabel: priceMatch ? priceMatch[2] : undefined,
      categoryLabel,
    };
  });
}

interface ExpensesViewProps {
  expenses: Expense[];
  farms: Farm[];
  financingConfig?: FinancingConfig | null;
  selectedFarmId: string;
  canWrite: boolean;
  onRefresh: () => void;
  onOpenVoice: () => void;
  onOpenCamera: () => void;
  onOpenPdf: (type: PdfReportType) => void;
  onOpenFinancingModule?: () => void;
  onOpenReceiptVoucher?: (voucher: ReceiptVoucherData) => void;
  onReceiptIssued?: (receipt: IssuedReceiptRecord) => void;
  drilldownFilter?: ExpenseDrilldownFilter | null;
  onClearDrilldown?: () => void;
  initialShowForm?: boolean;
}

export const ExpensesView: React.FC<ExpensesViewProps> = ({
  expenses,
  farms,
  financingConfig,
  selectedFarmId,
  canWrite,
  onRefresh,
  onOpenVoice,
  onOpenCamera,
  onOpenPdf,
  onOpenFinancingModule,
  onOpenReceiptVoucher,
  onReceiptIssued,
  drilldownFilter,
  onClearDrilldown,
  initialShowForm = false,
}) => {
  const effectiveFinancingConfig = financingConfig || DEFAULT_FINANCING_CONFIG;
  const isFarmIsolated = Boolean(selectedFarmId && selectedFarmId !== 'all');
  const activeIsolatedFarm = isFarmIsolated
    ? farms.find((f) => f.id === selectedFarmId) || null
    : null;

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [farmFilter, setFarmFilter] = useState<string>(selectedFarmId || 'all');
  const [campoFilter, setCampoFilter] = useState<string>('all');
  const [showForm, setShowForm] = useState(initialShowForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [detailModalExpense, setDetailModalExpense] = useState<Expense | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [descCalcOpen, setDescCalcOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<Set<string>>(new Set());
  const [postSaveVoucher, setPostSaveVoucher] = useState<ReceiptVoucherData | null>(null);
  const [pendingStageDup, setPendingStageDup] = useState<{
    rule: StageActivityRule | null;
    questionPrompt: string;
    matches: StageDuplicateMatch[];
  } | null>(null);

  const defaultFarm = farms.find((f) => f.id === (farmFilter !== 'all' ? farmFilter : farms[0]?.id)) || farms[0];

  const [form, setForm] = useState({
    fecha: new Date().toISOString().slice(0, 10),
    fincaId: defaultFarm?.id || '',
    campo: '',
    etapa: defaultFarm?.etapaActual || '',
    variedad: '',
    actividad: '',
    categoria: 'Otros gastos',
    descripcion: '',
    proveedor: '',
    cantidad: 1,
    unidad: 'unidad',
    precioUnitario: 0,
    importe: 0,
    numeroFactura: '',
    observaciones: '',
    financingMode: 'inherit' as FinancingOverrideMode,
    financingRatePct: String((financingConfig?.defaultRatePct ?? 1.5)),
    financingReason: '',
  });

  useEffect(() => {
    setFarmFilter(selectedFarmId || 'all');
    setCampoFilter(
      drilldownFilter?.strictCampo && drilldownFilter?.campo
        ? drilldownFilter.campo
        : 'all'
    );
    if (!editingIdRef.current && selectedFarmId && selectedFarmId !== 'all') {
      const target = farms.find((f) => f.id === selectedFarmId);
      setForm((prev) => ({
        ...prev,
        fincaId: selectedFarmId,
        campo: '',
        etapa: target?.etapaActual ?? '',
      }));
    }
  }, [selectedFarmId, farms, drilldownFilter]);

  useEffect(() => {
    if (!drilldownFilter) return;
    setSearch(drilldownFilter.searchQuery ? drilldownFilter.searchQuery : '');
    setCampoFilter(
      drilldownFilter.strictCampo && drilldownFilter.campo
        ? drilldownFilter.campo
        : 'all'
    );
    if (drilldownFilter.categories.length === 1) {
      setCatFilter(drilldownFilter.categories[0]);
    } else {
      setCatFilter('all');
    }
  }, [drilldownFilter]);

  useEffect(() => {
    if (initialShowForm) {
      setShowForm(true);
    }
  }, [initialShowForm]);

  const allCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...EXPENSE_CATEGORIES,
          ...expenses.map((e) => e.categoria).filter(Boolean),
        ])
      ),
    [expenses]
  );

  const allLabors = useMemo(
    () =>
      Array.from(
        new Set([
          'Preparación de terreno',
          'Fangueo / Nivelación',
          'Siembra',
          'Resiembra',
          'Fertilización',
          'Fumigación / Aplicación',
          'Limpieza manual / Deshierbe',
          'Manejo de agua / Riego',
          'Cosecha / Corte',
          'Acarreo / Transporte',
          ...EXPENSE_CATEGORIES,
          ...expenses.map((e) => e.actividad).filter(Boolean),
        ])
      ),
    [expenses]
  );

  const allVariedades = useMemo(() => {
    const scopedFarms =
      isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms;
    const scopedExpenses = isFarmIsolated
      ? expenses.filter((e) => e.fincaId === selectedFarmId)
      : expenses;
    return Array.from(
      new Set(
        [
          ...scopedFarms.flatMap((f) => f.variedades),
          ...scopedFarms.flatMap((f) => f.campos.map((c) => c.variedad)),
          ...scopedExpenses.map((e) => e.variedad).filter(Boolean),
        ].filter(Boolean)
      )
    );
  }, [farms, expenses, isFarmIsolated, activeIsolatedFarm, selectedFarmId]);

  const allEtapas = useMemo(() => {
    const scopedFarms =
      isFarmIsolated && activeIsolatedFarm ? [activeIsolatedFarm] : farms;
    const scopedExpenses = isFarmIsolated
      ? expenses.filter((e) => e.fincaId === selectedFarmId)
      : expenses;
    return Array.from(
      new Set(
        [
          '1ra Etapa',
          '2da Etapa',
          '3ra Etapa',
          ...scopedFarms.map((f) => f.etapaActual),
          ...scopedFarms.flatMap((f) => f.campos.map((c) => c.etapa)),
          ...scopedExpenses.map((e) => e.etapa),
        ].filter(Boolean)
      )
    );
  }, [farms, expenses, isFarmIsolated, activeIsolatedFarm, selectedFarmId]);

  const allUnidades = useMemo(
    () =>
      Array.from(
        new Set([
          'unidad',
          'funda',
          'saco',
          'litro',
          'galón',
          'tarea',
          'jornal',
          'hora',
          'quintal',
          ...expenses.map((e) => e.unidad),
        ].filter(Boolean))
      ),
    [expenses]
  );

  const availableCampoOptions = useMemo(() => {
    const targetFarm =
      farmFilter !== 'all' ? farms.find((f) => f.id === farmFilter) || null : null;
    const names = new Set<string>();
    targetFarm?.campos.forEach((c) => {
      if (c.nombre.trim()) names.add(c.nombre.trim());
    });
    expenses
      .filter((e) => (farmFilter === 'all' ? true : e.fincaId === farmFilter))
      .forEach((e) => {
        if (e.campo && e.campo.trim()) names.add(e.campo.trim());
      });
    return Array.from(names);
  }, [farms, expenses, farmFilter]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      const effectiveFarmFilter =
        drilldownFilter?.fincaId && drilldownFilter.fincaId !== 'all'
          ? drilldownFilter.fincaId
          : farmFilter;
      if (effectiveFarmFilter !== 'all' && e.fincaId !== effectiveFarmFilter) return false;
      if (campoFilter !== 'all' && (e.campo || 'General') !== campoFilter) return false;
      if (drilldownFilter) {
        if (drilldownFilter.expenseId && e.id !== drilldownFilter.expenseId) return false;
        if (
          drilldownFilter.categories.length > 0 &&
          !drilldownFilter.categories.includes(e.categoria || 'Otros gastos')
        ) {
          return false;
        }
        if (
          drilldownFilter.excludeCategories &&
          drilldownFilter.excludeCategories.length > 0 &&
          drilldownFilter.excludeCategories.includes(e.categoria || 'Otros gastos')
        ) {
          return false;
        }
        if (
          drilldownFilter.activity &&
          (e.actividad || e.categoria) !== drilldownFilter.activity
        ) {
          return false;
        }
        if (drilldownFilter.campo && campoFilter === 'all') {
          if (drilldownFilter.strictCampo) {
            if (
              (e.campo || '').trim().toLowerCase() !==
              drilldownFilter.campo.trim().toLowerCase()
            ) {
              return false;
            }
          } else if (
            e.campo &&
            e.campo.trim().toLowerCase() !== drilldownFilter.campo.trim().toLowerCase()
          ) {
            return false;
          }
        }
        if (drilldownFilter.etapa && e.etapa && e.etapa !== drilldownFilter.etapa) {
          return false;
        }
        if (
          drilldownFilter.variedad &&
          e.variedad &&
          !e.variedad.toLowerCase().includes(drilldownFilter.variedad.toLowerCase())
        ) {
          return false;
        }
        const itemDate = (e.fecha || '').slice(0, 10);
        if (drilldownFilter.fechaInicio && itemDate && itemDate < drilldownFilter.fechaInicio) {
          return false;
        }
        if (drilldownFilter.fechaFin && itemDate && itemDate > drilldownFilter.fechaFin) {
          return false;
        }
      } else if (catFilter !== 'all' && e.categoria !== catFilter) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          e.descripcion.toLowerCase().includes(q) ||
          e.proveedor.toLowerCase().includes(q) ||
          e.categoria.toLowerCase().includes(q) ||
          e.actividad.toLowerCase().includes(q) ||
          e.numeroFactura.toLowerCase().includes(q) ||
          e.fincaNombre.toLowerCase().includes(q) ||
          (e.campo || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [expenses, farmFilter, campoFilter, catFilter, search, drilldownFilter]);

  const totalFiltered = filteredExpenses.reduce((s, e) => s + e.importe, 0);

  const openEdit = (exp: Expense) => {
    setEditingId(exp.id);
    const existingOverride = effectiveFinancingConfig.expenseOverrides?.[exp.id];
    setForm({
      fecha: exp.fecha,
      fincaId: exp.fincaId,
      campo: exp.campo,
      etapa: exp.etapa,
      variedad: exp.variedad || '',
      actividad: exp.actividad,
      categoria: exp.categoria,
      descripcion: exp.descripcion,
      proveedor: exp.proveedor,
      cantidad: exp.cantidad,
      unidad: exp.unidad,
      precioUnitario: exp.precioUnitario,
      importe: exp.importe,
      numeroFactura: exp.numeroFactura,
      observaciones: exp.observaciones,
      financingMode: existingOverride?.mode || 'inherit',
      financingRatePct:
        existingOverride?.ratePct !== null && existingOverride?.ratePct !== undefined
          ? String(existingOverride.ratePct)
          : String(effectiveFinancingConfig.defaultRatePct),
      financingReason: existingOverride?.reason || '',
    });
    setShowForm(true);
    setError(null);
  };

  const resetForm = () => {
    setEditingId(null);
    const f = farms.find((x) => x.id === (farmFilter !== 'all' ? farmFilter : farms[0]?.id)) || farms[0];
    setForm({
      fecha: new Date().toISOString().slice(0, 10),
      fincaId: f?.id || '',
      campo: '',
      etapa: f?.etapaActual || '',
      variedad: '',
      actividad: '',
      categoria: 'Otros gastos',
      descripcion: '',
      proveedor: '',
      cantidad: 1,
      unidad: 'unidad',
      precioUnitario: 0,
      importe: 0,
      numeroFactura: '',
      observaciones: '',
      financingMode: 'inherit',
      financingRatePct: String(effectiveFinancingConfig.defaultRatePct),
      financingReason: '',
    });
  };

  const submitExpensePayload = async (confirmDup = false, learnRepeatable = false) => {
    setSaving(true);
    setError(null);
    try {
      const {
        financingMode,
        financingRatePct,
        financingReason,
        ...expenseFields
      } = form;
      const shouldSendFinancingOverride =
        expenseFields.categoria !== 'Financiamiento' &&
        (Boolean(editingId) || financingMode !== 'inherit');
      const payload = {
        ...expenseFields,
        actividad: expenseFields.actividad.trim() || expenseFields.categoria.trim(),
        importe: Number(expenseFields.importe),
        confirmDuplicate: confirmDup,
        learnRepeatable,
        stageRuleId: pendingStageDup?.rule?.id,
        stageRuleLabel: pendingStageDup?.rule?.label,
        ...(shouldSendFinancingOverride
          ? {
              financingOverride: {
                mode: financingMode,
                ratePct:
                  financingMode === 'custom_rate'
                    ? Math.max(0, Number(financingRatePct) || 0)
                    : null,
                reason: financingReason,
              },
            }
          : {}),
      };
      if (editingId) {
        const res = await api.updateExpense(editingId, payload);
        if (res?.expense) {
          setPostSaveVoucher(buildVoucherFromExpenses([res.expense], farms));
        }
      } else {
        const res = await api.createExpense(payload);
        if (res?.expense) {
          setPostSaveVoucher(buildVoucherFromExpenses([res.expense], farms));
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
      } else if (err?.duplicate) {
        setError(`${err.message} Si deseas guardarlo de todas formas, presiona "Guardar como duplicado confirmado".`);
      } else {
        setError(err?.message || 'Error al guardar gasto.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent, confirmDup = false) => {
    e.preventDefault();
    await submitExpensePayload(confirmDup, false);
  };

  const confirmDeleteExpense = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteExpense(pendingDelete.id);
      setPendingDelete(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar gasto.');
    } finally {
      setDeleting(false);
    }
  };

  const formFarm = farms.find((f) => f.id === form.fincaId);

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="bg-[#EBF2DE] border border-[#C6D4B0] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#1F4E23]">
            Registro y Control de Gastos
          </h2>
          <p className="text-xs text-[#475569] tabular-nums">
            {filteredExpenses.length} registros · Total filtrado:{' '}
            <strong className="text-[#1F4E23]">{formatCurrency(totalFiltered)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <>
              <button
                onClick={onOpenVoice}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#4E7428] hover:bg-[#3F601E] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Voz
              </button>
              <button
                onClick={onOpenCamera}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#4E7428] hover:bg-[#3F601E] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                Factura
              </button>
              <button
                onClick={() => {
                  resetForm();
                  setShowForm((v) => !v);
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-white border border-[#4E7428] text-[#1F4E23] text-xs font-bold flex items-center gap-1.5 hover:bg-[#F4F8EC] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {showForm ? 'Cerrar formulario' : 'Nuevo gasto manual'}
              </button>
            </>
          )}
          {onOpenFinancingModule && (
            <button
              type="button"
              onClick={onOpenFinancingModule}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-[#B8CCA0] text-[#114C20] text-xs font-bold flex items-center gap-1.5 hover:bg-[#F4F8EC] cursor-pointer"
            >
              <Landmark className="w-4 h-4" />
              Intereses ({effectiveFinancingConfig.enabled ? `${formatNumber(effectiveFinancingConfig.defaultRatePct, 2)}%` : 'Inactivo'})
            </button>
          )}
          <button
            onClick={() => onOpenPdf('gastos_detallados')}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            GENERAR INFORME PDF
          </button>
        </div>
      </div>

      {/* Manual Expense Form (Inline when creating, centered modal when editing an existing expense) */}
      {showForm && canWrite && (() => {
        const isEditMode = Boolean(editingId);
        const closeExpenseForm = () => {
          resetForm();
          setShowForm(false);
          setError(null);
        };
        const formCard = (
          <form
            onSubmit={(e) => handleSubmit(e, false)}
            onClick={(e) => e.stopPropagation()}
            className={`bg-white border border-[#B8CCA0] rounded-xl p-4 sm:p-5 space-y-3 ${
              isEditMode ? 'w-full max-w-4xl shadow-2xl my-auto max-h-[92vh] overflow-y-auto' : ''
            }`}
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5 gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-[#1F4E23]">
                  {isEditMode ? 'Editar Gasto Registrado' : 'Nuevo Gasto Agrícola'}
                </h3>
                {isEditMode && (
                  <p className="text-[11px] text-[#475569]">
                    Modifica cualquier dato que necesites corregir y presiona Actualizar Gasto.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeExpenseForm}
                aria-label="Cerrar formulario"
                className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC] flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Cancelar
              </button>
            </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex flex-col gap-2">
              <span>{error}</span>
              {error.includes('duplicada') && (
                <button
                  type="button"
                  onClick={(e) => handleSubmit(e as any, true)}
                  className="self-start px-3 py-1 rounded bg-red-700 text-white font-semibold cursor-pointer"
                >
                  Guardar como duplicado confirmado
                </button>
              )}
            </div>
          )}

          <datalist id="expenses-campos-list">
            {Array.from(
              new Set([
                ...(formFarm?.campos.map((c) => c.nombre) || []),
                ...expenses.filter((x) => x.fincaId === form.fincaId).map((x) => x.campo),
              ].filter(Boolean))
            ).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <datalist id="expenses-cats-list">
            {allCategories.map((cat) => (
              <option key={cat} value={cat} />
            ))}
          </datalist>
          <datalist id="expenses-labors-list">
            {allLabors.map((lab) => (
              <option key={lab} value={lab} />
            ))}
          </datalist>
          <datalist id="expenses-variedades-list">
            {allVariedades.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id="expenses-etapas-list">
            {allEtapas.map((et) => (
              <option key={et} value={et} />
            ))}
          </datalist>
          <datalist id="expenses-unidades-list">
            {allUnidades.map((u) => (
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
                Finca *{isFarmIsolated ? ' (pestaña activa)' : ''}
              </label>
              <select
                required
                disabled={isFarmIsolated && !editingId}
                value={isFarmIsolated && !editingId ? selectedFarmId : form.fincaId}
                onChange={(e) => {
                  const f = farms.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    fincaId: e.target.value,
                    campo: '',
                    etapa: f?.etapaActual ?? form.etapa,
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
                list="expenses-campos-list"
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
                  }));
                }}
                placeholder="General o elige campo de la finca..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Categoría *</label>
              <input
                type="text"
                required
                list="expenses-cats-list"
                value={form.categoria}
                onChange={(e) =>
                  setForm({
                    ...form,
                    categoria: e.target.value,
                  })
                }
                placeholder="Elige o escribe una categoría..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Labor / Actividad (libre)
              </label>
              <input
                type="text"
                list="expenses-labors-list"
                value={form.actividad}
                onChange={(e) => setForm({ ...form, actividad: e.target.value })}
                placeholder="Escribe cualquier labor personalizada..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Etapa</label>
              <input
                type="text"
                list="expenses-etapas-list"
                value={form.etapa}
                onChange={(e) => setForm({ ...form, etapa: e.target.value })}
                placeholder="Ej. 1ra Etapa (libre)"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Variedad</label>
              <input
                type="text"
                list="expenses-variedades-list"
                value={form.variedad}
                onChange={(e) => setForm({ ...form, variedad: e.target.value })}
                placeholder="Escribe libremente..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">No. Factura</label>
              <input
                type="text"
                value={form.numeroFactura}
                onChange={(e) => setForm({ ...form, numeroFactura: e.target.value })}
                placeholder="FAC-000"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div className="sm:col-span-2">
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
                placeholder="Ej. Urea 46%, limpieza de canales, renta de tierra..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">Proveedor</label>
              <input
                type="text"
                value={form.proveedor}
                onChange={(e) => setForm({ ...form, proveedor: e.target.value })}
                placeholder="Nombre comercial"
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Cantidad *</label>
              <CalcNumberInput
                required
                value={form.cantidad}
                calcTitle="Calculadora — Cantidad"
                onChangeValue={(nextQty) => {
                  setForm({
                    ...form,
                    cantidad: nextQty,
                    importe: Math.round(nextQty * Number(form.precioUnitario) * 100) / 100,
                  });
                }}
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Unidad (libre)</label>
              <input
                type="text"
                list="expenses-unidades-list"
                value={form.unidad}
                onChange={(e) => setForm({ ...form, unidad: e.target.value })}
                placeholder="funda, litro, tarea..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Precio unitario (RD$) *</label>
              <CalcNumberInput
                required
                value={form.precioUnitario}
                calcTitle="Calculadora — Precio Unitario"
                onChangeValue={(nextPrice) => {
                  setForm({
                    ...form,
                    precioUnitario: nextPrice,
                    importe: Math.round(Number(form.cantidad) * nextPrice * 100) / 100,
                  });
                }}
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Importe Total (RD$)</label>
              <CalcNumberInput
                value={form.importe}
                calcTitle="Calculadora — Importe Total"
                onChangeValue={(nextImp) => setForm({ ...form, importe: nextImp })}
                className="w-full px-2.5 py-2 border border-[#B8CCA0] rounded-lg bg-[#EBF2DE] font-bold text-[#1F4E23] tabular-nums"
              />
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

            {form.categoria !== 'Financiamiento' && (
              <div className="sm:col-span-2 lg:col-span-4 bg-[#FAFBF7] border border-[#D4DFC1] rounded-lg p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#1F4E23] flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5" />
                    Interés de Financiamiento para esta partida
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    {effectiveFinancingConfig.enabled
                      ? `Módulo activo (tasa base ${formatNumber(effectiveFinancingConfig.defaultRatePct, 2)}%)`
                      : 'Módulo automático actualmente deshabilitado (puedes preconfigurar esta partida)'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={form.financingMode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        financingMode: e.target.value as FinancingOverrideMode,
                      })
                    }
                    className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white font-semibold text-[#0F172A]"
                  >
                    <option value="inherit">Usar regla de renglón / finca</option>
                    <option value="exempt">Dejar esta partida EXENTA (0% sin interés)</option>
                    <option value="custom_rate">Asignar % personalizado a esta partida</option>
                  </select>

                  {form.financingMode === 'custom_rate' && (
                    <div className="flex items-center bg-white border border-[#114C20]/40 rounded-lg px-2.5 py-1.5">
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="100"
                        value={form.financingRatePct}
                        onChange={(e) =>
                          setForm({ ...form, financingRatePct: e.target.value })
                        }
                        className="w-full font-extrabold text-[#114C20] outline-none tabular-nums"
                      />
                      <span className="text-[#64748B] font-bold ml-1">%</span>
                    </div>
                  )}

                  {form.financingMode !== 'inherit' && (
                    <input
                      type="text"
                      maxLength={120}
                      value={form.financingReason}
                      onChange={(e) =>
                        setForm({ ...form, financingReason: e.target.value })
                      }
                      placeholder="Motivo (ej. semilla pagada al contado)"
                      className={`px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white ${
                        form.financingMode === 'exempt' ? 'sm:col-span-2' : ''
                      }`}
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={closeExpenseForm}
              className="min-h-[42px] px-4 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Guardando...' : editingId ? 'Actualizar Gasto' : 'Guardar Gasto'}
            </button>
          </div>
        </form>
        );
        return isEditMode ? (
          <div
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
            onClick={closeExpenseForm}
          >
            {formCard}
          </div>
        ) : (
          formCard
        );
      })()}

      <FormulaCalculatorModal
        open={descCalcOpen}
        onClose={() => setDescCalcOpen(false)}
        title="Calculadora de Fórmulas (Actividad / Gasto)"
        targets={[
          { key: 'cantidad', label: 'Cantidad', currentValue: form.cantidad },
          { key: 'precioUnitario', label: 'Precio unitario (RD$)', currentValue: form.precioUnitario },
          { key: 'importe', label: 'Importe Total (RD$)', currentValue: form.importe },
        ]}
        defaultTargetKey="cantidad"
        allowAppendDescription
        onApply={(result, formulaUsed, targetKey, appendToDesc) => {
          setForm((prev) => {
            const next = { ...prev };
            if (targetKey === 'precioUnitario') {
              next.precioUnitario = result;
              next.importe = Math.round(Number(prev.cantidad) * result * 100) / 100;
            } else if (targetKey === 'importe') {
              next.importe = result;
            } else {
              next.cantidad = result;
              next.importe = Math.round(result * Number(prev.precioUnitario) * 100) / 100;
            }
            if (appendToDesc && formulaUsed) {
              const note = `${formulaUsed} = ${result}`;
              next.descripcion = prev.descripcion.trim()
                ? `${prev.descripcion.trim()} (${note})`
                : `${prev.actividad || 'Cálculo'} (${note})`;
            }
            return next;
          });
        }}
      />

      {/* Drilldown Context Banner */}
      {drilldownFilter && (
        <div className="bg-[#E3F3DD] border border-[#96C782] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-extrabold text-[#114C20]">
              Origen de datos: {drilldownFilter.label}
            </div>
            <div className="text-[#334155] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>
                Mostrando <strong className="text-[#114C20]">{filteredExpenses.length}</strong>{' '}
                {filteredExpenses.length === 1 ? 'registro' : 'registros'} · Total en tabla:{' '}
                <strong className="text-[#114C20] tabular-nums">
                  {formatCurrency(totalFiltered)}
                </strong>
              </span>
              {(drilldownFilter.calculatedInterestAmount ?? 0) > 0 && (
                <span className="tabular-nums">
                  + Intereses módulo:{' '}
                  <strong className="text-[#114C20]">
                    {formatCurrency(drilldownFilter.calculatedInterestAmount || 0)}
                  </strong>{' '}
                  = Total inversión:{' '}
                  <strong className="text-[#114C20]">
                    {formatCurrency(
                      totalFiltered + (drilldownFilter.calculatedInterestAmount || 0)
                    )}
                  </strong>
                </span>
              )}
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
          <div className="flex flex-wrap items-center gap-2">
            {(drilldownFilter.categories.includes('Financiamiento') ||
              (drilldownFilter.calculatedInterestAmount ?? 0) > 0) &&
              onOpenFinancingModule && (
                <button
                  type="button"
                  onClick={onOpenFinancingModule}
                  className="px-3 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#0D3A18] text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Landmark className="w-3.5 h-3.5" />
                  Ver módulo de intereses
                </button>
              )}
            <button
              type="button"
              onClick={() => {
                setCatFilter('all');
                setCampoFilter('all');
                onClearDrilldown?.();
              }}
              className="px-3 py-1.5 rounded-lg bg-white border border-[#96C782] text-[#114C20] hover:bg-[#F7FBF3] font-bold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Ver todos los gastos
            </button>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div
        className={`bg-white border border-[#D4DFC1] rounded-lg p-3 grid grid-cols-1 ${
          availableCampoOptions.length > 0 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
        } gap-2.5 text-xs`}
      >
        <div className="relative">
          <Search className="w-4 h-4 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar descripción, proveedor, factura..."
            className="w-full pl-8 pr-3 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
          />
        </div>
        {isFarmIsolated && activeIsolatedFarm ? (
          <div className="px-2.5 py-2 border border-[#B8CCA0] rounded-lg bg-[#EBF2DE] text-[#1F4E23] font-bold flex items-center justify-between">
            <span>
              Finca abierta:{' '}
              {getFarmDisplayName(
                activeIsolatedFarm,
                farms.findIndex((x) => x.id === activeIsolatedFarm.id)
              )}
            </span>
            <span className="text-[10px] font-normal text-[#475569]">Aislada</span>
          </div>
        ) : (
          <select
            value={farmFilter}
            onChange={(e) => {
              setFarmFilter(e.target.value);
              setCampoFilter('all');
            }}
            className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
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
            className="px-2.5 py-2 border border-[#B8CCA0] rounded-lg bg-[#FAFBF7] text-[#1F4E23] font-semibold"
          >
            <option value="all">Todos los campos ({availableCampoOptions.length})</option>
            {availableCampoOptions.map((c) => (
              <option key={c} value={c}>
                Campo: {c}
              </option>
            ))}
          </select>
        )}
        <select
          value={catFilter}
          onChange={(e) => {
            onClearDrilldown?.();
            setCatFilter(e.target.value);
          }}
          className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
        >
          <option value="all">Todas las categorías</option>
          {allCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Post-save Receipt Prompt Banner */}
      {postSaveVoucher && (
        <div className="bg-[#DCF0DF]/45 border border-[#0A3D1F]/30 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-[#0A3D1F] shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-[#0A3D1F]">
                Gasto guardado — ¿Deseas generar la constancia de pago para el proveedor?
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                {postSaveVoucher.receiptNumber && (
                  <span className="font-bold text-[#0A3D1F] mr-1.5">
                    [{postSaveVoucher.receiptNumber}]
                  </span>
                )}
                {postSaveVoucher.proveedor} · {postSaveVoucher.fincasLabel} ·{' '}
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

      {/* Batch Selected Expenses Receipt Bar */}
      {selectedReceiptIds.size > 0 && onOpenReceiptVoucher && (
        <div className="bg-white border border-[#0A3D1F] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-sm">
          <div className="text-xs font-bold text-[#0A3D1F]">
            {selectedReceiptIds.size}{' '}
            {selectedReceiptIds.size === 1 ? 'gasto seleccionado' : 'gastos seleccionados'} para
            constancia de pago (8.5×11)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const chosen = filteredExpenses.filter((exp) =>
                  selectedReceiptIds.has(exp.id)
                );
                if (chosen.length > 0) {
                  onOpenReceiptVoucher(buildVoucherFromExpenses(chosen, farms));
                }
              }}
              className="min-h-[36px] px-3 rounded-lg bg-[#0A3D1F] hover:bg-[#114C20] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Generar Recibo Agrupado (PDF / Excel)
            </button>
            <button
              type="button"
              onClick={() => setSelectedReceiptIds(new Set())}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Limpiar selección
            </button>
          </div>
        </div>
      )}

      {/* Expenses Table */}
      <div className="bg-white border border-[#D4DFC1] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#1F4E23] text-white">
                {onOpenReceiptVoucher && (
                  <th className="w-9 px-2.5 py-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todos los gastos"
                      checked={
                        filteredExpenses.length > 0 &&
                        filteredExpenses.every((exp) => selectedReceiptIds.has(exp.id))
                      }
                      onChange={(ev) => {
                        if (ev.target.checked) {
                          setSelectedReceiptIds(new Set(filteredExpenses.map((x) => x.id)));
                        } else {
                          setSelectedReceiptIds(new Set());
                        }
                      }}
                      className="w-3.5 h-3.5 rounded accent-[#DCF0DF] cursor-pointer"
                    />
                  </th>
                )}
                <th className="text-left px-3 py-2.5 font-semibold">Fecha</th>
                <th className="text-left px-3 py-2.5 font-semibold">Finca / Campo</th>
                <th className="text-left px-3 py-2.5 font-semibold">Categoría / Labor</th>
                <th className="text-left px-3 py-2.5 font-semibold">Descripción y Proveedor</th>
                <th className="text-right px-3 py-2.5 font-semibold">Cantidad</th>
                <th className="text-right px-3 py-2.5 font-semibold">Precio</th>
                <th className="text-right px-3 py-2.5 font-semibold">Importe</th>
                <th className="text-center px-3 py-2.5 font-semibold">Origen / Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={onOpenReceiptVoucher ? 9 : 8} className="px-4 py-8 text-center text-[#64748B]">
                    No se encontraron gastos con los filtros actuales.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((e) => {
                  const farmIdx = farms.findIndex((f) => f.id === e.fincaId);
                  const farmDisplay =
                    farmIdx >= 0
                      ? getFarmDisplayName(farms[farmIdx], farmIdx)
                      : e.fincaNombre || 'Sin nombre';
                  const isHighlighted = drilldownFilter?.expenseId === e.id;
                  return (
                  <tr
                    key={e.id}
                    onClick={() => {
                      if (canWrite) openEdit(e);
                    }}
                    title={canWrite ? 'Toca para editar este gasto' : undefined}
                    className={`${
                      isHighlighted
                        ? 'bg-[#E3F3DD] ring-1 ring-inset ring-[#54AB2E]'
                        : 'hover:bg-[#F9FAF5]'
                    } ${canWrite ? 'cursor-pointer' : ''}`}
                  >
                    {onOpenReceiptVoucher && (
                      <td
                        className="px-2.5 py-2 text-center"
                        onClick={(ev) => ev.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={selectedReceiptIds.has(e.id)}
                          onChange={(ev) => {
                            const next = new Set(selectedReceiptIds);
                            if (ev.target.checked) next.add(e.id);
                            else next.delete(e.id);
                            setSelectedReceiptIds(next);
                          }}
                          aria-label={`Seleccionar gasto ${e.descripcion}`}
                          className="w-3.5 h-3.5 rounded accent-[#0A3D1F] cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                      {formatDateDisplay(e.fecha)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[#1F4E23]">{farmDisplay}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {e.campo || 'General'}
                        {e.etapa ? ` · ${e.etapa}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-medium text-[#334155]">
                      <div>{e.categoria}</div>
                      {e.actividad && e.actividad !== e.categoria && (
                        <div className="text-[11px] text-[#4E7428]">{e.actividad}</div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-[#1E293B]">{e.descripcion}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {e.proveedor || 'Sin proveedor'}
                        {e.numeroFactura ? ` · Fact: ${e.numeroFactura}` : ''}
                      </div>
                      {(() => {
                        const breakdown = extractGlobalInvoiceBreakdown(e.observaciones);
                        if (breakdown.length === 0) return null;
                        return (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setDetailModalExpense(e);
                            }}
                            className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DCF0DF] hover:bg-[#C6E5CC] border border-[#0A3D1F]/25 text-[10px] font-bold text-[#0A3D1F] cursor-pointer"
                          >
                            Ver detalle ({breakdown.length}{' '}
                            {breakdown.length === 1 ? 'producto' : 'productos'})
                          </button>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {formatNumber(e.cantidad, 1)} {e.unidad}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {formatCurrency(e.precioUnitario)}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-[#1E293B] tabular-nums whitespace-nowrap">
                      <div>{formatCurrency(e.importe)}</div>
                      {(() => {
                        const finRes = resolveExpenseFinancingInterest(e, effectiveFinancingConfig);
                        const hasOverride = Boolean(effectiveFinancingConfig.expenseOverrides?.[e.id]);
                        if (finRes.ruleSource === 'manual_financing') return null;
                        if (finRes.ratePct === 0 && (finRes.enabledForFarm || hasOverride)) {
                          return (
                            <div className="text-[10px] font-bold text-amber-700">
                              Interés: Exento (0%)
                            </div>
                          );
                        }
                        if (finRes.interestAmount > 0) {
                          return (
                            <div className="text-[10px] font-semibold text-[#114C20]">
                              +{formatNumber(finRes.ratePct, 2)}% int: {formatCurrency(finRes.interestAmount)}
                            </div>
                          );
                        }
                        if (hasOverride && finRes.ruleSource === 'disabled') {
                          const ov = effectiveFinancingConfig.expenseOverrides[e.id];
                          return (
                            <div className="text-[10px] font-semibold text-[#64748B]">
                              {ov.mode === 'exempt'
                                ? 'Regla partida: Exento 0%'
                                : `Regla partida: ${formatNumber(ov.ratePct ?? 0, 2)}%`}
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-center gap-1.5">
                        <span className="text-[10px] uppercase tracking-wide text-[#546559] font-semibold">
                          {e.sourceMethod}
                        </span>
                        {e.receiptImageData && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setReceiptPreview(e.receiptImageData || null);
                            }}
                            title="Ver fotografía de factura"
                            className="p-1.5 rounded hover:bg-[#EBF2DE] text-[#1F4E23] cursor-pointer"
                          >
                            <ImageIcon className="w-4 h-4" />
                          </button>
                        )}
                        {onOpenReceiptVoucher && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onOpenReceiptVoucher(buildVoucherFromExpenses([e], farms));
                            }}
                            title="Generar constancia de pago / recibo 8.5×11"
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
                                openEdit(e);
                              }}
                              title="Editar gasto"
                              className="px-2.5 py-1 rounded-lg bg-[#EBF2DE] hover:bg-[#D8E7BF] border border-[#B8CCA0] text-[#1F4E23] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setPendingDelete(e);
                              }}
                              title="Eliminar"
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

      {/* Receipt Image Lightbox */}
      {receiptPreview && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full overflow-hidden">
            <div className="bg-[#1F4E23] text-white px-4 py-2.5 flex items-center justify-between text-xs font-bold">
              <span>Comprobante Fotográfico Original</span>
              <button
                onClick={() => setReceiptPreview(null)}
                className="p-1 hover:bg-white/10 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 flex justify-center">
              <img
                src={receiptPreview}
                alt="Factura original"
                className="max-h-[75vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}

      {/* Global Invoice Itemized Breakdown Modal */}
      {detailModalExpense && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-t-2xl sm:rounded-xl w-full max-w-2xl max-h-[88dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="bg-[#0A3D1F] text-white px-4 py-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">
                  Detalle de Productos — Gasto Único Global
                </h3>
                <p className="text-[11px] text-[#DCE6CA]">
                  {detailModalExpense.proveedor || 'Sin proveedor'} ·{' '}
                  {formatDateDisplay(detailModalExpense.fecha)}
                  {detailModalExpense.numeroFactura
                    ? ` · Fact. #${detailModalExpense.numeroFactura}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailModalExpense(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              <div className="bg-white border border-[#CBD5E1] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-[#0F172A]">{detailModalExpense.descripcion}</div>
                  <div className="text-[11px] text-[#64748B]">
                    Categoría: {detailModalExpense.categoria} · Labor:{' '}
                    {detailModalExpense.actividad || '-'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-[#64748B] font-semibold">TOTAL ÚNICO GUARDADO</div>
                  <div className="text-base font-extrabold text-[#0A3D1F] tabular-nums">
                    {formatCurrency(detailModalExpense.importe)}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-[#CBD5E1] rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-[#0A3D1F] text-white">
                    <tr>
                      <th className="px-2.5 py-2 text-center">#</th>
                      <th className="px-2.5 py-2 text-left">Producto / Cantidad</th>
                      <th className="px-2.5 py-2 text-left">Categoría</th>
                      <th className="px-2.5 py-2 text-right">Precio</th>
                      <th className="px-2.5 py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {extractGlobalInvoiceBreakdown(detailModalExpense.observaciones).map((line) => (
                      <tr key={line.index}>
                        <td className="px-2.5 py-2 text-center font-semibold text-slate-500 tabular-nums">
                          {line.index}
                        </td>
                        <td className="px-2.5 py-2 font-medium text-slate-900">
                          {line.productName}
                        </td>
                        <td className="px-2.5 py-2 text-slate-600">
                          {line.categoryLabel || detailModalExpense.categoria}
                        </td>
                        <td className="px-2.5 py-2 text-right tabular-nums text-slate-700">
                          {line.unitPriceLabel || '-'}
                        </td>
                        <td className="px-2.5 py-2 text-right tabular-nums font-bold text-[#0A3D1F]">
                          {line.subtotalLabel || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {detailModalExpense.receiptImageData && (
                <div className="flex items-center justify-between bg-white border border-[#CBD5E1] rounded-lg p-2.5">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Foto original de la factura adjunta
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptPreview(detailModalExpense.receiptImageData || null);
                      setDetailModalExpense(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#EBF2DE] hover:bg-[#DCF0DF] text-[#0A3D1F] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Ver Foto Original
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title="Eliminar gasto"
        message={
          pendingDelete
            ? `¿Deseas realmente eliminar el gasto "${pendingDelete.descripcion || pendingDelete.categoria}" (${formatCurrency(
                pendingDelete.importe
              )}, ${formatDateDisplay(pendingDelete.fecha)})? Esta acción no se puede deshacer.`
            : ''
        }
        confirmLabel="Sí, eliminar gasto"
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteExpense}
      />

      <StageDuplicateModal
        isOpen={Boolean(pendingStageDup)}
        rule={pendingStageDup?.rule || null}
        questionPrompt={pendingStageDup?.questionPrompt || ''}
        matches={pendingStageDup?.matches || []}
        loading={saving}
        canLearnRule={canWrite}
        onConfirmSupplement={() => void submitExpensePayload(true, false)}
        onMarkRepeatableAndSave={() => void submitExpensePayload(true, true)}
        onCancel={() => setPendingStageDup(null)}
      />
    </div>
  );
};
