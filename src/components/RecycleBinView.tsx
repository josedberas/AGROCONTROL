import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpenText,
  Calendar,
  CheckCircle2,
  CloudRain,
  Droplets,
  Fuel,
  Gauge,
  MapPin,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Sparkles,
  Sprout,
  Trash2,
  User as UserIcon,
  Wheat,
  X,
} from 'lucide-react';
import { RecycleBinEntityType, RecycleBinItem } from '../types/agro';
import { api } from '../utils/api';
import { formatCurrency, formatDateDisplay } from '../utils/agroCalculations';

interface RecycleBinViewProps {
  items: RecycleBinItem[];
  loading?: boolean;
  canWrite: boolean;
  activeFarmId?: string | null;
  workspaceMode?: 'farm' | 'general_all';
  isRestrictedFieldRole?: boolean;
  onReload: () => Promise<void>;
  onRestored: (result: {
    entityType: string;
    broadcastEntities: string[];
    message: string;
  }) => Promise<void>;
}

type CategoryGroupKey =
  | 'all'
  | 'expenses'
  | 'applications'
  | 'gasoil'
  | 'income'
  | 'farms'
  | 'bitacora'
  | 'clima_bomba'
  | 'catalog_rules';

const ENTITY_META: Record<
  RecycleBinEntityType,
  {
    label: string;
    group: Exclude<CategoryGroupKey, 'all'>;
    badgeClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  farm: {
    label: 'Finca completa',
    group: 'farms',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    icon: MapPin,
  },
  farm_plot: {
    label: 'Campo / Lote',
    group: 'farms',
    badgeClass: 'bg-teal-100 text-teal-900 border-teal-300',
    icon: MapPin,
  },
  expense: {
    label: 'Gasto',
    group: 'expenses',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    icon: ReceiptText,
  },
  application: {
    label: 'Aplicación',
    group: 'applications',
    badgeClass: 'bg-lime-100 text-lime-900 border-lime-300',
    icon: Sprout,
  },
  gasoil: {
    label: 'Gasoil',
    group: 'gasoil',
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
    icon: Droplets,
  },
  production: {
    label: 'Cosecha / Ingreso',
    group: 'income',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
    icon: Wheat,
  },
  settlement: {
    label: 'Liquidación',
    group: 'income',
    badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-300',
    icon: Scale,
  },
  daily_log: {
    label: 'Bitácora',
    group: 'bitacora',
    badgeClass: 'bg-emerald-100 text-[#114C20] border-[#A7C992]',
    icon: BookOpenText,
  },
  pump_session: {
    label: 'Turno Bomba',
    group: 'clima_bomba',
    badgeClass: 'bg-cyan-100 text-cyan-900 border-cyan-300',
    icon: Gauge,
  },
  pump_fuel_alert: {
    label: 'Alerta Bomba',
    group: 'clima_bomba',
    badgeClass: 'bg-red-100 text-red-900 border-red-300',
    icon: Fuel,
  },
  pump_tank_log: {
    label: 'Tanque Bomba',
    group: 'clima_bomba',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    icon: Fuel,
  },
  weather_notification: {
    label: 'Alerta Clima',
    group: 'clima_bomba',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
    icon: CloudRain,
  },
  variety: {
    label: 'Variedad Arroz',
    group: 'catalog_rules',
    badgeClass: 'bg-yellow-100 text-yellow-900 border-yellow-300',
    icon: Wheat,
  },
  stage_rule: {
    label: 'Regla IA',
    group: 'catalog_rules',
    badgeClass: 'bg-purple-100 text-purple-900 border-purple-300',
    icon: Sparkles,
  },
};

const GROUP_CHIPS: { key: CategoryGroupKey; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'expenses', label: 'Gastos' },
  { key: 'applications', label: 'Aplicaciones' },
  { key: 'gasoil', label: 'Gasoil' },
  { key: 'income', label: 'Cosechas y Liquidación' },
  { key: 'farms', label: 'Fincas y Campos' },
  { key: 'bitacora', label: 'Bitácora' },
  { key: 'clima_bomba', label: 'Clima y Bomba' },
  { key: 'catalog_rules', label: 'Variedades y Reglas IA' },
];

