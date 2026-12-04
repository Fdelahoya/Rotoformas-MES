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
  try {
    rememberDecaCarrier_(request.fields, result.id);
    return {...result, carrierSaved: true};
  } catch (_) {
    // The PDF is already issued. A catalogue failure must not prompt a second issue.
    return {...result, carrierSaved: false};
  }
}

function listDecaCarriers() {
  assertDecaAccount_();
  const values = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(values).filter(key => key.startsWith(DECA_CARRIER_PREFIX)).map(key => {
    const {name, nif, plate = ''} = JSON.parse(values[key]);
    return {name, nif, plate};
  }).sort((a, b) => a.name.localeCompare(b.name, 'es') || a.nif.localeCompare(b.nif));
}

function rememberDecaCarrier_(fields, documentId) {
  const name = fields.carrierName.replace(/[\p{Z}\s]+/gu, ' ').trim();
  const nif = fields.carrierNif.replace(/[\p{Z}\s]+/gu, ' ').trim().toUpperCase();
  const plate = fields.plate.replace(/[\p{Z}\s]+/gu, ' ').trim().toUpperCase();
  const key = DECA_CARRIER_PREFIX + nif.replace(/[ -]/g, '');
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const existing = properties.getProperty(key);
    if (existing && JSON.parse(existing).documentId >= documentId) return;
    properties.setProperty(key, JSON.stringify({name, nif, plate, documentId}));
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
