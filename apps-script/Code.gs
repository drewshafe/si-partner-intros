/**
 * Partner Intros API — one script for every partner's own intro sheet.
 *
 * Deploy as a STANDALONE script (script.google.com → New project) from the
 * account that owns the partner sheets, then Deploy → Web app:
 *   Execute as: Me · Who has access: Anyone
 *
 * Script properties (Project Settings → Script properties):
 *   ADMIN_KEY     long random string — Drew's link: every partner + HubSpot sync
 *   KEYS          JSON, one private key per partner link, e.g.
 *                 {"k7f…":"passport","q2m…":"hawke"}
 *   HUBSPOT_TOKEN (optional) private app token for "Sync from HubSpot"
 *                 scopes: crm.objects.deals.read, crm.objects.contacts.read, crm.objects.owners.read
 *
 * The board reads and writes each partner's sheet IN ITS EXISTING FORMAT,
 * so the MAIN BUILD hub's IMPORTRANGE tabs keep working.
 */

// Each partner's own intro sheet (the MAIN BUILD hub pulls from these with IMPORTRANGE).
// Replace SHEET_ID with the ID from each sheet's URL (…/spreadsheets/d/<ID>/edit). Keep real IDs out of git.
const PARTNERS = {
  passport:      { name: 'Passport',      contact: 'Logan',   sheetId: 'SHEET_ID', layout: 'passport' },
  hawke:         { name: 'Hawke',         contact: '',        sheetId: 'SHEET_ID', tab: 'Hawke <> ShipInsure' },
  aftership:     { name: 'AfterShip',     contact: '',        sheetId: 'SHEET_ID', tab: 'AfterShip <> ShipInsure' },
  faver:         { name: 'Faver',         contact: '',        sheetId: 'SHEET_ID', tab: 'Faver + SI' },
  digitalgenius: { name: 'DigitalGenius', contact: 'Shivani', sheetId: 'SHEET_ID', tab: 'DigitalGenius <> ShipInsure' }
};

// Logan's sheet uses separate tabs instead of stacked blocks.
const PASSPORT_LAYOUT = {
  to:   'Passport Wishlist Sync',     // manual rows above the "[above = …]" marker
  pool: 'SI Pre Opted List_FULL',     // "In Wishlist?" ticked = on the board (auto-fills the wishlist)
  from: 'ShipInsure Wishlist Sync'
};

const DEFAULT_STATUSES = ['NEW', 'Yes, intro!', 'Intro Completed', 'Please Re-Intro', 'Follow Up Completed',
  'Demo — Booked', 'Demo — Met', 'Implementing', 'Live! — SI intro related', 'Live! — Not Related to SI intro',
  'No Go — No Intro Needed', 'No Go — Contact Gone', 'No Go — Contact Not Interested'];

// ── entry points ─────────────────────────────────────────────────────
function doGet(e) { return handle_(e.parameter || {}); }
function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { return json_({ error: 'Bad request' }); }
  return handle_(body);
}

function handle_(req) {
  const who = auth_(String(req.key || ''));
  if (!who) return json_({ error: 'Unauthorized' });
  try {
    const slug = who.admin ? String(req.partner || Object.keys(PARTNERS)[0]) : who.partner;
    const p = PARTNERS[slug];
    if (!p) throw new Error('Unknown partner');
    switch (req.action) {
      case 'list':     return json_(list_(slug, who));
      case 'update':   return json_(withLock_(() => update_(slug, String(req.id || ''), String(req.company || ''), req.fields || {})));
      case 'add':      return json_(withLock_(() => add_(slug, req.dir === 'from' ? 'from' : 'to', req.fields || {})));
      case 'addPool':  return json_(withLock_(() => addPool_(slug, String(req.company || ''))));
      case 'links': {
        if (!who.admin) throw new Error('Not allowed');
        let keys = {}; try { keys = JSON.parse(PropertiesService.getScriptProperties().getProperty('KEYS') || '{}'); } catch (e) {}
        return json_({ links: Object.keys(keys).filter(k => PARTNERS[keys[k]]).map(k => ({ name: PARTNERS[keys[k]].name, key: k })) });
      }
      case 'hubspot':
        if (!who.admin) throw new Error('Not allowed');
        return json_(hubspotLookup_(String(req.company || '')));
      default: throw new Error('Unknown action');
    }
  } catch (err) {
    return json_({ error: String(err && err.message || err) });
  }
}

