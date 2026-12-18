/* Spesa di Casa — PWA con sincronizzazione su un repository GitHub privato. */
'use strict';

// ---------------------------------------------------------------- utilità
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const now = () => Date.now();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').trim().toLowerCase();
const fmtQty = (q) => (q == null || q === '' ? '' : String(+(+q).toFixed(2)).replace('.', ','));
const parseNum = (v, d = 0) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : d; };

const COLS = ['lists', 'items', 'inventory', 'products', 'codes', 'recipes'];
const LOCATIONS = ['Frigo', 'Freezer', 'Dispensa', 'Bagno', 'Pulizia', 'Altro'];
const HOUSE_EMOJI = ['🏠', '🏡', '🏘️', '🏖️', '🏔️', '🏢'];

// ---------------------------------------------------------------- stato locale
const LS_KEY = 'spesa.v1';
const fresh = () => ({ houses: {}, settings: { repo: '', token: '', branch: 'main' }, lastHouse: null });
let S;
try { S = JSON.parse(localStorage.getItem(LS_KEY)) || fresh(); } catch { S = fresh(); }
S.settings ||= { repo: '', token: '', branch: 'main' };
const save = () => localStorage.setItem(LS_KEY, JSON.stringify(S));

const ui = { ra: null, yt: null, view: 'home', houseId: null, tab: 'list', listId: null, loc: 'Tutti', q: '', pq: '', oq: '', ost: 'tutti', omax: 40, rq: '', rf: 'ho' };

const live = (h, col) => Object.values(h[col] || {}).filter((o) => !o.del);
const byName = (a, b) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' });
const house = () => S.houses[ui.houseId];

function newHouse(name, sync) {
  const t = now();
  const h = { id: uid(), name, nameAt: t, emoji: HOUSE_EMOJI[Object.keys(S.houses).length % HOUSE_EMOJI.length], lists: {}, items: {}, inventory: {}, products: {}, sync: sync || null, status: sync ? 'syncing' : 'local', up: {} };
  const l = { id: uid(), name: 'Spesa', at: t };
  h.lists[l.id] = l;
  S.houses[h.id] = h;
  save();
  return h;
}

// Ogni modifica passa da qui: timestamp per l'unione, salvataggio, sync, ridisegno.
function put(h, col, obj) { obj.at = now(); h[col][obj.id] = obj; changed(h); return obj; }
function del(h, col, id) { const o = h[col][id]; if (o) { o.del = true; o.at = now(); changed(h); } }
function changed(h) { save(); scheduleSync(h.id); render(); }

// ---------------------------------------------------------------- foto (IndexedDB)
const idb = (() => {
  let p;
  const open = () => (p ||= new Promise((res, rej) => {
    const r = indexedDB.open('spesa-foto', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('photos', mode);
      const req = fn(t.objectStore('photos'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  };
  return { get: (k) => tx('readonly', (s) => s.get(k)), put: (k, v) => tx('readwrite', (s) => s.put(v, k)) };
})();

const photoUrls = {};
async function photoUrl(id) {
  if (photoUrls[id]) return photoUrls[id];
  const b = await idb.get(id);
  if (!b) return null;
  return (photoUrls[id] = URL.createObjectURL(b));
}
async function hydratePhotos(root = document) {
  for (const el of $$('[data-photo]', root)) {
    const u = await photoUrl(el.dataset.photo);
    if (u && el.tagName === 'IMG') el.src = u;
    else if (u) el.outerHTML = `<img class="${esc(el.className)}" src="${u}" alt="">`;
  }
}
function loadImg(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => { URL.revokeObjectURL(u); res(i); };
    i.onerror = rej;
    i.src = u;
  });
}
async function savePhoto(file) {
  const img = await loadImg(file);
  const max = 1024, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.75));
  const id = uid();
  await idb.put(id, blob);
  return id;
}
const thumb = (photo, name, cls = 'thumb') => photo
  ? `<img class="${cls}" data-photo="${esc(photo)}" alt="">`
  : `<div class="${cls} ph">${esc((name || '?').trim().charAt(0).toUpperCase())}</div>`;

// ---------------------------------------------------------------- base64
function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBytes(b64) {
  const s = atob(b64.replace(/\s/g, ''));
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
const utf8ToB64 = (str) => bytesToB64(new TextEncoder().encode(str));
const b64ToUtf8 = (b) => new TextDecoder().decode(b64ToBytes(b));
const toB64url = (s) => utf8ToB64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => b64ToUtf8(s.replace(/-/g, '+').replace(/_/g, '/'));

// ---------------------------------------------------------------- GitHub
async function gh(sync, method, path, body) {
  const base = `https://api.github.com/repos/${sync.repo}`;
  const url = !path ? base : path.startsWith('/') ? base + path
    : `${base}/contents/${path.split('/').map(encodeURIComponent).join('/')}` + (method === 'GET' ? `?ref=${encodeURIComponent(sync.branch || 'main')}` : '');
  const r = await fetch(url, {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${sync.token}`, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (method === 'GET' && r.status === 404) return null;
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json()).message; } catch { /* niente */ }
    const e = new Error(`GitHub ${r.status}${msg ? ': ' + msg : ''}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}
async function ghGetFile(sync, path) {
  const j = await gh(sync, 'GET', path);
  if (!j) return null;
  let content = j.content;
  if (!content && j.sha) content = (await gh(sync, 'GET', `/git/blobs/${j.sha}`)).content; // file > 1 MB
  return { sha: j.sha, content };
}
const ghPut = (sync, path, content, sha, message) =>
  gh(sync, 'PUT', path, { message, content, branch: sync.branch || 'main', ...(sha ? { sha } : {}) });

async function testConnection(sync) {
  const r = await gh(sync, 'GET', '');
  if (r === null) throw new Error('Repository non trovato o token senza accesso.');
  return true;
}

// ---------------------------------------------------------------- sincronizzazione
const canon = (v) => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',')}}`
  : JSON.stringify(v);
const serialize = (h) => ({ v: 1, id: h.id, name: h.name, nameAt: h.nameAt || 0, emoji: h.emoji || '🏠', color: h.color || '', lists: h.lists || {}, items: h.items || {}, inventory: h.inventory || {}, products: h.products || {}, codes: h.codes || {}, recipes: h.recipes || {} });

function mergeInto(h, d) {
  let diff = false;
  if ((d.nameAt || 0) > (h.nameAt || 0)) { h.name = d.name; h.nameAt = d.nameAt; h.emoji = d.emoji || h.emoji; h.color = d.color || h.color; diff = true; }
  for (const col of COLS) {
    h[col] ||= {};
    for (const [k, v] of Object.entries(d[col] || {})) {
      const l = h[col][k];
      if (!l || (v.at || 0) > (l.at || 0)) { h[col][k] = v; diff = true; }
    }
  }
  return diff;
}

const timers = {}, running = {};
function scheduleSync(id, delay = 1200) {
  if (!S.houses[id]?.sync) return;
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => syncHouse(id), delay);
}
function setStatus(h, st) {
  h.status = st;
  const d = $(`[data-dot="${h.id}"]`);
  if (d) d.className = `dot ${st}`;
}

async function syncHouse(id) {
  const h = S.houses[id];
  if (!h?.sync) return;
  if (running[id]) { running[id].again = true; return; }
  running[id] = { again: false };
  if (!navigator.onLine) { setStatus(h, 'error'); h.err = 'Offline: sincronizzo appena torna la rete.'; delete running[id]; return; }
  setStatus(h, 'syncing');
  let diff = false;
  try {
    const path = `houses/${h.id}/data.json`;
    for (let attempt = 0; ; attempt++) {
      const f = await ghGetFile(h.sync, path);
      const remote = f ? JSON.parse(b64ToUtf8(f.content)) : null;
      if (remote && mergeInto(h, remote)) diff = true;
      const body = canon(serialize(h));
      if (remote && body === canon(serialize(remote))) break; // già allineati
      try { await ghPut(h.sync, path, utf8ToB64(body), f?.sha, `Aggiorna ${h.name}`); break; }
      catch (e) { if ((e.status === 409 || e.status === 422) && attempt < 4) continue; throw e; } // qualcun altro ha scritto nel frattempo
    }
    if (await syncPhotos(h)) diff = true;
    h.lastSync = now(); h.err = null;
    setStatus(h, 'ok');
  } catch (e) {
    h.err = e.message;
    setStatus(h, 'error');
  } finally {
    save();
    const again = running[id].again;
    delete running[id];
    if (diff && ui.houseId === id) render();
    if (again) scheduleSync(id, 300);
  }
}

async function syncPhotos(h) {
  h.up ||= {};
  const ids = new Set();
  for (const col of ['items', 'inventory', 'products']) for (const o of live(h, col)) if (o.photo) ids.add(o.photo);
  let got = false;
  for (const pid of ids) {
    const path = `houses/${h.id}/photos/${pid}.jpg`;
    const blob = await idb.get(pid);
    if (!blob) {
      const f = await ghGetFile(h.sync, path);
      if (f) { await idb.put(pid, new Blob([b64ToBytes(f.content)], { type: 'image/jpeg' })); h.up[pid] = 1; got = true; }
    } else if (!h.up[pid]) {
      try { await ghPut(h.sync, path, bytesToB64(new Uint8Array(await blob.arrayBuffer())), undefined, 'Foto'); }
      catch (e) { if (e.status !== 422) throw e; } // 422 = esiste già
      h.up[pid] = 1;
    }
  }
  return got;
}

setInterval(() => {
  if (document.visibilityState === 'visible' && ui.houseId && house()?.sync) syncHouse(ui.houseId);
}, 30000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ui.houseId) scheduleSync(ui.houseId, 100); });
window.addEventListener('online', () => ui.houseId && scheduleSync(ui.houseId, 100));

// ---------------------------------------------------------------- condivisione
function shareLink(h) {
  const payload = toB64url(JSON.stringify({ v: 1, i: h.id, n: h.name, r: h.sync.repo, t: h.sync.token, b: h.sync.branch || 'main' }));
  return `${location.origin}${location.pathname}#join=${payload}`;
}
function parseJoin(text) {
  const m = String(text || '').match(/join=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const d = JSON.parse(fromB64url(m[1]));
    return d.i && d.r && d.t ? d : null;
  } catch { return null; }
}
function askJoin(d) {
  const existing = S.houses[d.i];
  modal(`
    <h2><span>Unisciti a una casa</span></h2>
    <p>Vuoi aggiungere <b>${esc(d.n)}</b> a questo dispositivo?</p>
    ${existing ? '<div class="note info">Questa casa è già sul dispositivo: aggiorno solo il collegamento.</div>' : ''}
    <p class="muted small">Le liste, l'inventario e le foto verranno scaricati da GitHub (${esc(d.r)}).</p>
    <div class="actions"><button class="btn grow" data-close>Annulla</button><button class="btn primary grow" id="do-join">Unisciti</button></div>`, (el) => {
    $('#do-join', el).onclick = () => {
      const sync = { repo: d.r, token: d.t, branch: d.b || 'main' };
      if (existing) existing.sync = sync;
      else S.houses[d.i] = { id: d.i, name: d.n, nameAt: 0, emoji: '🏠', lists: {}, items: {}, inventory: {}, products: {}, sync, status: 'syncing', up: {} };
      if (!S.settings.repo) Object.assign(S.settings, sync);
      save();
      closeModal();
      openHouse(d.i);
      syncHouse(d.i);
      toast(`Benvenuto in ${d.n}!`);
    };
  });
}
function checkJoinHash() {
  const d = parseJoin(location.hash);
  if (!d) return;
  history.replaceState(null, '', location.pathname + location.search);
  askJoin(d);
}

// ---------------------------------------------------------------- icone, colori, reparti
const IC = {
  back: '<path d="m15 5-7 7 7 7"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  house: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  home: '<path d="M3 9.5 12 4l9 5.5V20H3z"/><path d="M8 20v-6h8v6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><path d="M14 14h2v2M20 14v6h-6v-2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  cart: '<path d="M3 4h2l2.4 11h10.2L20 8H6.2"/><circle cx="9" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/>',
  box: '<path d="M4 8 12 4l8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  chef: '<path d="M4 11h16v2a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7z"/><path d="M2 11h20M9 4c-.7.8-.7 1.7 0 2.5M13 4c-.7.8-.7 1.7 0 2.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  play: '<rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  barcode: '<path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
};
const icon = (n, s = 22, w = 2.2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;

const HOUSE_COLORS = [['Verde', '#2E7D4F'], ['Blu', '#2F5DA8'], ['Petrolio', '#1F6F78'], ['Viola', '#6B3FA0'], ['Rosso', '#B83A2E'], ['Marrone', '#8A5A2B']];
const houseColor = (h) => (h && h.color) || HOUSE_COLORS[0][1];

// Reparti nell'ordine in cui di solito si gira il supermercato
const REPARTI = [
  ['Frutta e verdura', '#1F6B35', '#D7F2DC', 'mel[ae]|pera|pere\\b|banan|aranc|limon|mandarin|clementin|kiwi|uva|frag|pesc[ah]|albicocc|anguri|melone|ananas|insalat|lattug|rucola|spinac|pomodor|zucchin|melanzan|peperon|carot|cipoll|aglio|patat|broccol|cavol|finocch|sedano|funghi|basilico|prezzemol|zucca|avocado|frutta|verdur|ciliegi|prugn|fichi|mirtill|lampon'],
  ['Carne e pesce', '#9E2A2A', '#FBDCDC', 'carne|pollo|tacchin|manzo|maiale|vitell|salsicc|hamburger|macinat|bistecc|fettin|prosciutt|salam|mortadell|bresaol|speck|wurstel|pancett|pesce|salmone|merluzz|gamber|cozze|vongol|orata|branzin|polp|calamar'],
  ['Latticini e uova', '#1D4E9E', '#DCE8FF', 'latte|yogurt|jogurt|burro|panna|formagg|mozzarell|parmigian|grana|ricott|mascarpon|stracchin|gorgonzol|pecorin|scamorz|provola|uov[ao]|kefir|philadelphia'],
  ['Forno e colazione', '#8A4B00', '#FFE7B8', 'pane|panin|focacc|grissin|fette biscott|biscott|cornett|brioche|merend|cereal|muesli|marmellat|confettur|nutella|miele|caff|\\bt[eè]\\b|tisan|cacao|torta|piadin'],
  ['Dispensa', '#7A4A1E', '#F3E2CF', 'pasta|spaghett|penne|fusill|rigaton|lasagn|riso|farina|zucchero|\\bsale\\b|olio|aceto|passata|pelati|sugo|pesto|legumi|ceci|fagiol|lenticch|tonno|sgombr|mais|olive|spezie|pepe|dado|brodo|cracker|patatine|snack|cioccolat|caramell|maionese|ketchup|lievito'],
  ['Surgelati', '#0E6577', '#D3F1F6', 'surgel|gelat|bastoncin|ghiaccio|piselli'],
  ['Bevande', '#2C6E5A', '#D5F0E6', 'acqua|vino|birra|succo|bibit|coca|aranciata|spremut|liquor|prosecco|spumante|chinotto|gassosa'],
  ['Casa e pulizia', '#6A2E8C', '#F1DEFA', 'detersiv|piatti|lavastovigl|bucato|ammorbid|candeggin|sgrassat|spugn|carta|scottex|sacchett|spazzatur|alluminio|pellicol|tovagliol|\\bpile\\b|lampadin|anticalcare|ammoniac|alcol'],
  ['Igiene e cura', '#9C2A6A', '#FADCEC', 'shampoo|balsamo|bagnoschiuma|docciaschiuma|sapone|dentifric|spazzolin|deodorant|assorbent|pannolin|rasoi|crema|cotton|cerott|salviett|igienic|collutorio'],
  ['Altro', '#5C4F48', '#ECE3DC', ''],
].map(([name, ink, tint, re]) => ({ name, ink, tint, re: re ? new RegExp(re, 'i') : null }));
const repByName = (n) => REPARTI.find((r) => norm(r.name) === norm(n));
const guessRep = (name) => (REPARTI.find((r) => r.re && r.re.test(name)) || REPARTI[REPARTI.length - 1]).name;
const catOf = (h, o) => o.cat || (o.productId && h.products[o.productId]?.cat) || guessRep(o.name);
const repStyle = (cat) => { const r = repByName(cat) || REPARTI[REPARTI.length - 1]; return `--ci:${r.ink};--ct:${r.tint}`; };

// ---------------------------------------------------------------- navigazione e render
function openHouse(id) {
  ui.view = 'house'; ui.houseId = id; ui.listId = null;
  S.lastHouse = id; save();
  window.scrollTo(0, 0);
  render();
  scheduleSync(id, 50);
}
function goHome() { ui.view = 'home'; ui.houseId = null; S.lastHouse = null; save(); render(); }

const barFrom = {};
function render() {
  const app = $('#app');
  const a = document.activeElement;
  const keep = a && a.id && app.contains(a) ? { id: a.id, v: a.value, s: a.selectionStart } : null;
  if (ui.view === 'house' && !house()) ui.view = 'home';
  const color = ui.view === 'house' ? houseColor(house()) : HOUSE_COLORS[0][1];
  document.documentElement.style.setProperty('--house', color);
  $('meta[name="theme-color"]').setAttribute('content', color);
  app.innerHTML = ui.view === 'home' ? viewHome() : viewHouse();
  if (keep) { const e = document.getElementById(keep.id); if (e) { e.value = keep.v; e.focus(); try { e.setSelectionRange(keep.s, keep.s); } catch { /* niente */ } } }
  ui.anim = null; ui.fresh = null;
  // la barra di avanzamento scorre dal valore precedente al nuovo
  const bar = $('.bar i', app);
  if (bar) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = bar.dataset.to; barFrom[bar.dataset.key] = bar.dataset.to; }));
  hydratePhotos(app);
}

