import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Droplets,
  FileText,
  Layers,
  Palette,
  Printer,
  Receipt,
  Scale,
  Search,
  Sprout,
  Wheat,
} from 'lucide-react';
import {
  AgroDataset,
  DashboardFilters,
  IssuedReceiptRecord,
  ReceiptFormatTemplate,
  ReceiptVoucherData,
} from '../types/agro';
import {
  computeDashboardMetrics,
  formatCurrency,
  formatDateDisplay,
  formatNumber,
} from '../utils/agroCalculations';
import { PdfReportType } from '../utils/pdfGenerator';
import {
  BUILT_IN_GOSEN_TEMPLATE,
  buildVoucherFromApplication,
  buildVoucherFromExpenses,
} from '../utils/receiptTemplates';
import { CustomReceiptTemplatesPanel } from './CustomReceiptTemplatesPanel';
import { ExcelBackupModule } from './ExcelBackupModule';

interface ReportsHubViewProps {
  dataset: AgroDataset;
  filters: DashboardFilters;
  activeFarmId?: string | null;
  canRestore?: boolean;
  canEditReceipts?: boolean;
  receiptTemplates?: ReceiptFormatTemplate[];
  defaultReceiptTemplateId?: string;
  issuedReceipts?: IssuedReceiptRecord[];
  onReceiptTemplatesUpdated?: (
    templates: ReceiptFormatTemplate[],
    defaultTemplateId: string
  ) => void;
  onOpenReceiptVoucher?: (voucher: ReceiptVoucherData) => void;
  onRestored?: () => void;
  onOpenPdf: (type: PdfReportType) => void;
  onOpenConsolidated: () => void;
  onOpenSettlement: () => void;
}

const REPORT_CARDS: {
  type: PdfReportType;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  accentBg: string;
  accentText: string;
}[] = [
  {
    type: 'resumen_general',
    title: 'Dashboard Ejecutivo de Finca (8.5 × 11)',
    desc: 'Informe ejecutivo imprimible con gráficas, proyección de costo vs RD$ 8,500/ta, análisis y sugerencias.',
    icon: BarChart3,
    accentBg: 'bg-[#E3F3DD]',
    accentText: 'text-[#114C20]',
  },
  {
    type: 'comparacion_fincas',
    title: 'Comparativo Entre Fincas',
    desc: 'Rendimiento consolidado, inversión, recuperación y utilidad por finca.',
    icon: Layers,
    accentBg: 'bg-[#E1EEF9]',
    accentText: 'text-[#0E5AA8]',
  },
  {
    type: 'gastos_detallados',
    title: 'Detalle de Gastos Operativos',
    desc: 'Listado completo por renglón, proveedor, cantidad, precio unitario e importe.',
    icon: Receipt,
    accentBg: 'bg-[#FCF0D2]',
    accentText: 'text-[#9A5B00]',
  },
  {
    type: 'aplicaciones',
    title: 'Aplicaciones de Agroquímicos',
    desc: 'Insumos, dosis, área tratada y costo de servicio por tarea.',
    icon: Sprout,
    accentBg: 'bg-[#E3F3DD]',
    accentText: 'text-[#1F6B2E]',
  },
  {
    type: 'gasoil',
    title: 'Consumo de Gasoil',
    desc: 'Galones consumidos, equipos, horómetro y costo total de combustible.',
    icon: Droplets,
    accentBg: 'bg-[#EBE8F8]',
    accentText: 'text-[#4F37B2]',
  },
  {
    type: 'produccion',
    title: 'Producción e Ingresos',
    desc: 'Quintales cosechados, entregas a factoría, precio por quintal y cobros.',
    icon: Wheat,
    accentBg: 'bg-[#FCF0D2]',
    accentText: 'text-[#8F5300]',
  },
  {
    type: 'liquidacion',
    title: 'Liquidación de Encargados',
    desc: 'Porcentaje del encargado, avances, descuentos aplicables y monto neto a pagar.',
    icon: Scale,
    accentBg: 'bg-[#E1EEF9]',
    accentText: 'text-[#114C20]',
  },
];

