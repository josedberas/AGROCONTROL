import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { IssuedReceiptRecord, ReceiptFormatTemplate, ReceiptVoucherData } from '../types/agro';
import {
  BUILT_IN_GOSEN_TEMPLATE,
  formatReceiptDateDDMMYYYY,
  formatReceiptMoney,
  formatReceiptQty,
  resolveReceiptSubtitle,
  resolveReceiptTitle,
  resolveRightSignature,
} from './receiptTemplates';
import { api } from './api';
import { triggerExcelDownload } from './excelExport';

function hexToRgbTuple(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function hexToArgb(hex: string, fallback: string): string {
  const clean = String(hex || '').replace('#', '').trim().toUpperCase();
  if (/^[0-9A-F]{6}$/.test(clean)) return `FF${clean}`;
  return `FF${fallback.replace('#', '').toUpperCase()}`;
}

function sanitizeFileSlug(raw: string): string {
  return (
    String(raw || 'recibo-pago')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'recibo-pago'
  );
}

export function exportReceiptVoucherPdf(
  voucher: ReceiptVoucherData,
  template: ReceiptFormatTemplate = BUILT_IN_GOSEN_TEMPLATE
): void {
  const palette = template.palette || BUILT_IN_GOSEN_TEMPLATE.palette;
  const layout = template.layout || BUILT_IN_GOSEN_TEMPLATE.layout;
  const orientation = layout.orientation === 'portrait' ? 'portrait' : 'landscape';

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = orientation === 'landscape' ? 16 : 14;
  const contentWidth = pageWidth - marginX * 2;

  const primaryRgb = hexToRgbTuple(palette.primaryDarkHex, [10, 61, 31]);
  const headerBgRgb = hexToRgbTuple(palette.headerBgHex, [10, 61, 31]);
  const headerTextRgb = hexToRgbTuple(palette.headerTextHex, [255, 255, 255]);
  const totalBgRgb = hexToRgbTuple(palette.totalBgHex, [220, 240, 223]);
  const totalTextRgb = hexToRgbTuple(palette.totalTextHex, [15, 23, 42]);
  const metaBgRgb = hexToRgbTuple(palette.metaBgHex, [241, 243, 245]);
  const borderRgb = hexToRgbTuple(palette.borderHex, [203, 213, 225]);
  const textDarkRgb = hexToRgbTuple(palette.textDarkHex, [15, 23, 42]);
  const mutedTextRgb = hexToRgbTuple(palette.mutedTextHex, [71, 85, 105]);

  const titleText = resolveReceiptTitle(voucher, template);
  const subtitleText = resolveReceiptSubtitle(voucher, template);
  const formattedDate = formatReceiptDateDDMMYYYY(voucher.fecha);
  const currencyPrefix = layout.currencyPrefix || 'RD$';

  // Title & Italic Subtitle centered cleanly at top
  let y = orientation === 'landscape' ? 21 : 22;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(orientation === 'landscape' ? 15.5 : 13.5);
  doc.setTextColor(...primaryRgb);
  const titleLines = doc.splitTextToSize(titleText, contentWidth);
  doc.text(titleLines, pageWidth / 2, y, { align: 'center' });
  y += titleLines.length * 6;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(orientation === 'landscape' ? 10.5 : 9.8);
  doc.setTextColor(...mutedTextRgb);
  doc.text(subtitleText, pageWidth / 2, y + 0.5, { align: 'center' });
  y += 8.5;

  // Metadata Box (#F1F3F5 fill + #CBD5E1 hairline border)
  const hasTerrain = Boolean(voucher.tipoTerreno && voucher.tipoTerreno.trim());
  const hasReceiptNum = Boolean(voucher.receiptNumber && voucher.receiptNumber.trim());
  const metaRowsCount = hasTerrain || hasReceiptNum ? 3 : 2;
  const metaBoxHeight = metaRowsCount * 6.5 + 4;

  doc.setFillColor(...metaBgRgb);
  doc.setDrawColor(...borderRgb);
  doc.setLineWidth(0.3);
  doc.rect(marginX, y, contentWidth, metaBoxHeight, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...textDarkRgb);

  const metaLeftX = marginX + 3.5;
  const metaRightX = pageWidth / 2 + 8;
  doc.text(`${layout.providerLabel} ${voucher.proveedor || '-'}`, metaLeftX, y + 6.2);
  doc.text(`${layout.farmsLabel} ${voucher.fincasLabel || '-'}`, metaLeftX, y + 12.6);
  if (hasTerrain) {
    doc.text(
      `${layout.terrainLabel} ${voucher.tipoTerreno}  |  Modalidad: ${voucher.modalidadAplicacion}`,
      metaLeftX,
      y + 19.0
    );
  } else if (voucher.modalidadAplicacion) {
    doc.setTextColor(...mutedTextRgb);
    doc.setFontSize(8.8);
    doc.text(`Modalidad: ${voucher.modalidadAplicacion}`, metaLeftX, y + 19.0);
    doc.setTextColor(...textDarkRgb);
    doc.setFontSize(9.5);
  }

  if (hasReceiptNum) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...primaryRgb);
    doc.text(`No. Recibo: ${voucher.receiptNumber}`, metaRightX, y + 6.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...textDarkRgb);
    doc.text(`${layout.dateLabel} ${formattedDate}`, metaRightX, y + 12.6);
    if (voucher.issuedAt) {
      doc.setFontSize(8.3);
      doc.setTextColor(...mutedTextRgb);
      doc.text(
        `Emitido: ${formatReceiptDateDDMMYYYY(voucher.issuedAt)}`,
        metaRightX,
        y + 19.0
      );
      doc.setFontSize(9.5);
      doc.setTextColor(...textDarkRgb);
    }
  } else {
    doc.text(`${layout.dateLabel} ${formattedDate}`, metaRightX, y + 6.2);
    if (!hasTerrain && voucher.modalidadAplicacion) {
      doc.setTextColor(...mutedTextRgb);
      doc.setFontSize(8.8);
      doc.text(`Modalidad: ${voucher.modalidadAplicacion}`, metaRightX, y + 12.6);
    }
  }

  y += metaBoxHeight + 6.5;

  // Line Items Table
  const items = voucher.items && voucher.items.length > 0 ? voucher.items : [];
  const totalAmount = items.reduce((s, it) => s + (Number(it.total) || 0), 0);

  const colWidths =
    orientation === 'landscape'
      ? [22, contentWidth - (22 + 36 + 40 + 44), 36, 40, 44]
      : [18, contentWidth - (18 + 28 + 32 + 35), 28, 32, 35];

  const tableBody = items.map((it, idx) => [
    it.refNumber || String(idx + 1).padStart(3, '0'),
    it.description || 'Servicio agrícola',
    formatReceiptQty(Number(it.quantity) || 0),
    formatReceiptMoney(Number(it.unitPrice) || 0, currencyPrefix),
    formatReceiptMoney(Number(it.total) || 0, currencyPrefix),
  ]);

  // Append TOTAL A PAGAR row directly inside table so borders & alignment match reference image seamlessly
  const totalRowIndex = tableBody.length;
  tableBody.push([
    layout.totalLabel,
    '',
    '',
    '',
    formatReceiptMoney(totalAmount, currencyPrefix),
  ]);

  autoTable(doc, {
    startY: y,
    head: [layout.columns],
    body: tableBody,
    theme: layout.showGridLines ? 'grid' : 'plain',
    margin: { left: marginX, right: marginX },
    styles: {
      font: 'helvetica',
      fontSize: orientation === 'landscape' ? 9.5 : 8.7,
      cellPadding: { top: 2.6, right: 3.2, bottom: 2.6, left: 3.2 },
      textColor: textDarkRgb,
      lineColor: borderRgb,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      fillColor: headerBgRgb,
      textColor: headerTextRgb,
      fontStyle: 'bold',
      halign: 'center',
      lineColor: headerBgRgb,
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { cellWidth: colWidths[0], halign: 'center' },
      1: { cellWidth: colWidths[1], halign: 'left' },
      2: { cellWidth: colWidths[2], halign: 'right' },
      3: { cellWidth: colWidths[3], halign: 'right' },
      4: { cellWidth: colWidths[4], halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'head') {
        if (data.column.index === 1) data.cell.styles.halign = 'left';
        if (data.column.index >= 2) data.cell.styles.halign = 'right';
      }
      if (data.section === 'body' && data.row.index === totalRowIndex) {
        data.cell.styles.fillColor = totalBgRgb;
        data.cell.styles.textColor = totalTextRgb;
        data.cell.styles.fontStyle = 'bold';
        if (data.column.index === 0) {
          data.cell.colSpan = 4;
          data.cell.styles.halign = 'center';
        } else if (data.column.index === 4) {
          data.cell.styles.halign = 'right';
        }
      }
    },
    didDrawCell(data) {
      if (
        layout.showDoubleTotalBorder &&
        data.section === 'body' &&
        data.row.index === totalRowIndex
      ) {
        const { x, y: cy, width, height } = data.cell;
        doc.setDrawColor(...primaryRgb);
        doc.setLineWidth(0.45);
        doc.line(x, cy + height, x + width, cy + height);
        doc.setLineWidth(0.25);
        doc.line(x, cy + height + 0.9, x + width, cy + height + 0.9);
      }
    },
  });

  const finalTableY = (doc as any).lastAutoTable?.finalY || y + 40;

  if (voucher.observaciones && voucher.observaciones.trim()) {
    const noteY = Math.min(finalTableY + 8, pageHeight - 44);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...mutedTextRgb);
    const noteLines = doc.splitTextToSize(
      `Observaciones: ${voucher.observaciones.trim()}`,
      contentWidth
    );
    doc.text(noteLines, marginX, noteY);
  }

  // Dual Signature Lines anchored neatly near bottom of 8.5x11 page
  const sigY = Math.max(finalTableY + 30, pageHeight - 28);
  const sigGap = orientation === 'landscape' ? 28 : 16;
  const sigLineW = (contentWidth - sigGap) / 2;
  const leftLineStart = marginX;
  const rightLineStart = marginX + sigLineW + sigGap;

  doc.setDrawColor(...textDarkRgb);
  doc.setLineWidth(0.4);
  doc.line(leftLineStart, sigY, leftLineStart + sigLineW, sigY);
  doc.line(rightLineStart, sigY, rightLineStart + sigLineW, sigY);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9.5);
  doc.setTextColor(...textDarkRgb);
  doc.text(
    voucher.signerLeftLabel || layout.leftSignatureLabel || 'Recibido Conforme / Pagado',
    leftLineStart + sigLineW / 2,
    sigY + 5.2,
    { align: 'center' }
  );
  doc.text(
    resolveRightSignature(voucher, template),
    rightLineStart + sigLineW / 2,
    sigY + 5.2,
    { align: 'center' }
  );

  const fileSlug = sanitizeFileSlug(
    `${voucher.receiptNumber ? `${voucher.receiptNumber}-` : ''}recibo-${voucher.proveedor || 'proveedor'}-${voucher.fincasLabel || 'finca'}-${voucher.fecha || ''}`
  );
  doc.save(`${fileSlug}.pdf`);
}

