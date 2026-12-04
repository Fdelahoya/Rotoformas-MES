/** Una OF contiene una fila por SKU. La pareja OF/SKU es la identidad de línea. */
function manufacturingLineKey_(id, sku) {
  return JSON.stringify([safeStr_(id), normalizeKey_(sku)]);
}

function selectManufacturingOrderLine_(orders, orderId, sku) {
  const matches = orders.filter(o => o.id === safeStr_(orderId) &&
    (!safeStr_(sku) || normalizeKey_(o.sku) === normalizeKey_(sku)));
  if (!matches.length) throw new Error('No encuentro esa pieza en la OF ' + safeStr_(orderId) + '.');
  if (matches.length !== 1) throw new Error('Selecciona el modelo de pieza de la OF ' + safeStr_(orderId) + '.');
  return matches[0];
}

function groupManufacturingOrders_(lines) {
  const groups = new Map();
  lines.forEach(line => {
    if (!groups.has(line.id)) groups.set(line.id, {
      id:line.id, client:line.client, salesOrderNumber:line.salesOrderNumber,
      reference:line.reference || '', targetDateDisplay:line.targetDateDisplay,
      status:line.status, lines:[], targetQuantity:0, producedQuantity:0
    });
    const group = groups.get(line.id);
    group.lines.push(line);
    group.targetQuantity += line.targetQuantity;
    group.producedQuantity += line.producedQuantity;
    if (line.status === MANUFACTURING_ORDERS.openStatus) group.status = line.status;
  });
  return Array.from(groups.values());
}

function salesOrderManufacturingFingerprint_(lines) {
  return JSON.stringify(lines.map(line => [normalizeKey_(line.sku), line.quantity,
    line.salesOrderLineIds.slice().sort(), line.description || ''])
    .sort((a,b) => a[0].localeCompare(b[0])));
}

const MES_PENDING_HIDDEN_LINES_PREFIX_ = 'MES_PENDING_HIDDEN_LINES_V1_';

function pendingSalesOrderId_(value) {
  const id = safeStr_(value);
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(id) ? id : '';
}

function pendingSalesOrderHiddenIds_(orderId) {
  const raw = PropertiesService.getScriptProperties().getProperty(MES_PENDING_HIDDEN_LINES_PREFIX_ + orderId);
  if (!raw) return new Set();
  const ids = JSON.parse(raw);
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !pendingSalesOrderId_(id))) {
    throw new Error('No se pudo leer la visibilidad de las líneas de este pedido en el MES.');
  }
  return new Set(ids);
}

function pendingSalesOrderLock_() {
  return LockService.getDocumentLock() || LockService.getScriptLock();
}

function pendingSalesOrderQuantity_(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return NaN;
  if (!safeStr_(value)) return NaN;
  return Number(safeStr_(value).replace(',', '.'));
}

/** Calcula pendientes por línea sin asignar expediciones a un color por la posición en el array. */
function resolvePendingSalesOrderSku_(source, shipped) {
  const unresolved = () => source.map(() => null);
  if (!shipped.length || shipped.some(row => !Number.isFinite(row.pending) || row.pending < 0 ||
    (row.hasTotal && (!Number.isFinite(row.total) || row.total < 0 || row.pending > row.total)))) return unresolved();
  const orderedTotal = source.reduce((sum, row) => sum + row.orderedQuantity, 0);
  const pendingTotal = shipped.reduce((sum, row) => sum + row.pending, 0);
  const totalsKnown = shipped.every(row => row.hasTotal);
  if (pendingTotal > orderedTotal || (totalsKnown && shipped.reduce((sum, row) => sum + row.total, 0) !== orderedTotal)) return unresolved();

  const byId = new Map(shipped.filter(row => row.lineId).map(row => [row.lineId, row]));
  if (byId.size === shipped.length && byId.size === source.length && source.every(row => row.lineId && byId.has(row.lineId))) {
    return source.map(row => {
      const match = byId.get(row.lineId);
      return match.pending <= row.orderedQuantity && (!match.hasTotal || match.total === row.orderedQuantity) ? match.pending : null;
    });
  }
  // An ID mismatch can mean Holded is returning a previous revision.
  if (byId.size) return unresolved();
  if (source.length === 1) return [pendingTotal];
  if (pendingTotal === 0 || pendingTotal === orderedTotal) {
    return source.map(row => pendingTotal === 0 ? 0 : row.orderedQuantity);
  }
  if (!totalsKnown || shipped.length !== source.length) return unresolved();

  const buckets = new Map();
  shipped.forEach(row => {
    if (!buckets.has(row.total)) buckets.set(row.total, []);
    buckets.get(row.total).push(row.pending);
  });
  const expected = new Map();
  source.forEach(row => expected.set(row.orderedQuantity, (expected.get(row.orderedQuantity) || 0) + 1));
  if (Array.from(expected).some(([quantity, count]) => !buckets.has(quantity) || buckets.get(quantity).length !== count)) {
    return unresolved();
  }
  return source.map(row => {
    const matches = buckets.get(row.orderedQuantity);
    return matches.every(amount => amount === matches[0]) ? matches[0] : null;
  });
}

