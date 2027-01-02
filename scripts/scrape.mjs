// Runs tools/scrapers.js inside each store's own page (same origin) with Playwright
// and writes raw/ofertas_<store>_<DATE>.json for tools/build_data.py.
// Usage: node scripts/scrape.mjs YYYY-MM-DD [store ...]
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const DATE = process.argv[2];
const ONLY = process.argv.slice(3);
const CODE = readFileSync('tools/scrapers.js', 'utf8');
const STORES = {
  stock: 'https://nuevo.stock.com.py/ofertas',
  superseis: 'https://www.superseis.com.py/ofertas',
  arete: 'https://www.arete.com.py/',
  casarica: 'https://www.casarica.com.py/',
  biggie: 'https://biggie.com.py/',
  salemma: 'https://www.salemmaonline.com.py/',
  granvia: 'https://www.granviaonline.com.py/catalogo',
  pryca: 'https://www.pryca.com.py/index.php?class=Inicio',
  copefull: 'https://www.copefull.com.py/index.php?class=Inicio',
};
const MAX_MIN = 25; // per store

mkdirSync('raw', { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'es-PY', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });

async function run(store) {
  const page = await ctx.newPage();
  try {
    await page.goto(STORES[store], { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.evaluate(CODE);
    await page.evaluate(s => window.__startScrape(s), store);
    const t0 = Date.now();
    for (;;) {
      await page.waitForTimeout(15000);
      const st = await page.evaluate(() => ({ done: window.__done, n: window.__res.length, prog: window.__prog, err: window.__err }));
      console.log(store, JSON.stringify(st));
      if (st.done) {
        if (st.err) throw new Error(st.err);
        break;
      }
      if (Date.now() - t0 > MAX_MIN * 60000) throw new Error('timeout');
    }
    const rows = await page.evaluate(() => window.__res);
    writeFileSync(`raw/ofertas_${store}_${DATE}.json`, JSON.stringify(rows));
    const ean = await page.evaluate(() => window.__ean || {});
    writeFileSync(`raw/ean_${store}_${DATE}.json`, JSON.stringify(ean));
    return { store, rows: rows.length, ean: Object.keys(ean).length };
  } catch (e) {
    return { store, error: String(e).slice(0, 300) };
  } finally {
    await page.close();
  }
}

const list = ONLY.length ? ONLY : Object.keys(STORES);
const results = [];
for (let i = 0; i < list.length; i += 3) results.push(...await Promise.all(list.slice(i, i + 3).map(run)));
await browser.close();
console.log('RESULTS', JSON.stringify(results));
writeFileSync('raw/results.json', JSON.stringify(results));