export async function exportReceiptVoucherExcel(
  voucher: ReceiptVoucherData,
  template: ReceiptFormatTemplate = BUILT_IN_GOSEN_TEMPLATE
): Promise<void> {
  const palette = template.palette || BUILT_IN_GOSEN_TEMPLATE.palette;
  const layout = template.layout || BUILT_IN_GOSEN_TEMPLATE.layout;
  const orientation = layout.orientation === 'portrait' ? 'portrait' : 'landscape';

  const primaryArgb = hexToArgb(palette.primaryDarkHex, '0A3D1F');
  const headerBgArgb = hexToArgb(palette.headerBgHex, '0A3D1F');
  const headerTextArgb = hexToArgb(palette.headerTextHex, 'FFFFFF');
  const totalBgArgb = hexToArgb(palette.totalBgHex, 'DCF0DF');
  const totalTextArgb = hexToArgb(palette.totalTextHex, '0F172A');
  const metaBgArgb = hexToArgb(palette.metaBgHex, 'F1F3F5');
  const borderArgb = hexToArgb(palette.borderHex, 'CBD5E1');
  const textDarkArgb = hexToArgb(palette.textDarkHex, '0F172A');
  const mutedTextArgb = hexToArgb(palette.mutedTextHex, '475569');
  const prefix = layout.currencyPrefix || 'RD$';
  const currencyNumFmt = `"${prefix}"#,##0.00;-"${prefix}"#,##0.00;"${prefix}"0.00`;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'AgroControl Arroz';
  wb.created = new Date();

  const ws = wb.addWorksheet('Constancia de Pago', {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 1 as ExcelJS.PaperSize, // US Letter 8.5 x 11
      orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      verticalCentered: false,
      margins: {
        left: 0.4,
        right: 0.4,
        top: 0.45,
        bottom: 0.45,
        header: 0.2,
        footer: 0.2,
      },
    },
  });

  ws.getColumn(1).width = orientation === 'landscape' ? 12 : 10;
  ws.getColumn(2).width = orientation === 'landscape' ? 48 : 34;
  ws.getColumn(3).width = orientation === 'landscape' ? 20 : 16;
  ws.getColumn(4).width = orientation === 'landscape' ? 22 : 18;
  ws.getColumn(5).width = orientation === 'landscape' ? 24 : 20;

  // Row 1: Title
  ws.mergeCells(1, 1, 1, 5);
  const r1 = ws.getCell(1, 1);
  r1.value = resolveReceiptTitle(voucher, template);
  r1.font = {
    name: 'Calibri',
    size: 15,
    bold: true,
    color: { argb: primaryArgb },
  };
  r1.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 26;

  // Row 2: Subtitle
  ws.mergeCells(2, 1, 2, 5);
  const r2 = ws.getCell(2, 1);
  r2.value = resolveReceiptSubtitle(voucher, template);
  r2.font = {
    name: 'Calibri',
    size: 10.5,
    italic: true,
    color: { argb: mutedTextArgb },
  };
  r2.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 18;

  ws.getRow(3).height = 8;

  // Rows 4-6: Metadata gray box (#F1F3F5)
  const hasTerrain = Boolean(voucher.tipoTerreno && voucher.tipoTerreno.trim());
  const hasReceiptNum = Boolean(voucher.receiptNumber && voucher.receiptNumber.trim());
  const metaStart = 4;
  const metaEnd = hasTerrain || hasReceiptNum ? 6 : 5;

  for (let r = metaStart; r <= metaEnd; r += 1) {
    ws.getRow(r).height = 20;
    for (let c = 1; c <= 5; c += 1) {
      const cell = ws.getCell(r, c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: metaBgArgb },
      };
      cell.font = {
        name: 'Calibri',
        size: 10.5,
        color: { argb: textDarkArgb },
      };
      cell.border = {
        top: r === metaStart ? { style: 'thin', color: { argb: borderArgb } } : undefined,
        bottom: r === metaEnd ? { style: 'thin', color: { argb: borderArgb } } : undefined,
        left: c === 1 ? { style: 'thin', color: { argb: borderArgb } } : undefined,
        right: c === 5 ? { style: 'thin', color: { argb: borderArgb } } : undefined,
      };
    }
  }

  ws.mergeCells(metaStart, 1, metaStart, 2);
  ws.getCell(metaStart, 1).value = `${layout.providerLabel} ${voucher.proveedor || '-'}`;
  ws.getCell(metaStart, 1).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

  ws.mergeCells(metaStart + 1, 1, metaStart + 1, 2);
  ws.getCell(metaStart + 1, 1).value = `${layout.farmsLabel} ${voucher.fincasLabel || '-'}`;
  ws.getCell(metaStart + 1, 1).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

  if (hasReceiptNum) {
    ws.mergeCells(metaStart, 3, metaStart, 5);
    const numCell = ws.getCell(metaStart, 3);
    numCell.value = `No. Recibo: ${voucher.receiptNumber}`;
    numCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: primaryArgb } };
    numCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

    ws.mergeCells(metaStart + 1, 3, metaStart + 1, 5);
    ws.getCell(metaStart + 1, 3).value = `${layout.dateLabel} ${formatReceiptDateDDMMYYYY(voucher.fecha)}`;
    ws.getCell(metaStart + 1, 3).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

    ws.mergeCells(metaStart + 2, 1, metaStart + 2, 5);
    ws.getCell(metaStart + 2, 1).value = hasTerrain
      ? `${layout.terrainLabel} ${voucher.tipoTerreno}  |  Modalidad: ${voucher.modalidadAplicacion}`
      : voucher.modalidadAplicacion
      ? `Modalidad: ${voucher.modalidadAplicacion}`
      : '';
    ws.getCell(metaStart + 2, 1).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  } else {
    ws.mergeCells(metaStart, 3, metaStart, 5);
    ws.getCell(metaStart, 3).value = `${layout.dateLabel} ${formatReceiptDateDDMMYYYY(voucher.fecha)}`;
    ws.getCell(metaStart, 3).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

    ws.mergeCells(metaStart + 1, 3, metaStart + 1, 5);
    ws.getCell(metaStart + 1, 3).value = voucher.modalidadAplicacion
      ? `Modalidad: ${voucher.modalidadAplicacion}`
      : '';
    ws.getCell(metaStart + 1, 3).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

    if (hasTerrain) {
      ws.mergeCells(metaStart + 2, 1, metaStart + 2, 5);
      ws.getCell(metaStart + 2, 1).value = `${layout.terrainLabel} ${voucher.tipoTerreno}`;
      ws.getCell(metaStart + 2, 1).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    }
  }

  const spacerAfterMeta = metaEnd + 1;
  ws.getRow(spacerAfterMeta).height = 10;

  // Table header row
  const headerRowNum = spacerAfterMeta + 1;
  const hRow = ws.getRow(headerRowNum);
  hRow.height = 24;
  layout.columns.forEach((colName, idx) => {
    const cell = hRow.getCell(idx + 1);
    cell.value = colName;
    cell.font = {
      name: 'Calibri',
      size: 10.5,
      bold: true,
      color: { argb: headerTextArgb },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: headerBgArgb },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: idx === 0 ? 'center' : idx === 1 ? 'left' : 'right',
    };
    cell.border = {
      top: { style: 'thin', color: { argb: headerBgArgb } },
      bottom: { style: 'thin', color: { argb: headerBgArgb } },
      left: { style: 'thin', color: { argb: borderArgb } },
      right: { style: 'thin', color: { argb: borderArgb } },
    };
  });

  const items = voucher.items && voucher.items.length > 0 ? voucher.items : [];
  const firstDataRow = headerRowNum + 1;
  let curRow = firstDataRow;

  items.forEach((it, idx) => {
    const row = ws.getRow(curRow);
    row.height = 21;
    const qty = Number(it.quantity) || 0;
    const price = Number(it.unitPrice) || 0;
    const total = Number(it.total) || qty * price;

    const c1 = row.getCell(1);
    c1.value = it.refNumber || String(idx + 1).padStart(3, '0');
    c1.alignment = { horizontal: 'center', vertical: 'middle' };

    const c2 = row.getCell(2);
    c2.value = it.description || 'Servicio agrícola';
    c2.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    const c3 = row.getCell(3);
    c3.value = qty;
    c3.numFmt = '#,##0.00';
    c3.alignment = { horizontal: 'right', vertical: 'middle' };

    const c4 = row.getCell(4);
    c4.value = price;
    c4.numFmt = currencyNumFmt;
    c4.alignment = { horizontal: 'right', vertical: 'middle' };

    const c5 = row.getCell(5);
    c5.value = { formula: `C${curRow}*D${curRow}`, result: total };
    c5.numFmt = currencyNumFmt;
    c5.alignment = { horizontal: 'right', vertical: 'middle' };

    for (let c = 1; c <= 5; c += 1) {
      const cell = row.getCell(c);
      cell.font = { name: 'Calibri', size: 10.5, color: { argb: textDarkArgb } };
      cell.border = {
        top: { style: 'thin', color: { argb: borderArgb } },
        bottom: { style: 'thin', color: { argb: borderArgb } },
        left: { style: 'thin', color: { argb: borderArgb } },
        right: { style: 'thin', color: { argb: borderArgb } },
      };
    }
    curRow += 1;
  });

  // Total row (#DCF0DF + double bottom border)
  const lastDataRow = Math.max(firstDataRow, curRow - 1);
  const totalRowNum = curRow;
  const tRow = ws.getRow(totalRowNum);
  tRow.height = 24;

  ws.mergeCells(totalRowNum, 1, totalRowNum, 4);
  const totalLabelCell = tRow.getCell(1);
  totalLabelCell.value = layout.totalLabel;
  totalLabelCell.alignment = { horizontal: 'center', vertical: 'middle' };

  const totalValCell = tRow.getCell(5);
  const fallbackTotal = items.reduce((s, it) => s + (Number(it.total) || 0), 0);
  totalValCell.value =
    items.length > 0
      ? { formula: `SUM(E${firstDataRow}:E${lastDataRow})`, result: fallbackTotal }
      : fallbackTotal;
  totalValCell.numFmt = currencyNumFmt;
  totalValCell.alignment = { horizontal: 'right', vertical: 'middle' };

  for (let c = 1; c <= 5; c += 1) {
    const cell = tRow.getCell(c);
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: totalTextArgb },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: totalBgArgb },
    };
    cell.border = {
      top: { style: 'thin', color: { argb: borderArgb } },
      bottom: {
        style: layout.showDoubleTotalBorder ? 'double' : 'medium',
        color: { argb: primaryArgb },
      },
      left: c === 1 || c === 5 ? { style: 'thin', color: { argb: borderArgb } } : undefined,
      right: c === 4 || c === 5 ? { style: 'thin', color: { argb: borderArgb } } : undefined,
    };
  }

  let cursorAfterTotal = totalRowNum + 1;
  if (voucher.observaciones && voucher.observaciones.trim()) {
    ws.getRow(cursorAfterTotal).height = 8;
    cursorAfterTotal += 1;
    ws.mergeCells(cursorAfterTotal, 1, cursorAfterTotal, 5);
    const obsCell = ws.getCell(cursorAfterTotal, 1);
    obsCell.value = `Observaciones: ${voucher.observaciones.trim()}`;
    obsCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: mutedTextArgb } };
    ws.getRow(cursorAfterTotal).height = 18;
    cursorAfterTotal += 1;
  }

  // Blank space before dual signatures
  ws.getRow(cursorAfterTotal).height = 24;
  ws.getRow(cursorAfterTotal + 1).height = 20;
  const sigRowNum = cursorAfterTotal + 2;
  const sigRow = ws.getRow(sigRowNum);
  sigRow.height = 22;

  ws.mergeCells(sigRowNum, 1, sigRowNum, 2);
  const leftSig = sigRow.getCell(1);
  leftSig.value =
    voucher.signerLeftLabel || layout.leftSignatureLabel || 'Recibido Conforme / Pagado';
  leftSig.font = { name: 'Calibri', size: 10, italic: true, color: { argb: textDarkArgb } };
  leftSig.alignment = { horizontal: 'center', vertical: 'middle' };
  sigRow.getCell(1).border = { top: { style: 'thin', color: { argb: textDarkArgb } } };
  sigRow.getCell(2).border = { top: { style: 'thin', color: { argb: textDarkArgb } } };

  ws.mergeCells(sigRowNum, 4, sigRowNum, 5);
  const rightSig = sigRow.getCell(4);
  rightSig.value = resolveRightSignature(voucher, template);
  rightSig.font = { name: 'Calibri', size: 10, italic: true, color: { argb: textDarkArgb } };
  rightSig.alignment = { horizontal: 'center', vertical: 'middle' };
  sigRow.getCell(4).border = { top: { style: 'thin', color: { argb: textDarkArgb } } };
  sigRow.getCell(5).border = { top: { style: 'thin', color: { argb: textDarkArgb } } };

  const out = await wb.xlsx.writeBuffer();
  const buffer = out instanceof ArrayBuffer ? out : new Uint8Array(out).buffer;
  const fileSlug = sanitizeFileSlug(
    `${voucher.receiptNumber ? `${voucher.receiptNumber}-` : ''}recibo-${voucher.proveedor || 'proveedor'}-${voucher.fincasLabel || 'finca'}-${voucher.fecha || ''}`
  );
  triggerExcelDownload(buffer, `${fileSlug}.xlsx`);
}

