import ExcelJS from 'exceljs';
import {
  AgroDataset,
  ApplicationRecord,
  EXPENSE_CATEGORIES,
  Expense,
  ExpenseCategory,
  Farm,
  FarmPlot,
  GasoilRecord,
  ProductionRecord,
  RecordSourceMethod,
  RiceVariety,
  SettlementItem,
  SettlementItemType,
} from '../types/agro';

export interface ExcelStructureCheck {
  label: string;
  ok: boolean;
  detail: string;
}

export interface ParsedExcelBackup {
  dataset: AgroDataset;
  mode: 'exact' | 'sheets';
  scopeFarmId: string;
  exportedAt: string | null;
  sheetNamesFound: string[];
  structureChecks: ExcelStructureCheck[];
  summary: {
    farms: number;
    expenses: number;
    applications: number;
    gasoil: number;
    production: number;
    settlementItems: number;
    varieties: number;
  };
  warnings: string[];
}

export interface ExcelDuplicateRecordItem {
  entity:
    | 'Finca'
    | 'Gasto'
    | 'Aplicación'
    | 'Gasoil'
    | 'Producción'
    | 'Liquidación'
    | 'Variedad';
  kind: 'internal_excel' | 'matches_existing_db';
  label: string;
  detail: string;
}

export interface ExcelRestoreAnalysis {
  currentCounts: {
    farms: number;
    expenses: number;
    applications: number;
    gasoil: number;
    production: number;
    settlementItems: number;
    varieties: number;
  };
  backupCounts: ParsedExcelBackup['summary'];
  totalCurrentRecords: number;
  totalBackupRecords: number;
  internalDuplicates: ExcelDuplicateRecordItem[];
  existingMatches: ExcelDuplicateRecordItem[];
  willOverwriteExistingData: boolean;
  recordsPotentiallyLostCount: number;
  isPartialFarmScope: boolean;
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined) {
      return cellToString(val.result as ExcelJS.CellValue);
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('').trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
  }
  return String(val).trim();
}

function cleanText(val: ExcelJS.CellValue): string {
  const s = cellToString(val);
  return s === '—' || s === '-' ? '' : s;
}

