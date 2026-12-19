import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Mail,
  Printer,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AgroDataset, DashboardFilters } from '../types/agro';
import {
  GeneratedPdfOutput,
  PDF_REPORT_LABELS,
  PdfReportConfig,
  PdfReportType,
  generateAgroPdf,
} from '../utils/pdfGenerator';
import {
  buildExecutiveReportData,
  DEFAULT_BENCHMARK_PER_TAREA,
} from '../utils/executiveReportAnalysis';
import { getFarmDisplayName } from '../utils/agroCalculations';
import { ExecutiveReportSheet } from './ExecutiveReportSheet';

interface PdfReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  dataset: AgroDataset;
  initialReportType: PdfReportType;
  initialFilters: DashboardFilters;
}

const EXECUTIVE_DASHBOARD_TYPES = new Set<PdfReportType>([
  'resumen_general',
  'resumen_financiero',
  'periodo_etapa',
]);

export const PdfReportModal: React.FC<PdfReportModalProps> = ({
  isOpen,
  onClose,
  dataset,
  initialReportType,
  initialFilters,
}) => {
  const [reportType, setReportType] = useState<PdfReportType>(initialReportType);
  const [filters, setFilters] = useState<DashboardFilters>(initialFilters);
  const [includeChartsSummary, setIncludeChartsSummary] = useState(true);
  const [includeDetailTable, setIncludeDetailTable] = useState(true);
  const [includeObservations, setIncludeObservations] = useState(true);
  const [includeFarmComparison, setIncludeFarmComparison] = useState(
    dataset.farms.length > 1
  );
  const [benchmarkPerTarea, setBenchmarkPerTarea] = useState<number>(
    DEFAULT_BENCHMARK_PER_TAREA
  );
  const [customExecutiveNote, setCustomExecutiveNote] = useState<string>('');
  const [previewMode, setPreviewMode] = useState<'dashboard' | 'pdf'>('dashboard');
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReportType(initialReportType);
      setFilters(initialFilters);
      setIncludeFarmComparison(dataset.farms.length > 1);
      setPreviewMode(
        EXECUTIVE_DASHBOARD_TYPES.has(initialReportType) ? 'dashboard' : 'pdf'
      );
      setShowFiltersPanel(false);
      setShareFeedback(null);
    }
  }, [isOpen, initialReportType, initialFilters, dataset.farms.length]);

  const isExecutiveType = EXECUTIVE_DASHBOARD_TYPES.has(reportType);

  const executiveData = useMemo(() => {
    if (!isOpen || !isExecutiveType) return null;
    return buildExecutiveReportData(dataset, filters, benchmarkPerTarea);
  }, [isOpen, isExecutiveType, dataset, filters, benchmarkPerTarea]);

  const pdfOutput: GeneratedPdfOutput | null = useMemo(() => {
    if (!isOpen) return null;
    const cfg: PdfReportConfig = {
      reportType,
      filters,
      includeChartsSummary,
      includeDetailTable,
      includeObservations,
      includeFarmComparison,
      benchmarkPerTarea,
      customExecutiveNote,
    };
    return generateAgroPdf(dataset, cfg);
  }, [
    isOpen,
    dataset,
    reportType,
    filters,
    includeChartsSummary,
    includeDetailTable,
    includeObservations,
    includeFarmComparison,
    benchmarkPerTarea,
    customExecutiveNote,
  ]);

  useEffect(() => {
    return () => {
      if (pdfOutput?.blobUrl) {
        URL.revokeObjectURL(pdfOutput.blobUrl);
      }
    };
  }, [pdfOutput]);

  if (!isOpen || !pdfOutput) return null;

  const uniqueEtapas = Array.from(
    new Set(dataset.farms.map((f) => f.etapaActual).filter(Boolean))
  );

  const mailtoHref = executiveData
    ? `mailto:?subject=${encodeURIComponent(
        executiveData.narrative.emailSubject
      )}&body=${encodeURIComponent(executiveData.narrative.emailBody)}`
    : `mailto:?subject=${encodeURIComponent(PDF_REPORT_LABELS[reportType])}`;

  const handleDownload = () => {
    pdfOutput.doc.save(pdfOutput.fileName);
  };

  const handlePrint = () => {
    if (isExecutiveType && previewMode === 'dashboard') {
      window.print();
      return;
    }
    const iframe = document.getElementById(
      'pdf-preview-frame'
    ) as HTMLIFrameElement | null;
    if (iframe?.contentWindow) {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } else {
      window.print();
    }
  };

  const handlePrepareEmail = () => {
    pdfOutput.doc.save(pdfOutput.fileName);
    setShareFeedback(
      'PDF ejecutivo descargado y resumen listo. Adjunta el archivo PDF en el correo que se abrirá a continuación.'
    );
  };

  const handleShare = async () => {
    setShareFeedback(null);
    const file = new File([pdfOutput.blob], pdfOutput.fileName, {
      type: 'application/pdf',
    });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          title: PDF_REPORT_LABELS[reportType],
          text:
            executiveData?.narrative.emailBody ||
            'Informe generado desde Control Integral de Finca Arrocera',
          files: [file],
        });
        setShareFeedback('Informe compartido correctamente.');
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setShareFeedback('No se pudo compartir directamente. Usa Descargar PDF.');
        }
      }
    } else {
      handleDownload();
      setShareFeedback(
        'PDF descargado. Ahora puedes adjuntarlo por correo o WhatsApp desde tu dispositivo.'
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 print:static print:inset-auto print:bg-white print:p-0 print:block print:z-auto">
      <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-xl w-full max-w-6xl h-[94vh] flex flex-col overflow-hidden shadow-xl print:h-auto print:max-w-none print:w-full print:border-0 print:rounded-none print:shadow-none print:overflow-visible print:block">
        {/* Top bar */}
        <div className="bg-[#1F4E23] text-white px-4 py-3 flex items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-[#C7D9A7] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                Informe Ejecutivo · {PDF_REPORT_LABELS[reportType]}
              </h2>
              <p className="text-[11px] text-[#DCE6CA] truncate tabular-nums">
                Papel Carta (8.5 × 11 pulg) · Orientación{' '}
                {pdfOutput.orientation === 'landscape' ? 'Horizontal' : 'Vertical'} ·{' '}
                {pdfOutput.pageCount}{' '}
                {pdfOutput.pageCount === 1 ? 'página' : 'páginas'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
            aria-label="Cerrar vista previa"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action & Filter Bar */}
        <div className="bg-[#EBF2DE] border-b border-[#D0DCBA] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFiltersPanel((v) => !v)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#8BAE5C] bg-white text-[#1F4E23] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#F4F8EC] cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4" />
              {showFiltersPanel ? 'Ocultar ajustes' : 'Filtros y estándar'}
            </button>

            {isExecutiveType && (
              <div className="flex items-center gap-1 p-1 bg-white border border-[#C6D4B0] rounded-lg">
                <button
                  type="button"
                  onClick={() => setPreviewMode('dashboard')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                    previewMode === 'dashboard'
                      ? 'bg-[#114C20] text-white'
                      : 'text-[#334155] hover:bg-[#F4F8EC]'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Dashboard 8.5 × 11
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('pdf')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                    previewMode === 'pdf'
                      ? 'bg-[#114C20] text-white'
                      : 'text-[#334155] hover:bg-[#F4F8EC]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Vista PDF ({pdfOutput.pageCount} pág.)
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={mailtoHref}
              onClick={handlePrepareEmail}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#4E7428] bg-white text-[#1F4E23] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#F4F8EC] cursor-pointer whitespace-nowrap"
            >
              <Mail className="w-4 h-4" />
              Enviar por Correo
            </a>
            <button
              type="button"
              onClick={handleShare}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#4E7428] bg-white text-[#1F4E23] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#F4F8EC] cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              Compartir
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#4E7428] bg-white text-[#1F4E23] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#F4F8EC] cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Imprimir (8.5 × 11)
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Descargar PDF
            </button>
          </div>
        </div>

        {shareFeedback && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs text-emerald-900 flex items-center gap-2 shrink-0 print:hidden">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{shareFeedback}</span>
          </div>
        )}

        {/* Collapsible Filters Panel */}
        {showFiltersPanel && (
          <div className="bg-white border-b border-[#D0DCBA] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 shrink-0 print:hidden">
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Tipo de informe
              </label>
              <select
                value={reportType}
                onChange={(e) => {
                  const next = e.target.value as PdfReportType;
                  setReportType(next);
                  setPreviewMode(
                    EXECUTIVE_DASHBOARD_TYPES.has(next) ? 'dashboard' : 'pdf'
                  );
                }}
                className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              >
                {Object.entries(PDF_REPORT_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Finca
              </label>
              <select
                value={filters.fincaId}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, fincaId: e.target.value, campo: 'all' }))
                }
                className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              >
                <option value="all">Todas las fincas</option>
                {dataset.farms.map((f, idx) => (
                  <option key={f.id} value={f.id}>
                    {getFarmDisplayName(f, idx)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Etapa productiva
              </label>
              <select
                value={filters.etapa}
                onChange={(e) => setFilters((f) => ({ ...f, etapa: e.target.value }))}
                className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              >
                <option value="all">Todas las etapas</option>
                {uniqueEtapas.map((et) => (
                  <option key={et} value={et}>
                    {et}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Desde
              </label>
              <input
                type="date"
                value={filters.fechaInicio}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, fechaInicio: e.target.value }))
                }
                className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Hasta
              </label>
              <input
                type="date"
                value={filters.fechaFin}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, fechaFin: e.target.value }))
                }
                className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Costo promedio ref. / tarea (RD$)
              </label>
              <input
                type="number"
                min={1000}
                step={100}
                value={benchmarkPerTarea}
                onChange={(e) =>
                  setBenchmarkPerTarea(
                    Math.max(100, Number(e.target.value) || DEFAULT_BENCHMARK_PER_TAREA)
                  )
                }
                className="w-full px-2.5 py-2 text-xs border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] tabular-nums font-semibold"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-6 grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-[#E2E8F0] items-center">
              <div className="lg:col-span-7 flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeChartsSummary}
                    onChange={(e) => setIncludeChartsSummary(e.target.checked)}
                    className="accent-[#1F4E23]"
                  />
                  Incluir gráficas de gastos y composición
                </label>
                <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeObservations}
                    onChange={(e) => setIncludeObservations(e.target.checked)}
                    className="accent-[#1F4E23]"
                  />
                  Incluir recuadro de análisis y sugerencias
                </label>
                <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDetailTable}
                    onChange={(e) => setIncludeDetailTable(e.target.checked)}
                    className="accent-[#1F4E23]"
                  />
                  Incluir tabla por actividad y liquidación
                </label>
                {dataset.farms.length > 1 && (
                  <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeFarmComparison}
                      onChange={(e) => setIncludeFarmComparison(e.target.checked)}
                      className="accent-[#1F4E23]"
                    />
                    Incluir comparativo de fincas y finca más rentable
                  </label>
                )}
              </div>

              <div className="lg:col-span-5">
                <input
                  type="text"
                  value={customExecutiveNote}
                  onChange={(e) => setCustomExecutiveNote(e.target.value)}
                  placeholder="Nota ejecutiva opcional para directivos (se incluye en el informe)..."
                  className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                />
              </div>
            </div>
          </div>
        )}

        {/* Preview Canvas Area */}
        <div className="flex-1 bg-[#475569] p-3 sm:p-5 overflow-auto flex flex-col print:overflow-visible print:bg-white print:p-0 print:block">
          {isExecutiveType && previewMode === 'dashboard' && executiveData ? (
            <div className="w-full py-1 print:py-0">
              <ExecutiveReportSheet
                data={executiveData}
                reportTitle={PDF_REPORT_LABELS[reportType]}
                includeChartsSummary={includeChartsSummary}
                includeDetailTable={includeDetailTable}
                includeObservations={includeObservations}
                includeFarmComparison={includeFarmComparison}
                customExecutiveNote={customExecutiveNote}
              />
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-[520px]">
              <iframe
                id="pdf-preview-frame"
                src={pdfOutput.blobUrl}
                title="Vista previa PDF"
                className="w-full flex-1 rounded-lg bg-white border border-slate-300"
              />
              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-200 px-1 sm:hidden">
                <span>
                  Si tu navegador móvil no muestra el visor PDF, usa la pestaña Dashboard 8.5 × 11 o toca Descargar PDF.
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