function viewHome() {
  const hs = Object.values(S.houses).sort(byName);
  return `
  <header class="hero">
    <div class="hero-top"><span class="house-pill">${icon('house', 18)}<span>Spesa di Casa</span></span><span class="grow"></span>
      <button class="hbtn" data-act="settings" aria-label="Impostazioni">${icon('gear')}</button></div>
    <div class="hero-row"><div><h1>Le tue case</h1><div class="sub">${hs.length ? `${hs.length} ${hs.length === 1 ? 'casa' : 'case'}` : 'Inizia creando la prima'}</div></div></div>
  </header>
  <main>
    ${hs.length ? hs.map((h) => {
      const toBuy = live(h, 'items').filter((i) => !i.done).length;
      const inv = live(h, 'inventory').length;
      return `<button class="house-card" data-act="open-house" data-id="${h.id}" style="--house:${houseColor(h)}">
        <span class="hc-icon">${esc(h.emoji || '🏠')}</span>
        <span class="grow"><span class="t">${esc(h.name)}</span><br><span class="s">${toBuy} da comprare · ${inv} in casa</span></span>
        <span class="dot ${h.sync ? h.status || 'ok' : 'local'}" data-dot="${h.id}"></span></button>`;
    }).join('') : `<div class="empty"><div class="big">${icon('house', 34)}</div>Nessuna casa ancora.<br>Creane una o unisciti a quella di qualcun altro con il QR code.</div>`}
  </main>
  <div class="bottom-actions">
    <button class="btn grow" data-act="scan">${icon('scan')} Unisciti</button>
    <button class="btn dark grow" data-act="new-house">${icon('plus')} Nuova casa</button>
  </div>`;
}

function viewHouse() {
  const h = house();
  let title, stat = '', sub = '', bar = '';
  if (ui.tab === 'list') {
    const cur = currentList(h);
    const its = cur ? live(h, 'items').filter((i) => i.listId === cur.id) : [];
    const n = its.filter((i) => i.done).length;
    title = esc(cur ? cur.name : 'Spesa');
    if (its.length) {
      stat = `<div class="stat"><b>${n}</b><span>/${its.length}</span><small>nel carrello</small></div>`;
      const key = `${h.id}:${cur.id}`, to = Math.round((n / its.length) * 100) + '%';
      bar = `<div class="bar" role="progressbar" aria-valuenow="${n}" aria-valuemax="${its.length}" aria-label="Presi"><i style="width:${barFrom[key] || to}" data-to="${to}" data-key="${key}"></i></div>`;
    } else sub = 'Lista vuota';
  } else if (ui.tab === 'inv') {
    const all = live(h, 'inventory');
    const soon = all.filter((i) => i.exp && (new Date(i.exp + 'T00:00') - new Date(new Date().toDateString())) / 864e5 <= 3).length;
    const out = all.filter((i) => !(i.qty > 0)).length;
    title = 'In casa';
    sub = [`${all.length} prodotti`, soon && `${soon} in scadenza`, out && `${out} finiti`].filter(Boolean).join(' · ');
  } else if (ui.tab === 'ric') {
    title = 'Ricette';
    if (RIC.list) {
      const inv = invIndex(h);
      const ok = allRecipes(h).filter((r) => !recipeMatch(inv, r).missing.length).length;
      sub = inv.length ? (ok ? `${ok} ${ok === 1 ? 'puoi farla' : 'puoi farle'} con quello che hai` : 'Scopri cosa ti manca') : `${allRecipes(h).length} ricette di casa`;
    } else sub = 'Carico le ricette…';
  } else if (ui.tab === 'off') {
    title = 'Offerte';
    sub = OFF.data ? `${OFF.data.offerte.length} offerte · aggiornate ${fmtAgg(OFF.data.aggiornato)}` : OFF.err ? 'Offerte non disponibili' : 'Carico le offerte…';
  } else {
    title = 'Prodotti';
    const n = live(h, 'products').length;
    sub = n ? `${n} prodotti con foto` : 'Il catalogo di casa';
  }
  const toBuy = live(h, 'items').filter((i) => !i.done && i.listId === currentList(h)?.id).length;
  const tabs = [['list', 'list', 'Lista', toBuy], ['inv', 'home', 'In casa'], ['ric', 'chef', 'Ricette'], ['off', 'tag', 'Offerte'], ['prod', 'camera', 'Prodotti']];
  const body = ui.tab === 'list' ? viewList(h) : ui.tab === 'inv' ? viewInv(h) : ui.tab === 'off' ? viewOffers(h) : ui.tab === 'ric' ? viewRecipes(h) : viewProd(h);
  return `
  <header class="hero">
    <div class="hero-top">
      <button class="house-pill" data-act="home" aria-label="Cambia casa">${esc(h.emoji || '🏠')}<span>${esc(h.name)}</span>${icon('chev', 14, 2.8)}</button>
      <span class="grow"></span>
      <button class="hbtn" data-act="sync-info" aria-label="Stato sincronizzazione"><span class="dot ${h.sync ? h.status || 'ok' : 'local'}" data-dot="${h.id}"></span></button>
      <button class="hbtn" data-act="share" aria-label="Condividi con QR">${icon('qr', 20)}</button>
      <button class="hbtn" data-act="house-settings" aria-label="Impostazioni casa">${icon('gear', 20)}</button>
    </div>
    <div class="hero-row"><div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${stat}</div>
    ${bar}
  </header>
  <main>${body}</main>
  <nav class="pillnav">${tabs.map(([k, ic, l, n]) => ui.tab === k
    ? `<button class="on" data-act="tab" data-tab="${k}" aria-current="page">${icon(ic, 20)}<span>${l}</span>${n ? `<span class="n">${n}</span>` : ''}</button>`
    : `<button data-act="tab" data-tab="${k}" aria-label="${l}">${icon(ic, 22, 2)}${n ? `<span class="n">${n}</span>` : ''}</button>`).join('')}</nav>`;
}

function currentList(h) {
  const lists = live(h, 'lists').sort((a, b) => (a.created || a.at) - (b.created || b.at));
  return lists.find((l) => l.id === ui.listId) || lists[0] || null;
}

function viewList(h) {
  const lists = live(h, 'lists').sort((a, b) => (a.created || a.at) - (b.created || b.at));
  const cur = currentList(h);
  const chips = `<div class="chips">${lists.map((l) => `<button class="chip ${cur && l.id === cur.id ? 'on' : ''}" data-act="pick-list" data-id="${l.id}">${esc(l.name)}</button>`).join('')}
    <button class="chip" data-act="new-list">${icon('plus', 16, 2.6)} Lista</button>${cur ? `<button class="chip" data-act="edit-list" aria-label="Rinomina o elimina la lista">${icon('pencil', 16)}</button>` : ''}</div>`;
  if (!cur) return chips + `<div class="empty"><div class="big">${icon('list', 34)}</div>Nessuna lista. Creane una con “Lista”.</div>`;
  const items = live(h, 'items').filter((i) => i.listId === cur.id);
  const done = items.filter((i) => i.done);
  const names = [...new Set([...live(h, 'products'), ...live(h, 'inventory')].map((p) => p.name))];
  const groups = {};
  for (const i of items) (groups[catOf(h, i)] ||= []).push(i);
  const order = (c) => { const k = REPARTI.findIndex((r) => r.name === c); return k < 0 ? REPARTI.length - 1.5 : k; };
  const row = (i, cat) => `<div class="item ${i.done ? 'is-done' : ''} ${ui.anim === i.id ? 'anim' : ''} ${ui.fresh && ui.fresh === i.id ? 'fresh' : ''}" data-act="toggle" data-id="${i.id}" role="button" tabindex="0" aria-pressed="${!!i.done}">
      <button class="thumb-btn" data-act="edit-item" data-id="${i.id}" aria-label="Dettagli di ${esc(i.name)}" style="${repStyle(cat)}">${thumb(i.photo, i.name)}</button>
      <span class="main"><span class="iname">${esc(i.name)}</span>${i.note ? `<span class="imeta">${esc(i.note)}</span>` : ''}${!i.done ? offerHint(i) : ''}</span>
      ${i.qty && (i.qty != 1 || i.unit) ? `<span class="iqty">${fmtQty(i.qty)} ${esc(i.unit || '')}</span>` : ''}
      <span class="check">${icon('check', 16, 3.4)}</span>
    </div>`;
  const grp = Object.keys(groups).sort((a, b) => order(a) - order(b)).map((c) => `<section class="grp">
      <span class="cat-pill" style="${repStyle(c)}">${esc(c)}</span>
      ${groups[c].sort(byName).map((i) => row(i, c)).join('')}</section>`).join('');
  return chips + `
    <form class="add-row" data-form="add-item">
      <input id="add-item" list="names" placeholder="Cosa manca? (es. 2 latte)" autocomplete="off" enterkeyhint="done" aria-label="Aggiungi alla lista">
      <datalist id="names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <button class="btn dark" type="submit" aria-label="Aggiungi">${icon('plus', 24, 3)}</button>
    </form>
    ${done.length ? `<div class="cartbar"><span class="t">${icon('cart', 20)} ${done.length} nel carrello</span>
      <button class="btn small primary" data-act="to-inventory">${icon('home', 16)} In casa</button><button class="btn small soft" data-act="clear-done">Togli</button></div>` : ''}
    ${items.length ? grp + `<p class="center muted small">Tocca una voce per metterla nel carrello · tocca l’immagine per i dettagli</p>`
      : `<div class="empty"><div class="big">${icon('cart', 34)}</div>La lista è vuota.<br>Scrivi qui sopra cosa manca.</div>`}`;
}