function cellToNumber(val: ExcelJS.CellValue, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (typeof val === 'object' && 'result' in val && val.result !== undefined) {
    return cellToNumber(val.result as ExcelJS.CellValue, fallback);
  }
  const raw = cellToString(val)
    .replace(/RD\$/gi, '')
    .replace(/[$,\s]/g, '');
  if (!raw || raw === '—') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cellToOptionalCoord(val: ExcelJS.CellValue): number | null {
  const txt = cleanText(val);
  if (!txt) return null;
  const num = cellToNumber(val, Number.NaN);
  return Number.isFinite(num) ? num : null;
}

function normalizeDateString(val: ExcelJS.CellValue): string {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = cleanText(val);
  if (!s) return new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return s;
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifyId(prefix: string, name: string, idx: number): string {
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 28);
  return `${prefix}-${slug || 'item'}-${idx + 1}`;
}

function normalizeExpenseCategory(raw: string): ExpenseCategory {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'Otros gastos';
  const target = normalizeHeader(trimmed);
  const found = EXPENSE_CATEGORIES.find((c) => normalizeHeader(c) === target);
  if (found) return found;
  if (target.includes('agroquim')) return 'Agroquímicos';
  if (target.includes('fertil')) return 'Fertilizantes';
  if (target.includes('aplicac')) return 'Aplicaciones';
  if (target.includes('prepar')) return 'Preparación de terreno';
  if (target.includes('limp')) return 'Limpieza manual';
  if (target === 'agua' || target.includes('riego')) return 'Agua';
  if (target.includes('arrend') || target.includes('alquiler'))
    return 'Arrendamiento';
  if (target.includes('cosecha')) return 'Cosecha';
  if (target.includes('semill')) return 'Semillas';
  if (target.includes('gasoil') || target.includes('combust')) return 'Gasoil';
  if (target.includes('financ')) return 'Financiamiento';
  return trimmed;
}

function normalizeSourceMethod(raw: string): RecordSourceMethod {
  const v = normalizeHeader(raw);
  if (v === 'voz') return 'voz';
  if (v === 'factura') return 'factura';
  return 'manual';
}

function normalizeSettlementType(raw: string): SettlementItemType {
  const v = normalizeHeader(raw);
  if (v.includes('avance') || v.includes('adelanto')) return 'avance';
  if (v.includes('combust') || v.includes('gasoil')) return 'combustible';
  if (v.includes('insumo')) return 'insumo';
  return 'otro_descuento';
}

function parsePlotsString(raw: string, fallbackEtapa: string): FarmPlot[] {
  const cleaned = cleanText(raw);
  if (!cleaned) return [];
  const parts = cleaned
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.map((part, idx) => {
    const match = part.match(
      /^(.*?)\s*\(([\d.,]+)\s*ta(?:reas)?(?:\s*,\s*(.*?))?\)\s*$/i
    );
    if (match) {
      return {
        id: slugifyId('plot', match[1], idx),
        nombre: match[1].trim() || `Parcela ${idx + 1}`,
        areaTareas: cellToNumber(match[2], 0),
        variedad: (match[3] || '').trim(),
        etapa: fallbackEtapa || '1ra Etapa',
      };
    }
    return {
      id: slugifyId('plot', part, idx),
      nombre: part,
      areaTareas: 0,
      variedad: '',
      etapa: fallbackEtapa || '1ra Etapa',
    };
  });
}

function normalizeFarmRecord(raw: any, idx: number): Farm {
  const nombre = String(raw?.nombre ?? '').trim();
  const campos: FarmPlot[] = Array.isArray(raw?.campos)
    ? raw.campos.map((c: any, cIdx: number) => ({
        id: String(c?.id || slugifyId('plot', String(c?.nombre || 'campo'), cIdx)),
        nombre: String(c?.nombre ?? ''),
        areaTareas: Number(c?.areaTareas) || 0,
        variedad: String(c?.variedad || ''),
        etapa: String(c?.etapa ?? raw?.etapaActual ?? ''),
      }))
    : [];
  const variedades: string[] = Array.isArray(raw?.variedades)
    ? raw.variedades.map((v: any) => String(v).trim()).filter(Boolean)
    : [];

  return {
    id: String(raw?.id || slugifyId('finca', nombre || 'campo', idx)),
    nombre,
    propietario: String(raw?.propietario || ''),
    encargado: String(raw?.encargado || ''),
    direccion: String(raw?.direccion || ''),
    telefono: String(raw?.telefono || ''),
    areaTotalTareas: Number(raw?.areaTotalTareas) || 0,
    campos,
    variedades,
    etapaActual: String(raw?.etapaActual ?? ''),
    fechaSiembra: String(raw?.fechaSiembra || ''),
    fechaEstCosecha: String(raw?.fechaEstCosecha || ''),
    porcentajeEncargado: Number(raw?.porcentajeEncargado ?? 0),
    latitud:
      raw?.latitud !== null &&
      raw?.latitud !== undefined &&
      Number.isFinite(Number(raw.latitud))
        ? Number(raw.latitud)
        : null,
    longitud:
      raw?.longitud !== null &&
      raw?.longitud !== undefined &&
      Number.isFinite(Number(raw.longitud))
        ? Number(raw.longitud)
        : null,
    notas: String(raw?.notas || ''),
    createdAt: String(raw?.createdAt || new Date().toISOString()),
  };
}

function reconcileFarmReferences(
  dataset: AgroDataset,
  warnings: string[]
): AgroDataset {
  const farmById = new Map<string, Farm>();
  const farmByName = new Map<string, Farm>();

  for (const farm of dataset.farms) {
    farmById.set(farm.id, farm);
    const key = normalizeHeader(farm.nombre);
    if (key) {
      farmByName.set(key, farm);
    }
  }

  const ensureFarm = (fincaId: string, fincaNombre: string): Farm => {
    if (fincaId && farmById.has(fincaId)) {
      return farmById.get(fincaId)!;
    }
    const nameKey = normalizeHeader(fincaNombre);
    if (nameKey && farmByName.has(nameKey)) {
      return farmByName.get(nameKey)!;
    }
    // Check "Sin nombre N" matching indexed unnamed farms
    const unnamedMatch = nameKey.match(/^sin nombre (\d+)$/);
    if (unnamedMatch) {
      const targetIdx = Number(unnamedMatch[1]) - 1;
      if (dataset.farms[targetIdx]) {
        return dataset.farms[targetIdx];
      }
    }

    const safeName = /^sin nombre(\s+\d+)?$/i.test(fincaNombre.trim())
      ? ''
      : fincaNombre.trim();
    const created: Farm = {
      id: fincaId || slugifyId('finca', safeName || 'campo', dataset.farms.length),
      nombre: safeName,
      propietario: '',
      encargado: '',
      direccion: '',
      telefono: '',
      areaTotalTareas: 0,
      campos: [],
      variedades: [],
      etapaActual: '',
      fechaSiembra: '',
      fechaEstCosecha: '',
      porcentajeEncargado: 0,
      latitud: null,
      longitud: null,
      notas: 'Reconstruida automáticamente por referencia desde respaldo Excel.',
      createdAt: new Date().toISOString(),
    };
    dataset.farms.push(created);
    farmById.set(created.id, created);
    const createdKey = normalizeHeader(created.nombre);
    if (createdKey) {
      farmByName.set(createdKey, created);
    }
    warnings.push(
      `Se reconstruyó la finca "${created.nombre || 'Sin nombre'}" referenciada en los registros.`
    );
    return created;
  };

  for (const e of dataset.expenses) {
    const f = ensureFarm(e.fincaId, e.fincaNombre);
    e.fincaId = f.id;
    e.fincaNombre = f.nombre;
  }
  for (const a of dataset.applications) {
    const f = ensureFarm(a.fincaId, a.fincaNombre);
    a.fincaId = f.id;
    a.fincaNombre = f.nombre;
  }
  for (const g of dataset.gasoil) {
    const f = ensureFarm(g.fincaId, g.fincaNombre);
    g.fincaId = f.id;
    g.fincaNombre = f.nombre;
  }
  for (const p of dataset.production) {
    const f = ensureFarm(p.fincaId, p.fincaNombre);
    p.fincaId = f.id;
    p.fincaNombre = f.nombre;
  }
  for (const s of dataset.settlementItems) {
    const f = ensureFarm(s.fincaId, s.fincaNombre);
    s.fincaId = f.id;
    s.fincaNombre = f.nombre;
  }

  return dataset;
}

function buildStructureChecks(
  sheetNamesFound: string[],
  mode: 'exact' | 'sheets',
  dataset: AgroDataset
): ExcelStructureCheck[] {
  const normNames = sheetNamesFound.map(normalizeHeader);
  const hasCoreSheets =
    normNames.some((n) => n === 'resumen' || n === 'resumen general') &&
    normNames.some((n) => n === 'gastos');
  const hasExact = normNames.some(
    (n) => n === 'bd_respaldo_exacto' || n === 'bd respaldo exacto'
  );
  const validLinks =
    dataset.expenses.every((e) => Boolean(e.fincaId)) &&
    dataset.applications.every((a) => Boolean(a.fincaId)) &&
    dataset.gasoil.every((g) => Boolean(g.fincaId)) &&
    dataset.production.every((p) => Boolean(p.fincaId)) &&
    dataset.settlementItems.every((s) => Boolean(s.fincaId));

  return [
    {
      label: 'Formato nativo Excel (.xlsx)',
      ok: sheetNamesFound.length > 0,
      detail: `${sheetNamesFound.length} hoja(s) detectada(s)`,
    },
    {
      label: 'Estructura de hojas de respaldo',
      ok: hasExact || hasCoreSheets,
      detail:
        mode === 'exact'
          ? 'Hoja técnica BD_Respaldo_Exacto verificada (100% fidelidad)'
          : 'Hojas visibles reconocidas (Resumen, Gastos, Producción, etc.)',
    },
    {
      label: 'Integridad referencial Fincas ↔ Registros',
      ok: validLinks,
      detail: validLinks
        ? 'Todas las relaciones entre fincas, parcelas y registros están vinculadas'
        : 'Se detectaron referencias sin finca asignada',
    },
  ];
}

function parseExactRecoverySheet(
  ws: ExcelJS.Worksheet,
  sheetNamesFound: string[],
  warnings: string[]
): ParsedExcelBackup {
  let headerRowNum = -1;
  const jsonColIndices: number[] = [];
  let tipoCol = 1;

  for (let r = 1; r <= Math.min(15, ws.rowCount); r += 1) {
    const row = ws.getRow(r);
    const values: string[] = [];
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      values[colNumber] = normalizeHeader(cellToString(cell.value));
    });
    const tIdx = values.findIndex((v) => v === 'tipo_registro' || v === 'tabla');
    if (tIdx > 0) {
      headerRowNum = r;
      tipoCol = tIdx;
      values.forEach((v, cIdx) => {
        if (v && (v.startsWith('json_parte') || v === 'json_registro')) {
          jsonColIndices.push(cIdx);
        }
      });
      break;
    }
  }

  if (headerRowNum === -1 || jsonColIndices.length === 0) {
    throw new Error(
      'La hoja BD_Respaldo_Exacto no tiene la estructura esperada.'
    );
  }

  const farms: Farm[] = [];
  const expenses: Expense[] = [];
  const applications: ApplicationRecord[] = [];
  const gasoil: GasoilRecord[] = [];
  const production: ProductionRecord[] = [];
  const settlementItems: SettlementItem[] = [];
  const varietiesCatalog: RiceVariety[] = [];
  let scopeFarmId = 'all';
  let exportedAt: string | null = null;

  for (let r = headerRowNum + 1; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const tipo = cellToString(row.getCell(tipoCol).value).trim();
    if (!tipo) continue;

    let jsonStr = '';
    for (const cIdx of jsonColIndices) {
      const part = cellToString(row.getCell(cIdx).value);
      if (part) jsonStr += part;
    }
    if (!jsonStr) continue;

    let parsedObj: any;
    try {
      parsedObj = JSON.parse(jsonStr);
    } catch {
      warnings.push(
        `Fila ${r} de BD_Respaldo_Exacto contenía un registro JSON incompleto y fue omitida.`
      );
      continue;
    }

    if (tipo === 'META') {
      scopeFarmId = String(parsedObj?.scopeFarmId || 'all');
      exportedAt = parsedObj?.exportedAt ? String(parsedObj.exportedAt) : null;
      continue;
    }

    if (tipo === 'farms') {
      farms.push(normalizeFarmRecord(parsedObj, farms.length));
    } else if (tipo === 'expenses') {
      expenses.push({
        id: String(parsedObj.id || slugifyId('exp', 'gasto', expenses.length)),
        fecha: normalizeDateString(parsedObj.fecha),
        fincaId: String(parsedObj.fincaId || ''),
        fincaNombre: String(parsedObj.fincaNombre || ''),
        campo: String(parsedObj.campo || ''),
        etapa: String(parsedObj.etapa || ''),
        variedad: String(parsedObj.variedad || ''),
        actividad: String(
          parsedObj.actividad || parsedObj.categoria || 'Otros gastos'
        ),
        categoria: normalizeExpenseCategory(
          String(parsedObj.categoria || 'Otros gastos')
        ),
        descripcion: String(parsedObj.descripcion || ''),
        proveedor: String(parsedObj.proveedor || ''),
        cantidad: Number(parsedObj.cantidad) || 0,
        unidad: String(parsedObj.unidad || 'unidad'),
        precioUnitario: Number(parsedObj.precioUnitario) || 0,
        importe: Number(parsedObj.importe) || 0,
        numeroFactura: String(parsedObj.numeroFactura || ''),
        observaciones: String(parsedObj.observaciones || ''),
        sourceMethod: normalizeSourceMethod(
          String(parsedObj.sourceMethod || 'manual')
        ),
        receiptImageData: parsedObj.receiptImageData ?? null,
        applicationId: parsedObj.applicationId ?? null,
        gasoilId: parsedObj.gasoilId ?? null,
        createdBy: String(parsedObj.createdBy || 'respaldo-excel'),
        createdAt: String(parsedObj.createdAt || new Date().toISOString()),
      });
    } else if (tipo === 'applications') {
      applications.push({
        id: String(
          parsedObj.id || slugifyId('app', 'aplicacion', applications.length)
        ),
        fecha: normalizeDateString(parsedObj.fecha),
        fincaId: String(parsedObj.fincaId || ''),
        fincaNombre: String(parsedObj.fincaNombre || ''),
        campo: String(parsedObj.campo || ''),
        etapa: String(parsedObj.etapa || ''),
        variedad: String(parsedObj.variedad || ''),
        productoComercial: String(parsedObj.productoComercial || 'Producto'),
        ingredienteActivo: String(parsedObj.ingredienteActivo || ''),
        categoriaProducto:
          String(parsedObj.categoriaProducto || 'Agroquímicos').trim() ||
          'Agroquímicos',
        dosis: Number(parsedObj.dosis) || 0,
        unidadDosis: String(parsedObj.unidadDosis || 'cc/tarea'),
        cantidadProducto: Number(parsedObj.cantidadProducto) || 0,
        unidadProducto: String(parsedObj.unidadProducto || 'litro'),
        precioUnitarioProducto: Number(parsedObj.precioUnitarioProducto) || 0,
        costoProducto: Number(parsedObj.costoProducto) || 0,
        areaTratada: Number(parsedObj.areaTratada) || 0,
        volumenAgua: Number(parsedObj.volumenAgua) || 0,
        equipoUtilizado: String(parsedObj.equipoUtilizado || ''),
        tarifaServicioPorTarea: Number(parsedObj.tarifaServicioPorTarea) || 0,
        costoServicio: Number(parsedObj.costoServicio) || 0,
        costoTotal: Number(parsedObj.costoTotal) || 0,
        observaciones: String(parsedObj.observaciones || ''),
        sourceMethod: normalizeSourceMethod(
          String(parsedObj.sourceMethod || 'manual')
        ),
        productExpenseId: parsedObj.productExpenseId ?? null,
        serviceExpenseId: parsedObj.serviceExpenseId ?? null,
        createdBy: String(parsedObj.createdBy || 'respaldo-excel'),
        createdAt: String(parsedObj.createdAt || new Date().toISOString()),
      });
    } else if (tipo === 'gasoil') {
      gasoil.push({
        id: String(parsedObj.id || slugifyId('gas', 'gasoil', gasoil.length)),
        fecha: normalizeDateString(parsedObj.fecha),
        fincaId: String(parsedObj.fincaId || ''),
        fincaNombre: String(parsedObj.fincaNombre || ''),
        campo: String(parsedObj.campo || ''),
        etapa: String(parsedObj.etapa || ''),
        equipo: String(parsedObj.equipo || 'Tractor'),
        horometroInicial: Number(parsedObj.horometroInicial) || 0,
        horometroFinal: Number(parsedObj.horometroFinal) || 0,
        horasTrabajadas: Number(parsedObj.horasTrabajadas) || 0,
        galonesConsumidos: Number(parsedObj.galonesConsumidos) || 0,
        precioPorGalon: Number(parsedObj.precioPorGalon) || 0,
        costoTotal: Number(parsedObj.costoTotal) || 0,
        consumoPorHora: Number(parsedObj.consumoPorHora) || 0,
        areaTareas: Number(parsedObj.areaTareas) || 0,
        costoPorTarea: Number(parsedObj.costoPorTarea) || 0,
        actividad: String(parsedObj.actividad || ''),
        descontableEncargado: Boolean(parsedObj.descontableEncargado),
        observaciones: String(parsedObj.observaciones || ''),
        sourceMethod: normalizeSourceMethod(
          String(parsedObj.sourceMethod || 'manual')
        ),
        expenseId: parsedObj.expenseId ?? null,
        settlementItemId: parsedObj.settlementItemId ?? null,
        createdBy: String(parsedObj.createdBy || 'respaldo-excel'),
        createdAt: String(parsedObj.createdAt || new Date().toISOString()),
      });
    } else if (tipo === 'production') {
      production.push({
        id: String(
          parsedObj.id || slugifyId('prod', 'cosecha', production.length)
        ),
        fincaId: String(parsedObj.fincaId || ''),
        fincaNombre: String(parsedObj.fincaNombre || ''),
        campo: String(parsedObj.campo || ''),
        etapa: String(parsedObj.etapa || ''),
        variedad: String(parsedObj.variedad || ''),
        fechaCosecha: normalizeDateString(parsedObj.fechaCosecha),
        areaCosechada: Number(parsedObj.areaCosechada) || 0,
        quintalesProducidos: Number(parsedObj.quintalesProducidos) || 0,
        precioPorQuintal: Number(parsedObj.precioPorQuintal) || 0,
        ingresoBruto: Number(parsedObj.ingresoBruto) || 0,
        entregasFactoria: Number(parsedObj.entregasFactoria) || 0,
        montoRecuperado: Number(parsedObj.montoRecuperado) || 0,
        clienteFactoria: String(parsedObj.clienteFactoria || ''),
        numeroConduce: String(parsedObj.numeroConduce || ''),
        observaciones: String(parsedObj.observaciones || ''),
        createdBy: String(parsedObj.createdBy || 'respaldo-excel'),
        createdAt: String(parsedObj.createdAt || new Date().toISOString()),
      });
    } else if (tipo === 'settlementItems') {
      settlementItems.push({
        id: String(
          parsedObj.id || slugifyId('set', 'liq', settlementItems.length)
        ),
        fecha: normalizeDateString(parsedObj.fecha),
        fincaId: String(parsedObj.fincaId || ''),
        fincaNombre: String(parsedObj.fincaNombre || ''),
        etapa: String(parsedObj.etapa || ''),
        tipo: normalizeSettlementType(
          String(parsedObj.tipo || 'otro_descuento')
        ),
        descripcion: String(parsedObj.descripcion || 'Movimiento'),
        monto: Number(parsedObj.monto) || 0,
        referenciaId: parsedObj.referenciaId ?? null,
        observaciones: String(parsedObj.observaciones || ''),
        createdBy: String(parsedObj.createdBy || 'respaldo-excel'),
        createdAt: String(parsedObj.createdAt || new Date().toISOString()),
      });
    } else if (tipo === 'varietiesCatalog') {
      const nombre = String(parsedObj.nombre || '').trim();
      const cicloDias = Math.round(Number(parsedObj.cicloDias) || 0);
      if (nombre && cicloDias > 0) {
        varietiesCatalog.push({
          id: String(
            parsedObj.id || slugifyId('var', nombre, varietiesCatalog.length)
          ),
          nombre,
          cicloDias,
          notas: String(parsedObj.notas || ''),
          createdAt: String(parsedObj.createdAt || new Date().toISOString()),
        });
      }
    }
  }

  if (scopeFarmId !== 'all') {
    warnings.push(
      'Este archivo Excel corresponde a una sola finca. Al restaurar, los datos de la app se reemplazarán únicamente con el contenido de este respaldo.'
    );
  }

  const dataset = reconcileFarmReferences(
    {
      farms,
      expenses,
      applications,
      gasoil,
      production,
      settlementItems,
      varietiesCatalog,
    },
    warnings
  );

  return {
    dataset,
    mode: 'exact',
    scopeFarmId,
    exportedAt,
    sheetNamesFound,
    structureChecks: buildStructureChecks(sheetNamesFound, 'exact', dataset),
    summary: {
      farms: dataset.farms.length,
      expenses: dataset.expenses.length,
      applications: dataset.applications.length,
      gasoil: dataset.gasoil.length,
      production: dataset.production.length,
      settlementItems: dataset.settlementItems.length,
      varieties: dataset.varietiesCatalog?.length || 0,
    },
    warnings,
  };
}

