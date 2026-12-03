/**
 * Partner Intros API — paste into Extensions → Apps Script on the
 * "Drew//Logan | Partner Intros" sheet, then Deploy → Web app.
 *
 * Script Properties (Project Settings → Script properties):
 *   TOKEN = any long random string. The board asks for it once.
 *   HUBSPOT_TOKEN = HubSpot private app token (optional, enables "Sync from HubSpot").
 *     Scopes: crm.objects.deals.read, crm.objects.contacts.read, crm.objects.owners.read
 */

const INTROS_TAB = 'Intros';
const POOL_TAB = 'SI Pre Opted List_FULL';
const POOL_HEADER_ROW = 2; // header lives on row 2 of the pool tab
const STATUSES = ['Requested', 'Approved', 'Intro Sent', 'Meeting Held', 'Re-Intro', 'Won', 'Dead'];
const EDITABLE = ['Partner', 'Direction', 'Company', 'Contact', 'Title', 'Source', 'Status',
  'Intro Date', 'Gift Card', 'Owner', 'Notes (ShipInsure)', 'Notes (Partner)',
  'Email', 'HubSpot Deal ID', 'Deal Stage'];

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
      case 'hubspot': return json_(hubspotLookup_(String(req.company || ''), String(req.dealId || '')));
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

// ── HubSpot ──────────────────────────────────────────────────────────
// Finds deals by company name (or exact deal ID) and returns each deal with
// its stage label, owner, URL and associated contacts.
function hubspotLookup_(company, dealId) {
  const token = PropertiesService.getScriptProperties().getProperty('HUBSPOT_TOKEN');
  if (!token) throw new Error('HubSpot is not connected. Add HUBSPOT_TOKEN in Script properties.');
  const hs = (method, path, payload) => {
    const res = UrlFetchApp.fetch('https://api.hubapi.com' + path, {
      method, contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token },
      payload: payload ? JSON.stringify(payload) : undefined
    });
    const code = res.getResponseCode();
    if (code >= 400) throw new Error('HubSpot ' + code + ': ' + res.getContentText().slice(0, 200));
    return JSON.parse(res.getContentText() || '{}');
  };
  const props = ['dealname', 'dealstage', 'pipeline', 'hubspot_owner_id', 'amount', 'hs_lastmodifieddate'];
  let deals;
  if (dealId) {
    deals = [hs('get', '/crm/v3/objects/deals/' + encodeURIComponent(dealId) + '?properties=' + props.join(','))];
  } else {
    if (!company.trim()) throw new Error('Enter a company first');
    deals = (hs('post', '/crm/v3/objects/deals/search', {
      query: company.trim(), properties: props, limit: 8,
      sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'DESCENDING' }]
    }).results || []);
  }
  if (!deals.length) return { deals: [] };

  const stages = cached_('hs_stages', () => {
    const map = {};
    (hs('get', '/crm/v3/pipelines/deals').results || []).forEach(p =>
      (p.stages || []).forEach(st => { map[p.id + '|' + st.id] = st.label; map[st.id] = map[st.id] || st.label; }));
    return map;
  });
  const portalId = PropertiesService.getScriptProperties().getProperty('HUBSPOT_PORTAL_ID') ||
    cached_('hs_portal', () => String(hs('get', '/account-info/v3/details').portalId || ''));

  const ownerName = id => {
    if (!id) return '';
    return cached_('hs_owner_' + id, () => {
      try { const o = hs('get', '/crm/v3/owners/' + id); return [o.firstName, o.lastName].filter(Boolean).join(' ') || o.email || ''; }
      catch (e) { return ''; }
    });
  };

  return {
    deals: deals.map(d => {
      const p = d.properties || {};
      let contacts = [];
      try {
        const ids = (hs('get', '/crm/v4/objects/deals/' + d.id + '/associations/contacts').results || [])
          .slice(0, 10).map(r => ({ id: String(r.toObjectId) }));
        if (ids.length) {
          contacts = (hs('post', '/crm/v3/objects/contacts/batch/read', {
            properties: ['firstname', 'lastname', 'jobtitle', 'email'], inputs: ids
          }).results || []).map(c => ({
            name: [c.properties.firstname, c.properties.lastname].filter(Boolean).join(' '),
            title: c.properties.jobtitle || '', email: c.properties.email || ''
          }));
        }
      } catch (e) { /* contacts are optional */ }
      return {
        id: String(d.id), name: p.dealname || '', amount: p.amount || '',
        stage: stages[p.pipeline + '|' + p.dealstage] || stages[p.dealstage] || p.dealstage || '',
        owner: ownerName(p.hubspot_owner_id), updated: (p.hs_lastmodifieddate || '').slice(0, 10),
        url: portalId ? 'https://app.hubspot.com/contacts/' + portalId + '/record/0-3/' + d.id : '',
        contacts
      };
    })
  };
}

function cached_(key, fn) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(key);
  if (hit !== null) return JSON.parse(hit);
  const val = fn();
  cache.put(key, JSON.stringify(val), 21600);
  return val;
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