function expiryTag(d) {
  if (!d) return '';
  const days = Math.round((new Date(d + 'T00:00') - new Date(new Date().toDateString())) / 864e5);
  const txt = new Date(d + 'T00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  if (days < 0) return `<span class="tag danger">scaduto ${txt}</span>`;
  if (days <= 3) return `<span class="tag warn">scade ${days === 0 ? 'oggi' : days === 1 ? 'domani' : txt}</span>`;
  return `<span class="tag">scade ${txt}</span>`;
}

function viewInv(h) {
  const all = live(h, 'inventory');
  const locs = ['Tutti', ...new Set([...LOCATIONS.filter((l) => all.some((i) => i.loc === l)), ...all.map((i) => i.loc).filter(Boolean)])];
  if (!locs.includes(ui.loc)) ui.loc = 'Tutti';
  const q = norm(ui.q);
  const list = all.filter((i) => (ui.loc === 'Tutti' || i.loc === ui.loc) && (!q || norm(i.name).includes(q))).sort(byName);
  const out = list.filter((i) => !(i.qty > 0));
  const ok = list.filter((i) => i.qty > 0);
  const row = (i) => `<div class="item ${i.qty > 0 ? '' : 'zero'}" style="cursor:default">
      <button class="thumb-btn" data-act="edit-inv" data-id="${i.id}" aria-label="Dettagli di ${esc(i.name)}" style="${repStyle(catOf(h, i))}">${thumb(i.photo, i.name)}</button>
      <button class="main" data-act="edit-inv" data-id="${i.id}" style="text-align:left"><span class="iname" style="display:block">${esc(i.name)}</span>
        <span class="imeta">${i.loc ? `<span>${esc(i.loc)}</span>` : ''}${i.note ? `<span>${esc(i.note)}</span>` : ''}${expiryTag(i.exp)}${i.qty > 0 ? '' : '<span class="tag danger">finito</span>'}</span></button>
      <span class="stepper"><button data-act="inv-dec" data-id="${i.id}" aria-label="Meno">−</button><span class="q ${ui.anim === i.id ? 'bump' : ''}">${fmtQty(i.qty || 0)}</span><button data-act="inv-inc" data-id="${i.id}" aria-label="Più">+</button></span>
      <button class="icon-btn" data-act="inv-to-list" data-id="${i.id}" aria-label="Metti ${esc(i.name)} in lista">${icon('cart', 20)}</button>
    </div>`;
  return `
    <div class="add-row"><input id="inv-search" placeholder="Cerca in casa…" value="${esc(ui.q)}" data-input="q" autocomplete="off" aria-label="Cerca in casa"><button class="btn primary" data-act="scan-codes" aria-label="Scansiona i codici a barre">${icon('barcode', 24, 2.4)}</button><button class="btn dark" data-act="new-inv" aria-label="Aggiungi in casa">${icon('plus', 24, 3)}</button></div>
    <div class="chips">${locs.map((l) => `<button class="chip ${ui.loc === l ? 'on' : ''}" data-act="loc" data-loc="${esc(l)}">${esc(l)}</button>`).join('')}</div>
    ${!list.length ? `<div class="empty"><div class="big">${icon('home', 34)}</div>${all.length ? 'Niente qui.' : 'L’inventario è vuoto. Aggiungi quello che hai in casa, oppure sposta qui la spesa appena fatta dalla lista.'}</div>` : ''}
    ${out.length ? `<div class="section-title"><span>Finiti (${out.length})</span><button class="btn small soft" data-act="out-to-list">${icon('cart', 16)} Tutti in lista</button></div><div class="rows">${out.map(row).join('')}</div>` : ''}
    ${ok.length ? `${out.length ? '<div class="section-title"><span>In casa</span></div>' : ''}<div class="rows">${ok.map(row).join('')}</div>` : ''}`;
}

function viewProd(h) {
  const q = norm(ui.pq);
  const list = live(h, 'products').filter((p) => !q || norm(p.name).includes(q) || norm(p.cat).includes(q)).sort(byName);
  return `
    <div class="add-row"><input id="prod-search" placeholder="Cerca prodotti…" value="${esc(ui.pq)}" data-input="pq" autocomplete="off" aria-label="Cerca prodotti"><button class="btn dark" data-act="new-prod" aria-label="Nuovo prodotto">${icon('plus', 24, 3)}</button></div>
    ${list.length ? `<div class="grid">${list.map((p) => `<button class="pcard" data-act="edit-prod" data-id="${p.id}" style="${repStyle(catOf(h, p))}">
        ${p.photo ? `<img class="img" data-photo="${esc(p.photo)}" alt="">` : `<span class="img">${esc(p.name.charAt(0).toUpperCase())}</span>`}
        <div class="n">${esc(p.name)}</div><div class="c">${esc(catOf(h, p))}</div></button>`).join('')}</div>`
      : `<div class="empty"><div class="big">${icon('camera', 34)}</div>${live(h, 'products').length ? 'Nessun risultato.' : 'Fotografa i prodotti che compri di solito (la marca giusta, il formato giusto) così chiunque faccia la spesa sa cosa prendere.'}</div>`}`;
}

// ---------------------------------------------------------------- offerte
const OFFERTE_URLS = ['https://raw.githubusercontent.com/DraxArden/spesa-app/main/offerte.json', 'offerte.json'];
const NEGOZI = {
  lidl: ['Lidl', '#0050AA', '#FFF000'], eurospin: ['Eurospin', '#003D7C', '#FFFFFF'], conad: ['Conad', '#D6001C', '#FFFFFF'],
  coop: ['Coop', '#C8102E', '#FFFFFF'], md: ['MD', '#00539F', '#FFFFFF'], acquaesapone: ['Acqua & Sapone', '#006F9F', '#FFFFFF'],
};
const OFF = { data: null, at: 0, err: null, loading: null };
try { const c = JSON.parse(localStorage.getItem('spesa.offerte')); if (c && c.data) { OFF.data = c.data; OFF.at = c.at; } } catch { /* niente */ }

function loadOffers(force) {
  if (OFF.loading) return OFF.loading;
  if (!force && OFF.data && Date.now() - OFF.at < 3 * 3600e3) return Promise.resolve();
  OFF.loading = (async () => {
    for (const u of OFFERTE_URLS) {
      try {
        const r = await fetch(u, { cache: 'no-store' });
        if (!r.ok) continue;
        const d = await r.json();
        if (!Array.isArray(d.offerte)) continue;
        OFF.data = d; OFF.at = Date.now(); OFF.err = null;
        try { localStorage.setItem('spesa.offerte', JSON.stringify({ data: d, at: OFF.at })); } catch { /* spazio pieno */ }
        return;
      } catch { /* prova la prossima */ }
    }
    if (!OFF.data) OFF.err = 'Non riesco a scaricare le offerte. Controlla la connessione e riprova.';
  })().finally(() => { OFF.loading = null; if (ui.view === 'house') render(); });
  return OFF.loading;
}

const euro = (n) => `${(+n).toFixed(2).replace('.', ',')} €`;
const fmtDay = (d) => new Date(d + 'T00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
function fmtAgg(iso) {
  const d = new Date(iso), t = new Date();
  const hh = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === t.toDateString()) return `oggi alle ${hh}`;
  if (d.toDateString() === new Date(t - 864e5).toDateString()) return `ieri alle ${hh}`;
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const toks = (s) => fold(s).split(' ').filter(Boolean);
const STOP = new Set(['con', 'del', 'della', 'delle', 'dei', 'per', 'senza', 'alla', 'allo', 'agli', 'alle', 'gli', 'una', 'uno']);
// "mele" trova "Mela", "uova" trova "Uovo", ma "pane" non trova "Panna" né "Panettone"
function matches(o, q, loose) {
  const ws = toks(q).filter((w) => (w.length >= 3 || /\d/.test(w)) && !STOP.has(w));
  if (!ws.length) return !loose ? false : true;
  const ot = o._k || (o._k = toks(`${o.nome} ${o.marca}`));
  return ws.every((w) => {
    const st = w.length > 3 ? w.slice(0, -1) : w;
    return ot.some((t) => t === w || (loose && t.startsWith(w)) || (t.startsWith(st) && /^[aeiou]{0,2}$/.test(t.slice(st.length))));
  });
}
// per gli avvisi nella lista: la prima parola cercata deve stare all'inizio del nome dell'offerta
function headMatch(o, q, n = 2) {
  const w = toks(q).find((x) => x.length >= 3 && !STOP.has(x));
  if (!w) return false;
  const st = w.length > 3 ? w.slice(0, -1) : w;
  const head = toks(o.nome).filter((t) => t.length >= 3 && !/^\d/.test(t)).slice(0, n);
  return head.some((t) => t === w || (t.startsWith(st) && /^[aeiou]{0,2}$/.test(t.slice(st.length))));
}
const liveOffers = () => { const today = new Date().toISOString().slice(0, 10); return (OFF.data?.offerte || []).filter((o) => !o.al || o.al >= today); };
const storePill = (k) => { const [n, bg, fg] = NEGOZI[k] || [k, '#555', '#fff']; return `<span class="store" style="background:${bg};color:${fg}">${esc(n)}</span>`; };

function viewOffers(h) {
  loadOffers();
  const d = OFF.data;
  const search = `<div class="add-row"><input id="off-search" type="search" placeholder="Cerca un prodotto in offerta…" value="${esc(ui.oq)}" data-input="oq" autocomplete="off" aria-label="Cerca nelle offerte" enterkeyhint="search"></div>`;
  if (!d) return search + `<div class="empty"><div class="big">${icon('tag', 34)}</div>${OFF.err ? esc(OFF.err) : 'Carico le offerte…'}</div>`;
  const all = liveOffers();
  const stores = Object.keys(NEGOZI).filter((k) => all.some((o) => o.negozio === k));
  if (ui.ost !== 'tutti' && !stores.includes(ui.ost)) ui.ost = 'tutti';
  const chips = `<div class="chips">${['tutti', ...stores].map((k) => `<button class="chip ${ui.ost === k ? 'on' : ''}" data-act="off-store" data-st="${k}">${k === 'tutti' ? 'Tutti' : esc(NEGOZI[k][0])} <span class="muted small">${k === 'tutti' ? all.length : all.filter((o) => o.negozio === k).length}</span></button>`).join('')}</div>`;
  const disc = (o) => (o.pieno ? 1 - o.prezzo / o.pieno : 0);
  const list = all.filter((o) => (ui.ost === 'tutti' || o.negozio === ui.ost) && matches(o, ui.oq, true))
    .sort(ui.oq.trim() ? (a, b) => a.prezzo - b.prezzo : (a, b) => disc(b) - disc(a));
  const cur = currentList(h);
  const inList = (o) => cur && live(h, 'items').some((i) => i.listId === cur.id && !i.done && (i.offerId === o.id || norm(i.name) === norm(o.nome)));
  const card = (o) => {
    const added = inList(o);
    return `<div class="offer">
      ${o.img ? `<img class="oimg" src="${esc(o.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="oimg"></span>'}
      <div class="obody">
        <div class="otop">${storePill(o.negozio)}${o.sconto ? `<span class="tag warn">${esc(o.sconto)}</span>` : ''}${o.nota ? `<span class="tag">${esc(o.nota)}</span>` : ''}</div>
        <a class="oname" href="${esc(o.url || '#')}" target="_blank" rel="noopener">${esc(o.nome)}</a>
        <div class="imeta">${[o.marca, o.formato].filter(Boolean).map(esc).join(' · ')}</div>
        <div class="oprice"><b>${euro(o.prezzo)}</b>${o.pieno ? `<s>${euro(o.pieno)}</s>` : ''}${o.unitario ? `<small>${esc(o.unitario)}</small>` : ''}</div>
        <div class="obottom"><span class="imeta">${o.al ? `fino al ${fmtDay(o.al)}` : ''}</span>
          <button class="btn small ${added ? 'soft' : 'dark'}" data-act="off-add" data-id="${esc(o.id)}" aria-label="Aggiungi ${esc(o.nome)} alla lista">${added ? `${icon('check', 16, 3)} In lista` : `${icon('plus', 16, 3)} Lista`}</button></div>
      </div>
    </div>`;
  };
  const shown = list.slice(0, ui.omax);
  const flyers = Object.entries(d.volantini || {}).map(([k, v]) => `<a class="flyer" href="${esc(v.url)}" target="_blank" rel="noopener">${storePill(k)}<span class="grow"><b>Sfoglia il volantino</b><br><span class="imeta">${esc(v.nota || '')}</span></span>${icon('ext', 18)}</a>`).join('');
  const where = ui.ost === 'tutti' ? stores.map((k) => NEGOZI[k][0]).join(' ed ') : NEGOZI[ui.ost][0];
  return search + chips
    + (list.length
      ? `<div class="offers">${shown.map(card).join('')}</div>${list.length > shown.length ? `<button class="btn" style="width:100%;margin-top:10px" data-act="off-more">Mostra altre (${list.length - shown.length})</button>` : ''}`
      : `<div class="empty"><div class="big">${icon('search', 34)}</div>${ui.oq ? `Nessuna offerta per “${esc(ui.oq)}” da ${esc(where)}.<br>Prova a guardare nei volantini qui sotto.` : 'Nessuna offerta al momento.'}</div>`)
    + `<div class="section-title"><span>Altri volantini della zona</span></div><div class="rows">${flyers}</div>`
    + `<p class="center muted small">Le offerte di ${esc(stores.map((k) => NEGOZI[k][0]).join(' ed ') || 'Lidl ed Eurospin')} si aggiornano ogni mattina dai siti ufficiali: sono le offerte nazionali, controlla che ci siano anche nel tuo punto vendita.</p>`;
}

function addOffer(h, id) {
  const o = liveOffers().find((x) => x.id === id);
  if (!o) return;
  const l = currentList(h) || put(h, 'lists', { id: uid(), name: 'Spesa', created: now() });
  const ex = live(h, 'items').find((i) => i.listId === l.id && !i.done && (i.offerId === o.id || norm(i.name) === norm(o.nome)));
  if (ex) { toast(`“${o.nome}” è già in “${l.name}”`); return; }
  const shop = NEGOZI[o.negozio]?.[0] || o.negozio;
  put(h, 'items', {
    id: uid(), listId: l.id, name: o.nome, qty: 1, unit: '', done: false, created: now(), photo: null, productId: null, offerId: o.id,
    note: [`${shop} ${euro(o.prezzo)}`, o.al && `fino al ${fmtDay(o.al)}`, o.marca].filter(Boolean).join(' · '),
  });
  toast(`🛒 ${o.nome} (${shop}) aggiunto a ${l.name}`);
}

// piccolo avviso sotto le voci della lista che sono in offerta da qualche parte
function offerHint(i) {
  if (!OFF.data || i.offerId) return '';
  const ms = liveOffers().filter((o) => matches(o, i.name, false) && headMatch(o, i.name));
  if (!ms.length) return '';
  const best = ms.reduce((a, b) => (a.prezzo <= b.prezzo ? a : b));
  const shop = NEGOZI[best.negozio]?.[0] || best.negozio;
  const txt = ms.length === 1 ? `In offerta da ${shop} a ${euro(best.prezzo)}` : `${ms.length} offerte, da ${euro(best.prezzo)} (${shop})`;
  return `<button class="ohint" data-act="off-search-item" data-q="${esc(i.name)}">${icon('tag', 13, 2.4)} ${esc(txt)}</button>`;
}

// ---------------------------------------------------------------- codici a barre
// Si inquadrano i prodotti uno dopo l'altro: ogni codice viene cercato su Open Food Facts (gratuito),
// si toglie la marca e si tiene solo cosa è. Le correzioni fatte a mano restano "imparate" per tutta la casa.
const OFF_DB = [
  ['https://world.openfoodfacts.org', null],
  ['https://world.openproductsfacts.org', 'Casa e pulizia'],
  ['https://world.openbeautyfacts.org', 'Igiene e cura'],
];
const OFF_CATS = [
  [/frozen|surgel/, 'Surgelati'],
  [/(^|:)eggs|dairies|cheeses|milks|yogurts|butters|creams|fermented-milk/, 'Latticini e uova'],
  [/fruits|vegetables|salads|fresh-herbs|potatoes/, 'Frutta e verdura'],
  [/meats|hams|sausages|salamis|fishes|seafood|poultry|cold-cuts/, 'Carne e pesce'],
  [/beverages|waters|wines|beers|juices|sodas|alcoholic/, 'Bevande'],
  [/pastas|rices|flours|oils|sauces|canned|legumes|condiments|salty-snacks|crisps|sugars|salts|spices|tomato/, 'Dispensa'],
  [/breads|biscuits|breakfast|coffees|teas|cereals|pastries|cakes|spreads|jams|honeys|chocolates|sweet-snacks|confectioneries/, 'Forno e colazione'],
];
let codeCache = {};
try { codeCache = JSON.parse(localStorage.getItem('spesa.codici')) || {}; } catch { /* niente */ }
const saveCodeCache = () => {
  const keys = Object.keys(codeCache);
  if (keys.length > 800) keys.slice(0, keys.length - 800).forEach((k) => delete codeCache[k]);
  try { localStorage.setItem('spesa.codici', JSON.stringify(codeCache)); } catch { /* pieno */ }
};

// "Passata di Pomodoro MUTTI" -> "Passata di pomodoro"; tiene le sigle come DOP, IGP, UHT
function genericName(p) {
  const pick = (s) => String(s || '').trim();
  const gen = pick(p.generic_name_it);
  let n = gen && gen.length <= 45 ? gen : pick(p.product_name_it) || pick(p.product_name) || gen || pick(p.generic_name);
  for (const b of String(p.brands || '').split(',').map((x) => x.trim()).filter((x) => x.length > 1)) {
    n = n.replace(new RegExp(`(^|\\s|-)${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$|,|-)`, 'ig'), ' ');
  }
  n = n.replace(/\s{2,}/g, ' ').replace(/^[\s\-–,.:]+|[\s\-–,.:]+$/g, '').trim();
  if (!n) return '';
  n = n.split(' ').map((w) => (/^[A-Z]{2,4}$/.test(w) ? w : w.toLowerCase())).join(' ');
  return n.charAt(0).toUpperCase() + n.slice(1);
}
function catFromTags(tags, fallback) {
  const t = (tags || []).join(' ');
  for (const [re, cat] of OFF_CATS) if (re.test(t)) return cat;
  return fallback || '';
}
const validEan = (c) => {
  if (!/^\d{8}$|^\d{12,13}$/.test(c)) return false;
  const d = c.padStart(13, '0').split('').map(Number);
  const sum = d.slice(0, 12).reduce((s, x, i) => s + x * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === d[12];
};

async function lookupCode(h, code) {
  const own = h.codes?.[code];
  if (own && !own.del) return { name: own.name, cat: own.cat || '', size: own.size || '', src: 'casa' };
  if (codeCache[code]) return codeCache[code];
  for (const [base, cat] of OFF_DB) {
    let r;
    try { r = await fetch(`${base}/api/v2/product/${code}.json?fields=product_name,product_name_it,generic_name,generic_name_it,brands,quantity,categories_tags&lc=it`); }
    catch { return { error: true }; }
    if (!r.ok) continue;
    const j = await r.json().catch(() => null);
    if (!j || j.status !== 1 || !j.product) continue;
    const name = genericName(j.product);
    if (!name) continue;
    const res = { name, size: String(j.product.quantity || '').trim(), cat: catFromTags(j.product.categories_tags, cat), src: 'off' };
    codeCache[code] = res;
    saveCodeCache();
    return res;
  }
  return null;
}

function loadScript(src) {
  return new Promise((res, rej) => {
    if ([...document.scripts].some((s) => s.src.endsWith(src))) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
}
async function makeDecoder() {
  if ('BarcodeDetector' in window) {
    try {
      const f = await BarcodeDetector.getSupportedFormats();
      const want = ['ean_13', 'ean_8', 'upc_a', 'upc_e'].filter((x) => f.includes(x));
      if (want.includes('ean_13')) {
        const det = new BarcodeDetector({ formats: want });
        return async (video) => (await det.detect(video)).map((b) => b.rawValue);
      }
    } catch { /* passo alla libreria */ }
  }
  await loadScript('lib/zxing.min.js');
  const Z = window.ZXing;
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]);
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    // solo la fascia centrale, dove c'è il riquadro
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return [];
    const sw = vw * 0.9, sh = vh * 0.45, sc = Math.min(1, 960 / sw);
    c.width = Math.round(sw * sc); c.height = Math.round(sh * sc);
    ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    try {
      const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)));
      return [reader.decode(bmp).getText()];
    } catch { return []; }
  };
}
let audioCtx;
function beep() {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 1760; g.gain.value = 0.08;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.09);
  } catch { /* niente */ }
  try { navigator.vibrate && navigator.vibrate(50); } catch { /* niente */ }
}

function scanCodes() {
  const h = house();
  const batch = [];
  let stream = null, closed = false, loc = ui.loc !== 'Tutti' ? ui.loc : 'Dispensa', last = '', lastAt = 0;
  onCloseModal = () => { closed = true; stream && stream.getTracks().forEach((t) => t.stop()); };
  const locs = [...new Set([...LOCATIONS, ...live(h, 'inventory').map((i) => i.loc).filter(Boolean)])];
  modal(`
    <h2><span>Scansiona i prodotti</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="video-wrap scan"><video id="sv" playsinline muted></video><div class="frame bar-frame"></div>
      <div class="scan-flash" id="sflash"></div><button class="hbtn torch" id="torch" hidden aria-label="Torcia">${icon('sun', 20)}</button></div>
    <p class="center muted small" id="smsg">Inquadra il codice a barre di un prodotto alla volta.</p>
    <div class="field"><label>Dove li metti</label><div class="chips" id="slocs">${locs.map((l) => `<button class="chip ${l === loc ? 'on' : ''}" data-loc="${esc(l)}">${esc(l)}</button>`).join('')}</div></div>
    <div id="sbatch"></div>
    <form class="add-row" id="sman" style="margin-top:8px"><input id="scode" inputmode="numeric" placeholder="…oppure scrivi il codice" autocomplete="off" aria-label="Codice a barre"><button class="btn soft" type="submit">Aggiungi</button></form>
    <div class="actions"><button class="btn primary grow" id="sdone" disabled>Aggiungi in casa</button></div>
    <p class="center muted small">Nomi da <a href="https://it.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>, database libero e gratuito.</p>`, async (m) => {
    const box = $('#sbatch', m);
    const draw = () => {
      const n = batch.reduce((s, b) => s + b.qty, 0);
      box.innerHTML = batch.length ? `<div class="rows">${batch.map((b, k) => `<div class="item scanrow" style="${repStyle(b.cat || guessRep(b.name || ''))}">
          <span class="thumb ph">${b.status === 'cerco' ? '…' : esc((b.name || '?').charAt(0).toUpperCase())}</span>
          <span class="main"><input class="sname" data-k="${k}" value="${esc(b.name || '')}" placeholder="${b.status === 'cerco' ? 'Cerco…' : 'Cos’è? (es. Passata di pomodoro)'}" aria-label="Nome del prodotto">
            <span class="imeta">${b.status === 'nuovo' ? '<span class="tag warn">non trovato: scrivi cos’è</span>' : b.status === 'errore' ? '<span class="tag danger">senza rete: scrivi cos’è</span>' : esc(b.size || '')}</span></span>
          <span class="stepper"><button data-dec="${k}" aria-label="Meno">−</button><span class="q">${b.qty}</span><button data-inc="${k}" aria-label="Più">+</button></span>
        </div>`).join('')}</div>` : '';
      const btn = $('#sdone', m);
      btn.disabled = !batch.length || batch.some((b) => b.status === 'cerco');
      btn.textContent = n ? `Aggiungi ${n} ${n === 1 ? 'prodotto' : 'prodotti'} in casa` : 'Aggiungi in casa';
    };
    box.addEventListener('input', (e) => { const k = e.target.dataset.k; if (k != null) { batch[k].name = e.target.value; batch[k].edited = true; $('#sdone', m).disabled = batch.some((b) => b.status === 'cerco'); } });
    box.addEventListener('click', (e) => {
      const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]');
      if (inc) { batch[inc.dataset.inc].qty++; draw(); }
      if (dec) { const b = batch[dec.dataset.dec]; if (--b.qty <= 0) batch.splice(dec.dataset.dec, 1); draw(); }
    });
    $('#slocs', m).addEventListener('click', (e) => {
      const b = e.target.closest('[data-loc]'); if (!b) return;
      loc = b.dataset.loc; $$('#slocs .chip', m).forEach((x) => x.classList.toggle('on', x === b));
    });
    const add = async (code) => {
      const ex = batch.find((b) => b.code === code);
      const fl = $('#sflash', m); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
      beep();
      if (ex) { ex.qty++; draw(); $('#smsg', m).textContent = `${ex.name || code}: ${ex.qty}`; return; }
      const b = { code, qty: 1, status: 'cerco', name: '', size: '', cat: '' };
      batch.unshift(b); draw();
      const r = await lookupCode(h, code);
      if (r && !r.error) { b.name = b.edited ? b.name : r.name; b.size = r.size; b.cat = r.cat; b.status = 'ok'; b.src = r.src; }
      else b.status = r && r.error ? 'errore' : 'nuovo';
      $('#smsg', m).textContent = b.name ? `Trovato: ${b.name}` : 'Prodotto non trovato: scrivi tu cos’è.';
      draw();
    };
    $('#sman', m).onsubmit = (e) => {
      e.preventDefault();
      const c = $('#scode', m).value.replace(/\D/g, '');
      if (!validEan(c)) { toast('Codice non valido'); return; }
      $('#scode', m).value = '';
      add(c);
    };
    $('#sdone', m).onclick = () => {
      const t = now();
      let n = 0;
      h.codes ||= {};
      for (const b of batch) {
        const name = (b.name || '').trim();
        if (!name) continue;
        const cat = b.cat || '';
        // la casa impara i nomi corretti a mano (o i prodotti nuovi), così la prossima volta li riconosce
        if (b.edited || b.status !== 'ok' || b.src !== 'casa') h.codes[b.code] = { id: b.code, name, cat, size: b.size || '', at: t };
        const ex = live(h, 'inventory').find((i) => norm(i.name) === norm(name));
        if (ex) { ex.qty = (ex.qty || 0) + b.qty; if (!ex.loc) ex.loc = loc; ex.at = t; }
        else {
          const id = uid();
          h.inventory[id] = { id, name, qty: b.qty, unit: '', loc, note: b.size || '', cat, created: t, at: t };
        }
        n += b.qty;
      }
      closeModal();
      ui.anim = null;
      changed(h);
      toast(`${n} ${n === 1 ? 'prodotto aggiunto' : 'prodotti aggiunti'} in ${loc}`);
    };
    draw();
    // fotocamera
    const v = $('#sv', m);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (closed) { stream.getTracks().forEach((t) => t.stop()); return; }
      v.srcObject = stream;
      await v.play();
    } catch {
      $('#smsg', m).textContent = 'Fotocamera non disponibile: puoi scrivere i codici a mano.';
      return;
    }
    const track = stream.getVideoTracks()[0];
    try {
      if (track.getCapabilities?.().torch) {
        let on = false;
        const tb = $('#torch', m); tb.hidden = false;
        tb.onclick = () => { on = !on; track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); tb.classList.toggle('on', on); };
      }
    } catch { /* niente */ }
    let decode;
    try { decode = await makeDecoder(); } catch { $('#smsg', m).textContent = 'Lettore non disponibile: scrivi i codici a mano.'; return; }
    while (!closed) {
      if (v.readyState >= 2) {
        const codes = await decode(v).catch(() => []);
        for (const c of codes) {
          if (!validEan(c)) continue;
          const tnow = Date.now();
          // lo stesso codice rimasto davanti alla fotocamera non conta due volte
          if (c === last && tnow - lastAt < 2200) { lastAt = tnow; continue; }
          last = c; lastAt = tnow;
          add(c);
        }
      }
      await new Promise((r) => setTimeout(r, 140));
    }
  });
}

