const DECA_HOST = 'https://qr.rotoformas.com';
const DECA_CARRIER_PREFIX = 'DECA_CARRIER_';

function isDecaAccount_(email) {
  return typeof email === 'string' && email === email.trim() && /^[^@\s]+@rotoformas\.com$/i.test(email);
}

function decaToken_() {
  const token = PropertiesService.getScriptProperties().getProperty('DECA_API_TOKEN') || '';
  return token.length === 64 && /^[a-f0-9]+$/.test(token) ? token : '';
}

function decaMenuUrl_() {
  if (!isDecaAccount_(Session.getActiveUser().getEmail()) || !decaToken_()) return '';
  const service = ScriptApp.getService().getUrl();
  return service ? service + '?modo=deca' : '';
}

function decaPage_(email) {
  if (!isDecaAccount_(email) || !decaToken_()) {
    return HtmlService.createHtmlOutput('<p>Acceso restringido o servicio no disponible.</p>').setTitle('Rotoformas MES');
  }
  return HtmlService.createHtmlOutputFromFile('DecaPage').setTitle('DeCA · Rotoformas MES')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function issueDeca(request) {
  const email = assertDecaAccount_();
  if (!request || typeof request !== 'object') throw new Error('Solicitud no válida.');
  const result = callDeca_('issue', {
    requestId: request.requestId,
    previousId: request.previousId,
    changeReason: request.changeReason,
    beforeStart: request.beforeStart === true,
    fields: request.fields,
    actor: email.toLowerCase(),
  });
  let reusableSaved=true;
  try{rememberDecaReusable_(request.fields);}catch(_){reusableSaved=false;}
  try {
    rememberDecaCarrier_(request.fields, result.id);
    return {...result, carrierSaved: true, reusableSaved};
  } catch (_) {
    // The PDF is already issued. A catalogue failure must not prompt a second issue.
    return {...result, carrierSaved: false, reusableSaved};
  }
}

function listDecaCarriers() {
  assertDecaAccount_();
  const values = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(values).filter(key => key.startsWith(DECA_CARRIER_PREFIX)).map(key => {
    const {name, nif} = JSON.parse(values[key]);
    return {name, nif};
  }).sort((a, b) => a.name.localeCompare(b.name, 'es') || a.nif.localeCompare(b.nif));
}

function rememberDecaCarrier_(fields, documentId) {
  const name = fields.carrierName.replace(/[\p{Z}\s]+/gu, ' ').trim();
  const nif = fields.carrierNif.replace(/[\p{Z}\s]+/gu, ' ').trim().toUpperCase();
  const key = DECA_CARRIER_PREFIX + nif.replace(/[ -]/g, '');
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const existing = properties.getProperty(key);
    if (existing && JSON.parse(existing).documentId >= documentId) return;
    properties.setProperty(key, JSON.stringify({name, nif, documentId}));
  } finally {
    lock.releaseLock();
  }
}

function listDeca(beforeId) {
  assertDecaAccount_();
  return callDeca_('list', { beforeId });
}

function getDeca(id) {
  assertDecaAccount_();
  return callDeca_('detail', { id });
}

function assertDecaAccount_() {
  const email = Session.getActiveUser().getEmail();
  if (!isDecaAccount_(email)) throw new Error('Acceso restringido a cuentas @rotoformas.com.');
  return email;
}

function callDeca_(operation, data) {
  const token = decaToken_();
  if (!token) throw new Error('El servicio DeCA aún no está configurado.');
  let response, body;
  try {
    response = UrlFetchApp.fetch(DECA_HOST + '/api/deca/' + operation, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify(data),
      followRedirects: false,
      muteHttpExceptions: true,
    });
    body = JSON.parse(response.getContentText());
  } catch (_) {
    throw new Error('No se pudo conectar con el servicio DeCA. Vuelve a intentarlo.');
  }
  const status = response.getResponseCode();
  if (status === 200 && body && body.ok === true && body.result) return body.result;
  if ([400, 409].includes(status) && body && typeof body.message === 'string') throw new Error(body.message);
  throw new Error('El servicio DeCA no está disponible. Vuelve a intentarlo.');
}

const DECA_LOADER_PREFIX = 'DECA_LOADER_';
const DECA_VEHICLE_PREFIX = 'DECA_VEHICLE_';
function decaReusableRecords_(fields, vehicleOnly = false) {
  const clean = (name, max) => {const value=String(fields && fields[name] || '').replace(/[\p{Z}\s]+/gu,' ').trim();if(value.length>max || /[\u0000-\u001f]/.test(value))throw new Error('Revisa los datos del cargador y las matrículas.');return value;};
  const loader=vehicleOnly ? null : {name:clean('loaderName',180),nif:clean('loaderNif',24).toUpperCase(),address:clean('loaderAddress',300)};
  const vehicle={plate:clean('plate',24).toUpperCase(),trailerPlate:clean('trailerPlate',24).toUpperCase(),carrierNif:clean('carrierNif',24).toUpperCase(),carrierName:clean('carrierName',180)};
  if (!vehicle.plate) throw new Error('Rellena la matrícula del vehículo.');
  if (loader && (!loader.name || !loader.nif || !loader.address)) throw new Error('Rellena el cargador contractual completo.');
  if (!vehicleOnly && fields.articulated === 'yes' && !vehicle.trailerPlate) throw new Error('Rellena la matrícula del remolque.');
  if(fields.articulated==='no')vehicle.trailerPlate='';
  vehicle.articulated = vehicle.trailerPlate || fields.articulated === 'yes' ? 'yes' : fields.articulated === 'no' || !vehicleOnly ? 'no' : '';
  return {loader,vehicle};
}
function decaReusableKey_(prefix, values) {
  return prefix+Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(values),Utilities.Charset.UTF_8));
}
function rememberDecaReusable_(fields, vehicleOnly = false) {
  const records=decaReusableRecords_(fields, vehicleOnly);
  const properties=PropertiesService.getScriptProperties();
  const values={};
  if (records.loader) values[decaReusableKey_(DECA_LOADER_PREFIX,[records.loader.nif.replace(/[ -]/g,'')])]=JSON.stringify(records.loader);
  values[decaReusableKey_(DECA_VEHICLE_PREFIX,[records.vehicle.carrierNif,records.vehicle.plate,records.vehicle.trailerPlate])]=JSON.stringify(records.vehicle);
  const lock=LockService.getScriptLock();lock.waitLock(5000);
  try{properties.setProperties(values,false);}finally{lock.releaseLock();}
}
function saveDecaReusableData(fields, vehicleOnly) {
  assertDecaAccount_();rememberDecaReusable_(fields, vehicleOnly === true);return listDecaReusableData();
}
function listDecaReusableData() {
  assertDecaAccount_();
  const values=PropertiesService.getScriptProperties().getProperties();
  const read=prefix=>Object.keys(values).filter(key=>key.startsWith(prefix)).map(key=>({key,...JSON.parse(values[key])}));
  return {loaders:read(DECA_LOADER_PREFIX).sort((a,b)=>a.name.localeCompare(b.name,'es')),vehicles:read(DECA_VEHICLE_PREFIX).sort((a,b)=>a.plate.localeCompare(b.plate,'es'))};
}
