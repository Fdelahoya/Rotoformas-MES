const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
class Sheet {
  constructor(name,rows=[]){this.name=name;this.rows=rows;this.maxColumns=26;this.writes=0;}
  getLastRow(){return this.rows.length;}
  getLastColumn(){return Math.max(0,...this.rows.map(r=>r.length));}
  getMaxColumns(){return this.maxColumns;}
  insertColumnsAfter(n,more){this.maxColumns+=more;}
  setFrozenRows(){}
  getDataRange(){return {getValues:()=>this.rows.map(r=>r.slice())};}
  getRange(row,col,height=1,width=1){const self=this;return {
    getValues(){return Array.from({length:height},(_,i)=>Array.from({length:width},(_,j)=>self.rows[row-1+i]?.[col-1+j]??''));},
    setValues(values){self.writes++;values.forEach((r,i)=>{self.rows[row-1+i]||=[];r.forEach((v,j)=>self.rows[row-1+i][col-1+j]=v)});return this;},
    setValue(v){return this.setValues([[v]])},setFontWeight(){return this}
  }}
  appendRow(row){this.rows.push(row);this.writes++;}
  deleteRow(row){this.rows.splice(row-1,1);}
}
const sheets=new Map(),ss={getSheetByName:n=>sheets.get(n)||null,insertSheet:n=>{const s=new Sheet(n);sheets.set(n,s);return s}};
let locked=false;
const lock={waitLock(){assert(!locked,'nested document lock');locked=true},releaseLock(){locked=false}};
const norm=v=>String(v??'').trim().toLowerCase();
const c=vm.createContext({console,Date,Map,Set,Number,JSON,
  safeStr_:v=>String(v??'').trim(),normalizeKey_:norm,numberOrZero_:v=>Number(v)||0,
  SpreadsheetApp:{getActiveSpreadsheet:()=>ss},LockService:{getDocumentLock:()=>lock,getScriptLock:()=>lock},
  Session:{getActiveUser:()=>({getEmail:()=> 'test@example.test'}),getScriptTimeZone:()=> 'Europe/Madrid'},
  Utilities:{formatDate:(date,tz,fmt)=>fmt==='MMyyyy'?'112026':date instanceof Date?date.toISOString().slice(0,10):String(date)},
  formatLotsDate_:v=>v?new Date(v).toISOString():'',assertLotsWebAppAccess_:()=>{},
  LOTS_APP:{activeSheet:'Lotes activos'},CONFIG:{productMasterSheet:'master'}});
for(const f of ['MultiPieceOrders.gs','ManufacturingOrders.gs','PigmentOrders.gs','HardwareBridge.gs'])vm.runInContext(fs.readFileSync(f,'utf8'),c);
c.readPremiumManufacturingClients_=()=>[];
const catalog=[{sku:'CODO 90',product:'Codo 90°'},{sku:'TRAMO',product:'Tramo recto'}];
c.readManufacturingOrderCatalog_=()=>catalog;
c.readManufacturingTheoreticalWeight_=(ss,sku)=>sku==='CODO 90'?8:12;
c.readRecycledSkuList_=()=>new Set();
c.readMesRecipes_=()=>({'codo 90':[{componentSku:'PE NATURAL',quantity:8}],tramo:[{componentSku:'PE NATURAL',quantity:12}]});
const detail={id:'SALE208',docNumber:'SO260208',contact:'CLIENT',contactName:'Cliente <prueba>',status:0,
  products:[{line_id:'L1',sku:'CODO 90',units:2,desc:'Verde'},{line_id:'L2',sku:'CODO 90',units:2,desc:'Amarillo'},
    {line_id:'L3',sku:'TRAMO',units:2},{line_id:'L4',sku:'ACCESORIO COMPRADO',units:5}]};
