# Ofertas de supermercados (Paraguay)

App web instalable (PWA) que muestra las ofertas del día de 9 supermercados con tienda online
(Stock, Superseis, Areté, Casa Rica, Biggie, Salemma, Gran Vía, Pryca, CopeFull) y los reintegros
bancarios del día.

- `index.html`: la app. Lee `data/ofertas.json`.
- `.github/workflows/update.yml`: actualiza los datos todos los días a las 06:20 (Asunción).
- `scripts/scrape.mjs` + `tools/scrapers.js`: recolección de solo lectura de las páginas de ofertas públicas.
- `tools/build_data.py`: une los datos y verifica totales.

Uso personal. Precios tomados de las tiendas online; pueden diferir de la góndola.