function findHeaderRow(
  ws: ExcelJS.Worksheet,
  requiredTokens: string[],
  startFrom = 1
): { rowNum: number; colMap: Record<string, number> } | null {
  for (let r = startFrom; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const colMap: Record<string, number> = {};
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const key = normalizeHeader(cellToString(cell.value));
      if (key) colMap[key] = colNumber;
    });
    const keys = Object.keys(colMap);
    if (keys.length < requiredTokens.length) continue;
    const matchesAll = requiredTokens.every((token) =>
      keys.some((k) => k === token || k.includes(token))
    );
    if (matchesAll) {
      return { rowNum: r, colMap };
    }
  }
  return null;
}

function getColValue(
  row: ExcelJS.Row,
  colMap: Record<string, number>,
  candidates: string[]
): ExcelJS.CellValue {
  for (const c of candidates) {
    if (colMap[c] !== undefined) return row.getCell(colMap[c]).value;
  }
  const entries = Object.entries(colMap);
  for (const c of candidates) {
    const hit = entries.find(([k]) => k.includes(c));
    if (hit) return row.getCell(hit[1]).value;
  }
  return null;
}

function isStopOrTotalRow(firstCell: string): boolean {
  const norm = normalizeHeader(firstCell);
  return (
    !norm ||
    norm.startsWith('total') ||
    norm.startsWith('sin registros') ||
    norm.startsWith('desglose para interes')
  );
}

