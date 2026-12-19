import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Landmark,
  Percent,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  Expense,
  ExpenseDrilldownFilter,
  Farm,
  FinancingCategoryRule,
  FinancingConfig,
  FinancingFarmSetting,
  FinancingOverrideMode,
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

interface FinancingModuleViewProps {
  expenses: Expense[];
  farms: Farm[];
  financingConfig?: FinancingConfig | null;
  selectedFarmId: string;
  canWrite: boolean;
  onRefresh: () => Promise<void> | void;
  onOpenExpenseDrilldown?: (drilldown: ExpenseDrilldownFilter) => void;
}

interface ExpenseRowDraft {
  mode: FinancingOverrideMode;
  ratePct: string;
  reason: string;
}

function cloneConfig(cfg?: FinancingConfig | null): FinancingConfig {
  const base = cfg || DEFAULT_FINANCING_CONFIG;
  return {
    enabled: Boolean(base.enabled),
    defaultRatePct: Number.isFinite(Number(base.defaultRatePct))
      ? Number(base.defaultRatePct)
      : 1.5,
    farmSettings: JSON.parse(JSON.stringify(base.farmSettings || {})),
    categoryRules: JSON.parse(JSON.stringify(base.categoryRules || {})),
    expenseOverrides: JSON.parse(JSON.stringify(base.expenseOverrides || {})),
    updatedAt: base.updatedAt || '',
  };
}

