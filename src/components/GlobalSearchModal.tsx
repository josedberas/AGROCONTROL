import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Mic,
  MicOff,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AgroDataset,
  CropKnowledgeItem,
  DailyLogRecord,
  IssuedReceiptRecord,
  PumpSessionRecord,
  PumpTankLogRecord,
  StageActivityRule,
} from '../types/agro';
import {
  buildGlobalSearchIndex,
  executeGlobalSearch,
  GlobalSearchCategory,
  GlobalSearchHit,
} from '../utils/globalSearch';
import { formatCurrency } from '../utils/agroCalculations';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  dataset: AgroDataset;
  dailyLogs: DailyLogRecord[];
  pumpSessions: PumpSessionRecord[];
  pumpTankLogs: PumpTankLogRecord[];
  stageRules: StageActivityRule[];
  cropKnowledge: CropKnowledgeItem[];
  issuedReceipts?: IssuedReceiptRecord[];
  activeFarmId?: string | null;
  activeFarmName?: string | null;
  onSelectHit: (hit: GlobalSearchHit) => void;
  onAskAiWithQuery: (query: string) => void;
}

const CATEGORY_TABS: { key: GlobalSearchCategory; label: string }[] = [
  { key: 'todos', label: 'Todo' },
  { key: 'gastos', label: 'Gastos' },
  { key: 'aplicaciones', label: 'Aplicaciones' },
  { key: 'gasoil', label: 'Gasoil' },
  { key: 'bomba', label: 'Bomba Iseki' },
  { key: 'produccion', label: 'Cosecha' },
  { key: 'liquidacion', label: 'Liquidación' },
  { key: 'recibos', label: 'Recibos' },
  { key: 'bitacora', label: 'Bitácora' },
  { key: 'fincas', label: 'Fincas y Campos' },
  { key: 'conocimiento', label: 'Memoria IA' },
];