// ---------------------------------------------------------------- ricette
// Raccolta in ricette.json + ricette personali della casa (collezione "recipes", sincronizzata).
const RIC = { list: null, err: null, loading: null };
function loadRecipes() {
  if (RIC.list || RIC.loading) return;
  RIC.loading = fetch('ricette.json').then((r) => r.json()).then((d) => { RIC.list = d.ricette; })
    .catch(() => { RIC.err = 'Non riesco a caricare le ricette.'; })
    .finally(() => { RIC.loading = null; if (ui.view === 'house' && ui.tab === 'ric') render(); });
}
const STAPLE = /^(sale|pepe|acqua|olio|olio per friggere|olio di semi)$/;
const AROMA = /^(basilico|prezzemolo|origano|rosmarino|salvia|alloro|peperoncino|noce moscata|aglio|vino bianco|vino rosso|vino|aceto|zafferano|vanillina|cacao)/;
const altsOf = (ing) => ing.split('|').map((x) => x.trim());
// mostra l'alternativa solo se è davvero un'altra cosa: "Parmigiano o grana", non "Carne macinata o macinato"
const ingLabel = (ing) => {
  const [a, b] = altsOf(ing);
  const same = b && toks(b).some((t) => toks(a).some((u) => u.slice(0, 5) === t.slice(0, 5)));
  const s = b && !same ? `${a} o ${b}` : a;
  return s.charAt(0).toUpperCase() + s.slice(1);
};
// un aroma (aglio, basilico…) pesa poco, tranne quando la ricetta lo segna come essenziale ("!")
const isAroma = (row) => row[3] !== '!' && AROMA.test(altsOf(row[0])[0]);
const ingFirst = (ing) => { const s = altsOf(ing)[0]; return s.charAt(0).toUpperCase() + s.slice(1); };
const allRecipes = (h) => [...live(h, 'recipes').map((r) => ({ ...r, own: true })), ...(RIC.list || [])];

function invIndex(h) {
  return live(h, 'inventory').filter((i) => i.qty > 0).map((i) => ({ nome: i.name, marca: '', ref: i }));
}
function haveIng(inv, ing) {
  for (const a of altsOf(ing)) {
    // in casa conta la prima parola del nome: "Lasagne all'uovo" non vale come "uova"
    const hit = inv.find((o) => matches(o, a, false) && headMatch(o, a, 1));
    if (hit) return hit.ref;
  }
  return null;
}
const daysTo = (d) => (d ? Math.round((new Date(d + 'T00:00') - new Date(new Date().toDateString())) / 864e5) : 99);
function recipeMatch(inv, r) {
  let tot = 0, got = 0;
  const missing = [], have = [], expiring = [], extra = [];
  for (const row of r.i) {
    const ing = row[0];
    const base = altsOf(ing)[0];
    if (STAPLE.test(base)) continue;
    const w = isAroma(row) ? 0.3 : 1;
    const hit = haveIng(inv, ing);
    tot += w;
    if (hit) { got += w; have.push(ing); if (daysTo(hit.exp) <= 3) expiring.push(hit.name); }
    else if (w === 1) missing.push(ing);
    else extra.push(ing);
  }
  return { score: tot ? got / tot : 0, missing, have, expiring, extra };
}
const fmtIngQty = (q, u, f) => {
  if (q == null) return 'q.b.';
  let v = q * f;
  if (u === 'g' && v >= 1000) return `${fmtQty(v / 1000)} kg`;
  if (u === 'ml' && v >= 1000) return `${fmtQty(v / 1000)} l`;
  v = ['g', 'ml'].includes(u) ? Math.round(v / 5) * 5 || v : (u === '' || /spicch|foglie|fette|cucchiai/.test(u) ? Math.max(1, Math.round(v * 2) / 2) : v);
  return `${fmtQty(v)}${u ? ' ' + u : ''}`;
};

