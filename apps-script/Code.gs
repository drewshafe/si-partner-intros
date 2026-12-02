/**
 * Partner Intros API — paste into Extensions → Apps Script on the
 * "Drew//Logan | Partner Intros" sheet, then Deploy → Web app.
 *
 * Script Properties (Project Settings → Script properties):
 *   TOKEN = any long random string. The board asks for it once.
 */

const INTROS_TAB = 'Intros';
const POOL_TAB = 'SI Pre Opted List_FULL';
const POOL_HEADER_ROW = 2; // header lives on row 2 of the pool tab
const STATUSES = ['Requested', 'Approved', 'Intro Sent', 'Meeting Held', 'Re-Intro', 'Won', 'Dead'];
const EDITABLE = ['Partner', 'Direction', 'Company', 'Contact', 'Title', 'Source', 'Status',
  'Intro Date', 'Gift Card', 'Owner', 'Notes (ShipInsure)', 'Notes (Partner)'];

function doGet(e) {
  return handle_(e.parameter || {});
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { return json_({ error: 'Bad JSON' }); }
  return handle_(body);
}

function handle_(req) {
  const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token || req.token !== token) return json_({ error: 'Unauthorized' });
  try {
    switch (req.action) {
      case 'list': return json_(list_());
      case 'add': return json_(withLock_(() => add_(req.row || {})));
      case 'update': return json_(withLock_(() => update_(String(req.id), req.fields || {})));
      default: return json_({ error: 'Unknown action' });
    }
  } catch (err) {
    return json_({ error: String(err && err.message || err) });
  }
}

function list_() {
  const { headers, rows } = readIntros_();
  const intros = rows.map(r => toObj_(headers, r)).filter(o => o.ID);
  const taken = new Set(intros.map(o => norm_(o.Company)));
  return { intros, pool: readPool_().filter(p => !taken.has(norm_(p.Company))), statuses: STATUSES };
}

function add_(row) {
  if (!row.Company) throw new Error('Company is required');
  const sh = sheet_(INTROS_TAB);
  const { headers, rows } = readIntros_();
  const ids = rows.map(r => Number(r[0]) || 0);
  const obj = Object.assign({
    Partner: 'Passport', Direction: 'To Partner', Status: 'Requested', 'Gift Card': false
  }, pick_(row), { ID: String(Math.max(0, ...ids) + 1), Updated: today_() });
  if (STATUSES.indexOf(obj.Status) < 0) obj.Status = 'Requested';
  sh.appendRow(headers.map(h => obj[h] === undefined ? '' : obj[h]));
  return { ok: true, intro: obj };
}

function update_(id, fields) {
  const sh = sheet_(INTROS_TAB);
  const { headers, rows } = readIntros_();
  const idx = rows.findIndex(r => String(r[0]) === id);
  if (idx < 0) throw new Error('Intro ' + id + ' not found');
  const clean = pick_(fields);
  if (clean.Status && STATUSES.indexOf(clean.Status) < 0) throw new Error('Bad status');
  clean.Updated = today_();
  const rowNum = idx + 2;
  Object.keys(clean).forEach(k => {
    const col = headers.indexOf(k);
    if (col >= 0) sh.getRange(rowNum, col + 1).setValue(clean[k]);
  });
  const fresh = sh.getRange(rowNum, 1, 1, headers.length).getValues()[0];
  return { ok: true, intro: toObj_(headers, fresh) };
}

function readIntros_() {
  const values = sheet_(INTROS_TAB).getDataRange().getValues();
  return { headers: values[0].map(String), rows: values.slice(1) };
}

function readPool_() {
  const sh = sheet_(POOL_TAB, true);
  if (!sh || sh.getLastRow() <= POOL_HEADER_ROW) return [];
  const values = sh.getRange(POOL_HEADER_ROW + 1, 1, sh.getLastRow() - POOL_HEADER_ROW, 6).getValues();
  return values
    .filter(r => r[1])
    .map(r => ({ Source: r[0] || 'Pre Opt-In', Company: String(r[1]), Contact: String(r[2] || ''), Title: String(r[3] || '') }));
}

function pick_(o) {
  const out = {};
  EDITABLE.forEach(k => { if (o[k] !== undefined) out[k] = k === 'Gift Card' ? !!o[k] : String(o[k]).slice(0, 2000); });
  return out;
}

function toObj_(headers, row) {
  const o = {};
  headers.forEach((h, i) => {
    let v = row[i];
    if (v instanceof Date) v = Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    o[h] = v;
  });
  o.ID = String(o.ID || '');
  return o;
}

function sheet_(name, optional) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh && !optional) throw new Error('Missing tab: ' + name);
  return sh;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function norm_(s) { return String(s || '').trim().toLowerCase(); }
function today_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
