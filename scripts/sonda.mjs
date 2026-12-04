// Giro di prova: scarica le pagine delle catene per capire come sono fatte.
import { writeFile, mkdir } from 'node:fs/promises';
const urls = {
  lidl: 'https://www.lidl.it/',
  eurospin: 'https://www.eurospin.it/',
  eurospin_promo: 'https://www.eurospin.it/promozioni/',
  md: 'https://www.mdspa.it/',
  conad: 'https://www.conad.it/',
  acquaesapone: 'https://www.acquaesapone.it/',
  coop: 'https://www.e-coop.it/',
  coopalleanza: 'https://www.coopalleanza3-0.it/',
};
await mkdir('sonda', { recursive: true });
for (const [k, u] of Object.entries(urls)) {
  try {
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36', 'Accept-Language': 'it-IT,it' }, redirect: 'follow' });
    const t = await r.text();
    await writeFile(`sonda/${k}.html`, t);
    console.log(k, r.status, r.url, t.length);
  } catch (e) { console.log(k, 'ERRORE', e.message); }
}
