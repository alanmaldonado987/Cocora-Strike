# tools/audit_nature_colliders.py
# Auditoría de la colisión de la vegetación y las rocas contra los modelos que se ven (unityNature.js).
# Uso: con el servidor en marcha (npm start), `python tools/audit_nature_colliders.py [url]` (requiere playwright).
# Por especie, sobre 40 ejemplares del mapa: corta el modelo a la altura del cuerpo y compara con la colisión.
#   cubierto        fracción de la huella del modelo dentro de la colisión (los troncos finos salen ~0.7 por el
#                   grosor del contorno rasterizado; lo que importa es que no baje)
#   paredInvisible  fracción de la colisión donde no hay modelo (debe ser ~0, salvo la guadua, que es una mata)
#   sinColision     ejemplares con huella y sin colisión propia
import asyncio, json, os, sys
from playwright.async_api import async_playwright
JS = r"""
(() => {
  const w = window.__cocoro.world; const map = w.mapData; const u = w.getUnityFoliage();
  const cols = map.colliders.allColliders;
  const CELL = 0.1; const res = {};
  const specs = { waxPalms:[0.6,1.9], cloudTrees:[0.6,1.9], jungleTrees:[0.6,1.9], junglePalms:[0.6,1.9], guadua:[0.6,1.9], plantains:[0.6,1.9], fallenLogs:[0.15,0.6], boulders:[0.3,1.2], riverCobbles:[0.2,1.0] };
  for (const [key, [b0, b1]] of Object.entries(specs)) {
    const g = u[key]?.geo || w.prototypes[key]; const list = map.props[key]; if (!g || !list) continue;
    const pos = g.attributes.position, idx = g.index; const ntri = (idx ? idx.count : pos.count) / 3;
    const yOff = key === 'boulders' || key === 'riverCobbles' ? -0.2 : -0.03;
    let fp = 0, cov = 0, colA = 0, colEmpty = 0, n = 0, sinCol = 0;
    for (const p of list.slice(0, 40)) {
      n++;
      const R = 7 * (p.scale || 1) + 2; const W = Math.ceil(2 * R / CELL); const x0 = p.x - R, z0 = p.z - R;
      const occ = new Uint8Array(W * W);
      const e = new THREE_.Euler(p.rotX || 0, p.rotY || 0, p.rotZ || 0); const q = new THREE_.Quaternion().setFromEuler(e);
      const s = p.scale || 1; const sv = new THREE_.Vector3(p.sx ?? s, p.sy ?? s, p.sz ?? s);
      const m = new THREE_.Matrix4().compose(new THREE_.Vector3(p.x, p.y + yOff, p.z), q, sv);
      const v = new THREE_.Vector3();
      const y0 = p.y + b0, y1 = p.y + b1;
      const mark = (x, z) => { const i = Math.floor((x - x0) / CELL), j = Math.floor((z - z0) / CELL); if (i >= 0 && j >= 0 && i < W && j < W) occ[j * W + i] = 1; };
      const clip = (poly, y, above) => { const o = []; for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; const ai = above ? a[1] >= y : a[1] <= y, bi = above ? b[1] >= y : b[1] <= y; if (ai) o.push(a); if (ai !== bi) { const t = (y - a[1]) / (b[1] - a[1]); o.push([a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]); } } return o; };
      for (let t = 0; t < ntri; t++) {
        let poly = [0, 1, 2].map((k) => { const vi = idx ? idx.getX(t * 3 + k) : t * 3 + k; v.fromBufferAttribute(pos, vi).applyMatrix4(m); return [v.x, v.y, v.z]; });
        poly = clip(poly, y0, true); if (poly.length < 2) continue; poly = clip(poly, y1, false); if (poly.length < 2) continue;
        for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; const nn = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / (CELL * 0.5))); for (let h = 0; h <= nn; h++) mark(a[0] + (b[0] - a[0]) * h / nn, a[2] + (b[2] - a[2]) * h / nn); }
      }
      const seen = new Uint8Array(W * W); const st = []; for (let i = 0; i < W; i++) st.push(i, (W - 1) * W + i, i * W, i * W + W - 1);
      while (st.length) { const c = st.pop(); if (seen[c] || occ[c]) continue; seen[c] = 1; const x = c % W, z = (c - x) / W; if (x > 0) st.push(c - 1); if (x < W - 1) st.push(c + 1); if (z > 0) st.push(c - W); if (z < W - 1) st.push(c + W); }
      for (let c = 0; c < W * W; c++) if (!occ[c] && !seen[c]) occ[c] = 1;
      // apertura 2 celdas (quita hojas finas)
      const er = new Uint8Array(W * W), op = new Uint8Array(W * W); const K = 2;
      for (let j = K; j < W - K; j++) for (let i = K; i < W - K; i++) { let ok = 1; for (let dj = -K; dj <= K && ok; dj++) for (let di = -K; di <= K; di++) if (!occ[(j + dj) * W + i + di]) { ok = 0; break; } er[j * W + i] = ok; }
      for (let j = K; j < W - K; j++) for (let i = K; i < W - K; i++) if (er[j * W + i]) for (let dj = -K; dj <= K; dj++) for (let di = -K; di <= K; di++) op[(j + dj) * W + i + di] = 1;
      const TAGS = { boulders: ['boulder'], riverCobbles: ['boulder'], fallenLogs: ['fallen_log'] };
      const tags = TAGS[key] || ['tree_trunk', 'palm_trunk'];
      const own = key === 'boulders' || key === 'riverCobbles' ? Math.max(sv.x, sv.z) * 0.7 : key === 'fallenLogs' ? 2.6 * s : 1.6 * s;
      const near = cols.filter((c) => c.enabled !== false && tags.includes(c.tag) && c.minY <= y1 && c.maxY >= y0 && (c.type === 'cylinder' ? Math.hypot(c.x - p.x, c.z - p.z) < own : Math.hypot((c.minX + c.maxX) / 2 - p.x, (c.minZ + c.maxZ) / 2 - p.z) < own));
      let fpi = 0; for (let c = 0; c < W * W; c++) fpi += op[c]; if (fpi > 0 && near.length === 0) sinCol++;
      for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
        const x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL;
        let inCol = false; for (const c of near) { if (c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) <= c.r : (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ)) { inCol = true; break; } }
        const f = op[j * W + i];
        if (f) { fp++; if (inCol) cov++; }
        if (inCol) { colA++; if (!occ[j * W + i]) colEmpty++; }
      }
    }
    res[key] = { n, cubierto: +(cov / Math.max(fp, 1)).toFixed(2), paredInvisible: +(colEmpty / Math.max(colA, 1)).toFixed(2), huellaM2: +(fp * CELL * CELL / n).toFixed(2), colM2: +(colA * CELL * CELL / n).toFixed(2), sinColision: sinCol, total: list.length };
  }
  return res;
})()
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width':800,'height':500})
        await pg.goto((sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3000') + '/?debug&calidad=bajo')
        await pg.wait_for_function('Boolean(window.__cocoro?.world?.mapData?.props && window.__cocoro.world.prototypes)', timeout=240000)
        await pg.wait_for_timeout(3000)
        r = await pg.evaluate('(() => { window.THREE_ = window.__cocoro.THREE; return ' + JS.strip() + '; })()')
        for k, v in r.items(): print(k, v)
        await b.close()
asyncio.run(main())
