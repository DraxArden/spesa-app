// Raccoglie le offerte pubblicate sulle pagine pubbliche di Lidl ed Eurospin e scrive offerte.json.
// Gira ogni giorno su GitHub Actions (vedi .github/workflows/offerte.yml).
// Uso locale per provare i lettori su pagine salvate:  node scripts/offerte.mjs --file lidl=pagina.html --file eurospin=pagina.html
import { writeFile, readFile } from 'node:fs/promises';

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Mobile Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;|&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const clean = (s) => decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const num = (s) => { const m = String(s || '').replace(/\./g, '').match(/(\d+)(?:,(\d+))?/); return m ? +(`${m[1]}.${m[2] || 0}`) : null; };
const itDate = (s) => { const m = String(s || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null; };
const isoDay = (t) => (t ? new Date(t).toISOString().slice(0, 10) : null);

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9' } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}

// ---------------------------------------------------------------- Lidl
export function parseLidl(html) {
  const out = [];
  for (const m of html.matchAll(/data-grid-data="([^"]+)"/g)) {
    let d;
    try { d = JSON.parse(decode(m[1])); } catch { continue; }
    const rp = d.regionsPrices?.['1'] || {};
    const plus = !d.price?.price && rp.currentLidlPlusPrice?.price;
    const p = d.price?.price ? d.price : rp.currentPrice || rp.currentLidlPlusPrice?.price || null;
    if (!p || !p.price) continue;
    const brand = d.brand?.showBrand !== false ? (d.brand?.name || '') : '';
    out.push({
      id: `lidl-${d.productId || d.itemId}`,
      negozio: 'lidl',
      // nomi di una parola sola (es. "Original") hanno bisogno della marca per avere senso
      nome: clean((d.title || '').trim().split(/\s+/).length > 1 ? d.title : (d.fullTitle || d.title)),
      marca: brand && brand !== '-' ? clean(brand) : '',
      formato: clean(p.packaging?.text),
      prezzo: p.price,
      pieno: p.oldPrice || p.discount?.deletedPrice || null,
      sconto: p.discount?.percentageDiscount ? `-${p.discount.percentageDiscount}%` : (p.discount?.discountText || ''),
      unitario: clean(p.basePrice?.text),
      dal: isoDay(p.startDate || (d.storeStartDate && d.storeStartDate * 1000)),
      al: isoDay(p.endDate || (d.storeEndDate && d.storeEndDate * 1000)),
      img: d.image || d.imageList_V1?.[0]?.image || '',
      url: d.canonicalUrl ? `https://www.lidl.it${d.canonicalUrl}` : '',
      nota: plus ? 'con Lidl Plus' : '',
    });
  }
  return out;
}

async function lidl() {
  const pages = new Set();
  for (const start of ['https://www.lidl.it/', 'https://www.lidl.it/c/volantino-lidl/s10018048']) {
    try {
      const h = await get(start);
      for (const m of h.matchAll(/href="(?:https:\/\/www\.lidl\.it)?(\/c\/(?:[a-z0-9-]+\/)?[a-z0-9-]*offert[a-z0-9-]*\/a\d+)"/g)) pages.add(`https://www.lidl.it${m[1]}`);
    } catch (e) { console.warn('lidl', e.message); }
    await sleep(800);
  }
  const all = [];
  for (const u of pages) {
    try { all.push(...parseLidl(await get(u))); } catch (e) { console.warn('lidl', e.message); }
    await sleep(800);
  }
  return { offerte: all, pagine: [...pages] };
}

// ---------------------------------------------------------------- Eurospin
const EUROSPIN_LIST = 'https://www.eurospin.com/it-it/prodotti/?by_typeOffer=offerta&by_typeOffer=family&by_typeOffer=limitati&by_typeOffer=ribassati';
const EUROSPIN_TIPI = { offerta: '', family: 'Prezzo Family', limitati: 'Quantità limitata', ribassati: 'Prezzo ribassato' };

