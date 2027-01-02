// Reads the full catalogue of each store into raw/cat_<store>.json: {ok, rows}. ok = read to the end.
// Usage: node scripts/catalog.mjs [minutes per store] [store ...]
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const MIN = Number(process.argv[2]) || 50;
const STORES = {
  stock: 'https://nuevo.stock.com.py/ofertas', superseis: 'https://www.superseis.com.py/ofertas', arete: 'https://www.arete.com.py/',
  casarica: 'https://www.casarica.com.py/', biggie: 'https://biggie.com.py/', granvia: 'https://www.granviaonline.com.py/catalogo',
  copefull: 'https://www.copefull.com.py/index.php?class=Inicio',
};
const only = process.argv.slice(3);
const CODE = readFileSync('tools/scrapers.js', 'utf8') + '\n' + readFileSync('tools/catalog.js', 'utf8');
mkdirSync('raw', { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'es-PY', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });

async function run(store) {
  const page = await ctx.newPage(), end = Date.now() + MIN * 60000;
  try {
    const r = await page.goto(STORES[store], { waitUntil: 'domcontentloaded', timeout: 90000 });
    if (!r.ok()) throw new Error('HTTP ' + r.status());
    await page.evaluate(CODE);
    await page.evaluate(s => window.__startCatalog(s), store);
    let st;
    do {
      await page.waitForTimeout(20000);
      st = await page.evaluate(() => ({ done: window.__catDone, ok: window.__catOk, n: window.__cat.length, prog: window.__catProg, err: window.__catErr }));
    } while (!st.done && Date.now() < end);
    const rows = await page.evaluate(() => window.__cat);
    writeFileSync(`raw/cat_${store}.json`, JSON.stringify({ ok: st.ok, rows }));
    console.log('CAT', store, JSON.stringify({ ...st, code: rows.filter(x => x[6]).length, min: Math.round((MIN * 60000 - (end - Date.now())) / 60000) }));
  } catch (e) { console.log('CAT', store, 'ERR', String(e).slice(0, 200)); }
  await page.close();
}
await Promise.all((only.length ? only : Object.keys(STORES)).map(run));
await browser.close();