export async function issueVoucherWithNumber(
  voucher: ReceiptVoucherData,
  template: ReceiptFormatTemplate = BUILT_IN_GOSEN_TEMPLATE
): Promise<{ voucher: ReceiptVoucherData; issuedReceipt: IssuedReceiptRecord | null }> {
  try {
    const res = await api.issueReceipt({
      voucher,
      templateId: template.id,
      templateName: template.name,
    });
    if (res?.receipt) {
      return {
        voucher: {
          ...voucher,
          id: res.receipt.id,
          receiptNumber: res.receipt.receiptNumber,
          issuedAt: res.receipt.createdAt,
        },
        issuedReceipt: res.receipt,
      };
    }
  } catch {
    // Fallback to exporting even if user is offline or read-only
  }
  return { voucher, issuedReceipt: null };
}

export async function issueAndExportReceiptPdf(
  voucher: ReceiptVoucherData,
  template: ReceiptFormatTemplate = BUILT_IN_GOSEN_TEMPLATE
): Promise<IssuedReceiptRecord | null> {
  const { voucher: hydrated, issuedReceipt } = await issueVoucherWithNumber(voucher, template);
  exportReceiptVoucherPdf(hydrated, template);
  return issuedReceipt;
}

export async function issueAndExportReceiptExcel(
  voucher: ReceiptVoucherData,
  template: ReceiptFormatTemplate = BUILT_IN_GOSEN_TEMPLATE
): Promise<IssuedReceiptRecord | null> {
  const { voucher: hydrated, issuedReceipt } = await issueVoucherWithNumber(voucher, template);
  await exportReceiptVoucherExcel(hydrated, template);
  return issuedReceipt;
}