function auth_(key) {
  if (!key) return null;
  const props = PropertiesService.getScriptProperties();
  const admin = props.getProperty('ADMIN_KEY');
  if (admin && key === admin) return { admin: true };
  let keys = {};
  try { keys = JSON.parse(props.getProperty('KEYS') || '{}'); } catch (e) {}
  const slug = keys[key];
  return slug && PARTNERS[slug] ? { admin: false, partner: slug } : null;
}

// ── reading ──────────────────────────────────────────────────────────
function list_(slug, who) {
  const p = PARTNERS[slug];
  const blocks = blocks_(slug);
  const intros = [], pool = [], statuses = new Set();
  const mirror = passportIntroMade_(slug);
  blocks.forEach(b => {
    statusOptions_(b).forEach(s => statuses.add(s));
    b.rows.forEach(r => {
      const o = rowObj_(b, r, mirror);
      if (!o.company) return;
      if (b.pool && !onBoard_(b, o)) pool.push({ company: o.company, contact: o.contact, title: o.title });
      else intros.push(o);
    });
  });
  if (!statuses.size) DEFAULT_STATUSES.forEach(s => statuses.add(s));
  return {
    partner: { slug, name: p.name, contact: p.contact || '' },
    partners: who.admin ? Object.keys(PARTNERS).map(k => ({ slug: k, name: PARTNERS[k].name })) : undefined,
    admin: !!who.admin, hubspot: !!who.admin && !!PropertiesService.getScriptProperties().getProperty('HUBSPOT_TOKEN'),
    statuses: [...statuses], intros, pool
  };
}

function onBoard_(b, o) {
  if (b.cols.flag !== undefined) return o.flag === true;
  return !!(o.status || o.introMade || o.introDate);
}

function rowObj_(b, r, mirror) {
  const g = f => b.cols[f] === undefined ? undefined : r.values[b.cols[f]];
  const o = {
    id: b.key + '|' + r.row, dir: b.dir, pool: !!b.pool,
    company: str_(g('company')), contact: str_(g('contact')), title: str_(g('title')),
    source: str_(g('source')) || (b.pool ? 'Pre Opt-In' : ''),
    status: str_(g('status')).replace(/^"+|"+$/g, ''),
    notesSI: str_(g('notesSI')), notesPartner: str_(g('notesPartner')),
    gift: g('gift') === true || String(g('gift')).toUpperCase() === 'TRUE',
    flag: g('flag') === true
  };
  const im = g('introMade');
  if (im instanceof Date) { o.introDate = fmt_(im); o.introMade = true; }
  else if (typeof im === 'boolean') o.introMade = im;
  else if (im) { o.introDate = String(im); o.introMade = true; }
  if (mirror && b.pool && mirror[norm_(o.company)] !== undefined) o.introMade = mirror[norm_(o.company)];
  o.fields = { notesSI: b.cols.notesSI !== undefined, notesPartner: b.cols.notesPartner !== undefined,
               introDate: b.dateIntro, introMade: b.cols.introMade !== undefined || !!mirror && b.pool };
  return o;
}

/**
 * Finds each block of a partner's sheet: its tab, header row, data rows,
 * direction and which column holds which field (matched by header name).
 */
