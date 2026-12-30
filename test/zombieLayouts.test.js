// test/zombieLayouts.test.js
// Modo Zombie en los cinco mapas (ZOMBIE_LAYOUTS de shared/zombieMode.js): cada puesto, salida y barrera cae dentro del
// área, en tierra, en llano y sin nada encima; los muros siguen el suelo; y el sorteo de sitios de aparición tiene dónde
// caer en cada franja. Genera los mapas de verdad, así que tarda unos segundos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../shared/map/mapRegistry.js';
import { WATER_LEVEL } from '../shared/config.js';
import { ZOMBIE_LAYOUTS, ZOMBIE_MAP_IDS, ZOMBIE_WALL, zombieArea, zombieLayoutFor, zombieReachable, zombieSpawnSpots, zombieWalls, addZombieBarriers } from '../shared/zombieMode.js';

/** Radio (m) con que se mira si alguien cabe de pie, y el de un tablero (va pegado a lo que haya, sin chocar). */
const R = 0.7;
const R_BOARD = 0.45;

/** Altura del suelo donde se pisa: en el barco no es el terreno (está bajo los pisos). */
function groundAt(map, x, z) {
  return map.multiLevel && typeof map.getGroundHeightAt === 'function' ? map.getGroundHeightAt(x, z) : map.getTerrainHeightAt(x, z);
}

/** Lo que estorba a la altura del cuerpo en (x, z): la etiqueta de la primera caja o cilindro que choca, o null. */
function blockedBy(map, x, z, y, r = R) {
  for (const c of map.colliders.queryNear(x, z, r + 0.5)) {
    if (!c.enabled || c.maxY <= y + 0.35 || c.minY >= y + 1.9) continue;
    const hit = c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) < c.r + r : x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r;
    if (hit) return c.tag || 'caja';
  }
  return null;
}

/** Pendiente del terreno (m por m) alrededor del punto. */
function slopeAt(map, x, z) {
  const h = (dx, dz) => map.getTerrainHeightAt(x + dx, z + dz);
  return Math.max(Math.abs(h(1, 0) - h(-1, 0)), Math.abs(h(0, 1) - h(0, -1))) / 2;
}

/** Por qué no sirve el sitio, o null si sirve. */
function problem(map, area, x, z, { flat = true, r = R } = {}) {
  if (x < area.minX || x > area.maxX || z < area.minZ || z > area.maxZ) return 'fuera del área';
  const y = groundAt(map, x, z);
  if (y <= (map.waterLevel ?? WATER_LEVEL) + 0.3) return 'bajo el agua';
  if (flat && !map.multiLevel && slopeAt(map, x, z) > 0.35) return `en pendiente (${slopeAt(map, x, z).toFixed(2)})`;
  const tag = blockedBy(map, x, z, y, r);
  return tag ? `tapado por ${tag}` : null;
}

/** El sitio libre más cercano, para corregir una coordenada puesta a ojo. */
function nearestFree(map, area, x, z, r) {
  for (let d = 1; d <= 12; d++) {
    for (let a = 0; a < 16; a++) {
      const px = Math.round((x + Math.cos((a / 16) * Math.PI * 2) * d) * 2) / 2;
      const pz = Math.round((z + Math.sin((a / 16) * Math.PI * 2) * d) * 2) / 2;
      if (!problem(map, area, px, pz, { r })) return `${px}, ${pz}`;
    }
  }
  return 'ninguno a menos de 12 m';
}

const maps = new Map();
function mapFor(id, seed = 7) {
  const key = `${id}:${seed}`;
  if (!maps.has(key)) maps.set(key, generateMap(seed, id));
  return maps.get(key);
}

function spots(layout) {
  const out = [];
  for (const w of layout.wallWeapons) out.push([w.id, w, R_BOARD]);
  for (const p of layout.perkStations) out.push([p.id, p, R_BOARD]);
  out.push(['mysteryBox', layout.mysteryBox, R_BOARD], ['upgradeStation', layout.upgradeStation, R_BOARD], ['grenadeStation', layout.grenadeStation, R_BOARD], ['reviveStation', layout.reviveStation, R_BOARD]);
  layout.startSpots.forEach((s, i) => out.push([`start${i}`, s, R]));
  return out;
}

test('cada mapa de la sala tiene su distribución, y la de un mapa desconocido es la del Pueblo', () => {
  assert.deepEqual(Object.keys(ZOMBIE_LAYOUTS), [...ZOMBIE_MAP_IDS]);
  for (const id of ZOMBIE_MAP_IDS) assert.equal(ZOMBIE_LAYOUTS[id].mapId, id);
  assert.equal(zombieLayoutFor('malecon_sur'), ZOMBIE_LAYOUTS.pueblo_atomico);
  assert.equal(zombieLayoutFor(undefined), ZOMBIE_LAYOUTS.pueblo_atomico);
});

