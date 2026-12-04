const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const apiToken = 'a'.repeat(64);
let token = apiToken;
let email = '';
let lastRequest;
let status = 200;
let response = {ok: true, result: {id: 1}};
let writeFails = false;
const stored = {OTHER_PROPERTY: 'private'};
const page = name => ({
  name,
  setTitle() { return this; },
  addMetaTag() { return this; },
});
const context = vm.createContext({
  Session: {getActiveUser: () => ({getEmail: () => email})},
  PropertiesService: {getScriptProperties: () => ({
    getProperty: key => key === 'DECA_API_TOKEN' ? token : stored[key],
    getProperties: () => ({...stored}),
    setProperty(key, value) {
      if (writeFails) throw new Error('quota');
      stored[key] = value;
    },
  })},
  LockService: {getScriptLock: () => ({waitLock() {}, releaseLock() {}})},
  ScriptApp: {getService: () => ({getUrl: () => 'https://script.google.com/macros/s/test/exec'})},
  HtmlService: {createHtmlOutput: () => page('restricted'), createHtmlOutputFromFile: page},
  UrlFetchApp: {fetch(url, options) {
    lastRequest = {url, ...options};
    return {getResponseCode: () => status, getContentText: () => JSON.stringify(response)};
  }},
  safeStr_: value => String(value ?? '').trim(),
});
for (const file of ['LotsWebApp.gs', 'Deca.gs']) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
const route = () => context.doGet({parameter: {modo: 'deca'}}).name;
for (const address of ['', 'x@example.com', 'x@sub.rotoformas.com', 'x@rotoformas.com.example', 'x@evilrotoformas.com', 'x@@rotoformas.com']) {
  email = address;
  assert.equal(route(), 'restricted');
  assert.equal(context.decaMenuUrl_(), '');
  for (const action of [() => context.issueDeca({actor: 'admin@rotoformas.com'}), () => context.listDeca(0),
    () => context.getDeca(1), () => context.listDecaCarriers()]) {
    assert.throws(action, /Acceso restringido/);
  }
  assert.equal(lastRequest, undefined);
}

email = 'Operario@ROTOFORMAS.COM';
assert.equal(route(), 'DecaPage');
assert.match(context.decaMenuUrl_(), /\?modo=deca$/);
assert.equal(context.issueDeca({actor: 'forged@rotoformas.com', fields: {goods: 'Piezas'}}).id, 1);
assert.equal(lastRequest.url, 'https://qr.rotoformas.com/api/deca/issue');
assert.equal(JSON.parse(lastRequest.payload).actor, 'operario@rotoformas.com');
assert.equal(lastRequest.headers.Authorization, 'Bearer ' + apiToken);
assert.equal(lastRequest.followRedirects, false);
const catalog = () => JSON.parse(JSON.stringify(context.listDecaCarriers()));
const firstCarrier = {carrierName: ' Transportes   Árbol ', carrierNif: 'b-123'};
const updatedCarrier = {carrierName: 'Transportes Árbol Norte', carrierNif: 'B 123'};
assert.equal(context.issueDeca({fields: firstCarrier}).carrierSaved, true);
assert.deepEqual(catalog(), [{name: 'Transportes Árbol', nif: 'B-123'}]);
response = {ok: true, result: {id: 2}};
assert.equal(context.issueDeca({fields: updatedCarrier}).carrierSaved, true);
response = {ok: true, result: {id: 1}};
assert.equal(context.issueDeca({fields: firstCarrier}).carrierSaved, true);
email = 'otro@rotoformas.com';
assert.deepEqual(catalog(), [{name: 'Transportes Árbol Norte', nif: 'B 123'}]);
writeFails = true;
response = {ok: true, result: {id: 3}};
assert.equal(context.issueDeca({fields: firstCarrier}).carrierSaved, false);
writeFails = false;
context.listDeca(5);
assert.equal(JSON.parse(lastRequest.payload).beforeId, 5);
context.getDeca(3);
assert.equal(JSON.parse(lastRequest.payload).id, 3);
status = 409;
response = {message: 'Versión sustituida.'};
assert.throws(() => context.getDeca(3), /Versión sustituida/);
assert.throws(() => context.issueDeca({fields: {carrierName: 'Rechazado', carrierNif: 'B999'}}), /Versión sustituida/);
assert.equal(catalog().length, 1);
status = 503;
response = {message: 'Internal error with private path'};
assert.throws(() => context.getDeca(3), /servicio DeCA no está disponible/);
token = '';
assert.equal(route(), 'restricted');
assert.equal(context.decaMenuUrl_(), '');
assert.throws(() => context.listDeca(0), /aún no está configurado/);

assert.doesNotMatch(fs.readFileSync('LotsWebAppPage.html', 'utf8'), /decaMenuUrl_|DeCA · Transporte/);
assert.match(fs.readFileSync('PlantWeightPage.html', 'utf8'), /decaMenuUrl_\(\); if \(decaLink\)/);
const tool = fs.readFileSync('DecaPage.html', 'utf8');
new vm.Script(tool.match(/<script>([\s\S]+)<\/script>/)[1]);
console.log('PASS: DeCA menu gate, direct route, protected RPCs, server identity, relay and form syntax.');
