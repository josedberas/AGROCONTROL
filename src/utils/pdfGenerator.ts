import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AgroDataset, DashboardFilters } from '../types/agro';
import {
  calculateCropAgeDays,
  computeDashboardMetrics,
  filterByDashboard,
  formatCurrency,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
} from './agroCalculations';
import {
  analyzeFarmProfitabilityComparison,
  buildExecutiveReportData,
  buildPerFarmComparisonList,
  DEFAULT_BENCHMARK_PER_TAREA,
  ExecutiveReportData,
  ProfitabilityWinnerAnalysis,
} from './executiveReportAnalysis';

export type PdfReportType =
  | 'resumen_general'
  | 'resumen_financiero'
  | 'gastos_detallados'
  | 'aplicaciones'
  | 'gasoil'
  | 'produccion'
  | 'liquidacion'
  | 'ficha_tecnica'
  | 'comparacion_fincas'
  | 'periodo_etapa';

export interface PdfReportConfig {
  reportType: PdfReportType;
  filters: DashboardFilters;
  includeChartsSummary: boolean;
  includeObservations: boolean;
  includeDetailTable: boolean;
  includeFarmComparison?: boolean;
  benchmarkPerTarea?: number;
  customExecutiveNote?: string;
}

export const PDF_REPORT_LABELS: Record<PdfReportType, string> = {
  resumen_general: 'Dashboard Ejecutivo de Finca (8.5 × 11)',
  resumen_financiero: 'Resumen Financiero y Rentabilidad',
  gastos_detallados: 'Relación Detallada de Gastos',
  aplicaciones: 'Reporte de Aplicaciones Agrícolas',
  gasoil: 'Reporte de Consumo de Gasoil',
  produccion: 'Reporte de Producción y Ventas',
  liquidacion: 'Liquidación del Encargado',
  ficha_tecnica: 'Ficha Técnica de la Finca',
  comparacion_fincas: 'Comparación entre Fincas',
  periodo_etapa: 'Informe por Período y Etapa Productiva',
};

const LANDSCAPE_TYPES = new Set<PdfReportType>([
  'gastos_detallados',
  'aplicaciones',
  'gasoil',
  'produccion',
  'comparacion_fincas',
]);

type RGB = [number, number, number];

const COLORS = {
  forest: [17, 76, 32] as RGB,
  olive: [78, 116, 40] as RGB,
  sage: [139, 174, 92] as RGB,
  lightGreen: [235, 242, 222] as RGB,
  softGreen: [246, 249, 241] as RGB,
  warmWhite: [250, 251, 247] as RGB,
  slate: [30, 41, 59] as RGB,
  muted: [100, 116, 139] as RGB,
  border: [203, 213, 225] as RGB,
  blue: [29, 111, 216] as RGB,
  amber: [217, 119, 6] as RGB,
  crimson: [185, 28, 28] as RGB,
  emerald: [22, 101, 52] as RGB,
};

const CHART_PALETTE_RGB: RGB[] = [
  [22, 101, 52],   // Forest green
  [29, 111, 216],  // Blue
  [217, 119, 6],   // Amber
  [109, 40, 217],  // Violet
  [15, 118, 110],  // Teal
  [100, 116, 139], // Slate
];

export interface GeneratedPdfOutput {
  doc: jsPDF;
  blob: Blob;
  blobUrl: string;
  fileName: string;
  orientation: 'portrait' | 'landscape';
  pageCount: number;
}

function drawDashedHLine(
  doc: jsPDF,
  x1: number,
  x2: number,
  y: number,
  dash = 1.4,
  gap = 1.4
) {
  for (let x = x1; x < x2; x += dash + gap) {
    doc.line(x, y, Math.min(x + dash, x2), y);
  }
}

function drawDashedVLine(
  doc: jsPDF,
  x: number,
  y1: number,
  y2: number,
  dash = 1.2,
  gap = 1.1
) {
  for (let y = y1; y < y2; y += dash + gap) {
    doc.line(x, y, x, Math.min(y + dash, y2));
  }
}

function drawDonutSector(
  doc: jsPDF,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startRad: number,
  endRad: number,
  color: RGB
) {
  const span = endRad - startRad;
  if (span <= 0.001) return;
  const steps = Math.max(8, Math.ceil((span / (Math.PI * 2)) * 48));
  doc.setFillColor(...color);
  doc.moveTo(cx + outerR * Math.cos(startRad), cy + outerR * Math.sin(startRad));
  for (let i = 1; i <= steps; i++) {
    const a = startRad + (span * i) / steps;
    doc.lineTo(cx + outerR * Math.cos(a), cy + outerR * Math.sin(a));
  }
  for (let i = steps; i >= 0; i--) {
    const a = startRad + (span * i) / steps;
    doc.lineTo(cx + innerR * Math.cos(a), cy + innerR * Math.sin(a));
  }
  doc.close();
  doc.fill();
}

function truncateToFit(doc: jsPDF, text: string, maxWidth: number): string {
  if (!text) return '';
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let out = text;
  while (out.length > 2 && doc.getTextWidth(`${out}…`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawProfitabilityWinnerBox(
  doc: jsPDF,
  analysis: ProfitabilityWinnerAnalysis,
  marginX: number,
  startY: number,
  printableWidth: number,
  topStartY: number,
  safeBottomY: number
): number {
  const innerPad = 3.2;
  const contentW = printableWidth - innerPad * 2;
  const lineH = 3.35;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  const descLines = doc.splitTextToSize(analysis.summaryDescription, contentW) as string[];

  doc.setFontSize(7.2);
  const reasonsWrapped = analysis.keyReasons.map(
    (reason) => doc.splitTextToSize(`• ${reason}`, contentW) as string[]
  );
  const reasonsLineCount = reasonsWrapped.reduce((acc, lines) => acc + lines.length, 0);

  const hasMetricsBar = Boolean(analysis.winnerFarmId);
  const boxHeaderH = 6.6;
  const metricsBarH = hasMetricsBar ? 5.6 : 0;
  const descSectionH = 4 + descLines.length * lineH + 1.8;
  const reasonsSectionH =
    reasonsWrapped.length > 0
      ? 4.2 + reasonsLineCount * lineH + reasonsWrapped.length * 0.6 + 1.8
      : 1.5;

  const boxH = boxHeaderH + metricsBarH + descSectionH + reasonsSectionH;

  let cursorY = startY;
  if (cursorY + boxH > safeBottomY) {
    doc.addPage();
    cursorY = topStartY - 2;
  }

  doc.setFillColor(244, 249, 239);
  doc.setDrawColor(...COLORS.sage);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, cursorY, printableWidth, boxH, 1.5, 1.5, 'FD');

  // Header strip
  doc.setFillColor(...COLORS.lightGreen);
  doc.roundedRect(marginX, cursorY, printableWidth, boxHeaderH, 1.5, 1.5, 'F');
  doc.rect(marginX, cursorY + boxHeaderH - 2, printableWidth, 2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.forest);
  doc.text(
    truncateToFit(doc, `ANÁLISIS DE RENTABILIDAD · ${analysis.summaryHeadline.toUpperCase()}`, printableWidth * 0.68),
    marginX + innerPad,
    cursorY + 4.4
  );

  doc.setFontSize(6.8);
  doc.setTextColor(...(analysis.hasHarvestRevenue ? COLORS.emerald : COLORS.olive));
  doc.text(
    analysis.winnerBadge,
    marginX + printableWidth - innerPad,
    cursorY + 4.4,
    { align: 'right' }
  );

  let ty = cursorY + boxHeaderH + 3.4;

  if (hasMetricsBar) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(...COLORS.slate);
    const metricsSummary = [
      `Utilidad Neta: ${formatCurrency(analysis.winnerNetProfit)}`,
      `Margen/Ta: ${formatCurrency(analysis.winnerNetProfitPerTarea)}`,
      `Costo/Ta: ${formatCurrency(analysis.winnerCostPerTarea)}`,
      `ROI: ${formatNumber(analysis.winnerRoiPct, 1)}%`,
      analysis.winnerYieldQqPerTarea > 0
        ? `Rend.: ${formatNumber(analysis.winnerYieldQqPerTarea, 2)} qq/ta`
        : null,
    ]
      .filter(Boolean)
      .join('   |   ');
    doc.text(truncateToFit(doc, metricsSummary, contentW), marginX + innerPad, ty);
    doc.setDrawColor(216, 228, 198);
    doc.setLineWidth(0.22);
    doc.line(marginX + innerPad, ty + 1.8, marginX + printableWidth - innerPad, ty + 1.8);
    ty += metricsBarH;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...COLORS.slate);
  doc.text(descLines, marginX + innerPad, ty);
  ty += descLines.length * lineH + 2.2;

  if (reasonsWrapped.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(...COLORS.forest);
    doc.text('¿Por qué obtuvo el mejor desempeño?', marginX + innerPad, ty);
    ty += 3.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.slate);
    reasonsWrapped.forEach((lines) => {
      doc.text(lines, marginX + innerPad, ty);
      ty += lines.length * lineH + 0.6;
    });
  }

  return cursorY + boxH + 4;
}