export const FinancingModuleView: React.FC<FinancingModuleViewProps> = ({
  expenses,
  farms,
  financingConfig,
  selectedFarmId,
  canWrite,
  onRefresh,
  onOpenExpenseDrilldown,
}) => {
  const isFarmIsolated = Boolean(selectedFarmId && selectedFarmId !== 'all');
  const [draft, setDraft] = useState<FinancingConfig>(() =>
    cloneConfig(financingConfig)
  );
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [savingExpenseId, setSavingExpenseId] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filters for individual partidas
  const [farmFilter, setFarmFilter] = useState<string>(selectedFarmId || 'all');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [ruleFilter, setRuleFilter] = useState<'all' | 'overridden' | 'exempt'>('all');
  const [search, setSearch] = useState('');

  // Inline editing state per expense row
  const [rowEdits, setRowEdits] = useState<Record<string, ExpenseRowDraft>>({});

  useEffect(() => {
    setDraft(cloneConfig(financingConfig));
  }, [financingConfig]);

  useEffect(() => {
    setFarmFilter(selectedFarmId || 'all');
  }, [selectedFarmId]);

  const isDirty = useMemo(() => {
    const serverSnapshot = cloneConfig(financingConfig);
    return (
      Boolean(draft.enabled) !== Boolean(serverSnapshot.enabled) ||
      Number(draft.defaultRatePct) !== Number(serverSnapshot.defaultRatePct) ||
      JSON.stringify(draft.farmSettings) !== JSON.stringify(serverSnapshot.farmSettings) ||
      JSON.stringify(draft.categoryRules) !== JSON.stringify(serverSnapshot.categoryRules)
    );
  }, [draft, financingConfig]);

  const visibleFarms = useMemo(() => {
    if (isFarmIsolated) {
      return farms.filter((f) => f.id === selectedFarmId);
    }
    return farms.filter((f) => f.nombre.trim() !== '');
  }, [farms, isFarmIsolated, selectedFarmId]);

  const scopedExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (isFarmIsolated && e.fincaId !== selectedFarmId) return false;
      if (!isFarmIsolated && farmFilter !== 'all' && e.fincaId !== farmFilter) {
        return false;
      }
      return true;
    });
  }, [expenses, isFarmIsolated, selectedFarmId, farmFilter]);

  const operationalExpenses = useMemo(
    () => scopedExpenses.filter((e) => e.categoria !== 'Financiamiento'),
    [scopedExpenses]
  );

  const manualFinancingExpenses = useMemo(
    () => scopedExpenses.filter((e) => e.categoria === 'Financiamiento'),
    [scopedExpenses]
  );

  const summary = useMemo(() => {
    let directBase = 0;
    let taxableBase = 0;
    let exemptBase = 0;
    let calculatedInterest = 0;
    let simulatedInterestIfEnabled = 0;

    const previewEnabledConfig: FinancingConfig = {
      ...draft,
      enabled: true,
    };

    for (const exp of operationalExpenses) {
      const amt = Number(exp.importe) || 0;
      directBase += amt;
      const res = resolveExpenseFinancingInterest(exp, draft);
      calculatedInterest += res.interestAmount;
      if (res.ratePct > 0) {
        taxableBase += amt;
      } else {
        exemptBase += amt;
      }

      const simRes = resolveExpenseFinancingInterest(exp, previewEnabledConfig);
      simulatedInterestIfEnabled += simRes.interestAmount;
    }

    const manualFinancing = manualFinancingExpenses.reduce(
      (s, e) => s + (Number(e.importe) || 0),
      0
    );

    return {
      directBase: Math.round(directBase * 100) / 100,
      taxableBase: Math.round(taxableBase * 100) / 100,
      exemptBase: Math.round(exemptBase * 100) / 100,
      calculatedInterest: Math.round(calculatedInterest * 100) / 100,
      simulatedInterestIfEnabled: Math.round(simulatedInterestIfEnabled * 100) / 100,
      manualFinancing: Math.round(manualFinancing * 100) / 100,
      totalFinancing: Math.round((manualFinancing + calculatedInterest) * 100) / 100,
    };
  }, [operationalExpenses, manualFinancingExpenses, draft]);

  const categoryRows = useMemo(() => {
    const categories = Array.from(
      new Set([
        ...EXPENSE_CATEGORIES.filter((c) => c !== 'Financiamiento'),
        ...operationalExpenses.map((e) => e.categoria).filter(Boolean),
      ])
    );

    return categories.map((cat) => {
      const items = operationalExpenses.filter((e) => e.categoria === cat);
      const totalMonto = items.reduce((s, e) => s + (Number(e.importe) || 0), 0);
      const totalInterest = items.reduce(
        (s, e) => s + resolveExpenseFinancingInterest(e, draft).interestAmount,
        0
      );
      const rule = draft.categoryRules[cat];
      const mode: 'default' | 'exempt' | 'custom' = rule?.exempt
        ? 'exempt'
        : rule && rule.ratePct !== null && rule.ratePct !== undefined
        ? 'custom'
        : 'default';

      return {
        categoria: cat,
        count: items.length,
        totalMonto: Math.round(totalMonto * 100) / 100,
        totalInterest: Math.round(totalInterest * 100) / 100,
        mode,
        customRatePct:
          rule && rule.ratePct !== null && rule.ratePct !== undefined
            ? rule.ratePct
            : draft.defaultRatePct,
      };
    });
  }, [operationalExpenses, draft]);

  const filteredPartidas = useMemo(() => {
    return operationalExpenses.filter((e) => {
      if (catFilter !== 'all' && e.categoria !== catFilter) return false;
      const override = draft.expenseOverrides[e.id];
      const res = resolveExpenseFinancingInterest(e, draft);
      if (ruleFilter === 'overridden' && !override) return false;
      if (
        ruleFilter === 'exempt' &&
        res.ruleSource !== 'expense_exempt' &&
        res.ruleSource !== 'category_exempt' &&
        res.ratePct !== 0
      ) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const hit =
          e.descripcion.toLowerCase().includes(q) ||
          e.actividad.toLowerCase().includes(q) ||
          e.categoria.toLowerCase().includes(q) ||
          e.proveedor.toLowerCase().includes(q) ||
          e.fincaNombre.toLowerCase().includes(q) ||
          (e.campo || '').toLowerCase().includes(q) ||
          e.numeroFactura.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [operationalExpenses, catFilter, ruleFilter, search, draft]);

  const showSuccess = (msg: string) => {
    setSaveFeedback(msg);
    window.setTimeout(() => {
      setSaveFeedback((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const handleSaveGlobalAndRules = async (overrideDraft?: FinancingConfig) => {
    if (!canWrite) return;
    const target = overrideDraft || draft;
    setSavingGlobal(true);
    setError(null);
    try {
      const res = await api.updateFinancingConfig({
        enabled: target.enabled,
        defaultRatePct: Math.max(0, Math.min(100, Number(target.defaultRatePct) || 0)),
        farmSettings: target.farmSettings,
        categoryRules: target.categoryRules,
        expenseOverrides: target.expenseOverrides,
      });
      setDraft(cloneConfig(res.config));
      await onRefresh();
      showSuccess('Configuración de financiamiento guardada');
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar la configuración de financiamiento.');
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleToggleMaster = async () => {
    if (!canWrite) return;
    const next = { ...draft, enabled: !draft.enabled };
    setDraft(next);
    await handleSaveGlobalAndRules(next);
  };

  const setFarmRule = (
    farmId: string,
    patch: Partial<FinancingFarmSetting>
  ) => {
    setDraft((prev) => {
      const nextFarmSettings = { ...prev.farmSettings };
      const current = nextFarmSettings[farmId] || { enabled: null, ratePct: null };
      const updated: FinancingFarmSetting = {
        enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
        ratePct: patch.ratePct !== undefined ? patch.ratePct : current.ratePct,
      };
      if (
        (updated.enabled === null || updated.enabled === undefined) &&
        (updated.ratePct === null || updated.ratePct === undefined)
      ) {
        delete nextFarmSettings[farmId];
      } else {
        nextFarmSettings[farmId] = updated;
      }
      return { ...prev, farmSettings: nextFarmSettings };
    });
  };

  const setCategoryRule = (
    categoria: string,
    mode: 'default' | 'exempt' | 'custom',
    ratePct?: number
  ) => {
    setDraft((prev) => {
      const nextCategoryRules = { ...prev.categoryRules };
      if (mode === 'default') {
        delete nextCategoryRules[categoria];
      } else if (mode === 'exempt') {
        const rule: FinancingCategoryRule = {
          exempt: true,
          ratePct: 0,
          updatedAt: new Date().toISOString(),
        };
        nextCategoryRules[categoria] = rule;
      } else {
        const val =
          ratePct !== undefined
            ? Math.max(0, Math.min(100, Number(ratePct) || 0))
            : prev.categoryRules[categoria]?.ratePct ?? prev.defaultRatePct;
        nextCategoryRules[categoria] = {
          exempt: false,
          ratePct: val,
          updatedAt: new Date().toISOString(),
        };
      }
      return { ...prev, categoryRules: nextCategoryRules };
    });
  };

  const getRowEditState = (exp: Expense): ExpenseRowDraft => {
    if (rowEdits[exp.id]) return rowEdits[exp.id];
    const existing = draft.expenseOverrides[exp.id];
    if (!existing) {
      return {
        mode: 'inherit',
        ratePct: String(draft.defaultRatePct),
        reason: '',
      };
    }
    return {
      mode: existing.mode,
      ratePct:
        existing.ratePct !== null && existing.ratePct !== undefined
          ? String(existing.ratePct)
          : String(draft.defaultRatePct),
      reason: existing.reason || '',
    };
  };

  const updateRowEditState = (
    exp: Expense,
    patch: Partial<ExpenseRowDraft>
  ) => {
    const current = getRowEditState(exp);
    const next = { ...current, ...patch };
    setRowEdits((prev) => ({ ...prev, [exp.id]: next }));
  };

  const savePartidaOverride = async (
    exp: Expense,
    explicitState?: ExpenseRowDraft
  ) => {
    if (!canWrite) return;
    const state = explicitState || getRowEditState(exp);
    setSavingExpenseId(exp.id);
    setError(null);
    try {
      const numericRate = Math.max(0, Math.min(100, Number(state.ratePct) || 0));
      const res = await api.updateFinancingExpenseOverride(exp.id, {
        mode: state.mode,
        ratePct: state.mode === 'custom_rate' ? numericRate : null,
        reason: state.reason,
      });
      setDraft(cloneConfig(res.config));
      setRowEdits((prev) => {
        const copy = { ...prev };
        delete copy[exp.id];
        return copy;
      });
      await onRefresh();
      showSuccess('Regla de partida actualizada');
    } catch (err: any) {
      setError(err?.message || 'Error al guardar ajuste de la partida.');
    } finally {
      setSavingExpenseId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Master Switch */}
      <div className="bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EBF2DE] text-[#114C20] flex items-center justify-center shrink-0">
                <Landmark className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-[#114C20] tracking-tight">
                  Módulo de Intereses por Financiamiento
                </h2>
                <p className="text-xs text-[#64748B]">
                  Habilita o deshabilita el cálculo automático, ajusta tasas mayores o menores y define exenciones por renglón o por partida individual.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {saveFeedback && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#114C20] bg-[#EBF2DE] px-3 py-1.5 rounded-lg">
                <Check className="w-3.5 h-3.5" />
                {saveFeedback}
              </span>
            )}

            <button
              type="button"
              disabled={!canWrite || savingGlobal}
              onClick={handleToggleMaster}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border transition-colors cursor-pointer disabled:opacity-60 ${
                draft.enabled
                  ? 'bg-[#114C20] text-white border-[#114C20] hover:bg-[#0D3A18]'
                  : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1] hover:bg-[#F1F5F9]'
              }`}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  draft.enabled ? 'bg-[#A7F3D0]' : 'bg-[#94A3B8]'
                }`}
              />
              {draft.enabled
                ? 'Interés Automático: HABILITADO'
                : 'Interés Automático: DESHABILITADO'}
            </button>

            {canWrite && isDirty && (
              <>
                <button
                  type="button"
                  disabled={savingGlobal}
                  onClick={() => setDraft(cloneConfig(financingConfig))}
                  className="px-3 py-2 rounded-xl text-xs font-bold text-[#475569] bg-white border border-[#DCE6D0] hover:bg-[#F8FAFC] flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Descartar
                </button>
                <button
                  type="button"
                  disabled={savingGlobal}
                  onClick={() => handleSaveGlobalAndRules()}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#114C20] hover:bg-[#0D3A18] flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingGlobal ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Global Rate Bar */}
        <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
              <Percent className="w-3.5 h-3.5 text-[#114C20]" />
              Tasa General de Financiamiento
            </div>
            <p className="text-[11px] text-[#64748B]">
              Se aplica a todas las partidas salvo que la finca, el renglón o la partida tenga una regla distinta.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-white border border-[#DCE6D0] rounded-lg px-2.5 py-1.5 focus-within:border-[#114C20]">
              <input
                type="number"
                step="0.05"
                min="0"
                max="100"
                disabled={!canWrite}
                value={draft.defaultRatePct}
                onChange={(e) => {
                  const val = e.target.value === '' ? 0 : Number(e.target.value);
                  setDraft((prev) => ({
                    ...prev,
                    defaultRatePct: Number.isFinite(val) ? Math.max(0, val) : 0,
                  }));
                }}
                className="w-20 text-sm font-extrabold text-[#114C20] bg-transparent outline-none tabular-nums"
              />
              <span className="text-xs font-bold text-[#64748B] ml-1">%</span>
            </div>

            <div className="flex items-center gap-1">
              {[0.75, 1.0, 1.5, 2.0, 2.5, 3.0].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={!canWrite}
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, defaultRatePct: preset }))
                  }
                  className={`px-2 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                    Number(draft.defaultRatePct) === preset
                      ? 'bg-[#114C20] text-white border-[#114C20]'
                      : 'bg-white text-[#475569] border-[#DCE6D0] hover:bg-[#F2F6EA]'
                  }`}
                >
                  {formatNumber(preset, preset % 1 === 0 ? 1 : 2)}%
                </button>
              ))}
            </div>

            {canWrite && (
              <button
                type="button"
                disabled={savingGlobal}
                onClick={() => handleSaveGlobalAndRules()}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#EBF2DE] text-[#114C20] hover:bg-[#DCE8C8] flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                Aplicar tasa
              </button>
            )}
          </div>
        </div>

        {/* Live KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => {
              if (onOpenExpenseDrilldown) {
                onOpenExpenseDrilldown({
                  label: 'Costos Operativos Directos (Base de Interés)',
                  categories: [],
                  excludeCategories: ['Financiamiento'],
                  fincaId: isFarmIsolated ? selectedFarmId : farmFilter,
                  sourceChartAmount: summary.directBase,
                  fromDashboardTotal: true,
                });
              } else {
                setCatFilter('all');
                setRuleFilter('all');
                document
                  .getElementById('financing-partidas-table')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }}
            title="Ver los gastos operativos que forman esta base"
            className="text-left bg-[#FAFBF7] hover:bg-[#F2F6EA] border border-[#DCE6D0] hover:border-[#8BAE5C] rounded-xl p-3 cursor-pointer transition-colors"
          >
            <div className="text-[11px] font-semibold text-[#64748B]">
              Costos Operativos Directos
            </div>
            <div className="text-lg font-extrabold text-[#0F172A] tabular-nums mt-0.5">
              {formatCurrency(summary.directBase)}
            </div>
            <div className="text-[11px] text-[#114C20] font-semibold mt-0.5">
              {operationalExpenses.length} partidas operativas · Ver gastos →
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setRuleFilter((prev) => (prev === 'exempt' ? 'all' : 'exempt'));
              document
                .getElementById('financing-partidas-table')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            title="Filtrar partidas exentas (0%) o ver todas en la tabla inferior"
            className="text-left bg-[#FAFBF7] hover:bg-[#F2F6EA] border border-[#DCE6D0] hover:border-[#8BAE5C] rounded-xl p-3 cursor-pointer transition-colors"
          >
            <div className="text-[11px] font-semibold text-[#64748B]">
              Base con Interés vs. Exenta
            </div>
            <div className="text-lg font-extrabold text-[#114C20] tabular-nums mt-0.5">
              {formatCurrency(summary.taxableBase)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">
              Exento (0%): {formatCurrency(summary.exemptBase)} · Clic para filtrar ↓
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setCatFilter('all');
              setRuleFilter('all');
              document
                .getElementById('financing-partidas-table')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            title="Ir al detalle partida por partida del interés calculado"
            className="text-left bg-[#FAFBF7] hover:bg-[#F2F6EA] border border-[#DCE6D0] hover:border-[#8BAE5C] rounded-xl p-3 cursor-pointer transition-colors"
          >
            <div className="text-[11px] font-semibold text-[#64748B]">
              Interés Calculado (Módulo)
            </div>
            <div className="text-lg font-extrabold text-[#047857] tabular-nums mt-0.5">
              {formatCurrency(summary.calculatedInterest)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">
              {draft.enabled
                ? 'Sumado al total de inversión · Ver partidas ↓'
                : `Simulación si habilitas: ${formatCurrency(summary.simulatedInterestIfEnabled)}`}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              if (summary.manualFinancing > 0 && onOpenExpenseDrilldown) {
                onOpenExpenseDrilldown({
                  label: 'Financiamiento Manual Registrado',
                  categories: ['Financiamiento'],
                  fincaId: isFarmIsolated ? selectedFarmId : farmFilter,
                  sourceChartAmount: summary.manualFinancing,
                });
              } else {
                setCatFilter('all');
                setRuleFilter('all');
                document
                  .getElementById('financing-partidas-table')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }}
            title="Ver partidas de financiamiento manual o desglose calculado"
            className="text-left bg-[#EBF2DE]/60 hover:bg-[#E2EDD1] border border-[#C6D9A7] hover:border-[#8BAE5C] rounded-xl p-3 cursor-pointer transition-colors"
          >
            <div className="text-[11px] font-bold text-[#114C20]">
              Financiamiento Total Neto
            </div>
            <div className="text-lg font-extrabold text-[#114C20] tabular-nums mt-0.5">
              {formatCurrency(summary.totalFinancing)}
            </div>
            <div className="text-[11px] text-[#334155] mt-0.5">
              Manual RD$: {formatNumber(summary.manualFinancing, 0)} + Módulo RD$:{' '}
              {formatNumber(summary.calculatedInterest, 0)}
            </div>
          </button>
        </div>
      </div>

      {/* Per-Farm Settings */}
      {visibleFarms.length > 0 && (
        <div className="bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#114C20] flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4" />
                Configuración por Finca (Opcional)
              </h3>
              <p className="text-xs text-[#64748B]">
                Habilita, deshabilita o fija una tasa mayor/menor específica para una finca sin alterar las demás.
              </p>
            </div>
            {canWrite && isDirty && (
              <button
                type="button"
                disabled={savingGlobal}
                onClick={() => handleSaveGlobalAndRules()}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#114C20] text-white hover:bg-[#0D3A18] flex items-center gap-1.5 self-start cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar reglas
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleFarms.map((farm, idx) => {
              const fs = draft.farmSettings[farm.id];
              const enabledMode =
                fs?.enabled === true
                  ? 'enabled'
                  : fs?.enabled === false
                  ? 'disabled'
                  : 'global';
              const customRate =
                fs?.ratePct !== null && fs?.ratePct !== undefined
                  ? String(fs.ratePct)
                  : '';
              const farmBase = expenses
                .filter(
                  (e) => e.fincaId === farm.id && e.categoria !== 'Financiamiento'
                )
                .reduce((s, e) => s + (Number(e.importe) || 0), 0);
              const farmInterest = expenses
                .filter(
                  (e) => e.fincaId === farm.id && e.categoria !== 'Financiamiento'
                )
                .reduce(
                  (s, e) =>
                    s + resolveExpenseFinancingInterest(e, draft).interestAmount,
                  0
                );

              return (
                <div
                  key={farm.id}
                  className="border border-[#DCE6D0] rounded-xl p-3 bg-[#FAFBF7] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0F172A] truncate">
                      {getFarmDisplayName(farm, idx)}
                    </span>
                    <span className="text-[11px] font-bold text-[#114C20] tabular-nums">
                      Int: {formatCurrency(farmInterest)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-[#64748B] mb-1">
                        Estado
                      </label>
                      <select
                        disabled={!canWrite}
                        value={enabledMode}
                        onChange={(e) => {
                          const v = e.target.value;
                          setFarmRule(farm.id, {
                            enabled:
                              v === 'enabled' ? true : v === 'disabled' ? false : null,
                          });
                        }}
                        className="w-full text-xs font-semibold bg-white border border-[#DCE6D0] rounded-lg px-2 py-1.5 text-[#0F172A] outline-none focus:border-[#114C20]"
                      >
                        <option value="global">
                          Global ({draft.enabled ? 'Activo' : 'Inactivo'})
                        </option>
                        <option value="enabled">Habilitado</option>
                        <option value="disabled">Sin interés</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-[#64748B] mb-1">
                        Tasa finca (%)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="100"
                        disabled={!canWrite}
                        placeholder={`${draft.defaultRatePct}%`}
                        value={customRate}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setFarmRule(farm.id, {
                            ratePct: raw === '' ? null : Math.max(0, Number(raw)),
                          });
                        }}
                        className="w-full text-xs font-bold bg-white border border-[#DCE6D0] rounded-lg px-2 py-1.5 text-[#114C20] outline-none focus:border-[#114C20] tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="text-[10px] text-[#64748B]">
                    Base directa: {formatCurrency(farmBase)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Category / Renglón Rules */}
      <div className="bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#114C20] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              Configuración Manual por Renglón / Categoría
            </h3>
            <p className="text-xs text-[#64748B]">
              Deja un renglón completo exento (0% sin interés) o asígnale un porcentaje distinto a la tasa general.
            </p>
          </div>
          {canWrite && isDirty && (
            <button
              type="button"
              disabled={savingGlobal}
              onClick={() => handleSaveGlobalAndRules()}
              className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#114C20] text-white hover:bg-[#0D3A18] flex items-center gap-1.5 self-start cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {savingGlobal ? 'Guardando...' : 'Guardar Renglones'}
            </button>
          )}
        </div>

        <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFBF7] border-b border-[#DCE6D0] text-[11px] font-bold text-[#475569] uppercase">
                <th className="py-2.5 px-3">Renglón / Categoría</th>
                <th className="py-2.5 px-3 text-right">Partidas</th>
                <th className="py-2.5 px-3 text-right">Monto Base</th>
                <th className="py-2.5 px-3">Regla de Interés</th>
                <th className="py-2.5 px-3 text-right">Tasa (%)</th>
                <th className="py-2.5 px-3 text-right">Interés Calc.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-xs">
              {categoryRows.map((row) => (
                <tr key={row.categoria} className="hover:bg-[#FAFBF7]">
                  <td className="py-2.5 px-3 font-bold text-[#0F172A]">
                    <button
                      type="button"
                      onClick={() => {
                        setCatFilter(row.categoria);
                        setRuleFilter('all');
                        document
                          .getElementById('financing-partidas-table')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      title={`Filtrar partidas de ${row.categoria} abajo`}
                      className="text-left hover:text-[#114C20] hover:underline cursor-pointer"
                    >
                      {row.categoria}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#64748B] tabular-nums">
                    <button
                      type="button"
                      onClick={() => {
                        setCatFilter(row.categoria);
                        setRuleFilter('all');
                        document
                          .getElementById('financing-partidas-table')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="hover:underline hover:text-[#114C20] cursor-pointer"
                    >
                      {row.count}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold text-[#0F172A] tabular-nums">
                    <button
                      type="button"
                      onClick={() => {
                        setCatFilter(row.categoria);
                        setRuleFilter('all');
                        document
                          .getElementById('financing-partidas-table')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="hover:underline hover:text-[#114C20] cursor-pointer"
                    >
                      {formatCurrency(row.totalMonto)}
                    </button>
                  </td>
                  <td className="py-2.5 px-3">
                    <select
                      disabled={!canWrite}
                      value={row.mode}
                      onChange={(e) => {
                        const mode = e.target.value as 'default' | 'exempt' | 'custom';
                        setCategoryRule(row.categoria, mode, row.customRatePct);
                      }}
                      className={`text-xs font-bold border rounded-lg px-2.5 py-1 outline-none ${
                        row.mode === 'exempt'
                          ? 'bg-amber-50 border-amber-300 text-amber-800'
                          : row.mode === 'custom'
                          ? 'bg-[#EBF2DE] border-[#B6CE8D] text-[#114C20]'
                          : 'bg-white border-[#DCE6D0] text-[#334155]'
                      }`}
                    >
                      <option value="default">
                        Usar tasa general ({formatNumber(draft.defaultRatePct, 2)}%)
                      </option>
                      <option value="exempt">Exento (0% sin interés)</option>
                      <option value="custom">Porcentaje personalizado</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {row.mode === 'exempt' ? (
                      <span className="inline-block text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">
                        0.00%
                      </span>
                    ) : row.mode === 'custom' ? (
                      <div className="inline-flex items-center bg-white border border-[#114C20]/40 rounded-lg px-2 py-1">
                        <input
                          type="number"
                          step="0.05"
                          min="0"
                          max="100"
                          disabled={!canWrite}
                          value={row.customRatePct}
                          onChange={(e) =>
                            setCategoryRule(
                              row.categoria,
                              'custom',
                              e.target.value === '' ? 0 : Number(e.target.value)
                            )
                          }
                          className="w-16 text-right text-xs font-extrabold text-[#114C20] outline-none tabular-nums"
                        />
                        <span className="text-[11px] text-[#64748B] ml-1">%</span>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                        {formatNumber(draft.defaultRatePct, 2)}%
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-extrabold text-[#114C20] tabular-nums">
                    <button
                      type="button"
                      onClick={() => {
                        setCatFilter(row.categoria);
                        setRuleFilter('all');
                        document
                          .getElementById('financing-partidas-table')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="hover:underline cursor-pointer"
                    >
                      {formatCurrency(row.totalInterest)}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Individual Partida Overrides */}
      <div
        id="financing-partidas-table"
        className="bg-white border border-[#DCE6D0] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4"
      >
        <div className="space-y-1">
          <h3 className="text-sm font-extrabold text-[#114C20]">
            Excepciones Manuales por Partida Individual (Gastos Específicos)
          </h3>
          <p className="text-xs text-[#64748B]">
            Ejemplo: si a una partida específica de Semillas no deseas cargarle interés, déjala{' '}
            <strong className="text-[#0F172A]">Exenta (0%)</strong> o fíjale un porcentaje menor o mayor. Tiene prioridad sobre la regla del renglón y la finca.
          </p>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar partida, semilla, proveedor..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl outline-none focus:border-[#114C20]"
            />
          </div>

          {!isFarmIsolated && (
            <select
              value={farmFilter}
              onChange={(e) => setFarmFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl outline-none focus:border-[#114C20]"
            >
              <option value="all">Todas las fincas</option>
              {farms
                .filter((f) => f.nombre.trim() !== '')
                .map((f, i) => (
                  <option key={f.id} value={f.id}>
                    {getFarmDisplayName(f, i)}
                  </option>
                ))}
            </select>
          )}

          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs font-semibold bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl outline-none focus:border-[#114C20]"
          >
            <option value="all">Todos los renglones</option>
            {categoryRows.map((c) => (
              <option key={c.categoria} value={c.categoria}>
                {c.categoria} ({c.count})
              </option>
            ))}
          </select>

          <select
            value={ruleFilter}
            onChange={(e) =>
              setRuleFilter(e.target.value as 'all' | 'overridden' | 'exempt')
            }
            className="w-full px-3 py-2 text-xs font-semibold bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl outline-none focus:border-[#114C20]"
          >
            <option value="all">Todas las partidas</option>
            <option value="overridden">Solo con ajuste manual en partida</option>
            <option value="exempt">Solo exentas (0%)</option>
          </select>
        </div>

        {/* Partidas Table */}
        <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFBF7] border-b border-[#DCE6D0] text-[11px] font-bold text-[#475569] uppercase">
                <th className="py-2.5 px-3">Fecha / Finca</th>
                <th className="py-2.5 px-3">Renglón y Partida</th>
                <th className="py-2.5 px-3 text-right">Monto Base</th>
                <th className="py-2.5 px-3">Configuración de Partida</th>
                <th className="py-2.5 px-3 text-right">Tasa Efectiva</th>
                <th className="py-2.5 px-3 text-right">Interés</th>
                {canWrite && <th className="py-2.5 px-3 text-right">Acción</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-xs">
              {filteredPartidas.length === 0 ? (
                <tr>
                  <td
                    colSpan={canWrite ? 7 : 6}
                    className="py-8 text-center text-[#64748B]"
                  >
                    No hay partidas operativas que coincidan con el filtro seleccionado.
                  </td>
                </tr>
              ) : (
                filteredPartidas.slice(0, 150).map((exp) => {
                  const rowEdit = getRowEditState(exp);
                  const savedOverride = draft.expenseOverrides[exp.id];
                  const rowDirty =
                    Boolean(rowEdits[exp.id]) &&
                    (rowEdit.mode !== (savedOverride?.mode || 'inherit') ||
                      (rowEdit.mode === 'custom_rate' &&
                        Number(rowEdit.ratePct) !== Number(savedOverride?.ratePct ?? 0)) ||
                      rowEdit.reason !== (savedOverride?.reason || ''));

                  const previewConfig: FinancingConfig = rowDirty
                    ? {
                        ...draft,
                        expenseOverrides: {
                          ...draft.expenseOverrides,
                          ...(rowEdit.mode === 'inherit'
                            ? {}
                            : {
                                [exp.id]: {
                                  mode: rowEdit.mode,
                                  ratePct:
                                    rowEdit.mode === 'exempt'
                                      ? 0
                                      : Math.max(0, Number(rowEdit.ratePct) || 0),
                                  reason: rowEdit.reason,
                                  updatedAt: '',
                                },
                              }),
                        },
                      }
                    : draft;

                  if (rowDirty && rowEdit.mode === 'inherit') {
                    delete previewConfig.expenseOverrides[exp.id];
                  }

                  const resolution = resolveExpenseFinancingInterest(exp, previewConfig);

                  return (
                    <tr key={exp.id} className="hover:bg-[#FAFBF7] align-top">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-bold text-[#0F172A]">
                          {formatDateDisplay(exp.fecha)}
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {exp.fincaNombre}
                          {exp.campo ? ` · ${exp.campo}` : ''}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 max-w-[260px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-block text-[10px] font-bold bg-[#F2F6EA] text-[#114C20] px-1.5 py-0.5 rounded">
                            {exp.categoria}
                          </span>
                          {exp.actividad && exp.actividad !== exp.categoria && (
                            <span className="text-[11px] font-bold text-[#0F172A]">
                              {exp.actividad}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#475569] mt-0.5 line-clamp-2">
                          {exp.descripcion || 'Sin descripción'}
                          {exp.proveedor ? ` · Prov: ${exp.proveedor}` : ''}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                        {formatCurrency(exp.importe)}
                      </td>

                      <td className="py-2.5 px-3 min-w-[250px] space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            disabled={!canWrite || savingExpenseId === exp.id}
                            value={rowEdit.mode}
                            onChange={(e) => {
                              const mode = e.target.value as FinancingOverrideMode;
                              const nextState: ExpenseRowDraft = {
                                ...rowEdit,
                                mode,
                                ratePct:
                                  mode === 'exempt'
                                    ? '0'
                                    : rowEdit.ratePct || String(draft.defaultRatePct),
                              };
                              updateRowEditState(exp, nextState);
                            }}
                            className={`text-xs font-bold border rounded-lg px-2 py-1 outline-none ${
                              rowEdit.mode === 'exempt'
                                ? 'bg-amber-50 border-amber-300 text-amber-800'
                                : rowEdit.mode === 'custom_rate'
                                ? 'bg-[#EBF2DE] border-[#B6CE8D] text-[#114C20]'
                                : 'bg-white border-[#DCE6D0] text-[#334155]'
                            }`}
                          >
                            <option value="inherit">Según regla de renglón/finca</option>
                            <option value="exempt">Exento en esta partida (0%)</option>
                            <option value="custom_rate">% Manual en esta partida</option>
                          </select>

                          {rowEdit.mode === 'custom_rate' && (
                            <div className="inline-flex items-center bg-white border border-[#114C20]/40 rounded-lg px-2 py-1">
                              <input
                                type="number"
                                step="0.05"
                                min="0"
                                max="100"
                                disabled={!canWrite || savingExpenseId === exp.id}
                                value={rowEdit.ratePct}
                                onChange={(e) =>
                                  updateRowEditState(exp, { ratePct: e.target.value })
                                }
                                className="w-14 text-right text-xs font-extrabold text-[#114C20] outline-none tabular-nums"
                              />
                              <span className="text-[11px] text-[#64748B] ml-0.5">%</span>
                            </div>
                          )}
                        </div>

                        {rowEdit.mode !== 'inherit' && (
                          <input
                            type="text"
                            maxLength={120}
                            disabled={!canWrite || savingExpenseId === exp.id}
                            placeholder="Motivo opcional (ej. Pago contado, acuerdo proveedor)"
                            value={rowEdit.reason}
                            onChange={(e) =>
                              updateRowEditState(exp, { reason: e.target.value })
                            }
                            className="w-full text-[11px] bg-white border border-[#E2E8F0] rounded-lg px-2 py-1 outline-none focus:border-[#114C20]"
                          />
                        )}

                        <div className="text-[10px] text-[#64748B]">
                          {resolution.ruleLabel}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-md tabular-nums ${
                            resolution.ratePct === 0
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-[#EBF2DE] text-[#114C20]'
                          }`}
                        >
                          {formatNumber(resolution.ratePct, 2)}%
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-right font-extrabold text-[#114C20] tabular-nums whitespace-nowrap">
                        {formatCurrency(resolution.interestAmount)}
                      </td>

                      {canWrite && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {rowDirty ? (
                            <button
                              type="button"
                              disabled={savingExpenseId === exp.id}
                              onClick={() => savePartidaOverride(exp)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#114C20] text-white hover:bg-[#0D3A18] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              <Save className="w-3 h-3" />
                              {savingExpenseId === exp.id ? '...' : 'Guardar'}
                            </button>
                          ) : savedOverride ? (
                            <button
                              type="button"
                              disabled={savingExpenseId === exp.id}
                              onClick={() =>
                                savePartidaOverride(exp, {
                                  mode: 'inherit',
                                  ratePct: String(draft.defaultRatePct),
                                  reason: '',
                                })
                              }
                              className="px-2 py-1 rounded-lg text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                            >
                              Restaurar
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#94A3B8]">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
