const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2]||'LotsWebAppPage.html','utf8');
assert.ok(!/navWarehouse|warehouseView|warehouseFrame|loadWarehouse|warehouse-open/.test(html),'El almacén se abre desde el menú lateral del sitio, no desde trazabilidad');
const elements=new Map();
function el(id){assert.ok(html.includes('id="'+id+'"'),'Existe el elemento '+id);if(!elements.has(id))elements.set(id,{hidden:false,active:false,classList:{toggle(_,v){elements.get(id).active=v}},focus(){}});return elements.get(id)}
let salesLoads=0;
const ctx=vm.createContext({el,clearNotice(){},ordersData:{},salesData:{},loadOrders(){throw Error('No recargar OF existentes')},loadSalesOrders(){salesLoads++},setTimeout:f=>f()});
const code=html.split('\n').filter(l=>/^\s*function showView\(/.test(l)).join('\n');assert.ok(code);vm.runInContext(code,ctx);
for(const view of ['lots','sales','orders','trace']){
 ctx.showView(view);
 for(const name of ['lots','sales','orders','trace']){assert.equal(el(name+'View').hidden,name!==view);assert.equal(el('nav'+name[0].toUpperCase()+name.slice(1)).active,name===view)}
}
assert.equal(salesLoads,1,'Entrar a pedidos refresca sus datos');
ctx.showView('sales');
assert.equal(salesLoads,2,'Volver desde otra vista refresca pedidos');
ctx.showView('sales');
assert.equal(salesLoads,2,'Permanecer en pedidos no repite la carga');
for(const block of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)){if(block[1].trim())new vm.Script(block[1].replace(/<\?[\s\S]*?\?>/g,'""'));}
console.log('MES: cuatro apartados de producción/trazabilidad, sin pestaña ni iframe del almacén. Navegación y sintaxis correctas.');
