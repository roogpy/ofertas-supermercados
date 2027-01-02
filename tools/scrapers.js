// Offer scrapers for Paraguayan supermarkets. Paste into the store's own tab (same origin) and call:
//   __startScrape('<store>')   -> runs in background; poll window.__done / window.__prog
//   await __relay('<store>', 'YYYY-MM-DD')  -> gzip+base64 the rows and navigate this tab to the collector page
// In the collector tab (origin https://nuevo.stock.com.py), paste this file again and call:
//   await __collect()          -> decodes the hash and downloads ofertas_<store>_<date>.json to Downloads
// Row formats match build_data.py (validated 09/12/2026).
(() => {
  const num = s => (s ? parseInt(String(s).replace(/[^\d]/g, ''), 10) || null : null);
  const pct = (n, o) => (n && o && o > n ? Math.round((o - n) / o * 100) : null);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const html = async u => new DOMParser().parseFromString(await fetch(u).then(r => r.text()), 'text/html');

  // Barcodes found in the listings: window.__ean[id] = one or more valid GTINs separated by a space.
  // validGtin: 8, 12, 13 or 14 digits with a correct check digit, and not a store-internal code
  // (prefix 2 / 02 / 04, used for weighed products), which means something different in each store.
  const validGtin = s => {
    if (!/^(\d{8}|\d{12,14})$/.test(s) || /^0+$/.test(s)) return false;
    if (s.length === 8 ? /^[02]/.test(s) : /^(2|02|04)/.test(s.padStart(14, '0').slice(1))) return false;
    const d = [...s].reverse().map(Number); let t = 0;
    for (let i = 1; i < d.length; i++) t += d[i] * (i % 2 ? 3 : 1);
    return (10 - t % 10) % 10 === d[0];
  };
  const fileCode = u => (String(u || '').split('?')[0].match(/(?:^|\/)(\d+)\.\w+$/) || [])[1] || '';
  const ean = (id, ...codes) => {
    const ok = [...new Set(codes.map(c => String(c ?? '').trim()).filter(validGtin).map(c => c.replace(/^0+/, '')))];
    if (ok.length) window.__ean[id] = ok.join(' ');
  };
  window.__validGtin = validGtin;
  window.__lib = { num, sleep, html, validGtin, fileCode };

  const STORES = {
    stock: { url: 'https://nuevo.stock.com.py/ofertas', run: opencart },
    superseis: { url: 'https://www.superseis.com.py/ofertas', run: opencart },
    arete: { url: 'https://www.arete.com.py/', run: teo },
    casarica: { url: 'https://www.casarica.com.py/', run: teo },
    biggie: { url: 'https://biggie.com.py/', run: biggie },
    salemma: { url: 'https://www.salemmaonline.com.py/', run: salemma },
    granvia: { url: 'https://www.granviaonline.com.py/catalogo', run: granvia },
    pryca: { url: 'https://www.pryca.com.py/index.php?class=Inicio', run: adianti },
    copefull: { url: 'https://www.copefull.com.py/index.php?class=Inicio', run: adianti },
  };

  // Stock, Superseis: [id, name, offer, regular, site_pct, unit]
  async function opencart(out) {
    const first = await html('/ofertas/es-es?page=1');
    const pages = Math.max(1, ...[...first.querySelectorAll('.pagination a')].map(a => +(a.href.match(/page=(\d+)/) || [])[1] || 1));
    for (let p = 1; p <= pages; p++) {
      const d = p === 1 ? first : await html('/ofertas/es-es?page=' + p);
      for (const c of d.querySelectorAll('div.product-thumb')) out.push([c.dataset.productId, c.querySelector('h4 a')?.textContent.trim(),
        num(c.querySelector('.price-new')?.textContent), num(c.querySelector('.price-old')?.textContent),
        num(c.querySelector('.discount-percent-s6')?.textContent), c.querySelector('.sale-type-badge-suggest')?.textContent.trim() === 'Kg.' ? 'kg' : 'u']);
      window.__prog = `page ${p}/${pages}`; await sleep(800);
    }
  }

  // Areté, Casa Rica (TEO platform): [id, name, offer, regular, pct, unit, href]
  async function teo(out) {
    const seen = new Set();
    for (let p = 1; p <= 400; p++) {
      const d = await html('/promociones?pag=' + p); let added = 0;
      for (const c of d.querySelectorAll('.product')) {
        const w = c.querySelector('.add_to_wishlist'); if (!w) continue;
        const id = w.dataset.product_id; if (seen.has(id)) continue; seen.add(id); added++;
        const n = num(c.querySelector('.price ins .amount')?.textContent), o = num(c.querySelector('.price del .amount')?.textContent);
        ean(id, [...c.querySelectorAll('img')].map(i => fileCode(i.dataset.src || i.getAttribute('src'))).find(validGtin));
        const mv = c.querySelector('[data-modo_venta]')?.dataset.modo_venta || '';
        out.push([id, c.querySelector('h2')?.textContent.trim(), n, o, pct(n, o), /kilo|kg/i.test(mv) ? 'kg' : 'u', c.querySelector('a.ecommercepro-LoopProduct-link')?.getAttribute('href')]);
      }
      window.__prog = `page ${p}`; if (!added) break; await sleep(800);
    }
  }

  // Biggie (public API, 50 per call): [id, name, offer, regular, pct, unit, offer_end, site_pct]
  async function biggie(out) {
    const B = 'https://api.app.biggie.com.py/api/articles/'; let total = Infinity;
    for (let s = 0; s < total; s += 50) {
      const j = await fetch(B + '?take=50&skip=' + s).then(r => r.json()); total = j.count;
      for (const a of j.items) if (a.isOnOffer && a.priceSaleOffer > 0 && a.price > a.priceSaleOffer) {
        ean(a.id, validGtin(String(a.code)) ? a.code : a.cbaCode);
        out.push([a.id, a.name.trim(), Math.round(a.priceSaleOffer), Math.round(a.price), pct(a.priceSaleOffer, a.price),
          a.onlyByKilo || /kilo|kg/i.test(a.unitOfMeasure) ? 'kg' : 'u', a.offerDateEnd, a.discountPercent]);
      }
      window.__prog = `${Math.min(s + 50, total)}/${total}`; if (!j.items.length) break; await sleep(400);
    }
  }

  // Salemma (offer categories from the home menu): [slug, name, offer, regular, pct, unit, href, salemma_card]
  async function salemma(out) {
    const home = location.pathname === '/' ? document : await html('/');
    const cats = [...new Set([...home.querySelectorAll('a')].map(a => a.getAttribute('href')).filter(x => /\/ofertas\/[^/?]+$/.test(x || '')))];
    const seen = new Set();
    for (const cat of cats) for (let p = 1; p <= 60; p++) {
      const d = await html(cat + '?page=' + p); let added = 0;
      for (const c of d.querySelectorAll('.divproduct')) {
        const a = c.querySelector('a.apsubtitle'); if (!a) continue; const href = a.getAttribute('href'); if (seen.has(href)) continue; seen.add(href); added++;
        const o = num(c.querySelector('.pprice.discount')?.textContent), n = num(c.querySelector('.precio-off')?.textContent) || num(c.querySelector('.pprice:not(.discount)')?.textContent);
        const im = c.querySelector('.imgprodts img, img.imgprodts') || c.querySelector('img');
        ean(href.split('/').pop(), im?.getAttribute('alt'), fileCode(im?.dataset.src || im?.getAttribute('src')));
        out.push([href.split('/').pop(), a.textContent.trim(), n, o, pct(n, o), /x\s*kg|kilo/i.test(a.textContent) ? 'kg' : 'u', href, !!c.querySelector('.salemma-card-t')]);
      }
      window.__prog = `${cat.split('/').pop()} p${p}`; if (!added) break; await sleep(700);
    }
  }

  // Gran Vía (public API, 24 per page, max 50 pages): [id, name, offer, regular, pct, unit, slug, offer_end]
  async function granvia(out) {
    for (let p = 1; p <= 60; p++) {
      const j = await fetch('/api/v1/articulo/oferta?uso_img=0&page=' + p).then(r => r.json()); if (!j.data?.length) break;
      for (const a of j.data) {
        const pr = (a.precios || []).find(x => x.is_oferta && x.precio_oferta > 0) || a.precios?.[0]; if (!pr) continue;
        ean(String(a.cod_articulo), ...(a.imgs || []).map(i => fileCode(i.nom_imagen)));
        out.push([String(a.cod_articulo), a.descripcion.trim(), pr.precio_oferta || null, pr.precio_venta || null, pct(pr.precio_oferta, pr.precio_venta),
          /KG/i.test(pr.sigla_venta) ? 'kg' : 'u', a.slug_articulo, pr.fec_fin_oferta]);
      }
      window.__prog = `page ${p}`; if (p >= (j.pagination?.max_pages || 0)) break; await sleep(500);
    }
  }

  // Pryca, CopeFull (Adianti; server ignores limit, always 20 per page): [id, name, offer, regular, pct, unit]
  async function adianti(out) {
    const seen = new Set();
    for (let p = 1; p <= 400; p++) {
      const d = await html(`/engine.php?class=ViewProductList&method=onReload&promociones=1&offset=${(p - 1) * 20}&limit=20&page=${p}&first_page=1&order=`); let added = 0;
      for (const c of d.querySelectorAll('.product')) {
        const id = (c.querySelector('a[href*="ViewProductCart"]')?.getAttribute('href').match(/codigo=(\d+)/) || [])[1]; if (!id || seen.has(id)) continue; seen.add(id); added++;
        const cod = (c.textContent.match(/Codigo:\s*\d+\s*-\s*(\d+)/i) || [])[1];
        ean(id, validGtin(cod || '') ? cod : fileCode(c.querySelector('img[data-src]')?.dataset.src));
        const name = c.querySelector('h5')?.textContent.trim(); const o = num(c.querySelector('.regular-price')?.textContent);
        const now = [...c.querySelectorAll('.product-footer p')].find(x => /Ahora/i.test(x.textContent)); const n = num(now?.querySelector('span')?.textContent);
        out.push([id, name, n, o, pct(n, o), /x\s*kg/i.test((now?.textContent || '') + name) ? 'kg' : 'u']);
      }
      window.__prog = `page ${p}`; if (!added) break; await sleep(600);
    }
  }

  window.__STORES = Object.fromEntries(Object.entries(STORES).map(([k, v]) => [k, v.url]));
  window.__startScrape = store => {
    window.__res = []; window.__ean = {}; window.__done = false; window.__err = null; window.__prog = 'start';
    STORES[store].run(window.__res).catch(e => { window.__err = String(e); }).finally(() => { window.__done = true; });
    return 'started ' + store;
  };
  window.__relay = async (store, date) => {
    const gz = new Uint8Array(await new Response(new Blob([JSON.stringify(window.__res)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let bin = ''; for (let i = 0; i < gz.length; i += 8192) bin += String.fromCharCode.apply(null, gz.subarray(i, i + 8192));
    const rows = window.__res.length;
    setTimeout(() => { location.href = `https://nuevo.stock.com.py/index.php?route=information/contact#${store}|${date}|${btoa(bin)}`; }, 100);
    return { store, rows };
  };
  window.__collect = async () => {
    const [store, date, b64] = location.hash.slice(1).split('|');
    const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const txt = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
    a.download = `ofertas_${store}_${date}.json`; document.body.appendChild(a); a.click(); await sleep(2500);
    return { store, date, rows: JSON.parse(txt).length, file: a.download };
  };
  return 'scrapers loaded';
})();
