// Baja de OpenStreetMap (Overpass) los datos de una zona, por cuadros, a archivos JSON.
// Uso: node tools/colombia/bajar_osm.mjs <carpeta de salida> [--n 4]
// Los datos son © colaboradores de OpenStreetMap, licencia ODbL: hay que dar el crédito.
import fs from 'node:fs';
import path from 'node:path';

import { BBOX } from './bajar_osm.lib.mjs';

// Los demás servidores públicos estaban caídos o saturados al hacer esto; este limita la frecuencia (429).
const SERVERS = ['https://overpass.openstreetmap.fr/api/interpreter'];

const out = process.argv[2];
if (!out) { console.error('Falta la carpeta de salida'); process.exit(1); }
const nArg = process.argv.indexOf('--n');
const N = nArg > 0 ? Number(process.argv[nArg + 1]) : 8;
fs.mkdirSync(out, { recursive: true });

const LAYERS = {
  ed: (bb) => `way["building"]${bb};way["building:part"]${bb};relation["building"]${bb};`,
  via: (bb) => `way["highway"]${bb};way["railway"]${bb};way["aeroway"]${bb};way["barrier"]${bb};node["natural"="tree"]${bb};`,
  suelo: (bb) => `way["waterway"]${bb};relation["waterway"]${bb};way["natural"]${bb};relation["natural"]${bb};way["landuse"]${bb};relation["landuse"]${bb};way["leisure"]${bb};relation["leisure"]${bb};way["amenity"]${bb};way["man_made"]${bb};`,
};

function query(b, layer) {
  const bb = `(${b.s},${b.w},${b.n},${b.e})`;
  return `[out:json][timeout:170][maxsize:536870912];(${LAYERS[layer](bb)});out tags geom qt;`;
}

async function fetchTile(b, file, layer) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const url = SERVERS[attempt % SERVERS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'osm-city-builder/1.0' },
        body: 'data=' + encodeURIComponent(query(b, layer)),
        signal: AbortSignal.timeout(240000),
      });
      const text = await res.text();
      if (!res.ok || !text.startsWith('{')) throw new Error(`HTTP ${res.status}`);
      const json = JSON.parse(text);
      if (json.remark && /error/i.test(json.remark)) throw new Error(json.remark);
      fs.writeFileSync(file, text);
      await new Promise((r) => setTimeout(r, 15000));
      return json.elements.length;
    } catch (err) {
      console.log(`  intento ${attempt + 1} falló (${url.split('/')[2]}): ${err.message}`);
      await new Promise((r) => setTimeout(r, 45000 + attempt * 10000));
    }
  }
  throw new Error('No se pudo bajar el cuadro');
}

for (const layer of Object.keys(LAYERS)) for (let iy = 0; iy < N; iy++) {
  for (let ix = 0; ix < N; ix++) {
    const file = path.join(out, `${layer}_${ix}_${iy}.json`);
    if (fs.existsSync(file)) { console.log(`${ix},${iy} ya está`); continue; }
    const b = {
      s: BBOX.s + ((BBOX.n - BBOX.s) * iy) / N,
      n: BBOX.s + ((BBOX.n - BBOX.s) * (iy + 1)) / N,
      w: BBOX.w + ((BBOX.e - BBOX.w) * ix) / N,
      e: BBOX.w + ((BBOX.e - BBOX.w) * (ix + 1)) / N,
    };
    const count = await fetchTile(b, file, layer);
    console.log(`${layer} ${ix},${iy}: ${count} elementos, ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
  }
}
console.log('Listo');
