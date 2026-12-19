import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Palette,
  Save,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { ReceiptFormatTemplate, ReceiptVoucherData } from '../types/agro';
import { api } from '../utils/api';
import { BUILT_IN_GOSEN_TEMPLATE } from '../utils/receiptTemplates';
import { exportReceiptVoucherExcel, exportReceiptVoucherPdf } from '../utils/receiptExport';

interface CustomReceiptTemplatesPanelProps {
  templates: ReceiptFormatTemplate[];
  defaultTemplateId: string;
  onTemplatesUpdated: (templates: ReceiptFormatTemplate[], defaultTemplateId: string) => void;
  sampleVoucher?: ReceiptVoucherData;
  canEdit: boolean;
  compact?: boolean;
  onSelectTemplate?: (templateId: string) => void;
}

const SAMPLE_VOUCHER: ReceiptVoucherData = {
  modalidadAplicacion: 'Aplicación con Dron',
  tipoTerreno: 'Bajo riego / Fango',
  proveedor: 'Agroservicios Gosén',
  fincasLabel: 'Finca Laurel y Las Gordas',
  fecha: new Date().toISOString().slice(0, 10),
  items: [
    {
      refNumber: '001',
      description: 'Aplicación de Veneno de Caracol — Finca Laurel',
      quantity: 86,
      unitLabel: 'tarea',
      unitPrice: 30,
      total: 2580,
    },
    {
      refNumber: '002',
      description: 'Siembra / Regada de Semilla de Arroz — Las Gordas',
      quantity: 50,
      unitLabel: 'tarea',
      unitPrice: 60,
      total: 3000,
    },
  ],
  totalAmount: 5580,
  signerLeftLabel: 'Recibido Conforme / Pagado',
  signerRightLabel: 'Proveedor / Recibido por Agroservicios Gosén',
};

function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const match = result.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        resolve({ mimeType: match[1] || file.type || 'image/jpeg', base64: match[2] });
      } else {
        resolve({ mimeType: file.type || 'image/jpeg', base64: result });
      }
    };
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

