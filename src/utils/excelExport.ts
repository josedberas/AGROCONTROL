import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type {
  AgroDataset,
  DashboardFilters,
} from '../types/agro.ts';
import { EXPENSE_CATEGORIES } from '../types/agro.ts';
import {
  DEFAULT_FINANCING_CONFIG,
  calculateCropAgeDays,
  computeDashboardMetrics,
  getFarmDisplayName,
  resolveExpenseFinancingInterest,
} from './agroCalculations.ts';

export const FIXED_LOCAL_BACKUP_FILENAME = 'backup finca.xlsx';

export interface ExcelExportOptions {
  scopeFarmId: string; // 'all' or specific farm id
  includeResumenGeneral: boolean;
  includePerFarmSheets: boolean;
  includeFincas: boolean;
  includeVariedades?: boolean;
  includeGastos: boolean;
  includeAplicaciones: boolean;
  includeGasoil: boolean;
  includeProduccion: boolean;
  includeLiquidacion: boolean;
  includeRecoverySheet?: boolean;
  fixedFileName?: string;
}

export const DEFAULT_EXCEL_OPTIONS: ExcelExportOptions = {
  scopeFarmId: 'all',
  includeResumenGeneral: true,
  includePerFarmSheets: true,
  includeFincas: true,
  includeVariedades: true,
  includeGastos: true,
  includeAplicaciones: true,
  includeGasoil: true,
  includeProduccion: true,
  includeLiquidacion: true,
  includeRecoverySheet: true,
};

const CURRENCY_FMT = '"RD$"#,##0.00;-"RD$"#,##0.00;"RD$"0.00';
const NUMBER_FMT = '#,##0.00';
const PERCENT_FMT = '0.00%';
const INT_FMT = '#,##0';

type CellInput = ExcelJS.CellValue;

function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = raw
    .replace(/[*?:\\/\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let candidate = (cleaned || 'Hoja').slice(0, 31);
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function classifyExpenseFinancialBase(
  categoria: string
): 'Efectivo' | 'Productos' | 'Financiamiento' {
  const norm = String(categoria || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (norm === 'financiamiento' || norm.includes('financ')) {
    return 'Financiamiento';
  }
  if (
    norm === 'agroquimicos' ||
    norm === 'fertilizantes' ||
    norm === 'semillas' ||
    norm.includes('agroquim') ||
    norm.includes('fertil') ||
    norm.includes('semill')
  ) {
    return 'Productos';
  }
  return 'Efectivo';
}

function isFormulaValue(val: CellInput): val is ExcelJS.CellFormulaValue {
  return Boolean(val && typeof val === 'object' && 'formula' in val);
}

function approxEq(a: number, b: number, tol = 0.02): boolean {
  return Math.abs((Number(a) || 0) - (Number(b) || 0)) <= tol;
}

function quoteSheet(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function applyLetterPrintSetup(
  ws: ExcelJS.Worksheet,
  orientation: 'landscape' | 'portrait' = 'landscape',
  fitToHeight = 0
) {
  ws.pageSetup = {
    paperSize: 1 as ExcelJS.PaperSize, // US Letter 8.5 x 11
    orientation,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight,
    horizontalCentered: true,
    verticalCentered: false,
    margins: {
      left: 0.35,
      right: 0.35,
      top: 0.45,
      bottom: 0.45,
      header: 0.2,
      footer: 0.2,
    },
  };
}

function styleBanner(
  ws: ExcelJS.Worksheet,
  title: string,
  subtitle: string,
  colCount: number
) {
  ws.mergeCells(1, 1, 1, Math.max(1, colCount));
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = {
    name: 'Calibri',
    size: 13,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0A3D1F' },
  };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, Math.max(1, colCount));
  const subCell = ws.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: 'FF475569' },
  };
  subCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1F3F5' },
  };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 20;
}

function applyNumFormat(
  cell: ExcelJS.Cell,
  colIdx: number,
  currencyCols: number[],
  numberCols: number[],
  percentCols: number[],
  intCols: number[] = []
) {
  if (currencyCols.includes(colIdx)) {
    cell.numFmt = CURRENCY_FMT;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  } else if (percentCols.includes(colIdx)) {
    cell.numFmt = PERCENT_FMT;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  } else if (intCols.includes(colIdx)) {
    cell.numFmt = INT_FMT;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  } else if (numberCols.includes(colIdx)) {
    cell.numFmt = NUMBER_FMT;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  } else {
    cell.alignment = { horizontal: 'left', vertical: 'middle' };
  }
}

