import type {
  ApplicationRecord,
  Expense,
  Farm,
  ReceiptFormatTemplate,
  ReceiptLineItem,
  ReceiptModality,
  ReceiptVoucherData,
  VoiceParsedDraft,
} from '../types/agro.ts';

export const BUILT_IN_GOSEN_TEMPLATE_ID = 'built_in_gosen';

export const BUILT_IN_GOSEN_TEMPLATE: ReceiptFormatTemplate = {
  id: BUILT_IN_GOSEN_TEMPLATE_ID,
  name: 'Recibo Oficial Verde Bosque (8.5×11)',
  description:
    'Formato estándar de constancia de pago y control interno con encabezado verde bosque (#0A3D1F), resumen menta (#DCF0DF) y firmas de conformidad para impresión Carta 8.5×11.',
  isBuiltIn: true,
  isDefault: true,
  sourceImageUrl: '/assets/aistudio/1797218755773_4e494b5c.jpg',
  palette: {
    primaryDarkHex: '#0A3D1F',
    headerBgHex: '#0A3D1F',
    headerTextHex: '#FFFFFF',
    totalBgHex: '#DCF0DF',
    totalTextHex: '#0F172A',
    metaBgHex: '#F1F3F5',
    borderHex: '#CBD5E1',
    textDarkHex: '#0F172A',
    mutedTextHex: '#475569',
  },
  layout: {
    orientation: 'landscape',
    paperSize: 'letter',
    titleTemplate: 'RECIBO Y CONTROL INTERNO DE {MODALIDAD_UPPER}',
    subtitleTemplate: '{PROVEEDOR} / Valores en Pesos Dominicanos (RD$)',
    providerLabel: 'Proveedor:',
    farmsLabel: 'Fincas / Destinos:',
    terrainLabel: 'Tipo de Terreno:',
    dateLabel: 'Fecha de Registro:',
    columns: [
      'No. Ref.',
      'Descripción de Labor / Servicio',
      'Cantidad / Tareas',
      'Precio / Tarea (RD$)',
      'Importe Total (RD$)',
    ],
    totalLabel: 'TOTAL A PAGAR (RD$)',
    leftSignatureLabel: 'Recibido Conforme / Pagado',
    rightSignatureTemplate: 'Proveedor / Recibido por {PROVEEDOR}',
    showDoubleTotalBorder: true,
    showGridLines: true,
    currencyPrefix: 'RD$',
    showTerrainInMeta: true,
    showModalityBadgeInMeta: true,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export const RECEIPT_MODALITY_OPTIONS: ReceiptModality[] = [
  'Aplicación con Dron',
  'Aplicación Terrestre',
  'Fumigación / Manual',
  'Servicio Agrícola',
  'Compra / Pago General',
];

export const TERRAIN_TYPE_SUGGESTIONS: string[] = [
  'Bajo riego / Fango',
  'Terreno seco',
  'Terreno fangoso',
  'Nivelado / Melgas',
  'No especificado',
];

export function formatReceiptDateDDMMYYYY(isoOrDate?: string | null): string {
  const raw = String(isoOrDate || '').trim();
  if (!raw) {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const slashMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slashMatch) return raw;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    const dd = String(parsed.getDate()).padStart(2, '0');
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${parsed.getFullYear()}`;
  }
  return raw;
}

export function formatReceiptMoney(amount: number, prefix = 'RD$'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `${prefix}${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatReceiptQty(qty: number): string {
  const num = Number.isFinite(qty) ? qty : 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function inferModalityFromText(text?: string | null, fallbackEquipo?: string | null): ReceiptModality {
  const normalized = `${text || ''} ${fallbackEquipo || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/\bdron(es)?\b|aere[oa]|vuelo/.test(normalized)) {
    return 'Aplicación con Dron';
  }
  if (/\bterrestre|tractor|aguilon|boom|mochila|bomba/.test(normalized)) {
    return 'Aplicación Terrestre';
  }
  if (/\bfumig|aplicaci|veneno|herbicida|insecticida|fungicida/.test(normalized)) {
    return 'Fumigación / Manual';
  }
  if (/\bcompra|factura|semilla|fertilizante|abono|gasoil|combustible/.test(normalized)) {
    return 'Compra / Pago General';
  }
  return 'Servicio Agrícola';
}

export function inferTitleSuffixFromModality(modalidad: string): string {
  const raw = String(modalidad || '').trim();
  if (!raw) return 'SERVICIOS AGRÍCOLAS';
  const norm = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (norm === 'aplicacion con dron' || norm === 'aplicaciones con dron') {
    return 'APLICACIONES CON DRON';
  }
  if (norm === 'aplicacion terrestre' || norm === 'aplicaciones terrestres') {
    return 'APLICACIONES TERRESTRES';
  }
  if (norm === 'fumigacion / manual' || norm === 'fumigacion') {
    return 'FUMIGACIÓN Y APLICACIONES';
  }
  if (norm === 'compra / pago general') {
    return 'PAGOS Y COMPRAS A PROVEEDORES';
  }
  return raw.toUpperCase();
}

export function resolveReceiptTitle(voucher: ReceiptVoucherData, template: ReceiptFormatTemplate): string {
  if (voucher.titleOverride && voucher.titleOverride.trim()) {
    return voucher.titleOverride.trim();
  }
  const tpl = template.layout.titleTemplate || 'RECIBO Y CONTROL INTERNO DE {MODALIDAD_UPPER}';
  const modalityUpper = inferTitleSuffixFromModality(voucher.modalidadAplicacion);
  return tpl
    .replace(/\{MODALIDAD_UPPER\}/g, modalityUpper)
    .replace(/\{MODALIDAD\}/g, voucher.modalidadAplicacion || 'Servicio Agrícola')
    .replace(/\{PROVEEDOR\}/g, (voucher.proveedor || 'Proveedor').toUpperCase())
    .replace(/\{FINCAS\}/g, (voucher.fincasLabel || '').toUpperCase());
}

export function resolveReceiptSubtitle(voucher: ReceiptVoucherData, template: ReceiptFormatTemplate): string {
  if (voucher.subtitleOverride && voucher.subtitleOverride.trim()) {
    return voucher.subtitleOverride.trim();
  }
  const tpl = template.layout.subtitleTemplate || '{PROVEEDOR} / Valores en Pesos Dominicanos (RD$)';
  return tpl
    .replace(/\{PROVEEDOR\}/g, voucher.proveedor || 'Proveedor / Agroservicios')
    .replace(/\{MODALIDAD\}/g, voucher.modalidadAplicacion || '')
    .replace(/\{TERRENO\}/g, voucher.tipoTerreno || '');
}

export function resolveRightSignature(voucher: ReceiptVoucherData, template: ReceiptFormatTemplate): string {
  if (voucher.signerRightLabel && voucher.signerRightLabel.trim()) {
    return voucher.signerRightLabel.trim();
  }
  const tpl = template.layout.rightSignatureTemplate || 'Proveedor / Recibido por {PROVEEDOR}';
  return tpl.replace(/\{PROVEEDOR\}/g, voucher.proveedor || 'Proveedor');
}

export function buildVoucherFromExpenses(
  expenses: Expense[],
  farms: Farm[],
  overrides: Partial<ReceiptVoucherData> = {}
): ReceiptVoucherData {
  const valid = expenses.filter(Boolean);
  const first = valid[0];
  const farmNamesSet = new Set<string>();
  const providersSet = new Set<string>();

  const items: ReceiptLineItem[] = valid.map((exp, idx) => {
    const farmName =
      exp.fincaNombre || farms.find((f) => f.id === exp.fincaId)?.nombre || '';
    if (farmName) farmNamesSet.add(farmName);
    if (exp.proveedor && exp.proveedor.trim()) providersSet.add(exp.proveedor.trim());

    const qty = Number(exp.cantidad) > 0 ? Number(exp.cantidad) : 1;
    const total = Number(exp.importe) || qty * (Number(exp.precioUnitario) || 0);
    const unitPrice =
      Number(exp.precioUnitario) > 0
        ? Number(exp.precioUnitario)
        : qty > 0
          ? total / qty
          : total;

    const baseDesc = (exp.descripcion || exp.actividad || exp.categoria || 'Servicio').trim();
    const descWithFarm =
      farmName && !baseDesc.toLowerCase().includes(farmName.toLowerCase())
        ? `${baseDesc} — ${farmName}`
        : baseDesc;

    return {
      id: exp.id,
      refNumber: String(idx + 1).padStart(3, '0'),
      description: descWithFarm,
      quantity: qty,
      unitLabel: exp.unidad || 'tarea',
      unitPrice,
      total,
      farmName,
    };
  });

  const combinedText = valid
    .map((e) => `${e.actividad} ${e.categoria} ${e.descripcion} ${e.observaciones} ${e.proveedor}`)
    .join(' ');
  const inferredModality = overrides.modalidadAplicacion || inferModalityFromText(combinedText);
  const providerList = Array.from(providersSet);
  const proveedor =
    overrides.proveedor ||
    (providerList.length > 0 ? providerList.join(' / ') : inferredModality === 'Aplicación con Dron' ? 'Agroservicios Gosén' : 'Proveedor de Servicios');
  const fincasArr = Array.from(farmNamesSet);
  const fincasLabel =
    overrides.fincasLabel ||
    (fincasArr.length > 1
      ? `${fincasArr.slice(0, -1).join(', ')} y ${fincasArr[fincasArr.length - 1]}`
      : fincasArr[0] || 'Finca Principal');

  const totalAmount = items.reduce((sum, item) => sum + (Number(item.total) || 0), 0);

  return {
    id: overrides.id || `rec-${Date.now().toString(36)}`,
    modalidadAplicacion: inferredModality,
    tipoTerreno: overrides.tipoTerreno || '',
    proveedor,
    fincasLabel,
    fecha: overrides.fecha || first?.fecha || new Date().toISOString().slice(0, 10),
    monedaLabel: overrides.monedaLabel || 'Valores en Pesos Dominicanos (RD$)',
    items:
      items.length > 0
        ? items
        : [
            {
              refNumber: '001',
              description: 'Servicio agrícola / aplicación',
              quantity: 1,
              unitLabel: 'tarea',
              unitPrice: 0,
              total: 0,
            },
          ],
    totalAmount,
    signerLeftLabel: overrides.signerLeftLabel || 'Recibido Conforme / Pagado',
    signerRightLabel: overrides.signerRightLabel || `Proveedor / Recibido por ${proveedor}`,
    observaciones: overrides.observaciones || first?.observaciones || '',
    sourceRecordIds: valid.map((e) => e.id),
    titleOverride: overrides.titleOverride,
    subtitleOverride: overrides.subtitleOverride,
  };
}

export function buildVoucherFromApplication(
  app: ApplicationRecord,
  farms: Farm[],
  overrides: Partial<ReceiptVoucherData> = {}
): ReceiptVoucherData {
  const farmName =
    app.fincaNombre || farms.find((f) => f.id === app.fincaId)?.nombre || 'Finca';
  const inferredModality =
    overrides.modalidadAplicacion ||
    inferModalityFromText(
      `${app.productoComercial} ${app.observaciones}`,
      app.equipoUtilizado
    );

  const items: ReceiptLineItem[] = [];
  if (app.costoServicio > 0 || app.areaTratada > 0) {
    const qty = Number(app.areaTratada) > 0 ? Number(app.areaTratada) : 1;
    const total =
      Number(app.costoServicio) > 0
        ? Number(app.costoServicio)
        : qty * (Number(app.tarifaServicioPorTarea) || 0);
    const unitPrice =
      Number(app.tarifaServicioPorTarea) > 0
        ? Number(app.tarifaServicioPorTarea)
        : qty > 0
          ? total / qty
          : total;
    items.push({
      id: `${app.id}-srv`,
      refNumber: '001',
      description: `Aplicación de ${app.productoComercial || 'Insumo'} — ${farmName}${app.campo ? ` (${app.campo})` : ''}`,
      quantity: qty,
      unitLabel: 'tarea',
      unitPrice,
      total,
      farmName,
    });
  }

  if (items.length === 0 && app.costoProducto > 0) {
    const qty = Number(app.cantidadProducto) > 0 ? Number(app.cantidadProducto) : 1;
    items.push({
      id: `${app.id}-prod`,
      refNumber: '001',
      description: `${app.productoComercial} — ${farmName}`,
      quantity: qty,
      unitLabel: app.unidadProducto || 'unidad',
      unitPrice: Number(app.precioUnitarioProducto) || Number(app.costoProducto) / qty,
      total: Number(app.costoProducto),
      farmName,
    });
  }

  const proveedor =
    overrides.proveedor ||
    app.equipoUtilizado?.trim() ||
    (inferredModality === 'Aplicación con Dron' ? 'Agroservicios Gosén' : 'Brigada / Proveedor de Aplicación');

  const totalAmount = items.reduce((sum, it) => sum + (Number(it.total) || 0), 0);

  return {
    id: overrides.id || `rec-${app.id}`,
    modalidadAplicacion: inferredModality,
    tipoTerreno: overrides.tipoTerreno || '',
    proveedor,
    fincasLabel: overrides.fincasLabel || farmName,
    fecha: overrides.fecha || app.fecha || new Date().toISOString().slice(0, 10),
    monedaLabel: 'Valores en Pesos Dominicanos (RD$)',
    items,
    totalAmount,
    signerLeftLabel: overrides.signerLeftLabel || 'Recibido Conforme / Pagado',
    signerRightLabel: overrides.signerRightLabel || `Proveedor / Recibido por ${proveedor}`,
    observaciones: app.observaciones || '',
    sourceRecordIds: [app.id],
    ...overrides,
  };
}

export function buildVoucherFromVoiceDraft(
  draft: VoiceParsedDraft,
  farms: Farm[],
  savedExpenses: Expense[] = []
): ReceiptVoucherData {
  if (draft.receiptVoucher && Array.isArray(draft.receiptVoucher.items) && draft.receiptVoucher.items.length > 0) {
    const total = draft.receiptVoucher.items.reduce((s, it) => s + (Number(it.total) || 0), 0);
    return {
      ...draft.receiptVoucher,
      totalAmount: draft.receiptVoucher.totalAmount || total,
      signerLeftLabel: draft.receiptVoucher.signerLeftLabel || 'Recibido Conforme / Pagado',
      signerRightLabel:
        draft.receiptVoucher.signerRightLabel ||
        `Proveedor / Recibido por ${draft.receiptVoucher.proveedor || 'Proveedor'}`,
    };
  }

  if (savedExpenses.length > 0) {
    return buildVoucherFromExpenses(savedExpenses, farms, {
      modalidadAplicacion: draft.modalidadAplicacion || undefined,
      tipoTerreno: draft.tipoTerreno || '',
      proveedor: draft.proveedor || undefined,
    });
  }

  const matchedFarm =
    farms.find((f) => f.id === draft.fincaId) ||
    farms.find(
      (f) =>
        draft.fincaNombre &&
        f.nombre.toLowerCase().includes(draft.fincaNombre.toLowerCase())
    );
  const farmName = matchedFarm?.nombre || draft.fincaNombre || 'Finca Principal';
  const modality =
    draft.modalidadAplicacion ||
    inferModalityFromText(
      `${draft.actividad || ''} ${draft.descripcion || ''} ${draft.productoComercial || ''} ${draft.observaciones || ''}`,
      draft.equipo
    );

  const items: ReceiptLineItem[] = [];
  if (draft.intent === 'multi_gasto' && Array.isArray(draft.multiItems) && draft.multiItems.length > 0) {
    draft.multiItems.forEach((mi, idx) => {
      const qty = Number(mi.cantidadProducto) > 0 ? Number(mi.cantidadProducto) : 1;
      const unitPrice =
        mi.precioUnitarioProducto !== null &&
        mi.precioUnitarioProducto !== undefined &&
        Number(mi.precioUnitarioProducto) >= 0
          ? Number(mi.precioUnitarioProducto)
          : 0;
      const total = Math.round(qty * unitPrice * 100) / 100;
      const miFarm = mi.fincaNombre || farmName;
      items.push({
        refNumber: String(idx + 1).padStart(3, '0'),
        description: `${mi.descripcion || mi.actividad || mi.categoriaGasto || 'Gasto operativo'} — ${miFarm}`,
        quantity: qty,
        unitLabel: mi.unidadProducto || 'tarea',
        unitPrice,
        total,
        farmName: miFarm,
      });
    });
  } else {
    const qty =
      Number(draft.areaTratada) ||
      Number(draft.cantidadProducto) ||
      1;
    const total =
      Number(draft.costoServicioTotal) ||
      (Number(draft.areaTratada) && Number(draft.tarifaServicioPorTarea)
        ? Number(draft.areaTratada) * Number(draft.tarifaServicioPorTarea)
        : Number(draft.cantidadProducto) && Number(draft.precioUnitarioProducto)
          ? Number(draft.cantidadProducto) * Number(draft.precioUnitarioProducto)
          : Number(draft.precioUnitarioProducto) || Number(draft.tarifaServicioPorTarea) || 0);
    const unitPrice =
      Number(draft.tarifaServicioPorTarea) ||
      Number(draft.precioUnitarioProducto) ||
      (qty > 0 ? total / qty : total);

    const descCore =
      draft.descripcion ||
      (draft.productoComercial
        ? `Aplicación de ${draft.productoComercial}`
        : draft.actividad || 'Servicio agrícola');

    items.push({
      refNumber: '001',
      description: `${descCore}${farmName && !descCore.toLowerCase().includes(farmName.toLowerCase()) ? ` — ${farmName}` : ''}`,
      quantity: qty,
      unitLabel: draft.unidadProducto || 'tarea',
      unitPrice,
      total,
      farmName,
    });
  }

  const proveedor =
    draft.proveedor?.trim() ||
    draft.equipo?.trim() ||
    (modality === 'Aplicación con Dron' ? 'Agroservicios Gosén' : 'Proveedor de Servicios');
  const totalAmount = items.reduce((s, it) => s + (Number(it.total) || 0), 0);

  return {
    id: `rec-voice-${Date.now().toString(36)}`,
    modalidadAplicacion: modality,
    tipoTerreno: draft.tipoTerreno || '',
    proveedor,
    fincasLabel: farmName,
    fecha: draft.fecha || new Date().toISOString().slice(0, 10),
    monedaLabel: 'Valores en Pesos Dominicanos (RD$)',
    items,
    totalAmount,
    signerLeftLabel: 'Recibido Conforme / Pagado',
    signerRightLabel: `Proveedor / Recibido por ${proveedor}`,
    observaciones: draft.observaciones || '',
  };
}