for (const id of ZOMBIE_MAP_IDS) {
  test(`${id}: puestos, salidas y barreras dentro del área, en tierra, en llano y libres`, () => {
    const layout = ZOMBIE_LAYOUTS[id];
    const map = mapFor(id);
    const area = zombieArea(map, layout);
    assert.ok(area, 'tiene área');
    assert.ok(layout.home.x > area.minX && layout.home.x < area.maxX && layout.home.z > area.minZ && layout.home.z < area.maxZ, 'home dentro del área');
    const errores = [];
    for (const [name, p, r] of spots(layout)) {
      const why = problem(map, area, p.x, p.z, { r });
      if (why) errores.push(`${name} (${p.x}, ${p.z}): ${why}; libre en ${nearestFree(map, area, p.x, p.z, r)}`);
    }
    assert.deepEqual(errores, [], errores.join('\n'));
    // Las salidas están en la franja de home, y cada barrera corta el área de verdad
    for (const s of layout.startSpots) assert.ok(zombieReachable(s.x, s.z, new Set(), layout), `salida (${s.x}, ${s.z}) fuera de la franja del centro`);
    for (const b of layout.barriers) {
      const [lo, hi] = b.axis === 'x' ? [area.minX, area.maxX] : [area.minZ, area.maxZ];
      assert.ok(b.at > lo && b.at < hi, `${b.id} fuera del área`);
    }
    // Cada franja tiene al menos un puesto para comprar: ninguna se abre por nada
    const strips = new Set();
    for (const [, p] of spots(layout)) strips.add(layout.barriers.map((b) => (b.axis === 'x' ? p.x : p.z) >= b.at).join(''));
    assert.ok(strips.size >= Math.min(3, layout.barriers.length), 'los puestos se reparten entre las franjas');
  });

  test(`${id}: los muros siguen el suelo y la cerca cierra el área`, () => {
    const layout = ZOMBIE_LAYOUTS[id];
    const map = mapFor(id);
    const area = zombieArea(map, layout);
    const walls = zombieWalls(map, layout);
    assert.equal(walls.length, layout.barriers.length + (layout.fence ? 1 : 0));
    for (const w of walls) {
      assert.ok(w.boxes.length > 0, w.id);
      for (const [x0, x1, y0, y1, z0, z1] of w.boxes) {
        assert.ok(x1 > x0 && z1 > z0 && y1 > y0, `${w.id}: caja vacía`);
        // Cada tramo tapa desde bajo el terreno hasta por encima de la cabeza, en los tres puntos de su eje que mide
        const alongZ = x1 - x0 < 1;
        for (const t of [0, 0.5, 1]) {
          const x = alongZ ? (x0 + x1) / 2 : x0 + (x1 - x0) * t;
          const z = alongZ ? z0 + (z1 - z0) * t : (z0 + z1) / 2;
          assert.ok(y0 <= map.getTerrainHeightAt(x, z) - 0.99, `${w.id}: tramo que no llega al suelo`);
          // Lo que se ve más la pared invisible de encima
          assert.ok(y1 >= groundAt(map, x, z) + ZOMBIE_WALL.barrierHeight + ZOMBIE_WALL.blockHeight - 0.01, `${w.id}: tramo bajo`);
        }
      }
    }
    if (layout.fence) {
      const cerca = walls.find((w) => w.id === 'cerca');
      assert.ok(cerca);
      // Cuatro lados: dos a lo largo de z en los bordes de x y dos a lo largo de x
      const minXs = cerca.boxes.filter((b) => b[1] < area.minX + 0.01).length;
      const maxXs = cerca.boxes.filter((b) => b[0] > area.maxX - 0.01).length;
      assert.ok(minXs > 0 && maxXs > 0);
    }
    const before = map.colliders.queryNear((area.minX + area.maxX) / 2, (area.minZ + area.maxZ) / 2, 2000).length;
    const added = addZombieBarriers(map, layout);
    assert.equal(added.size, walls.length);
    const total = [...added.values()].reduce((n, cols) => n + cols.length, 0);
    assert.ok(map.colliders.queryNear((area.minX + area.maxX) / 2, (area.minZ + area.maxZ) / 2, 2000).length >= before + total - 1);
    for (const cols of added.values()) for (const c of cols) c.enabled = false;
  });

  test(`${id}: hay dónde nacer en cada franja y en los bordes de reserva`, () => {
    const layout = ZOMBIE_LAYOUTS[id];
    const map = mapFor(id);
    const area = zombieArea(map, layout);
    const reserve = zombieSpawnSpots(area);
    const usable = reserve.filter((s) => !problem(map, area, s.x, s.z, { flat: false }));
    assert.ok(usable.length >= reserve.length * 0.3, `${usable.length} de ${reserve.length} sitios de reserva sirven`);
    // Franja por franja: una rejilla de 4 m con al menos un 20 % de sitios libres en llano
    const cuts = { x: [area.minX, ...layout.barriers.filter((b) => b.axis === 'x').map((b) => b.at), area.maxX].sort((a, b) => a - b), z: [area.minZ, ...layout.barriers.filter((b) => b.axis === 'z').map((b) => b.at), area.maxZ].sort((a, b) => a - b) };
    for (let i = 0; i + 1 < cuts.x.length; i++) {
      for (let j = 0; j + 1 < cuts.z.length; j++) {
        let n = 0;
        let ok = 0;
        for (let x = cuts.x[i] + 2; x < cuts.x[i + 1] - 1; x += 4) {
          for (let z = cuts.z[j] + 2; z < cuts.z[j + 1] - 1; z += 4) {
            n++;
            if (!problem(map, area, x, z)) ok++;
          }
        }
        assert.ok(ok >= n * 0.2, `franja x ${cuts.x[i]}..${cuts.x[i + 1]}, z ${cuts.z[j]}..${cuts.z[j + 1]}: ${ok} de ${n} sitios libres`);
      }
    }
  });
}
