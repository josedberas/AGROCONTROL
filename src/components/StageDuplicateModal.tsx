import React from 'react';
import { AlertTriangle, CheckCircle2, Repeat, X } from 'lucide-react';
import { StageActivityRule, StageDuplicateMatch } from '../types/agro';
import { formatCurrency } from '../utils/agroCalculations';

interface StageDuplicateModalProps {
  isOpen: boolean;
  rule: StageActivityRule | null;
  questionPrompt: string;
  matches: StageDuplicateMatch[];
  loading?: boolean;
  canLearnRule?: boolean;
  onConfirmSupplement: () => void;
  onMarkRepeatableAndSave?: () => void;
  onCancel: () => void;
}

export const StageDuplicateModal: React.FC<StageDuplicateModalProps> = ({
  isOpen,
  rule,
  questionPrompt,
  matches,
  loading = false,
  canLearnRule = true,
  onConfirmSupplement,
  onMarkRepeatableAndSave,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stage-dup-title"
    >
      <div className="bg-[#FAFBF7] border border-amber-300 rounded-xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="bg-amber-600 text-white px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h3 id="stage-dup-title" className="text-sm font-bold leading-tight truncate">
                Posible duplicado en la misma etapa
              </h3>
              {rule && (
                <p className="text-[11px] text-amber-100 truncate">
                  Regla aprendida: {rule.label} (normalmente 1 vez por etapa)
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Cerrar alerta"
            className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs sm:text-sm text-[#1E293B] leading-relaxed font-medium">
            {questionPrompt}
          </p>

          {matches.length > 0 && (
            <div className="bg-white border border-[#DCE5CD] rounded-lg overflow-hidden">
              <div className="px-3 py-1.5 bg-[#EBF2DE] text-[11px] font-bold text-[#114C20] border-b border-[#DCE5CD]">
                Registro(s) previo(s) en esta finca y etapa:
              </div>
              <div className="divide-y divide-[#EEF3E4] max-h-44 overflow-y-auto">
                {matches.map((m) => (
                  <div
                    key={`${m.recordType}-${m.id}`}
                    className="px-3 py-2 text-xs flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#0F2417] truncate">
                        {m.descripcion || m.actividad}
                      </div>
                      <div className="text-[11px] text-[#475569]">
                        {m.fecha} · {m.campo || 'General'} · {m.etapa || 'Etapa actual'} ·{' '}
                        {m.cantidad} {m.unidad}
                      </div>
                    </div>
                    <div className="font-extrabold text-[#114C20] tabular-nums shrink-0">
                      {formatCurrency(m.importe)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="text-[11px] text-[#475569] bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            ¿Fue que te faltó producto / complemento en esta etapa, o fue un error de registro duplicado?
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={loading}
              onClick={onConfirmSupplement}
              className="w-full min-h-[40px] px-3.5 py-2 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Sí, me faltó / agregar como complemento</span>
            </button>

            {canLearnRule && onMarkRepeatableAndSave && rule && (
              <button
                type="button"
                disabled={loading}
                onClick={onMarkRepeatableAndSave}
                className="w-full min-h-[38px] px-3.5 py-2 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] border border-[#8BAE5C] text-[#114C20] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Repeat className="w-4 h-4 shrink-0" />
                <span>Aprender que "{rule.label}" sí se repite en la etapa y guardar</span>
              </button>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={onCancel}
              className="w-full min-h-[38px] px-3.5 py-2 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              Fue un error / Cancelar y no guardar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