export function parseEurospin(html) {
  const out = [];
  const cards = html.split('<li class="product-card').slice(1);
  for (const c of cards) {
    const code = c.match(/data-identifier="([^"]+)"/)?.[1] || c.match(/data-product-code="([^"]+)"/)?.[1];
    const tipo = c.match(/data-promotion-type="([^"]+)"/)?.[1] || '';
    const nome = clean(c.match(/product-card__title[^>]*>([\s\S]*?)<\/h3>/)?.[1]);
    const prezzo = num(c.match(/product-card__price-current[^>]*>([\s\S]*?)<\/span>/)?.[1]);
    if (!code || !nome || !prezzo) continue;
    const pieno = num(c.match(/product-card__price-full[^>]*>([\s\S]*?)<\/span>/)?.[1]);
    out.push({
      id: `eurospin-${code}`,
      negozio: 'eurospin',
      nome,
      marca: clean(c.match(/product-card__brand[^>]*>([\s\S]*?)<\/p>/)?.[1]),
      formato: clean(c.match(/product-card__meta m-0[^>]*>([\s\S]*?)<\/p>/)?.[1]),
      prezzo,
      pieno: pieno && pieno > prezzo ? pieno : null,
      sconto: pieno && pieno > prezzo ? `-${Math.round((1 - prezzo / pieno) * 100)}%` : '',
      unitario: clean(c.match(/product-card__meta-price-to-kg[^>]*>([\s\S]*?)<\/p>/)?.[1]),
      dal: null,
      al: itDate(c.match(/product-card__badge-date-value[^>]*>([\s\S]*?)<\/span>/)?.[1]),
      img: c.match(/<img class="product-card__img" src="([^"]+)"/)?.[1] || '',
      url: c.match(/<a href="(https:\/\/www\.eurospin\.com\/it-it\/prodotti\/[^"]+)"/)?.[1] || '',
      nota: EUROSPIN_TIPI[tipo] || '',
    });
  }
  return out;
}

async function eurospin() {
  const first = await get(EUROSPIN_LIST);
  const pages = Math.min(40, +(first.match(/data-ssr-total-pages="(\d+)"/)?.[1] || 1));
  const all = parseEurospin(first);
  for (let p = 2; p <= pages; p++) {
    await sleep(1000);
    try { all.push(...parseEurospin(await get(`${EUROSPIN_LIST}&page=${p}`))); } catch (e) { console.warn('eurospin', e.message); }
  }
  return { offerte: all, pagine: pages };
}

// ---------------------------------------------------------------- volantini da sfogliare (nessuna lettura automatica)
const VOLANTINI = {
  conad: { nome: 'Conad', url: 'https://www.conad.it/ricerca-negozi', nota: 'Conad Adriatico: scegli il tuo negozio per vedere il volantino' },
  coop: { nome: 'Coop', url: 'https://www.coopalleanza3-0.it/fare-spesa/offerte-sconti.html', nota: 'Coop Alleanza 3.0 (Montesilvano)' },
  md: { nome: 'MD', url: 'https://www.mdspa.it/volantino/', nota: 'Scegli il punto vendita di Montesilvano' },
  acquaesapone: { nome: 'Acqua & Sapone', url: 'https://www.acquaesapone.it/volantini/', nota: 'Montesilvano e Città Sant’Angelo' },
};

// ---------------------------------------------------------------- avvio
const args = process.argv.slice(2);
if (args[0] === '--file') {
  // prova offline sui file salvati
  for (let i = 0; i < args.length; i += 2) {
    const [k, f] = args[i + 1].split('=');
    const h = await readFile(f, 'utf8');
    const r = k === 'lidl' ? parseLidl(h) : parseEurospin(h);
    console.log(k, f, r.length, 'offerte');
    console.log(JSON.stringify(r.slice(0, 3), null, 1));
  }
} else {
  const out = { aggiornato: new Date().toISOString(), zona: "Città Sant'Angelo, Montesilvano, Silvi", fonti: {}, volantini: VOLANTINI, offerte: [] };
  for (const [k, fn] of Object.entries({ lidl, eurospin })) {
    try {
      const r = await fn();
      out.offerte.push(...r.offerte);
      out.fonti[k] = { ok: true, offerte: r.offerte.length };
      console.log(k, r.offerte.length, 'offerte');
    } catch (e) {
      out.fonti[k] = { ok: false, errore: e.message };
      console.warn(k, 'ERRORE', e.message);
    }
  }
  // tieni solo le offerte non scadute, senza doppioni
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set();
  out.offerte = out.offerte.filter((o) => (!o.al || o.al >= today) && !seen.has(o.id) && seen.add(o.id));
  // se una fonte fallisce, conserva le sue offerte di ieri ancora valide
  try {
    const old = JSON.parse(await readFile('offerte.json', 'utf8'));
    for (const [k, f] of Object.entries(out.fonti)) {
      if (f.ok) continue;
      const kept = old.offerte.filter((o) => o.negozio === k && (!o.al || o.al >= today));
      out.offerte.push(...kept);
      f.dati_di = old.aggiornato;
    }
  } catch { /* primo giro */ }
  await writeFile('offerte.json', JSON.stringify(out));
  console.log('totale', out.offerte.length);
}
