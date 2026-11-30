// Modelos 3D/armasMelee/delaunay.js (copiado desde tools/delaunay.js por tools/port_weapon_models.mjs)
// Triangulación de Delaunay (Bowyer-Watson) con la misma interfaz mínima que el paquete "delaunator", que es lo
// único que usa el generador de hojas: `new Delaunator(coords).triangles` (índices de vértices de 3 en 3).
// Se ejecuta una sola vez por arma al crear su geometría (cientos de puntos), así que O(n²) es suficiente.

export default class Delaunator {
  /** @param {ArrayLike<number>} coords [x0, y0, x1, y1, ...] */
  constructor(coords) {
    const n = coords.length >> 1;
    const px = new Float64Array(n + 3);
    const py = new Float64Array(n + 3);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      px[i] = coords[2 * i];
      py[i] = coords[2 * i + 1];
      if (px[i] < minX) minX = px[i];
      if (py[i] < minY) minY = py[i];
      if (px[i] > maxX) maxX = px[i];
      if (py[i] > maxY) maxY = py[i];
    }
    // Supertriángulo que contiene todos los puntos
    const d = Math.max(maxX - minX, maxY - minY) || 1;
    const mx = (minX + maxX) / 2;
    const my = (minY + maxY) / 2;
    px[n] = mx - 20 * d; py[n] = my - d;
    px[n + 1] = mx; py[n + 1] = my + 20 * d;
    px[n + 2] = mx + 20 * d; py[n + 2] = my - d;

    // Triángulos con su circunferencia circunscrita precalculada
    let tris = [makeTri(n, n + 1, n + 2, px, py)];
    for (let i = 0; i < n; i++) {
      const x = px[i];
      const y = py[i];
      const edges = new Map();
      const keep = [];
      for (const t of tris) {
        const dx = x - t.cx;
        const dy = y - t.cy;
        if (dx * dx + dy * dy <= t.r2 * (1 + 1e-12)) {
          // Arista compartida por dos triángulos eliminados = interior del hueco: se descarta
          for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
            const key = a < b ? `${a},${b}` : `${b},${a}`;
            if (edges.has(key)) edges.delete(key);
            else edges.set(key, [a, b]);
          }
        } else {
          keep.push(t);
        }
      }
      for (const [a, b] of edges.values()) keep.push(makeTri(a, b, i, px, py));
      tris = keep;
    }

    const out = [];
    for (const t of tris) {
      if (t.a >= n || t.b >= n || t.c >= n) continue; // tocan el supertriángulo
      out.push(t.a, t.b, t.c);
    }
    this.triangles = Uint32Array.from(out);
    this.coords = coords;
  }
}

function makeTri(a, b, c, px, py) {
  // Orientación antihoraria (como delaunator) para que el llamador decida la cara visible por el área
  const ax = px[a], ay = py[a], bx = px[b], by = py[b], cx = px[c], cy = py[c];
  if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0) [b, c] = [c, b];
  const Bx = px[b] - px[a], By = py[b] - py[a], Cx = px[c] - px[a], Cy = py[c] - py[a];
  const D = 2 * (Bx * Cy - By * Cx) || 1e-12;
  const ux = (Cy * (Bx * Bx + By * By) - By * (Cx * Cx + Cy * Cy)) / D;
  const uy = (Bx * (Cx * Cx + Cy * Cy) - Cx * (Bx * Bx + By * By)) / D;
  return { a, b, c, cx: px[a] + ux, cy: py[a] + uy, r2: ux * ux + uy * uy };
}
