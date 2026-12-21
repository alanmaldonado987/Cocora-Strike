// shared/physics/collisionProxy.js
// Proxy de colisión para el MOVIMIENTO a partir de una malla de triángulos (edificaciones GLB): la malla se
// voxeliza en columnas de `cell` metros, cada columna guarda los tramos verticales ocupados por su superficie y los
// tramos iguales de columnas vecinas se fusionan en cajas. El controlador del jugador (playerController.js) ya sabe
// chocar, deslizarse, subir escalones y apoyarse en cajas, así que las cajas del proxy no necesitan código nuevo de
// movimiento y cuestan lo mismo que cualquier otra caja del mapa.
//
// Las balas y la línea de visión usan la malla exacta con Rapier (rapierWorld.js); el proxy solo se usa para moverse
// (y como respaldo de raycasts si Rapier no está). Lo genera tools/build_collision_proxy.mjs y queda guardado en
// shared/map/eraCollisionProxy.data.js, así servidor y cliente usan exactamente las mismas cajas.
// @ts-check

/**
 * Voxeliza la superficie de una malla y la convierte en cajas en coordenadas de rejilla (enteros).
 * @param {{ positions: ArrayLike<number>, indices: ArrayLike<number> }} mesh espacio del modelo (metros)
 * @param {{ cell: number, yStep: number, gap: number }} opts celda horizontal (m), nivel vertical (m) y huecos
 *   verticales (en niveles) que se rellenan dentro de una columna
 * @returns {number[]} cajas planas [ix0, ix1, iy0, iy1, iz0, iz1, ...] (inclusivas, en celdas/niveles)
 */
export function buildCollisionProxy(mesh, { cell, yStep, gap }) {
  const P = mesh.positions;
  const I = mesh.indices;
  const OFF = 4096;
  /** @type {Map<number, Set<number>>} columna -> niveles ocupados */
  const cols = new Map();
  const spacing = Math.min(cell, yStep) * 0.6;
  const mark = (x, y, z) => {
    const key = (Math.floor(x / cell) + OFF) * 8192 + (Math.floor(z / cell) + OFF);
    let s = cols.get(key);
    if (!s) {
      s = new Set();
      cols.set(key, s);
    }
    s.add(Math.floor(y / yStep));
  };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3;
    const b = I[t + 1] * 3;
    const c = I[t + 2] * 3;
    const ax = P[a], ay = P[a + 1], az = P[a + 2];
    const ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az;
    const vx = P[c] - ax, vy = P[c + 1] - ay, vz = P[c + 2] - az;
    const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz));
    const n = Math.max(1, Math.ceil(longest / spacing));
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const s = i / n;
        const r = j / n;
        mark(ax + ux * s + vx * r, ay + uy * s + vy * r, az + uz * s + vz * r);
      }
    }
  }

  // Tramos verticales por columna (rellenando huecos de hasta `gap` niveles), agrupados por tramo
  /** @type {Map<number, number[]>} tramo (iy0, iy1) -> columnas */
  const byRun = new Map();
  for (const [key, set] of cols) {
    const levels = [...set].sort((p, q) => p - q);
    let start = levels[0];
    let prev = levels[0];
    const flush = (s, e) => {
      const k = (s + OFF) * 8192 + (e + OFF);
      let arr = byRun.get(k);
      if (!arr) {
        arr = [];
        byRun.set(k, arr);
      }
      arr.push(key);
    };
    for (let i = 1; i < levels.length; i++) {
      if (levels[i] - prev > gap + 1) {
        flush(start, prev);
        start = levels[i];
      }
      prev = levels[i];
    }
    flush(start, prev);
  }

  // Fusión de columnas con el mismo tramo: tiras en X por fila Z y luego tiras idénticas en filas Z consecutivas
  const out = [];
  const runKeys = [...byRun.keys()].sort((p, q) => p - q);
  for (const rk of runKeys) {
    const iy0 = Math.floor(rk / 8192) - OFF;
    const iy1 = (rk % 8192) - OFF;
    const cells = byRun.get(rk)
      .map((k) => [Math.floor(k / 8192) - OFF, (k % 8192) - OFF])
      .sort((p, q) => p[1] - q[1] || p[0] - q[0]);
    const strips = [];
    for (const [ix, iz] of cells) {
      const last = strips[strips.length - 1];
      if (last && last.iz === iz && last.x1 === ix - 1) last.x1 = ix;
      else strips.push({ iz, x0: ix, x1: ix });
    }
    /** @type {Map<string, {x0:number,x1:number,z0:number,z1:number}>} */
    const open = new Map();
    const boxes = [];
    for (const st of strips) {
      const k = st.x0 + ':' + st.x1;
      const o = open.get(k);
      if (o && o.z1 === st.iz - 1) o.z1 = st.iz;
      else {
        const nb = { x0: st.x0, x1: st.x1, z0: st.iz, z1: st.iz };
        open.set(k, nb);
        boxes.push(nb);
      }
    }
    for (const bx of boxes) out.push(bx.x0, bx.x1, iy0, iy1, bx.z0, bx.z1);
  }
  return out;
}

/**
 * Rectángulo XZ girado un número entero de cuartos de vuelta (rotY ≈ q·π/2; mismo sentido que rotation.y de three):
 * (x, z) -> (x cos + z sen, -x sen + z cos). Exacto (sin senos), para cajas alineadas a los ejes.
 * @returns {[number, number, number, number]} [minX, maxX, minZ, maxZ]
 */
export function quarterTurnRect(rotY, x0, x1, z0, z1) {
  const q = ((Math.round(rotY / (Math.PI / 2)) % 4) + 4) % 4;
  if (q === 0) return [x0, x1, z0, z1];
  if (q === 1) return [z0, z1, -x1, -x0];
  if (q === 2) return [-x1, -x0, -z1, -z0];
  return [-z1, -z0, x0, x1];
}

/**
 * Cajas del proxy en coordenadas del mundo para una edificación colocada en (x, y, z) con un giro de cuartos de
 * vuelta (rotY = q·π/2, mismo sentido que rotation.y de three y que el cuaternión de Rapier).
 * @param {{ cell: number, yStep: number }} grid
 * @param {ArrayLike<number>} boxes cajas planas de buildCollisionProxy
 * @param {{ x: number, y: number, z: number, rotY: number }} placement
 * @param {(minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number) => void} emit
 */
export function placeCollisionProxy(grid, boxes, placement, emit) {
  const { cell, yStep } = grid;
  for (let i = 0; i < boxes.length; i += 6) {
    const [minX, maxX, minZ, maxZ] = quarterTurnRect(
      placement.rotY, boxes[i] * cell, (boxes[i + 1] + 1) * cell, boxes[i + 4] * cell, (boxes[i + 5] + 1) * cell
    );
    emit(
      placement.x + minX,
      placement.x + maxX,
      placement.y + boxes[i + 2] * yStep,
      placement.y + (boxes[i + 3] + 1) * yStep,
      placement.z + minZ,
      placement.z + maxZ
    );
  }
}