const AREE = { Asia: ['Cina', 'Giappone', 'Thailandia', 'India', 'Corea', 'Vietnam', 'Indonesia'], Americhe: ['Messico', 'Stati Uniti', 'Brasile', 'Perù'],
  Europa: ['Spagna', 'Francia', 'Grecia', 'Ungheria', 'Regno Unito'], 'Africa e Medio Oriente': ['Medio Oriente', 'Turchia', 'Marocco'] };
const areaOf = (c) => Object.keys(AREE).find((a) => AREE[a].includes(c)) || 'Altri paesi';
// Nei passaggi "{uova}" diventa la quantità di quell'ingrediente per le persone scelte, es. "4" o "320 g"
function stepHtml(r, text, f) {
  return esc(text).replace(/\{([^}]+)\}/g, (m, name) => {
    const row = r.i.find(([ing]) => altsOf(ing).some((a) => norm(a) === norm(name)));
    return row && row[1] != null ? `<b>${esc(fmtIngQty(row[1], row[2], f))}</b>` : esc(name);
  });
}
const RTYPES = ['Primi', 'Secondi', 'Contorni', 'Zuppe', 'Piatti unici', 'Antipasti', 'Dolci', 'Colazione'];
function viewRecipes(h) {
  loadRecipes();
  const search = `<div class="add-row"><input id="ric-search" type="search" placeholder="Cerca una ricetta o un ingrediente…" value="${esc(ui.rq)}" data-input="rq" autocomplete="off" aria-label="Cerca ricette" enterkeyhint="search"><button class="btn primary" data-act="import-recipe" aria-label="Importa una ricetta da un link o da un testo">${icon('download', 22, 2.4)}</button><button class="btn dark" data-act="new-recipe" aria-label="Nuova ricetta">${icon('plus', 24, 3)}</button></div>`;
  if (!RIC.list) return search + `<div class="empty"><div class="big">${icon('chef', 34)}</div>${RIC.err ? esc(RIC.err) : 'Carico le ricette…'}</div>`;
  const inv = invIndex(h);
  const filters = [['ho', 'Con quello che ho'], ['tutte', 'Tutte'], ['mondo', 'Dal mondo'], ...RTYPES.map((t) => [t, t]), ['mie', 'Le mie']];
  if (!live(h, 'recipes').length) filters.pop();
  const chips = `<div class="chips">${filters.map(([k, l]) => `<button class="chip ${ui.rf === k ? 'on' : ''}" data-act="ric-filter" data-f="${esc(k)}">${k === 'mondo' ? icon('globe', 15, 2.4) + ' ' : ''}${esc(l)}</button>`).join('')}</div>`
    + (ui.rf === 'mondo' ? `<div class="chips sub">${['Tutto il mondo', ...Object.keys(AREE)].map((a) => `<button class="chip ${(ui.ra || 'Tutto il mondo') === a ? 'on' : ''}" data-act="ric-area" data-a="${esc(a)}">${esc(a)}</button>`).join('')}</div>` : '');
  const q = ui.rq.trim();
  let list = allRecipes(h).map((r) => ({ r, m: recipeMatch(inv, r) }));
  if (q) list = list.filter(({ r }) => matches({ nome: r.n, marca: `${r.c || ''} ${r.c ? areaOf(r.c) : ''} ${r.i.map((x) => x[0].replace(/\|/g, ' ')).join(' ')}` }, q, true));
  if (ui.rf === 'mie') list = list.filter(({ r }) => r.own);
  else if (ui.rf === 'mondo') list = list.filter(({ r }) => r.c && (!ui.ra || ui.ra === 'Tutto il mondo' || areaOf(r.c) === ui.ra));
  else if (RTYPES.includes(ui.rf)) list = list.filter(({ r }) => r.t === ui.rf);
  else if (ui.rf === 'ho' && !q) list = list.filter(({ m }) => m.score >= 0.5 && m.missing.length <= 2);
  list.sort((a, b) => (b.m.expiring.length > 0) - (a.m.expiring.length > 0) || b.m.score - a.m.score || a.m.missing.length - b.m.missing.length || a.r.n.localeCompare(b.r.n, 'it'));
  const yt = ui.rf === 'ho' && !q && inv.length ? ytBox(h) : '';
  const intro = !inv.length && ui.rf === 'ho' && !q
    ? `<div class="note info">Aggiungi in <b>In casa</b> cosa hai (anche con la scansione dei codici a barre): qui vedrai le ricette che puoi preparare. Intanto guarda <b>Tutte</b>.</div>` : '';
  const card = ({ r, m }) => {
    const ok = !m.missing.length;
    return `<button class="rcard" data-act="open-recipe" data-id="${esc(r.id)}">
      <span class="rtop"><span class="tag">${esc(r.t)}</span>${r.c ? `<span class="tag world">${icon('globe', 12, 2.4)} ${esc(r.c)}</span>` : ''}<span class="imeta">${icon('clock', 13, 2.4)} ${r.min} min · ${r.p} pers.</span>${r.own ? '<span class="tag ok">mia</span>' : ''}</span>
      <span class="rname">${esc(r.n)}</span>
      <span class="rbar"><i style="width:${Math.round(m.score * 100)}%"></i></span>
      <span class="imeta">${ok ? `<b class="okc">${icon('check', 14, 3)} ${m.extra.length ? 'Hai l’essenziale' : 'Hai tutto'}</b>${m.extra.length ? ` · manca ${esc(m.extra.slice(0, 2).map(ingFirst).join(', ').toLowerCase())}` : ''}` : `Mancano: ${esc(m.missing.slice(0, 3).map(ingFirst).join(', ').toLowerCase())}${m.missing.length > 3 ? ` e altri ${m.missing.length - 3}` : ''}`}</span>
      ${m.expiring.length ? `<span class="tag warn">usa ${esc(m.expiring.slice(0, 2).join(', ').toLowerCase())}: scade presto</span>` : ''}
    </button>`;
  };
  return search + chips + intro + yt + (list.length
    ? `<div class="rgrid">${list.map(card).join('')}</div>`
    : `<div class="empty"><div class="big">${icon('chef', 34)}</div>${q ? `Nessuna ricetta per “${esc(q)}”.` : ui.rf === 'ho' && inv.length ? 'Con quello che hai in casa non trovo ricette complete.<br>Guarda in <b>Tutte</b>: ti dico cosa manca.' : 'Nessuna ricetta.'}</div>`)
    + `<p class="center muted small">Tocca una ricetta per vedere ingredienti e procedimento e mettere in lista quello che manca.</p>`;
}

function openRecipe(h, id) {
  const r = allRecipes(h).find((x) => x.id === id);
  if (!r) return;
  const inv = invIndex(h);
  let people = r.p;
  const sel = {};
  r.i.forEach((row, k) => {
    const base = altsOf(row[0])[0];
    sel[k] = !haveIng(inv, row[0]) && !STAPLE.test(base) && !isAroma(row);
  });
  modal(`<h2><span>${esc(r.n)}</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2><div id="rbody"></div>`, (m) => {
    const draw = () => {
      const f = people / r.p;
      const offers = OFF.data ? liveOffers() : [];
      const rows = r.i.map(([ing, q, u, ess], k) => {
        const hit = haveIng(inv, ing);
        const base = altsOf(ing)[0];
        const staple = STAPLE.test(base);
        const off = !hit && !staple && offers.length ? altsOf(ing).flatMap((a) => offers.filter((o) => matches(o, a, false) && headMatch(o, a))) : [];
        const best = off.length ? off.reduce((a, b) => (a.prezzo <= b.prezzo ? a : b)) : null;
        return `<label class="ring ${hit ? 'have' : ''}">
          <input type="checkbox" data-k="${k}" ${sel[k] ? 'checked' : ''} ${hit ? 'disabled' : ''} aria-label="Metti in lista ${esc(ingLabel(ing))}">
          <span class="main"><span class="iname" style="display:block">${esc(ingLabel(ing))}</span>
            <span class="imeta">${hit ? `<span class="tag ok">${icon('check', 12, 3)} in casa</span>` : staple ? '<span class="tag">dispensa</span>' : isAroma([ing, q, u, ess]) ? '<span class="tag">manca · facoltativo</span>' : '<span class="tag danger">manca</span>'}
            ${best ? `<span class="tag warn">${icon('tag', 12, 2.4)} ${esc(NEGOZI[best.negozio]?.[0] || '')} ${euro(best.prezzo)}</span>` : ''}</span></span>
          <span class="iqty">${esc(fmtIngQty(q, u, f))}</span>
        </label>`;
      }).join('');
      const n = Object.values(sel).filter(Boolean).length;
      $('#rbody', m).innerHTML = `
        <div class="rmeta"><span class="tag">${esc(r.t)}</span>${r.c ? `<span class="tag world">${icon('globe', 12, 2.4)} ${esc(r.c)}</span>` : ''}<span class="imeta">${icon('clock', 14, 2.4)} ${r.min} minuti</span>
          <span class="stepper" style="margin-left:auto"><button data-pp="-1" aria-label="Meno persone">−</button><span class="q">${people}</span><button data-pp="1" aria-label="Più persone">+</button></span><span class="imeta">persone</span></div>
        <div class="section-title"><span>Ingredienti</span><span class="small">spunta cosa mettere in lista</span></div>
        <div class="rings">${rows}</div>
        <div class="actions"><button class="btn primary grow" id="r-add" ${n ? '' : 'disabled'}>${icon('cart', 18)} ${n ? `Metti in lista ${n} ${n === 1 ? 'ingrediente' : 'ingredienti'}` : 'Hai già tutto'}</button></div>
        <a class="btn yt" href="${ytUrl(`ricetta ${r.n}`)}" target="_blank" rel="noopener">${icon('play', 18, 2.4)} Guarda come si fa su YouTube</a>
        <div class="section-title"><span>Procedimento</span></div>
        <ol class="steps">${r.s.map((s) => `<li>${stepHtml(r, s, f)}</li>`).join('')}</ol>
        ${f !== 1 ? `<p class="small muted">Quantità ricalcolate per ${people} persone.</p>` : ''}
        ${r.src ? `<p class="small muted">Fonte: <a href="${esc(r.src)}" target="_blank" rel="noopener">${esc(r.src.replace(/^https?:\/\/(www\.)?/, '').split('/')[0])}</a></p>` : ''}
        ${r.own ? `<div class="actions"><button class="btn soft grow" id="r-edit">${icon('pencil', 16)} Modifica</button><button class="btn danger" id="r-del">Elimina</button></div>` : ''}`;
      $$('[data-k]', m).forEach((c) => (c.onchange = () => { sel[c.dataset.k] = c.checked; draw(); }));
      $$('[data-pp]', m).forEach((b) => (b.onclick = () => { people = Math.max(1, Math.min(20, people + +b.dataset.pp)); draw(); }));
      $('#r-add', m).onclick = () => { addRecipeToList(h, r, sel, people / r.p); closeModal(); };
      if (r.own) {
        $('#r-edit', m).onclick = () => { closeModal(); recipeForm(h, r); };
        $('#r-del', m).onclick = () => { if (confirm(`Eliminare la ricetta “${r.n}”?`)) { closeModal(); del(h, 'recipes', r.id); } };
      }
    };
    draw();
  });
}

function addRecipeToList(h, r, sel, f) {
  const l = currentList(h) || put(h, 'lists', { id: uid(), name: 'Spesa', created: now() });
  const t = now();
  let n = 0;
  r.i.forEach(([ing, q, u], k) => {
    if (!sel[k]) return;
    const name = ingFirst(ing);
    const ex = live(h, 'items').find((i) => i.listId === l.id && !i.done && altsOf(ing).some((a) => norm(i.name) === norm(a)));
    if (ex) { if (!String(ex.note || '').includes(r.n)) ex.note = [ex.note, `per ${r.n}`].filter(Boolean).join(' · '); ex.at = t; n++; return; }
    let qty = 1, unit = '';
    if (q != null) {
      const v = q * f;
      if (u === 'g' || u === 'ml') { qty = Math.round(v / 10) * 10 || v; unit = u; }
      else if (u === 'kg' || u === 'l') { qty = Math.round(v * 10) / 10; unit = u; }
      else if (u === '') qty = Math.max(1, Math.ceil(v));
    }
    const id = uid();
    h.items[id] = { id, listId: l.id, name, qty, unit, note: `per ${r.n}`, done: false, created: t, at: t, photo: null, productId: null };
    n++;
  });
  changed(h);
  toast(`🛒 ${n} ${n === 1 ? 'ingrediente' : 'ingredienti'} in “${l.name}”`, 'Vai alla lista', () => { ui.tab = 'list'; window.scrollTo(0, 0); render(); });
}