export const RecycleBinView: React.FC<RecycleBinViewProps> = ({
  items,
  loading = false,
  canWrite,
  activeFarmId,
  workspaceMode = 'farm',
  isRestrictedFieldRole = false,
  onReload,
  onRestored,
}) => {
  const [groupFilter, setGroupFilter] = useState<CategoryGroupKey>('all');
  const [farmScopeFilter, setFarmScopeFilter] = useState<'all' | 'active_farm'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [emptying, setEmptying] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    mode: 'single' | 'empty';
    item?: RecycleBinItem;
  } | null>(null);

  const visibleChips = useMemo(() => {
    if (isRestrictedFieldRole) {
      return GROUP_CHIPS.filter((c) => c.key === 'all' || c.key === 'bitacora');
    }
    return GROUP_CHIPS;
  }, [isRestrictedFieldRole]);

  const groupCounts = useMemo(() => {
    const counts: Record<CategoryGroupKey, number> = {
      all: items.length,
      expenses: 0,
      applications: 0,
      gasoil: 0,
      income: 0,
      farms: 0,
      bitacora: 0,
      clima_bomba: 0,
      catalog_rules: 0,
    };
    for (const item of items) {
      const meta = ENTITY_META[item.entityType];
      if (meta) counts[meta.group] += 1;
    }
    return counts;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (groupFilter !== 'all') {
        const meta = ENTITY_META[item.entityType];
        if (!meta || meta.group !== groupFilter) return false;
      }
      if (
        farmScopeFilter === 'active_farm' &&
        workspaceMode === 'farm' &&
        activeFarmId &&
        activeFarmId !== 'all' &&
        item.fincaId !== activeFarmId
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          item.title,
          item.summary,
          item.fincaNombre,
          item.deletedByName,
          ENTITY_META[item.entityType]?.label || item.entityType,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [items, groupFilter, farmScopeFilter, workspaceMode, activeFarmId, searchQuery]);

  const purgableCount = useMemo(
    () => items.filter((item) => item.canPurge).length,
    [items]
  );

  const handleRestore = async (item: RecycleBinItem) => {
    if (!canWrite || !item.canRestore || busyId || emptying) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    setBusyId(item.id);
    try {
      const res = await api.restoreRecycleBinItem(item.id);
      setFeedbackMsg(res.message || `"${item.title}" restaurado correctamente.`);
      await onRestored({
        entityType: res.entityType,
        broadcastEntities: res.broadcastEntities || ['all', 'recycle_bin'],
        message: res.message,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo restaurar este registro.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!confirmModal || !canWrite) return;
    setErrorMsg(null);
    setFeedbackMsg(null);

    if (confirmModal.mode === 'single' && confirmModal.item) {
      const target = confirmModal.item;
      setBusyId(target.id);
      try {
        await api.deleteRecycleBinItemPermanent(target.id);
        setConfirmModal(null);
        setFeedbackMsg(`"${target.title}" eliminado definitivamente de la papelera.`);
        await onReload();
      } catch (err: any) {
        setErrorMsg(err?.message || 'No se pudo eliminar definitivamente el elemento.');
      } finally {
        setBusyId(null);
      }
      return;
    }

    if (confirmModal.mode === 'empty') {
      setEmptying(true);
      try {
        const res = await api.emptyRecycleBin();
        setConfirmModal(null);
        setFeedbackMsg(
          res.deletedCount > 0
            ? `Papelera vaciada (${res.deletedCount} ${
                res.deletedCount === 1 ? 'elemento eliminado' : 'elementos eliminados'
              } definitivamente).`
            : 'No había elementos elegibles para vaciar.'
        );
        await onReload();
      } catch (err: any) {
        setErrorMsg(err?.message || 'No se pudo vaciar la papelera.');
      } finally {
        setEmptying(false);
      }
    }
  };

  return (
    <div className="space-y-4">
      {/* Header card */}
      <section className="bg-white border border-[#C6D4B0] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#EBF2DE] border border-[#C6D4B0] flex items-center justify-center shrink-0 text-[#114C20]">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-extrabold text-[#114C20]">
                  Papelera de Reciclaje
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] text-xs font-extrabold tabular-nums">
                  {items.length} {items.length === 1 ? 'elemento' : 'elementos'}
                </span>
              </div>
              <p className="text-xs text-[#475569] mt-0.5 leading-relaxed">
                Cada registro, campo o finca que eliminas se respalda aquí automáticamente antes de borrarse. Puedes restaurarlo en 1 clic con todos sus datos vinculados.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void onReload()}
              className="px-3 py-2 rounded-xl bg-[#F5F8F1] hover:bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
            {canWrite && purgableCount > 0 && (
              <button
                type="button"
                disabled={emptying || Boolean(busyId)}
                onClick={() => setConfirmModal({ mode: 'empty' })}
                className="px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 border border-red-300 text-red-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Vaciar papelera ({purgableCount})
              </button>
            )}
          </div>
        </div>

        {/* Search + Scope + Category Filters */}
        <div className="space-y-3 pt-1 border-t border-[#E6EEDB]">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nombre, finca, detalle o usuario que borró..."
                className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#CBD8B8] bg-[#FBFDF9] text-xs text-[#0F2417] focus:outline-none focus:border-[#114C20]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F2417] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {workspaceMode === 'farm' && activeFarmId && activeFarmId !== 'all' && (
              <div className="inline-flex rounded-xl border border-[#CBD8B8] bg-[#F5F8F1] p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setFarmScopeFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    farmScopeFilter === 'all'
                      ? 'bg-[#114C20] text-white'
                      : 'text-[#334155] hover:text-[#114C20]'
                  }`}
                >
                  Todas mis fincas
                </button>
                <button
                  type="button"
                  onClick={() => setFarmScopeFilter('active_farm')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    farmScopeFilter === 'active_farm'
                      ? 'bg-[#114C20] text-white'
                      : 'text-[#334155] hover:text-[#114C20]'
                  }`}
                >
                  Solo finca activa
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {visibleChips.map((chip) => {
              const count = groupCounts[chip.key];
              const active = groupFilter === chip.key;
              if (chip.key !== 'all' && count === 0 && !active) return null;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setGroupFilter(chip.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#114C20] text-white border-[#114C20]'
                      : 'bg-[#F5F8F1] text-[#334155] border-[#DCE6D0] hover:bg-[#EBF2DE] hover:text-[#114C20]'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-[#114C20] border border-[#DCE6D0]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Feedback / Errors */}
      {feedbackMsg && (
        <div className="bg-emerald-50 border border-emerald-300 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-950">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-300 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-red-950">
          <div className="flex items-start gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* List */}
      {filteredItems.length === 0 ? (
        <div className="bg-white border border-dashed border-[#C6D4B0] rounded-2xl p-8 sm:p-10 text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#F5F8F1] border border-[#DCE6D0] flex items-center justify-center text-[#4E7428]">
            <Trash2 className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-extrabold text-[#114C20]">
            {items.length === 0
              ? 'La papelera está vacía'
              : 'Ningún elemento coincide con los filtros actuales'}
          </h3>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            {items.length === 0
              ? 'Cuando elimines un gasto, aplicación, gasoil, cosecha, campo, bitácora, alerta o finca, aparecerá aquí para poder recuperarlo cuando quieras.'
              : 'Prueba limpiando la búsqueda o cambiando el filtro de categoría o finca.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((item) => {
            const meta = ENTITY_META[item.entityType] || {
              label: item.entityType,
              group: 'expenses',
              badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
              icon: ReceiptText,
            };
            const TypeIcon = meta.icon;
            const isBusy = busyId === item.id;
            const deletedAtText = (() => {
              const dt = new Date(item.deletedAt);
              return Number.isNaN(dt.getTime())
                ? item.deletedAt
                : dt.toLocaleString('es-DO', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  });
            })();

            return (
              <article
                key={item.id}
                className="bg-white border border-[#DCE6D0] hover:border-[#A7C992] rounded-2xl p-4 shadow-2xs transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${meta.badgeClass}`}
                    >
                      <TypeIcon className="w-3 h-3 shrink-0" />
                      {meta.label}
                    </span>

                    {item.fincaNombre && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F5F8F1] border border-[#DCE6D0] text-[11px] font-bold text-[#114C20]">
                        <MapPin className="w-3 h-3 text-[#54AB2E] shrink-0" />
                        {item.fincaNombre}
                      </span>
                    )}

                    {item.recordDate && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#475569] tabular-nums">
                        <Calendar className="w-3 h-3 text-[#64748B]" />
                        Reg: {formatDateDisplay(item.recordDate)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm sm:text-[15px] font-extrabold text-[#0F2417] break-words">
                      {item.title}
                    </h3>
                    {typeof item.amount === 'number' && item.amount > 0 && (
                      <span className="text-sm font-extrabold text-[#114C20] tabular-nums shrink-0">
                        {formatCurrency(item.amount)}
                      </span>
                    )}
                  </div>

                  {item.summary && (
                    <p className="text-xs text-[#334155] leading-relaxed break-words">
                      {item.summary}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#64748B] pt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <UserIcon className="w-3 h-3" />
                      Eliminado por <strong className="text-[#334155]">{item.deletedByName}</strong>
                    </span>
                    <span className="tabular-nums">Fecha de borrado: {deletedAtText}</span>
                  </div>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-[#F1F5EB]">
                  {canWrite && item.canRestore && (
                    <button
                      type="button"
                      disabled={isBusy || emptying}
                      onClick={() => void handleRestore(item)}
                      className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-60"
                    >
                      <RotateCcw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                      {isBusy ? 'Restaurando...' : 'Restaurar'}
                    </button>
                  )}

                  {canWrite && item.canPurge && (
                    <button
                      type="button"
                      disabled={isBusy || emptying}
                      onClick={() => setConfirmModal({ mode: 'single', item })}
                      title="Eliminar definitivamente de la papelera"
                      className="px-3 py-2 rounded-xl bg-white hover:bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Eliminar definitivo</span>
                    </button>
                  )}

                  {(!canWrite || (!item.canRestore && !item.canPurge)) && (
                    <span className="text-[11px] font-semibold text-[#64748B] px-2">
                      Solo lectura
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* In-app Permanent Delete / Empty Confirmation Modal */}
      {confirmModal && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#C6D4B0] rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-[#0F2417]">
                  {confirmModal.mode === 'empty'
                    ? '¿Vaciar toda la papelera?'
                    : '¿Eliminar definitivamente?'}
                </h3>
                <p className="text-xs text-[#475569] leading-relaxed">
                  {confirmModal.mode === 'empty' ? (
                    <>
                      Se eliminarán permanentemente{' '}
                      <strong>
                        {purgableCount}{' '}
                        {purgableCount === 1 ? 'elemento' : 'elementos'}
                      </strong>{' '}
                      de la papelera. Una vez vaciada, estos respaldos ya no se podrán restaurar.
                    </>
                  ) : (
                    <>
                      Vas a eliminar definitivamente{' '}
                      <strong>"{confirmModal.item?.title}"</strong> de la papelera. Después de esto no podrá restaurarse.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                disabled={Boolean(busyId) || emptying}
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-[#CBD5E1] text-xs font-bold text-[#334155] cursor-pointer disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={Boolean(busyId) || emptying}
                onClick={() => void handleConfirmPermanentDelete()}
                className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {busyId || emptying
                  ? 'Eliminando...'
                  : confirmModal.mode === 'empty'
                  ? 'Sí, vaciar papelera'
                  : 'Sí, eliminar definitivo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