const materials=[{id:'PE',sku:'PE NATURAL',kind:'lots',lots:[{id:'A',sku:'PE A'},{id:'B',sku:'PE B'}]}];
const nonLotOnly={id:'SALE219',docNumber:'SO260219',products:[{line_id:'L9',sku:'ACCESORIO COMPRADO',units:3}]};
const docs=[detail,nonLotOnly];
c.holdedRequest_=(method,path)=>{
  assert.equal(method,'get','Holded is read-only in fixtures');
  if(path==='/products')return materials;
  if(path.includes('?sort'))return docs;
  return docs.find(d=>path.endsWith('/'+d.id));
};
const rowsV2=[
  {sku:'CODO 90',total:2,sent:0,pending:2},{sku:'CODO 90',total:2,sent:0,pending:2},
  {sku:'TRAMO',total:2,sent:0,pending:2},{sku:'ACCESORIO COMPRADO',total:5,sent:0,pending:5}
];
let shipments=rowsV2;
c.holdedV2Request_=(method,path)=>{
  assert.equal(method,'get');
  if(path==='/sales-orders/SALE219/shipped-items')return {items:[{sku:'ACCESORIO COMPRADO',total:3,sent:0,pending:3}]};
  assert.equal(path,'/sales-orders/SALE208/shipped-items');
  return {items:shipments};
};
const settings=new Map();
c.PropertiesService={getScriptProperties:()=>({
  getProperty:k=>settings.get(k)??null,
  getProperties:()=>Object.fromEntries(settings),
  setProperty(k,v){assert(locked);settings.set(k,v);return this},
  deleteProperty(k){assert(locked);settings.delete(k);return this}
})};
let lotAttempts=[],failSku='TRAMO';
c.createFinishedProductLot_=(id,sku)=>{
  lotAttempts.push([id,sku]);if(sku===failSku)throw Error('Holded temporal');
  const o=c.selectManufacturingOrderLine_(c.readManufacturingOrders_(sheets.get('Ordenes Fabricacion'),sheets.get('Fabricaciones OF')),id,sku);
  return {finishedLot:o.finishedLot,action:'LOTE_CREADO'};
};
const byPending=()=>c.getPremiumSalesOrderProposals().proposals;
const makeFrom=p=>({salesOrderId:'SALE208',fingerprint:p.fingerprint,reference:'Parque Norte',targetDate:'2026-11-15'});
const sourceRows=p=>Array.from(p.sourceLines,x=>[x.lineId,x.description,x.quantity]);
assert.deepEqual(sourceRows(byPending()[0]),[['L1','Verde',2],['L2','Amarillo',2],['L3','',2]]);
assert.equal(byPending().length,1,'non-lot-only orders are not shown');
const beforeHide=makeFrom(byPending()[0]);
assert.throws(()=>c.setPendingSalesOrderLineHidden({salesOrderId:'SALE208',lineId:'L4',hidden:true}),/lote|línea/i);
c.setPendingSalesOrderLineHidden({salesOrderId:'SALE208',lineId:'L1',hidden:true});
assert.deepEqual(sourceRows(byPending()[0]),[['L2','Amarillo',2],['L3','',2]]);
assert.deepEqual(Array.from(byPending()[0].hiddenLines,l=>l.lineId),['L1']);
assert.equal(byPending()[0].lines.find(l=>l.sku==='CODO 90').quantity,2,'hidden source not silently included in OF');
assert.throws(()=>c.createManufacturingOrderFromSalesOrder(beforeHide),/cambiado|actualiza/i);
c.setPendingSalesOrderLineHidden({salesOrderId:'SALE208',lineId:'L2',hidden:true});
c.setPendingSalesOrderLineHidden({salesOrderId:'SALE208',lineId:'L3',hidden:true});
assert.equal(byPending()[0].sourceLines.length,0);
assert.equal(byPending()[0].hiddenLines.length,3,'all-hidden order still available to restore');
assert.equal(byPending()[0].canCreate,false);
for(const lineId of ['L1','L2','L3'])c.setPendingSalesOrderLineHidden({salesOrderId:'SALE208',lineId,hidden:false});
assert.equal(byPending()[0].canCreate,true);
const previousDetail=detail.products;
const unsplit={line_id:'L1',sku:'CODO 90',units:4,desc:'Verde / Amarillo'};
detail.products=[unsplit,...previousDetail.slice(2)];
shipments=[{sku:'CODO 90',total:4,pending:4},...rowsV2.slice(2)];
const beforeEdit=makeFrom(byPending()[0]);
assert.deepEqual(sourceRows(byPending()[0]),[['L1','Verde / Amarillo',4],['L3','',2]]);
detail.products=previousDetail;shipments=rowsV2;
assert.deepEqual(sourceRows(byPending()[0]),[['L1','Verde',2],['L2','Amarillo',2],['L3','',2]]);
assert.throws(()=>c.createManufacturingOrderFromSalesOrder(beforeEdit),/cambiado|actualiza/i);
shipments=[rowsV2[0],{sku:'CODO 90',total:2,sent:1,pending:1},...rowsV2.slice(2)];
assert.equal(byPending()[0].canCreate,false,'do not attribute unknown partially shipped quantities by position');
assert.match(byPending()[0].blockReason,/expedici|pendiente|Holded/i);
shipments=rowsV2;
// Same pattern as an edited single line split into 1/5/5 colours; no real client data.
detail.products=[{line_id:'L1',sku:'CODO 90',units:1,desc:'Verde'},
  {line_id:'L2',sku:'CODO 90',units:5,desc:'Blanco'},
  {line_id:'L5',sku:'CODO 90',units:5,desc:'Amarillo'},...previousDetail.slice(2)];