function recipeForm(h, r, pre) {
  const o = r ? { ...r } : { id: uid(), n: '', t: 'Primi', min: 30, p: 4, i: [], s: [], ...(pre || {}) };
  const ingText = o.i.map(([n, q, u]) => (q == null ? n : `${fmtQty(q)}${u ? ' ' + u : ''} ${n}`)).join('\n');
  modal(`<h2><span>${r ? 'Modifica ricetta' : pre ? 'Controlla la ricetta' : 'Nuova ricetta'}</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="field"><label for="rf-n">Nome</label><input id="rf-n" value="${esc(o.n)}" placeholder="es. Pasta della nonna"></div>
    <div class="two">
      <div class="field"><label for="rf-t">Tipo</label><select id="rf-t">${RTYPES.map((t) => `<option ${t === o.t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label for="rf-p">Persone</label><input id="rf-p" inputmode="numeric" value="${o.p}"></div>
      <div class="field"><label for="rf-min">Minuti</label><input id="rf-min" inputmode="numeric" value="${o.min}"></div>
    </div>
    <div class="field"><label for="rf-c">Paese (facoltativo, per le ricette dal mondo)</label><input id="rf-c" list="rf-paesi" value="${esc(o.c || '')}" placeholder="es. Giappone"><datalist id="rf-paesi">${Object.values(AREE).flat().map((c) => `<option value="${c}">`).join('')}</datalist></div>
    <div class="field"><label for="rf-i">Ingredienti, uno per riga</label><textarea id="rf-i" rows="7" placeholder="320 g spaghetti&#10;4 uova&#10;150 g guanciale&#10;sale">${esc(ingText)}</textarea>
      <div class="hint">Scrivi quantità e nome, come “200 g farina” o “2 uova”. Per gli ingredienti senza quantità scrivi solo il nome.</div></div>
    <div class="field"><label for="rf-s">Procedimento, un passaggio per riga</label><textarea id="rf-s" rows="6">${esc(o.s.join('\n'))}</textarea></div>
    <div class="actions"><button class="btn primary grow" id="rf-save">Salva ricetta</button></div>
    <p class="muted small center">Le tue ricette si sincronizzano con tutta la casa.</p>`, (m) => {
    setTimeout(() => !r && $('#rf-n', m).focus(), 50);
    $('#rf-save', m).onclick = () => {
      o.n = $('#rf-n', m).value.trim();
      if (!o.n) { toast('Dai un nome alla ricetta'); return; }
      o.t = $('#rf-t', m).value;
      o.p = Math.max(1, parseNum($('#rf-p', m).value, 4));
      o.min = Math.max(1, parseNum($('#rf-min', m).value, 30));
      o.c = $('#rf-c', m).value.trim();
      if (!o.c) delete o.c;
      o.i = $('#rf-i', m).value.split('\n').map(parseIngAny).filter(Boolean);
      o.s = $('#rf-s', m).value.split('\n').map((x) => x.trim()).filter(Boolean);
      if (!o.i.length) { toast('Aggiungi almeno un ingrediente'); return; }
      delete o.own;
      put(h, 'recipes', o);
      closeModal();
      toast('Ricetta salvata');
    };
  });
}

// ---------------------------------------------------------------- importazione ricette
const UNITS = { g: 'g', gr: 'g', grammi: 'g', grammo: 'g', kg: 'kg', ml: 'ml', cl: 'cl', dl: 'dl', l: 'l', lt: 'l', litro: 'l', litri: 'l',
  cucchiai: 'cucchiai', cucchiaio: 'cucchiaio', cucchiaini: 'cucchiaini', cucchiaino: 'cucchiaino', spicchi: 'spicchi', spicchio: 'spicchio',
  fette: 'fette', fetta: 'fetta', bustine: 'bustine', bustina: 'bustina', scatole: 'scatole', scatola: 'scatola', vasetti: 'vasetti', vasetto: 'vasetto',
  foglie: 'foglie', foglia: 'foglia', pz: '', pezzi: '', pezzo: '', rametti: 'rametti', rametto: 'rametto', mazzetto: 'mazzetto', bicchiere: 'bicchiere',
  bicchieri: 'bicchieri', tazza: 'tazza', tazze: 'tazze', pizzico: 'pizzico', coste: 'coste', costa: 'costa', confezione: 'confezione', confezioni: 'confezioni' };
const UNIT_RE = Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|');
const numOf = (s) => {
  s = String(s).replace(',', '.').replace('½', '0.5').replace('¼', '0.25').replace('¾', '0.75');
  const f = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  return f ? +f[1] / +f[2] : parseFloat(s);
};
// Capisce "200 g farina", "2 uova", "Farina 00 200 g", "Pecorino romano DOP 50 g", "Sale q.b."
function parseIngAny(line) {
  let s = String(line || '').replace(/^[\s•·*\-–—]+/, '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 120) return null;
  const qb = /\bq\.?\s*b\.?|quanto basta|a piacere|q\.b$/i.test(s);
  s = s.replace(/\bq\.?\s*b\.?|quanto basta|a piacere/ig, '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').replace(/[,;:.]+$/, '').trim();
  const N = '(\\d+(?:[.,]\\d+)?(?:\\s*\\/\\s*\\d+)?|½|¼|¾)';
  let q = null, u = '', name = s, m;
  if ((m = s.match(new RegExp(`^${N}\\s*(${UNIT_RE})?\\.?\\s+(?:di\\s+|d')?(.+)$`, 'i')))) { q = numOf(m[1]); u = (m[2] || '').toLowerCase(); name = m[3]; }
  else if ((m = s.match(new RegExp(`^(.+?)\\s+${N}\\s*(${UNIT_RE})?\\.?$`, 'i')))) { name = m[1]; q = numOf(m[2]); u = (m[3] || '').toLowerCase(); }
  u = UNITS[u] ?? u;
  if (u === 'cl') { u = 'ml'; q *= 10; } else if (u === 'dl') { u = 'ml'; q *= 100; }
  name = cleanIngName(name);
  if (!name || /^\d/.test(name) && name.length < 4) return null;
  return [name, qb || !Number.isFinite(q) ? null : +q.toFixed(2), qb ? '' : u];
}
// toglie le parole che non servono a riconoscere l'ingrediente in dispensa: "Pecorino romano DOP" -> "pecorino"
const ING_EXTRA = new Set(['dop', 'igp', 'stg', 'bio', 'biologico', 'fino', 'fine', 'grosso', 'nero', 'intero', 'intera', 'scremato', 'parzialmente',
  'extravergine', 'extra', 'vergine', 'romano', 'reggiano', 'padano', 'campana', '00', '0', 'medie', 'medi', 'media', 'grandi', 'grande', 'freschi', 'fresche', 'fresco', 'fresca', 'tipo',
  'stagionato', 'stagionata', 'affumicato', 'affumicata', 'grattugiato', 'grattugiata']);
const ING_SYN = { tuorli: 'uova', tuorlo: 'uova', albumi: 'uova', albume: 'uova', uovo: 'uova', 'olio di oliva': 'olio', "olio d'oliva": 'olio', 'olio evo': 'olio' };
function cleanIngName(name) {
  let n = String(name).toLowerCase().replace(/^(di|d')\s*/i, '').replace(/[,;:.]+$/, '').trim();
  const words = n.split(/\s+/);
  const kept = words.filter((w, k) => k === 0 || !ING_EXTRA.has(w.replace(/[^a-zà-ù0-9]/g, '')));
  n = kept.join(' ').replace(/\s+(d'|di)\s*oliva$/, '').trim();
  return ING_SYN[n] || ING_SYN[kept[0]] || n;
}
function guessType(text) {
  const t = fold(text);
  const rules = [['Dolci', /dolc|torta|biscott|crostat|tiramisu|budino|ciambell|muffin|dessert|gelat|crem[ae] pasticc/], ['Zuppe', /zupp|minestr|vellutat|brodo|passato/],
    ['Contorni', /contorn/], ['Antipasti', /antipast|bruschett|stuzzich/], ['Colazione', /colazion|pancake/], ['Piatti unici', /piatt[oi] unic|pizza|focacc|torta salata|lievitat/],
    ['Primi', /prim[oi]|pasta|spaghett|risott|gnocch|lasagn|tagliatell|penne|riso\b/], ['Secondi', /second[oi]|pollo|carne|pesce|manzo|maiale|polpett|frittat/]];
  return (rules.find(([, re]) => re.test(t)) || ['Secondi'])[0];
}
// Dal testo incollato: titolo, persone, ingredienti, procedimento
function parseRecipeText(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = { n: '', p: 4, min: 30, i: [], s: [], t: '' };
  let mode = '';
  for (const raw of lines) {
    const l = raw.replace(/^#+\s*/, '');
    const pm = l.length < 50 && (l.match(/\b(?:per|dosi per)\s*(\d+)\s*(?:persone|porzioni|pers)\b/i) || l.match(/^(?:dosi|porzioni|persone)\s*:?\s*(?:per\s*)?(\d+)/i));
    if (/^ingredienti\b/i.test(l)) { mode = 'i'; if (pm) out.p = +pm[1]; continue; }
    if (/^(procedimento|preparazione|istruzioni|come (si )?prepar|metodo|passaggi)\b/i.test(l)) { mode = 's'; continue; }
    if (pm && l.length < 40) { out.p = +pm[1]; continue; }
    const tm = l.match(/^(?:tempo|preparazione|cottura)[^0-9]*(\d+)\s*(min|ore|h)/i);
    if (tm && l.length < 50) { out.min = +tm[1] * (/ore|h/i.test(tm[2]) ? 60 : 1); continue; }
    if (!out.n && !mode) { out.n = l.replace(/[.:]+$/, ''); continue; }
    const looksIng = l.length <= 70 && (/^[\s•·*\-–—]*(\d|½|¼)/.test(l) || new RegExp(`\\d\\s*(${UNIT_RE})\\.?$`, 'i').test(l) || /q\.?\s*b\.?$/i.test(l));
    if (mode === 'i' || (!mode && looksIng)) {
      const ing = parseIngAny(l);
      if (ing && (mode === 'i' || looksIng)) { out.i.push(ing); continue; }
      if (mode === 'i' && l.length > 70) mode = 's'; else continue;
    }
    out.s.push(l.replace(/^(\d+[.)]|passo\s*\d+[:.]?|step\s*\d+[:.]?)\s*/i, ''));
  }
  out.t = guessType(`${out.n} ${out.i.map((x) => x[0]).join(' ')}`);
  return out;
}

// ---------------------------------------------------------------- video su YouTube
const ytUrl = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
const NON_CIBO = new Set(['Casa e pulizia', 'Igiene e cura', 'Bevande']);
// ingredienti di casa utili per cucinare, prima quelli che scadono
function ytIngredients(h) {
  const seen = new Set();
  return live(h, 'inventory').filter((i) => i.qty > 0 && !NON_CIBO.has(catOf(h, i)) && !STAPLE.test(cleanIngName(i.name)))
    .sort((a, b) => daysTo(a.exp) - daysTo(b.exp) || byName(a, b))
    .map((i) => ({ k: i.id, name: ytName(i.name), soon: daysTo(i.exp) <= 3 }))
    .filter((x) => !seen.has(x.name) && seen.add(x.name));
}
// "Lasagne all'uovo" -> "lasagne", "Spaghetti n.5" -> "spaghetti", "Passata di pomodoro" resta com'è
const ytName = (n) => cleanIngName(n).replace(/\s+(all'|alla|alle|allo|al|ai|agli|n\.?\s*\d|\d).*$/, '').split(' ').slice(0, 3).join(' ');
const ytDefault = (h) => ytIngredients(h).slice(0, 3).map((x) => x.k);
function ytBox(h) {
  const all = ytIngredients(h).slice(0, 14);
  if (!all.length) return '';
  ui.yt ||= ytDefault(h);
  const sel = all.filter((x) => ui.yt.includes(x.k));
  const q = `ricetta ${sel.map((x) => x.name).join(' ')}`;
  return `<div class="ytbox">
    <div class="yttitle">${icon('play', 20, 2.4)} Idee video con quello che hai</div>
    <div class="chips">${all.map((x) => `<button class="chip ${ui.yt.includes(x.k) ? 'on' : ''}" data-act="yt-ing" data-k="${esc(x.k)}">${esc(x.name)}${x.soon ? ' ⏳' : ''}</button>`).join('')}</div>
    ${sel.length ? `<a class="btn yt" href="${ytUrl(q)}" target="_blank" rel="noopener">Cerca “${esc(q)}” su YouTube</a>` : '<p class="muted small">Scegli uno o più ingredienti.</p>'}
  </div>`;
}

function importModal(h) {
  modal(`<h2><span>Importa una ricetta</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="field"><label for="imp-url">Dal link di un sito di ricette</label>
      <div class="add-row" style="margin:0"><input id="imp-url" type="url" inputmode="url" placeholder="https://…" autocomplete="off"><button class="btn primary" id="imp-go">Importa</button></div>
      <div class="hint">${h.sync ? 'GitHub legge la pagina per te: ci vuole circa un minuto. Puoi chiudere questa finestra, la ricetta arriva da sola.' : 'Per importare dai link la casa dev’essere collegata a GitHub (⚙️ della casa).'}</div></div>
    <div class="field" style="margin-top:18px"><label for="imp-text">Oppure incolla il testo della ricetta</label>
      <textarea id="imp-text" rows="8" placeholder="Pasta alla carbonara&#10;Ingredienti per 4 persone&#10;Spaghetti 320 g&#10;Guanciale 150 g&#10;…&#10;Preparazione&#10;…"></textarea>
      <div class="hint">Copia titolo, ingredienti e procedimento da un sito, un messaggio o un PDF: ti mostro la ricetta da controllare prima di salvarla.</div></div>
    <div class="actions"><button class="btn dark grow" id="imp-parse">Leggi il testo</button></div>`, (m) => {
    $('#imp-parse', m).onclick = () => {
      const r = parseRecipeText($('#imp-text', m).value);
      if (!r.i.length) { toast('Non trovo gli ingredienti: controlla di aver incollato anche quelli'); return; }
      closeModal();
      recipeForm(h, null, r);
    };
    $('#imp-go', m).onclick = () => {
      const url = $('#imp-url', m).value.trim();
      if (!/^https?:\/\/\S+\.\S+/.test(url)) { toast('Incolla un link valido'); return; }
      if (!h.sync) { toast('Collega prima la casa a GitHub'); return; }
      closeModal();
      requestImport(h, url);
    };
  });
}

// --- importazione dal link: l'app lascia una richiesta nel repository dei dati,
// --- il workflow "Importa ricetta" lì dentro legge la pagina e scrive il risultato.
S.imports ||= [];
async function requestImport(h, url) {
  const id = uid();
  try {
    await ghPut(h.sync, `richieste/${id}.json`, utf8ToB64(JSON.stringify({ id, url, house: h.id, at: new Date().toISOString() })), undefined, 'Richiesta importazione ricetta');
  } catch (e) { toast(`Non riesco a inviare la richiesta: ${e.message}`); return; }
  S.imports.push({ id, houseId: h.id, url, at: now() });
  save();
  toast('Importazione avviata: la ricetta arriva tra circa un minuto');
  pollImports();
}
let importTimer = null;
function pollImports() {
  clearTimeout(importTimer);
  if (!S.imports.length) return;
  importTimer = setTimeout(async () => {
    for (const job of [...S.imports]) {
      const h = S.houses[job.houseId];
      if (!h || !h.sync) { S.imports = S.imports.filter((j) => j !== job); continue; }
      const path = `houses/${h.id}/importate/${job.id}.json`;
      let f;
      try { f = await ghGetFile(h.sync, path); } catch { continue; }
      if (!f) {
        if (now() - job.at > 10 * 60e3) { S.imports = S.imports.filter((j) => j !== job); toast('L’importazione della ricetta non è arrivata: riprova più tardi'); }
        continue;
      }
      S.imports = S.imports.filter((j) => j !== job);
      try { await gh(h.sync, 'DELETE', path, { message: 'Ricetta importata', sha: f.sha, branch: h.sync.branch || 'main' }); } catch { /* resta lì, nessun danno */ }
      const res = JSON.parse(b64ToUtf8(f.content));
      if (!res.ok) { toast(`Non sono riuscito a leggere la ricetta: ${res.error || 'pagina non supportata'}. Prova a incollarne il testo.`); continue; }
      const r = res.recipe;
      const o = {
        id: uid(), n: r.n || 'Ricetta importata', t: r.t || guessType(`${r.n} ${r.cat || ''}`), p: r.p || 4, min: r.min || 30,
        i: (r.ing || []).map(parseIngAny).filter(Boolean), s: (r.s || []).map((t) => t.replace(/(?:\s\d{1,2}){1,6}\s+([.!?])$/, '$1')).filter(Boolean), src: job.url, created: now(),
      };
      put(h, 'recipes', o);
      toast(`📖 Ricetta importata: ${o.n}`, 'Apri', () => { if (ui.houseId !== h.id) openHouse(h.id); ui.tab = 'ric'; render(); openRecipe(h, o.id); });
    }
    save();
    pollImports();
  }, 9000);
}
setTimeout(pollImports, 1500);

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  const cols = ['#FFD23F', houseColor(house()), '#FF7A59', '#4DA3FF', '#B07CFF', '#2E8B57'];
  for (let k = 0; k < 40; k++) {
    const i = document.createElement('i');
    i.style.left = Math.random() * 100 + 'vw';
    i.style.background = cols[k % cols.length];
    i.style.setProperty('--x', (Math.random() * 160 - 80) + 'px');
    i.style.setProperty('--r', (Math.random() * 900 - 450) + 'deg');
    i.style.setProperty('--t', (1.2 + Math.random() * 1.2) + 's');
    i.style.animationDelay = Math.random() * .25 + 's';
    box.appendChild(i);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2800);
}


// ---------------------------------------------------------------- modali e toast
function modal(html, onMount) {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet" role="dialog">${html}</div>`;
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m || e.target.closest('[data-close]')) closeModal(); };
  onMount && onMount(m);
  hydratePhotos(m);
}
let onCloseModal = null;
function closeModal() {
  const m = $('#modal');
  m.hidden = true; m.innerHTML = '';
  if (onCloseModal) { const f = onCloseModal; onCloseModal = null; f(); }
}
let toastT;
function toast(msg, action, fn) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  t.hidden = false;
  if (action) t.querySelector('button').onclick = () => { t.hidden = true; fn(); };
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), action ? 5000 : 2500);
}

// Form unico per voce di lista, articolo di inventario e prodotto
function editForm(kind, obj, tpl) {
  const h = house();
  const isNew = !obj;
  const o = obj ? { ...obj } : { id: uid(), name: '', qty: 1, unit: '', created: now(), ...(tpl || {}) };
  if (isNew && kind === 'inv') o.loc = ui.loc !== 'Tutti' ? ui.loc : '';
  const title = { item: isNew ? 'Nuova voce' : 'Voce della lista', inv: isNew ? 'Aggiungi in casa' : 'In casa', prod: isNew ? 'Nuovo prodotto' : 'Prodotto' }[kind];
  const col = { item: 'items', inv: 'inventory', prod: 'products' }[kind];
  const locs = [...new Set([...LOCATIONS, ...live(h, 'inventory').map((i) => i.loc).filter(Boolean)])];
  const hasProduct = (n) => live(h, 'products').some((p) => norm(p.name) === norm(n));

  modal(`
    <h2><span>${title}</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="photo-box" id="pbox"></div>
    <input type="file" accept="image/*" capture="environment" id="cam" hidden>
    <input type="file" accept="image/*" id="gal" hidden>
    <div class="field"><label>Nome</label><input id="f-name" value="${esc(o.name)}" placeholder="es. Latte parzialmente scremato" autocomplete="off"></div>
    ${kind !== 'prod' ? `<div class="two">
      <div class="field"><label>Quantità</label><input id="f-qty" inputmode="decimal" value="${esc(fmtQty(o.qty))}"></div>
      <div class="field"><label>Unità</label><input id="f-unit" list="units" value="${esc(o.unit || '')}" placeholder="pz, kg, l…"><datalist id="units">${['pz', 'conf', 'kg', 'g', 'l', 'ml', 'bottiglie', 'scatole'].map((u) => `<option value="${u}">`).join('')}</datalist></div>
    </div>` : ''}
    ${kind === 'inv' ? `<div class="two">
      <div class="field"><label>Dove</label><input id="f-loc" list="locs" value="${esc(o.loc || '')}" placeholder="Frigo, Dispensa…"><datalist id="locs">${locs.map((l) => `<option value="${esc(l)}">`).join('')}</datalist></div>
      <div class="field"><label>Scadenza</label><input id="f-exp" type="date" value="${esc(o.exp || '')}"></div>
    </div>` : ''}
    ${kind !== 'inv' ? `<div class="field"><label>Reparto</label><select id="f-cat">
      <option value="">Automatico${o.name ? ` (${esc(guessRep(o.name))})` : ''}</option>
      ${[...REPARTI.map((r) => r.name), ...(o.cat && !repByName(o.cat) ? [o.cat] : [])].map((c) => `<option ${o.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>` : ''}
    <div class="field"><label>Note</label><input id="f-note" value="${esc(o.note || '')}" placeholder="${kind === 'prod' ? 'es. quello con il tappo blu' : 'es. senza lattosio'}"></div>
    <label class="check-line" id="save-prod-line" hidden><input type="checkbox" id="f-saveprod" checked> Salva anche tra i Prodotti (con la foto)</label>
    <div class="actions">
      ${!isNew ? `<button class="btn danger" id="f-del">Elimina</button>` : ''}
      <button class="btn primary grow" id="f-save">${isNew ? 'Aggiungi' : 'Salva'}</button>
    </div>
    ${kind === 'prod' && !isNew ? `<div class="actions"><button class="btn soft grow" id="f-tolist">🛒 In lista</button><button class="btn soft grow" id="f-toinv">🏠 In inventario</button></div>` : ''}`,
  (m) => {
    const drawPhoto = async () => {
      const box = $('#pbox', m);
      box.innerHTML = (o.photo ? `<img data-photo="${esc(o.photo)}" alt="">` : `<div class="ph">${icon('camera', 34, 1.8)}Nessuna foto</div>`)
        + `<div class="photo-actions"><button class="btn small" id="p-cam">${icon('camera', 18)} Scatta</button><button class="btn small" id="p-gal">Galleria</button>${o.photo ? '<button class="btn small" id="p-rm">Rimuovi</button>' : ''}</div>`;
      $('#p-cam', m).onclick = () => $('#cam', m).click();
      $('#p-gal', m).onclick = () => $('#gal', m).click();
      if (o.photo) $('#p-rm', m).onclick = () => { o.photo = null; drawPhoto(); };
      await hydratePhotos(box);
      $('#save-prod-line', m).hidden = !(kind !== 'prod' && o.photo && !o.productId && !hasProduct($('#f-name', m).value || o.name));
    };
    const onFile = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try { o.photo = await savePhoto(f); drawPhoto(); } catch { toast('Non riesco a leggere questa immagine'); }
      e.target.value = '';
    };
    $('#cam', m).onchange = onFile;
    $('#gal', m).onchange = onFile;
    $('#f-name', m).oninput = () => drawPhoto();
    drawPhoto();
    if (isNew) setTimeout(() => $('#f-name', m).focus(), 50);

    const collect = () => {
      o.name = $('#f-name', m).value.trim();
      if (!o.name) { toast('Scrivi un nome'); return false; }
      if ($('#f-qty', m)) o.qty = parseNum($('#f-qty', m).value, kind === 'inv' ? 0 : 1);
      if ($('#f-unit', m)) o.unit = $('#f-unit', m).value.trim();
      if ($('#f-loc', m)) o.loc = $('#f-loc', m).value.trim();
      if ($('#f-exp', m)) o.exp = $('#f-exp', m).value;
      if ($('#f-cat', m)) o.cat = $('#f-cat', m).value;
      o.note = $('#f-note', m).value.trim();
      return true;
    };
    $('#f-save', m).onclick = () => {
      if (!collect()) return;
      if (kind === 'item' && isNew) { o.listId = currentList(h).id; o.done = false; }
      if (kind === 'inv' && isNew) { // se c'è già in casa, somma la quantità
        const ex = live(h, 'inventory').find((i) => norm(i.name) === norm(o.name));
        if (ex) {
          ex.qty = (ex.qty || 0) + (o.qty || 0);
          if (!ex.photo && o.photo) ex.photo = o.photo;
          if (o.exp) ex.exp = o.exp;
          put(h, 'inventory', ex); closeModal(); toast(`${ex.name}: ora ${fmtQty(ex.qty)}`);
          return;
        }
      }
      if (kind !== 'prod' && o.photo && !o.productId && !hasProduct(o.name) && $('#f-saveprod', m).checked) {
        const p = { id: uid(), name: o.name, photo: o.photo, cat: '', note: '', created: now(), at: now() };
        h.products[p.id] = p;
        o.productId = p.id;
      }
      put(h, col, o);
      closeModal();
    };
    if (!isNew) $('#f-del', m).onclick = () => {
      const prev = { ...obj };
      del(h, col, o.id);
      closeModal();
      toast(`“${o.name}” eliminato`, 'Annulla', () => put(h, col, { ...prev, del: false }));
    };
    if (kind === 'prod' && !isNew) {
      $('#f-tolist', m).onclick = () => { if (collect()) { put(h, col, o); closeModal(); addToList(h, o); } };
      $('#f-toinv', m).onclick = () => { if (collect()) { put(h, col, o); closeModal(); editForm('inv', null, { name: o.name, qty: 1, photo: o.photo || null, productId: o.id }); } };
    }
  });
}
function addToList(h, src, qty) {
  const l = currentList(h) || put(h, 'lists', { id: uid(), name: 'Spesa', created: now() });
  const ex = live(h, 'items').find((i) => i.listId === l.id && !i.done && norm(i.name) === norm(src.name));
  if (ex) { toast(`“${src.name}” è già in “${l.name}”`); return; }
  const prod = h.products[src.id] || (src.productId && h.products[src.productId]) || live(h, 'products').find((p) => norm(p.name) === norm(src.name));
  put(h, 'items', { id: uid(), listId: l.id, name: src.name, qty: qty || 1, unit: src.unit || '', photo: src.photo || prod?.photo || null, productId: prod?.id || null, done: false, created: now() });
  toast(`🛒 “${src.name}” aggiunto a ${l.name}`);
}

// ---------------------------------------------------------------- impostazioni e GitHub
function syncFields(cfg) {
  return `
    <div class="field"><label>Repository dei dati (privato)</label><input id="g-repo" value="${esc(cfg?.repo || '')}" placeholder="tuonome/spesa-dati" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
    <div class="field"><label>Token di accesso</label><input id="g-token" type="password" value="${esc(cfg?.token || '')}" placeholder="github_pat_…" autocapitalize="off" autocorrect="off" spellcheck="false">
      <div class="hint">Token “fine-grained” limitato al solo repository dei dati, con permesso <b>Contents: Read and write</b>.</div></div>
    <div class="field"><label>Branch</label><input id="g-branch" value="${esc(cfg?.branch || 'main')}" autocapitalize="off"></div>
    <button class="btn small" id="g-test">🔌 Prova connessione</button> <span id="g-res" class="small"></span>`;
}
const readSync = (m) => {
  const repo = $('#g-repo', m).value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
  const token = $('#g-token', m).value.trim();
  return repo && token ? { repo, token, branch: $('#g-branch', m).value.trim() || 'main' } : null;
};
function wireTest(m) {
  $('#g-test', m).onclick = async () => {
    const cfg = readSync(m), res = $('#g-res', m);
    if (!cfg) { res.textContent = 'Compila repository e token.'; return; }
    res.textContent = 'Provo…';
    try { await testConnection(cfg); res.textContent = '✅ Funziona!'; } catch (e) { res.textContent = '❌ ' + e.message; }
  };
}

function globalSettings() {
  modal(`
    <h2><span>Impostazioni</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="note info">Per condividere una casa, i dati vengono salvati in un tuo repository GitHub privato. Configuralo qui una volta: le nuove case lo useranno in automatico. Chi si unisce con il QR non deve configurare nulla.</div>
    ${syncFields(S.settings)}
    <div class="actions"><button class="btn primary grow" id="s-save">Salva</button></div>
    <h2 style="margin-top:24px"><span>Il gattino</span></h2>
    <label class="check-line"><input type="checkbox" id="s-cat" ${S.settings.cat === false ? '' : 'checked'}> Ogni tanto passa a trovarti</label>
    <button class="btn small soft" id="s-callcat">Chiamalo adesso</button>
    <h2 style="margin-top:24px"><span>Backup</span></h2>
    <p class="muted small">Scarica una copia di liste, inventario e prodotti (senza foto e senza token).</p>
    <button class="btn small" id="s-export">⬇️ Esporta backup</button>`, (m) => {
    wireTest(m);
    $('#s-cat', m).onchange = (e) => { S.settings.cat = e.target.checked; save(); };
    $('#s-callcat', m).onclick = () => { closeModal(); setTimeout(() => window.kitty && window.kitty(), 300); };
    $('#s-save', m).onclick = () => { const cat = S.settings.cat; S.settings = { ...(readSync(m) || { repo: '', token: '', branch: 'main' }), cat }; save(); closeModal(); toast('Impostazioni salvate'); };
    $('#s-export', m).onclick = () => {
      const data = Object.values(S.houses).map(serialize);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = `spesa-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    };
  });
}

function newHouseForm() {
  const hasCfg = !!(S.settings.repo && S.settings.token);
  modal(`
    <h2><span>Nuova casa</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="field"><label>Nome</label><input id="h-name" placeholder="es. Casa Milano, Casa al mare" autocomplete="off"></div>
    <div class="field"><label>Icona</label><div class="chips">${HOUSE_EMOJI.map((e, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-emoji="${e}">${e}</button>`).join('')}</div></div>
    <div class="field"><label>Colore</label><div class="chips">${HOUSE_COLORS.map(([n, c], i) => `<button class="chip color ${i === 0 ? 'on' : ''}" style="--c:${c}" data-color="${c}" aria-label="${n}"></button>`).join('')}</div></div>
    ${hasCfg ? `<label class="check-line"><input type="checkbox" id="h-sync" checked> Sincronizza su GitHub (${esc(S.settings.repo)}) per poterla condividere</label>`
      : `<div class="note">Per ora la casa resterà solo su questo dispositivo. Per condividerla, configura GitHub in ⚙️ Impostazioni (puoi farlo anche dopo).</div>`}
    <div class="actions"><button class="btn primary grow" id="h-create">Crea casa</button></div>`, (m) => {
    let emoji = HOUSE_EMOJI[0], color = HOUSE_COLORS[0][1];
    $$('[data-color]', m).forEach((b) => (b.onclick = () => { color = b.dataset.color; $$('[data-color]', m).forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('[data-emoji]', m).forEach((b) => (b.onclick = () => { emoji = b.dataset.emoji; $$('[data-emoji]', m).forEach((x) => x.classList.toggle('on', x === b)); }));
    setTimeout(() => $('#h-name', m).focus(), 50);
    $('#h-create', m).onclick = () => {
      const name = $('#h-name', m).value.trim();
      if (!name) { toast('Dai un nome alla casa'); return; }
      const sync = hasCfg && $('#h-sync', m).checked ? { ...S.settings } : null;
      const h = newHouse(name, sync);
      h.emoji = emoji; h.color = color; save();
      closeModal();
      openHouse(h.id);
    };
  });
}

function houseSettings() {
  const h = house();
  modal(`
    <h2><span>Impostazioni casa</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="field"><label>Nome</label><input id="hs-name" value="${esc(h.name)}"></div>
    <div class="field"><label>Icona</label><div class="chips">${HOUSE_EMOJI.map((e) => `<button class="chip ${h.emoji === e ? 'on' : ''}" data-emoji="${e}">${e}</button>`).join('')}</div></div>
    <div class="field"><label>Colore</label><div class="chips">${HOUSE_COLORS.map(([n, c]) => `<button class="chip color ${houseColor(h) === c ? 'on' : ''}" style="--c:${c}" data-color="${c}" aria-label="${n}"></button>`).join('')}</div></div>
    <h2 style="margin-top:20px"><span>Sincronizzazione GitHub</span></h2>
    ${syncFields(h.sync || (S.settings.repo ? S.settings : null))}
    <div class="actions"><button class="btn primary grow" id="hs-save">Salva</button></div>
    <div class="actions"><button class="btn danger grow" id="hs-remove">Rimuovi da questo dispositivo</button></div>
    <p class="muted small">Rimuovere la casa la toglie solo da qui: se è sincronizzata, resta su GitHub per gli altri.</p>`, (m) => {
    wireTest(m);
    let emoji = h.emoji, color = houseColor(h);
    $$('[data-color]', m).forEach((b) => (b.onclick = () => { color = b.dataset.color; $$('[data-color]', m).forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('[data-emoji]', m).forEach((b) => (b.onclick = () => { emoji = b.dataset.emoji; $$('[data-emoji]', m).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#hs-save', m).onclick = () => {
      const name = $('#hs-name', m).value.trim();
      if (name && (name !== h.name || emoji !== h.emoji || color !== houseColor(h))) { h.name = name; h.emoji = emoji; h.color = color; h.nameAt = now(); }
      const cfg = readSync(m);
      const wasLocal = !h.sync;
      h.sync = cfg;
      h.status = cfg ? 'syncing' : 'local';
      if (cfg && wasLocal) h.up = {};
      if (cfg && !S.settings.repo) Object.assign(S.settings, cfg);
      closeModal();
      changed(h);
      if (cfg) scheduleSync(h.id, 50);
    };
    $('#hs-remove', m).onclick = () => {
      if (!confirm(`Rimuovere “${h.name}” da questo dispositivo?`)) return;
      delete S.houses[h.id];
      closeModal();
      goHome();
    };
  });
}

function syncInfo() {
  const h = house();
  if (!h.sync) {
    modal(`<h2><span>Solo su questo dispositivo</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
      <p>Questa casa non è sincronizzata. Collegala a GitHub per usarla su più telefoni e condividerla.</p>
      <div class="actions"><button class="btn primary grow" id="go-set">Collega a GitHub</button></div>`, (m) => { $('#go-set', m).onclick = () => { closeModal(); houseSettings(); }; });
    return;
  }
  const label = { ok: '✅ Sincronizzata', syncing: '🔄 Sincronizzazione…', error: '⚠️ Problema' }[h.status] || '';
  modal(`<h2><span>${label}</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="kv"><span>Repository</span><span>${esc(h.sync.repo)}</span></div>
    <div class="kv"><span>Ultima sincronizzazione</span><span>${h.lastSync ? new Date(h.lastSync).toLocaleString('it-IT') : 'mai'}</span></div>
    ${h.err ? `<div class="note">${esc(h.err)}${/401|403/.test(h.err) ? '<br>Il token potrebbe essere scaduto o revocato: chiedi un nuovo QR a chi ha creato la casa.' : ''}</div>` : ''}
    <div class="actions"><button class="btn primary grow" id="sync-now">Sincronizza ora</button></div>`, (m) => {
    $('#sync-now', m).onclick = async () => { closeModal(); await syncHouse(h.id); toast(h.err ? '⚠️ ' + h.err : '✅ Sincronizzata'); };
  });
}

function shareModal() {
  const h = house();
  if (!h.sync) {
    modal(`<h2><span>Condividi “${esc(h.name)}”</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
      <p>Per condividere una casa serve prima collegarla a GitHub: è lì che i dispositivi si scambiano liste, inventario e foto.</p>
      <div class="actions"><button class="btn primary grow" id="go-set">Collega a GitHub</button></div>`, (m) => { $('#go-set', m).onclick = () => { closeModal(); houseSettings(); }; });
    return;
  }
  const link = shareLink(h);
  const qr = qrcode(0, 'L');
  qr.addData(link);
  qr.make();
  modal(`<h2><span>Condividi “${esc(h.name)}”</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <p class="center muted small">Sull'altro telefono apri l'app → <b>📷 Unisciti con QR</b>, oppure inquadra il codice con la fotocamera.</p>
    <div class="qr-wrap">${qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}</div>
    <div class="actions"><button class="btn grow" id="copy">📋 Copia link</button>${navigator.share ? '<button class="btn grow" id="nshare">📤 Invia</button>' : ''}</div>
    <div class="note">🔑 Il codice contiene la chiave di accesso al repository dei dati: mostralo solo a chi vuoi far entrare. Per togliere l'accesso a tutti, revoca il token su GitHub e creane uno nuovo.</div>`, (m) => {
    $('#copy', m).onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copiato'); } catch { prompt('Copia questo link:', link); } };
    if (navigator.share) $('#nshare', m).onclick = () => navigator.share({ title: `Unisciti a ${h.name}`, url: link }).catch(() => {});
  });
}