function blocks_(slug) {
  const p = PARTNERS[slug];
  const ss = SpreadsheetApp.openById(p.sheetId);
  const out = [];
  if (p.layout === 'passport') {
    [['to', PASSPORT_LAYOUT.to, false], ['pool', PASSPORT_LAYOUT.pool, true], ['from', PASSPORT_LAYOUT.from, false]].forEach(([k, tab, pool]) => {
      const sh = ss.getSheetByName(tab);
      if (!sh) throw new Error('Missing tab in ' + p.name + ' sheet: ' + tab);
      const vals = sh.getDataRange().getValues();
      const h = vals.findIndex(row => row.some(c => norm_(c) === 'company'));
      if (h < 0) throw new Error('No header row in ' + tab);
      let end = vals.length;
      if (k === 'to') { const m = vals.findIndex((row, i) => i > h && String(row[0]).trim().startsWith('[')); if (m > 0) end = m; }
      out.push(block_(k, sh, vals, h, end, k === 'from' ? 'from' : 'to', pool, p));
    });
    return out;
  }
  const sh = ss.getSheetByName(p.tab);
  if (!sh) throw new Error('Missing tab in ' + p.name + ' sheet: ' + p.tab);
  const vals = sh.getDataRange().getValues();
  const heads = [];
  vals.forEach((row, i) => { if (norm_(row[0]) === 'company') heads.push(i); });
  if (heads.length < 3) throw new Error(p.name + ' sheet: expected 3 header rows starting with "Company", found ' + heads.length);
  // Block order in the standard partner sheet. The first block holds intros the partner makes to
  // ShipInsure (ShipInsure reps in Notes); override with `order: ['to', 'from']` on a partner if not.
  const order = p.order || ['from', 'to'];
  const kinds = [[order[0], order[0], false], [order[1], order[1], false], ['pool', 'to', true]];
  kinds.forEach(([k, dir, pool], i) => out.push(block_(k, sh, vals, heads[i], heads[i + 1] !== undefined ? heads[i + 1] : vals.length, dir, pool, p)));
  return out;
}

function block_(key, sh, vals, h, end, dir, pool, p) {
  const header = vals[h].map(norm_);
  const contact = norm_(p.contact);
  const cols = {};
  header.forEach((name, i) => {
    if (!name) return;
    if (name === 'company') cols.company = i;
    else if (name === 'contact') cols.contact = i;
    else if (name === 'position' || name === 'title') cols.title = i;
    else if (name === 'source / list' || name === 'source' || name.indexOf('opt-in prospect') === 0) cols.source = i;
    else if (name === 'status' && cols.status === undefined) cols.status = i;
    else if (name.indexOf('gift card') === 0) cols.gift = i;
    else if (name.indexOf('intro made') === 0) cols.introMade = i;
    else if (name === 'in wishlist?') cols.flag = i;
    else if (name === 'notes (drew)' || name === 'notes (shipinsure)') cols.notesSI = i;
    else if (name === 'notes (partner)' || (contact && name === 'notes (' + contact + ')')) cols.notesPartner = i;
    else if (name === 'notes' && cols.notesSI === undefined) cols.notesSI = i;
  });
  if (cols.company === undefined) throw new Error('No Company column on ' + sh.getName());
  const rows = [];
  for (let i = h + 1; i < end; i++) rows.push({ row: i + 1, values: vals[i] });
  const dateIntro = cols.introMade !== undefined && /date/.test(header[cols.introMade]);
  return { key, sheet: sh, headerRow: h + 1, end, dir, pool, cols, rows, dateIntro };
}

function statusOptions_(b) {
  if (b.cols.status === undefined || !b.rows.length) return [];
  try {
    const dv = b.sheet.getRange(b.rows[0].row, b.cols.status + 1).getDataValidation();
    if (dv && dv.getCriteriaType() === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) return dv.getCriteriaValues()[0].map(String);
  } catch (e) {}
  return [];
}

// Logan's auto wishlist rows keep the "Intro Made" checkbox next to the FILTER output.
function passportIntroMade_(slug) {
  if (PARTNERS[slug].layout !== 'passport') return null;
  const sh = SpreadsheetApp.openById(PARTNERS[slug].sheetId).getSheetByName(PASSPORT_LAYOUT.to);
  const vals = sh.getDataRange().getValues();
  const m = vals.findIndex(r => String(r[0]).trim().startsWith('['));
  const map = {};
  if (m < 0) return map;
  for (let i = m + 1; i < vals.length; i++) if (vals[i][1]) map[norm_(vals[i][1])] = vals[i][6] === true;
  return map;
}

