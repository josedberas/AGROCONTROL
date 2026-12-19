import {
  AgroDataset,
  CropKnowledgeItem,
  DailyLogRecord,
  IssuedReceiptRecord,
  PumpSessionRecord,
  PumpTankLogRecord,
  ReceiptVoucherData,
  StageActivityRule,
  VoiceNavigationMenuKey,
} from '../types/agro';
import { formatDateDisplay, formatNumber, getFarmDisplayName } from './agroCalculations';

export type GlobalSearchCategory =
  | 'todos'
  | 'gastos'
  | 'aplicaciones'
  | 'gasoil'
  | 'bomba'
  | 'produccion'
  | 'liquidacion'
  | 'recibos'
  | 'bitacora'
  | 'fincas'
  | 'conocimiento';

export interface GlobalSearchHit {
  id: string;
  category: Exclude<GlobalSearchCategory, 'todos'>;
  categoryLabel: string;
  title: string;
  subtitle: string;
  dateIso?: string;
  farmId?: string | null;
  farmName?: string | null;
  campo?: string | null;
  amountRD?: number | null;
  quantityLabel?: string | null;
  targetMenu: VoiceNavigationMenuKey;
  targetSubTab?: string | null;
  expenseCategory?: string | null;
  searchQuery?: string;
  receiptVoucher?: ReceiptVoucherData | null;
  score: number;
}

export interface GlobalSearchIndexItem extends Omit<GlobalSearchHit, 'score'> {
  normalizedBlob: string;
  titleNorm: string;
}

const DOMAIN_SYNONYMS: Record<string, string[]> = {
  abono: ['fertilizante', 'fertilizantes', 'urea', 'triple', 'formula'],
  fertilizante: ['abono', 'urea', 'triple', 'dap', 'sulfato'],
  urea: ['fertilizantes', 'abono'],
  veneno: ['agroquimicos', 'herbicida', 'insecticida', 'fungicida', 'fumigacion'],
  agroquimico: ['herbicida', 'insecticida', 'fungicida', 'control', 'veneno'],
  fumigacion: ['aplicaciones', 'agroquimicos', 'aspersora'],
  ratas: ['control de ratas', 'rodenticida', 'cebo', 'agroquimicos'],
  caracoles: ['control de caracoles', 'molusquicida', 'agroquimicos'],
  buey: ['nivelacion con buey', 'preparacion de terreno', 'yunta'],
  tractor: ['arada', 'rastra', 'fangueo', 'preparacion de terreno'],
  diesel: ['gasoil', 'combustible', 'galon'],
  gasoil: ['diesel', 'combustible', 'bomba', 'iseki'],
  bomba: ['iseki', 'reloj', 'tanque', 'riego', 'agua', 'gasoil'],
  iseki: ['bomba', 'tanque', 'gasoil', 'eficiencia'],
  cosecha: ['produccion', 'quintales', 'corte', 'factoria', 'arroz'],
  arroz: ['produccion', 'cosecha', 'semilla', 'variedad'],
  semilla: ['semillas', 'siembra', 'juma', 'jaragua', 'cristal'],
  siembra: ['semilla', 'trasplante', 'fecha', 'variedad'],
  encargado: ['liquidacion', 'adelanto', 'avance', 'bitacora'],
  adelanto: ['liquidacion', 'avance'],
};

export function normalizeSearchText(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,;:/\\()[\]{}"'¿?¡!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface GlobalSearchIndexParams {
  dataset: AgroDataset;
  dailyLogs?: DailyLogRecord[];
  pumpSessions?: PumpSessionRecord[];
  pumpTankLogs?: PumpTankLogRecord[];
  stageRules?: StageActivityRule[];
  cropKnowledge?: CropKnowledgeItem[];
  issuedReceipts?: IssuedReceiptRecord[];
}