const QUICK_SHORTCUTS = [
  'Semilla',
  'Urea',
  'Control de ratas',
  'Control de caracoles',
  'Nivelación con buey',
  'Bomba Iseki',
  'Cosecha',
  'Fecha de siembra',
];

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  dataset,
  dailyLogs,
  pumpSessions,
  pumpTankLogs,
  stageRules,
  cropKnowledge,
  issuedReceipts = [],
  activeFarmId,
  activeFarmName,
  onSelectHit,
  onAskAiWithQuery,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<GlobalSearchCategory>('todos');
  const [scopeAllFarms, setScopeAllFarms] = useState(
    !activeFarmId || activeFarmId === 'all'
  );
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isListeningVoice, setIsListeningVoice] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (!isOpen) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      setIsListeningVoice(false);
      return;
    }
    setScopeAllFarms(!activeFarmId || activeFarmId === 'all');
    setSelectedIndex(0);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
  }, [isOpen, activeFarmId]);

  const searchIndex = useMemo(
    () =>
      buildGlobalSearchIndex({
        dataset,
        dailyLogs,
        pumpSessions,
        pumpTankLogs,
        stageRules,
        cropKnowledge,
        issuedReceipts,
      }),
    [dataset, dailyLogs, pumpSessions, pumpTankLogs, stageRules, cropKnowledge, issuedReceipts]
  );

  const results = useMemo(
    () =>
      executeGlobalSearch(searchIndex, query, {
        category,
        scopeFarmId: scopeAllFarms ? null : activeFarmId || null,
        limit: 50,
      }),
    [searchIndex, query, category, scopeAllFarms, activeFarmId]
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, category, scopeAllFarms]);

  const toggleVoiceSearch = () => {
    if (isListeningVoice && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      setIsListeningVoice(false);
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;

    try {
      const rec = new SpeechRec();
      rec.lang = 'es-DO';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (ev: any) => {
        const text = Array.from(ev.results || [])
          .map((r: any) => r[0]?.transcript || '')
          .join(' ')
          .trim();
        if (text) setQuery(text);
      };
      rec.onend = () => {
        setIsListeningVoice(false);
        recognitionRef.current = null;
      };
      rec.onerror = () => {
        setIsListeningVoice(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setIsListeningVoice(true);
      rec.start();
    } catch {
      setIsListeningVoice(false);
    }
  };

  if (!isOpen) return null;

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        results.hits.length > 0 ? Math.min(prev + 1, results.hits.length - 1) : 0
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
      return;
    }
    if (e.key === 'Enter') {
      if (results.hits[selectedIndex]) {
        e.preventDefault();
        onSelectHit(results.hits[selectedIndex]);
        onClose();
      } else if (query.trim()) {
        e.preventDefault();
        onAskAiWithQuery(query.trim());
        onClose();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center p-2 sm:p-6 pt-4 sm:pt-14"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="w-full max-w-3xl bg-[#FAFBF7] border border-[#C6D4B0] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Buscador instantáneo de fincas y registros"
      >
        {/* Top Instant Search Bar */}
        <div className="bg-white border-b border-[#DCE6D0] px-3 sm:px-4 py-3 flex items-center gap-2">
          <Search className="w-5 h-5 text-[#114C20] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Busca gastos, semilla, caracoles, fechas de siembra, bomba Iseki, fincas..."
            className="flex-1 min-w-0 bg-transparent text-sm sm:text-[15px] text-[#0F2417] placeholder:text-[#64748B] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Limpiar búsqueda"
              className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F2F6EA] hover:text-[#114C20] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          {speechSupported && (
            <button
              type="button"
              onClick={toggleVoiceSearch}
              title={isListeningVoice ? 'Detener dictado' : 'Buscar dictando por voz'}
              className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isListeningVoice
                  ? 'bg-red-600 text-white border-red-700 animate-pulse'
                  : 'bg-[#F5F8F1] text-[#114C20] border-[#C6D4B0] hover:bg-[#EBF2DE]'
              }`}
            >
              {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span className="hidden sm:inline">
                {isListeningVoice ? 'Escuchando' : 'Voz'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar buscador"
            className="min-h-[38px] px-2.5 rounded-lg border border-[#DCE6D0] text-xs font-semibold text-[#475569] hover:bg-[#F2F6EA] cursor-pointer shrink-0"
          >
            Esc
          </button>
        </div>

        {/* Scope + Category Filter Strip */}
        <div className="bg-white border-b border-[#E5ECD9] px-3 sm:px-4 py-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1 bg-[#F5F8F1] border border-[#DCE6D0] rounded-lg p-0.5">
              {activeFarmId && activeFarmId !== 'all' && (
                <button
                  type="button"
                  onClick={() => setScopeAllFarms(false)}
                  className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap cursor-pointer ${
                    !scopeAllFarms
                      ? 'bg-[#114C20] text-white'
                      : 'text-[#334155] hover:text-[#114C20]'
                  }`}
                >
                  {activeFarmName || 'Finca abierta'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setScopeAllFarms(true)}
                className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap cursor-pointer ${
                  scopeAllFarms
                    ? 'bg-[#114C20] text-white'
                    : 'text-[#334155] hover:text-[#114C20]'
                }`}
              >
                Todas las fincas
              </button>
            </div>

            <div className="text-[11px] text-[#475569] tabular-nums">
              <strong className="text-[#114C20]">{results.totalMatchedCount}</strong> resultados
              {results.totalMatchedAmountRD > 0 && (
                <span>
                  {' · '}
                  Total: <strong className="text-[#114C20]">{formatCurrency(results.totalMatchedAmountRD)}</strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {CATEGORY_TABS.map((tab) => {
              const count = results.countsByCategory[tab.key] || 0;
              const active = category === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setCategory(tab.key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#114C20] text-white border-[#114C20]'
                      : 'bg-[#FAFBF7] text-[#334155] border-[#DCE6D0] hover:bg-[#EBF2DE]'
                  }`}
                >
                  {tab.label} <span className="opacity-75 tabular-nums">({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Shortcuts when query is empty */}
        {!query.trim() && (
          <div className="px-3 sm:px-4 py-2 bg-[#F5F8F1] border-b border-[#E5ECD9] flex items-center gap-1.5 overflow-x-auto">
            <span className="text-[11px] font-bold text-[#4E7428] whitespace-nowrap shrink-0">
              Accesos rápidos:
            </span>
            {QUICK_SHORTCUTS.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="px-2.5 py-1 rounded-lg bg-white border border-[#C6D4B0] text-[11px] font-semibold text-[#114C20] hover:bg-[#EBF2DE] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {term}
              </button>
            ))}
          </div>
        )}

        {/* Instant Results List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#E7EFE0] bg-white">
          {results.hits.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-[#334155]">
                No hay registros directos para “{query}”.
              </p>
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    onAskAiWithQuery(query.trim());
                    onClose();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  Consultar o generar con IA Gemini sobre “{query.trim()}”
                </button>
              )}
            </div>
          ) : (
            results.hits.map((hit, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => {
                    onSelectHit(hit);
                    onClose();
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full text-left px-3 sm:px-4 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#EBF2DE]' : 'hover:bg-[#F7F9F2]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-[#0F2417] truncate">
                      {hit.title}
                    </div>
                    <div className="text-xs text-[#475569] truncate mt-0.5">
                      <span className="font-semibold text-[#114C20]">{hit.categoryLabel}</span>
                      {' · '}
                      <span>{hit.subtitle}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 text-right">
                    <div>
                      {hit.amountRD !== null && hit.amountRD !== undefined && hit.amountRD > 0 && (
                        <div className="text-xs sm:text-sm font-extrabold text-[#114C20] tabular-nums">
                          {formatCurrency(hit.amountRD)}
                        </div>
                      )}
                      {hit.quantityLabel && (
                        <div className="text-[11px] font-semibold text-[#475569] tabular-nums">
                          {hit.quantityLabel}
                        </div>
                      )}
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#4E7428]" />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer AI Escalation */}
        <div className="bg-[#F5F8F1] border-t border-[#DCE6D0] px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#475569] hidden sm:inline">
            Usa ↑ ↓ para moverte, Enter para abrir el registro · Atajo Ctrl+K / ⌘K
          </span>
          <button
            type="button"
            onClick={() => {
              onAskAiWithQuery(query.trim() || 'Resumen lógico y estado actual de mis fincas');
              onClose();
            }}
            className="ml-auto px-3 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {query.trim()
              ? `Preguntar a Gemini IA: “${query.trim().slice(0, 32)}${query.trim().length > 32 ? '…' : ''}”`
              : 'Abrir Analista IA Gemini'}
          </button>
        </div>
      </div>
    </div>
  );
};