/** Conserva las líneas de venta; la OF conserva una fila por SKU para trazabilidad. */
function pendingSalesOrderSnapshot_(detail, catalog, pending, hidden) {
  const bySku = new Map(catalog.map(product => [normalizeKey_(product.sku), product]));
  const source = [];
  const seenIds = new Set(), duplicateIds = new Set();
  (Array.isArray(detail.products) ? detail.products : []).forEach((line, index) => {
    const product = bySku.get(normalizeKey_(line.sku));
    if (!product) return;
    const orderedQuantity = pendingSalesOrderQuantity_(line.units);
    if (!Number.isFinite(orderedQuantity) || orderedQuantity <= 0) return;
    const lineId = pendingSalesOrderId_(line.line_id || line.lineId);
    if (lineId && seenIds.has(lineId)) duplicateIds.add(lineId);
    if (lineId) seenIds.add(lineId);
    source.push({lineId, sku:product.sku, product:product.product || safeStr_(line.name),
      description:safeStr_(line.desc || line.description), orderedQuantity, index, quantity:null});
  });
  const buckets = new Map();
  source.forEach(row => {
    const sku = normalizeKey_(row.sku);
    if (!buckets.has(sku)) buckets.set(sku, []);
    buckets.get(sku).push(row);
  });
  buckets.forEach((rows, sku) => {
    const resolved = resolvePendingSalesOrderSku_(rows, pending.items.filter(x => x.sku === sku));
    rows.forEach((row, i) => { row.quantity = resolved[i]; });
  });
  const considered = source.filter(row => row.quantity !== 0);
  const sourceLines = [], hiddenLines = [], groups = new Map();
  let blockReason = '';
  considered.forEach(row => {
    const duplicated = duplicateIds.has(row.lineId);
    const isHidden = Boolean(row.lineId && !duplicated && hidden.has(row.lineId));
    if (duplicated) blockReason = 'Holded devolvió líneas duplicadas. Actualiza el pedido antes de crear la OF.';
    else if (row.quantity === null && !blockReason) {
      blockReason = 'No se puede confirmar el pendiente por línea en Holded. Revisa las expediciones o vuelve a actualizar.';
    }
    const canHide = Boolean(row.lineId && !duplicated && (isHidden || row.quantity !== null));
    const {index, ...entry} = row;
    (isHidden ? hiddenLines : sourceLines).push(Object.assign(entry, {canHide}));
    if (isHidden || row.quantity === null || duplicated) return;
    const sku = normalizeKey_(row.sku);
    if (!groups.has(sku)) groups.set(sku, {sku:row.sku,product:row.product,quantity:0,salesOrderLineIds:[],descriptions:[]});
    const group = groups.get(sku);
    group.quantity += row.quantity;
    group.salesOrderLineIds.push(row.lineId || safeStr_(detail.id) + ':' + index);
    if (row.description) group.descriptions.push(row.quantity + ' uds · ' + row.description);
  });
  const lines = Array.from(groups.values(), group => Object.assign(group, {description:group.descriptions.join(' / ')}));
  const signature = considered.map(row => [row.lineId, normalizeKey_(row.sku), row.description, row.orderedQuantity,
    row.quantity, Boolean(row.lineId && hidden.has(row.lineId)), row.lineId ? null : row.index]);
  return {sourceLines, hiddenLines, lines, canCreate:!blockReason && lines.length > 0, blockReason,
    fingerprint:JSON.stringify([salesOrderManufacturingFingerprint_(lines), signature])};
}