// ---------------------------------------------------------------- scanner QR
function scanModal() {
  let stream = null, raf = 0, done = false;
  const detector = 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
  const finish = (text) => {
    const d = parseJoin(text);
    if (!d) { toast('Questo QR non è di una casa'); return false; }
    done = true;
    closeModal();
    askJoin(d);
    return true;
  };
  const decodeCanvas = (c) => {
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
    return r ? r.data : null;
  };
  onCloseModal = () => { done = true; cancelAnimationFrame(raf); stream && stream.getTracks().forEach((t) => t.stop()); };
  modal(`<h2><span>Unisciti con QR</span><button class="icon-btn" data-close aria-label="Chiudi">✕</button></h2>
    <div class="video-wrap"><video id="v" playsinline muted></video><div class="frame"></div></div>
    <p class="center muted small" id="scan-msg">Inquadra il QR code mostrato da chi ha creato la casa.</p>
    <input type="file" accept="image/*" id="qr-file" hidden>
    <div class="actions"><button class="btn grow" id="qr-pick">🖼️ Da una foto</button><button class="btn grow" id="qr-paste">🔗 Incolla link</button></div>`, async (m) => {
    $('#qr-pick', m).onclick = () => $('#qr-file', m).click();
    $('#qr-file', m).onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const img = await loadImg(f);
      const c = document.createElement('canvas');
      const sc = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
      c.width = img.naturalWidth * sc; c.height = img.naturalHeight * sc;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const t = decodeCanvas(c);
      if (!t) toast('Nessun QR trovato nella foto'); else finish(t);
    };
    $('#qr-paste', m).onclick = () => { const t = prompt('Incolla il link di invito:'); if (t) finish(t); };
    const v = $('#v', m);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (done) { stream.getTracks().forEach((t) => t.stop()); return; }
      v.srcObject = stream;
      await v.play();
    } catch {
      $('#scan-msg', m).textContent = 'Fotocamera non disponibile: usa “Da una foto” o “Incolla link”.';
      return;
    }
    const c = document.createElement('canvas');
    let busy = false;
    const tick = async () => {
      if (done) return;
      if (!busy && v.readyState >= 2) {
        busy = true;
        try {
          let text = null;
          if (detector) { const r = await detector.detect(v); text = r[0]?.rawValue; }
          else {
            const s = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
            c.width = v.videoWidth * s; c.height = v.videoHeight * s;
            c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0, c.width, c.height);
            text = decodeCanvas(c);
          }
          if (text && parseJoin(text)) { finish(text); return; }
        } catch { /* riprova al prossimo frame */ }
        busy = false;
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
  });
}

