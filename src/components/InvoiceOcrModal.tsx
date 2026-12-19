import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  Mic,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  ExpenseCategory,
  Farm,
  InvoiceOcrLineItem,
  InvoiceOcrResult,
  StageActivityRule,
  StageDuplicateMatch,
} from '../types/agro';
import { api } from '../utils/api';
import { formatCurrency, getFarmDisplayName } from '../utils/agroCalculations';
import { ConfirmDialog } from './ConfirmDialog';
import { StageDuplicateModal } from './StageDuplicateModal';

interface InvoiceOcrModalProps {
  isOpen: boolean;
  onClose: () => void;
  farms: Farm[];
  activeFarmId?: string | null;
  onSaved: () => void;
  onOpenVoice?: () => void;
}

async function compressImageFile(file: File): Promise<{
  base64: string;
  dataUrl: string;
  mimeType: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1400;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve({
          dataUrl,
          base64: dataUrl.split(',')[1] || '',
          mimeType: 'image/jpeg',
        });
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const InvoiceOcrModal: React.FC<InvoiceOcrModalProps> = ({
  isOpen,
  onClose,
  farms,
  activeFarmId,
  onSaved,
  onOpenVoice,
}) => {
  const isFarmIsolated = Boolean(activeFarmId && activeFarmId !== 'all');
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemoveIdx, setPendingRemoveIdx] = useState<number | null>(null);

  const [ocrResult, setOcrResult] = useState<InvoiceOcrResult | null>(null);
  const [registrationMode, setRegistrationMode] = useState<'detallado' | 'global'>('detallado');
  const [selectedFarmId, setSelectedFarmId] = useState<string>(
    (isFarmIsolated ? activeFarmId : farms[0]?.id) || ''
  );
  const [selectedCampo, setSelectedCampo] = useState<string>('');
  const [proveedor, setProveedor] = useState('');
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [numeroFactura, setNumeroFactura] = useState('');
  const [items, setItems] = useState<InvoiceOcrLineItem[]>([]);
  const [globalDescripcion, setGlobalDescripcion] = useState('');
  const [globalCategoria, setGlobalCategoria] = useState<ExpenseCategory>('Agroquímicos');
  const [globalActividad, setGlobalActividad] = useState('Compra de insumos');
  const [globalTotal, setGlobalTotal] = useState<number>(0);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [pendingStageDup, setPendingStageDup] = useState<{
    rule: StageActivityRule | null;
    questionPrompt: string;
    matches: StageDuplicateMatch[];
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (isFarmIsolated && activeFarmId) {
        setSelectedFarmId(activeFarmId);
        setSelectedCampo('');
      } else if (!selectedFarmId && farms[0]) {
        setSelectedFarmId(farms[0].id);
      }
    }
  }, [isOpen, isFarmIsolated, activeFarmId, farms, selectedFarmId]);

  if (!isOpen) return null;

  const hydrateGlobalFieldsFromItems = (
    extractedItems: InvoiceOcrLineItem[],
    extractedTotal: number,
    invNumber: string
  ) => {
    const sumsByCat = new Map<string, number>();
    extractedItems.forEach((it) => {
      const cat = it.categoria || 'Otros gastos';
      sumsByCat.set(cat, (sumsByCat.get(cat) || 0) + (Number(it.subtotal) || 0));
    });
    let topCat: ExpenseCategory = 'Otros gastos';
    let topVal = -1;
    sumsByCat.forEach((val, cat) => {
      if (val > topVal) {
        topVal = val;
        topCat = cat as ExpenseCategory;
      }
    });
    const productPreview = extractedItems
      .slice(0, 3)
      .map((it) => String(it.descripcion || '').trim())
      .filter(Boolean)
      .join(', ');
    const moreSuffix = extractedItems.length > 3 ? ` +${extractedItems.length - 3} más` : '';
    const factLabel = invNumber ? `Factura #${invNumber}` : 'Factura única';
    const computedSum = extractedItems.reduce((s, it) => s + (Number(it.subtotal) || 0), 0);
    const resolvedTotal =
      Number(extractedTotal) > 0
        ? Math.round(Number(extractedTotal) * 100) / 100
        : Math.round(computedSum * 100) / 100;

    setGlobalCategoria(topCat);
    setGlobalActividad(
      extractedItems.length === 1 && extractedItems[0].actividad
        ? extractedItems[0].actividad
        : 'Compra de insumos'
    );
    setGlobalDescripcion(
      productPreview
        ? `${factLabel} — ${productPreview}${moreSuffix}`
        : `${factLabel} (${extractedItems.length} conceptos)`
    );
    setGlobalTotal(resolvedTotal);
  };

  const handleImageSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setAnalyzing(true);
    setOcrResult(null);
    setConfirmDuplicate(false);

    try {
      const compressed = await compressImageFile(file);
      setPreviewUrl(compressed.dataUrl);

      const res = await api.parseInvoiceOcr({
        imageBase64: compressed.base64,
        mimeType: compressed.mimeType,
      });

      const resolvedItems: InvoiceOcrLineItem[] =
        res.items && res.items.length > 0
          ? res.items
          : [
              {
                descripcion: 'Compra según comprobante',
                categoria: 'Otros gastos',
                cantidad: 1,
                unidad: 'unidad',
                precioUnitario: res.total || 0,
                subtotal: res.total || 0,
                needsReview: true,
              },
            ];

      setOcrResult(res);
      setProveedor(res.proveedor || '');
      setFecha(res.fecha || new Date().toISOString().slice(0, 10));
      setNumeroFactura(res.numeroFactura || '');
      setItems(resolvedItems);
      hydrateGlobalFieldsFromItems(resolvedItems, res.total || 0, res.numeroFactura || '');

      if (isFarmIsolated && activeFarmId) {
        setSelectedFarmId(activeFarmId);
      } else if (res.fincaSugerida) {
        const match = farms.find((f) =>
          f.nombre.toLowerCase().includes(res.fincaSugerida.toLowerCase())
        );
        if (match) setSelectedFarmId(match.id);
      } else if (!selectedFarmId && farms[0]) {
        setSelectedFarmId(farms[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Error al analizar la fotografía.');
    } finally {
      setAnalyzing(false);
    }
  };

  const updateItem = (
    idx: number,
    patch: Partial<InvoiceOcrLineItem>
  ) => {
    setItems((prev) => {
      const nextList = prev.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        if (patch.cantidad !== undefined || patch.precioUnitario !== undefined) {
          next.subtotal = Number(next.cantidad) * Number(next.precioUnitario);
        }
        return next;
      });
      if (ocrResult) {
        const newSum = nextList.reduce((s, it) => s + (Number(it.subtotal) || 0), 0);
        setGlobalTotal(Math.round(newSum * 100) / 100);
      }
      return nextList;
    });
  };

  const buildGlobalObservaciones = (): string => {
    const cleanItemsText = items
      .map((it, idx) => {
        const qtyStr = Number(it.cantidad || 0).toLocaleString('en-US', {
          maximumFractionDigits: 2,
        });
        const unitStr = String(it.unidad || 'u.').trim();
        const descStr = String(it.descripcion || `Artículo ${idx + 1}`)
          .replace(/[|;]/g, ',')
          .trim();
        const priceStr = Number(it.precioUnitario || 0).toFixed(2);
        const subStr = Number(it.subtotal || 0).toFixed(2);
        const catStr = String(it.categoria || 'Otros gastos').replace(/[[\]|;]/g, '').trim();
        return `${idx + 1}) ${qtyStr} ${unitStr} ${descStr} @ RD$${priceStr} = RD$${subStr} [${catStr}]`;
      })
      .join(' ; ');

    const header = `Modo: Gasto Único Global (${items.length} ${
      items.length === 1 ? 'producto' : 'productos'
    })`;
    const extraNote =
      ocrResult?.observaciones && ocrResult.observaciones.trim()
        ? ` | Notas OCR: ${ocrResult.observaciones.replace(/\|/g, ',').trim()}`
        : '';
    return `${header} | Detalle factura: ${cleanItemsText}${extraNote}`;
  };

  const executeSaveAll = async (forceStageConfirm = false, learnRepeatable = false) => {
    if (!selectedFarmId) {
      setError('Selecciona una finca para asignar la factura.');
      return;
    }
    if (ocrResult?.possibleDuplicate && !confirmDuplicate && !forceStageConfirm) {
      setError(
        'Esta factura parece duplicada. Marca "Confirmar aunque exista posible duplicado" si deseas guardarla de todos modos.'
      );
      return;
    }
    if (registrationMode === 'global') {
      if (!globalDescripcion.trim()) {
        setError('Escribe una descripción para el gasto único global.');
        return;
      }
      if (!Number.isFinite(globalTotal) || globalTotal <= 0) {
        setError('El monto total del gasto único debe ser mayor que 0.');
        return;
      }
    }

    setSaving(true);
    setError(null);
    const farm = farms.find((f) => f.id === selectedFarmId);
    try {
      if (!forceStageConfirm) {
        if (registrationMode === 'global') {
          const check = await api.checkStageDuplicate({
            fincaId: selectedFarmId,
            etapa: farm?.etapaActual || '',
            campo: selectedCampo,
            categoria: globalCategoria,
            actividad: globalActividad.trim() || globalCategoria || 'Otros gastos',
            descripcion: globalDescripcion.trim(),
          });
          if (check.hasWarning) {
            setPendingStageDup({
              rule: check.rule,
              questionPrompt: check.questionPrompt,
              matches: check.matches,
            });
            setSaving(false);
            return;
          }
        } else {
          for (const item of items) {
            const check = await api.checkStageDuplicate({
              fincaId: selectedFarmId,
              etapa: farm?.etapaActual || '',
              campo: selectedCampo,
              categoria: item.categoria,
              actividad: (item.actividad || item.categoria || '').trim() || 'Otros gastos',
              descripcion: item.descripcion,
            });
            if (check.hasWarning) {
              setPendingStageDup({
                rule: check.rule,
                questionPrompt: check.questionPrompt,
                matches: check.matches,
              });
              setSaving(false);
              return;
            }
          }
        }
      }

      if (learnRepeatable && pendingStageDup?.rule) {
        await api.updateStageRule(pendingStageDup.rule.id, { mode: 'repeatable' });
      }

      if (registrationMode === 'global') {
        const cleanTotal = Math.round(Number(globalTotal) * 100) / 100;
        await api.createExpense({
          fecha,
          fincaId: selectedFarmId,
          campo: selectedCampo,
          etapa: farm?.etapaActual || '',
          variedad: farm?.variedades[0] || '',
          actividad: globalActividad.trim() || globalCategoria || 'Compra de insumos',
          categoria: globalCategoria,
          descripcion: globalDescripcion.trim(),
          proveedor,
          cantidad: 1,
          unidad: 'factura global',
          precioUnitario: cleanTotal,
          importe: cleanTotal,
          numeroFactura,
          observaciones: buildGlobalObservaciones(),
          sourceMethod: 'factura',
          receiptImageData: previewUrl,
          confirmDuplicate: confirmDuplicate || forceStageConfirm,
        });
      } else {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          await api.createExpense({
            fecha,
            fincaId: selectedFarmId,
            campo: selectedCampo,
            etapa: farm?.etapaActual || '',
            variedad: farm?.variedades[0] || '',
            actividad: (item.actividad || item.categoria || '').trim() || 'Otros gastos',
            categoria: item.categoria,
            descripcion: item.descripcion,
            proveedor,
            cantidad: item.cantidad,
            unidad: item.unidad,
            precioUnitario: item.precioUnitario,
            importe: item.subtotal,
            numeroFactura,
            observaciones: ocrResult?.observaciones || 'Escaneado desde fotografía de factura',
            sourceMethod: 'factura',
            receiptImageData: i === 0 ? previewUrl : null,
            confirmDuplicate: confirmDuplicate || forceStageConfirm || i > 0,
          });
        }
      }
      setPendingStageDup(null);
      onSaved();
      resetAndClose();
    } catch (err: any) {
      if (err?.duplicate && err?.duplicateType === 'stage_once') {
        setPendingStageDup({
          rule: err.stageRule || null,
          questionPrompt: err.message,
          matches: Array.isArray(err.existingMatches) ? err.existingMatches : [],
        });
      } else {
        setError(err?.message || 'Error al guardar los conceptos de la factura.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAll = () => executeSaveAll(false, false);

  const resetAndClose = () => {
    setPreviewUrl(null);
    setOcrResult(null);
    setItems([]);
    setError(null);
    setPendingStageDup(null);
    onClose();
  };

  const currentFarm = farms.find((f) => f.id === selectedFarmId);
  const totalComputed = items.reduce((s, it) => s + (Number(it.subtotal) || 0), 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-t-2xl sm:rounded-xl w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="bg-[#1F4E23] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Camera className="w-5 h-5 text-[#DCE6CA]" />
            <div>
              <h2 className="text-base font-bold leading-tight">
                Lectura Inteligente de Facturas (OCR)
              </h2>
              <p className="text-[11px] text-[#DCE6CA]">
                Elige registrarla producto por producto o como un gasto único global con su detalle visible
              </p>
            </div>
          </div>
          <button
            onClick={resetAndClose}
            className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Hidden file inputs */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => handleImageSelected(e.target.files?.[0])}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleImageSelected(e.target.files?.[0])}
          />

          {/* Modo de registro selector (visible siempre para elegir antes o después de escanear) */}
          <div className="bg-white border border-[#C6D4B0] rounded-xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#1F4E23]">
                ¿Cómo deseas registrar esta factura en Gastos?
              </span>
              <span className="text-[11px] text-[#64748B]">
                Puedes cambiarlo antes o después de leer la foto
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRegistrationMode('detallado')}
                className={`min-h-[46px] px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                  registrationMode === 'detallado'
                    ? 'bg-[#1F4E23] text-white border-[#1F4E23] shadow-xs'
                    : 'bg-[#FAFBF7] text-[#1E293B] border-[#CBD5E1] hover:border-[#8BAE5C]'
                }`}
              >
                <div className="text-xs font-bold">
                  Detallado (Producto por producto)
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    registrationMode === 'detallado' ? 'text-[#DCE6CA]' : 'text-[#64748B]'
                  }`}
                >
                  Crea un gasto separado por cada línea de la factura
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRegistrationMode('global');
                  if (items.length > 0 && !globalDescripcion.trim()) {
                    hydrateGlobalFieldsFromItems(
                      items,
                      ocrResult?.total || totalComputed,
                      numeroFactura
                    );
                  }
                }}
                className={`min-h-[46px] px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                  registrationMode === 'global'
                    ? 'bg-[#1F4E23] text-white border-[#1F4E23] shadow-xs'
                    : 'bg-[#FAFBF7] text-[#1E293B] border-[#CBD5E1] hover:border-[#8BAE5C]'
                }`}
              >
                <div className="text-xs font-bold">
                  Gasto Único Global (1 monto con detalle visible)
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    registrationMode === 'global' ? 'text-[#DCE6CA]' : 'text-[#64748B]'
                  }`}
                >
                  Registra un solo monto total y conserva la lista de productos visible adentro
                </div>
              </button>
            </div>
          </div>

          {/* Capture / Upload / Voice buttons */}
          <div className={`grid grid-cols-1 ${onOpenVoice ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={analyzing}
              className="min-h-[52px] px-4 py-3 rounded-xl bg-[#1F4E23] hover:bg-[#2B632F] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Camera className="w-5 h-5" />
              Tomar Foto con Cámara
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={analyzing}
              className="min-h-[52px] px-4 py-3 rounded-xl border border-[#8BAE5C] bg-[#EBF2DE] hover:bg-[#DFECC9] text-[#1F4E23] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-5 h-5" />
              Subir Imagen de Galería / PC
            </button>
            {onOpenVoice && (
              <button
                type="button"
                disabled={analyzing}
                onClick={() => {
                  resetAndClose();
                  onOpenVoice();
                }}
                className="min-h-[52px] px-4 py-3 rounded-xl bg-[#4E7428] hover:bg-[#3F601E] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Mic className="w-5 h-5" />
                Ingresar por Voz (Auto)
              </button>
            )}
          </div>

          {analyzing && (
            <div className="p-6 bg-white border border-[#D4DFC1] rounded-xl flex flex-col items-center justify-center gap-2 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-[#4E7428]" />
              <p className="text-sm font-semibold text-[#1F4E23]">
                Extrayendo proveedor, productos, montos y verificando duplicados...
              </p>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {ocrResult && !analyzing && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Thumbnail */}
              <div className="bg-white border border-[#D4DFC1] rounded-xl p-3 flex flex-col gap-2">
                <span className="text-xs font-bold text-[#1F4E23]">
                  Imagen original adjunta
                </span>
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Factura capturada"
                    className="w-full max-h-64 object-contain rounded-lg border border-slate-200 bg-slate-50"
                  />
                )}
                {ocrResult.uncertainFields.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    <strong>Campos por verificar:</strong>{' '}
                    {ocrResult.uncertainFields.join(', ')}. Por favor confirma los valores antes de guardar.
                  </div>
                )}
              </div>

              {/* Editable Extracted Fields */}
              <div className="lg:col-span-2 space-y-3">
                {ocrResult.possibleDuplicate && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2">
                    <div className="flex items-start gap-2 font-semibold">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>Posible factura duplicada: {ocrResult.duplicateReason}</span>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmDuplicate}
                        onChange={(e) => setConfirmDuplicate(e.target.checked)}
                        className="accent-amber-700"
                      />
                      Confirmar que es una compra distinta y guardar de todos modos
                    </label>
                  </div>
                )}

                <div className="bg-white border border-[#D4DFC1] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-[#475569] mb-1">
                      Finca destino *{isFarmIsolated ? ' (pestaña activa)' : ''}
                    </label>
                    <select
                      disabled={isFarmIsolated}
                      value={isFarmIsolated && activeFarmId ? activeFarmId : selectedFarmId}
                      onChange={(e) => {
                        setSelectedFarmId(e.target.value);
                        setSelectedCampo('');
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
                    <label className="block font-semibold text-[#475569] mb-1">
                      Campo / Parcela
                    </label>
                    <datalist id="ocr-campos-list">
                      {(currentFarm?.campos || []).map((c) => (
                        <option key={c.id} value={c.nombre} />
                      ))}
                    </datalist>
                    <input
                      type="text"
                      list="ocr-campos-list"
                      value={selectedCampo}
                      onChange={(e) => setSelectedCampo(e.target.value)}
                      placeholder="General de la finca o escribir lote"
                      className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#475569] mb-1">
                      Proveedor
                    </label>
                    <input
                      type="text"
                      value={proveedor}
                      onChange={(e) => setProveedor(e.target.value)}
                      className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-[#475569] mb-1">
                        Fecha
                      </label>
                      <input
                        type="date"
                        value={fecha}
                        onChange={(e) => setFecha(e.target.value)}
                        className="w-full px-2 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#475569] mb-1">
                        No. Factura
                      </label>
                      <input
                        type="text"
                        value={numeroFactura}
                        onChange={(e) => setNumeroFactura(e.target.value)}
                        className="w-full px-2 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                      />
                    </div>
                  </div>
                </div>

                {/* Global Single Expense Editor (when Global Mode is selected) */}
                {registrationMode === 'global' && (
                  <div className="bg-[#DCF0DF]/40 border border-[#0A3D1F]/30 rounded-xl p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-[#0A3D1F]">
                          Registro como Gasto Único Global (1 sola fila en Gastos)
                        </h3>
                        <p className="text-[11px] text-slate-600">
                          Se guardará un solo monto total de factura y los {items.length} productos extraídos quedarán visibles dentro del detalle del gasto.
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-[#0A3D1F] text-white font-bold tabular-nums">
                        {formatCurrency(globalTotal)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-[#334155] mb-1">
                          Descripción principal del gasto único *
                        </label>
                        <input
                          type="text"
                          value={globalDescripcion}
                          onChange={(e) => setGlobalDescripcion(e.target.value)}
                          placeholder="Ej: Factura #102 — Hokuto, Paracuat, Omerun"
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Categoría general *
                        </label>
                        <select
                          value={globalCategoria}
                          onChange={(e) =>
                            setGlobalCategoria(e.target.value as ExpenseCategory)
                          }
                          className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                        >
                          {EXPENSE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-semibold text-[#334155] mb-1">
                            Labor / Actividad
                          </label>
                          <input
                            type="text"
                            value={globalActividad}
                            onChange={(e) => setGlobalActividad(e.target.value)}
                            placeholder="Compra de insumos"
                            className="w-full px-2 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[#334155] mb-1">
                            Monto Total Global (RD$) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            value={globalTotal}
                            onChange={(e) => setGlobalTotal(Number(e.target.value))}
                            className="w-full px-2 py-2 border border-[#0A3D1F] rounded-lg bg-white text-right font-bold text-[#0A3D1F] tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Line Items (editable in both modes so user can verify/tweak product breakdown) */}
                <div className="bg-white border border-[#D4DFC1] rounded-xl overflow-hidden">
                  <div className="bg-[#EBF2DE] px-3 py-2 flex items-center justify-between text-xs font-bold text-[#1F4E23]">
                    <span>
                      {registrationMode === 'global'
                        ? `Detalle interno visible dentro del Gasto Único (${items.length} productos)`
                        : `Conceptos Extraídos a guardar por separado (${items.length})`}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) => [
                          ...prev,
                          {
                            descripcion: '',
                            categoria: 'Otros gastos',
                            cantidad: 1,
                            unidad: 'unidad',
                            precioUnitario: 0,
                            subtotal: 0,
                            needsReview: false,
                          },
                        ])
                      }
                      className="text-xs flex items-center gap-1 text-[#4E7428] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Agregar línea
                    </button>
                  </div>

                  <datalist id="ocr-cats-list">
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>

                  <div className="divide-y divide-[#E2E8F0]">
                    {items.map((it, idx) => (
                      <div
                        key={idx}
                        className={`p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs ${
                          it.needsReview ? 'bg-amber-50/50' : ''
                        }`}
                      >
                        <div className="sm:col-span-3">
                          <input
                            type="text"
                            value={it.descripcion}
                            onChange={(e) =>
                              updateItem(idx, { descripcion: e.target.value })
                            }
                            placeholder="Descripción"
                            className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            value={it.unidad || ''}
                            onChange={(e) =>
                              updateItem(idx, { unidad: e.target.value })
                            }
                            placeholder="Unidad (L, saco...)"
                            className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            list="ocr-cats-list"
                            value={it.categoria}
                            onChange={(e) =>
                              updateItem(idx, {
                                categoria: e.target.value as ExpenseCategory,
                              })
                            }
                            placeholder="Categoría"
                            className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded bg-white"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            step="0.01"
                            value={it.cantidad}
                            onChange={(e) =>
                              updateItem(idx, { cantidad: Number(e.target.value) })
                            }
                            className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded text-right tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            step="0.01"
                            value={it.precioUnitario}
                            onChange={(e) =>
                              updateItem(idx, {
                                precioUnitario: Number(e.target.value),
                              })
                            }
                            className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded text-right tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-1 flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setPendingRemoveIdx(idx)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                            title="Quitar línea"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="bg-[#F4F8EC] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#1F4E23] border-t border-[#D6E2C4]">
                    <span>TOTAL FACTURA EXTRAÍDO: {formatCurrency(ocrResult.total)}</span>
                    <span className="tabular-nums">
                      {registrationMode === 'global'
                        ? `GASTO ÚNICO A GUARDAR: ${formatCurrency(globalTotal)} (Detalle: ${formatCurrency(totalComputed)})`
                        : `TOTAL DETALLADO (${items.length} filas): ${formatCurrency(totalComputed)}`}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {ocrResult && items.length > 0 && (
          <div className="bg-[#EBF2DE] border-t border-[#C6D4B0] px-5 py-3 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="min-h-[44px] px-4 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAll}
              className="min-h-[44px] px-5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {registrationMode === 'global'
                ? 'Guardar como 1 Gasto Único Global (+ Detalle Visible)'
                : `Guardar ${items.length} Gastos Detallados + Foto`}
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={pendingRemoveIdx !== null}
        title="Quitar línea de factura"
        message={
          pendingRemoveIdx !== null
            ? `¿Deseas realmente eliminar la línea "${
                items[pendingRemoveIdx]?.descripcion || `Artículo ${pendingRemoveIdx + 1}`
              }" de esta factura?`
            : ''
        }
        confirmLabel="Sí, quitar línea"
        onCancel={() => setPendingRemoveIdx(null)}
        onConfirm={() => {
          if (pendingRemoveIdx === null) return;
          setItems((prev) => prev.filter((_, i) => i !== pendingRemoveIdx));
          setPendingRemoveIdx(null);
        }}
      />

      <StageDuplicateModal
        isOpen={Boolean(pendingStageDup)}
        rule={pendingStageDup?.rule || null}
        questionPrompt={pendingStageDup?.questionPrompt || ''}
        matches={pendingStageDup?.matches || []}
        loading={saving}
        canLearnRule
        onConfirmSupplement={() => void executeSaveAll(true, false)}
        onMarkRepeatableAndSave={() => void executeSaveAll(true, true)}
        onCancel={() => setPendingStageDup(null)}
      />
    </div>
  );
};