/** Oculta o restaura una línea localmente. Solo lectura en Holded y ninguna modificación de stock/OF. */
function setPendingSalesOrderLineHidden(input) {
  assertLotsWebAppAccess_();
  const data = input || {};
  const salesOrderId = pendingSalesOrderId_(data.salesOrderId), lineId = pendingSalesOrderId_(data.lineId);
  if (!salesOrderId || !lineId || typeof data.hidden !== 'boolean') throw new Error('La línea de pedido no es válida.');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (data.hidden) {
    const detail = holdedRequest_('get', '/documents/salesorder/' + encodeURIComponent(salesOrderId));
    if (!detail || safeStr_(detail.id) !== salesOrderId || !Array.isArray(detail.products)) throw new Error('El pedido ha cambiado. Actualiza la lista.');
    const snapshot = pendingSalesOrderSnapshot_(detail, readManufacturingOrderCatalog_(ss), readSalesOrderPendingQuantities_(salesOrderId), new Set());
    if (!snapshot.sourceLines.some(row => row.lineId === lineId && row.canHide)) {
      throw new Error('La línea no está pendiente o Holded no permite identificarla. Actualiza la lista.');
    }
  }

  const lock = pendingSalesOrderLock_();
  lock.waitLock(15000);
  try {
    const orders = ss.getSheetByName(MANUFACTURING_ORDERS.ordersSheet);
    if (data.hidden && orders && orders.getDataRange().getValues().slice(1).some(row => safeStr_(row[15]) === salesOrderId)) {
      throw new Error('Este pedido ya tiene una OF. No se ha ocultado ninguna línea.');
    }
    const ids = pendingSalesOrderHiddenIds_(salesOrderId);
    if (data.hidden) ids.add(lineId); else ids.delete(lineId);
    const props = PropertiesService.getScriptProperties();
    const key = MES_PENDING_HIDDEN_LINES_PREFIX_ + salesOrderId;
    if (ids.size) {
      const stored = JSON.stringify(Array.from(ids).sort());
      if (stored.length > 7000) throw new Error('Se alcanzó el límite de líneas ocultas de este pedido.');
      props.setProperty(key, stored);
    } else props.deleteProperty(key);
    return {ok:true, hidden:data.hidden, salesOrderId, lineId};
  } finally { lock.releaseLock(); }
}

/** El estado comercial de Holded no determina las cantidades por fabricar. */
function readSalesOrderPendingQuantities_(salesOrderId) {
  const response = holdedV2Request_('get', '/sales-orders/' + encodeURIComponent(salesOrderId) + '/shipped-items');
  if (!response || !Array.isArray(response.items)) {
    throw new Error('Holded no devolvió las cantidades pendientes de este pedido.');
  }
  return {items:response.items.filter(item => item && typeof item === 'object').map(item => {
    const hasTotal = item.total !== undefined && item.total !== null;
    return {
      lineId:pendingSalesOrderId_(item.line_id || item.lineId || item.sales_order_line_id || item.salesOrderLineId),
      sku:normalizeKey_(item.sku),
      pending:pendingSalesOrderQuantity_(item.pending),
      total:pendingSalesOrderQuantity_(item.total), hasTotal
    };
  })};
}