function parseVisibleSheetsFallback(
  wb: ExcelJS.Workbook,
  sheetNamesFound: string[],
  warnings: string[]
): ParsedExcelBackup {
  warnings.push(
    'No se encontró la hoja técnica BD_Respaldo_Exacto; se reconstruyó la aplicación leyendo directamente las pestañas visibles de Excel.'
  );

  const farms: Farm[] = [];
  const expenses: Expense[] = [];
  const applications: ApplicationRecord[] = [];
  const gasoil: GasoilRecord[] = [];
  const production: ProductionRecord[] = [];
  const settlementItems: SettlementItem[] = [];
  const varietiesCatalog: RiceVariety[] = [];
  const nowIso = new Date().toISOString();

  // 1. Parse Fincas y Parcelas
  const farmsSheet = wb.worksheets.find((w) =>
    normalizeHeader(w.name).includes('fincas y parcelas')
  );
  if (farmsSheet) {
    const hdr = findHeaderRow(farmsSheet, ['finca', 'encargado']);
    if (hdr) {
      for (let r = hdr.rowNum + 1; r <= farmsSheet.rowCount; r += 1) {
        const row = farmsSheet.getRow(r);
        const rawNombre = cleanText(getColValue(row, hdr.colMap, ['finca']));
        if (isStopOrTotalRow(rawNombre)) continue;
        const nombre = /^sin nombre(\s+\d+)?$/i.test(rawNombre) ? '' : rawNombre;
        const etapaActual = cleanText(
          getColValue(row, hdr.colMap, ['etapa actual', 'etapa'])
        );
        const variedadesRaw = cleanText(
          getColValue(row, hdr.colMap, ['variedades'])
        );
        const variedades = variedadesRaw
          ? variedadesRaw
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean)
          : [];
        const parcelasRaw = cellToString(
          getColValue(row, hdr.colMap, [
            'parcelas / campos',
            'parcelas',
            'campos',
          ])
        );

        farms.push({
          id: slugifyId('finca', nombre || 'campo', farms.length),
          nombre,
          propietario: cleanText(
            getColValue(row, hdr.colMap, ['propietario'])
          ),
          encargado: cleanText(getColValue(row, hdr.colMap, ['encargado'])),
          telefono: cleanText(getColValue(row, hdr.colMap, ['telefono'])),
          direccion: cleanText(getColValue(row, hdr.colMap, ['direccion'])),
          areaTotalTareas: cellToNumber(
            getColValue(row, hdr.colMap, ['area total', 'area']),
            0
          ),
          campos: parsePlotsString(parcelasRaw, etapaActual),
          variedades,
          etapaActual,
          fechaSiembra: cleanText(
            getColValue(row, hdr.colMap, ['fecha siembra'])
          ),
          fechaEstCosecha: cleanText(
            getColValue(row, hdr.colMap, ['cosecha estimada', 'fecha est'])
          ),
          porcentajeEncargado: cellToNumber(
            getColValue(row, hdr.colMap, ['% encargado', 'porcentaje']),
            0
          ),
          latitud: cellToOptionalCoord(
            getColValue(row, hdr.colMap, ['latitud'])
          ),
          longitud: cellToOptionalCoord(
            getColValue(row, hdr.colMap, ['longitud'])
          ),
          notas: '',
          createdAt: nowIso,
        });
      }
    }
  }

  // Fallback farm metadata from Resumen / Resumen General if Fincas y Parcelas wasn't included
  if (farms.length === 0) {
    const resSheet = wb.worksheets.find((w) => {
      const n = normalizeHeader(w.name);
      return n === 'resumen' || n.includes('resumen general');
    });
    if (resSheet) {
      const hdr = findHeaderRow(resSheet, ['finca', 'encargado']);
      if (hdr) {
        for (let r = hdr.rowNum + 1; r <= resSheet.rowCount; r += 1) {
          const row = resSheet.getRow(r);
          const rawNombre = cleanText(getColValue(row, hdr.colMap, ['finca']));
          if (isStopOrTotalRow(rawNombre)) continue;
          const nombre = /^sin nombre(\s+\d+)?$/i.test(rawNombre)
            ? ''
            : rawNombre;
          const variedadesRaw = cleanText(
            getColValue(row, hdr.colMap, ['variedades'])
          );
          farms.push({
            id: slugifyId('finca', nombre || 'campo', farms.length),
            nombre,
            propietario: '',
            encargado: cleanText(getColValue(row, hdr.colMap, ['encargado'])),
            direccion: '',
            telefono: '',
            areaTotalTareas: cellToNumber(
              getColValue(row, hdr.colMap, ['area']),
              0
            ),
            campos: [],
            variedades: variedadesRaw
              ? variedadesRaw
                  .split(',')
                  .map((v) => v.trim())
                  .filter(Boolean)
              : [],
            etapaActual: cleanText(getColValue(row, hdr.colMap, ['etapa'])),
            fechaSiembra: '',
            fechaEstCosecha: '',
            porcentajeEncargado: 0,
            latitud: null,
            longitud: null,
            notas: '',
            createdAt: nowIso,
          });
        }
      }
    }
  }

  // 2. Parse Gastos
  const gastosSheet = wb.worksheets.find(
    (w) => normalizeHeader(w.name) === 'gastos'
  );
  if (gastosSheet) {
    const hdr = findHeaderRow(gastosSheet, ['fecha', 'finca', 'importe']);
    if (hdr) {
      for (let r = hdr.rowNum + 1; r <= gastosSheet.rowCount; r += 1) {
        const row = gastosSheet.getRow(r);
        const fechaRaw = cleanText(getColValue(row, hdr.colMap, ['fecha']));
        if (isStopOrTotalRow(fechaRaw)) break;
        const fincaNombre = cleanText(getColValue(row, hdr.colMap, ['finca']));
        const catRaw = cleanText(
          getColValue(row, hdr.colMap, ['renglon', 'categoria'])
        );
        const categoria = normalizeExpenseCategory(catRaw);
        const actividad =
          cleanText(
            getColValue(row, hdr.colMap, ['labor / actividad', 'actividad', 'labor'])
          ) || categoria;
        const cantidad = cellToNumber(
          getColValue(row, hdr.colMap, ['cantidad']),
          1
        );
        const precioUnitario = cellToNumber(
          getColValue(row, hdr.colMap, ['precio unitario']),
          0
        );
        const importe = cellToNumber(
          getColValue(row, hdr.colMap, ['importe total', 'importe']),
          cantidad * precioUnitario
        );
        const descripcion = cleanText(
          getColValue(row, hdr.colMap, ['descripcion'])
        );

        expenses.push({
          id: slugifyId('exp', descripcion || categoria, expenses.length),
          fecha: normalizeDateString(fechaRaw),
          fincaId: '',
          fincaNombre,
          campo: cleanText(getColValue(row, hdr.colMap, ['campo'])),
          etapa: cleanText(getColValue(row, hdr.colMap, ['etapa'])),
          variedad: cleanText(getColValue(row, hdr.colMap, ['variedad'])),
          actividad,
          categoria,
          descripcion,
          proveedor: cleanText(getColValue(row, hdr.colMap, ['proveedor'])),
          cantidad,
          unidad:
            cleanText(getColValue(row, hdr.colMap, ['unidad'])) || 'unidad',
          precioUnitario,
          importe,
          numeroFactura: cleanText(
            getColValue(row, hdr.colMap, ['no. factura', 'factura'])
          ),
          observaciones: cleanText(
            getColValue(row, hdr.colMap, ['observaciones'])
          ),
          sourceMethod: normalizeSourceMethod(
            cleanText(getColValue(row, hdr.colMap, ['origen']))
          ),
          receiptImageData: null,
          applicationId: null,
          gasoilId: null,
          createdBy: 'respaldo-excel',
          createdAt: nowIso,
        });
      }
    }
  }

  // 3. Parse Aplicaciones
  const appSheet = wb.worksheets.find((w) =>
    normalizeHeader(w.name).startsWith('aplicaciones')
  );
  if (appSheet) {
    const hdr = findHeaderRow(appSheet, ['fecha', 'finca', 'producto comercial']);
    if (hdr) {
      for (let r = hdr.rowNum + 1; r <= appSheet.rowCount; r += 1) {
        const row = appSheet.getRow(r);
        const fechaRaw = cleanText(getColValue(row, hdr.colMap, ['fecha']));
        if (isStopOrTotalRow(fechaRaw)) continue;
        const fincaNombre = cleanText(getColValue(row, hdr.colMap, ['finca']));
        const prodName =
          cleanText(getColValue(row, hdr.colMap, ['producto comercial'])) ||
          'Producto';
        const catRaw = cleanText(getColValue(row, hdr.colMap, ['categoria']));
        const catProd = catRaw || 'Agroquímicos';
        const cantidad = cellToNumber(
          getColValue(row, hdr.colMap, ['cantidad']),
          0
        );
        const precio = cellToNumber(
          getColValue(row, hdr.colMap, ['precio unit']),
          0
        );
        const costoProducto = cellToNumber(
          getColValue(row, hdr.colMap, ['costo producto']),
          cantidad * precio
        );
        const areaTratada = cellToNumber(
          getColValue(row, hdr.colMap, ['area tratada']),
          0
        );
        const tarifa = cellToNumber(
          getColValue(row, hdr.colMap, ['tarifa serv']),
          0
        );
        const costoServicio = cellToNumber(
          getColValue(row, hdr.colMap, ['costo servicio']),
          areaTratada * tarifa
        );
        const costoTotal = cellToNumber(
          getColValue(row, hdr.colMap, ['costo total']),
          costoProducto + costoServicio
        );

        applications.push({
          id: slugifyId('app', prodName, applications.length),
          fecha: normalizeDateString(fechaRaw),
          fincaId: '',
          fincaNombre,
          campo: cleanText(getColValue(row, hdr.colMap, ['campo'])),
          etapa: cleanText(getColValue(row, hdr.colMap, ['etapa'])),
          variedad: '',
          productoComercial: prodName,
          ingredienteActivo: cleanText(
            getColValue(row, hdr.colMap, ['ingrediente activo'])
          ),
          categoriaProducto: catProd,
          dosis: 0,
          unidadDosis: 'cc/tarea',
          cantidadProducto: cantidad,
          unidadProducto:
            cleanText(getColValue(row, hdr.colMap, ['unidad'])) || 'litro',
          precioUnitarioProducto: precio,
          costoProducto,
          areaTratada,
          volumenAgua: 0,
          equipoUtilizado: cleanText(getColValue(row, hdr.colMap, ['equipo'])),
          tarifaServicioPorTarea: tarifa,
          costoServicio,
          costoTotal,
          observaciones: '',
          sourceMethod: 'manual',
          productExpenseId: null,
          serviceExpenseId: null,
          createdBy: 'respaldo-excel',
          createdAt: nowIso,
        });
      }
    }
  }

  // 4. Parse Gasoil
  const gasoilSheet = wb.worksheets.find(
    (w) => normalizeHeader(w.name) === 'gasoil'
  );
  if (gasoilSheet) {
    const hdr = findHeaderRow(gasoilSheet, ['fecha', 'finca', 'equipo']);
    if (hdr) {
      for (let r = hdr.rowNum + 1; r <= gasoilSheet.rowCount; r += 1) {
        const row = gasoilSheet.getRow(r);
        const fechaRaw = cleanText(getColValue(row, hdr.colMap, ['fecha']));
        if (isStopOrTotalRow(fechaRaw)) continue;
        const fincaNombre = cleanText(getColValue(row, hdr.colMap, ['finca']));
        const equipo =
          cleanText(getColValue(row, hdr.colMap, ['equipo'])) || 'Tractor';
        const hIni = cellToNumber(
          getColValue(row, hdr.colMap, ['horometro ini']),
          0
        );
        const hFin = cellToNumber(
          getColValue(row, hdr.colMap, ['horometro fin']),
          0
        );
        const horas = cellToNumber(
          getColValue(row, hdr.colMap, ['horas trab']),
          Math.max(0, hFin - hIni)
        );
        const galones = cellToNumber(
          getColValue(row, hdr.colMap, ['galones']),
          0
        );
        const precio = cellToNumber(
          getColValue(row, hdr.colMap, ['precio/galon']),
          0
        );
        const costoTotal = cellToNumber(
          getColValue(row, hdr.colMap, ['costo total']),
          galones * precio
        );
        const areaTareas = cellToNumber(
          getColValue(row, hdr.colMap, ['area']),
          0
        );
        const descRaw = normalizeHeader(
          cleanText(getColValue(row, hdr.colMap, ['descontable']))
        );

        gasoil.push({
          id: slugifyId('gas', equipo, gasoil.length),
          fecha: normalizeDateString(fechaRaw),
          fincaId: '',
          fincaNombre,
          campo: cleanText(getColValue(row, hdr.colMap, ['campo'])),
          etapa: cleanText(getColValue(row, hdr.colMap, ['etapa'])),
          equipo,
          horometroInicial: hIni,
          horometroFinal: hFin,
          horasTrabajadas: horas,
          galonesConsumidos: galones,
          precioPorGalon: precio,
          costoTotal,
          consumoPorHora: horas > 0 ? galones / horas : 0,
          areaTareas,
          costoPorTarea: areaTareas > 0 ? costoTotal / areaTareas : 0,
          actividad: cleanText(getColValue(row, hdr.colMap, ['actividad'])),
          descontableEncargado:
            descRaw === 'si' || descRaw === 'sí' || descRaw === 'true',
          observaciones: '',
          sourceMethod: 'manual',
          expenseId: null,
          settlementItemId: null,
          createdBy: 'respaldo-excel',
          createdAt: nowIso,
        });
      }
    }
  }

  // 5. Parse Producción / Producción e Ingresos
  const prodSheet = wb.worksheets.find((w) =>
    normalizeHeader(w.name).startsWith('produccion')
  );
  if (prodSheet) {
    const hdr = findHeaderRow(prodSheet, ['fecha cosecha', 'finca', 'quintales']);
    if (hdr) {
      for (let r = hdr.rowNum + 1; r <= prodSheet.rowCount; r += 1) {
        const row = prodSheet.getRow(r);
        const fechaRaw = cleanText(
          getColValue(row, hdr.colMap, ['fecha cosecha', 'fecha'])
        );
        if (isStopOrTotalRow(fechaRaw)) continue;
        const fincaNombre = cleanText(getColValue(row, hdr.colMap, ['finca']));
        const quintales = cellToNumber(
          getColValue(row, hdr.colMap, ['quintales prod', 'quintales']),
          0
        );
        const precio = cellToNumber(
          getColValue(row, hdr.colMap, ['precio / quintal', 'precio']),
          0
        );
        const ingresoBruto = cellToNumber(
          getColValue(row, hdr.colMap, ['ingreso bruto']),
          quintales * precio
        );

        production.push({
          id: slugifyId('prod', fincaNombre || 'cosecha', production.length),
          fincaId: '',
          fincaNombre,
          campo: cleanText(getColValue(row, hdr.colMap, ['campo'])),
          etapa: cleanText(getColValue(row, hdr.colMap, ['etapa'])),
          variedad: cleanText(getColValue(row, hdr.colMap, ['variedad'])),
          fechaCosecha: normalizeDateString(fechaRaw),
          areaCosechada: cellToNumber(
            getColValue(row, hdr.colMap, ['area cosechada']),
            0
          ),
          quintalesProducidos: quintales,
          precioPorQuintal: precio,
          ingresoBruto,
          entregasFactoria: cellToNumber(
            getColValue(row, hdr.colMap, ['entregas factoria']),
            0
          ),
          montoRecuperado: cellToNumber(
            getColValue(row, hdr.colMap, ['monto recuperado']),
            0
          ),
          clienteFactoria: cleanText(
            getColValue(row, hdr.colMap, ['cliente / factoria', 'cliente'])
          ),
          numeroConduce: cleanText(
            getColValue(row, hdr.colMap, ['no. conduce', 'conduce'])
          ),
          observaciones: '',
          createdBy: 'respaldo-excel',
          createdAt: nowIso,
        });
      }
    }
  }

  // 6. Parse Liquidación detail items
  const liqSheet = wb.worksheets.find((w) =>
    normalizeHeader(w.name).startsWith('liquidacion')
  );
  if (liqSheet) {
    const hdr = findHeaderRow(liqSheet, ['fecha', 'finca', 'tipo', 'monto']);
    if (hdr) {
      for (let r = hdr.rowNum + 1; r <= liqSheet.rowCount; r += 1) {
        const row = liqSheet.getRow(r);
        const fechaRaw = cleanText(getColValue(row, hdr.colMap, ['fecha']));
        if (isStopOrTotalRow(fechaRaw)) continue;
        const fincaNombre = cleanText(getColValue(row, hdr.colMap, ['finca']));
        const desc =
          cleanText(getColValue(row, hdr.colMap, ['descripcion'])) ||
          'Movimiento';
        settlementItems.push({
          id: slugifyId('set', desc, settlementItems.length),
          fecha: normalizeDateString(fechaRaw),
          fincaId: '',
          fincaNombre,
          etapa: cleanText(getColValue(row, hdr.colMap, ['etapa'])),
          tipo: normalizeSettlementType(
            cleanText(getColValue(row, hdr.colMap, ['tipo']))
          ),
          descripcion: desc,
          monto: cellToNumber(getColValue(row, hdr.colMap, ['monto']), 0),
          referenciaId: null,
          observaciones: cleanText(
            getColValue(row, hdr.colMap, ['observaciones'])
          ),
          createdBy: 'respaldo-excel',
          createdAt: nowIso,
        });
      }
    }
  }

  // 7. Parse Variedades
  const varSheet = wb.worksheets.find(
    (w) => normalizeHeader(w.name) === 'variedades'
  );
  if (varSheet) {
    const hdr = findHeaderRow(varSheet, ['variedad', 'ciclo']);
    if (hdr) {
      for (let r = hdr.rowNum + 1; r <= varSheet.rowCount; r += 1) {
        const row = varSheet.getRow(r);
        const nombre = cleanText(getColValue(row, hdr.colMap, ['variedad']));
        if (isStopOrTotalRow(nombre)) continue;
        const cicloDias = Math.round(
          cellToNumber(getColValue(row, hdr.colMap, ['ciclo']), 0)
        );
        if (nombre && cicloDias > 0) {
          varietiesCatalog.push({
            id: slugifyId('var', nombre, varietiesCatalog.length),
            nombre,
            cicloDias,
            notas: cleanText(getColValue(row, hdr.colMap, ['notas'])),
            createdAt: nowIso,
          });
        }
      }
    }
  }

  const dataset = reconcileFarmReferences(
    {
      farms,
      expenses,
      applications,
      gasoil,
      production,
      settlementItems,
      varietiesCatalog,
    },
    warnings
  );

  const totalCount =
    dataset.farms.length +
    dataset.expenses.length +
    dataset.applications.length +
    dataset.gasoil.length +
    dataset.production.length +
    dataset.settlementItems.length +
    (dataset.varietiesCatalog?.length || 0);

  if (totalCount === 0) {
    throw new Error(
      'No se encontraron datos reconocidos en este archivo Excel. Asegúrate de subir un respaldo generado por Control Integral de Finca Arrocera.'
    );
  }

  return {
    dataset,
    mode: 'sheets',
    scopeFarmId: 'all',
    exportedAt: null,
    sheetNamesFound,
    structureChecks: buildStructureChecks(sheetNamesFound, 'sheets', dataset),
    summary: {
      farms: dataset.farms.length,
      expenses: dataset.expenses.length,
      applications: dataset.applications.length,
      gasoil: dataset.gasoil.length,
      production: dataset.production.length,
      settlementItems: dataset.settlementItems.length,
      varieties: dataset.varietiesCatalog?.length || 0,
    },
    warnings,
  };
}