export const CustomReceiptTemplatesPanel: React.FC<CustomReceiptTemplatesPanelProps> = ({
  templates,
  defaultTemplateId,
  onTemplatesUpdated,
  sampleVoucher,
  canEdit,
  compact = false,
  onSelectTemplate,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [nameHint, setNameHint] = useState('');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [draft, setDraft] = useState<Omit<
    ReceiptFormatTemplate,
    'id' | 'isBuiltIn' | 'isDefault' | 'createdAt' | 'updatedAt'
  > | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [setAsDefaultOnSave, setSetAsDefaultOnSave] = useState(true);

  const testVoucher = sampleVoucher || SAMPLE_VOUCHER;

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setAnalyzing(true);
    try {
      const { base64, mimeType } = await fileToBase64(file);
      setPreviewDataUrl(`data:${mimeType};base64,${base64}`);
      const res = await api.extractReceiptTemplateFromPhoto({
        imageBase64: base64,
        mimeType,
        templateNameHint: nameHint.trim() || undefined,
      });
      setEditingId(null);
      setDraft(res.extracted);
      setStatusMsg('Formato y paleta de colores detectados. Revisa o ajusta antes de guardar.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo analizar la foto del recibo.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      setErrorMsg('Escribe un nombre para la plantilla.');
      return;
    }
    setErrorMsg(null);
    setSaving(true);
    try {
      const res = await api.saveReceiptTemplate({
        ...(editingId ? { id: editingId } : {}),
        name: draft.name.trim(),
        description: draft.description,
        palette: draft.palette,
        layout: draft.layout,
        setAsDefault: setAsDefaultOnSave,
      });
      onTemplatesUpdated(res.templates, res.defaultTemplateId);
      if (onSelectTemplate) onSelectTemplate(res.template.id);
      setDraft(null);
      setEditingId(null);
      setPreviewDataUrl(null);
      setNameHint('');
      setStatusMsg(`Plantilla "${res.template.name}" guardada correctamente.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo guardar la plantilla.');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (id: string) => {
    setErrorMsg(null);
    try {
      const res = await api.setDefaultReceiptTemplate(id);
      onTemplatesUpdated(res.templates, res.defaultTemplateId);
      if (onSelectTemplate) onSelectTemplate(id);
      setStatusMsg('Plantilla predeterminada actualizada.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo actualizar la plantilla predeterminada.');
    }
  };

  const handleDeleteTemplate = async (tpl: ReceiptFormatTemplate) => {
    if (tpl.isBuiltIn) return;
    setErrorMsg(null);
    try {
      const res = await api.deleteReceiptTemplate(tpl.id);
      onTemplatesUpdated(res.templates, res.defaultTemplateId);
      setStatusMsg(`Plantilla "${tpl.name}" eliminada.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al eliminar la plantilla.');
    }
  };

  const handleEditExisting = (tpl: ReceiptFormatTemplate) => {
    setEditingId(tpl.isBuiltIn ? null : tpl.id);
    setDraft({
      name: tpl.isBuiltIn ? `${tpl.name} (Copia)` : tpl.name,
      description: tpl.description,
      sourceImageUrl: tpl.sourceImageUrl || null,
      palette: { ...tpl.palette },
      layout: { ...tpl.layout, columns: [...tpl.layout.columns] as [string, string, string, string, string] },
    });
    setSetAsDefaultOnSave(tpl.isDefault);
    setPreviewDataUrl(null);
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const draftPreviewTemplate: ReceiptFormatTemplate | null = draft
    ? {
        id: editingId || 'draft-preview',
        name: draft.name,
        description: draft.description,
        isBuiltIn: false,
        isDefault: false,
        palette: draft.palette,
        layout: draft.layout,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
    : null;

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Upload Photo Section */}
      {canEdit && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#0A3D1F]" />
                Subir foto de otro formato de recibo
              </h4>
              <p className="text-xs text-slate-600 mt-0.5">
                Sube una imagen o captura del recibo que deseas usar y el sistema extraerá sus colores,
                encabezados, columnas y firmas para generar PDF y Excel en 8.5×11.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
            <input
              type="text"
              value={nameHint}
              onChange={(e) => setNameHint(e.target.value)}
              placeholder="Nombre opcional (ej. Recibo Bomba / Tractor)"
              className="sm:col-span-2 w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0A3D1F]/25 focus:border-[#0A3D1F]"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={analyzing}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#0A3D1F] hover:bg-[#114C20] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2.5 transition-colors cursor-pointer"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analizando foto...
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  Subir foto de recibo
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Extracted Draft Editor */}
      {draft && draftPreviewTemplate && (
        <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Palette className="w-4 h-4 text-[#0A3D1F]" />
                {editingId ? 'Editar plantilla personalizada' : 'Plantilla detectada desde la foto'}
              </h4>
              <p className="text-xs text-slate-500">
                Puedes ajustar cualquier color, título, columna o firma antes de guardarla.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportReceiptVoucherPdf(testVoucher, draftPreviewTemplate)}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-red-600" />
                Probar PDF 8.5×11
              </button>
              <button
                type="button"
                onClick={() => exportReceiptVoucherExcel(testVoucher, draftPreviewTemplate)}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                Probar Excel 8.5×11
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {previewDataUrl && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 flex flex-col items-center justify-center">
                <img
                  src={previewDataUrl}
                  alt="Formato subido"
                  className="max-h-44 w-auto rounded object-contain"
                />
                <span className="text-[11px] text-slate-500 mt-1.5">Imagen de referencia subida</span>
              </div>
            )}

            <div className={`${previewDataUrl ? 'lg:col-span-2' : 'lg:col-span-3'} space-y-3`}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre de la plantilla
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Orientación Carta 8.5×11
                  </label>
                  <select
                    value={draft.layout.orientation}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        layout: {
                          ...draft.layout,
                          orientation: e.target.value === 'portrait' ? 'portrait' : 'landscape',
                        },
                      })
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 bg-white"
                  >
                    <option value="landscape">Horizontal (11 × 8.5 pulg.)</option>
                    <option value="portrait">Vertical (8.5 × 11 pulg.)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Título principal (usa {'{MODALIDAD_UPPER}'})
                  </label>
                  <input
                    type="text"
                    value={draft.layout.titleTemplate}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        layout: { ...draft.layout, titleTemplate: e.target.value },
                      })
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subtítulo (usa {'{PROVEEDOR}'})
                  </label>
                  <input
                    type="text"
                    value={draft.layout.subtitleTemplate}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        layout: { ...draft.layout, subtitleTemplate: e.target.value },
                      })
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  />
                </div>
              </div>

              {/* Palette swatches */}
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Paleta de colores detectada
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { key: 'primaryDarkHex' as const, label: 'Título' },
                    { key: 'headerBgHex' as const, label: 'Encabezado' },
                    { key: 'metaBgHex' as const, label: 'Caja datos' },
                    { key: 'totalBgHex' as const, label: 'Fila Total' },
                    { key: 'borderHex' as const, label: 'Bordes' },
                  ].map((sw) => (
                    <label
                      key={sw.key}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="color"
                        value={draft.palette[sw.key]}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            palette: {
                              ...draft.palette,
                              [sw.key]: e.target.value.toUpperCase(),
                            },
                          })
                        }
                        className="w-6 h-6 rounded border-0 bg-transparent p-0 cursor-pointer"
                      />
                      <span className="truncate font-medium">{sw.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* 5 Columns */}
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Columnas de la tabla (5)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                  {draft.layout.columns.map((col, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={col}
                      onChange={(e) => {
                        const nextCols = [...draft.layout.columns] as [
                          string,
                          string,
                          string,
                          string,
                          string,
                        ];
                        nextCols[idx] = e.target.value;
                        setDraft({
                          ...draft,
                          layout: { ...draft.layout, columns: nextCols },
                        });
                      }}
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900"
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Etiqueta de Total
                  </label>
                  <input
                    type="text"
                    value={draft.layout.totalLabel}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        layout: { ...draft.layout, totalLabel: e.target.value },
                      })
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Firma izquierda
                  </label>
                  <input
                    type="text"
                    value={draft.layout.leftSignatureLabel}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        layout: { ...draft.layout, leftSignatureLabel: e.target.value },
                      })
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Firma derecha
                  </label>
                  <input
                    type="text"
                    value={draft.layout.rightSignatureTemplate}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        layout: { ...draft.layout, rightSignatureTemplate: e.target.value },
                      })
                    }
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setAsDefaultOnSave}
                    onChange={(e) => setSetAsDefaultOnSave(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-[#0A3D1F]"
                  />
                  Establecer como plantilla predeterminada
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(null);
                      setEditingId(null);
                      setPreviewDataUrl(null);
                    }}
                    className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    disabled={saving}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#0A3D1F] hover:bg-[#114C20] disabled:opacity-60 text-white px-4 text-xs font-semibold cursor-pointer"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Guardar plantilla
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Saved Templates Grid */}
      <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'} gap-3`}>
        {templates.map((tpl) => {
          const isDef = tpl.id === defaultTemplateId || tpl.isDefault;
          return (
            <div
              key={tpl.id}
              className={`rounded-xl border p-3.5 transition-colors ${
                isDef ? 'border-[#0A3D1F] bg-[#DCF0DF]/20' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h5 className="text-sm font-bold text-slate-900 truncate">{tpl.name}</h5>
                  <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">{tpl.description}</p>
                </div>
                {isDef && (
                  <span className="shrink-0 inline-flex items-center gap-1 rounded-md bg-[#0A3D1F] text-white text-[11px] font-semibold px-2 py-0.5">
                    <Star className="w-3 h-3 fill-current" />
                    Activa
                  </span>
                )}
              </div>

              {tpl.sourceImageUrl && !compact && (
                <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-1.5 overflow-hidden">
                  <img
                    src={tpl.sourceImageUrl}
                    alt={tpl.name}
                    className="w-full h-24 object-contain rounded"
                  />
                </div>
              )}

              {/* Color Swatches Bar */}
              <div className="flex items-center gap-1.5 mt-3">
                {[
                  tpl.palette.primaryDarkHex,
                  tpl.palette.metaBgHex,
                  tpl.palette.totalBgHex,
                  tpl.palette.borderHex,
                ].map((hex, i) => (
                  <span
                    key={i}
                    title={hex}
                    className="w-5 h-5 rounded border border-slate-300"
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <span className="ml-auto text-[11px] text-slate-500 font-medium">
                  {tpl.layout.orientation === 'portrait' ? 'Vertical 8.5×11' : 'Horizontal 11×8.5'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-100">
                {onSelectTemplate && (
                  <button
                    type="button"
                    onClick={() => onSelectTemplate(tpl.id)}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-[#0A3D1F] text-white hover:bg-[#114C20] px-2.5 text-xs font-semibold cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Usar ahora
                  </button>
                )}
                {!isDef && canEdit && (
                  <button
                    type="button"
                    onClick={() => handleSetDefault(tpl.id)}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <Star className="w-3.5 h-3.5" />
                    Predeterminada
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleEditExisting(tpl)}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    {tpl.isBuiltIn ? 'Duplicar / Editar' : 'Editar'}
                  </button>
                )}
                {!tpl.isBuiltIn && canEdit && (
                  <button
                    type="button"
                    onClick={() => handleDeleteTemplate(tpl)}
                    className="min-h-[36px] ml-auto inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-2.5 text-xs font-medium cursor-pointer"
                    title="Eliminar plantilla"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {templates.length === 0 && (
        <div className="text-xs text-slate-500">
          Usando plantilla base: {BUILT_IN_GOSEN_TEMPLATE.name}
        </div>
      )}
    </div>
  );
};