// ---------------------------------------------------------------- azioni
function addFromText(h, raw) {
  let text = raw.trim();
  if (!text) return;
  let qty = 1, unit = '';
  const m = text.match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|gr|l|lt|ml|pz|conf)?\.?\s+(.+)$/i);
  if (m) { qty = parseNum(m[1], 1); unit = (m[2] || '').toLowerCase(); text = m[3]; }
  const l = currentList(h);
  const ex = live(h, 'items').find((i) => i.listId === l.id && !i.done && norm(i.name) === norm(text));
  if (ex) { ex.qty = (ex.qty || 1) + qty; put(h, 'items', ex); toast(`${ex.name}: ${fmtQty(ex.qty)}`); return; }
  const prod = live(h, 'products').find((p) => norm(p.name) === norm(text));
  const inv = live(h, 'inventory').find((p) => norm(p.name) === norm(text));
  const nid = uid();
  ui.fresh = nid;
  put(h, 'items', { id: nid, listId: l.id, name: prod?.name || inv?.name || text, qty, unit: unit || inv?.unit || '', photo: prod?.photo || inv?.photo || null, productId: prod?.id || null, done: false, created: now() });
}

function moveDoneToInventory(h) {
  const l = currentList(h);
  const done = live(h, 'items').filter((i) => i.listId === l.id && i.done);
  const t = now();
  for (const i of done) {
    const ex = live(h, 'inventory').find((x) => norm(x.name) === norm(i.name));
    if (ex) { ex.qty = (ex.qty || 0) + (i.qty || 1); ex.at = t; if (!ex.photo && i.photo) ex.photo = i.photo; }
    else {
      const id = uid();
      h.inventory[id] = { id, name: i.name, qty: i.qty || 1, unit: i.unit || '', photo: i.photo || null, productId: i.productId || null, loc: '', created: t, at: t };
    }
    i.del = true; i.at = t;
  }
  changed(h);
  toast(`🏠 ${done.length} prodotti spostati in inventario`);
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const h = house();
  const id = b.dataset.id;
  switch (b.dataset.act) {
    case 'home': return goHome();
    case 'settings': return globalSettings();
    case 'new-house': return newHouseForm();
    case 'open-house': return openHouse(id);
    case 'scan': return scanModal();
    case 'share': return shareModal();
    case 'house-settings': return houseSettings();
    case 'sync-info': return syncInfo();
    case 'tab': ui.tab = b.dataset.tab; window.scrollTo(0, 0); return render();
    case 'pick-list': ui.listId = id; return render();
    case 'new-list': {
      const name = prompt('Nome della nuova lista:', '');
      if (name && name.trim()) { const l = put(h, 'lists', { id: uid(), name: name.trim(), created: now() }); ui.listId = l.id; render(); }
      return;
    }
    case 'edit-list': {
      const l = currentList(h);
      const name = prompt('Rinomina la lista (lascia vuoto per eliminarla):', l.name);
      if (name === null) return;
      if (name.trim()) { l.name = name.trim(); put(h, 'lists', l); }
      else if (confirm(`Eliminare la lista “${l.name}” e le sue voci?`)) {
        live(h, 'items').filter((i) => i.listId === l.id).forEach((i) => { i.del = true; i.at = now(); });
        ui.listId = null;
        del(h, 'lists', l.id);
      }
      return;
    }
    case 'toggle': {
      const i = h.items[id];
      i.done = !i.done; ui.anim = id;
      put(h, 'items', i);
      const its = live(h, 'items').filter((x) => x.listId === i.listId);
      if (i.done && its.length > 1 && its.every((x) => x.done)) { confetti(); toast('Hai preso tutto! 🎉'); }
      return;
    }
    case 'edit-item': return editForm('item', h.items[id]);
    case 'clear-done': {
      const l = currentList(h);
      const t = now();
      const done = live(h, 'items').filter((i) => i.listId === l.id && i.done);
      done.forEach((i) => { i.del = true; i.at = t; });
      changed(h);
      toast(`${done.length} voci rimosse`, 'Annulla', () => { const t2 = now(); done.forEach((i) => { i.del = false; i.at = t2; }); changed(h); });
      return;
    }
    case 'to-inventory': return moveDoneToInventory(h);
    case 'new-inv': return editForm('inv', null);
    case 'scan-codes': return scanCodes();
    case 'edit-inv': return editForm('inv', h.inventory[id]);
    case 'inv-inc': case 'inv-dec': {
      const i = h.inventory[id];
      i.qty = Math.max(0, (i.qty || 0) + (b.dataset.act === 'inv-inc' ? 1 : -1));
      ui.anim = id;
      put(h, 'inventory', i);
      if (i.qty === 0) toast(`“${i.name}” è finito`, 'Metti in lista', () => addToList(h, i));
      return;
    }
    case 'inv-to-list': return addToList(h, h.inventory[id]);
    case 'out-to-list': {
      const out = live(h, 'inventory').filter((i) => !(i.qty > 0) && (ui.loc === 'Tutti' || i.loc === ui.loc));
      const l = currentList(h);
      let n = 0;
      for (const i of out) {
        if (live(h, 'items').some((x) => x.listId === l?.id && !x.done && norm(x.name) === norm(i.name))) continue;
        addToList(h, i); n++;
      }
      toast(n ? `🛒 ${n} prodotti aggiunti alla lista` : 'Sono già tutti in lista');
      return;
    }
    case 'loc': ui.loc = b.dataset.loc; return render();
    case 'new-prod': return editForm('prod', null);
    case 'ric-filter': ui.rf = b.dataset.f; ui.ra = null; return render();
    case 'ric-area': ui.ra = b.dataset.a; return render();
    case 'open-recipe': return openRecipe(h, id);
    case 'new-recipe': return recipeForm(h, null);
    case 'import-recipe': return importModal(h);
    case 'yt-ing': { ui.yt ||= ytDefault(h); const k = b.dataset.k; ui.yt = ui.yt.includes(k) ? ui.yt.filter((x) => x !== k) : [...ui.yt, k]; return render(); }
    case 'off-store': ui.ost = b.dataset.st; ui.omax = 40; return render();
    case 'off-more': ui.omax += 60; return render();
    case 'off-add': return addOffer(h, id);
    case 'off-search-item': ui.tab = 'off'; ui.oq = b.dataset.q; ui.ost = 'tutti'; window.scrollTo(0, 0); return render();
    case 'edit-prod': return editForm('prod', h.products[id]);
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); }
});

document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-form="add-item"]');
  if (!f) return;
  e.preventDefault();
  const inp = $('#add-item');
  const v = inp.value;
  inp.value = '';
  addFromText(house(), v);
  $('#add-item')?.focus();
});

document.addEventListener('input', (e) => {
  const k = e.target.dataset?.input;
  if (!k) return;
  ui[k] = e.target.value;
  render();
});

// ---------------------------------------------------------------- avvio
if (S.lastHouse && S.houses[S.lastHouse]) { ui.view = 'house'; ui.houseId = S.lastHouse; }
render();
if (ui.houseId) scheduleSync(ui.houseId, 50);
setTimeout(() => loadOffers(), 400);
checkJoinHash();
window.addEventListener('hashchange', checkJoinHash);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