export async function parseAgroExcelBackup(
  buffer: ArrayBuffer
): Promise<ParsedExcelBackup> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    throw new Error(
      'El archivo seleccionado no es un libro Excel (.xlsx) válido o está dañado.'
    );
  }

  if (wb.worksheets.length === 0) {
    throw new Error('El archivo Excel no contiene hojas de cálculo.');
  }

  const sheetNamesFound = wb.worksheets.map((w) => w.name);
  const warnings: string[] = [];
  const exactSheet = wb.worksheets.find((w) => {
    const norm = normalizeHeader(w.name);
    return norm === 'bd_respaldo_exacto' || norm === 'bd respaldo exacto';
  });

  if (exactSheet) {
    return parseExactRecoverySheet(exactSheet, sheetNamesFound, warnings);
  }

  return parseVisibleSheetsFallback(wb, sheetNamesFound, warnings);
}

export function analyzeExcelRestoreConflicts(
  parsed: ParsedExcelBackup,
  currentDataset: AgroDataset
): ExcelRestoreAnalysis {
  const b = parsed.dataset;
  const currentVarieties = currentDataset.varietiesCatalog || [];
  const backupVarieties = b.varietiesCatalog || [];

  const internalDuplicates: ExcelDuplicateRecordItem[] = [];
  const existingMatches: ExcelDuplicateRecordItem[] = [];

  const round2 = (n: number) => Math.round((Number(n) || 0) * 100);

  const expenseFingerprint = (e: Expense) =>
    `${e.fecha.slice(0, 10)}|${normalizeHeader(e.fincaNombre || e.fincaId)}|${round2(e.importe)}|${normalizeHeader(e.numeroFactura || e.descripcion || e.categoria)}`;
  const appFingerprint = (a: ApplicationRecord) =>
    `${a.fecha.slice(0, 10)}|${normalizeHeader(a.fincaNombre || a.fincaId)}|${normalizeHeader(a.productoComercial)}|${round2(a.costoTotal)}`;
  const gasoilFingerprint = (g: GasoilRecord) =>
    `${g.fecha.slice(0, 10)}|${normalizeHeader(g.fincaNombre || g.fincaId)}|${normalizeHeader(g.equipo)}|${round2(g.galonesConsumidos)}|${round2(g.costoTotal)}`;
  const prodFingerprint = (p: ProductionRecord) =>
    `${p.fechaCosecha.slice(0, 10)}|${normalizeHeader(p.fincaNombre || p.fincaId)}|${round2(p.quintalesProducidos)}|${round2(p.ingresoBruto)}|${normalizeHeader(p.numeroConduce)}`;
  const setFingerprint = (s: SettlementItem) =>
    `${s.fecha.slice(0, 10)}|${normalizeHeader(s.fincaNombre || s.fincaId)}|${s.tipo}|${round2(s.monto)}|${normalizeHeader(s.descripcion)}`;

  // 1. Internal duplicate checks inside Excel
  const seenIds = new Set<string>();
  const checkInternal = <T extends { id: string }>(
    items: T[],
    entity: ExcelDuplicateRecordItem['entity'],
    getFp: (item: T) => string,
    getLabel: (item: T) => string,
    getDetail: (item: T) => string
  ) => {
    const seenFp = new Set<string>();
    for (const item of items) {
      const idKey = `${entity}:${item.id}`;
      const fp = getFp(item);
      if (seenIds.has(idKey)) {
        internalDuplicates.push({
          entity,
          kind: 'internal_excel',
          label: getLabel(item),
          detail: `ID repetido dentro del Excel (${item.id})`,
        });
      } else if (fp && seenFp.has(fp)) {
        internalDuplicates.push({
          entity,
          kind: 'internal_excel',
          label: getLabel(item),
          detail: `Posible duplicado interno en Excel (${getDetail(item)})`,
        });
      }
      seenIds.add(idKey);
      if (fp) seenFp.add(fp);
    }
  };

  checkInternal(
    b.farms,
    'Finca',
    (f) => (f.nombre.trim() ? normalizeHeader(f.nombre) : ''),
    (f) => f.nombre || f.id,
    (f) => `${f.areaTotalTareas} ta`
  );
  checkInternal(
    b.expenses,
    'Gasto',
    expenseFingerprint,
    (e) => `${e.fecha} · ${e.descripcion || e.categoria}`,
    (e) => `RD$ ${e.importe.toLocaleString('es-DO')}`
  );
  checkInternal(
    b.applications,
    'Aplicación',
    appFingerprint,
    (a) => `${a.fecha} · ${a.productoComercial}`,
    (a) => `RD$ ${a.costoTotal.toLocaleString('es-DO')}`
  );
  checkInternal(
    b.gasoil,
    'Gasoil',
    gasoilFingerprint,
    (g) => `${g.fecha} · ${g.equipo}`,
    (g) => `${g.galonesConsumidos} gal`
  );
  checkInternal(
    b.production,
    'Producción',
    prodFingerprint,
    (p) => `${p.fechaCosecha} · ${p.fincaNombre || p.variedad}`,
    (p) => `${p.quintalesProducidos} qq`
  );
  checkInternal(
    b.settlementItems,
    'Liquidación',
    setFingerprint,
    (s) => `${s.fecha} · ${s.descripcion}`,
    (s) => `RD$ ${s.monto.toLocaleString('es-DO')}`
  );
  checkInternal(
    backupVarieties,
    'Variedad',
    (v) => normalizeHeader(v.nombre),
    (v) => v.nombre,
    (v) => `${v.cicloDias} días`
  );

  // 2. Compare against live DB records to detect existing matches/overwrites
  const liveFarmIds = new Set(currentDataset.farms.map((f) => f.id));
  const liveFarmNames = new Set(
    currentDataset.farms.map((f) => normalizeHeader(f.nombre)).filter(Boolean)
  );
  for (const f of b.farms) {
    if (
      liveFarmIds.has(f.id) ||
      (f.nombre.trim() && liveFarmNames.has(normalizeHeader(f.nombre)))
    ) {
      existingMatches.push({
        entity: 'Finca',
        kind: 'matches_existing_db',
        label: f.nombre || f.id,
        detail: 'Ya existe en la base de datos actual y será sobrescrita',
      });
    }
  }

  const liveExpIds = new Set(currentDataset.expenses.map((e) => e.id));
  const liveExpFps = new Set(currentDataset.expenses.map(expenseFingerprint));
  for (const e of b.expenses) {
    if (liveExpIds.has(e.id) || liveExpFps.has(expenseFingerprint(e))) {
      existingMatches.push({
        entity: 'Gasto',
        kind: 'matches_existing_db',
        label: `${e.fecha} · ${e.descripcion || e.categoria}`,
        detail: `Coincide con gasto existente (RD$ ${e.importe.toLocaleString('es-DO')})`,
      });
    }
  }

  const liveAppIds = new Set(currentDataset.applications.map((a) => a.id));
  const liveAppFps = new Set(currentDataset.applications.map(appFingerprint));
  for (const a of b.applications) {
    if (liveAppIds.has(a.id) || liveAppFps.has(appFingerprint(a))) {
      existingMatches.push({
        entity: 'Aplicación',
        kind: 'matches_existing_db',
        label: `${a.fecha} · ${a.productoComercial}`,
        detail: `Coincide con aplicación existente (RD$ ${a.costoTotal.toLocaleString('es-DO')})`,
      });
    }
  }

  const liveGasIds = new Set(currentDataset.gasoil.map((g) => g.id));
  const liveGasFps = new Set(currentDataset.gasoil.map(gasoilFingerprint));
  for (const g of b.gasoil) {
    if (liveGasIds.has(g.id) || liveGasFps.has(gasoilFingerprint(g))) {
      existingMatches.push({
        entity: 'Gasoil',
        kind: 'matches_existing_db',
        label: `${g.fecha} · ${g.equipo}`,
        detail: `Coincide con registro de gasoil existente (${g.galonesConsumidos} gal)`,
      });
    }
  }

  const liveProdIds = new Set(currentDataset.production.map((p) => p.id));
  const liveProdFps = new Set(currentDataset.production.map(prodFingerprint));
  for (const p of b.production) {
    if (liveProdIds.has(p.id) || liveProdFps.has(prodFingerprint(p))) {
      existingMatches.push({
        entity: 'Producción',
        kind: 'matches_existing_db',
        label: `${p.fechaCosecha} · ${p.fincaNombre || 'Cosecha'}`,
        detail: `Coincide con producción existente (${p.quintalesProducidos} qq)`,
      });
    }
  }

  const liveSetIds = new Set(currentDataset.settlementItems.map((s) => s.id));
  const liveSetFps = new Set(currentDataset.settlementItems.map(setFingerprint));
  for (const s of b.settlementItems) {
    if (liveSetIds.has(s.id) || liveSetFps.has(setFingerprint(s))) {
      existingMatches.push({
        entity: 'Liquidación',
        kind: 'matches_existing_db',
        label: `${s.fecha} · ${s.descripcion}`,
        detail: `Coincide con movimiento existente (RD$ ${s.monto.toLocaleString('es-DO')})`,
      });
    }
  }

  const liveVarNames = new Set(
    currentVarieties.map((v) => normalizeHeader(v.nombre)).filter(Boolean)
  );
  for (const v of backupVarieties) {
    if (liveVarNames.has(normalizeHeader(v.nombre))) {
      existingMatches.push({
        entity: 'Variedad',
        kind: 'matches_existing_db',
        label: v.nombre,
        detail: `Ya existe en el catálogo (${v.cicloDias} días)`,
      });
    }
  }

  const currentCounts = {
    farms: currentDataset.farms.length,
    expenses: currentDataset.expenses.length,
    applications: currentDataset.applications.length,
    gasoil: currentDataset.gasoil.length,
    production: currentDataset.production.length,
    settlementItems: currentDataset.settlementItems.length,
    varieties: currentVarieties.length,
  };

  const totalCurrentRecords =
    currentCounts.farms +
    currentCounts.expenses +
    currentCounts.applications +
    currentCounts.gasoil +
    currentCounts.production +
    currentCounts.settlementItems +
    currentCounts.varieties;

  const totalBackupRecords =
    parsed.summary.farms +
    parsed.summary.expenses +
    parsed.summary.applications +
    parsed.summary.gasoil +
    parsed.summary.production +
    parsed.summary.settlementItems +
    parsed.summary.varieties;

  const currentNonBlankActivityCount =
    currentCounts.expenses +
    currentCounts.applications +
    currentCounts.gasoil +
    currentCounts.production +
    currentCounts.settlementItems;

  const backupActivityCount =
    parsed.summary.expenses +
    parsed.summary.applications +
    parsed.summary.gasoil +
    parsed.summary.production +
    parsed.summary.settlementItems;

  const matchedActivityCount = existingMatches.filter(
    (m) => m.entity !== 'Finca' && m.entity !== 'Variedad'
  ).length;

  const recordsPotentiallyLostCount = Math.max(
    0,
    currentNonBlankActivityCount - matchedActivityCount
  );

  return {
    currentCounts,
    backupCounts: parsed.summary,
    totalCurrentRecords,
    totalBackupRecords,
    internalDuplicates,
    existingMatches,
    willOverwriteExistingData:
      totalCurrentRecords > 0 &&
      (currentNonBlankActivityCount > 0 ||
        existingMatches.length > 0 ||
        backupActivityCount !== currentNonBlankActivityCount),
    recordsPotentiallyLostCount,
    isPartialFarmScope: parsed.scopeFarmId !== 'all',
  };
}