/** Crea todas las referencias de un pedido con una única numeración de OF. */
function createManufacturingOrderFromSalesOrder(input) {
  assertLotsWebAppAccess_();
  const data = input || {};
  const salesOrderId = pendingSalesOrderId_(data.salesOrderId);
  if (!salesOrderId) throw new Error('Selecciona un pedido de venta.');
  const detail = holdedRequest_('get', '/documents/salesorder/' + encodeURIComponent(salesOrderId));
  if (!detail || safeStr_(detail.id) !== salesOrderId || !Array.isArray(detail.products)) {
    throw new Error('El pedido no está disponible en Holded. Actualiza la lista.');
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ensureManufacturingOrderSheets_(ss);
  const catalog = readManufacturingOrderCatalog_(ss);
  const pending = readSalesOrderPendingQuantities_(salesOrderId);
  const reference = safeStr_(data.reference).slice(0,160);
  const lock = pendingSalesOrderLock_();
  let id, lines;
  lock.waitLock(15000);
  try {
    const snapshot = pendingSalesOrderSnapshot_(detail, catalog, pending, pendingSalesOrderHiddenIds_(salesOrderId));
    if (snapshot.blockReason) throw new Error(snapshot.blockReason);
    if (!data.fingerprint || data.fingerprint !== snapshot.fingerprint) {
      throw new Error('Las piezas del pedido han cambiado. Actualiza los pedidos y revisa la OF antes de crearla.');
    }
    if (!snapshot.canCreate) throw new Error('El pedido no contiene líneas visibles pendientes de fabricar con gestión por lotes.');
    lines = snapshot.lines;
    const validated = lines.map(line => validateManufacturingOrderInput_({
      client:safeStr_(detail.contactName), clientId:safeStr_(detail.contact),
      sku:line.sku, product:line.product, targetQuantity:line.quantity,
      color:'', targetDate:safeStr_(data.targetDate), status:MANUFACTURING_ORDERS.openStatus,
      notes:[line.description,safeStr_(data.notes)].filter(Boolean).join(' · '),
      salesOrderNumber:safeStr_(detail.docNumber), salesOrderId,
      salesOrderLineId:line.salesOrderLineIds[0], salesOrderQuantity:line.quantity
    }));
    const existing = sheets.orders.getDataRange().getValues().slice(1);
    if (existing.some(row => safeStr_(row[15]) === salesOrderId)) {
      throw new Error('Este pedido ya tiene una OF. Actualiza la lista; no se ha creado otra.');
    }
    const imported = readImportedSalesOrderLineIds_(sheets.orders);
    if (lines.some(line => line.salesOrderLineIds.some(lineId => imported.has(lineId)))) {
      throw new Error('Alguna línea ya tiene OF. Revisa la planificación existente antes de agrupar el pedido.');
    }
    const now = new Date(), user = getManufacturingOrderUser_();
    id = nextManufacturingOrderId_(sheets.orders, now.getFullYear());
    const rows = validated.map((line,index) => [
      id,line.client,line.sku,line.product,line.targetQuantity,line.color,line.targetDate || '',
      line.status,line.notes,now,now,user,user,line.clientId,line.salesOrderNumber,
      salesOrderId,line.salesOrderLineId,line.salesOrderQuantity,
      buildFinishedProductLotName_(line.sku,line.targetDate || now,id),
      'OFF','','','','','','','','',reference,
      JSON.stringify(lines[index].salesOrderLineIds),'PENDIENTE',''
    ]);
    // Una única escritura de filas después de validar todo; reintentos no duplican OF.
    sheets.orders.getRange(sheets.orders.getLastRow()+1,1,rows.length,rows[0].length).setValues(rows);
  } finally { lock.releaseLock(); }
  const lots = lines.map(line => {
    try {
      const result = ensureManufacturingOrderFinishedLot(id,line.sku);
      return {sku:line.sku,ok:true,finishedLot:result.finishedLot};
    } catch (error) {
      return {sku:line.sku,ok:false,error:error.message || String(error)};
    }
  });
  return {ok:true,id,lineCount:lines.length,lotCreated:lots.every(l=>l.ok),lots};
}

function setManufacturingLotState_(orderId, sku, state, detail) {
  const lock = LockService.getDocumentLock();
  lock.waitLock(15000);
  try {
    const sheets = ensureManufacturingOrderSheets_(SpreadsheetApp.getActiveSpreadsheet());
    const rows = sheets.orders.getDataRange().getValues();
    const indices = rows.map((r,i)=>i).filter(i=>i>0 && safeStr_(rows[i][0])===safeStr_(orderId) &&
      normalizeKey_(rows[i][2])===normalizeKey_(sku));
    if (indices.length !== 1) throw new Error('No encuentro una línea única para guardar el estado del lote.');
    sheets.orders.getRange(indices[0]+1,31,1,2).setValues([[state,safeStr_(detail).slice(0,500)]]);
  } finally { lock.releaseLock(); }
}