shipments=[{sku:'CODO 90',total:1,pending:1},{sku:'CODO 90',total:5,pending:5},
  {sku:'CODO 90',total:5,pending:5},...rowsV2.slice(2)];
assert.deepEqual(sourceRows(byPending()[0]),[['L1','Verde',1],['L2','Blanco',5],['L5','Amarillo',5],['L3','',2]]);
const allThree=makeFrom(byPending()[0]);
c.setPendingSalesOrderLineHidden({salesOrderId:'SALE208',lineId:'L2',hidden:true});
assert.equal(byPending()[0].lines.find(l=>l.sku==='CODO 90').quantity,6);
assert.throws(()=>c.createManufacturingOrderFromSalesOrder(allThree),/cambiado/i);
c.setPendingSalesOrderLineHidden({salesOrderId:'SALE208',lineId:'L2',hidden:false});
detail.products=previousDetail;shipments=rowsV2;
// A hide by another session just as the creator obtains the lock changes the accepted fingerprint.
const originalLockWait=lock.waitLock, beforeConcurrentHide=makeFrom(byPending()[0]);
lock.waitLock=()=>{originalLockWait.call(lock);settings.set('MES_PENDING_HIDDEN_LINES_V1_SALE208','["L2"]')};
assert.throws(()=>c.createManufacturingOrderFromSalesOrder(beforeConcurrentHide),/cambiado/i);
lock.waitLock=originalLockWait;settings.clear();
const broken={id:'MISSING'}, nonLotBatch=Array.from({length:51},(_,i)=>({...nonLotOnly,id:'NOTLOT'+i}));
docs.unshift(broken,...nonLotBatch);
const checked=c.getPremiumSalesOrderProposals();
assert.equal(checked.skippedOrderCount,1,'missing order reported without blocking others');
assert.equal(checked.proposals.length,1,'lot order still visible beyond first 50');
docs.splice(0,1+nonLotBatch.length);
c.assertLotsWebAppAccess_=()=>{throw Error('ACCESO NO AUTORIZADO')};
assert.throws(()=>c.setPendingSalesOrderLineHidden({salesOrderId:'SALE208',lineId:'L1',hidden:true}),/ACCESO NO AUTORIZADO/);
c.assertLotsWebAppAccess_=()=>{};
const proposals=c.getPremiumSalesOrderProposals().proposals;
assert.equal(proposals.length,1);assert.equal(proposals[0].lines.length,2);assert.equal(proposals[0].lines[0].quantity,4);
assert.match(proposals[0].lines[0].description,/Verde.*Amarillo/);
const input={salesOrderId:'SALE208',fingerprint:proposals[0].fingerprint,reference:'Parque Norte',targetDate:'2026-11-15'};
assert.throws(()=>c.createManufacturingOrderFromSalesOrder({...input,fingerprint:'stale'}),/han cambiado/);
const created=c.createManufacturingOrderFromSalesOrder(input),id=created.id;
assert.equal(created.lineCount,2);assert.equal(created.lotCreated,false);
const orderSheet=sheets.get('Ordenes Fabricacion'),production=sheets.get('Fabricaciones OF'),quality=sheets.get('Pesajes calidad');
assert.equal(orderSheet.rows.length,3);assert.equal(orderSheet.rows[1].length,32);assert.equal(orderSheet.rows[1][0],orderSheet.rows[2][0]);
assert.notEqual(orderSheet.rows[1][18],orderSheet.rows[2][18]);
assert.equal(orderSheet.rows[1][30],'LISTO');assert.equal(orderSheet.rows[2][30],'ERROR');
assert.deepEqual([...c.readImportedSalesOrderLineIds_(orderSheet)].sort(),['L1','L2','L3']);
assert.equal(c.getPremiumSalesOrderProposals().proposals.length,0);
assert.throws(()=>c.createManufacturingOrderFromSalesOrder(input),/ya tiene una OF/);assert.equal(orderSheet.rows.length,3);
assert.throws(()=>c.recordPlantManufacturingPieceWeight({orderId:id,operator:'Emilio',actualWeight:8}),/Selecciona el modelo/);
assert.throws(()=>c.recordPlantManufacturingPieceWeight({orderId:id,sku:'OTRO',operator:'Emilio',actualWeight:8}),/No encuentro/);
assert.throws(()=>c.recordPlantManufacturingPieceWeight({orderId:id,sku:'TRAMO',operator:'Emilio',actualWeight:12}),/pendiente/);
assert.throws(()=>c.recordPlantManufacturingPieceWeight({orderId:id,sku:'CODO 90',operator:'Emilio',actualWeight:8}),/Materias primas pendientes/);assert.equal(quality.rows.length,1);
failSku='';c.ensureManufacturingOrderFinishedLot(id,'TRAMO');assert.equal(orderSheet.rows[2][30],'LISTO');
assert.equal(orderSheet.rows.length,3);
c.setOrderPigment({orderId:id,sku:'CODO 90',mode:'OFF',peProductId:'PE',peLotId:'A'});
c.setOrderPigment({orderId:id,sku:'TRAMO',mode:'OFF',peProductId:'PE',peLotId:'B'});
assert.equal(orderSheet.rows[1][26],'A');assert.equal(orderSheet.rows[2][26],'B');
const before=orderSheet.writes;
assert.throws(()=>c.setOrderPigment({orderId:id,mode:'OFF',peProductId:'PE',peLotId:'B'}),/Selecciona el modelo/);
assert.equal(orderSheet.writes,before);
const originalWait=lock.waitLock;lock.waitLock=()=>{orderSheet.rows[1][26]=''};
assert.throws(()=>c.recordPlantManufacturingPieceWeight({orderId:id,sku:'CODO 90',operator:'Emilio',actualWeight:8}),/Materias primas pendientes/);assert.equal(quality.rows.length,1);lock.waitLock=originalWait;orderSheet.rows[1][26]='A';
const a=c.recordPlantManufacturingPieceWeight({orderId:id,sku:'CODO 90',operator:'Emilio',actualWeight:'8,1'});
const b=c.recordPlantManufacturingPieceWeight({orderId:id,sku:'TRAMO',operator:'Emilio',actualWeight:12});
assert.equal(a.theoreticalWeight,8);assert.equal(b.theoreticalWeight,12);assert.equal(a.pieceNumber,1);assert.equal(b.pieceNumber,2);
assert.equal(a.quality.measured,1);assert.equal(b.quality.measured,1);assert.notEqual(a.finishedLot,b.finishedLot);
// Hardware remains compatible with its existing OF|Pnumber identity and validates the selected SKU.
c.hardwareEnabled_=()=>true;c.hardwareSpreadsheet_=()=>ss;c.hardwareQrUrl_=lot=>'https://qr.example.test/'+encodeURIComponent(lot);
const ja=c.queuePlantLabelJob(id,a.pieceNumber,a.sku),jb=c.queuePlantLabelJob(id,b.pieceNumber,b.sku);
assert.notEqual(ja.jobId,jb.jobId);assert.notEqual(ja.url,jb.url);
assert.equal(c.queuePlantLabelJob(id,b.pieceNumber,b.sku).existing,true);
assert.throws(()=>c.queuePlantLabelJob(id,a.pieceNumber,b.sku),/modelo seleccionado/);
assert.equal(sheets.get('Trabajos equipos').rows.length,3);assert.equal(quality.rows.length,3);
const p=[{sku:'CODO 90',units:2,materialSku:'PE NATURAL',realWeight:16},{sku:'TRAMO',units:1,materialSku:'PE NATURAL',realWeight:12}];
c.syncManufacturingOrdersForShift_(ss,p,'2026-11-09','Mañana');
assert.equal(production.rows.length,3);assert.equal(production.rows[1][19],'A');assert.equal(production.rows[2][19],'B');
let lines=c.readManufacturingOrders_(orderSheet,production);
assert.equal(lines.find(o=>o.sku==='CODO 90').producedQuantity,2);assert.equal(lines.find(o=>o.sku==='TRAMO').producedQuantity,1);
assert.equal(c.getManufacturingOrdersData().summary.total,1);
const da=c.getManufacturingOrderDetail(id,'CODO 90'),db=c.getManufacturingOrderDetail(id,'TRAMO');
assert.equal(da.quality.measurements.length,1);assert.equal(db.quality.measurements.length,1);
assert.equal(da.productions.length,1);assert.equal(db.productions[0].sku,'TRAMO');
assert.equal(c.getTraceabilityRecord(id).selection,true);
assert.equal(c.getTraceabilityRecord(a.finishedLot).productions[0].sku,'CODO 90');
assert.equal(c.getTraceabilityRecord(b.finishedLot).quality.measurements[0].pieceNumber,2);
// Retrying a shift must recover each SKU's own snapshot, even though the OF number is shared.
c.setOrderPigment({orderId:id,sku:'CODO 90',mode:'OFF',peProductId:'PE',peLotId:'B'});
c.setOrderPigment({orderId:id,sku:'TRAMO',mode:'OFF',peProductId:'PE',peLotId:'A'});
c.syncManufacturingOrdersForShift_(ss,p,'2026-11-09','Mañana');
assert.equal(production.rows[1][19],'A');assert.equal(production.rows[2][19],'B');
assert.equal(c.readManufacturingOrders_(orderSheet,production).find(o=>o.sku==='CODO 90').producedQuantity,2);
// The public list exposes counts, never measurement details or author emails.
const publicRows=c.getPlantWeightOrders().orders;
assert.equal(publicRows.length,2);assert.equal(publicRows[0].reference,'Parque Norte');
assert.equal(publicRows[0].quality.measurements,undefined);assert.equal(publicRows[0].createdBy,undefined);
// Shared header edits preserve sibling quantities, recipes and all issued lots.
const originalLots=orderSheet.rows.slice(1).map(r=>r[18]);
c.updateManufacturingOrder(id,{lineSku:'TRAMO',sku:'TRAMO',product:'Tramo recto',targetQuantity:3,status:'ABIERTA',reference:'Parque Sur',targetDate:'2026-11-16',color:'Blanco',notes:'Instrucción'});
assert.equal(orderSheet.rows[1][4],4);assert.equal(orderSheet.rows[2][4],3);
assert(orderSheet.rows.slice(1).every(r=>r[28]==='Parque Sur'));assert.deepEqual(orderSheet.rows.slice(1).map(r=>r[18]),originalLots);
assert.throws(()=>c.updateManufacturingOrder(id,{lineSku:'TRAMO',sku:'OTRO'}),/no se puede cambiar/);
// Legacy single-product OF can still be accessed by ID with no SKU argument.
const legacy=orderSheet.rows[1].slice(0,28);legacy[0]='OF-2026-0099';legacy[18]='LOTE-ANTIGUO';legacy[15]='OLD';legacy[16]='OLD-LINE';orderSheet.appendRow(legacy);
const old=c.recordPlantManufacturingPieceWeight({orderId:legacy[0],operator:'Emilio',actualWeight:8});assert.equal(old.finishedLot,'LOTE-ANTIGUO');
assert.equal(c.getTraceabilityRecord('LOTE-ANTIGUO').order.id,legacy[0]);
// Same SKU in two open OFs never silently chooses the first.
const oldLength=production.rows.length;
assert.throws(()=>c.syncManufacturingOrdersForShift_(ss,p,'2026-11-10','Mañana'),/varias OF/);
assert.equal(production.rows.length,oldLength);
console.log('PASS: grouped creation, repeated SKU/colors, duplicate/stale import guards, partial lot retry, material isolation, per-model weights/traceability, unique hardware jobs, exact retry snapshots, shared header, legacy QR and ambiguous production guard.');
