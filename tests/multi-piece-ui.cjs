const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
function ui(file){
  const html=fs.readFileSync(file,'utf8');
  const code=html.match(/<script>\s*([\s\S]*)<\/script>/)[1].replace(/<\?!= JSON.stringify\(initialTraceabilityReference\) \?>/,'""');
  const elements={};const el=id=>elements[id]||(elements[id]={value:'',textContent:'',innerHTML:'',style:{},setAttribute(){},classList:{toggle(){}},focus(){},addEventListener(){},showModal(){this.open=true},close(){this.open=false},reset(){}});
  let captured=[];const runner=new Proxy({withSuccessHandler(fn){this.success=fn;return this},withFailureHandler(fn){this.failure=fn;return this}},{get(t,k){return k in t?t[k]:(...args)=>captured.push({method:k,args})}});
  const c=vm.createContext({document:{getElementById:el},google:{script:{run:runner}},Intl,Date,Map,JSON,setTimeout(){},scrollTo(){},window:{scrollTo(){}}});vm.runInContext(code,c);return {c,el,runner,captured};
}
const fixture=[
  {id:'OF-1',sku:'CODO "90"',product:'Codo <90>',client:'Cliente A',salesOrderNumber:'SO208',reference:'Parque Norte',status:'ABIERTA',finishedLot:'L-A',theoreticalWeight:8,targetQuantity:4,producedQuantity:2,quality:{measured:3}},
  {id:'OF-1',sku:'TRAMO',product:'Tramo',client:'Cliente A',salesOrderNumber:'SO208',reference:'Parque Norte',status:'ABIERTA',finishedLot:'L-B',theoreticalWeight:12,targetQuantity:2,producedQuantity:0,quality:{measured:0}},
  {id:'OF-2',sku:'CODO "90"',product:'Codo <90>',client:'Cliente A',salesOrderNumber:'SO209',reference:'Parque Sur',status:'ABIERTA',finishedLot:'L-C',theoreticalWeight:8,targetQuantity:4,producedQuantity:0,quality:{measured:0}}
];
fixture.forEach(o=>o.materials={ready:true,pe:{sku:'PE NATURAL',lot:'PE-A'}});
let {c,el,runner,captured}=ui('PlantWeightPage.html');c.fixture={orders:fixture};vm.runInContext('data=fixture;render()',c);
assert.equal((el('orders').innerHTML.match(/<article/g)||[]).length,2);
assert.equal((el('orders').innerHTML.match(/>Pesar<\/button>/g)||[]).length,3);
assert.match(el('orders').innerHTML,/SO208/);assert.match(el('orders').innerHTML,/SO209/);
assert.match(el('orders').innerHTML,/Codo &lt;90&gt;/);assert.match(el('orders').innerHTML,/3 pesajes registrados/);
el('operator').value='Emilio';c.openWeightLine(1);assert.equal(el('orderId').value,'OF-1');assert.equal(el('lineSku').value,'TRAMO');
assert.match(el('context').innerHTML,/SO208/);assert.match(el('context').innerHTML,/12,0 kg/);
el('weight').value='12';c.saveWeight({preventDefault(){}});let call=captured.at(-1);
assert.equal(call.method,'recordPlantManufacturingPieceWeight');assert.equal(call.args[0].sku,'TRAMO');
c.openWeightLine(2);assert.equal(el('orderId').value,'OF-2');assert.match(el('context').innerHTML,/Parque Sur/);
c.openWeight('OF-1');assert.match(el('notice').textContent,/modelo/);
({c,el,runner,captured}=ui('LotsWebAppPage.html'));c.fixture={orders:fixture,summary:{open:2,closed:0,total:2},clients:[],catalog:[]};
el('orderStatus').value='ABIERTA';vm.runInContext('ordersData=fixture;renderOrders()',c);
assert.equal((el('ordersList').innerHTML.match(/<article/g)||[]).length,2);
c.orderLineAction('weight',1);assert.equal(el('weightSku').value,'TRAMO');
el('actualWeight').value='12';c.savePieceWeight({preventDefault(){}});assert.equal(captured.at(-1).args[0].sku,'TRAMO');
c.orderLineAction('materials',1);assert.deepEqual(Array.from(captured.at(-1).args),['OF-1','TRAMO']);
el('orderSearch').value='SO209';c.renderOrders();assert.equal((el('ordersList').innerHTML.match(/<article/g)||[]).length,1);assert(!el('ordersList').innerHTML.includes('SO208'));
c.renderTraceability({selection:true,orderId:'OF-1',lines:fixture.slice(0,2)});assert.match(el('traceResult').innerHTML,/Selecciona el modelo/);
// Every generated onclick parses, including lot recovery and detail's SKU argument.
el('orderSearch').value='';fixture[0].lotState='ERROR';c.renderOrders();
function checkHandlers(markup){for(const m of markup.matchAll(/onclick="([^"]*)"/g)){const js=m[1].replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>');new vm.Script(js)}}
checkHandlers(el('ordersList').innerHTML);
c.orderLineAction('detail',0);runner.success({order:fixture[0],productions:[],quality:{measurements:[],measured:0}});checkHandlers(el('orderDetail').innerHTML);
console.log('PASS: compact grouped cards, same customer/model in distinct orders, explicit SKU in weight/material actions, escaped display and handlers, order search and traceability model chooser.');

// Pending sibling cannot open weighing; ready sibling remains usable.
fixture[0].materials={ready:false};c.renderOrders();assert.match(el('ordersList').innerHTML,/Preparación: 1 de 2 líneas listas/);assert.match(el('ordersList').innerHTML,/Pendiente de materias primas/);el('weightDialog').open=false;c.openWeightDialog('OF-1',fixture[0].sku);assert.equal(el('weightDialog').open,false);c.openWeightDialog('OF-1','TRAMO');assert.equal(el('weightDialog').open,true);
({c,el}=ui('PlantWeightPage.html'));c.fixture={orders:fixture};vm.runInContext('data=fixture;render()',c);assert.match(el('orders').innerHTML,/Preparación: 1 de 2 líneas listas/);el('operator').value='Emilio';c.openWeightLine(0);assert(!el('weightDialog').open);c.openWeightLine(1);assert(el('weightDialog').open);assert(!el('orders').innerHTML.includes('Pigmento:'));
console.log('PASS: per-line readiness, blocked dialog entry, ready siblings and hidden untracked pigment.');

({c,el,runner,captured}=ui('LotsWebAppPage.html'));c.fixture={orders:fixture,summary:{open:2,closed:0,total:2}};el('orderStatus').value='ABIERTA';vm.runInContext('ordersData=fixture;orderPigmentData={order:fixture.orders[0]}',c);el('pigmentMode').value='OFF';el('peProduct').value='PE';el('peLot').value='A';c.saveOrderPigment();assert.equal(el('savePigmentButton').textContent,'Guardando…');const calls=captured.length;c.saveOrderPigment();assert.equal(captured.length,calls);runner.success({order:{...fixture[0],materials:{ready:true,pe:{sku:'PE NATURAL',lot:'A'}}}});assert.match(el('ordersList').innerHTML,/Preparación: 2 de 2 líneas listas/);assert.equal(captured.length,calls);assert.match(el('notice').textContent,/Materias primas guardadas/);console.log('PASS: save feedback, duplicate submit guard and targeted merge without catalog reload.');

fixture[0].instructions='2 azules + 1 blanco\n<texto>';({c,el}=ui('PlantWeightPage.html'));c.fixture={orders:fixture};vm.runInContext('data=fixture;render()',c);assert.match(el('orders').innerHTML,/Indicaciones de fabricación/);assert.match(el('orders').innerHTML,/2 azules \+ 1 blanco/);assert.match(el('orders').innerHTML,/&lt;texto&gt;/);assert.equal((el('orders').innerHTML.match(/Indicaciones de fabricación/g)||[]).length,1);console.log('PASS: manufacturing instructions visible per line, escaped and omitted when absent.');

({c,el,runner,captured}=ui('LotsWebAppPage.html'));
const source=(lineId,description,quantity)=>({lineId,sku:'TANQUE-1200',product:'Depósito',description,quantity,orderedQuantity:quantity,canHide:true});
const pendingFixture={generatedAt:'08:56',proposals:[
  {salesOrderId:'ORDER-A',salesOrderNumber:'SO123',client:'Cliente ficticio',fingerprint:'rev1',
    canCreate:true,sourceLines:[source('A','Verde',1),source('B','Blanco',5),source('C','Amarillo <especial>',5)],hiddenLines:[],
    lines:[{sku:'TANQUE-1200',quantity:11,description:'1 Verde / 5 Blanco / 5 Amarillo'}],
    excludedLines:[{sku:'PORTES',quantity:1}]},
  {salesOrderId:'ORDER-B',salesOrderNumber:'SO124',client:'Cliente ficticio',canCreate:false,sourceLines:[],hiddenLines:[source('D','Azul',3)],lines:[]}
]};
el('salesView').hidden=true;c.showView('sales');assert.equal(captured.at(-1).method,'getPremiumSalesOrderProposals');
const stale=runner.success;c.loadSalesOrders();runner.success(pendingFixture);
stale({generatedAt:'08:00',proposals:[]});assert.match(el('salesTimestamp').textContent,/08:56/);
let pendingMarkup=el('salesList').innerHTML;
assert.match(pendingMarkup,/Verde/);assert.match(pendingMarkup,/Blanco/);assert.match(pendingMarkup,/Amarillo &lt;especial&gt;/);
assert.equal((pendingMarkup.match(/<li>/g)||[]).length,3);assert.doesNotMatch(pendingMarkup,/SO124|PORTES|<especial>/);
checkHandlers(pendingMarkup);
c.openProposalForm(0);
assert.match(el('salesCreateLines').innerHTML,/11 uds/);
assert.doesNotMatch(el('salesCreateLines').innerHTML,/PORTES/);
c.setSalesLineVisibility(0,1,true);assert.equal(captured.at(-1).method,'setPendingSalesOrderLineHidden');
assert.equal(JSON.stringify(captured.at(-1).args[0]),JSON.stringify({salesOrderId:'ORDER-A',lineId:'B',hidden:true}));
runner.success();assert.equal(captured.at(-1).method,'getPremiumSalesOrderProposals');
const afterHide={...pendingFixture,proposals:[{...pendingFixture.proposals[0],fingerprint:'rev2',sourceLines:[source('A','Verde',1),source('C','Amarillo <especial>',5)],hiddenLines:[source('B','Blanco',5)],lines:[{sku:'TANQUE-1200',quantity:6}]},pendingFixture.proposals[1]]};
runner.success(afterHide);
const beforeSubmit=captured.length;c.saveSalesOrder({preventDefault(){}});
assert.equal(captured.length,beforeSubmit,'stale dialog must not submit');
assert.doesNotMatch(el('salesList').innerHTML,/Blanco|SO124/);
el('salesHiddenToggle').checked=true;c.toggleHiddenSalesOrders();
assert.match(el('salesList').innerHTML,/Blanco/);assert.match(el('salesList').innerHTML,/SO124/);
assert.match(el('salesList').innerHTML,/Restaurar/);
c.setSalesLineVisibility(1,0,false);
assert.equal(JSON.stringify(captured.at(-1).args[0]),JSON.stringify({salesOrderId:'ORDER-B',lineId:'D',hidden:false}));
runner.success();runner.success(pendingFixture);
c.showView('lots');const oldCalls=captured.length;c.showView('sales');assert.equal(captured.length,oldCalls+1,'re-entering sales loads fresh data');
console.log('PASS: pending sales source lines, reversible per-line visibility, latest refresh wins, no non-lot markup, and obsolete OF dialog cannot submit.');

// Excess stays separate from the capped target in every production view.
fixture[0].producedQuantity=fixture[0].targetQuantity;
fixture[0].excessQuantity=3;
({c,el}=ui('PlantWeightPage.html'));c.fixture={orders:fixture};
vm.runInContext('data=fixture;render()',c);
assert.match(el('orders').innerHTML,/4 \/ 4 fabricadas/);
assert.match(el('orders').innerHTML,/Exceso sobre objetivo: 3 uds/);
assert.equal((el('orders').innerHTML.match(/Exceso sobre objetivo:/g)||[]).length,1);
({c,el,runner}=ui('LotsWebAppPage.html'));c.fixture={orders:fixture,summary:{open:2,closed:0,total:2}};
el('orderStatus').value='ABIERTA';vm.runInContext('ordersData=fixture;renderOrders()',c);
assert.match(el('ordersList').innerHTML,/Exceso sobre objetivo: 3 uds/);
c.openDetail(fixture[0].id,fixture[0].sku);
runner.success({order:fixture[0],productions:[],quality:{measurements:[],measured:0}});
assert.match(el('orderDetail').innerHTML,/Exceso sobre objetivo: 3 uds/);
c.renderTraceability({order:fixture[0],productions:[],status:'ABIERTO',timeline:[],quality:{measurements:[],measured:0}});
assert.match(el('traceResult').innerHTML,/Exceso sobre objetivo: 3 uds/);
fixture[0].excessQuantity=0;c.renderOrders();
assert.doesNotMatch(el('ordersList').innerHTML,/Exceso sobre objetivo:/);
console.log('PASS: excess shown separately in plant, OF list, detail and traceability; omitted at zero.');