export const ReportsHubView: React.FC<ReportsHubViewProps> = ({
  dataset,
  filters,
  activeFarmId,
  canRestore,
  canEditReceipts = true,
  receiptTemplates = [BUILT_IN_GOSEN_TEMPLATE],
  defaultReceiptTemplateId = BUILT_IN_GOSEN_TEMPLATE.id,
  issuedReceipts = [],
  onReceiptTemplatesUpdated,
  onOpenReceiptVoucher,
  onRestored,
  onOpenPdf,
  onOpenConsolidated,
  onOpenSettlement,
}) => {
  const metrics = computeDashboardMetrics(dataset, filters);
  const [showCustomFormats, setShowCustomFormats] = useState(false);
  const [receiptSearch, setReceiptSearch] = useState('');

  const filteredIssuedReceipts = useMemo(() => {
    const q = receiptSearch
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (!q) return issuedReceipts;
    const digitsMatch = q.match(/^(?:rec-?|#)?(\d{1,8})$/);
    const normCode = digitsMatch
      ? `rec-${String(parseInt(digitsMatch[1], 10)).padStart(4, '0')}`
      : '';
    return issuedReceipts.filter((rec) => {
      if (normCode && rec.receiptNumber.toLowerCase() === normCode) return true;
      const blob = [
        rec.receiptNumber,
        rec.proveedor,
        rec.fincasLabel,
        rec.modalidadAplicacion,
        rec.fechaActividad,
        rec.fechaEmision,
        rec.activitiesSummary,
        ...rec.items.map((it) => it.description),
      ]
        .join(' ')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return blob.includes(q);
    });
  }, [issuedReceipts, receiptSearch]);

  const scopedExpenses = dataset.expenses.filter(
    (e) =>
      (!activeFarmId || activeFarmId === 'all' || e.fincaId === activeFarmId) &&
      (filters.fincaId === 'all' || e.fincaId === filters.fincaId)
  );
  const scopedApps = dataset.applications.filter(
    (a) =>
      (!activeFarmId || activeFarmId === 'all' || a.fincaId === activeFarmId) &&
      (filters.fincaId === 'all' || a.fincaId === filters.fincaId)
  );

  const handleOpenRecentExpensesVoucher = () => {
    if (!onOpenReceiptVoucher) return;
    if (scopedExpenses.length > 0) {
      onOpenReceiptVoucher(buildVoucherFromExpenses(scopedExpenses.slice(0, 5), dataset.farms));
      return;
    }
    if (scopedApps.length > 0) {
      onOpenReceiptVoucher(buildVoucherFromApplication(scopedApps[0], dataset.farms));
      return;
    }
    const targetFarm =
      dataset.farms.find((f) => f.id === activeFarmId || f.id === filters.fincaId) ||
      dataset.farms[0];
    onOpenReceiptVoucher({
      modalidadAplicacion: 'Aplicación con Dron',
      tipoTerreno: 'Bajo riego / Fango',
      proveedor: 'Agroservicios Gosén',
      fincasLabel: targetFarm?.nombre || 'Finca Principal',
      fecha: new Date().toISOString().slice(0, 10),
      items: [
        {
          refNumber: '001',
          description: `Aplicación con Dron — ${targetFarm?.nombre || 'Finca'}`,
          quantity: targetFarm?.areaTotalTareas || 59,
          unitLabel: 'tarea',
          unitPrice: 60,
          total: (targetFarm?.areaTotalTareas || 59) * 60,
        },
      ],
      totalAmount: (targetFarm?.areaTotalTareas || 59) * 60,
      signerLeftLabel: 'Recibido Conforme / Pagado',
      signerRightLabel: 'Proveedor / Recibido por Agroservicios Gosén',
    });
  };

  const handleOpenBlankVoucher = () => {
    if (!onOpenReceiptVoucher) return;
    const targetFarm =
      dataset.farms.find((f) => f.id === activeFarmId || f.id === filters.fincaId) ||
      dataset.farms[0];
    onOpenReceiptVoucher({
      modalidadAplicacion: 'Aplicación con Dron',
      tipoTerreno: '',
      proveedor: 'Agroservicios Gosén',
      fincasLabel: targetFarm?.nombre || 'Finca Principal',
      fecha: new Date().toISOString().slice(0, 10),
      items: [
        {
          refNumber: '001',
          description: `Servicio de Aplicación — ${targetFarm?.nombre || 'Finca'}`,
          quantity: targetFarm?.areaTotalTareas || 50,
          unitLabel: 'tarea',
          unitPrice: 60,
          total: (targetFarm?.areaTotalTareas || 50) * 60,
        },
      ],
      totalAmount: (targetFarm?.areaTotalTareas || 50) * 60,
      signerLeftLabel: 'Recibido Conforme / Pagado',
      signerRightLabel: 'Proveedor / Recibido por Agroservicios Gosén',
    });
  };

  return (
    <div className="space-y-4">
      <ExcelBackupModule
        dataset={dataset}
        activeFarmId={activeFarmId}
        canRestore={canRestore}
        onRestored={onRestored}
      />

      {/* Constancia de Pago / Recibo Imprimible 8.5x11 + Formatos Personalizados */}
      <div className="bg-white border border-[#C6D4B0] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#DCF0DF] text-[#0A3D1F] flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#0A3D1F]">
                Constancia de Pago y Recibos para Proveedores (8.5 × 11)
              </h2>
              <p className="text-xs text-[#475569] mt-0.5 max-w-2xl">
                Genera recibos de pago imprimibles en PDF y Excel con el formato verde bosque oficial
                (Dron, Aplicación Terrestre, tipo de terreno, proveedor y firmas) o sube la foto de
                cualquier otro formato que desees reutilizar.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenReceiptVoucher && (
              <>
                <button
                  type="button"
                  onClick={handleOpenRecentExpensesVoucher}
                  className="min-h-[42px] px-3.5 rounded-lg bg-[#0A3D1F] hover:bg-[#114C20] text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Receipt className="w-4 h-4" />
                  Generar Recibo de Gastos / Aplicaciones
                </button>
                <button
                  type="button"
                  onClick={handleOpenBlankVoucher}
                  className="min-h-[42px] px-3.5 rounded-lg border border-[#0A3D1F] bg-white hover:bg-[#DCF0DF]/40 text-[#0A3D1F] text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Nuevo Recibo Manual
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowCustomFormats((v) => !v)}
              className="min-h-[42px] px-3.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <Palette className="w-4 h-4 text-[#0A3D1F]" />
              {showCustomFormats ? 'Ocultar Formatos' : `Subir Foto de Formato (${receiptTemplates.length})`}
            </button>
          </div>
        </div>

        {showCustomFormats && onReceiptTemplatesUpdated && (
          <div className="pt-3 border-t border-slate-200">
            <CustomReceiptTemplatesPanel
              templates={receiptTemplates}
              defaultTemplateId={defaultReceiptTemplateId}
              onTemplatesUpdated={onReceiptTemplatesUpdated}
              canEdit={canEditReceipts}
              onSelectTemplate={() => handleOpenBlankVoucher()}
            />
          </div>
        )}

        {/* Historial y Consulta por Número Único de Recibo */}
        <div className="pt-3 border-t border-[#E2E8F0] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0A3D1F]">
                Consultar Recibos Emitidos por Número Único ({issuedReceipts.length})
              </h3>
              <p className="text-[11px] text-[#64748B]">
                Busca por número (ej. REC-0001 o 1), proveedor, finca, fecha o actividad pagada para ver qué se pagó y cuándo ocurrió.
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={receiptSearch}
                onChange={(e) => setReceiptSearch(e.target.value)}
                placeholder="Buscar REC-0001, proveedor o labor..."
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
          </div>

          {filteredIssuedReceipts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#FAFBF7] p-4 text-center text-xs text-[#64748B]">
              {issuedReceipts.length === 0
                ? 'Aún no se han emitido recibos con número único. Al generar o descargar cualquier recibo de pago en PDF o Excel quedará guardado aquí automáticamente.'
                : 'No se encontraron recibos emitidos que coincidan con tu búsqueda.'}
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#CBD5E1] rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#0A3D1F] text-white">
                    <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">No. Recibo</th>
                    <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">Fecha Evento / Emisión</th>
                    <th className="text-left px-3 py-2 font-semibold">Proveedor y Finca</th>
                    <th className="text-left px-3 py-2 font-semibold">Actividades Pagadas</th>
                    <th className="text-right px-3 py-2 font-semibold whitespace-nowrap">Total</th>
                    {onOpenReceiptVoucher && (
                      <th className="text-center px-3 py-2 font-semibold">Acción</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredIssuedReceipts.slice(0, 30).map((rec) => (
                    <tr key={rec.id} className="hover:bg-[#FAFBF7]">
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded bg-[#DCF0DF] border border-[#0A3D1F]/25 font-extrabold text-[#0A3D1F] tabular-nums">
                          {rec.receiptNumber}
                        </span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="font-semibold text-[#0F172A] tabular-nums">
                          Evento: {formatDateDisplay(rec.fechaActividad)}
                        </div>
                        <div className="text-[11px] text-[#64748B] tabular-nums">
                          Emitido: {formatDateDisplay(rec.fechaEmision)}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#0F172A]">{rec.proveedor}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {rec.fincasLabel} · {rec.modalidadAplicacion}
                        </div>
                      </td>
                      <td className="px-3 py-2 max-w-xs">
                        <ul className="space-y-0.5 text-[11px] text-[#334155]">
                          {rec.items.slice(0, 3).map((it, i) => (
                            <li key={i} className="truncate">
                              • {it.description} ({formatNumber(it.quantity, 0)} × {formatCurrency(it.unitPrice)})
                            </li>
                          ))}
                          {rec.items.length > 3 && (
                            <li className="text-[#64748B] italic">
                              +{rec.items.length - 3} actividades más...
                            </li>
                          )}
                        </ul>
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-[#0A3D1F] tabular-nums whitespace-nowrap">
                        {formatCurrency(rec.totalAmount)}
                      </td>
                      {onOpenReceiptVoucher && (
                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenReceiptVoucher(rec.voucherSnapshot)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#EBF2DE] hover:bg-[#DCF0DF] border border-[#0A3D1F]/25 text-[#0A3D1F] font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Ver / Reimprimir
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white border border-[#C6D4B0] rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#114C20]">
            Centro de Reportes e Informes PDF
          </h2>
          <p className="text-xs text-[#475569]">
            Inversión actual en filtro:{' '}
            <strong className="tabular-nums text-[#114C20]">
              {formatCurrency(metrics.inversionTotal)}
            </strong>{' '}
            · Área:{' '}
            <strong className="tabular-nums">
              {formatNumber(metrics.areaSembradaTareas, 0)} tareas
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenConsolidated}
            className="min-h-[40px] px-4 rounded-lg bg-[#54AB2E] hover:bg-[#469624] text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <Layers className="w-4 h-4" />
            Resumen General de Todas las Fincas
          </button>
          <button
            type="button"
            onClick={onOpenSettlement}
            className="min-h-[40px] px-4 rounded-lg border border-[#B8CCA0] bg-[#EBF2DE] hover:bg-[#DCE7C9] text-[#114C20] text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <Scale className="w-4 h-4" />
            Ver Liquidación
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {REPORT_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.type}
              className="bg-white border border-[#D4DFC1] rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-[#54AB2E] transition-colors"
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-lg ${card.accentBg} ${card.accentText} flex items-center justify-center shrink-0`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0F2417]">{card.title}</h3>
                  <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                    {card.desc}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenPdf(card.type)}
                className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                Vista Previa y PDF
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