function addTableSection(
  ws: ExcelJS.Worksheet,
  startRow: number,
  headers: string[],
  rows: CellInput[][],
  currencyCols: number[] = [],
  numberCols: number[] = [],
  totalRow?: CellInput[],
  percentCols: number[] = [],
  intCols: number[] = []
): number {
  const headerRow = ws.getRow(startRow);
  headerRow.height = 24;
  headers.forEach((h, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = h;
    cell.font = {
      name: 'Calibri',
      size: 10.5,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0A3D1F' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal:
        currencyCols.includes(idx) ||
        numberCols.includes(idx) ||
        percentCols.includes(idx) ||
        intCols.includes(idx)
          ? 'right'
          : 'left',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0A3D1F' } },
      bottom: { style: 'thin', color: { argb: 'FF0A3D1F' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });

  let currentRow = startRow + 1;
  if (rows.length === 0) {
    ws.mergeCells(currentRow, 1, currentRow, Math.max(1, headers.length));
    const emptyCell = ws.getCell(currentRow, 1);
    emptyCell.value = 'Sin registros en esta pestaña.';
    emptyCell.font = {
      name: 'Calibri',
      size: 10,
      italic: true,
      color: { argb: 'FF64748B' },
    };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(currentRow).height = 20;
    currentRow += 1;
  } else {
    rows.forEach((r, rowIdx) => {
      const excelRow = ws.getRow(currentRow);
      excelRow.height = 19;
      const zebra = rowIdx % 2 === 1;
      r.forEach((val, colIdx) => {
        const cell = excelRow.getCell(colIdx + 1);
        cell.value = val;
        cell.font = {
          name: 'Calibri',
          size: 10,
          color: { argb: 'FF1E293B' },
        };
        if (zebra) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF8FAF4' },
          };
        }
        const isNumericOrFormula =
          typeof val === 'number' || isFormulaValue(val);
        if (isNumericOrFormula) {
          applyNumFormat(
            cell,
            colIdx,
            currencyCols,
            numberCols,
            percentCols,
            intCols
          );
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
        cell.border = {
          bottom: { style: 'hair', color: { argb: 'FFDCE6D0' } },
          left: { style: 'hair', color: { argb: 'FFE2E8F0' } },
          right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
        };
      });
      currentRow += 1;
    });
  }

  if (totalRow) {
    const tRow = ws.getRow(currentRow);
    tRow.height = 22;
    totalRow.forEach((val, colIdx) => {
      const cell = tRow.getCell(colIdx + 1);
      cell.value = val;
      cell.font = {
        name: 'Calibri',
        size: 10.5,
        bold: true,
        color: { argb: 'FF0F172A' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFDCF0DF' },
      };
      const isNumericOrFormula =
        typeof val === 'number' || isFormulaValue(val);
      if (isNumericOrFormula) {
        applyNumFormat(
          cell,
          colIdx,
          currencyCols,
          numberCols,
          percentCols,
          intCols
        );
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF4E7428' } },
        bottom: { style: 'medium', color: { argb: 'FF4E7428' } },
      };
    });
    currentRow += 1;
  }

  return currentRow;
}

function autoFitColumns(ws: ExcelJS.Worksheet, minWidth = 11, maxWidth = 38) {
  ws.columns.forEach((col) => {
    let best = minWidth;
    col.eachCell?.({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber <= 2) return;
      const raw = cell.value;
      let str = '';
      if (raw === null || raw === undefined) {
        str = '';
      } else if (typeof raw === 'number') {
        str = `RD$ ${raw.toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;
      } else if (isFormulaValue(raw)) {
        const res = raw.result;
        str =
          typeof res === 'number'
            ? `RD$ ${res.toLocaleString('es-DO', { minimumFractionDigits: 2 })}`
            : String(res ?? '');
      } else {
        str = String(raw);
      }
      best = Math.max(best, str.length + 3);
    });
    col.width = Math.min(maxWidth, best);
  });
}

interface ChartSeriesSpec {
  name: string;
  formula: string;
  values: number[];
  fillHex: string;
}

interface BarChartSpec {
  title: string;
  barDir: 'col' | 'bar';
  categoriesFormula: string;
  categories: string[];
  series: ChartSeriesSpec[];
}

function buildOoxmlBarChartXml(spec: BarChartSpec): string {
  const catCount = Math.max(1, spec.categories.length);
  const safeCats =
    spec.categories.length > 0 ? spec.categories : ['Sin datos'];
  const catPts = safeCats
    .map((c, idx) => `<c:pt idx="${idx}"><c:v>${escapeXml(c)}</c:v></c:pt>`)
    .join('');

  const seriesXml = spec.series
    .map((s, idx) => {
      const safeVals =
        s.values.length > 0 ? s.values : Array(safeCats.length).fill(0);
      const valPts = safeVals
        .map(
          (v, vIdx) =>
            `<c:pt idx="${vIdx}"><c:v>${Number.isFinite(v) ? v : 0}</c:v></c:pt>`
        )
        .join('');
      return `<c:ser><c:idx val="${idx}"/><c:order val="${idx}"/><c:tx><c:v>${escapeXml(s.name)}</c:v></c:tx><c:spPr><a:solidFill><a:srgbClr val="${s.fillHex}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/><c:cat><c:strRef><c:f>${escapeXml(spec.categoriesFormula)}</c:f><c:strCache><c:ptCount val="${catCount}"/>${catPts}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>${escapeXml(s.formula)}</c:f><c:numCache><c:formatCode>#,##0</c:formatCode><c:ptCount val="${safeVals.length}"/>${valPts}</c:numCache></c:numRef></c:val></c:ser>`;
    })
    .join('');

  const catAxPos = spec.barDir === 'col' ? 'b' : 'l';
  const valAxPos = spec.barDir === 'col' ? 'l' : 'b';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:date1904 val="0"/>
  <c:lang val="es-DO"/>
  <c:roundedCorners val="0"/>
  <c:chart>
    <c:title>
      <c:tx>
        <c:rich>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:pPr><a:defRPr sz="1150" b="1"><a:solidFill><a:srgbClr val="114C20"/></a:solidFill></a:defRPr></a:pPr>
            <a:r><a:rPr lang="es-DO" sz="1150" b="1"><a:solidFill><a:srgbClr val="114C20"/></a:solidFill></a:rPr><a:t>${escapeXml(spec.title)}</a:t></a:r>
          </a:p>
        </c:rich>
      </c:tx>
      <c:overlay val="0"/>
    </c:title>
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      <c:barChart>
        <c:barDir val="${spec.barDir}"/>
        <c:grouping val="clustered"/>
        <c:varyColors val="0"/>
        ${seriesXml}
        <c:gapWidth val="120"/>
        <c:axId val="1001"/>
        <c:axId val="1002"/>
      </c:barChart>
      <c:catAx>
        <c:axId val="1001"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="${catAxPos}"/>
        <c:numFmt formatCode="General" sourceLinked="1"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:crossAx val="1002"/>
        <c:crosses val="autoZero"/>
        <c:auto val="1"/>
        <c:lblAlgn val="ctr"/>
        <c:lblOffset val="100"/>
      </c:catAx>
      <c:valAx>
        <c:axId val="1002"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="${valAxPos}"/>
        <c:majorGridlines/>
        <c:numFmt formatCode="#,##0" sourceLinked="0"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:crossAx val="1001"/>
        <c:crosses val="autoZero"/>
        <c:crossBetween val="between"/>
      </c:valAx>
    </c:plotArea>
    <c:legend>
      <c:legendPos val="b"/>
      <c:overlay val="0"/>
    </c:legend>
    <c:plotVisOnly val="1"/>
    <c:dispBlanksAs val="gap"/>
  </c:chart>
  <c:spPr>
    <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>
    <a:ln w="9525"><a:solidFill><a:srgbClr val="C6D4B0"/></a:solidFill></a:ln>
  </c:spPr>
</c:chartSpace>`;
}

interface ResumenChartAnchor {
  spec: BarChartSpec;
  fromCol: number;
  fromRow: number;
  toCol: number;
  toRow: number;
  chartTitle: string;
}

async function injectResumenCharts(
  rawBuffer: ArrayBuffer,
  sheetIndex1Based: number,
  anchors: ResumenChartAnchor[]
): Promise<ArrayBuffer> {
  if (anchors.length === 0) return rawBuffer;
  const zip = await JSZip.loadAsync(rawBuffer);

  const sheetXmlPath = `xl/worksheets/sheet${sheetIndex1Based}.xml`;
  const sheetXml = await zip.file(sheetXmlPath)?.async('string');
  if (!sheetXml) return rawBuffer;

  const drawingPath = 'xl/drawings/drawing1.xml';
  const drawingRelsPath = 'xl/drawings/_rels/drawing1.xml.rels';
  const sheetRelsPath = `xl/worksheets/_rels/sheet${sheetIndex1Based}.xml.rels`;

  const drawingRelsEntries: string[] = [];
  const anchorXmlEntries: string[] = [];
  const contentTypeOverrides: string[] = [
    '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>',
  ];

  anchors.forEach((anchor, idx) => {
    const chartNum = idx + 1;
    const rId = `rId${chartNum}`;
    const chartFile = `xl/charts/chart${chartNum}.xml`;
    zip.file(chartFile, buildOoxmlBarChartXml(anchor.spec));
    contentTypeOverrides.push(
      `<Override PartName="/${chartFile}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`
    );
    drawingRelsEntries.push(
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${chartNum}.xml"/>`
    );
    anchorXmlEntries.push(`<xdr:twoCellAnchor>
      <xdr:from><xdr:col>${anchor.fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${anchor.fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
      <xdr:to><xdr:col>${anchor.toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${anchor.toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
      <xdr:graphicFrame macro="">
        <xdr:nvGraphicFramePr>
          <xdr:cNvPr id="${chartNum + 1}" name="${escapeXml(anchor.chartTitle)}"/>
          <xdr:cNvGraphicFramePr/>
        </xdr:nvGraphicFramePr>
        <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
        <a:graphic>
          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
            <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${rId}"/>
          </a:graphicData>
        </a:graphic>
      </xdr:graphicFrame>
      <xdr:clientData/>
    </xdr:twoCellAnchor>`);
  });

  const drawingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  ${anchorXmlEntries.join('\n  ')}
</xdr:wsDr>`;

  const drawingRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${drawingRelsEntries.join('\n  ')}
</Relationships>`;

  zip.file(drawingPath, drawingXml);
  zip.file(drawingRelsPath, drawingRelsXml);

  // Add or merge sheet1.xml.rels cleanly
  let existingSheetRels = await zip.file(sheetRelsPath)?.async('string');
  const drawingRelId = 'rIdDrawing1';
  const drawingRelTag = `<Relationship Id="${drawingRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>`;
  if (existingSheetRels) {
    if (!existingSheetRels.includes('../drawings/drawing1.xml')) {
      existingSheetRels = existingSheetRels.replace(
        '</Relationships>',
        `${drawingRelTag}</Relationships>`
      );
      zip.file(sheetRelsPath, existingSheetRels);
    }
  } else {
    zip.file(
      sheetRelsPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drawingRelTag}</Relationships>`
    );
  }

  // Insert <drawing r:id="..."/> in exact ECMA-376 CT_Worksheet position
  // (after pageMargins/pageSetup/headerFooter/ignoredErrors and before legacyDrawing/tableParts/extLst/</worksheet>)
  let updatedSheetXml = sheetXml;
  if (!updatedSheetXml.includes('<drawing ')) {
    const drawingTag = `<drawing r:id="${drawingRelId}"/>`;
    const beforeTag = ['<legacyDrawing', '<tableParts', '<extLst', '</worksheet>'].find(
      (tag) => updatedSheetXml.includes(tag)
    );
    if (beforeTag) {
      updatedSheetXml = updatedSheetXml.replace(beforeTag, `${drawingTag}${beforeTag}`);
    }
    zip.file(sheetXmlPath, updatedSheetXml);
  }

  // Update [Content_Types].xml
  const ctPath = '[Content_Types].xml';
  let ctXml = await zip.file(ctPath)?.async('string');
  if (ctXml) {
    const toAppend = contentTypeOverrides
      .filter((ov) => {
        const m = ov.match(/PartName="([^"]+)"/);
        return m ? !ctXml!.includes(m[1]) : true;
      })
      .join('');
    if (toAppend) {
      ctXml = ctXml.replace('</Types>', `${toAppend}</Types>`);
      zip.file(ctPath, ctXml);
    }
  }

  const outUint8 = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });
  const copy = new Uint8Array(outUint8.byteLength);
  copy.set(outUint8);
  return copy.buffer;
}

export function buildUniqueExcelBackupFileName(
  scopeLabel: string | null,
  date = new Date()
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mi = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  const scopePart = scopeLabel
    ? `_${scopeLabel.replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '')}`
    : '';
  return `Finca_Arrocera_${yyyy}_Respaldo${scopePart}_${yyyy}-${mm}-${dd}_${hh}-${mi}-${ss}.xlsx`;
}

export async function generateAgroExcelWorkbook(
  dataset: AgroDataset,
  options: ExcelExportOptions = DEFAULT_EXCEL_OPTIONS,
  timestamp = new Date()
): Promise<{ buffer: ArrayBuffer; fileName: string; sheetNames: string[] }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Control Integral de Finca Arrocera';
  wb.created = timestamp;
  wb.calcProperties.fullCalcOnLoad = true;

  const usedNames = new Set<string>();
  const exportedSheets: string[] = [];
  const todayStr = timestamp.toISOString().slice(0, 10);
  const generatedLabel = `Respaldo generado el ${timestamp.toLocaleString('es-DO')}`;

  const scopedFarms =
    options.scopeFarmId && options.scopeFarmId !== 'all'
      ? dataset.farms.filter((f) => f.id === options.scopeFarmId)
      : dataset.farms;

  const farmFilterMatches = (fincaId: string) =>
    options.scopeFarmId === 'all' || fincaId === options.scopeFarmId;

  const scopedExpenses = dataset.expenses.filter((e) =>
    farmFilterMatches(e.fincaId)
  );
  const scopedApps = dataset.applications.filter((a) =>
    farmFilterMatches(a.fincaId)
  );
  const scopedGasoil = dataset.gasoil.filter((g) =>
    farmFilterMatches(g.fincaId)
  );
  const scopedProd = dataset.production.filter((p) =>
    farmFilterMatches(p.fincaId)
  );
  const scopedSettlement = dataset.settlementItems.filter((s) =>
    farmFilterMatches(s.fincaId)
  );
  const varietiesList = Array.isArray(dataset.varietiesCatalog)
    ? dataset.varietiesCatalog
    : [];

  // Map consistent display name per farm ID so SUMIF/SUMIFS across sheets always resolves 100%
  const farmLabelById = new Map<string, string>();
  dataset.farms.forEach((f, idx) => {
    farmLabelById.set(f.id, getFarmDisplayName(f, idx));
  });
  const resolveFarmName = (fincaId: string, fallbackName?: string) =>
    farmLabelById.get(fincaId) || (fallbackName || '').trim() || 'Sin nombre';

  // Reserve/resolve exact sheet names ahead of time so formulas across sheets never mismatch
  const resumenName = options.includeResumenGeneral
    ? sanitizeSheetName('Resumen', usedNames)
    : null;
  const gastosName = options.includeGastos
    ? sanitizeSheetName('Gastos', usedNames)
    : null;
  const appsName = options.includeAplicaciones
    ? sanitizeSheetName('Aplicaciones', usedNames)
    : null;
  const gasoilName = options.includeGasoil
    ? sanitizeSheetName('Gasoil', usedNames)
    : null;
  const prodName = options.includeProduccion
    ? sanitizeSheetName('Producción', usedNames)
    : null;
  const liqName = options.includeLiquidacion
    ? sanitizeSheetName('Liquidación', usedNames)
    : null;
  const fincasName = options.includeFincas
    ? sanitizeSheetName('Fincas y Parcelas', usedNames)
    : null;
  const varietiesName =
    options.includeVariedades !== false
      ? sanitizeSheetName('Variedades', usedNames)
      : null;

  const baseFilter: DashboardFilters = {
    fincaId: 'all',
    etapa: 'all',
    variedad: 'all',
    campo: 'all',
    fechaInicio: '',
    fechaFin: '',
  };

  // Precompute data ranges on Gastos, Producción, Liquidación so Resumen formulas point accurately
  const gastosStartRow = 5;
  const gastosEndRow =
    scopedExpenses.length > 0 ? gastosStartRow + scopedExpenses.length - 1 : 5;
  const prodStartRow = 5;
  const prodEndRow =
    scopedProd.length > 0 ? prodStartRow + scopedProd.length - 1 : 5;
  const liqSummaryStartRow = 5;
  const liqSummaryEndRow =
    scopedFarms.length > 0 ? liqSummaryStartRow + scopedFarms.length - 1 : 5;

  const liqDetailStartRow =
    4 + 1 + Math.max(1, scopedFarms.length) + 1 + 2 + 1 + 1; // matches Liquidación table layout below
  const liqDetailEndRow =
    scopedSettlement.length > 0
      ? liqDetailStartRow + scopedSettlement.length - 1
      : liqDetailStartRow;

  // Pre-compute category totals for Resumen table + chart
  const allCategoryNames = Array.from(
    new Set([
      ...EXPENSE_CATEGORIES,
      ...scopedExpenses.map((e) => e.categoria).filter(Boolean),
    ])
  );
  const categoryTotalsMap = new Map<string, number>();
  for (const exp of scopedExpenses) {
    const key = exp.categoria || 'Otros gastos';
    categoryTotalsMap.set(
      key,
      (categoryTotalsMap.get(key) || 0) + (Number(exp.importe) || 0)
    );
  }

  let resumenChartsMeta: {
    sheetIdx: number;
    anchors: ResumenChartAnchor[];
  } | null = null;

  // =====================================================================
  // 1. HOJA: Resumen (con fórmulas en vivo, cálculo 1.5% y gráficos)
  // =====================================================================
  if (resumenName) {
    exportedSheets.push(resumenName);
    const ws = wb.addWorksheet(resumenName, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    const sheetIdx = wb.worksheets.length;

    const headers = [
      'Finca',
      'Encargado',
      'Área (Tareas)',
      'Etapa',
      'Variedades',
      'Inversión Total (RD$)',
      'Efectivo + Productos (RD$)',
      'Interés Módulo (RD$)',
      'Financiamiento Total (RD$)',
      'Dinero Recuperado (RD$)',
      'Ingreso Bruto (RD$)',
      'Beneficio Bruto (RD$)',
      'Neto a Pagar Encargado (RD$)',
      'Beneficio Neto (RD$)',
      'Costo / Tarea (RD$)',
    ];

    styleBanner(
      ws,
      'CONTROL INTEGRAL DE FINCA ARROCERA — RESUMEN EJECUTIVO',
      `${generatedLabel} · ${
        options.scopeFarmId === 'all'
          ? 'Todas las fincas consolidadas'
          : `Finca: ${resolveFarmName(scopedFarms[0]?.id || '', scopedFarms[0]?.nombre)}`
      }`,
      headers.length
    );

    const farmStartRow = 5;
    const farmEndRow =
      scopedFarms.length > 0 ? farmStartRow + scopedFarms.length - 1 : 5;
    const farmTotalRow =
      scopedFarms.length > 0 ? farmEndRow + 1 : farmStartRow + 1;

    // Calculate row coordinates for Table 2 (Financiamiento 1.5%) right after Table 1
    const finTitleRow = farmTotalRow + 2;
    const finHeaderRow = finTitleRow + 1;
    const finCashRow = finHeaderRow + 1;
    const finProdRow = finCashRow + 1;
    const finBaseRow = finProdRow + 1;
    const finRateRow = finBaseRow + 1;
    const finCalcRow = finRateRow + 1;
    const finRegRow = finCalcRow + 1;
    const finDiffRow = finRegRow + 1;

    const gastosRef = gastosName ? quoteSheet(gastosName) : null;
    const prodRef = prodName ? quoteSheet(prodName) : null;
    const liqRef = liqName ? quoteSheet(liqName) : null;

    const chartFarmLabels: string[] = [];
    const chartFarmInv: number[] = [];
    const chartFarmIng: number[] = [];
    const chartFarmNet: number[] = [];

    const farmRows: CellInput[][] = scopedFarms.map((farm, idx) => {
      const r = farmStartRow + idx;
      const farmLabel = resolveFarmName(farm.id, farm.nombre);
      const m = computeDashboardMetrics(dataset, {
        ...baseFilter,
        fincaId: farm.id,
      });

      const farmExpenses = scopedExpenses.filter((e) => e.fincaId === farm.id);
      const farmEfectivo = farmExpenses
        .filter((e) => classifyExpenseFinancialBase(e.categoria) === 'Efectivo')
        .reduce((s, e) => s + (Number(e.importe) || 0), 0);
      const farmProductos = farmExpenses
        .filter(
          (e) => classifyExpenseFinancialBase(e.categoria) === 'Productos'
        )
        .reduce((s, e) => s + (Number(e.importe) || 0), 0);
      const farmBase15 = farmEfectivo + farmProductos;
      const farmCalcInt = m.financiamientoCalculadoTotal;

      chartFarmLabels.push(farmLabel);
      chartFarmInv.push(m.inversionTotal);
      chartFarmIng.push(m.ingresoBruto);
      chartFarmNet.push(m.beneficioNeto);

      const invCell: CellInput = m.inversionTotal;

      const baseCell: CellInput = gastosRef
        ? {
            formula: `SUMIFS(${gastosRef}!$N$${gastosStartRow}:$N$${gastosEndRow},${gastosRef}!$B$${gastosStartRow}:$B$${gastosEndRow},A${r},${gastosRef}!$G$${gastosStartRow}:$G$${gastosEndRow},"Efectivo")+SUMIFS(${gastosRef}!$N$${gastosStartRow}:$N$${gastosEndRow},${gastosRef}!$B$${gastosStartRow}:$B$${gastosEndRow},A${r},${gastosRef}!$G$${gastosStartRow}:$G$${gastosEndRow},"Productos")`,
            result: farmBase15,
          }
        : farmBase15;

      const ref15Cell: CellInput = farmCalcInt;

      const finRegCell: CellInput = m.financiamientoTotal;

      const recupCell: CellInput = prodRef
        ? {
            formula: `SUMIF(${prodRef}!$B$${prodStartRow}:$B$${prodEndRow},A${r},${prodRef}!$L$${prodStartRow}:$L$${prodEndRow})`,
            result: m.dineroRecuperado,
          }
        : m.dineroRecuperado;

      const ingresoCell: CellInput = prodRef
        ? {
            formula: `SUMIF(${prodRef}!$B$${prodStartRow}:$B$${prodEndRow},A${r},${prodRef}!$J$${prodStartRow}:$J$${prodEndRow})`,
            result: m.ingresoBruto,
          }
        : m.ingresoBruto;

      const benefBrutoCell: CellInput = {
        formula: `K${r}-G${r}`,
        result: m.beneficioBruto,
      };

      const netoEncCell: CellInput = liqRef
        ? {
            formula: `SUMIF(${liqRef}!$A$${liqSummaryStartRow}:$A$${liqSummaryEndRow},A${r},${liqRef}!$K$${liqSummaryStartRow}:$K$${liqSummaryEndRow})`,
            result: m.liquidacion.netoAPagar,
          }
        : m.liquidacion.netoAPagar;

      const benefNetoCell: CellInput = liqRef
        ? {
            formula: `K${r}-F${r}-SUMIF(${liqRef}!$A$${liqSummaryStartRow}:$A$${liqSummaryEndRow},A${r},${liqRef}!$E$${liqSummaryStartRow}:$E$${liqSummaryEndRow})`,
            result: m.beneficioNeto,
          }
        : m.beneficioNeto;

      const costoTareaCell: CellInput = {
        formula: `IFERROR(F${r}/C${r},0)`,
        result: m.costoPorTarea,
      };

      return [
        farmLabel,
        farm.encargado || '—',
        m.areaSembradaTareas,
        farm.etapaActual || '—',
        farm.variedades.join(', ') || '—',
        invCell,
        baseCell,
        ref15Cell,
        finRegCell,
        recupCell,
        ingresoCell,
        benefBrutoCell,
        netoEncCell,
        benefNetoCell,
        costoTareaCell,
      ];
    });

    const totals = computeDashboardMetrics(dataset, {
      ...baseFilter,
      fincaId: options.scopeFarmId === 'all' ? 'all' : options.scopeFarmId,
    });
    const totalEfectivo = scopedExpenses
      .filter((e) => classifyExpenseFinancialBase(e.categoria) === 'Efectivo')
      .reduce((s, e) => s + (Number(e.importe) || 0), 0);
    const totalProductos = scopedExpenses
      .filter((e) => classifyExpenseFinancialBase(e.categoria) === 'Productos')
      .reduce((s, e) => s + (Number(e.importe) || 0), 0);
    const totalBase15 = totalEfectivo + totalProductos;
    const activeFinCfg = dataset.financingConfig || DEFAULT_FINANCING_CONFIG;
    const totalRateDecimal = (Number(activeFinCfg.defaultRatePct) || 1.5) / 100;
    const totalRef15 = totals.financiamientoCalculadoTotal;
    const totalNetoEnc = scopedFarms.reduce((sum, f) => {
      const fm = computeDashboardMetrics(dataset, {
        ...baseFilter,
        fincaId: f.id,
      });
      return sum + fm.liquidacion.netoAPagar;
    }, 0);

    const hasFarms = scopedFarms.length > 0;
    const sumFormulaOrZero = (col: string, cached: number): CellInput =>
      hasFarms
        ? { formula: `SUM(${col}${farmStartRow}:${col}${farmEndRow})`, result: cached }
        : cached;

    const totalRow: CellInput[] = [
      'TOTAL CONJUNTO',
      `${scopedFarms.length} finca(s)`,
      sumFormulaOrZero('C', totals.areaSembradaTareas),
      '—',
      '—',
      sumFormulaOrZero('F', totals.inversionTotal),
      sumFormulaOrZero('G', totalBase15),
      sumFormulaOrZero('H', totalRef15),
      sumFormulaOrZero('I', totals.financiamientoTotal),
      sumFormulaOrZero('J', totals.dineroRecuperado),
      sumFormulaOrZero('K', totals.ingresoBruto),
      sumFormulaOrZero('L', totals.beneficioBruto),
      sumFormulaOrZero('M', totalNetoEnc),
      sumFormulaOrZero('N', totals.beneficioNeto),
      hasFarms
        ? {
            formula: `IFERROR(F${farmTotalRow}/C${farmTotalRow},0)`,
            result: totals.costoPorTarea,
          }
        : totals.costoPorTarea,
    ];

    addTableSection(
      ws,
      4,
      headers,
      farmRows,
      [5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
      [2],
      totalRow
    );

    ws.mergeCells(finTitleRow, 1, finTitleRow, 4);
    const finSectionCell = ws.getCell(finTitleRow, 1);
    finSectionCell.value = `CÁLCULO DE INTERÉS DE FINANCIAMIENTO (${
      activeFinCfg.enabled ? `${activeFinCfg.defaultRatePct}% ACTIVO` : 'MÓDULO DESHABILITADO'
    })`;
    finSectionCell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FF114C20' },
    };

    const finCashFormula: CellInput = gastosRef
      ? {
          formula: `SUMIFS(${gastosRef}!$N$${gastosStartRow}:$N$${gastosEndRow},${gastosRef}!$G$${gastosStartRow}:$G$${gastosEndRow},"Efectivo")`,
          result: totalEfectivo,
        }
      : totalEfectivo;
    const finProdFormula: CellInput = gastosRef
      ? {
          formula: `SUMIFS(${gastosRef}!$N$${gastosStartRow}:$N$${gastosEndRow},${gastosRef}!$G$${gastosStartRow}:$G$${gastosEndRow},"Productos")`,
          result: totalProductos,
        }
      : totalProductos;
    const finRegFormula: CellInput = gastosRef
      ? {
          formula: `SUMIFS(${gastosRef}!$N$${gastosStartRow}:$N$${gastosEndRow},${gastosRef}!$G$${gastosStartRow}:$G$${gastosEndRow},"Financiamiento")`,
          result: totals.financiamientoManualTotal,
        }
      : totals.financiamientoManualTotal;

    const finRows: CellInput[][] = [
      [
        'Total registrado como Efectivo (Operativo directo)',
        finCashFormula,
        'Base operativa',
        'Labores, preparación, agua, renta, cosecha, gasoil, otros',
      ],
      [
        'Total registrado como Productos (Agroquímicos, Fertilizantes, Semillas)',
        finProdFormula,
        'Base operativa',
        'Insumos agrícolas y semillas',
      ],
      [
        'Base Total Operativa (Efectivo + Productos)',
        { formula: `B${finCashRow}+B${finProdRow}`, result: totalBase15 },
        'Suma Efectivo + Productos',
        'Equivalente a Costos Operativos Directos',
      ],
      [
        'Tasa General del Módulo de Financiamiento',
        totalRateDecimal,
        activeFinCfg.enabled ? 'Módulo Habilitado' : 'Módulo Deshabilitado',
        'Incluye excepciones por renglón/partida',
      ],
      [
        'Interés Calculado por Módulo (Con Exenciones y Tasas Manuales)',
        totalRef15,
        activeFinCfg.enabled ? 'Calculado en vivo' : 'Inactivo (0 RD$)',
        'Respeta partidas exentas y tasas personalizadas',
      ],
      [
        'Financiamiento Manual Registrado en Hoja Gastos',
        finRegFormula,
        'Registrado manualmente',
        'Partidas bajo renglón Financiamiento',
      ],
      [
        'Financiamiento Total Consolidado (Módulo + Manual)',
        {
          formula: `B${finCalcRow}+B${finRegRow}`,
          result: totals.financiamientoTotal,
        },
        'Total en Inversión',
        'Incluido en Inversión Total y Beneficio Neto',
      ],
    ];

    const afterFinRow = addTableSection(
      ws,
      finHeaderRow,
      ['Concepto Financiero', 'Valor / Monto', 'Referencia', 'Detalle'],
      finRows,
      [1],
      []
    );
    // Format rate cell (row finRateRow, col 2) as percentage 1.50% and bold Base/Calc rows
    const rateCell = ws.getCell(finRateRow, 2);
    rateCell.numFmt = PERCENT_FMT;
    rateCell.font = {
      name: 'Calibri',
      size: 10.5,
      bold: true,
      color: { argb: 'FF114C20' },
    };
    ws.getRow(finBaseRow).font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: 'FF0F2417' },
    };
    ws.getRow(finCalcRow).font = {
      name: 'Calibri',
      size: 10.5,
      bold: true,
      color: { argb: 'FF114C20' },
    };
    ws.getRow(finCalcRow).eachCell((c) => {
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE3F3DD' },
      };
    });

    // Table 3: Distribución de Gastos por Categoría (alimenta Gráfico 2)
    const catTitleRow = afterFinRow + 2;
    ws.mergeCells(catTitleRow, 1, catTitleRow, 3);
    const catSectionCell = ws.getCell(catTitleRow, 1);
    catSectionCell.value = 'DISTRIBUCIÓN DE GASTOS POR CATEGORÍA (RD$)';
    catSectionCell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FF114C20' },
    };

    const catHeaderRow = catTitleRow + 1;
    const catStartRow = catHeaderRow + 1;
    const catEndRow = catStartRow + allCategoryNames.length - 1;
    const catTotalRow = catEndRow + 1;

    const catChartValues: number[] = [];
    const catRows: CellInput[][] = allCategoryNames.map((catName, idx) => {
      const r = catStartRow + idx;
      const val = categoryTotalsMap.get(catName) || 0;
      catChartValues.push(val);
      const montoCell: CellInput = gastosRef
        ? {
            formula: `SUMIF(${gastosRef}!$F$${gastosStartRow}:$F$${gastosEndRow},A${r},${gastosRef}!$N$${gastosStartRow}:$N$${gastosEndRow})`,
            result: val,
          }
        : val;
      const pctCell: CellInput = {
        formula: `IFERROR(B${r}/$B$${catTotalRow},0)`,
        result: totals.inversionTotal > 0 ? val / totals.inversionTotal : 0,
      };
      return [catName, montoCell, pctCell];
    });

    addTableSection(
      ws,
      catHeaderRow,
      ['Categoría / Renglón', 'Monto Total (RD$)', '% del Total'],
      catRows,
      [1],
      [],
      [
        'TOTAL CATEGORÍAS',
        {
          formula: `SUM(B${catStartRow}:B${catEndRow})`,
          result: totals.inversionTotal,
        },
        { formula: `SUM(C${catStartRow}:C${catEndRow})`, result: totals.inversionTotal > 0 ? 1 : 0 },
      ],
      [2]
    );

    autoFitColumns(ws, 12, 42);
    // Ensure Columns E..N have comfortable widths where charts sit cleanly
    ws.getColumn(1).width = Math.max(ws.getColumn(1).width || 24, 34);
    ws.getColumn(2).width = Math.max(ws.getColumn(2).width || 18, 22);
    ws.getColumn(3).width = Math.max(ws.getColumn(3).width || 16, 18);
    ws.getColumn(4).width = Math.max(ws.getColumn(4).width || 18, 28);

    const resumenRef = quoteSheet(resumenName);
    const chartAnchors: ResumenChartAnchor[] = [];
    if (scopedFarms.length > 0) {
      chartAnchors.push({
        chartTitle: 'Comparativo Financiero por Finca',
        fromCol: 5,
        fromRow: finTitleRow - 1,
        toCol: 14,
        toRow: finTitleRow + 15,
        spec: {
          title: 'Comparativo por Finca: Inversión, Ingreso Bruto y Beneficio Neto (RD$)',
          barDir: 'col',
          categoriesFormula: `${resumenRef}!$A$${farmStartRow}:$A$${farmEndRow}`,
          categories: chartFarmLabels,
          series: [
            {
              name: 'Inversión Total',
              formula: `${resumenRef}!$F$${farmStartRow}:$F$${farmEndRow}`,
              values: chartFarmInv,
              fillHex: '114C20',
            },
            {
              name: 'Ingreso Bruto',
              formula: `${resumenRef}!$K$${farmStartRow}:$K$${farmEndRow}`,
              values: chartFarmIng,
              fillHex: '33A02C',
            },
            {
              name: 'Beneficio Neto',
              formula: `${resumenRef}!$N$${farmStartRow}:$N$${farmEndRow}`,
              values: chartFarmNet,
              fillHex: 'D97706',
            },
          ],
        },
      });
    }

    if (allCategoryNames.length > 0) {
      const catChartTop = finTitleRow + 17;
      chartAnchors.push({
        chartTitle: 'Distribución de Gastos por Categoría',
        fromCol: 5,
        fromRow: catChartTop,
        toCol: 14,
        toRow: catChartTop + 17,
        spec: {
          title: 'Distribución de Gastos por Categoría (RD$)',
          barDir: 'bar',
          categoriesFormula: `${resumenRef}!$A$${catStartRow}:$A$${catEndRow}`,
          categories: allCategoryNames,
          series: [
            {
              name: 'Monto (RD$)',
              formula: `${resumenRef}!$B$${catStartRow}:$B$${catEndRow}`,
              values: catChartValues,
              fillHex: '234B1E',
            },
          ],
        },
      });
    }

    if (chartAnchors.length > 0) {
      resumenChartsMeta = { sheetIdx, anchors: chartAnchors };
    }
  }

  // =====================================================================
  // 2. HOJA: Gastos
  // =====================================================================
  if (gastosName) {
    exportedSheets.push(gastosName);
    const ws = wb.addWorksheet(gastosName, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    const headers = [
      'Fecha',
      'Finca',
      'Campo',
      'Etapa',
      'Variedad',
      'Renglón / Categoría',
      'Clasificación Financiera',
      'Labor / Actividad',
      'Descripción',
      'Proveedor',
      'Cantidad',
      'Unidad',
      'Precio Unitario (RD$)',
      'Importe Total (RD$)',
      'No. Factura',
      'Origen',
      'Observaciones',
    ];
    styleBanner(
      ws,
      'REGISTRO DE GASTOS E INVERSIONES OPERATIVAS',
      generatedLabel,
      headers.length
    );

    const rows: CellInput[][] = scopedExpenses.map((e, idx) => {
      const r = gastosStartRow + idx;
      const finClass = classifyExpenseFinancialBase(e.categoria);
      const calcTotal = (Number(e.cantidad) || 0) * (Number(e.precioUnitario) || 0);
      const importeCell: CellInput =
        (Number(e.cantidad) || 0) > 0 && approxEq(calcTotal, e.importe)
          ? { formula: `K${r}*M${r}`, result: Number(e.importe) || 0 }
          : Number(e.importe) || 0;

      return [
        e.fecha,
        resolveFarmName(e.fincaId, e.fincaNombre),
        e.campo || '—',
        e.etapa || '—',
        e.variedad || '—',
        e.categoria,
        finClass,
        e.actividad || e.categoria,
        e.descripcion || e.actividad,
        e.proveedor || '—',
        Number(e.cantidad) || 0,
        e.unidad || 'unidad',
        Number(e.precioUnitario) || 0,
        importeCell,
        e.numeroFactura || '—',
        e.sourceMethod,
        e.observaciones || '',
      ];
    });

    const totalImporte = scopedExpenses.reduce(
      (s, e) => s + (Number(e.importe) || 0),
      0
    );
    const totalImporteCell: CellInput =
      scopedExpenses.length > 0
        ? {
            formula: `SUM(N${gastosStartRow}:N${gastosEndRow})`,
            result: totalImporte,
          }
        : 0;

    const afterGastosRow = addTableSection(
      ws,
      4,
      headers,
      rows,
      [12, 13],
      [10],
      [
        'TOTAL GASTOS',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        `${scopedExpenses.length} registros`,
        '',
        '',
        '',
        '',
        totalImporteCell,
        '',
        '',
        '',
      ]
    );

    // Sub-table in Gastos for Base Efectivo / Productos / 1.5% Financing
    const effSum = scopedExpenses
      .filter((e) => classifyExpenseFinancialBase(e.categoria) === 'Efectivo')
      .reduce((s, e) => s + (Number(e.importe) || 0), 0);
    const prodSum = scopedExpenses
      .filter((e) => classifyExpenseFinancialBase(e.categoria) === 'Productos')
      .reduce((s, e) => s + (Number(e.importe) || 0), 0);
    const finSum = scopedExpenses
      .filter(
        (e) => classifyExpenseFinancialBase(e.categoria) === 'Financiamiento'
      )
      .reduce((s, e) => s + (Number(e.importe) || 0), 0);

    const finCfgGastos = dataset.financingConfig || DEFAULT_FINANCING_CONFIG;
    const gastosCalcInt = Math.round(
      scopedExpenses.reduce(
        (s, e) => s + resolveExpenseFinancingInterest(e, finCfgGastos).interestAmount,
        0
      ) * 100
    ) / 100;

    const subHeaderRow = afterGastosRow + 2;
    const rEff = subHeaderRow + 1;
    const rProd = rEff + 1;
    const rBase = rProd + 1;
    const rRate = rBase + 1;

    addTableSection(
      ws,
      subHeaderRow,
      [
        `Desglose de Financiamiento (${finCfgGastos.enabled ? `Tasa base ${finCfgGastos.defaultRatePct}%` : 'Módulo Inactivo'})`,
        'Monto / Tasa',
      ],
      [
        [
          'Efectivo (Operativo directo)',
          {
            formula: `SUMIFS(N${gastosStartRow}:N${gastosEndRow},G${gastosStartRow}:G${gastosEndRow},"Efectivo")`,
            result: effSum,
          },
        ],
        [
          'Productos (Agroquímicos / Fertilizantes / Semillas)',
          {
            formula: `SUMIFS(N${gastosStartRow}:N${gastosEndRow},G${gastosStartRow}:G${gastosEndRow},"Productos")`,
            result: prodSum,
          },
        ],
        [
          'Base Operativa (Efectivo + Productos)',
          { formula: `B${rEff}+B${rProd}`, result: effSum + prodSum },
        ],
        ['Tasa General Configurada', (Number(finCfgGastos.defaultRatePct) || 1.5) / 100],
        [
          'Interés Calculado (Con Exenciones / Reglas)',
          gastosCalcInt,
        ],
        [
          'Financiamiento Manual Registrado',
          {
            formula: `SUMIFS(N${gastosStartRow}:N${gastosEndRow},G${gastosStartRow}:G${gastosEndRow},"Financiamiento")`,
            result: finSum,
          },
        ],
      ],
      [1]
    );
    ws.getCell(rRate, 2).numFmt = PERCENT_FMT;
    autoFitColumns(ws);
  }

  // =====================================================================
  // 3. HOJA: Aplicaciones
  // =====================================================================
  if (appsName) {
    exportedSheets.push(appsName);
    const ws = wb.addWorksheet(appsName, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    const headers = [
      'Fecha',
      'Finca',
      'Campo',
      'Etapa',
      'Producto Comercial',
      'Ingrediente Activo',
      'Categoría',
      'Cantidad',
      'Unidad',
      'Precio Unit. (RD$)',
      'Costo Producto (RD$)',
      'Área Tratada (Ta)',
      'Equipo',
      'Tarifa Serv./Ta (RD$)',
      'Costo Servicio (RD$)',
      'Costo Total (RD$)',
    ];
    styleBanner(
      ws,
      'APLICACIONES DE AGROQUÍMICOS Y FERTILIZANTES',
      generatedLabel,
      headers.length
    );

    const startR = 5;
    const endR = scopedApps.length > 0 ? startR + scopedApps.length - 1 : 5;
    const rows: CellInput[][] = scopedApps.map((a, idx) => {
      const r = startR + idx;
      const prodCalc =
        (Number(a.cantidadProducto) || 0) *
        (Number(a.precioUnitarioProducto) || 0);
      const servCalc =
        (Number(a.areaTratada) || 0) * (Number(a.tarifaServicioPorTarea) || 0);
      const totCalc =
        (Number(a.costoProducto) || 0) + (Number(a.costoServicio) || 0);

      const costoProdCell: CellInput =
        (Number(a.cantidadProducto) || 0) > 0 &&
        approxEq(prodCalc, a.costoProducto)
          ? { formula: `H${r}*J${r}`, result: Number(a.costoProducto) || 0 }
          : Number(a.costoProducto) || 0;

      const costoServCell: CellInput =
        (Number(a.areaTratada) || 0) > 0 && approxEq(servCalc, a.costoServicio)
          ? { formula: `L${r}*N${r}`, result: Number(a.costoServicio) || 0 }
          : Number(a.costoServicio) || 0;

      const costoTotalCell: CellInput = approxEq(totCalc, a.costoTotal)
        ? { formula: `K${r}+O${r}`, result: Number(a.costoTotal) || 0 }
        : Number(a.costoTotal) || 0;

      return [
        a.fecha,
        resolveFarmName(a.fincaId, a.fincaNombre),
        a.campo || '—',
        a.etapa || '—',
        a.productoComercial,
        a.ingredienteActivo || '—',
        a.categoriaProducto,
        Number(a.cantidadProducto) || 0,
        a.unidadProducto,
        Number(a.precioUnitarioProducto) || 0,
        costoProdCell,
        Number(a.areaTratada) || 0,
        a.equipoUtilizado || '—',
        Number(a.tarifaServicioPorTarea) || 0,
        costoServCell,
        costoTotalCell,
      ];
    });

    const sumProd = scopedApps.reduce((s, a) => s + a.costoProducto, 0);
    const sumArea = scopedApps.reduce((s, a) => s + a.areaTratada, 0);
    const sumServ = scopedApps.reduce((s, a) => s + a.costoServicio, 0);
    const sumTot = scopedApps.reduce((s, a) => s + a.costoTotal, 0);

    addTableSection(
      ws,
      4,
      headers,
      rows,
      [9, 10, 13, 14, 15],
      [7, 11],
      [
        'TOTAL APLICACIONES',
        '',
        '',
        '',
        `${scopedApps.length} aplicaciones`,
        '',
        '',
        '',
        '',
        '',
        scopedApps.length > 0
          ? { formula: `SUM(K${startR}:K${endR})`, result: sumProd }
          : 0,
        scopedApps.length > 0
          ? { formula: `SUM(L${startR}:L${endR})`, result: sumArea }
          : 0,
        '',
        '',
        scopedApps.length > 0
          ? { formula: `SUM(O${startR}:O${endR})`, result: sumServ }
          : 0,
        scopedApps.length > 0
          ? { formula: `SUM(P${startR}:P${endR})`, result: sumTot }
          : 0,
      ]
    );
    autoFitColumns(ws);
  }

  // =====================================================================
  // 4. HOJA: Gasoil
  // =====================================================================
  if (gasoilName) {
    exportedSheets.push(gasoilName);
    const ws = wb.addWorksheet(gasoilName, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    const headers = [
      'Fecha',
      'Finca',
      'Campo',
      'Etapa',
      'Equipo',
      'Horómetro Ini.',
      'Horómetro Fin.',
      'Horas Trab.',
      'Galones',
      'Precio/Galón (RD$)',
      'Costo Total (RD$)',
      'Área (Ta)',
      'Consumo (Gal/Hr)',
      'Costo / Tarea (RD$)',
      'Actividad',
      'Descontable Enc.',
    ];
    styleBanner(
      ws,
      'CONTROL DE CONSUMO DE GASOIL / COMBUSTIBLE',
      generatedLabel,
      headers.length
    );

    const startR = 5;
    const endR = scopedGasoil.length > 0 ? startR + scopedGasoil.length - 1 : 5;
    const rows: CellInput[][] = scopedGasoil.map((g, idx) => {
      const r = startR + idx;
      const hrsCalc = Math.max(0, (g.horometroFinal || 0) - (g.horometroInicial || 0));
      const hrsCell: CellInput =
        (g.horometroFinal > 0 || g.horometroInicial > 0) &&
        approxEq(hrsCalc, g.horasTrabajadas)
          ? { formula: `MAX(0,G${r}-F${r})`, result: g.horasTrabajadas }
          : g.horasTrabajadas;

      const costCalc = (g.galonesConsumidos || 0) * (g.precioPorGalon || 0);
      const costCell: CellInput =
        (g.galonesConsumidos || 0) > 0 && approxEq(costCalc, g.costoTotal)
          ? { formula: `I${r}*J${r}`, result: g.costoTotal }
          : g.costoTotal;

      return [
        g.fecha,
        resolveFarmName(g.fincaId, g.fincaNombre),
        g.campo || '—',
        g.etapa || '—',
        g.equipo,
        g.horometroInicial,
        g.horometroFinal,
        hrsCell,
        g.galonesConsumidos,
        g.precioPorGalon,
        costCell,
        g.areaTareas,
        {
          formula: `IFERROR(I${r}/H${r},0)`,
          result:
            g.horasTrabajadas > 0
              ? g.galonesConsumidos / g.horasTrabajadas
              : 0,
        },
        {
          formula: `IFERROR(K${r}/L${r},0)`,
          result: g.areaTareas > 0 ? g.costoTotal / g.areaTareas : 0,
        },
        g.actividad || '—',
        g.descontableEncargado ? 'Sí' : 'No',
      ];
    });

    const sumHrs = scopedGasoil.reduce((s, g) => s + g.horasTrabajadas, 0);
    const sumGal = scopedGasoil.reduce((s, g) => s + g.galonesConsumidos, 0);
    const sumCost = scopedGasoil.reduce((s, g) => s + g.costoTotal, 0);
    const sumArea = scopedGasoil.reduce((s, g) => s + g.areaTareas, 0);

    addTableSection(
      ws,
      4,
      headers,
      rows,
      [9, 10, 13],
      [5, 6, 7, 8, 11, 12],
      [
        'TOTAL GASOIL',
        '',
        '',
        '',
        `${scopedGasoil.length} registros`,
        '',
        '',
        scopedGasoil.length > 0
          ? { formula: `SUM(H${startR}:H${endR})`, result: sumHrs }
          : 0,
        scopedGasoil.length > 0
          ? { formula: `SUM(I${startR}:I${endR})`, result: sumGal }
          : 0,
        '',
        scopedGasoil.length > 0
          ? { formula: `SUM(K${startR}:K${endR})`, result: sumCost }
          : 0,
        scopedGasoil.length > 0
          ? { formula: `SUM(L${startR}:L${endR})`, result: sumArea }
          : 0,
        scopedGasoil.length > 0
          ? {
              formula: `IFERROR(I${endR + 1}/H${endR + 1},0)`,
              result: sumHrs > 0 ? sumGal / sumHrs : 0,
            }
          : 0,
        scopedGasoil.length > 0
          ? {
              formula: `IFERROR(K${endR + 1}/L${endR + 1},0)`,
              result: sumArea > 0 ? sumCost / sumArea : 0,
            }
          : 0,
        '',
        '',
      ]
    );
    autoFitColumns(ws);
  }

  // =====================================================================
  // 5. HOJA: Producción
  // =====================================================================
  if (prodName) {
    exportedSheets.push(prodName);
    const ws = wb.addWorksheet(prodName, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    const headers = [
      'Fecha Cosecha',
      'Finca',
      'Campo',
      'Etapa',
      'Variedad',
      'Área Cosechada (Ta)',
      'Quintales Prod.',
      'Rendimiento (qq/ta)',
      'Precio / Quintal (RD$)',
      'Ingreso Bruto (RD$)',
      'Entregas Factoría (qq)',
      'Monto Recuperado (RD$)',
      'Saldo por Cobrar (RD$)',
      'Cliente / Factoría',
      'No. Conduce',
    ];
    styleBanner(
      ws,
      'PRODUCCIÓN ARROCERA, COSECHA E INGRESOS',
      generatedLabel,
      headers.length
    );

    const rows: CellInput[][] = scopedProd.map((p, idx) => {
      const r = prodStartRow + idx;
      const grossCalc = (p.quintalesProducidos || 0) * (p.precioPorQuintal || 0);
      const ingresoCell: CellInput =
        (p.quintalesProducidos || 0) > 0 && approxEq(grossCalc, p.ingresoBruto, 0.5)
          ? { formula: `G${r}*I${r}`, result: p.ingresoBruto }
          : p.ingresoBruto;

      return [
        p.fechaCosecha,
        resolveFarmName(p.fincaId, p.fincaNombre),
        p.campo || '—',
        p.etapa || '—',
        p.variedad || '—',
        p.areaCosechada,
        p.quintalesProducidos,
        {
          formula: `IFERROR(G${r}/F${r},0)`,
          result:
            p.areaCosechada > 0 ? p.quintalesProducidos / p.areaCosechada : 0,
        },
        p.precioPorQuintal,
        ingresoCell,
        p.entregasFactoria,
        p.montoRecuperado,
        {
          formula: `J${r}-L${r}`,
          result: p.ingresoBruto - p.montoRecuperado,
        },
        p.clienteFactoria || '—',
        p.numeroConduce || '—',
      ];
    });

    const totalArea = scopedProd.reduce((s, p) => s + p.areaCosechada, 0);
    const totalQq = scopedProd.reduce((s, p) => s + p.quintalesProducidos, 0);
    const totalIngreso = scopedProd.reduce((s, p) => s + p.ingresoBruto, 0);
    const totalEntregas = scopedProd.reduce(
      (s, p) => s + p.entregasFactoria,
      0
    );
    const totalRecup = scopedProd.reduce((s, p) => s + p.montoRecuperado, 0);

    addTableSection(
      ws,
      4,
      headers,
      rows,
      [8, 9, 11, 12],
      [5, 6, 7, 10],
      [
        'TOTAL PRODUCCIÓN',
        '',
        '',
        '',
        `${scopedProd.length} registros`,
        scopedProd.length > 0
          ? { formula: `SUM(F${prodStartRow}:F${prodEndRow})`, result: totalArea }
          : 0,
        scopedProd.length > 0
          ? { formula: `SUM(G${prodStartRow}:G${prodEndRow})`, result: totalQq }
          : 0,
        scopedProd.length > 0
          ? {
              formula: `IFERROR(G${prodEndRow + 1}/F${prodEndRow + 1},0)`,
              result: totalArea > 0 ? totalQq / totalArea : 0,
            }
          : 0,
        '',
        scopedProd.length > 0
          ? {
              formula: `SUM(J${prodStartRow}:J${prodEndRow})`,
              result: totalIngreso,
            }
          : 0,
        scopedProd.length > 0
          ? {
              formula: `SUM(K${prodStartRow}:K${prodEndRow})`,
              result: totalEntregas,
            }
          : 0,
        scopedProd.length > 0
          ? {
              formula: `SUM(L${prodStartRow}:L${prodEndRow})`,
              result: totalRecup,
            }
          : 0,
        scopedProd.length > 0
          ? {
              formula: `J${prodEndRow + 1}-L${prodEndRow + 1}`,
              result: totalIngreso - totalRecup,
            }
          : 0,
        '',
        '',
      ]
    );
    autoFitColumns(ws);
  }

  // =====================================================================
  // 6. HOJA: Liquidación
  // =====================================================================
  if (liqName) {
    exportedSheets.push(liqName);
    const ws = wb.addWorksheet(liqName, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    const headers = [
      'Finca',
      'Encargado',
      '% Participación',
      'Ingreso Bruto Finca (RD$)',
      'Ganancia Bruta Enc. (RD$)',
      'Avances / Adelantos (RD$)',
      'Combustible Desc. (RD$)',
      'Insumos Desc. (RD$)',
      'Otros Descuentos (RD$)',
      'Total Descuentos (RD$)',
      'Monto Neto a Pagar (RD$)',
    ];
    styleBanner(
      ws,
      'LIQUIDACIÓN DE ENCARGADOS Y DESCUENTOS',
      generatedLabel,
      headers.length
    );

    const prodRef = prodName ? quoteSheet(prodName) : null;

    const liqRows: CellInput[][] = scopedFarms.map((farm, idx) => {
      const r = liqSummaryStartRow + idx;
      const farmLabel = resolveFarmName(farm.id, farm.nombre);
      const m = computeDashboardMetrics(dataset, {
        ...baseFilter,
        fincaId: farm.id,
      });
      const l = m.liquidacion;

      const ingresoCell: CellInput = prodRef
        ? {
            formula: `SUMIF(${prodRef}!$B$${prodStartRow}:$B$${prodEndRow},A${r},${prodRef}!$J$${prodStartRow}:$J$${prodEndRow})`,
            result: m.ingresoBruto,
          }
        : m.ingresoBruto;

      const hasDetails = scopedSettlement.length > 0;
      const sumDetail = (tipo: string, cached: number): CellInput =>
        hasDetails
          ? {
              formula: `SUMIFS($F$${liqDetailStartRow}:$F$${liqDetailEndRow},$B$${liqDetailStartRow}:$B$${liqDetailEndRow},A${r},$D$${liqDetailStartRow}:$D$${liqDetailEndRow},"${tipo}")`,
              result: cached,
            }
          : cached;

      return [
        farmLabel,
        farm.encargado || '—',
        l.porcentajeEncargado,
        ingresoCell,
        { formula: `IF(D${r}>0,D${r}*(C${r}/100),0)`, result: l.gananciaBrutaEncargado },
        sumDetail('avance', l.avancesCosecha),
        sumDetail('combustible', l.comprasCombustible),
        sumDetail('insumo', l.insumosDescontables),
        sumDetail('otro_descuento', l.otrosDescuentos),
        { formula: `SUM(F${r}:I${r})`, result: l.totalDescuentos },
        { formula: `E${r}-J${r}`, result: l.netoAPagar },
      ];
    });

    const hasLiqFarms = scopedFarms.length > 0;
    const sumColLiq = (colIdx: number, letter: string): CellInput => {
      const cached = scopedFarms.reduce((s, farm) => {
        const fm = computeDashboardMetrics(dataset, {
          ...baseFilter,
          fincaId: farm.id,
        });
        const vals = [
          0,
          0,
          0,
          fm.ingresoBruto,
          fm.liquidacion.gananciaBrutaEncargado,
          fm.liquidacion.avancesCosecha,
          fm.liquidacion.comprasCombustible,
          fm.liquidacion.insumosDescontables,
          fm.liquidacion.otrosDescuentos,
          fm.liquidacion.totalDescuentos,
          fm.liquidacion.netoAPagar,
        ];
        return s + (vals[colIdx] || 0);
      }, 0);
      return hasLiqFarms
        ? {
            formula: `SUM(${letter}${liqSummaryStartRow}:${letter}${liqSummaryEndRow})`,
            result: cached,
          }
        : cached;
    };

    let nextRow = addTableSection(
      ws,
      4,
      headers,
      liqRows,
      [3, 4, 5, 6, 7, 8, 9, 10],
      [2],
      [
        'TOTAL LIQUIDACIÓN',
        '',
        '',
        sumColLiq(3, 'D'),
        sumColLiq(4, 'E'),
        sumColLiq(5, 'F'),
        sumColLiq(6, 'G'),
        sumColLiq(7, 'H'),
        sumColLiq(8, 'I'),
        sumColLiq(9, 'J'),
        sumColLiq(10, 'K'),
      ]
    );

    nextRow += 2;
    const detailHeader = ws.getRow(nextRow);
    detailHeader.getCell(1).value = 'Detalle de Adelantos y Descuentos Registrados';
    detailHeader.getCell(1).font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FF114C20' },
    };
    nextRow += 1;

    const sumDetailTotal = scopedSettlement.reduce((s, i) => s + i.monto, 0);
    addTableSection(
      ws,
      nextRow,
      [
        'Fecha',
        'Finca',
        'Etapa',
        'Tipo',
        'Descripción',
        'Monto (RD$)',
        'Observaciones',
      ],
      scopedSettlement.map((s) => [
        s.fecha,
        resolveFarmName(s.fincaId, s.fincaNombre),
        s.etapa || '—',
        s.tipo,
        s.descripcion,
        s.monto,
        s.observaciones || '',
      ]),
      [5],
      [],
      [
        'TOTAL ÍTEMS',
        '',
        '',
        '',
        `${scopedSettlement.length} movimientos`,
        scopedSettlement.length > 0
          ? {
              formula: `SUM(F${liqDetailStartRow}:F${liqDetailEndRow})`,
              result: sumDetailTotal,
            }
          : 0,
        '',
      ]
    );

    autoFitColumns(ws);
  }

  // =====================================================================
  // 7. HOJA: Fincas y Parcelas
  // =====================================================================
  if (fincasName) {
    exportedSheets.push(fincasName);
    const ws = wb.addWorksheet(fincasName, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    const headers = [
      'Finca',
      'Propietario',
      'Encargado',
      'Teléfono',
      'Dirección',
      'Área Total (Ta)',
      'Etapa Actual',
      'Variedades',
      'Fecha Siembra',
      'Cosecha Estimada',
      '% Encargado',
      'Latitud',
      'Longitud',
      'Parcelas / Campos',
    ];
    styleBanner(
      ws,
      'CATÁLOGO DE FINCAS Y PARCELAS',
      generatedLabel,
      headers.length
    );

    const startR = 5;
    const endR = scopedFarms.length > 0 ? startR + scopedFarms.length - 1 : 5;
    const rows: CellInput[][] = scopedFarms.map((f, idx) => [
      resolveFarmName(f.id, f.nombre),
      f.propietario || '—',
      f.encargado || '—',
      f.telefono || '—',
      f.direccion || '—',
      f.areaTotalTareas,
      f.etapaActual || '—',
      f.variedades.join(', ') || '—',
      f.fechaSiembra || '—',
      f.fechaEstCosecha || '—',
      f.porcentajeEncargado,
      f.latitud !== null && f.latitud !== undefined ? Number(f.latitud) : '—',
      f.longitud !== null && f.longitud !== undefined ? Number(f.longitud) : '—',
      f.campos
        .map((c) => `${c.nombre} (${c.areaTareas} ta, ${c.variedad})`)
        .join(' | ') || '—',
    ]);

    const totalArea = scopedFarms.reduce((s, f) => s + f.areaTotalTareas, 0);
    addTableSection(
      ws,
      4,
      headers,
      rows,
      [],
      [5, 10, 11, 12],
      [
        'TOTAL',
        '',
        '',
        '',
        '',
        scopedFarms.length > 0
          ? { formula: `SUM(F${startR}:F${endR})`, result: totalArea }
          : 0,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        `${scopedFarms.length} fincas`,
      ]
    );
    autoFitColumns(ws);
  }

  // =====================================================================
  // 8. HOJA: Variedades (Ciclos fenológicos)
  // =====================================================================
  if (varietiesName) {
    exportedSheets.push(varietiesName);
    const ws = wb.addWorksheet(varietiesName, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    const headers = ['Variedad', 'Ciclo (Días)', 'Notas / Características'];
    styleBanner(
      ws,
      'CATÁLOGO DE VARIEDADES DE ARROZ Y CICLOS DE COSECHA',
      generatedLabel,
      headers.length
    );

    const rows: CellInput[][] = varietiesList.map((v) => [
      v.nombre,
      v.cicloDias,
      v.notas || '—',
    ]);
    addTableSection(
      ws,
      4,
      headers,
      rows,
      [],
      [],
      ['TOTAL VARIEDADES', varietiesList.length, ''],
      [],
      [1]
    );
    autoFitColumns(ws, 16, 48);
  }

  // =====================================================================
  // 9. Pestañas individuales por finca (si está habilitado)
  // =====================================================================
  if (options.includePerFarmSheets) {
    for (let idx = 0; idx < scopedFarms.length; idx += 1) {
      const farm = scopedFarms[idx];
      const farmTitle = resolveFarmName(farm.id, farm.nombre);
      const sheetName = sanitizeSheetName(`Finca - ${farmTitle}`, usedNames);
      exportedSheets.push(sheetName);
      const ws = wb.addWorksheet(sheetName);
      const m = computeDashboardMetrics(dataset, {
        ...baseFilter,
        fincaId: farm.id,
      });

      styleBanner(
        ws,
        `FINCA AISLADA: ${farmTitle.toUpperCase()}`,
        `Encargado: ${farm.encargado || '—'} · Área: ${m.areaSembradaTareas} tareas · Etapa: ${farm.etapaActual || '—'} · ${generatedLabel}`,
        9
      );

      let nextRow = 4;
      nextRow = addTableSection(
        ws,
        nextRow,
        [
          'Propietario',
          'Encargado',
          'Área (Tareas)',
          'Fecha Siembra',
          'Edad (Días)',
          'Cosecha Est.',
          'Inversión Total',
          'Recuperado',
          'Neto a Pagar Encargado',
        ],
        [
          [
            farm.propietario || '—',
            farm.encargado || '—',
            m.areaSembradaTareas,
            farm.fechaSiembra || '—',
            calculateCropAgeDays(farm.fechaSiembra),
            farm.fechaEstCosecha || '—',
            m.inversionTotal,
            m.dineroRecuperado,
            m.liquidacion.netoAPagar,
          ],
        ],
        [6, 7, 8],
        [2, 4]
      );

      nextRow += 1;
      const farmExpenses = dataset.expenses.filter((e) => e.fincaId === farm.id);
      const expTitleRow = ws.getRow(nextRow);
      expTitleRow.getCell(1).value = 'Gastos Registrados en esta Finca';
      expTitleRow.getCell(1).font = {
        name: 'Calibri',
        size: 11,
        bold: true,
        color: { argb: 'FF114C20' },
      };
      nextRow += 1;

      const fExpStart = nextRow + 1;
      const fExpEnd =
        farmExpenses.length > 0 ? fExpStart + farmExpenses.length - 1 : fExpStart;
      const fExpSum = farmExpenses.reduce((s, e) => s + e.importe, 0);

      nextRow = addTableSection(
        ws,
        nextRow,
        [
          'Fecha',
          'Campo / Parcela',
          'Renglón / Categoría',
          'Descripción',
          'Proveedor',
          'Cantidad',
          'Unidad',
          'Precio Unit.',
          'Importe (RD$)',
        ],
        farmExpenses.map((e, eIdx) => {
          const r = fExpStart + eIdx;
          const calc = (Number(e.cantidad) || 0) * (Number(e.precioUnitario) || 0);
          return [
            e.fecha,
            e.campo || '—',
            e.categoria,
            e.descripcion || e.actividad,
            e.proveedor || '—',
            e.cantidad,
            e.unidad || 'unidad',
            e.precioUnitario,
            e.cantidad > 0 && approxEq(calc, e.importe)
              ? { formula: `F${r}*H${r}`, result: e.importe }
              : e.importe,
          ];
        }),
        [7, 8],
        [5],
        [
          'TOTAL GASTOS FINCA',
          '',
          '',
          `${farmExpenses.length} registros`,
          '',
          '',
          '',
          '',
          farmExpenses.length > 0
            ? { formula: `SUM(I${fExpStart}:I${fExpEnd})`, result: fExpSum }
            : 0,
        ]
      );

      const farmProd = dataset.production.filter((p) => p.fincaId === farm.id);
      nextRow += 1;
      const prodTitleRow = ws.getRow(nextRow);
      prodTitleRow.getCell(1).value = 'Producción y Ventas de esta Finca';
      prodTitleRow.getCell(1).font = {
        name: 'Calibri',
        size: 11,
        bold: true,
        color: { argb: 'FF114C20' },
      };
      nextRow += 1;

      const fProdStart = nextRow + 1;
      const fProdEnd =
        farmProd.length > 0 ? fProdStart + farmProd.length - 1 : fProdStart;
      const fProdArea = farmProd.reduce((s, p) => s + p.areaCosechada, 0);
      const fProdQq = farmProd.reduce((s, p) => s + p.quintalesProducidos, 0);
      const fProdIng = farmProd.reduce((s, p) => s + p.ingresoBruto, 0);
      const fProdRec = farmProd.reduce((s, p) => s + p.montoRecuperado, 0);

      addTableSection(
        ws,
        nextRow,
        [
          'Fecha Cosecha',
          'Campo',
          'Variedad',
          'Área Cosechada',
          'Quintales',
          'Precio / qq',
          'Ingreso Bruto',
          'Monto Recuperado',
          'Cliente / Conduce',
        ],
        farmProd.map((p, pIdx) => {
          const r = fProdStart + pIdx;
          const calc = (p.quintalesProducidos || 0) * (p.precioPorQuintal || 0);
          return [
            p.fechaCosecha,
            p.campo || '—',
            p.variedad || '—',
            p.areaCosechada,
            p.quintalesProducidos,
            p.precioPorQuintal,
            p.quintalesProducidos > 0 && approxEq(calc, p.ingresoBruto, 0.5)
              ? { formula: `E${r}*F${r}`, result: p.ingresoBruto }
              : p.ingresoBruto,
            p.montoRecuperado,
            [p.clienteFactoria, p.numeroConduce].filter(Boolean).join(' · ') ||
              '—',
          ];
        }),
        [5, 6, 7],
        [3, 4],
        [
          'TOTAL PRODUCCIÓN',
          '',
          '',
          farmProd.length > 0
            ? { formula: `SUM(D${fProdStart}:D${fProdEnd})`, result: fProdArea }
            : 0,
          farmProd.length > 0
            ? { formula: `SUM(E${fProdStart}:E${fProdEnd})`, result: fProdQq }
            : 0,
          '',
          farmProd.length > 0
            ? { formula: `SUM(G${fProdStart}:G${fProdEnd})`, result: fProdIng }
            : 0,
          farmProd.length > 0
            ? { formula: `SUM(H${fProdStart}:H${fProdEnd})`, result: fProdRec }
            : 0,
          '',
        ]
      );

      autoFitColumns(ws);
    }
  }

  // =====================================================================
  // 10. Pestaña técnica de recuperación exacta 100% (BD_Respaldo_Exacto)
  // =====================================================================
  if (options.includeRecoverySheet !== false) {
    const name = sanitizeSheetName('BD_Respaldo_Exacto', usedNames);
    exportedSheets.push(name);
    const ws = wb.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });

    const CHUNK_SIZE = 30000;
    const splitJsonChunks = (json: string): string[] => {
      if (!json) return [''];
      const chunks: string[] = [];
      for (let i = 0; i < json.length; i += CHUNK_SIZE) {
        chunks.push(json.slice(i, i + CHUNK_SIZE));
      }
      return chunks;
    };

    const rawEntries: {
      tipo: string;
      id: string;
      fincaId: string;
      fecha: string;
      resumen: string;
      chunks: string[];
    }[] = [
      {
        tipo: 'META',
        id: 'backup-v2',
        fincaId: options.scopeFarmId || 'all',
        fecha: todayStr,
        resumen: 'Metadatos de respaldo completo',
        chunks: splitJsonChunks(
          JSON.stringify({
            version: 2,
            exportedAt: timestamp.toISOString(),
            scopeFarmId: options.scopeFarmId || 'all',
            counts: {
              farms: scopedFarms.length,
              expenses: scopedExpenses.length,
              applications: scopedApps.length,
              gasoil: scopedGasoil.length,
              production: scopedProd.length,
              settlementItems: scopedSettlement.length,
              varietiesCatalog: varietiesList.length,
            },
          })
        ),
      },
      ...scopedFarms.map((f, idx) => ({
        tipo: 'farms',
        id: f.id,
        fincaId: f.id,
        fecha: f.fechaSiembra || todayStr,
        resumen: getFarmDisplayName(f, idx),
        chunks: splitJsonChunks(JSON.stringify(f)),
      })),
      ...scopedExpenses.map((e) => ({
        tipo: 'expenses',
        id: e.id,
        fincaId: e.fincaId,
        fecha: e.fecha,
        resumen: `${e.categoria} - ${e.descripcion || e.actividad}`.slice(0, 60),
        chunks: splitJsonChunks(JSON.stringify(e)),
      })),
      ...scopedApps.map((a) => ({
        tipo: 'applications',
        id: a.id,
        fincaId: a.fincaId,
        fecha: a.fecha,
        resumen: a.productoComercial,
        chunks: splitJsonChunks(JSON.stringify(a)),
      })),
      ...scopedGasoil.map((g) => ({
        tipo: 'gasoil',
        id: g.id,
        fincaId: g.fincaId,
        fecha: g.fecha,
        resumen: `${g.equipo} (${g.galonesConsumidos} gal)`,
        chunks: splitJsonChunks(JSON.stringify(g)),
      })),
      ...scopedProd.map((p) => ({
        tipo: 'production',
        id: p.id,
        fincaId: p.fincaId,
        fecha: p.fechaCosecha,
        resumen: `${p.quintalesProducidos} qq - ${p.variedad || p.fincaNombre}`,
        chunks: splitJsonChunks(JSON.stringify(p)),
      })),
      ...scopedSettlement.map((s) => ({
        tipo: 'settlementItems',
        id: s.id,
        fincaId: s.fincaId,
        fecha: s.fecha,
        resumen: `${s.tipo}: ${s.descripcion}`,
        chunks: splitJsonChunks(JSON.stringify(s)),
      })),
      ...varietiesList.map((v) => ({
        tipo: 'varietiesCatalog',
        id: v.id,
        fincaId: 'all',
        fecha: todayStr,
        resumen: `${v.nombre} (${v.cicloDias} días)`,
        chunks: splitJsonChunks(JSON.stringify(v)),
      })),
    ];

    const maxChunks = Math.max(
      1,
      ...rawEntries.map((entry) => entry.chunks.length)
    );
    const jsonHeaders = Array.from(
      { length: maxChunks },
      (_, idx) => `JSON_Parte_${idx + 1}`
    );
    const headers = [
      'Tipo_Registro',
      'ID',
      'Finca_ID',
      'Fecha',
      'Resumen',
      ...jsonHeaders,
    ];

    styleBanner(
      ws,
      'BD_RESPALDO_EXACTO — NO ALTERAR PARA RECONSTRUCCIÓN 100% EN LA APP',
      `${generatedLabel} · Hoja técnica automática de restauración integral`,
      headers.length
    );

    const rows = rawEntries.map((entry) => [
      entry.tipo,
      entry.id,
      entry.fincaId,
      entry.fecha,
      entry.resumen,
      ...Array.from({ length: maxChunks }, (_, i) => entry.chunks[i] || ''),
    ]);

    addTableSection(ws, 4, headers, rows);

    ws.getColumn(1).width = 18;
    ws.getColumn(2).width = 26;
    ws.getColumn(3).width = 22;
    ws.getColumn(4).width = 14;
    ws.getColumn(5).width = 34;
    for (let c = 6; c <= headers.length; c += 1) {
      ws.getColumn(c).width = 48;
    }
  }

  // Fallback safeguard if user unchecked every box
  if (wb.worksheets.length === 0) {
    const ws = wb.addWorksheet('Resumen');
    exportedSheets.push('Resumen');
    styleBanner(ws, 'RESPALDO EXCEL', generatedLabel, 2);
    addTableSection(ws, 4, ['Fincas', 'Registros'], [
      [scopedFarms.length, scopedExpenses.length],
    ]);
  }

  // Ensure every worksheet is ready to print cleanly on US Letter 8.5x11
  wb.worksheets.forEach((ws) => {
    const colCount = ws.columnCount || 6;
    applyLetterPrintSetup(ws, colCount <= 5 ? 'portrait' : 'landscape', 0);
  });

  const out = await wb.xlsx.writeBuffer();
  let buffer: ArrayBuffer =
    out instanceof ArrayBuffer ? out : new Uint8Array(out).buffer;

  if (resumenChartsMeta) {
    buffer = await injectResumenCharts(
      buffer,
      resumenChartsMeta.sheetIdx,
      resumenChartsMeta.anchors
    );
  }

  const scopeSlug =
    options.scopeFarmId === 'all'
      ? null
      : resolveFarmName(scopedFarms[0]?.id || '', scopedFarms[0]?.nombre);
  const fileName =
    options.fixedFileName?.trim() ||
    buildUniqueExcelBackupFileName(scopeSlug, timestamp);

  return {
    buffer,
    fileName,
    sheetNames: exportedSheets,
  };
}

export function triggerExcelDownload(buffer: ArrayBuffer, fileName: string) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, 5000);
}