// ── writing ──────────────────────────────────────────────────────────
function update_(slug, id, company, fields) {
  const [key, rowStr] = id.split('|');
  const b = blocks_(slug).find(x => x.key === key);
  if (!b) throw new Error('Row not found');
  let r = b.rows.find(x => x.row === Number(rowStr));
  if (!r || (company && norm_(r.values[b.cols.company]) !== norm_(company))) {
    r = b.rows.find(x => norm_(x.values[b.cols.company]) === norm_(company)); // rows moved: find by company
  }
  if (!r) throw new Error('Couldn’t find ' + company + ' in the sheet. Refresh and try again.');
  writeRow_(slug, b, r.row, fields);
  return { ok: true };
}

function add_(slug, dir, fields) {
  if (!str_(fields.company)) throw new Error('Company is required');
  const b = blocks_(slug).find(x => x.dir === dir && !x.pool);
  // First empty row after the last filled one; keep one blank spacer before the next block.
  let lastFilled = b.headerRow;
  b.rows.forEach(x => { if (str_(x.values[b.cols.company])) lastFilled = x.row; });
  const blockLast = b.end; // 1-based number of the block's last row
  let row;
  if (lastFilled + 1 < blockLast) row = lastFilled + 1;
  else { b.sheet.insertRowAfter(lastFilled); row = lastFilled + 1; }
  writeRow_(slug, b, row, Object.assign({ status: fields.status || '' }, fields), true);
  return { ok: true };
}

function addPool_(slug, company) {
  const b = blocks_(slug).find(x => x.pool);
  const r = b.rows.find(x => norm_(x.values[b.cols.company]) === norm_(company));
  if (!r) throw new Error(company + ' isn’t on the opt-in list');
  if (b.cols.flag !== undefined) b.sheet.getRange(r.row, b.cols.flag + 1).setValue(true);
  else {
    const opts = statusOptions_(b);
    b.sheet.getRange(r.row, b.cols.status + 1).setValue(opts.indexOf('NEW') >= 0 ? 'NEW' : (opts[0] || 'NEW'));
  }
  return { ok: true };
}

function writeRow_(slug, b, row, f, isNew) {
  const set = (field, v) => { if (b.cols[field] !== undefined && v !== undefined) b.sheet.getRange(row, b.cols[field] + 1).setValue(v); };
  const s = v => v === undefined ? undefined : String(v).slice(0, 2000);
  if (isNew || f.company !== undefined) set('company', s(f.company));
  set('contact', s(f.contact)); set('title', s(f.title));
  if (isNew && b.cols.source !== undefined && !f.source) set('source', b.dir === 'from' ? PARTNERS[slug].name + ' Customer' : '');
  else set('source', s(f.source));
  if (!(isNew && !f.status)) set('status', s(f.status));
  set('notesSI', s(f.notesSI)); set('notesPartner', s(f.notesPartner));
  if (f.gift !== undefined) set('gift', !!f.gift);
  if (b.cols.introMade !== undefined) {
    if (b.dateIntro) { if (f.introDate !== undefined) set('introMade', f.introDate ? parseDate_(f.introDate) : ''); }
    else if (f.introMade !== undefined) set('introMade', !!f.introMade);
  }
  if (b.pool && PARTNERS[slug].layout === 'passport' && f.introMade !== undefined) {
    const sh = b.sheet.getParent().getSheetByName(PASSPORT_LAYOUT.to);
    const vals = sh.getDataRange().getValues();
    const name = norm_(b.sheet.getRange(row, b.cols.company + 1).getValue());
    const m = vals.findIndex(r => String(r[0]).trim().startsWith('['));
    for (let i = m + 1; m >= 0 && i < vals.length; i++) if (norm_(vals[i][1]) === name) { sh.getRange(i + 1, 7).setValue(!!f.introMade); break; }
  }
}

