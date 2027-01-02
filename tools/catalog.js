// Full catalogue readers (on offer or not). Needs tools/scrapers.js loaded first (window.__lib).
// window.__startCatalog('<store>') fills window.__cat with [id, name, price, old|0, unit, link, code] and sets window.__catDone.
// window.__catOk stays false when a store was not read to the end.
(() => {
  const { num, sleep, html, validGtin, fileCode } = window.__lib;
  const canon = (...c) => [...new Set(c.map(x => String(x ?? '').trim()).filter(validGtin).map(x => x.replace(/^0+/, '')))].join(' ');
  const retry = async u => { for (let k = 0; ; k++) { try { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); return r; } catch (e) { if (k === 3) throw e; await sleep(4000 * (k + 1)); } } };
  const page = async u => new DOMParser().parseFromString(await (await retry(u)).text(), 'text/html');
  const seen = new Set();
  const put = (id, name, price, old, unit, link, code = '') => {
    if (!id || !name || !(price > 0) || seen.has(id)) return;
    seen.add(id); window.__cat.push([id, name.replace(/\s+/g, ' ').trim(), price, old > price ? old : 0, unit, link, code]);
  };

  // Stock, Superseis: every department (a department has sub-categories; campaign pages do not). Codes come from scripts/ean.mjs.
  // Empty pages can appear in the middle of a department, so it reads up to the last page number shown.
  async function opencart() {
    const d = await page('/');
    const paths = [...d.querySelectorAll('a[href*="/catalog/"]')].map(a => new URL(a.getAttribute('href'), location.origin).pathname.split('/').filter(Boolean));
    const tops = [...new Set(paths.filter(p => p.length > 2).map(p => p[1]))];
    if (tops.length < 5) throw new Error('departments not found');
    for (const t of tops) for (let p = 1, max = 1, empty = 0; p <= max || empty < 4; p++) {
      const x = await page(`/catalog/${t}?page=${p}`);
      const cards = x.querySelectorAll('div.product-thumb');
      for (const a of x.querySelectorAll('.pagination a')) max = Math.max(max, +(a.href.match(/page=(\d+)/) || [])[1] || 1);
      empty = cards.length ? 0 : empty + 1;
      for (const c of cards) put(c.dataset.productId, c.querySelector('h4 a')?.textContent,
        num(c.querySelector('.price-new')?.textContent) || num(c.querySelector('.price-normal')?.textContent), num(c.querySelector('.price-old')?.textContent) || 0,
        c.querySelector('.sale-type-badge-suggest')?.textContent.trim() === 'Kg.' ? 'kg' : 'u', `/index.php?route=product/product&product_id=${c.dataset.productId}`);
      window.__catProg = `${t} ${p}/${max}`;
      if (p >= max && cards.length) break;
      await sleep(600);
    }
  }

  // Areté, Casa Rica: price is in <ins> when on offer, otherwise in the loose .amount
  async function teo() {
    for (let p = 1; p <= 1500; p++) {
      const d = await page('/catalogo?pag=' + p), before = seen.size; let cards = 0;
      for (const c of d.querySelectorAll('.product')) {
        const w = c.querySelector('.add_to_wishlist'); if (!w) continue; cards++;
        const offer = num(c.querySelector('.price ins .amount')?.textContent), old = num(c.querySelector('.price del .amount')?.textContent) || 0;
        const normal = num(c.querySelector('.price > .amount')?.textContent);
        const mv = c.querySelector('[data-modo_venta]')?.dataset.modo_venta || '';
        put(w.dataset.product_id, c.querySelector('h2')?.textContent, offer || normal, offer ? old : 0, /kilo|kg/i.test(mv) ? 'kg' : 'u',
          '/' + (c.querySelector('a.ecommercepro-LoopProduct-link')?.getAttribute('href') || ''),
          canon([...c.querySelectorAll('img')].map(i => fileCode(i.dataset.src || i.getAttribute('src'))).find(validGtin)));
      }
      window.__catProg = `page ${p}`; if (!cards || (p > 20 && seen.size === before && (window.__rep = (window.__rep || 0) + 1) > 5)) return;
      if (seen.size !== before) window.__rep = 0;
      await sleep(600);
    }
    throw new Error('page limit');
  }

  async function biggie() {
    for (let s = 0, total = Infinity; s < total; s += 50) {
      const j = await (await retry('https://api.app.biggie.com.py/api/articles/?take=50&skip=' + s)).json(); total = j.count; if (!j.items.length) break;
      for (const a of j.items) {
        if (!a.enabled || a.isDeleted || a.isDeletedWeb) continue;
        const on = a.isOnOffer && a.priceSaleOffer > 0 && a.price > a.priceSaleOffer;
        put(a.id, a.name, Math.round(on ? a.priceSaleOffer : a.price), on ? Math.round(a.price) : 0, a.onlyByKilo || /kilo|kg/i.test(a.unitOfMeasure) ? 'kg' : 'u',
          '/search?q=' + encodeURIComponent(a.name.trim()), canon(validGtin(String(a.code)) ? a.code : a.cbaCode));
      }
      window.__catProg = `${s}/${total}`; await sleep(400);
    }
  }

  async function granvia() {
    for (let p = 1, max = 1; p <= max; p++) {
      const j = await (await retry('/api/v1/articulo?uso_img=0&page=' + p)).json(); max = j.pagination?.max_pages || max;
      for (const a of j.data) {
        const pr = (a.precios || []).find(x => x.is_oferta && x.precio_oferta > 0) || a.precios?.[0]; if (!pr) continue;
        const on = pr.is_oferta && pr.precio_oferta > 0 && pr.precio_oferta < pr.precio_venta;
        put(String(a.cod_articulo), a.descripcion, on ? pr.precio_oferta : pr.precio_venta, on ? pr.precio_venta : 0, /KG/i.test(pr.sigla_venta) ? 'kg' : 'u',
          '/catalogo/producto/' + a.slug_articulo, canon(...(a.imgs || []).map(i => fileCode(i.nom_imagen))));
      }
      window.__catProg = `page ${p}/${max}`; await sleep(450);
    }
  }

  // CopeFull: "Antes / Ahora" when on offer, a single price otherwise
  async function adianti() {
    for (let p = 1; p <= 1500; p++) {
      const d = await page(`/engine.php?class=ViewProductList&method=onReload&offset=${(p - 1) * 20}&limit=20&page=${p}&first_page=1&order=`), cards = d.querySelectorAll('.product');
      for (const c of cards) {
        const id = (c.querySelector('a[href*="ViewProductCart"]')?.getAttribute('href').match(/codigo=(\d+)/) || [])[1];
        const name = c.querySelector('h5')?.textContent || '', now = [...c.querySelectorAll('.product-footer p')].find(x => /Ahora/i.test(x.textContent));
        const old = num(c.querySelector('.regular-price')?.textContent) || 0;
        const price = now ? num(now.querySelector('span')?.textContent) : old ? null : num(c.querySelector('.offer-price span')?.textContent);
        const cod = (c.textContent.match(/Codigo:\s*\d+\s*-\s*(\d+)/i) || [])[1] || '';
        put(id, name, price, old, /x\s*kg/i.test(name) || /'Kg\.?'/i.test(c.innerHTML) ? 'kg' : 'u', `/index.php?class=ViewProductCart&method=onShow&codigo=${id}`,
          canon(validGtin(cod) ? cod : fileCode(c.querySelector('img[data-src]')?.dataset.src)));
      }
      window.__catProg = `page ${p}`; if (!cards.length) return; await sleep(600);
    }
    throw new Error('page limit');
  }

  const RUN = { stock: opencart, superseis: opencart, arete: teo, casarica: teo, biggie, granvia, copefull: adianti };
  window.__startCatalog = store => {
    window.__cat = []; window.__catDone = false; window.__catOk = false; window.__catErr = null;
    RUN[store]().then(() => { window.__catOk = true; }).catch(e => { window.__catErr = String(e); }).finally(() => { window.__catDone = true; });
  };
})();