export function buildGlobalSearchIndex({
  dataset,
  dailyLogs = [],
  pumpSessions = [],
  pumpTankLogs = [],
  stageRules = [],
  cropKnowledge = [],
  issuedReceipts = [],
}: GlobalSearchIndexParams): GlobalSearchIndexItem[] {
  const items: GlobalSearchIndexItem[] = [];
  const farmNameById = new Map<string, string>();
  dataset.farms.forEach((f, idx) => {
    farmNameById.set(f.id, getFarmDisplayName(f, idx));
  });

  // 1. Farms & individual fields (campos)
  dataset.farms.forEach((farm, idx) => {
    const label = getFarmDisplayName(farm, idx);
    const farmBlob = normalizeSearchText(
      [
        label,
        farm.nombre,
        farm.encargado,
        farm.propietario,
        farm.etapaActual,
        farm.fechaSiembra,
        ...(farm.variedades || []),
        ...farm.campos.map((c) => `${c.nombre} ${c.variedad} ${c.etapa} ${c.areaTareas}`),
        'finca parcela variedad siembra campos',
      ].join(' ')
    );
    items.push({
      id: `farm-${farm.id}`,
      category: 'fincas',
      categoryLabel: 'Finca / Parcela',
      title: label,
      subtitle: `${farm.areaTotalTareas} ta · ${farm.etapaActual || 'Sin etapa'}${
        farm.fechaSiembra ? ` · Siembra ${formatDateDisplay(farm.fechaSiembra)}` : ''
      }${farm.encargado ? ` · Enc. ${farm.encargado}` : ''}`,
      dateIso: farm.fechaSiembra || undefined,
      farmId: farm.id,
      farmName: label,
      campo: null,
      amountRD: null,
      quantityLabel: `${formatNumber(farm.areaTotalTareas)} ta`,
      targetMenu: 'parcelas',
      targetSubTab: null,
      normalizedBlob: farmBlob,
      titleNorm: normalizeSearchText(label),
    });

    farm.campos.forEach((campo) => {
      const campoTitle = `${campo.nombre} (${label})`;
      const campoBlob = normalizeSearchText(
        `${campo.nombre} ${label} ${campo.variedad} ${campo.etapa} ${campo.areaTareas} ${farm.fechaSiembra} campo lote parcela`
      );
      items.push({
        id: `campo-${farm.id}-${campo.id}`,
        category: 'fincas',
        categoryLabel: 'Campo / Lote',
        title: campoTitle,
        subtitle: `${formatNumber(campo.areaTareas)} ta · Variedad ${campo.variedad || 'N/D'} · ${campo.etapa || farm.etapaActual || 'Sin etapa'}`,
        dateIso: farm.fechaSiembra || undefined,
        farmId: farm.id,
        farmName: label,
        campo: campo.nombre,
        amountRD: null,
        quantityLabel: `${formatNumber(campo.areaTareas)} ta`,
        targetMenu: 'parcelas',
        targetSubTab: null,
        normalizedBlob: campoBlob,
        titleNorm: normalizeSearchText(campoTitle),
      });
    });
  });

  // 2. Expenses
  for (const exp of dataset.expenses) {
    const farmLabel = farmNameById.get(exp.fincaId) || exp.fincaNombre || 'Finca';
    const title = exp.descripcion || exp.actividad || exp.categoria;
    const blob = normalizeSearchText(
      [
        exp.fecha,
        formatDateDisplay(exp.fecha),
        farmLabel,
        exp.campo,
        exp.etapa,
        exp.variedad,
        exp.categoria,
        exp.actividad,
        exp.descripcion,
        exp.proveedor,
        exp.numeroFactura,
        exp.observaciones,
        exp.cantidad,
        exp.unidad,
        exp.importe,
        'gasto compra factura',
      ].join(' ')
    );
    items.push({
      id: `exp-${exp.id}`,
      category: 'gastos',
      categoryLabel: `Gasto · ${exp.categoria}`,
      title,
      subtitle: `${formatDateDisplay(exp.fecha)} · ${farmLabel}${
        exp.campo ? ` (${exp.campo})` : ''
      }${exp.proveedor ? ` · Prov: ${exp.proveedor}` : ''}`,
      dateIso: exp.fecha,
      farmId: exp.fincaId,
      farmName: farmLabel,
      campo: exp.campo || null,
      amountRD: Number(exp.importe) || 0,
      quantityLabel:
        exp.cantidad && exp.unidad
          ? `${formatNumber(exp.cantidad)} ${exp.unidad}`
          : null,
      targetMenu: 'gastos',
      targetSubTab: 'gastos',
      expenseCategory: exp.categoria,
      searchQuery: exp.descripcion || exp.actividad || exp.categoria,
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  // 3. Applications
  for (const app of dataset.applications) {
    const farmLabel = farmNameById.get(app.fincaId) || app.fincaNombre || 'Finca';
    const title = `${app.productoComercial || app.categoriaProducto} (${app.categoriaProducto})`;
    const blob = normalizeSearchText(
      [
        app.fecha,
        formatDateDisplay(app.fecha),
        farmLabel,
        app.campo,
        app.etapa,
        app.variedad,
        app.productoComercial,
        app.ingredienteActivo,
        app.categoriaProducto,
        app.equipoUtilizado,
        app.observaciones,
        'aplicacion fumigacion fertilizante agroquimico',
      ].join(' ')
    );
    items.push({
      id: `app-${app.id}`,
      category: 'aplicaciones',
      categoryLabel: `Aplicación · ${app.categoriaProducto}`,
      title,
      subtitle: `${formatDateDisplay(app.fecha)} · ${farmLabel}${
        app.campo ? ` (${app.campo})` : ''
      } · ${formatNumber(app.areaTratada)} ta`,
      dateIso: app.fecha,
      farmId: app.fincaId,
      farmName: farmLabel,
      campo: app.campo || null,
      amountRD: Number(app.costoTotal) || 0,
      quantityLabel: `${formatNumber(app.cantidadProducto)} ${app.unidadProducto}`,
      targetMenu: 'gastos',
      targetSubTab: 'aplicaciones',
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  // 4. Gasoil
  for (const g of dataset.gasoil) {
    const farmLabel = farmNameById.get(g.fincaId) || g.fincaNombre || 'Finca';
    const title = `${g.equipo || 'Equipo'} · ${g.actividad || 'Consumo de gasoil'}`;
    const blob = normalizeSearchText(
      [
        g.fecha,
        formatDateDisplay(g.fecha),
        farmLabel,
        g.campo,
        g.etapa,
        g.equipo,
        g.actividad,
        g.observaciones,
        'gasoil diesel combustible galones',
      ].join(' ')
    );
    items.push({
      id: `gas-${g.id}`,
      category: 'gasoil',
      categoryLabel: 'Gasoil',
      title,
      subtitle: `${formatDateDisplay(g.fecha)} · ${farmLabel}${
        g.horasTrabajadas ? ` · ${formatNumber(g.horasTrabajadas)} h` : ''
      }`,
      dateIso: g.fecha,
      farmId: g.fincaId,
      farmName: farmLabel,
      campo: g.campo || null,
      amountRD: Number(g.costoTotal) || 0,
      quantityLabel: `${formatNumber(g.galonesConsumidos)} gal`,
      targetMenu: 'gastos',
      targetSubTab: 'gasoil',
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  // 5. Pump tank logs & sessions
  for (const t of pumpTankLogs) {
    const farmLabel = farmNameById.get(t.fincaId) || t.fincaNombre || 'Finca';
    const verdictLabel =
      t.yieldVerdict === 'rindio'
        ? 'Rindió lo esperado'
        : t.yieldVerdict === 'no_rindio'
        ? 'No rindió lo esperado'
        : 'En curso';
    const title = `Tanque ${t.pumpBrand || 'Iseki'} · ${verdictLabel}`;
    const blob = normalizeSearchText(
      [
        t.fecha,
        formatDateDisplay(t.fecha),
        farmLabel,
        t.pumpBrand,
        verdictLabel,
        t.encargadoName,
        t.notas,
        t.efficiencyPct,
        'bomba iseki tanque gasoil rendimiento eficiencia',
      ].join(' ')
    );
    items.push({
      id: `tank-${t.id}`,
      category: 'bomba',
      categoryLabel: 'Bomba Iseki',
      title,
      subtitle: `${formatDateDisplay(t.fecha)} · ${farmLabel} · ${formatNumber(t.hoursWorked)} h · Eficiencia ${t.efficiencyPct}%`,
      dateIso: t.fecha,
      farmId: t.fincaId,
      farmName: farmLabel,
      campo: null,
      amountRD: null,
      quantityLabel: `${formatNumber(t.gallons)} gal`,
      targetMenu: 'reloj_bomba',
      targetSubTab: null,
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  for (const s of pumpSessions) {
    const farmLabel = farmNameById.get(s.fincaId) || s.fincaNombre || 'Finca';
    const title = `Bombeo ${s.campo ? `${s.campo} · ` : ''}${
      s.status === 'running' ? 'En curso' : `${formatNumber(s.hoursWorked)} h`
    }`;
    const blob = normalizeSearchText(
      [
        s.startedAt.slice(0, 10),
        farmLabel,
        s.campo,
        s.operatorName,
        s.notaEncendido,
        s.notaApagado,
        'bomba reloj horas riego iseki',
      ].join(' ')
    );
    items.push({
      id: `ps-${s.id}`,
      category: 'bomba',
      categoryLabel: 'Reloj Bomba',
      title,
      subtitle: `${formatDateDisplay(s.startedAt.slice(0, 10))} · ${farmLabel} · ${s.operatorName}`,
      dateIso: s.startedAt.slice(0, 10),
      farmId: s.fincaId,
      farmName: farmLabel,
      campo: null,
      amountRD: null,
      quantityLabel: `${formatNumber(s.estimatedGallons)} gal est.`,
      targetMenu: 'reloj_bomba',
      targetSubTab: null,
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  // 6. Production / Harvest
  for (const p of dataset.production) {
    const farmLabel = farmNameById.get(p.fincaId) || p.fincaNombre || 'Finca';
    const title = `Cosecha ${p.variedad || 'Arroz'} · ${formatNumber(p.quintalesProducidos)} qq`;
    const blob = normalizeSearchText(
      [
        p.fechaCosecha,
        formatDateDisplay(p.fechaCosecha),
        farmLabel,
        p.campo,
        p.etapa,
        p.variedad,
        p.clienteFactoria,
        p.observaciones,
        'cosecha produccion quintales arroz venta factoria ingreso',
      ].join(' ')
    );
    items.push({
      id: `prod-${p.id}`,
      category: 'produccion',
      categoryLabel: 'Producción / Cosecha',
      title,
      subtitle: `${formatDateDisplay(p.fechaCosecha)} · ${farmLabel}${
        p.clienteFactoria ? ` · ${p.clienteFactoria}` : ''
      }`,
      dateIso: p.fechaCosecha,
      farmId: p.fincaId,
      farmName: farmLabel,
      campo: p.campo || null,
      amountRD: Number(p.ingresoBruto) || 0,
      quantityLabel: `${formatNumber(p.quintalesProducidos)} qq`,
      targetMenu: 'ingresos',
      targetSubTab: 'produccion',
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  // 7. Settlement
  for (const s of dataset.settlementItems) {
    const farmLabel = farmNameById.get(s.fincaId) || s.fincaNombre || 'Finca';
    const title = s.descripcion || `Liquidación (${s.tipo})`;
    const blob = normalizeSearchText(
      [
        s.fecha,
        formatDateDisplay(s.fecha),
        farmLabel,
        s.etapa,
        s.tipo,
        s.descripcion,
        s.observaciones,
        'liquidacion adelanto avance encargado descuento',
      ].join(' ')
    );
    items.push({
      id: `set-${s.id}`,
      category: 'liquidacion',
      categoryLabel: 'Liquidación',
      title,
      subtitle: `${formatDateDisplay(s.fecha)} · ${farmLabel} · Tipo ${s.tipo}`,
      dateIso: s.fecha,
      farmId: s.fincaId,
      farmName: farmLabel,
      campo: null,
      amountRD: Number(s.monto) || 0,
      quantityLabel: null,
      targetMenu: 'ingresos',
      targetSubTab: 'liquidacion',
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  // 8. Daily logs
  for (const l of dailyLogs) {
    const farmLabel = farmNameById.get(l.fincaId) || l.fincaNombre || 'Finca';
    const title = l.tituloActividad || l.categoriaActividad || 'Bitácora de campo';
    const blob = normalizeSearchText(
      [
        l.fecha,
        formatDateDisplay(l.fecha),
        farmLabel,
        l.campo,
        l.etapa,
        l.categoriaActividad,
        l.tituloActividad,
        l.mensaje,
        l.novedades,
        l.authorName,
        'bitacora reporte campo encargado',
      ].join(' ')
    );
    items.push({
      id: `log-${l.id}`,
      category: 'bitacora',
      categoryLabel: 'Bitácora Diaria',
      title,
      subtitle: `${formatDateDisplay(l.fecha)} · ${farmLabel}${
        l.campo ? ` (${l.campo})` : ''
      } · ${l.authorName}`,
      dateIso: l.fecha,
      farmId: l.fincaId,
      farmName: farmLabel,
      campo: l.campo || null,
      amountRD: null,
      quantityLabel: null,
      targetMenu: 'bitacora',
      targetSubTab: null,
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  // 9. Crop Knowledge & Stage Rules
  for (const k of cropKnowledge) {
    const blob = normalizeSearchText(
      `${k.title} ${k.summary} ${k.topic} ${k.farmName || ''} ${k.varietyName || ''} ${k.stage || ''} ${k.keywords.join(' ')} conocimiento ia manejo cultivo`
    );
    items.push({
      id: `know-${k.id}`,
      category: 'conocimiento',
      categoryLabel: 'Memoria IA del Cultivo',
      title: k.title,
      subtitle: `${k.farmName || 'Todas las fincas'} · ${k.summary.slice(0, 95)}${
        k.summary.length > 95 ? '…' : ''
      }`,
      dateIso: k.updatedAt.slice(0, 10),
      farmId: k.farmId || null,
      farmName: k.farmName || null,
      campo: null,
      amountRD: null,
      quantityLabel: null,
      targetMenu: 'consultas_ia',
      targetSubTab: null,
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(k.title),
    });
  }

  for (const r of stageRules) {
    const blob = normalizeSearchText(
      `${r.label} ${r.categoria} ${r.notes} ${r.keywords.join(' ')} regla etapa ia`
    );
    items.push({
      id: `rule-${r.id}`,
      category: 'conocimiento',
      categoryLabel: 'Regla por Etapa',
      title: `${r.label} (${r.mode === 'once_per_stage' ? '1 vez por etapa' : 'Repetible'})`,
      subtitle: `${r.categoria}${r.notes ? ` · ${r.notes}` : ''}`,
      dateIso: r.updatedAt.slice(0, 10),
      farmId: null,
      farmName: null,
      campo: null,
      amountRD: null,
      quantityLabel: null,
      targetMenu: 'consultas_ia',
      targetSubTab: null,
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(r.label),
    });
  }

  // 10. Issued Payment Receipts (REC-XXXX)
  for (const r of issuedReceipts) {
    const title = `${r.receiptNumber} · ${r.proveedor}`;
    const blob = normalizeSearchText(
      [
        r.receiptNumber,
        String(r.seqNumber),
        r.proveedor,
        r.fincasLabel,
        r.modalidadAplicacion,
        r.tipoTerreno,
        r.fechaActividad,
        r.fechaEmision,
        r.activitiesSummary,
        r.observaciones || '',
        ...r.items.map((it) => `${it.description} ${it.farmName || ''}`),
        'recibo comprobante pago constancia',
      ].join(' ')
    );
    items.push({
      id: `rcp-${r.id}`,
      category: 'recibos',
      categoryLabel: 'Recibo Emitido',
      title,
      subtitle: `${r.fincasLabel} · Evento ${formatDateDisplay(r.fechaActividad)} · ${r.activitiesSummary.slice(0, 80)}`,
      dateIso: r.fechaActividad,
      farmId: null,
      farmName: r.fincasLabel,
      campo: null,
      amountRD: r.totalAmount,
      quantityLabel: `${r.items.length} ${r.items.length === 1 ? 'actividad' : 'actividades'}`,
      targetMenu: 'reportes',
      targetSubTab: null,
      receiptVoucher: r.voucherSnapshot,
      normalizedBlob: blob,
      titleNorm: normalizeSearchText(title),
    });
  }

  return items;
}

export interface GlobalSearchResultBundle {
  hits: GlobalSearchHit[];
  totalMatchedCount: number;
  totalMatchedAmountRD: number;
  countsByCategory: Record<GlobalSearchCategory, number>;
}

export function executeGlobalSearch(
  index: GlobalSearchIndexItem[],
  query: string,
  options: {
    category?: GlobalSearchCategory;
    scopeFarmId?: string | null;
    limit?: number;
  } = {}
): GlobalSearchResultBundle {
  const category = options.category || 'todos';
  const scopeFarmId = options.scopeFarmId && options.scopeFarmId !== 'all' ? options.scopeFarmId : null;
  const limit = options.limit ?? 60;
  const qNorm = normalizeSearchText(query);
  const rawTokens = qNorm ? qNorm.split(' ').filter((t) => t.length >= 1) : [];

  const countsByCategory: Record<GlobalSearchCategory, number> = {
    todos: 0,
    gastos: 0,
    aplicaciones: 0,
    gasoil: 0,
    bomba: 0,
    produccion: 0,
    liquidacion: 0,
    recibos: 0,
    bitacora: 0,
    fincas: 0,
    conocimiento: 0,
  };

  const matchedAllCategories: GlobalSearchHit[] = [];

  for (const item of index) {
    if (scopeFarmId && item.farmId && item.farmId !== scopeFarmId) {
      continue;
    }

    let score = 0;
    if (rawTokens.length === 0) {
      // No query: show freshest items sorted by date desc
      score = 10;
      if (item.dateIso) {
        score += Number(item.dateIso.replace(/-/g, '')) / 1_000_000;
      }
    } else {
      let allTokensMatch = true;
      for (const tk of rawTokens) {
        const directHit = item.normalizedBlob.includes(tk);
        const synList = DOMAIN_SYNONYMS[tk] || [];
        const synHit = !directHit && synList.some((s) => item.normalizedBlob.includes(s));
        if (!directHit && !synHit) {
          allTokensMatch = false;
          break;
        }
        if (directHit) {
          score += item.titleNorm.includes(tk) ? 25 : 12;
          if (item.titleNorm.startsWith(tk)) score += 12;
        } else if (synHit) {
          score += 7;
        }
      }
      if (!allTokensMatch) continue;
      if (qNorm.length >= 3 && item.titleNorm.includes(qNorm)) {
        score += 30;
      }
      if (item.dateIso) {
        score += Number(item.dateIso.replace(/-/g, '')) / 10_000_000;
      }
    }

    countsByCategory.todos += 1;
    countsByCategory[item.category] += 1;

    if (category === 'todos' || item.category === category) {
      matchedAllCategories.push({
        id: item.id,
        category: item.category,
        categoryLabel: item.categoryLabel,
        title: item.title,
        subtitle: item.subtitle,
        dateIso: item.dateIso,
        farmId: item.farmId,
        farmName: item.farmName,
        campo: item.campo,
        amountRD: item.amountRD,
        quantityLabel: item.quantityLabel,
        targetMenu: item.targetMenu,
        targetSubTab: item.targetSubTab,
        expenseCategory: item.expenseCategory,
        searchQuery: item.searchQuery,
        receiptVoucher: item.receiptVoucher || null,
        score,
      });
    }
  }

  matchedAllCategories.sort((a, b) => b.score - a.score);
  const totalMatchedAmountRD = matchedAllCategories.reduce(
    (sum, h) => sum + (Number(h.amountRD) || 0),
    0
  );

  return {
    hits: matchedAllCategories.slice(0, limit),
    totalMatchedCount: matchedAllCategories.length,
    totalMatchedAmountRD: Math.round(totalMatchedAmountRD * 100) / 100,
    countsByCategory,
  };
}