// ── HubSpot (admin only) ─────────────────────────────────────────────
function hubspotLookup_(company) {
  const token = PropertiesService.getScriptProperties().getProperty('HUBSPOT_TOKEN');
  if (!token) throw new Error('HubSpot isn’t connected. Add HUBSPOT_TOKEN in Script properties.');
  if (!company.trim()) throw new Error('Enter a company first');
  const hs = (method, path, payload) => {
    const res = UrlFetchApp.fetch('https://api.hubapi.com' + path, {
      method, contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token }, payload: payload ? JSON.stringify(payload) : undefined
    });
    if (res.getResponseCode() >= 400) throw new Error('HubSpot ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    return JSON.parse(res.getContentText() || '{}');
  };
  const deals = hs('post', '/crm/v3/objects/deals/search', {
    query: company.trim(), properties: ['dealname', 'dealstage', 'pipeline', 'hubspot_owner_id', 'amount', 'hs_lastmodifieddate'],
    limit: 8, sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'DESCENDING' }]
  }).results || [];
  if (!deals.length) return { deals: [] };
  const stages = cached_('hs_stages', () => {
    const map = {};
    (hs('get', '/crm/v3/pipelines/deals').results || []).forEach(pl => (pl.stages || []).forEach(st => { map[st.id] = st.label; }));
    return map;
  });
  const portalId = cached_('hs_portal', () => String(hs('get', '/account-info/v3/details').portalId || ''));
  const owner = id => !id ? '' : cached_('hs_owner_' + id, () => {
    try { const o = hs('get', '/crm/v3/owners/' + id); return [o.firstName, o.lastName].filter(Boolean).join(' '); } catch (e) { return ''; }
  });
  return { deals: deals.map(d => {
    const p = d.properties || {};
    let contacts = [];
    try {
      const ids = (hs('get', '/crm/v4/objects/deals/' + d.id + '/associations/contacts').results || []).slice(0, 25).map(r => ({ id: String(r.toObjectId) }));
      if (ids.length) contacts = (hs('post', '/crm/v3/objects/contacts/batch/read', { properties: ['firstname', 'lastname', 'jobtitle', 'email'], inputs: ids }).results || [])
        .map(c => ({ name: [c.properties.firstname, c.properties.lastname].filter(Boolean).join(' '), title: c.properties.jobtitle || '', email: c.properties.email || '' }))
        .filter(c => !/no-?reply|auto-?reply/i.test(c.email + ' ' + c.name))
        .sort((a, b) => (b.title ? 1 : 0) - (a.title ? 1 : 0));
    } catch (e) {}
    return { id: String(d.id), name: p.dealname || '', stage: stages[p.dealstage] || p.dealstage || '', owner: owner(p.hubspot_owner_id),
      amount: p.amount || '', updated: (p.hs_lastmodifieddate || '').slice(0, 10),
      url: portalId ? 'https://app.hubspot.com/contacts/' + portalId + '/record/0-3/' + d.id : '', contacts };
  }) };
}

// ── helpers ──────────────────────────────────────────────────────────
function cached_(key, fn) {
  const c = CacheService.getScriptCache(); const hit = c.get(key);
  if (hit !== null) return JSON.parse(hit);
  const v = fn(); c.put(key, JSON.stringify(v), 21600); return v;
}
function withLock_(fn) { const l = LockService.getScriptLock(); l.waitLock(15000); try { return fn(); } finally { l.releaseLock(); } }
function parseDate_(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : s; }
function fmt_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function str_(v) { return v === undefined || v === null ? '' : (v instanceof Date ? fmt_(v) : String(v).trim()); }
function norm_(s) { return String(s === undefined || s === null ? '' : s).trim().toLowerCase(); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Run once from the editor to make keys: prints an ADMIN_KEY and one key per partner. */
function makeKeys() {
  const rnd = () => Utilities.getUuid().replace(/-/g, '');
  const keys = {}; Object.keys(PARTNERS).forEach(s => { keys[rnd()] = s; });
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ADMIN_KEY')) props.setProperty('ADMIN_KEY', rnd());
  props.setProperty('KEYS', JSON.stringify(keys));
  Logger.log('ADMIN_KEY: ' + props.getProperty('ADMIN_KEY'));
  Object.keys(keys).forEach(k => Logger.log(PARTNERS[keys[k]].name + ': ' + k));
}
