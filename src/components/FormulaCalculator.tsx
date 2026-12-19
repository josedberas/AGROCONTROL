import React, { useEffect, useRef, useState } from 'react';
import { Calculator, Check, Delete, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { formatNumber } from '../utils/agroCalculations';

export interface CalcTargetOption {
  key: string;
  label: string;
  currentValue?: number;
}

/**
 * Safe recursive-descent arithmetic parser supporting:
 * +, -, *, ×, /, ÷, %, parentheses (), unary +/-, and decimals.
 */
export function evaluateMathFormula(rawExpr: string): {
  value: number | null;
  error: string | null;
} {
  const cleaned = rawExpr
    .trim()
    .replace(/^=/, '')
    .replace(/,/g, '')
    .replace(/[×·]/g, '*')
    .replace(/÷/g, '/')
    .replace(/(\d)\s*[xX]\s*(?=[\d(])/g, '$1*')
    .replace(/\s+/g, '');

  if (!cleaned) {
    return { value: null, error: null };
  }

  // Only allow digits, operators, dot, %, parentheses
  if (!/^[0-9+\-*/().%]+$/.test(cleaned)) {
    return { value: null, error: 'Usa números y operadores (+, -, *, /, %, paréntesis)' };
  }

  let pos = 0;

  const peek = () => cleaned[pos] || '';
  const consume = () => cleaned[pos++] || '';

  function parseExpression(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseUnary();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseUnary();
      if (op === '/') {
        if (right === 0) throw new Error('División entre cero');
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseUnary(): number {
    if (peek() === '+') {
      consume();
      return parseUnary();
    }
    if (peek() === '-') {
      consume();
      return -parseUnary();
    }
    return parsePostfix();
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (peek() === '%') {
      consume();
      val = val / 100;
    }
    return val;
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      consume();
      const inner = parseExpression();
      if (peek() !== ')') {
        throw new Error('Falta paréntesis de cierre');
      }
      consume();
      return inner;
    }

    const start = pos;
    let hasDot = false;
    while (
      pos < cleaned.length &&
      (/[0-9]/.test(cleaned[pos]) || (cleaned[pos] === '.' && !hasDot))
    ) {
      if (cleaned[pos] === '.') hasDot = true;
      pos += 1;
    }

    if (pos === start) {
      throw new Error('Expresión incompleta');
    }

    const numStr = cleaned.slice(start, pos);
    const num = Number(numStr);
    if (!Number.isFinite(num)) {
      throw new Error('Número inválido');
    }
    return num;
  }

  try {
    const result = parseExpression();
    if (pos < cleaned.length) {
      return { value: null, error: 'Sintaxis inválida' };
    }
    if (!Number.isFinite(result)) {
      return { value: null, error: 'Resultado fuera de rango' };
    }
    const rounded = Math.round(result * 10000) / 10000;
    return { value: rounded, error: null };
  } catch (err: any) {
    return { value: null, error: err?.message || 'Expresión incompleta' };
  }
}

interface FormulaCalculatorModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  initialValue?: number;
  initialFormula?: string;
  targets?: CalcTargetOption[];
  defaultTargetKey?: string;
  allowAppendDescription?: boolean;
  onApply: (result: number, formulaUsed: string, targetKey?: string, appendToDesc?: boolean) => void;
}

export const FormulaCalculatorModal: React.FC<FormulaCalculatorModalProps> = ({
  open,
  onClose,
  title = 'Calculadora de Fórmulas',
  initialValue,
  initialFormula = '',
  targets,
  defaultTargetKey,
  allowAppendDescription = false,
  onApply,
}) => {
  const [expr, setExpr] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<string>(
    defaultTargetKey || targets?.[0]?.key || ''
  );
  const [appendToDesc, setAppendToDesc] = useState<boolean>(allowAppendDescription);
  const [tape, setTape] = useState<{ expr: string; result: number }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (initialFormula) {
      setExpr(initialFormula);
    } else if (initialValue !== undefined && Number.isFinite(initialValue) && initialValue !== 0) {
      setExpr(String(initialValue));
    } else {
      setExpr('');
    }
    setSelectedTarget(defaultTargetKey || targets?.[0]?.key || '');
    setAppendToDesc(allowAppendDescription);
    setTape([]);
    setTimeout(() => inputRef.current?.focus(), 40);
  }, [open, initialValue, initialFormula, defaultTargetKey, targets, allowAppendDescription]);

  if (!open) return null;

  const { value: evaluated, error } = evaluateMathFormula(expr);
  const tapeSum = Math.round(tape.reduce((acc, item) => acc + item.result, 0) * 10000) / 10000;

  const insertToken = (tok: string) => {
    setExpr((prev) => `${prev}${tok}`);
    inputRef.current?.focus();
  };

  const handleBackspace = () => {
    setExpr((prev) => prev.slice(0, -1));
    inputRef.current?.focus();
  };

  const handleAddToTape = () => {
    if (evaluated === null) return;
    setTape((prev) => [...prev, { expr: expr.trim(), result: evaluated }]);
    setExpr('');
    inputRef.current?.focus();
  };

  const handleConfirm = (useVal?: number, formulaLabel?: string) => {
    const finalVal = useVal !== undefined ? useVal : evaluated;
    if (finalVal === null || !Number.isFinite(finalVal)) return;
    const label = formulaLabel ?? (expr.trim() || String(finalVal));
    onApply(Math.round(finalVal * 100) / 100, label, selectedTarget || undefined, appendToDesc);
    onClose();
  };

  const KEYPAD_ROWS = [
    [
      { label: 'C', type: 'clear' as const },
      { label: '(', token: '(' },
      { label: ')', token: ')' },
      { label: '÷', token: '/' },
    ],
    [
      { label: '7', token: '7' },
      { label: '8', token: '8' },
      { label: '9', token: '9' },
      { label: '×', token: '*' },
    ],
    [
      { label: '4', token: '4' },
      { label: '5', token: '5' },
      { label: '6', token: '6' },
      { label: '−', token: '-' },
    ],
    [
      { label: '1', token: '1' },
      { label: '2', token: '2' },
      { label: '3', token: '3' },
      { label: '+', token: '+' },
    ],
    [
      { label: '0', token: '0' },
      { label: '.', token: '.' },
      { label: '%', token: '%' },
      { label: '=', type: 'eval' as const },
    ],
  ];

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#B8CCA0] rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#114C20] text-white px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Calculator className="w-4 h-4 text-[#A7E27B] shrink-0" />
            <h3 className="text-sm font-bold truncate">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar calculadora"
            className="p-1 rounded hover:bg-white/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Target Field Selector when opened from activity/description or multi-field context */}
          {targets && targets.length > 1 && (
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-[#334155]">
                Completar resultado en el campo:
              </label>
              <div className="flex flex-wrap gap-1.5">
                {targets.map((t) => {
                  const active = selectedTarget === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setSelectedTarget(t.key)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#114C20] text-white border-[#114C20]'
                          : 'bg-[#F5F8F1] text-[#114C20] border-[#CBD8B8] hover:bg-[#EBF2DE]'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Formula Input + Live Result */}
          <div className="bg-[#F5F8F1] border border-[#C6D4B0] rounded-xl p-3 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <input
                ref={inputRef}
                type="text"
                value={expr}
                onChange={(e) => setExpr(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (evaluated !== null) {
                      handleConfirm();
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    onClose();
                  }
                }}
                placeholder="Escribe fórmula, ej: 12 * 350 + 500"
                className="flex-1 px-2.5 py-2 bg-white border border-[#CBD8B8] rounded-lg text-sm font-mono font-semibold text-[#0F2417] focus:outline-none focus:border-[#54AB2E]"
              />
              <button
                type="button"
                onClick={handleBackspace}
                title="Borrar último carácter"
                className="p-2 rounded-lg bg-white border border-[#CBD8B8] text-[#475569] hover:bg-slate-100 cursor-pointer"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between text-xs pt-0.5">
              <span className="text-[#475569]">
                {error ? (
                  <span className="text-red-600 font-medium">{error}</span>
                ) : (
                  'Resultado calculado:'
                )}
              </span>
              <span className="text-lg font-extrabold text-[#114C20] tabular-nums">
                {evaluated !== null ? formatNumber(evaluated, 2) : '—'}
              </span>
            </div>
          </div>

          {/* Interactive Keypad */}
          <div className="grid grid-cols-4 gap-1.5">
            {KEYPAD_ROWS.flat().map((btn, idx) => {
              const isOp = ['÷', '×', '−', '+'].includes(btn.label);
              const isClear = btn.type === 'clear';
              const isEval = btn.type === 'eval';
              return (
                <button
                  key={`${btn.label}-${idx}`}
                  type="button"
                  onClick={() => {
                    if (isClear) {
                      setExpr('');
                      inputRef.current?.focus();
                    } else if (isEval) {
                      if (evaluated !== null) {
                        setExpr(String(evaluated));
                      }
                      inputRef.current?.focus();
                    } else if (btn.token) {
                      insertToken(btn.token);
                    }
                  }}
                  className={`h-10 rounded-lg text-sm font-bold border transition-colors cursor-pointer ${
                    isClear
                      ? 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
                      : isEval
                      ? 'bg-[#54AB2E] border-[#469624] text-white hover:bg-[#469624]'
                      : isOp
                      ? 'bg-[#EBF2DE] border-[#B8CCA0] text-[#114C20] hover:bg-[#DCE8C9]'
                      : 'bg-[#FAFBF7] border-[#CBD5E1] text-[#1E293B] hover:bg-[#F1F5F9]'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          {/* Multi-step Accumulator Tape ("ir multiplicando y sumando") */}
          <div className="border-t border-[#E2E8F0] pt-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={evaluated === null}
                onClick={handleAddToTape}
                className="px-2.5 py-1 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE8C9] border border-[#B8CCA0] text-[#114C20] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar línea y seguir multiplicando
              </button>
              {tape.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTape([])}
                  className="text-[11px] text-red-600 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Limpiar lista
                </button>
              )}
            </div>

            {tape.length > 0 && (
              <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-lg p-2 space-y-1 max-h-28 overflow-y-auto text-[11px]">
                {tape.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 px-1.5 py-0.5 rounded hover:bg-[#EBF2DE]/60"
                  >
                    <span className="font-mono text-[#334155] truncate">{item.expr}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-bold text-[#114C20] tabular-nums">
                        = {formatNumber(item.result, 2)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setTape((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-red-500 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="border-t border-[#CBD8B8] pt-1 flex items-center justify-between font-bold text-[#114C20] text-xs">
                  <span>Suma acumulada ({tape.length}):</span>
                  <span className="tabular-nums">{formatNumber(tapeSum, 2)}</span>
                </div>
              </div>
            )}
          </div>

          {allowAppendDescription && (
            <label className="flex items-center gap-2 text-[11px] text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                checked={appendToDesc}
                onChange={(e) => setAppendToDesc(e.target.checked)}
                className="accent-[#114C20]"
              />
              Anotar el cálculo realizado en la descripción (ej. 12 × 35 = 420)
            </label>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[#E2E8F0]">
            {tape.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  handleConfirm(
                    tapeSum,
                    tape.map((t) => `(${t.expr})`).join(' + ')
                  )
                }
                className="min-h-[38px] px-3 rounded-lg bg-[#54AB2E] hover:bg-[#469624] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                Aplicar suma ({formatNumber(tapeSum, 2)})
              </button>
            )}
            <button
              type="button"
              disabled={evaluated === null}
              onClick={() => handleConfirm()}
              className="min-h-[38px] px-4 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Check className="w-4 h-4" />
              Aplicar valor
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface CalcNumberInputProps {
  value: number;
  onChangeValue: (val: number) => void;
  step?: string;
  min?: string;
  required?: boolean;
  placeholder?: string;
  className?: string;
  calcTitle?: string;
}

/**
 * Numeric input that accepts both plain numbers and inline math formulas (e.g. "12*35"),
 * plus an embedded Calculator button to open the visual Formula Calculator modal.
 */
export const CalcNumberInput: React.FC<CalcNumberInputProps> = ({
  value,
  onChangeValue,
  required,
  placeholder,
  className = 'w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] tabular-nums',
  calcTitle = 'Calculadora de Fórmulas',
}) => {
  const [text, setText] = useState<string>(String(value ?? 0));
  const [isFocused, setIsFocused] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setText(String(value ?? 0));
    }
  }, [value, isFocused]);

  const commitFormulaIfValid = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      onChangeValue(0);
      setText('0');
      return;
    }
    const { value: parsed } = evaluateMathFormula(trimmed);
    if (parsed !== null) {
      const rounded = Math.round(parsed * 100) / 100;
      onChangeValue(rounded);
      setText(String(rounded));
    } else {
      setText(String(value ?? 0));
    }
  };

  return (
    <div className="relative flex items-center">
      <input
        type="text"
        inputMode="decimal"
        required={required}
        value={text}
        placeholder={placeholder}
        onFocus={() => setIsFocused(true)}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          // Live update if it's a clean number
          if (/^-?\d*\.?\d+$/.test(next.trim())) {
            onChangeValue(Number(next.trim()));
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && /[+\-*/×÷%()]/.test(text)) {
            e.preventDefault();
            commitFormulaIfValid(text);
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          commitFormulaIfValid(text);
        }}
        className={`${className} pr-8`}
        title="Escribe un número o una fórmula (ej: 12*35) o abre la calculadora"
      />
      <button
        type="button"
        onClick={() => setModalOpen(true)}
        title={`Abrir calculadora (${calcTitle})`}
        aria-label={`Abrir calculadora para ${calcTitle}`}
        className="absolute right-1.5 p-1 rounded text-[#4E7428] hover:text-[#114C20] hover:bg-[#EBF2DE] cursor-pointer"
      >
        <Calculator className="w-3.5 h-3.5" />
      </button>

      <FormulaCalculatorModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={calcTitle}
        initialValue={value}
        onApply={(res) => {
          onChangeValue(res);
          setText(String(res));
        }}
      />
    </div>
  );
};
