import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AiGeneratedArtifact } from '../types/agro';
import { triggerExcelDownload } from './excelExport';

function sanitizeFileSlug(raw: string): string {
  return (
    String(raw || 'documento-ia')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'documento-ia'
  );
}

export function exportAiArtifactPdf(artifact: AiGeneratedArtifact): void {
  const isWideTable = Boolean(artifact.table && artifact.table.headers.length >= 6);
  const doc = new jsPDF({
    orientation: isWideTable ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  let y = 16;

  // Forest green header band matching official receipt palette (#0A3D1F)
  doc.setFillColor(10, 61, 31);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(artifact.title || 'Documento Generado por IA', marginX, 11);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  const metaParts = [
    artifact.farmName ? `Finca: ${artifact.farmName}` : 'Alcance: Todas las fincas',
    artifact.subtitle || '',
    `Generado: ${new Date(artifact.createdAt || Date.now()).toLocaleDateString('es-DO')}`,
  ].filter(Boolean);
  doc.text(metaParts.join('  ·  '), marginX, 18);

  y = 32;
  doc.setTextColor(15, 23, 42);

  if (artifact.sections && artifact.sections.length > 0) {
    for (const sec of artifact.sections) {
      if (y > doc.internal.pageSize.getHeight() - 28) {
        doc.addPage();
        y = 16;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(10, 61, 31);
      doc.text(sec.heading || 'Sección', marginX, y);
      y += 5;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.2);
      doc.setTextColor(15, 23, 42);

      if (sec.body) {
        const lines = doc.splitTextToSize(sec.body, pageWidth - marginX * 2);
        doc.text(lines, marginX, y);
        y += lines.length * 4.4 + 2;
      }

      if (sec.bullets && sec.bullets.length > 0) {
        for (const bullet of sec.bullets) {
          if (y > doc.internal.pageSize.getHeight() - 20) {
            doc.addPage();
            y = 16;
          }
          const bLines = doc.splitTextToSize(`• ${bullet}`, pageWidth - marginX * 2 - 3);
          doc.text(bLines, marginX + 2, y);
          y += bLines.length * 4.3 + 1;
        }
      }
      y += 3;
    }
  } else if (artifact.markdownBody) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const lines = doc.splitTextToSize(artifact.markdownBody, pageWidth - marginX * 2);
    doc.text(lines, marginX, y);
    y += lines.length * 4.5 + 4;
  }

  if (artifact.table && artifact.table.headers.length > 0 && artifact.table.rows.length > 0) {
    if (y > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      y = 16;
    }
    autoTable(doc, {
      startY: y + 2,
      head: [artifact.table.headers],
      body: artifact.table.rows.map((row) => row.map((c) => String(c ?? ''))),
      theme: 'grid',
      styles: {
        fontSize: 8.2,
        cellPadding: 2.2,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [10, 61, 31],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [241, 243, 245],
      },
      margin: { left: marginX, right: marginX },
    });
  }

  const filename = `${sanitizeFileSlug(artifact.title)}.pdf`;
  doc.save(filename);
}

export async function exportAiArtifactExcel(artifact: AiGeneratedArtifact): Promise<void> {
  const colCount = Math.max(
    4,
    artifact.table && artifact.table.headers.length > 0 ? artifact.table.headers.length : 4
  );
  const orientation: 'portrait' | 'landscape' = colCount >= 5 ? 'landscape' : 'portrait';

  const wb = new ExcelJS.Workbook();
  wb.creator = 'AgroControl Arroz';
  wb.created = new Date();

  const ws = wb.addWorksheet('Informe IA', {
    pageSetup: {
      paperSize: 1 as ExcelJS.PaperSize, // US Letter 8.5 x 11
      orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.45,
        bottom: 0.45,
        header: 0.2,
        footer: 0.2,
      },
    },
  });

  // Title Row (#0A3D1F)
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = (artifact.title || 'INFORME GENERADO POR IA').toUpperCase();
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0A3D1F' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 24;

  // Subtitle Row (italic)
  ws.mergeCells(2, 1, 2, colCount);
  const subCell = ws.getCell(2, 1);
  subCell.value = [
    artifact.farmName ? `Finca: ${artifact.farmName}` : 'Todas las fincas',
    artifact.subtitle || 'Valores en Pesos Dominicanos (RD$)',
    new Date(artifact.createdAt || Date.now()).toLocaleDateString('es-DO'),
  ]
    .filter(Boolean)
    .join(' / ');
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 18;

  let curRow = 4;

  if (artifact.sections && artifact.sections.length > 0) {
    for (const sec of artifact.sections) {
      ws.mergeCells(curRow, 1, curRow, colCount);
      const secHead = ws.getCell(curRow, 1);
      secHead.value = sec.heading || 'Sección';
      secHead.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0A3D1F' } };
      secHead.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F3F5' } };
      secHead.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
      ws.getRow(curRow).height = 20;
      curRow += 1;

      if (sec.body) {
        ws.mergeCells(curRow, 1, curRow, colCount);
        const bodyCell = ws.getCell(curRow, 1);
        bodyCell.value = sec.body;
        bodyCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        bodyCell.alignment = { wrapText: true, vertical: 'middle' };
        ws.getRow(curRow).height = Math.max(20, Math.ceil(sec.body.length / 85) * 15);
        curRow += 1;
      }

      for (const b of sec.bullets || []) {
        ws.mergeCells(curRow, 1, curRow, colCount);
        const bCell = ws.getCell(curRow, 1);
        bCell.value = `• ${b}`;
        bCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
        bCell.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
        ws.getRow(curRow).height = Math.max(18, Math.ceil(b.length / 85) * 14);
        curRow += 1;
      }
      curRow += 1;
    }
  } else if (artifact.markdownBody) {
    ws.mergeCells(curRow, 1, curRow, colCount);
    const mdCell = ws.getCell(curRow, 1);
    mdCell.value = artifact.markdownBody;
    mdCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
    mdCell.alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(curRow).height = Math.max(40, Math.ceil(artifact.markdownBody.length / 85) * 14);
    curRow += 2;
  }

  if (artifact.table && artifact.table.headers.length > 0) {
    const hRow = ws.getRow(curRow);
    hRow.height = 23;
    artifact.table.headers.forEach((h, idx) => {
      const c = hRow.getCell(idx + 1);
      c.value = h;
      c.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A3D1F' } };
      c.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      c.border = {
        top: { style: 'thin', color: { argb: 'FF0A3D1F' } },
        bottom: { style: 'thin', color: { argb: 'FF0A3D1F' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
    curRow += 1;

    artifact.table.rows.forEach((rowVals, rIdx) => {
      const r = ws.getRow(curRow);
      r.height = 20;
      const isTotalLike = String(rowVals[0] || '').toLowerCase().includes('total');
      rowVals.forEach((v, cIdx) => {
        const c = r.getCell(cIdx + 1);
        const numCandidate = typeof v === 'number' ? v : Number.NaN;
        c.value = Number.isFinite(numCandidate) ? numCandidate : String(v ?? '');
        c.font = {
          name: 'Calibri',
          size: 10,
          bold: isTotalLike,
          color: { argb: 'FF0F172A' },
        };
        if (isTotalLike) {
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCF0DF' } };
        } else if (rIdx % 2 === 1) {
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        }
        c.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: isTotalLike ? 'double' : 'thin', color: { argb: isTotalLike ? 'FF0A3D1F' : 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });
      curRow += 1;
    });
  }

  for (let i = 1; i <= colCount; i += 1) {
    ws.getColumn(i).width = i === 1 ? 26 : 22;
  }

  const out = await wb.xlsx.writeBuffer();
  const buffer = out instanceof ArrayBuffer ? out : new Uint8Array(out).buffer;
  triggerExcelDownload(buffer, `${sanitizeFileSlug(artifact.title)}.xlsx`);
}

export function exportAiArtifactCsv(artifact: AiGeneratedArtifact): boolean {
  if (!artifact.table || artifact.table.headers.length === 0) return false;
  const escapeCell = (val: string | number) => {
    const s = String(val ?? '');
    if (/[",;\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    artifact.table.headers.map(escapeCell).join(','),
    ...artifact.table.rows.map((r) => r.map(escapeCell).join(',')),
  ];
  const csvContent = `\uFEFF${lines.join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeFileSlug(artifact.title)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export function formatAiArtifactPlainText(artifact: AiGeneratedArtifact): string {
  const parts: string[] = [artifact.title];
  if (artifact.subtitle) parts.push(artifact.subtitle);
  if (artifact.sections && artifact.sections.length > 0) {
    for (const sec of artifact.sections) {
      parts.push(`\n${sec.heading}`);
      if (sec.body) parts.push(sec.body);
      for (const b of sec.bullets || []) {
        parts.push(`- ${b}`);
      }
    }
  } else if (artifact.markdownBody) {
    parts.push(`\n${artifact.markdownBody}`);
  }
  if (artifact.table && artifact.table.headers.length > 0) {
    parts.push(`\n${artifact.table.headers.join(' | ')}`);
    for (const row of artifact.table.rows) {
      parts.push(row.map((c) => String(c ?? '')).join(' | '));
    }
  }
  return parts.join('\n');
}

