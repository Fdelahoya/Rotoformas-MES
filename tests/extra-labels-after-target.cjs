const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2]||__dirname+'/../ManufacturingOrders.gs','utf8');
let locked=false,writes=0,rows=[[],['','operator','OF7','LOT','BOCA SALIDA-N','Boca Salida',1,100,100,0,0,'CONFORME']];
const order={id:'OF7',sku:'BOCA SALIDA-N',product:'Boca Salida',finishedLot:'LOT',targetQuantity:1,status:'ABIERTA',lotState:'LISTO'};
const quality={getDataRange:()=>({getValues:()=>rows}),appendRow:r=>{assert(locked);rows.push(r);writes++}};
const ctx=vm.createContext({Map,Set,Date,console,
 safeStr_:v=>String(v??'').trim(),normalizeKey_:v=>String(v??'').trim().toUpperCase(),numberOrZero_:v=>Number(v)||0,
 SpreadsheetApp:{getActiveSpreadsheet:()=>({})},LockService:{getDocumentLock:()=>({waitLock(){locked=true},releaseLock(){locked=false}})},
 formatLotsDate_:()=>'',manufacturingMaterialsState_:()=>({ready:true})});
vm.runInContext(source,ctx);
Object.assign(ctx,{ensureManufacturingOrderSheets_:()=>({quality}),readManufacturingOrders_:()=>[order],
 selectManufacturingOrderLine_:()=>order,assertManufacturingMaterialsReady_:()=>{},readManufacturingTheoreticalWeight_:()=>100,
 getManufacturingQualityData_:()=>({})});
for(const [weight,expectedResult,piece,accepted] of [[100,'CONFORME',2,2],[104,'ALERTA',3,3],[110,'NO CONFORME',4,3]]){
 const result=ctx.recordPlantManufacturingPieceWeight({orderId:'OF7',sku:order.sku,actualWeight:weight,operator:'Operario'});
 assert.equal(result.ok,true);assert.equal(result.result,expectedResult);assert.equal(result.pieceNumber,piece);
 assert.equal(result.finishedLot,'LOT');assert.equal(result.sku,order.sku);
 const counted=ctx.withManufacturingAcceptedCounts_([order],quality)[0];
 assert.equal(counted.producedQuantity,1,'visible count remains at target');
 assert.equal(counted.acceptedWeightQuantity,accepted,'history retains every accepted weighing');
 assert.equal(counted.excessQuantity,accepted-1,'excess separately excludes rejected pieces');
 assert.equal(counted.pendingQuantity,0);assert.equal(counted.progress,100);assert.equal(locked,false);
}
ctx.SpreadsheetApp.getActiveSpreadsheet=()=>({getSheetByName:()=>quality});
const plant=ctx.getPlantWeightOrders().orders[0];
assert.equal(plant.excessQuantity,2,'plant RPC transmits accepted excess');
assert.equal(plant.producedQuantity,1);
assert.equal(writes,3);assert.equal(rows.length,5,'previous weighing is not overwritten');
order.status='CERRADA';
assert.throws(()=>ctx.recordPlantManufacturingPieceWeight({orderId:'OF7',actualWeight:100,operator:'Operario'}),/cerrada/);
assert.equal(writes,3,'closed OF restriction remains');
order.status='ABIERTA';
assert.throws(()=>ctx.recordPlantManufacturingPieceWeight({orderId:'OF7',actualWeight:0,operator:'Operario'}),/mayor que cero/);
assert.equal(writes,3);
console.log('PASS: extra accepted weighings return new label identities after target; capped display, rejected exclusions, unique piece numbers, closed-order and invalid-weight checks preserved.');

