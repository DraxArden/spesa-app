// Giro di prova: scarica le pagine delle catene per capire come sono fatte.
import { writeFile, mkdir } from 'node:fs/promises';
const urls = process.env.URLS ? JSON.parse(process.env.URLS) : {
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
const log = [];
for (const [k, u] of Object.entries(urls)) {
  try {
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36', 'Accept-Language': 'it-IT,it' }, redirect: 'follow' });
    const buf = Buffer.from(await r.arrayBuffer());
    const t = buf.toString('utf8');
    await writeFile(`sonda/${k}${/pdf/.test(r.headers.get('content-type') || '') ? '.pdf' : '.html'}`, /pdf/.test(r.headers.get('content-type') || '') ? buf : t);
    log.push([k, r.status, r.url, t.length, r.headers.get('content-type')].join('\t'));
  } catch (e) { log.push(k + '\tERRORE\t' + e.message); }
}
await writeFile('sonda/_log.tsv', log.join('\n') + '\n');
console.log(log.join('\n'));
