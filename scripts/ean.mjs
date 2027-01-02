// Reads the barcode (SKU) of Stock and Superseis offers from their product pages; listings do not carry it.
// Each product is read once and kept in data/ean.json: {store: {id: "code" | ""}} ("" = page has no valid barcode).
// Usage: node scripts/ean.mjs YYYY-MM-DD [minutes per store]
// Stops at the time limit or after 15 failures in a row; what is missing continues on the next run.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const DATE = process.argv[2];
const MIN = Number(process.argv[3]) || 10;
const WORKERS = 4;
const FILE = 'data/ean.json';
const STORES = { stock: 'https://nuevo.stock.com.py/ofertas', superseis: 'https://www.superseis.com.py/ofertas' };
const CODE = readFileSync('tools/scrapers.js', 'utf8');
const cache = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
const today = s => JSON.parse(readFileSync(`raw/ofertas_${s}_${DATE}.json`, 'utf8')).map(r => String(r[0]));
const published = s => JSON.parse(readFileSync('data/ofertas.json', 'utf8')).rows.filter(r => r[0] === s).map(r => r[1]);

const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'es-PY', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });

async function run(store) {
  const known = (cache[store] ??= {});
  const cat = `raw/cat_${store}.json`; // offers first, then the rest of the catalogue when it was read
  const all = [...(existsSync(`raw/ofertas_${store}_${DATE}.json`) ? today(store) : published(store)), ...(existsSync(cat) ? JSON.parse(readFileSync(cat, 'utf8')).rows.map(r => String(r[0])) : [])];
  const ids = [...new Set(all)].filter(i => !(i in known));
  if (!ids.length) return console.log('EAN', store, 'nothing pending');
  const page = await ctx.newPage();
  const end = Date.now() + MIN * 60000;
  let done = 0, failed = 0;
  try {
    await page.goto(STORES[store], { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.evaluate(CODE);
    for (let i = 0, streak = 0; i < ids.length && Date.now() < end && streak < 15; i += 40) {
      const res = await page.evaluate(async ([batch, workers]) => {
        const out = []; let next = 0;
        await Promise.all(Array.from({ length: workers }, async () => {
          while (next < batch.length) {
            const id = batch[next++];
            try {
              const r = await fetch('/index.php?route=product/product&product_id=' + id, { signal: AbortSignal.timeout(30000) });
              if (!r.ok) throw new Error(r.status);
              const m = (await r.text()).match(/SKU:\s*(?:<[^>]*>\s*)*([0-9A-Za-z-]+)/);
              // no SKU label at all = unexpected page: leave it pending instead of recording "no barcode"
              out.push([id, m ? (window.__validGtin(m[1]) ? m[1].replace(/^0+/, '') : '') : null]);
            } catch { out.push([id, null]); }
          }
        }));
        return out;
      }, [ids.slice(i, i + 40), WORKERS]);
      for (const [id, code] of res) {
        if (code === null) { failed++; streak++; } else { known[id] = code; done++; streak = 0; }
      }
      writeFileSync(FILE, JSON.stringify(cache));
    }
  } catch (e) { console.log('EAN', store, 'ERR', String(e).slice(0, 200)); }
  await page.close();
  console.log('EAN', store, JSON.stringify({ pending: ids.length, read: done, failed, valid: Object.values(known).filter(Boolean).length }));
}
await Promise.all(Object.keys(STORES).map(run));
await browser.close();
writeFileSync(FILE, JSON.stringify(cache));