function renderExecutiveDashboardPdf(
  doc: jsPDF,
  dataset: AgroDataset,
  config: PdfReportConfig,
  marginX: number,
  printableWidth: number,
  topStartY: number,
  bottomMargin: number,
  pageHeight: number
): ExecutiveReportData {
  const exec = buildExecutiveReportData(
    dataset,
    config.filters,
    config.benchmarkPerTarea ?? DEFAULT_BENCHMARK_PER_TAREA
  );
  const { metrics } = exec;

  let cursorY = topStartY - 5; // Tight executive spacing starting at y=25mm
  const safeBottomY = pageHeight - bottomMargin;

  // =========================================================================
  // BAND 1: FARM & CYCLE METADATA STRIP (15mm)
  // =========================================================================
  const metaH = 14.5;
  doc.setFillColor(...COLORS.warmWhite);
  doc.setDrawColor(...COLORS.sage);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, cursorY, printableWidth, metaH, 1.5, 1.5, 'FD');

  const metaCols = [
    {
      label: 'FINCA / ÁREA',
      val: `${exec.farmLabel} · ${formatNumber(exec.areaTareas, exec.areaTareas % 1 === 0 ? 0 : 1)} ta`,
    },
    {
      label: 'VARIEDAD / CICLO',
      val: `${exec.varietyLabel} (${exec.cicloDias}d)`,
    },
    {
      label: 'SIEMBRA / EDAD',
      val: exec.fechaSiembra
        ? `${formatDateDisplay(exec.fechaSiembra)} (${exec.cropAgeDays}d)`
        : 'Sin fecha',
    },
    {
      label: 'COSECHA ESTIMADA',
      val: exec.fechaEstCosecha
        ? formatDateDisplay(exec.fechaEstCosecha)
        : exec.isHarvestFinished
        ? 'Finalizada'
        : 'Por definir',
    },
    {
      label: 'ENCARGADO / ETAPA',
      val: `${exec.encargadoLabel} · ${exec.etapaLabel}`,
    },
  ];

  const metaColW = printableWidth / metaCols.length;
  metaCols.forEach((col, i) => {
    const cx = marginX + i * metaColW;
    if (i > 0) {
      doc.setDrawColor(220, 230, 208);
      doc.setLineWidth(0.25);
      doc.line(cx, cursorY + 2.2, cx, cursorY + metaH - 2.2);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(...COLORS.olive);
    doc.text(col.label, cx + 2.5, cursorY + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...COLORS.slate);
    doc.text(truncateToFit(doc, col.val, metaColW - 4.5), cx + 2.5, cursorY + 10.6);
  });

  cursorY += metaH + 3.2;

  // =========================================================================
  // BAND 2: 5 EXECUTIVE KPI CARDS (16mm)
  // =========================================================================
  const kpiGap = 2.6;
  const kpiItems = [
    {
      title: 'INVERSIÓN TOTAL',
      value: formatCurrency(metrics.inversionTotal),
      sub: `${formatNumber(exec.areaTareas, 0)} tareas`,
      accent: COLORS.forest,
      bg: [227, 243, 221] as RGB,
    },
    {
      title: 'COSTO / TAREA ACTUAL',
      value: formatCurrency(exec.currentCostPerTarea),
      sub: `Ref. ${formatCurrency(exec.benchmarkPerTarea)}/ta`,
      accent:
        exec.verdict === 'alto'
          ? COLORS.crimson
          : exec.verdict === 'bajo'
          ? COLORS.emerald
          : COLORS.forest,
      bg: COLORS.warmWhite,
    },
    {
      title: exec.isHarvestFinished ? 'COSTO / QUINTAL' : 'PROY. CIERRE / TAREA',
      value: exec.isHarvestFinished
        ? exec.productionSummary.quintalesProducidos > 0
          ? formatCurrency(exec.productionSummary.costoPorQuintal)
          : formatCurrency(exec.currentCostPerTarea)
        : formatCurrency(exec.projectedCostPerTarea),
      sub: exec.isHarvestFinished
        ? `${formatNumber(exec.productionSummary.rendimientoQqPorTarea, 2)} qq/ta`
        : `${exec.deltaVsBenchmarkPerTarea >= 0 ? '+' : ''}${formatNumber(exec.deltaVsBenchmarkPct, 1)}% vs ref.`,
      accent: exec.verdict === 'alto' ? COLORS.crimson : COLORS.slate,
      bg: COLORS.warmWhite,
    },
    {
      title: 'RECUPERADO / INGRESO',
      value: formatCurrency(metrics.dineroRecuperado),
      sub: `Bruto: ${formatCurrency(metrics.ingresoBruto)}`,
      accent: COLORS.blue,
      bg: [225, 238, 249] as RGB,
    },
    {
      title: 'UTILIDAD NETA',
      value: formatCurrency(metrics.beneficioNeto),
      sub: `Recup. ${formatNumber(metrics.recuperacionPct, 1)}%`,
      accent: metrics.beneficioNeto < 0 ? COLORS.crimson : COLORS.emerald,
      bg: [252, 240, 210] as RGB,
    },
  ];

  const kpiW = (printableWidth - kpiGap * (kpiItems.length - 1)) / kpiItems.length;
  const kpiH = 16;

  kpiItems.forEach((item, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(...item.bg);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(x, cursorY, kpiW, kpiH, 1.4, 1.4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...COLORS.muted);
    doc.text(item.title, x + 2.5, cursorY + 4.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...item.accent);
    doc.text(truncateToFit(doc, item.value, kpiW - 4), x + 2.5, cursorY + 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(truncateToFit(doc, item.sub, kpiW - 4), x + 2.5, cursorY + 14);
  });

  cursorY += kpiH + 3.5;

  // =========================================================================
  // BAND 3: BENCHMARK GAUGE (RD$ 8,500/ta) + CYCLE & RECOVERY PROGRESS (18mm)
  // =========================================================================
  const gaugeRowH = 18.5;
  const leftGaugeW = printableWidth * 0.56;
  const rightProgW = printableWidth - leftGaugeW - 3.5;

  // Left box: Cost per tarea vs RD$ 8,500 Benchmark
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.28);
  doc.roundedRect(marginX, cursorY, leftGaugeW, gaugeRowH, 1.4, 1.4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...COLORS.forest);
  doc.text(
    `Evaluación de Costo/Tarea vs Estándar (${formatCurrency(exec.benchmarkPerTarea)})`,
    marginX + 3,
    cursorY + 4.5
  );

  const badgeColor: RGB =
    exec.verdict === 'alto'
      ? COLORS.crimson
      : exec.verdict === 'bajo'
      ? COLORS.emerald
      : exec.verdict === 'en_rango'
      ? COLORS.olive
      : COLORS.muted;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.setTextColor(...badgeColor);
  doc.text(exec.verdictBadge, marginX + leftGaugeW - 3, cursorY + 4.5, {
    align: 'right',
  });

  const barX = marginX + 3;
  const barW = leftGaugeW - 6;
  const barY = cursorY + 7.8;
  const barH = 4.2;
  const scaleMax = Math.max(
    exec.benchmarkPerTarea * 1.4,
    exec.projectedCostPerTarea * 1.15,
    exec.currentCostPerTarea * 1.15,
    1000
  );

  doc.setFillColor(238, 242, 232);
  doc.roundedRect(barX, barY, barW, barH, 1, 1, 'F');

  const actualFillW = Math.min(
    barW,
    Math.max(0, (exec.currentCostPerTarea / scaleMax) * barW)
  );
  if (actualFillW > 0.5) {
    doc.setFillColor(...badgeColor);
    doc.roundedRect(barX, barY, actualFillW, barH, 1, 1, 'F');
  }

  // Projected marker
  if (!exec.isHarvestFinished && exec.projectedCostPerTarea > exec.currentCostPerTarea) {
    const projX = Math.min(
      barX + barW - 0.5,
      barX + (exec.projectedCostPerTarea / scaleMax) * barW
    );
    doc.setDrawColor(...COLORS.amber);
    doc.setLineWidth(0.75);
    doc.line(projX, barY - 1, projX, barY + barH + 1);
  }

  // Benchmark vertical marker line
  const benchX = barX + (exec.benchmarkPerTarea / scaleMax) * barW;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  drawDashedVLine(doc, benchX, barY - 1.5, barY + barH + 1.5, 1, 0.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...COLORS.slate);
  doc.text(
    `Actual: ${formatCurrency(exec.currentCostPerTarea)}/ta`,
    barX,
    cursorY + 15.8
  );
  if (!exec.isHarvestFinished && exec.projectedCostPerTarea > 0) {
    doc.setTextColor(...COLORS.amber);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `Proy.: ${formatCurrency(exec.projectedCostPerTarea)}/ta`,
      barX + barW * 0.5,
      cursorY + 15.8,
      { align: 'center' }
    );
  }
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Ref: ${formatCurrency(exec.benchmarkPerTarea)}`,
    barX + barW,
    cursorY + 15.8,
    { align: 'right' }
  );

  // Right box: Cycle progress & Capital recovery
  const rightX = marginX + leftGaugeW + 3.5;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.28);
  doc.roundedRect(rightX, cursorY, rightProgW, gaugeRowH, 1.4, 1.4, 'FD');

  const pBarX = rightX + 3;
  const pBarW = rightProgW - 6;

  // Progress 1: Crop Cycle
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...COLORS.forest);
  doc.text('Avance del Ciclo Agrícola', pBarX, cursorY + 4.3);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...COLORS.slate);
  doc.text(
    exec.isHarvestFinished
      ? 'Cosechado (100%)'
      : exec.fechaSiembra
      ? `Día ${exec.cropAgeDays}/${exec.cicloDias} (${formatNumber(exec.cycleProgressPct, 0)}%)`
      : 'Sin siembra',
    pBarX + pBarW,
    cursorY + 4.3,
    { align: 'right' }
  );
  doc.setFillColor(235, 242, 222);
  doc.roundedRect(pBarX, cursorY + 5.7, pBarW, 2.8, 0.7, 0.7, 'F');
  if (exec.cycleProgressPct > 0) {
    doc.setFillColor(...COLORS.olive);
    doc.roundedRect(
      pBarX,
      cursorY + 5.7,
      Math.max(1.5, (exec.cycleProgressPct / 100) * pBarW),
      2.8,
      0.7,
      0.7,
      'F'
    );
  }

  // Progress 2: Capital Recovery
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...COLORS.blue);
  doc.text('Recuperación de Inversión', pBarX, cursorY + 12.2);
  doc.setTextColor(...COLORS.slate);
  doc.text(
    `${formatNumber(metrics.recuperacionPct, 1)}% (${formatCurrency(metrics.dineroRecuperado)})`,
    pBarX + pBarW,
    cursorY + 12.2,
    { align: 'right' }
  );
  doc.setFillColor(225, 238, 249);
  doc.roundedRect(pBarX, cursorY + 13.6, pBarW, 2.8, 0.7, 0.7, 'F');
  if (metrics.recuperacionPct > 0) {
    doc.setFillColor(...COLORS.blue);
    doc.roundedRect(
      pBarX,
      cursorY + 13.6,
      Math.min(pBarW, Math.max(1.5, (metrics.recuperacionPct / 100) * pBarW)),
      2.8,
      0.7,
      0.7,
      'F'
    );
  }

  cursorY += gaugeRowH + 3.5;

  // =========================================================================
  // BAND 4: DUAL VECTOR CHARTS (50mm)
  // =========================================================================
  if (config.includeChartsSummary) {
    const chartH = 50;
    const barChartW = printableWidth * 0.56;
    const donutChartW = printableWidth - barChartW - 3.5;

    // Left: Vertical Bar Chart (Gastos por Categoría)
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(marginX, cursorY, barChartW, chartH, 1.4, 1.4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.forest);
    doc.text('Gráfica: Gastos por Categoría (RD$)', marginX + 3, cursorY + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.muted);
    doc.text('Principales rubros', marginX + barChartW - 3, cursorY + 5, {
      align: 'right',
    });

    const chartCategories = (() => {
      const all = metrics.distribucionGastos;
      if (all.length <= 5) return all;
      const top4 = all.slice(0, 4);
      const rest = all.slice(4);
      return [
        ...top4,
        {
          label: 'Otros',
          monto: rest.reduce((s, r) => s + r.monto, 0),
          porcentaje: rest.reduce((s, r) => s + r.porcentaje, 0),
        },
      ];
    })();

    if (chartCategories.length === 0 || metrics.inversionTotal <= 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(...COLORS.muted);
      doc.text(
        'Sin gastos registrados para graficar en este período.',
        marginX + barChartW / 2,
        cursorY + chartH / 2 + 2,
        { align: 'center' }
      );
    } else {
      const plotLeft = marginX + 12;
      const plotRight = marginX + barChartW - 4;
      const plotTop = cursorY + 10.5;
      const plotBottom = cursorY + chartH - 10;
      const plotW = plotRight - plotLeft;
      const plotH = plotBottom - plotTop;
      const maxVal = Math.max(100, ...chartCategories.map((c) => c.monto)) * 1.15;

      // Gridlines
      [0, 0.33, 0.66, 1].forEach((r) => {
        const gy = plotBottom - r * plotH;
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        if (r === 0) {
          doc.line(plotLeft, gy, plotRight, gy);
        } else {
          drawDashedHLine(doc, plotLeft, plotRight, gy, 1.2, 1.2);
        }
        const tickVal = maxVal * r;
        const tickLabel =
          tickVal >= 1000 ? `${Math.round(tickVal / 1000)}k` : `${Math.round(tickVal)}`;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.8);
        doc.setTextColor(...COLORS.muted);
        doc.text(tickLabel, plotLeft - 1.5, gy + 1.5, { align: 'right' });
      });

      const slotW = plotW / chartCategories.length;
      const bWidth = Math.min(13, slotW * 0.58);

      chartCategories.forEach((cat, idx) => {
        const cx = plotLeft + slotW * idx + slotW / 2;
        const bh = Math.max(1.5, (cat.monto / maxVal) * plotH);
        const bx = cx - bWidth / 2;
        const by = plotBottom - bh;
        const color = CHART_PALETTE_RGB[idx % CHART_PALETTE_RGB.length];

        doc.setFillColor(...color);
        doc.rect(bx, by, bWidth, bh, 'F');

        const valStr =
          cat.monto >= 1000
            ? `${formatNumber(cat.monto / 1000, 1)}k`
            : `${Math.round(cat.monto)}`;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.2);
        doc.setTextColor(...COLORS.slate);
        doc.text(valStr, cx, by - 1.2, { align: 'center' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        doc.setTextColor(...COLORS.slate);
        const catLines = doc.splitTextToSize(cat.label, slotW - 1.5).slice(0, 2);
        doc.text(catLines, cx, plotBottom + 3.4, { align: 'center' });
      });
    }

    // Right: Donut Chart (Composición del Gasto %)
    const dBoxX = marginX + barChartW + 3.5;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(dBoxX, cursorY, donutChartW, chartH, 1.4, 1.4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.forest);
    doc.text('Composición del Gasto (%)', dBoxX + 3, cursorY + 5);

    if (chartCategories.length === 0 || metrics.inversionTotal <= 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(...COLORS.muted);
      doc.text('Sin composición registrada', dBoxX + donutChartW / 2, cursorY + chartH / 2 + 2, {
        align: 'center',
      });
    } else {
      const cx = dBoxX + 18.5;
      const cy = cursorY + 28.5;
      const outerR = 14.5;
      const innerR = 8.4;

      const totalPie = chartCategories.reduce((s, c) => s + c.monto, 0) || 1;
      let startAngle = -Math.PI / 2;
      chartCategories.forEach((cat, idx) => {
        const angle = (cat.monto / totalPie) * Math.PI * 2;
        drawDonutSector(
          doc,
          cx,
          cy,
          outerR,
          innerR,
          startAngle,
          startAngle + angle,
          CHART_PALETTE_RGB[idx % CHART_PALETTE_RGB.length]
        );
        startAngle += angle;
      });

      // Center total text
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.3);
      doc.setTextColor(...COLORS.slate);
      const compactTotal =
        metrics.inversionTotal >= 1000
          ? `RD$${formatNumber(metrics.inversionTotal / 1000, 1)}k`
          : formatCurrency(metrics.inversionTotal);
      doc.text(compactTotal, cx, cy + 0.5, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.3);
      doc.setTextColor(...COLORS.muted);
      doc.text('Total', cx, cy + 3.5, { align: 'center' });

      // Legend on the right of donut
      const legX = dBoxX + 36.5;
      const legMaxW = donutChartW - 38.5;
      let legY = cursorY + 13.5;

      chartCategories.forEach((cat, idx) => {
        const col = CHART_PALETTE_RGB[idx % CHART_PALETTE_RGB.length];
        doc.setFillColor(...col);
        doc.rect(legX, legY - 2.1, 2.3, 2.3, 'F');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.3);
        doc.setTextColor(...COLORS.slate);
        doc.text(truncateToFit(doc, cat.label, legMaxW - 11), legX + 3.3, legY);

        doc.setFont('helvetica', 'bold');
        doc.text(`${formatNumber(cat.porcentaje, 1)}%`, legX + legMaxW, legY, {
          align: 'right',
        });

        legY += 6.7;
      });
    }

    cursorY += chartH + 3.5;
  }

  // =========================================================================
  // BAND 5: RECUADRO EJECUTIVO DE ANÁLISIS, PROYECCIÓN Y SUGERENCIAS
  // =========================================================================
  if (config.includeObservations) {
    const innerPad = 3.5;
    const textW = printableWidth - innerPad * 2;
    const lineH = 3.4;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);

    const evalLines = doc.splitTextToSize(
      exec.narrative.evaluacionActualYProyeccion,
      textW
    );
    const whyLines = doc.splitTextToSize(exec.narrative.analisisEnQueYPorQue, textW);
    const sugWrapped = exec.narrative.puntosDeMejora.map((pt) =>
      doc.splitTextToSize(`• ${pt}`, textW)
    );
    const customLines = config.customExecutiveNote?.trim()
      ? doc.splitTextToSize(`Nota adicional: ${config.customExecutiveNote.trim()}`, textW)
      : [];

    const totalLinesCount =
      evalLines.length +
      whyLines.length +
      sugWrapped.reduce((s, arr) => s + arr.length, 0) +
      customLines.length;

    const boxHeaderH = 6.5;
    const calculatedBoxH =
      boxHeaderH + 4 + 3.5 + evalLines.length * lineH + 3.8 + whyLines.length * lineH + 3.8 + sugWrapped.reduce((s, arr) => s + arr.length * lineH + 0.6, 0) + (customLines.length > 0 ? 3 + customLines.length * lineH : 0) + 2;

    if (cursorY + calculatedBoxH > safeBottomY) {
      doc.addPage();
      cursorY = topStartY - 4;
    }

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.sage);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, cursorY, printableWidth, calculatedBoxH, 1.5, 1.5, 'FD');

    // Header band inside box
    doc.setFillColor(...COLORS.softGreen);
    doc.rect(marginX + 0.2, cursorY + 0.2, printableWidth - 0.4, boxHeaderH, 'F');
    doc.setDrawColor(...COLORS.sage);
    doc.setLineWidth(0.25);
    doc.line(marginX, cursorY + boxHeaderH, marginX + printableWidth, cursorY + boxHeaderH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.forest);
    doc.text(
      'RECUADRO DE ANÁLISIS EJECUTIVO, PROYECCIÓN Y PUNTOS DE MEJORA',
      marginX + innerPad,
      cursorY + 4.4
    );

    const statusTagColor: RGB =
      exec.verdict === 'alto'
        ? COLORS.crimson
        : exec.verdict === 'bajo'
        ? COLORS.emerald
        : COLORS.forest;
    doc.setFontSize(6.8);
    doc.setTextColor(...statusTagColor);
    doc.text(
      `${exec.isHarvestFinished ? 'CIERRE COSECHA · ' : ''}${exec.verdictBadge}`,
      marginX + printableWidth - innerPad,
      cursorY + 4.4,
      { align: 'right' }
    );

    let ty = cursorY + boxHeaderH + 3.8;

    // 1. Evaluacion actual y proyeccion
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.forest);
    doc.text(
      exec.isHarvestFinished
        ? '1. Resultado Final frente al Estándar (RD$ 8,500/tarea):'
        : '1. Situación a la Fecha y Proyección de Costo/Tarea:',
      marginX + innerPad,
      ty
    );
    ty += 3.3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.slate);
    doc.text(evalLines, marginX + innerPad, ty);
    ty += evalLines.length * lineH + 2;

    // 2. En que y por que se gasto
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.forest);
    doc.text('2. En Qué y Por Qué se Gastó (Estructura de Costos):', marginX + innerPad, ty);
    ty += 3.3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.slate);
    doc.text(whyLines, marginX + innerPad, ty);
    ty += whyLines.length * lineH + 2;

    // 3. Puntos de mejora y sugerencias
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.forest);
    doc.text('3. Puntos de Mejora y Sugerencias Directivas:', marginX + innerPad, ty);
    ty += 3.3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...COLORS.slate);
    sugWrapped.forEach((lines) => {
      doc.text(lines, marginX + innerPad, ty);
      ty += lines.length * lineH + 0.6;
    });

    if (customLines.length > 0) {
      ty += 0.8;
      doc.setFont('helvetica', 'italic');
      doc.setTextColor(...COLORS.olive);
      doc.text(customLines, marginX + innerPad, ty);
    }

    // Touch totalLinesCount cleanly
    if (totalLinesCount > 0) {
      cursorY += calculatedBoxH + 3.5;
    }
  }

  // =========================================================================
  // BAND 6: FARM PROFITABILITY COMPARISON + ADAPTIVE TABLES
  // =========================================================================
  const showFarmComparison =
    (config.includeFarmComparison ?? true) && exec.allFarmsComparison.length > 1;

  if (showFarmComparison) {
    const estFarmTableH = 16 + exec.allFarmsComparison.length * 6;
    if (cursorY + Math.min(40, estFarmTableH) > safeBottomY) {
      doc.addPage();
      cursorY = topStartY - 2;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.forest);
    doc.text('Comparativo de Fincas y Análisis de Rentabilidad', marginX, cursorY + 3.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      exec.isConsolidated
        ? 'Comparativo consolidado de campaña'
        : 'Referencia comparativa entre todas las fincas registradas',
      marginX + printableWidth,
      cursorY + 3.2,
      { align: 'right' }
    );
    cursorY += 4.6;

    const winnerId = exec.profitabilityAnalysis.winnerFarmId;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { fontSize: 6.9, cellPadding: 1.5, textColor: COLORS.slate },
      headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLORS.warmWhite },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
      },
      head: [
        ['Finca', 'Área', 'Inversión', 'Costo/Ta', 'Rend.', 'Ingresos', 'Utilidad Neta', 'ROI'],
      ],
      body: exec.allFarmsComparison.map((f) => [
        f.farmId === winnerId ? `${f.nombre} · Más rentable` : f.nombre,
        `${formatNumber(f.areaTareas, 0)} ta`,
        formatCurrency(f.inversionTotal),
        formatCurrency(f.costoPorTarea),
        f.rendimientoQqPorTarea > 0 ? `${formatNumber(f.rendimientoQqPorTarea, 1)} qq/ta` : '—',
        formatCurrency(f.ingresoBruto),
        formatCurrency(f.beneficioNeto),
        `${formatNumber(f.roiPct, 1)}%`,
      ]),
      didParseCell: (data) => {
        if (data.section === 'body') {
          const entry = exec.allFarmsComparison[data.row.index];
          if (entry && entry.farmId === winnerId) {
            data.cell.styles.fillColor = [242, 249, 236];
            if (data.column.index === 0 || data.column.index === 6) {
              data.cell.styles.fontStyle = 'bold';
              data.cell.styles.textColor = COLORS.emerald;
            }
          }
        }
      },
    });
    cursorY = (doc as any).lastAutoTable.finalY + 3.5;

    cursorY = drawProfitabilityWinnerBox(
      doc,
      exec.profitabilityAnalysis,
      marginX,
      cursorY,
      printableWidth,
      topStartY,
      safeBottomY
    );
  }

  if (config.includeDetailTable) {
    const activityRows = metrics.tablaActividades;
    const remainingSpace = safeBottomY - cursorY;
    const canFitCompactOnPage1 =
      activityRows.length <= 8 &&
      remainingSpace >= 42 &&
      !exec.isConsolidated &&
      !showFarmComparison;

    if (canFitCompactOnPage1) {
      // Render side-by-side compact bottom split so everything stays cleanly on 1 Letter Page
      const leftTableW = printableWidth * 0.58;
      const rightTableW = printableWidth - leftTableW - 3.5;
      const splitStartY = cursorY;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...COLORS.forest);
      doc.text('Desglose de Inversión por Actividad', marginX, splitStartY + 2.8);
      doc.text(
        'Liquidación, Gasoil y Producción',
        marginX + leftTableW + 3.5,
        splitStartY + 2.8
      );

      autoTable(doc, {
        startY: splitStartY + 4,
        margin: {
          left: marginX,
          right: marginX + rightTableW + 3.5,
          top: topStartY,
          bottom: bottomMargin,
        },
        tableWidth: leftTableW,
        styles: { fontSize: 6.9, cellPadding: 1.4, textColor: COLORS.slate },
        headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: COLORS.warmWhite },
        columnStyles: {
          0: { cellWidth: leftTableW * 0.44 },
          1: { cellWidth: leftTableW * 0.24, halign: 'right' },
          2: { cellWidth: leftTableW * 0.19, halign: 'right' },
          3: { cellWidth: leftTableW * 0.13, halign: 'right' },
        },
        head: [['Actividad', 'Monto', 'RD$/ta', '%']],
        body:
          activityRows.length > 0
            ? activityRows.map((r) => [
                r.actividad,
                formatCurrency(r.monto),
                formatCurrency(r.costoPorTareaActividad),
                `${formatNumber(r.porcentaje, 1)}%`,
              ])
            : [['Sin actividades registradas', 'RD$ 0.00', 'RD$ 0.00', '0.0%']],
        foot: [
          [
            'TOTAL',
            formatCurrency(metrics.inversionTotal),
            formatCurrency(metrics.costoPorTarea),
            '100%',
          ],
        ],
        footStyles: { fillColor: COLORS.lightGreen, textColor: COLORS.forest, fontStyle: 'bold' },
      });

      const liq = metrics.liquidacion;
      const rightStartX = marginX + leftTableW + 3.5;
      autoTable(doc, {
        startY: splitStartY + 4,
        margin: {
          left: rightStartX,
          right: marginX,
          top: topStartY,
          bottom: bottomMargin,
        },
        tableWidth: rightTableW,
        styles: { fontSize: 6.9, cellPadding: 1.4, textColor: COLORS.slate },
        headStyles: { fillColor: COLORS.olive, textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: COLORS.warmWhite },
        columnStyles: {
          0: { cellWidth: rightTableW * 0.58 },
          1: { cellWidth: rightTableW * 0.42, halign: 'right' },
        },
        head: [['Concepto Operativo / Liquidación', 'Valor']],
        body: [
          [
            'Producción cosechada',
            exec.productionSummary.quintalesProducidos > 0
              ? `${formatNumber(exec.productionSummary.quintalesProducidos, 1)} qq (${formatNumber(exec.productionSummary.rendimientoQqPorTarea, 2)} qq/ta)`
              : 'Sin cosecha',
          ],
          ['Saldo por cobrar factoría', formatCurrency(metrics.saldoPorCobrar)],
          [
            'Consumo de gasoil',
            `${formatNumber(exec.gasoilSummary.galonesTotales, 1)} gal (${formatCurrency(exec.gasoilSummary.costoTotal)})`,
          ],
          [
            `Participación encargado (${formatNumber(liq.porcentajeEncargado, 0)}%)`,
            formatCurrency(liq.gananciaBrutaEncargado),
          ],
          ['Descuentos y avances', `-${formatCurrency(liq.totalDescuentos)}`],
        ],
        foot: [['NETO A PAGAR ENCARGADO', formatCurrency(liq.netoAPagar)]],
        footStyles: { fillColor: COLORS.lightGreen, textColor: COLORS.forest, fontStyle: 'bold' },
      });
    } else {
      // Spill cleanly onto Page 2 (1.5 pages) so there is zero cramping
      if (remainingSpace < 38) {
        doc.addPage();
        cursorY = topStartY - 2;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.forest);
      doc.text('Resultado Detallado y Costos por Actividad', marginX, cursorY + 3.2);
      cursorY += 4.5;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        styles: { fontSize: 8, cellPadding: 2, textColor: COLORS.slate },
        headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: COLORS.warmWhite },
        columnStyles: {
          0: { cellWidth: printableWidth * 0.38 },
          1: { cellWidth: printableWidth * 0.24, halign: 'right' },
          2: { cellWidth: printableWidth * 0.22, halign: 'right' },
          3: { cellWidth: printableWidth * 0.16, halign: 'right' },
        },
        head: [['Actividad', 'Monto (RD$)', 'Costo / tarea', 'Porcentaje']],
        body:
          activityRows.length > 0
            ? activityRows.map((r) => [
                r.actividad,
                formatCurrency(r.monto),
                formatCurrency(r.costoPorTareaActividad),
                `${formatNumber(r.porcentaje)}%`,
              ])
            : [['Sin actividades registradas', 'RD$ 0.00', 'RD$ 0.00', '0.00%']],
        foot: [
          [
            'TOTAL INVERSIÓN',
            formatCurrency(metrics.inversionTotal),
            formatCurrency(metrics.costoPorTarea),
            '100.00%',
          ],
        ],
        footStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
      });
      cursorY = (doc as any).lastAutoTable.finalY + 5;

      if (cursorY + 46 > safeBottomY) {
        doc.addPage();
        cursorY = topStartY - 2;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.forest);
      doc.text('Resumen de Producción, Combustible y Liquidación', marginX, cursorY + 3.2);
      cursorY += 4.5;

      const liq = metrics.liquidacion;
      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
        styles: { fontSize: 8.2, cellPadding: 2, textColor: COLORS.slate },
        headStyles: { fillColor: COLORS.olive, textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: COLORS.warmWhite },
        columnStyles: {
          0: { cellWidth: printableWidth * 0.65 },
          1: { cellWidth: printableWidth * 0.35, halign: 'right' },
        },
        head: [['Concepto Ejecutivo', 'Valor']],
        body: [
          [
            'Producción cosechada y rendimiento',
            exec.productionSummary.quintalesProducidos > 0
              ? `${formatNumber(exec.productionSummary.quintalesProducidos, 1)} qq (${formatNumber(exec.productionSummary.rendimientoQqPorTarea, 2)} qq/ta)`
              : 'Sin cosecha registrada',
          ],
          ['Ingreso bruto / Saldo por cobrar en factoría', `${formatCurrency(metrics.ingresoBruto)} / ${formatCurrency(metrics.saldoPorCobrar)}`],
          [
            'Consumo de gasoil',
            `${formatNumber(exec.gasoilSummary.galonesTotales, 1)} galones · ${formatCurrency(exec.gasoilSummary.costoTotal)}`,
          ],
          [
            `Ganancia bruta del encargado (${formatNumber(liq.porcentajeEncargado)}%)`,
            formatCurrency(liq.gananciaBrutaEncargado),
          ],
          [
            '(-) Total descuentos y avances de cosecha',
            formatCurrency(liq.totalDescuentos),
          ],
        ],
        foot: [['MONTO NETO A PAGAR AL ENCARGADO', formatCurrency(liq.netoAPagar)]],
        footStyles: { fillColor: COLORS.lightGreen, textColor: COLORS.forest, fontStyle: 'bold' },
      });
    }
  }

  return exec;
}

export function generateAgroPdf(
  dataset: AgroDataset,
  config: PdfReportConfig
): GeneratedPdfOutput {
  const orientation: 'portrait' | 'landscape' = LANDSCAPE_TYPES.has(
    config.reportType
  )
    ? 'landscape'
    : 'portrait';

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'letter', // Exact 8.5 x 11 in (215.9 x 279.4 mm)
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 11;
  const printableWidth = pageWidth - marginX * 2;
  const topStartY = 27;
  const bottomMargin = 14;

  const metrics = computeDashboardMetrics(dataset, config.filters);
  const selectedIdx = metrics.selectedFarm
    ? dataset.farms.findIndex((f) => f.id === metrics.selectedFarm!.id)
    : -1;
  const farmLabel =
    config.filters.fincaId === 'all'
      ? 'Todas las Fincas'
      : getFarmDisplayName(metrics.selectedFarm, selectedIdx >= 0 ? selectedIdx : undefined);
  const etapaLabel =
    config.filters.etapa === 'all' ? 'Todas las etapas' : config.filters.etapa;
  const periodLabel =
    config.filters.fechaInicio || config.filters.fechaFin
      ? `${config.filters.fechaInicio ? formatDateDisplay(config.filters.fechaInicio) : 'Inicio'} al ${
          config.filters.fechaFin ? formatDateDisplay(config.filters.fechaFin) : 'Hoy'
        }`
      : 'Campaña completa';
  const reportTitle = PDF_REPORT_LABELS[config.reportType];
  const generatedAtStr = new Date().toLocaleString('es-DO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const drawPageHeaderFooter = (pageNum: number, totalPages: number) => {
    doc.setFillColor(...COLORS.forest);
    doc.rect(0, 0, pageWidth, 19.5, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('CONTROL INTEGRAL DE FINCA ARROCERA', marginX, 8.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(220, 230, 202);
    doc.text(reportTitle.toUpperCase(), marginX, 14.2);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8);
    doc.text(`Finca: ${farmLabel}`, pageWidth - marginX, 8.2, { align: 'right' });
    doc.setTextColor(220, 230, 202);
    doc.text(
      `Etapa: ${etapaLabel}  |  Período: ${periodLabel}`,
      pageWidth - marginX,
      14.2,
      { align: 'right' }
    );

    doc.setDrawColor(...COLORS.sage);
    doc.setLineWidth(0.5);
    doc.line(0, 19.5, pageWidth, 19.5);

    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageHeight - 10.5, pageWidth - marginX, pageHeight - 10.5);

    doc.setTextColor(...COLORS.muted);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `Control Integral de Finca Arrocera · Reporte Ejecutivo · ${generatedAtStr}`,
      marginX,
      pageHeight - 6
    );
    doc.text(
      `Página ${pageNum} de ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 6,
      { align: 'right' }
    );
  };

  let cursorY = topStartY;

  const addSectionHeading = (title: string) => {
    if (cursorY > pageHeight - 36) {
      doc.addPage();
      cursorY = topStartY;
    }
    doc.setFillColor(...COLORS.lightGreen);
    doc.rect(marginX, cursorY, printableWidth, 7, 'F');
    doc.setDrawColor(...COLORS.olive);
    doc.setLineWidth(0.4);
    doc.line(marginX, cursorY + 7, marginX + printableWidth, cursorY + 7);
    doc.setTextColor(...COLORS.forest);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(title, marginX + 2.5, cursorY + 4.8);
    cursorY += 10;
  };

  const addKpiStrip = (items: { label: string; value: string }[]) => {
    const gap = 3;
    const cols = items.length;
    const boxW = (printableWidth - gap * (cols - 1)) / cols;
    const boxH = 15;
    if (cursorY + boxH > pageHeight - bottomMargin) {
      doc.addPage();
      cursorY = topStartY;
    }
    items.forEach((item, idx) => {
      const x = marginX + idx * (boxW + gap);
      doc.setFillColor(...COLORS.warmWhite);
      doc.setDrawColor(...COLORS.sage);
      doc.setLineWidth(0.3);
      doc.rect(x, cursorY, boxW, boxH, 'FD');

      doc.setFillColor(...COLORS.olive);
      doc.rect(x, cursorY, boxW, 5.2, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(item.label, x + boxW / 2, cursorY + 3.6, { align: 'center' });

      doc.setTextColor(...COLORS.slate);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(item.value, x + boxW / 2, cursorY + 11.5, { align: 'center' });
    });
    cursorY += boxH + 5;
  };

  // =========================================================
  // REPORT BODY BY TYPE
  // =========================================================
  if (
    config.reportType === 'resumen_general' ||
    config.reportType === 'resumen_financiero' ||
    config.reportType === 'periodo_etapa'
  ) {
    renderExecutiveDashboardPdf(
      doc,
      dataset,
      config,
      marginX,
      printableWidth,
      topStartY,
      bottomMargin,
      pageHeight
    );
  } else if (config.reportType === 'gastos_detallados') {
    const expenses = filterByDashboard(dataset.expenses, config.filters);
    const total = expenses.reduce((s, e) => s + e.importe, 0);
    addKpiStrip([
      { label: 'TOTAL REGISTROS', value: String(expenses.length) },
      { label: 'INVERSIÓN TOTAL', value: formatCurrency(total) },
      {
        label: 'COSTO / TAREA',
        value: formatCurrency(
          metrics.areaSembradaTareas > 0 ? total / metrics.areaSembradaTareas : 0
        ),
      },
      { label: 'ÁREA REFERENCIA', value: `${formatNumber(metrics.areaSembradaTareas)} ta` },
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak', textColor: COLORS.slate },
      headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLORS.warmWhite },
      columnStyles: {
        0: { cellWidth: 20 },
        1: { cellWidth: 25 },
        2: { cellWidth: 24 },
        3: { cellWidth: 28 },
        4: { cellWidth: 52 },
        5: { cellWidth: 34 },
        6: { cellWidth: 20, halign: 'right' },
        7: { cellWidth: 24, halign: 'right' },
        8: { cellWidth: 24, halign: 'right' },
      },
      head: [
        [
          'Fecha',
          'Finca',
          'Campo',
          'Categoría',
          'Descripción',
          'Proveedor',
          'Cantidad',
          'Precio Unit.',
          'Importe',
        ],
      ],
      body: expenses.map((e) => [
        formatDateDisplay(e.fecha),
        e.fincaNombre,
        e.campo || 'General',
        e.categoria,
        e.descripcion +
          (config.includeObservations && e.observaciones ? ` (${e.observaciones})` : ''),
        e.proveedor || '—',
        `${formatNumber(e.cantidad, 1)} ${e.unidad}`,
        formatCurrency(e.precioUnitario),
        formatCurrency(e.importe),
      ]),
      foot: [['', '', '', '', '', '', '', 'TOTAL', formatCurrency(total)]],
      footStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
    });
  } else if (config.reportType === 'aplicaciones') {
    const apps = filterByDashboard(dataset.applications, config.filters);
    const totalProd = apps.reduce((s, a) => s + a.costoProducto, 0);
    const totalServ = apps.reduce((s, a) => s + a.costoServicio, 0);
    addKpiStrip([
      { label: 'APLICACIONES', value: String(apps.length) },
      { label: 'COSTO PRODUCTOS', value: formatCurrency(totalProd) },
      { label: 'COSTO SERVICIOS', value: formatCurrency(totalServ) },
      { label: 'COSTO TOTAL', value: formatCurrency(totalProd + totalServ) },
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak', textColor: COLORS.slate },
      headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLORS.warmWhite },
      columnStyles: {
        0: { cellWidth: 20 },
        1: { cellWidth: 25 },
        2: { cellWidth: 23 },
        3: { cellWidth: 42 },
        4: { cellWidth: 24, halign: 'right' },
        5: { cellWidth: 20, halign: 'right' },
        6: { cellWidth: 30 },
        7: { cellWidth: 23, halign: 'right' },
        8: { cellWidth: 22, halign: 'right' },
        9: { cellWidth: 22, halign: 'right' },
      },
      head: [
        [
          'Fecha',
          'Finca',
          'Campo',
          'Producto / Insumo',
          'Cantidad',
          'Área (ta)',
          'Equipo',
          'Costo Prod.',
          'Costo Serv.',
          'Total',
        ],
      ],
      body: apps.map((a) => [
        formatDateDisplay(a.fecha),
        a.fincaNombre,
        a.campo || 'General',
        `${a.productoComercial}${a.ingredienteActivo ? ` (${a.ingredienteActivo})` : ''}`,
        `${formatNumber(a.cantidadProducto, 1)} ${a.unidadProducto}`,
        formatNumber(a.areaTratada, 1),
        a.equipoUtilizado || '—',
        formatCurrency(a.costoProducto),
        formatCurrency(a.costoServicio),
        formatCurrency(a.costoTotal),
      ]),
      foot: [
        [
          '',
          '',
          '',
          'TOTALES',
          '',
          '',
          '',
          formatCurrency(totalProd),
          formatCurrency(totalServ),
          formatCurrency(totalProd + totalServ),
        ],
      ],
      footStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
    });
  } else if (config.reportType === 'gasoil') {
    const logs = filterByDashboard(dataset.gasoil, config.filters);
    const totalGal = logs.reduce((s, g) => s + g.galonesConsumidos, 0);
    const totalHrs = logs.reduce((s, g) => s + g.horasTrabajadas, 0);
    const totalCost = logs.reduce((s, g) => s + g.costoTotal, 0);
    addKpiStrip([
      { label: 'CARGAS DE GASOIL', value: String(logs.length) },
      { label: 'TOTAL GALONES', value: `${formatNumber(totalGal)} gal` },
      { label: 'HORAS TRABAJADAS', value: `${formatNumber(totalHrs)} hrs` },
      { label: 'COSTO TOTAL', value: formatCurrency(totalCost) },
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak', textColor: COLORS.slate },
      headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLORS.warmWhite },
      head: [
        [
          'Fecha',
          'Finca',
          'Equipo',
          'Actividad',
          'Horómetro',
          'Horas',
          'Galones',
          'Gal/Hr',
          'Costo/Ta',
          'Total',
        ],
      ],
      body: logs.map((g) => [
        formatDateDisplay(g.fecha),
        g.fincaNombre,
        g.equipo,
        g.actividad,
        `${formatNumber(g.horometroInicial, 1)} - ${formatNumber(g.horometroFinal, 1)}`,
        formatNumber(g.horasTrabajadas, 1),
        formatNumber(g.galonesConsumidos, 1),
        formatNumber(g.consumoPorHora, 2),
        formatCurrency(g.costoPorTarea),
        formatCurrency(g.costoTotal),
      ]),
      foot: [
        [
          '',
          '',
          '',
          'TOTALES',
          '',
          formatNumber(totalHrs, 1),
          formatNumber(totalGal, 1),
          totalHrs > 0 ? formatNumber(totalGal / totalHrs, 2) : '0.00',
          '',
          formatCurrency(totalCost),
        ],
      ],
      footStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
    });
  } else if (config.reportType === 'produccion') {
    const prods = filterByDashboard(dataset.production, config.filters);
    const totalQq = prods.reduce((s, p) => s + p.quintalesProducidos, 0);
    const totalBruto = prods.reduce((s, p) => s + p.ingresoBruto, 0);
    const totalRec = prods.reduce((s, p) => s + p.montoRecuperado, 0);
    addKpiStrip([
      { label: 'QUINTALES PRODUCIDOS', value: `${formatNumber(totalQq)} qq` },
      { label: 'INGRESO BRUTO', value: formatCurrency(totalBruto) },
      { label: 'DINERO RECUPERADO', value: formatCurrency(totalRec) },
      {
        label: 'PENDIENTE COBRO',
        value: formatCurrency(Math.max(0, totalBruto - totalRec)),
      },
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak', textColor: COLORS.slate },
      headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLORS.warmWhite },
      head: [
        [
          'Fecha',
          'Finca',
          'Campo',
          'Variedad',
          'Área (ta)',
          'Quintales',
          'Precio/qq',
          'Ingreso Bruto',
          'Recuperado',
          'Factoría',
        ],
      ],
      body: prods.map((p) => [
        formatDateDisplay(p.fechaCosecha),
        p.fincaNombre,
        p.campo || 'General',
        p.variedad || '—',
        formatNumber(p.areaCosechada, 1),
        formatNumber(p.quintalesProducidos, 1),
        formatCurrency(p.precioPorQuintal),
        formatCurrency(p.ingresoBruto),
        formatCurrency(p.montoRecuperado),
        p.clienteFactoria || '—',
      ]),
      foot: [
        [
          '',
          '',
          '',
          'TOTALES',
          '',
          formatNumber(totalQq, 1),
          '',
          formatCurrency(totalBruto),
          formatCurrency(totalRec),
          '',
        ],
      ],
      footStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
    });
  } else if (config.reportType === 'liquidacion') {
    const items = filterByDashboard(dataset.settlementItems, config.filters);
    const liq = metrics.liquidacion;
    addKpiStrip([
      { label: 'GANANCIA BRUTA ENC.', value: formatCurrency(liq.gananciaBrutaEncargado) },
      { label: 'TOTAL DESCUENTOS', value: formatCurrency(liq.totalDescuentos) },
      { label: 'NETO A PAGAR', value: formatCurrency(liq.netoAPagar) },
    ]);

    addSectionHeading('Estado de Liquidación del Encargado');
    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
      styles: { fontSize: 9, cellPadding: 2.5, textColor: COLORS.slate },
      headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: printableWidth * 0.65 },
        1: { cellWidth: printableWidth * 0.35, halign: 'right' },
      },
      head: [['Concepto', 'Valor (RD$)']],
      body: [
        [
          `Ganancia bruta (${formatNumber(liq.porcentajeEncargado)}% participación acordada)`,
          formatCurrency(liq.gananciaBrutaEncargado),
        ],
        ['(-) Avances de cosecha', formatCurrency(liq.avancesCosecha)],
        ['(-) Compras de combustible descontable', formatCurrency(liq.comprasCombustible)],
        ['(-) Insumos descontables', formatCurrency(liq.insumosDescontables)],
        ['(-) Otros descuentos', formatCurrency(liq.otrosDescuentos)],
        ['Total de descuentos aplicados', formatCurrency(liq.totalDescuentos)],
      ],
      foot: [['MONTO NETO A PAGAR', formatCurrency(liq.netoAPagar)]],
      footStyles: {
        fillColor: COLORS.lightGreen,
        textColor: COLORS.forest,
        fontStyle: 'bold',
        fontSize: 10,
      },
    });
    cursorY = (doc as any).lastAutoTable.finalY + 6;

    addSectionHeading('Detalle de Avances y Descuentos');
    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { fontSize: 8.5, cellPadding: 2.2, textColor: COLORS.slate },
      headStyles: { fillColor: COLORS.olive, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLORS.warmWhite },
      head: [['Fecha', 'Finca', 'Tipo', 'Descripción', 'Monto']],
      body:
        items.length > 0
          ? items.map((s) => [
              formatDateDisplay(s.fecha),
              s.fincaNombre,
              s.tipo.replace('_', ' ').toUpperCase(),
              s.descripcion,
              formatCurrency(s.monto),
            ])
          : [['—', '—', '—', 'Sin movimientos registrados en este período', 'RD$0.00']],
    });
  } else if (config.reportType === 'ficha_tecnica') {
    const farmsToRender =
      config.filters.fincaId === 'all'
        ? dataset.farms
        : dataset.farms.filter((f) => f.id === config.filters.fincaId);

    for (let idx = 0; idx < farmsToRender.length; idx += 1) {
      const f = farmsToRender[idx];
      const fTitle = getFarmDisplayName(f, idx);
      addSectionHeading(`Ficha Técnica: ${fTitle}`);
      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
        styles: { fontSize: 8.5, cellPadding: 2.2, textColor: COLORS.slate },
        headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
        head: [['Atributo', 'Información', 'Atributo', 'Información']],
        body: [
          ['Nombre de la finca', fTitle, 'Propietario', f.propietario || '—'],
          ['Encargado', f.encargado || '—', 'Teléfono', f.telefono || '—'],
          ['Dirección', f.direccion || '—', 'Área total', `${formatNumber(f.areaTotalTareas)} tareas`],
          ['Etapa productiva', f.etapaActual || '—', 'Variedades', f.variedades.join(', ') || '—'],
          [
            'Fecha de siembra',
            formatDateDisplay(f.fechaSiembra),
            'Edad del cultivo',
            `${calculateCropAgeDays(f.fechaSiembra)} días`,
          ],
          [
            'Fecha est. cosecha',
            formatDateDisplay(f.fechaEstCosecha),
            '% Participación Encargado',
            `${formatNumber(f.porcentajeEncargado)}%`,
          ],
        ],
      });
      cursorY = (doc as any).lastAutoTable.finalY + 4;

      if (f.campos.length > 0) {
        autoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
          styles: { fontSize: 8.5, cellPadding: 2, textColor: COLORS.slate },
          headStyles: { fillColor: COLORS.olive, textColor: [255, 255, 255], fontStyle: 'bold' },
          head: [['Parcela / Campo', 'Área (tareas)', 'Variedad', 'Etapa']],
          body: f.campos.map((c) => [
            c.nombre,
            formatNumber(c.areaTareas),
            c.variedad,
            c.etapa,
          ]),
        });
        cursorY = (doc as any).lastAutoTable.finalY + 7;
      }
    }
  } else if (config.reportType === 'comparacion_fincas') {
    addSectionHeading('Comparación Financiera y Productiva entre Fincas');
    const comparisonEntries = buildPerFarmComparisonList(dataset, config.filters);
    const profitabilityAnalysis = analyzeFarmProfitabilityComparison(
      comparisonEntries,
      config.benchmarkPerTarea ?? DEFAULT_BENCHMARK_PER_TAREA
    );
    const winnerId = profitabilityAnalysis.winnerFarmId;

    const rows = comparisonEntries.map((entry) => [
      entry.farmId === winnerId ? `${entry.nombre} · Más rentable` : entry.nombre,
      entry.encargado || '—',
      entry.etapa || '—',
      `${formatNumber(entry.areaTareas)} ta`,
      formatCurrency(entry.inversionTotal),
      formatCurrency(entry.costoPorTarea),
      entry.rendimientoQqPorTarea > 0
        ? `${formatNumber(entry.rendimientoQqPorTarea, 1)} qq/ta`
        : '—',
      formatCurrency(entry.ingresoBruto),
      formatCurrency(entry.dineroRecuperado),
      formatCurrency(entry.beneficioNeto),
      `${formatNumber(entry.roiPct, 1)}%`,
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, top: topStartY, bottom: bottomMargin },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { fontSize: 7.6, cellPadding: 2, textColor: COLORS.slate },
      headStyles: { fillColor: COLORS.forest, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: COLORS.warmWhite },
      head: [
        [
          'Finca',
          'Encargado',
          'Etapa',
          'Área',
          'Inversión',
          'Costo/Ta',
          'Rend.',
          'Ingresos',
          'Recuperado',
          'Utilidad Neta',
          'ROI',
        ],
      ],
      body: rows,
      didParseCell: (data) => {
        if (data.section === 'body') {
          const entry = comparisonEntries[data.row.index];
          if (entry && entry.farmId === winnerId) {
            data.cell.styles.fillColor = [242, 249, 236];
            if (data.column.index === 0 || data.column.index === 9) {
              data.cell.styles.fontStyle = 'bold';
              data.cell.styles.textColor = COLORS.emerald;
            }
          }
        }
      },
    });

    cursorY = (doc as any).lastAutoTable.finalY + 5;
    cursorY = drawProfitabilityWinnerBox(
      doc,
      profitabilityAnalysis,
      marginX,
      cursorY,
      printableWidth,
      topStartY,
      pageHeight - bottomMargin
    );
  }

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    drawPageHeaderFooter(i, totalPages);
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const safeName = farmLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const fileName = `informe_${config.reportType}_${safeName}_${new Date()
    .toISOString()
    .slice(0, 10)}.pdf`;

  return {
    doc,
    blob,
    blobUrl,
    fileName,
    orientation,
    pageCount: totalPages,
  };
}
