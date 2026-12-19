import React, { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Palette,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import {
  IssuedReceiptRecord,
  ReceiptFormatTemplate,
  ReceiptLineItem,
  ReceiptVoucherData,
} from '../types/agro';
import {
  BUILT_IN_GOSEN_TEMPLATE,
  RECEIPT_MODALITY_OPTIONS,
  TERRAIN_TYPE_SUGGESTIONS,
  formatReceiptDateDDMMYYYY,
  formatReceiptMoney,
  formatReceiptQty,
  resolveReceiptSubtitle,
  resolveReceiptTitle,
  resolveRightSignature,
} from '../utils/receiptTemplates';
import {
  exportReceiptVoucherExcel,
  exportReceiptVoucherPdf,
  issueVoucherWithNumber,
} from '../utils/receiptExport';
import { CustomReceiptTemplatesPanel } from './CustomReceiptTemplatesPanel';

interface ReceiptVoucherModalProps {
  isOpen: boolean;
  initialVoucher: ReceiptVoucherData | null;
  templates: ReceiptFormatTemplate[];
  defaultTemplateId: string;
  onTemplatesUpdated: (
    templates: ReceiptFormatTemplate[],
    defaultTemplateId: string
  ) => void;
  onReceiptIssued?: (receipt: IssuedReceiptRecord) => void;
  canEdit: boolean;
  onClose: () => void;
}

export const ReceiptVoucherModal: React.FC<ReceiptVoucherModalProps> = ({
  isOpen,
  initialVoucher,
  templates,
  defaultTemplateId,
  onTemplatesUpdated,
  onReceiptIssued,
  canEdit,
  onClose,
}) => {
  const [voucher, setVoucher] = useState<ReceiptVoucherData | null>(initialVoucher);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    defaultTemplateId || BUILT_IN_GOSEN_TEMPLATE.id
  );
  const [orientationOverride, setOrientationOverride] = useState<
    'landscape' | 'portrait' | null
  >(null);
  const [showTemplatesDrawer, setShowTemplatesDrawer] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [issuingNumber, setIssuingNumber] = useState(false);

  useEffect(() => {
    if (isOpen && initialVoucher) {
      setVoucher(initialVoucher);
      setOrientationOverride(null);
      setShowTemplatesDrawer(false);
    }
  }, [isOpen, initialVoucher]);

  useEffect(() => {
    if (!templates.some((t) => t.id === selectedTemplateId)) {
      setSelectedTemplateId(defaultTemplateId || BUILT_IN_GOSEN_TEMPLATE.id);
    }
  }, [templates, defaultTemplateId, selectedTemplateId]);

  const baseTemplate = useMemo(
    () =>
      templates.find((t) => t.id === selectedTemplateId) ||
      templates.find((t) => t.id === defaultTemplateId) ||
      BUILT_IN_GOSEN_TEMPLATE,
    [templates, selectedTemplateId, defaultTemplateId]
  );

  const effectiveTemplate: ReceiptFormatTemplate = useMemo(
    () =>
      orientationOverride
        ? {
            ...baseTemplate,
            layout: {
              ...baseTemplate.layout,
              orientation: orientationOverride,
            },
          }
        : baseTemplate,
    [baseTemplate, orientationOverride]
  );

  if (!isOpen || !voucher) return null;

  const computedTotal = voucher.items.reduce(
    (s, it) => s + (Number(it.total) || 0),
    0
  );
  const voucherWithTotal: ReceiptVoucherData = {
    ...voucher,
    totalAmount: computedTotal,
  };

  const updateItem = (idx: number, patch: Partial<ReceiptLineItem>) => {
    const nextItems = voucher.items.map((it, i) => {
      if (i !== idx) return it;
      const merged = { ...it, ...patch };
      if (patch.quantity !== undefined || patch.unitPrice !== undefined) {
        merged.total =
          Math.round(
            (Number(merged.quantity) || 0) * (Number(merged.unitPrice) || 0) * 100
          ) / 100;
      }
      return merged;
    });
    setVoucher({ ...voucher, items: nextItems });
  };

  const addLineItem = () => {
    const nextRef = String(voucher.items.length + 1).padStart(3, '0');
    setVoucher({
      ...voucher,
      items: [
        ...voucher.items,
        {
          refNumber: nextRef,
          description: `${voucher.modalidadAplicacion} — ${voucher.fincasLabel || 'Finca'}`,
          quantity: 1,
          unitLabel: 'tarea',
          unitPrice: 0,
          total: 0,
        },
      ],
    });
  };

  const removeLineItem = (idx: number) => {
    if (voucher.items.length <= 1) return;
    const filtered = voucher.items
      .filter((_, i) => i !== idx)
      .map((it, i) => ({
        ...it,
        refNumber: String(i + 1).padStart(3, '0'),
      }));
    setVoucher({ ...voucher, items: filtered });
  };

  const ensureIssuedVoucher = async (): Promise<ReceiptVoucherData> => {
    setIssuingNumber(true);
    try {
      const { voucher: hydrated, issuedReceipt } = await issueVoucherWithNumber(
        voucherWithTotal,
        effectiveTemplate
      );
      if (issuedReceipt) {
        setVoucher(hydrated);
        onReceiptIssued?.(issuedReceipt);
      }
      return hydrated;
    } finally {
      setIssuingNumber(false);
    }
  };

  const handleDownloadPdf = async () => {
    const hydrated = await ensureIssuedVoucher();
    exportReceiptVoucherPdf(hydrated, effectiveTemplate);
  };

  const handleDownloadExcel = async () => {
    setExportingExcel(true);
    try {
      const hydrated = await ensureIssuedVoucher();
      await exportReceiptVoucherExcel(hydrated, effectiveTemplate);
    } finally {
      setExportingExcel(false);
    }
  };

  const pal = effectiveTemplate.palette;
  const lay = effectiveTemplate.layout;
  const resolvedTitle = resolveReceiptTitle(voucherWithTotal, effectiveTemplate);
  const resolvedSubtitle = resolveReceiptSubtitle(voucherWithTotal, effectiveTemplate);
  const resolvedRightSig = resolveRightSignature(voucherWithTotal, effectiveTemplate);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <Printer className="w-5 h-5 text-[#0A3D1F] shrink-0" />
              <span>Constancia de Pago / Recibo Imprimible (8.5×11)</span>
              {voucher.receiptNumber ? (
                <span className="px-2.5 py-0.5 rounded-md bg-[#0A3D1F] text-white text-xs font-extrabold tracking-wide">
                  {voucher.receiptNumber}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-md bg-[#DCF0DF] text-[#0A3D1F] text-[11px] font-bold">
                  Nro. único se asignará al emitir
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Personaliza proveedor, modalidad, tipo de terreno o plantilla; al emitir o descargar se guarda con su número único consecutivo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && !voucher.receiptNumber && (
              <button
                type="button"
                disabled={issuingNumber}
                onClick={() => void ensureIssuedVoucher()}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-[#0A3D1F] bg-[#DCF0DF]/60 hover:bg-[#DCF0DF] text-[#0A3D1F] px-3 py-2 text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                {issuingNumber ? 'Emitiendo...' : 'Asignar Nro. Recibo'}
              </button>
            )}
            <button
              type="button"
              disabled={issuingNumber}
              onClick={() => void handleDownloadPdf()}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg bg-[#0A3D1F] hover:bg-[#114C20] text-white px-3.5 py-2 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              <FileText className="w-4 h-4" />
              Descargar PDF (8.5×11)
            </button>
            <button
              type="button"
              disabled={exportingExcel || issuingNumber}
              onClick={() => void handleDownloadExcel()}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-lg border border-[#0A3D1F] bg-white hover:bg-[#DCF0DF]/40 text-[#0A3D1F] px-3.5 py-2 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exportingExcel ? 'Generando...' : 'Descargar Excel (.xlsx)'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
              aria-label="Cerrar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Template Bar */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                  Formato / Plantilla
                </label>
                <select
                  value={effectiveTemplate.id}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                  Orientación Carta (8.5×11)
                </label>
                <select
                  value={effectiveTemplate.layout.orientation}
                  onChange={(e) =>
                    setOrientationOverride(
                      e.target.value === 'portrait' ? 'portrait' : 'landscape'
                    )
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="landscape">Horizontal 11 × 8.5 (Igual al recibo modelo)</option>
                  <option value="portrait">Vertical 8.5 × 11</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowTemplatesDrawer((v) => !v)}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3.5 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
            >
              <Palette className="w-4 h-4 text-[#0A3D1F]" />
              {showTemplatesDrawer
                ? 'Ocultar gestor de formatos'
                : 'Subir foto de otro formato / Plantillas'}
            </button>
          </div>

          {showTemplatesDrawer && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <CustomReceiptTemplatesPanel
                templates={templates}
                defaultTemplateId={defaultTemplateId}
                onTemplatesUpdated={onTemplatesUpdated}
                sampleVoucher={voucherWithTotal}
                canEdit={canEdit}
                compact
                onSelectTemplate={(id) => {
                  setSelectedTemplateId(id);
                  setShowTemplatesDrawer(false);
                }}
              />
            </div>
          )}

          {/* Editable Voucher Form + Exact Paper Preview */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Left: Editable Fields */}
            <div className="xl:col-span-5 space-y-3.5 rounded-xl border border-slate-200 bg-white p-4">
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Datos del comprobante
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Proveedor / Beneficiario
                  </label>
                  <input
                    type="text"
                    value={voucher.proveedor}
                    onChange={(e) => {
                      const nextProv = e.target.value;
                      setVoucher({
                        ...voucher,
                        proveedor: nextProv,
                        signerRightLabel: `Proveedor / Recibido por ${nextProv || 'Proveedor'}`,
                      });
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fecha de registro
                  </label>
                  <input
                    type="date"
                    value={voucher.fecha.slice(0, 10)}
                    onChange={(e) => setVoucher({ ...voucher, fecha: e.target.value })}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Modalidad / Servicio
                  </label>
                  <select
                    value={
                      RECEIPT_MODALITY_OPTIONS.includes(voucher.modalidadAplicacion)
                        ? voucher.modalidadAplicacion
                        : '__custom__'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setVoucher({
                        ...voucher,
                        modalidadAplicacion: val === '__custom__' ? '' : val,
                      });
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 bg-white"
                  >
                    {RECEIPT_MODALITY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    <option value="__custom__">Otra modalidad personalizada...</option>
                  </select>
                  {!RECEIPT_MODALITY_OPTIONS.includes(voucher.modalidadAplicacion) && (
                    <input
                      type="text"
                      value={voucher.modalidadAplicacion}
                      onChange={(e) =>
                        setVoucher({ ...voucher, modalidadAplicacion: e.target.value })
                      }
                      placeholder="Escribe la modalidad (ej. Aplicación Aérea)"
                      className="mt-1.5 w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs text-slate-900"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipo de Terreno
                  </label>
                  <input
                    type="text"
                    list="terrain-type-suggestions"
                    value={voucher.tipoTerreno}
                    onChange={(e) =>
                      setVoucher({ ...voucher, tipoTerreno: e.target.value })
                    }
                    placeholder="Ej. Bajo riego / Fango o Terreno seco"
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  />
                  <datalist id="terrain-type-suggestions">
                    {TERRAIN_TYPE_SUGGESTIONS.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Fincas / Destinos
                </label>
                <input
                  type="text"
                  value={voucher.fincasLabel}
                  onChange={(e) =>
                    setVoucher({ ...voucher, fincasLabel: e.target.value })
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </div>

              {/* Line Items Editor */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Conceptos del recibo ({voucher.items.length})
                  </span>
                  <button
                    type="button"
                    onClick={addLineItem}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A3D1F] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Agregar línea
                  </button>
                </div>

                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {voucher.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-500 w-9 shrink-0">
                          {item.refNumber}
                        </span>
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) =>
                            updateItem(idx, { description: e.target.value })
                          }
                          placeholder="Descripción de labor o servicio"
                          className="flex-1 min-h-[36px] rounded border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        />
                        {voucher.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeLineItem(idx)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                            title="Quitar línea"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500">
                            Cantidad / Tareas
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            value={item.quantity}
                            onChange={(e) =>
                              updateItem(idx, {
                                quantity: Number(e.target.value) || 0,
                              })
                            }
                            className="w-full min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs text-right tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500">
                            Precio / Tarea (RD$)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(e) =>
                              updateItem(idx, {
                                unitPrice: Number(e.target.value) || 0,
                              })
                            }
                            className="w-full min-h-[34px] rounded border border-slate-300 bg-white px-2 text-xs text-right tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500">
                            Importe Total
                          </label>
                          <div className="min-h-[34px] rounded border border-slate-200 bg-slate-100 px-2 flex items-center justify-end text-xs font-bold text-slate-900 tabular-nums">
                            {formatReceiptMoney(item.total, lay.currencyPrefix)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Texto firma izquierda
                  </label>
                  <input
                    type="text"
                    value={voucher.signerLeftLabel}
                    onChange={(e) =>
                      setVoucher({ ...voucher, signerLeftLabel: e.target.value })
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Texto firma derecha
                  </label>
                  <input
                    type="text"
                    value={voucher.signerRightLabel}
                    onChange={(e) =>
                      setVoucher({ ...voucher, signerRightLabel: e.target.value })
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900"
                  />
                </div>
              </div>
            </div>

            {/* Right: Live Printable 8.5x11 Sheet Preview */}
            <div className="xl:col-span-7 bg-slate-100 rounded-xl border border-slate-200 p-3 sm:p-5 flex flex-col justify-center">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2 flex items-center justify-between">
                <span>Vista previa exacta Carta (8.5 × 11)</span>
                <span className="text-slate-600">
                  {lay.orientation === 'portrait' ? 'Vertical 8.5×11' : 'Horizontal 11×8.5'}
                </span>
              </div>

              <div
                className="bg-white rounded-lg shadow-md border border-slate-300 p-5 sm:p-8 flex flex-col justify-between min-h-[380px]"
                style={{ color: pal.textDarkHex }}
              >
                <div>
                  {/* Header Title & Subtitle */}
                  <div className="text-center mb-4">
                    <h2
                      className="text-sm sm:text-base font-bold tracking-tight leading-snug"
                      style={{ color: pal.primaryDarkHex }}
                    >
                      {resolvedTitle}
                    </h2>
                    <p
                      className="text-xs italic mt-0.5"
                      style={{ color: pal.mutedTextHex }}
                    >
                      {resolvedSubtitle}
                    </p>
                  </div>

                  {/* Metadata Box */}
                  <div
                    className="rounded-none border px-3.5 py-2.5 mb-4 text-xs grid grid-cols-1 sm:grid-cols-2 gap-y-1 gap-x-4"
                    style={{
                      backgroundColor: pal.metaBgHex,
                      borderColor: pal.borderHex,
                    }}
                  >
                    <div>
                      <span className="font-medium">{lay.providerLabel}</span>{' '}
                      {voucher.proveedor || '-'}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-medium">{lay.dateLabel}</span>{' '}
                        {formatReceiptDateDDMMYYYY(voucher.fecha)}
                      </span>
                      <span
                        className="font-extrabold"
                        style={{ color: pal.primaryDarkHex }}
                      >
                        No. Recibo: {voucher.receiptNumber || 'REC-AUTO'}
                      </span>
                    </div>
                    <div>
                      <span className="font-medium">{lay.farmsLabel}</span>{' '}
                      {voucher.fincasLabel || '-'}
                    </div>
                    <div className="text-slate-600">
                      <span className="font-medium">Modalidad:</span>{' '}
                      {voucher.modalidadAplicacion}
                    </div>
                    {voucher.tipoTerreno && voucher.tipoTerreno.trim() && (
                      <div className="sm:col-span-2">
                        <span className="font-medium">{lay.terrainLabel}</span>{' '}
                        {voucher.tipoTerreno}
                      </div>
                    )}
                  </div>

                  {/* Table */}
                  <div className="overflow-x-auto">
                    <table
                      className="w-full border-collapse text-xs"
                      style={{ borderColor: pal.borderHex }}
                    >
                      <thead>
                        <tr
                          style={{
                            backgroundColor: pal.headerBgHex,
                            color: pal.headerTextHex,
                          }}
                        >
                          <th
                            className="py-2 px-2.5 font-bold text-center border"
                            style={{ borderColor: pal.headerBgHex }}
                          >
                            {lay.columns[0]}
                          </th>
                          <th
                            className="py-2 px-2.5 font-bold text-left border"
                            style={{ borderColor: pal.headerBgHex }}
                          >
                            {lay.columns[1]}
                          </th>
                          <th
                            className="py-2 px-2.5 font-bold text-right border"
                            style={{ borderColor: pal.headerBgHex }}
                          >
                            {lay.columns[2]}
                          </th>
                          <th
                            className="py-2 px-2.5 font-bold text-right border"
                            style={{ borderColor: pal.headerBgHex }}
                          >
                            {lay.columns[3]}
                          </th>
                          <th
                            className="py-2 px-2.5 font-bold text-right border"
                            style={{ borderColor: pal.headerBgHex }}
                          >
                            {lay.columns[4]}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {voucher.items.map((item, i) => (
                          <tr key={i}>
                            <td
                              className="py-1.5 px-2.5 text-center border tabular-nums"
                              style={{ borderColor: pal.borderHex }}
                            >
                              {item.refNumber}
                            </td>
                            <td
                              className="py-1.5 px-2.5 text-left border"
                              style={{ borderColor: pal.borderHex }}
                            >
                              {item.description}
                            </td>
                            <td
                              className="py-1.5 px-2.5 text-right border tabular-nums"
                              style={{ borderColor: pal.borderHex }}
                            >
                              {formatReceiptQty(item.quantity)}
                            </td>
                            <td
                              className="py-1.5 px-2.5 text-right border tabular-nums"
                              style={{ borderColor: pal.borderHex }}
                            >
                              {formatReceiptMoney(item.unitPrice, lay.currencyPrefix)}
                            </td>
                            <td
                              className="py-1.5 px-2.5 text-right border tabular-nums font-medium"
                              style={{ borderColor: pal.borderHex }}
                            >
                              {formatReceiptMoney(item.total, lay.currencyPrefix)}
                            </td>
                          </tr>
                        ))}

                        {/* TOTAL A PAGAR Row */}
                        <tr
                          style={{
                            backgroundColor: pal.totalBgHex,
                            color: pal.totalTextHex,
                            borderBottom: lay.showDoubleTotalBorder
                              ? `3px double ${pal.primaryDarkHex}`
                              : `2px solid ${pal.primaryDarkHex}`,
                          }}
                        >
                          <td
                            colSpan={4}
                            className="py-2 px-2.5 text-center font-bold border"
                            style={{ borderColor: pal.borderHex }}
                          >
                            {lay.totalLabel}
                          </td>
                          <td
                            className="py-2 px-2.5 text-right font-bold border tabular-nums"
                            style={{ borderColor: pal.borderHex }}
                          >
                            {formatReceiptMoney(computedTotal, lay.currencyPrefix)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Signatures */}
                <div className="grid grid-cols-2 gap-8 mt-14 pt-4 text-xs">
                  <div className="text-center">
                    <div
                      className="border-t pt-1.5 italic"
                      style={{ borderColor: pal.textDarkHex }}
                    >
                      {voucher.signerLeftLabel}
                    </div>
                  </div>
                  <div className="text-center">
                    <div
                      className="border-t pt-1.5 italic"
                      style={{ borderColor: pal.textDarkHex }}
                    >
                      {resolvedRightSig}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
