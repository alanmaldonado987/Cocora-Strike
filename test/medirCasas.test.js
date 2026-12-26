// test/medirCasas.test.js
// La herramienta que mide las casas por dentro (tools/medir_casas.mjs): encuentra los cuartos, sus techos y puertas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../shared/map/mapRegistry.js';
import { DH_TYPES } from '../shared/map/destructibleHouses.js';
import { PLAYER_HEIGHT } from '../shared/config.js';
import { measureHouse, shortfalls, MINIMOS } from '../tools/medir_casas.mjs';

const map = generateMap(12345, 'cocora');
const byKey = new Map();
for (const h of map.destructibleHouses) if (!byKey.has(h.key)) byKey.set(h.key, measureHouse(map, h));

test('cada tipo de casa tiene un cuarto cerrado con techo donde cabe el jugador', () => {
  assert.equal(byKey.size, Object.keys(DH_TYPES).length, 'todos los tipos de casa están en el mapa');
  for (const [key, m] of byKey) {
    const closed = m.rooms.filter((r) => r.abierto < 0.2);
    assert.ok(closed.length >= 1, `${key}: sin cuarto cerrado`);
    for (const r of m.rooms) {
      assert.ok(r.techo >= PLAYER_HEIGHT && r.techo < 9, `${key}: techo ${r.techo}`);
      assert.ok(r.libre[0] <= r.muros[0] + 0.01, `${key}: el espacio sin muebles no pasa del cuarto`);
    }
    assert.ok(m.doors.length >= 1 && m.doors.every((d) => d.alto >= 2.4), `${key}: puertas de 2,5 m`);
  }
});

test('la choza es un solo cuarto y la finca grande tiene corredores abiertos', () => {
  const choza = byKey.get('choza_destructible');
  assert.equal(choza.rooms.length, 1);
  assert.ok(choza.rooms[0].area > 35 && choza.rooms[0].techo > MINIMOS.techo);
  const finca = byKey.get('finca_destructible');
  assert.ok(finca.rooms.filter((r) => r.abierto >= 0.2).length >= 2, 'corredores con baranda');
  assert.ok(finca.rooms[0].abierto < 0.2 && finca.rooms[0].area > 50, 'el salón es el espacio más grande');
});

test('avisa lo que queda corto', () => {
  const ok = { abierto: 0, muros: [5, 6], libre: [4, 4], techo: 3.5, area: 30 };
  assert.deepEqual(shortfalls({ rooms: [ok], doors: [{ ancho: 1.6 }], windows: [{ borde: 1 }] }), []);
  const falta = shortfalls({
    rooms: [{ ...ok, muros: [3, 4], libre: [2, 2], techo: 2.55 }, { ...ok, abierto: 0.6, libre: [2, 8] }],
    doors: [{ ancho: 1.2 }, { ancho: 2.4 }],
    windows: [{ borde: 1.6 }]
  });
  for (const word of ['muro a muro', 'entre muebles', 'techo', '1 de 2 puertas', 'corredores', 'ventanas']) {
    assert.ok(falta.some((t) => t.includes(word)), `${word}: ${falta.join('; ')}`);
  }
});

test('los muros de bloques o tablas no dejan rendijas por donde se vea el otro lado', async () => {
  const fs = await import('node:fs');
  const { readGlbTriangles, normalizeLikeCocoraTemplate, ensureGlbDecoder } = await import('../shared/physics/glbMesh.js');
  const { wallSlits } = await import('../tools/medir_casas.mjs');
  await ensureGlbDecoder();
  const count = (key, min) => {
    const bytes = fs.readFileSync(new URL(`../client/assets/models/structures/${key}.glb`, import.meta.url));
    return wallSlits(key, normalizeLikeCocoraTemplate(readGlbTriangles(bytes), DH_TYPES[key].size), 0.08, min).length;
  };
  // Las dos fincas de bloques sueltos (antes: 100 rendijas de 3 cm en la v2) quedan cerradas del todo, también las de
  // décimas de milímetro que deja la compresión cuando cada pieza se redondea por su cuenta
  for (const key of ['finca_destructible_v2', 'finca_destructible']) assert.equal(count(key, 0.00001), 0, key);
  // La choza de tablas tenía 117; le quedan las de las esquinas, donde la tabla no llega al poste
  assert.ok(count('choza_destructible', 0.002) <= 25, `choza: ${count('choza_destructible', 0.002)}`);
  for (const key of Object.keys(DH_TYPES)) assert.equal(count(key, 0.00001) - count(key, 0.002), 0, `${key}: rendijas de menos de 2 mm`);
});

test('finca modular v2: la escalera se sube caminando y en el altillo se camina de pie', async () => {
  const fs = await import('node:fs');
  const { readGlbTriangles, ensureGlbDecoder } = await import('../shared/physics/glbMesh.js');
  const { dhLocalToWorld } = await import('../shared/map/destructibleHouses.js');
  const { SIM_DT, PLAYER_STATE, createPlayerKinematicState, stepPlayer } = await import('../shared/mapData.js');
  await ensureGlbDecoder();
  const key = 'finca_modular_v2';
  const h = map.destructibleHouses.find((x) => x.key === key);
  const type = DH_TYPES[key];
  // La escalera del modelo horneado (ya viene en metros, con la base en y = 0 y centrado): sube a lo largo de z
  const stairs = readGlbTriangles(fs.readFileSync(new URL(`../client/assets/models/structures/${key}.glb`, import.meta.url)), (n) => n === 'core_stairs_main');
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < stairs.positions.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], stairs.positions[i]);
    hi[i % 3] = Math.max(hi[i % 3], stairs.positions[i]);
  }
  assert.ok(hi[2] - lo[2] > hi[0] - lo[0] && hi[1] - lo[1] > 3, 'la escalera corre a lo largo de z');
  const a = dhLocalToWorld(h, 0, 0, 0);
  const b = dhLocalToWorld(h, 0, 0, 1);
  const input = { moveX: b.x - a.x, moveZ: b.z - a.z, yaw: Math.atan2(b.x - a.x, b.z - a.z), pitch: 0, buttons: 0 };
  let loftY = Infinity;
  for (const off of [-0.3, 0, 0.3]) {
    // (se arranca en el descanso: entre el primer peldaño y el muro de atrás hay 75 cm)
    const start = dhLocalToWorld(h, (lo[0] + hi[0]) / 2 + off, 0, lo[2] - 0.35);
    const p = createPlayerKinematicState({ x: start.x, y: h.y + type.floorY + 0.05, z: start.z, onGround: true, state: PLAYER_STATE.GROUND });
    let top = -Infinity;
    for (let n = 0; n < 8 / SIM_DT; n++) {
      stepPlayer(p, input, SIM_DT, map);
      top = Math.max(top, p.y - h.y);
    }
    assert.ok(top > type.floorY + 3.2, `por la escalera (desvío ${off}) llega a ${top.toFixed(2)} m`);
    loftY = Math.min(loftY, top);
  }
  // Arriba: sitio para caminar de pie (measureHouse solo cuenta donde hay 1,8 m libres), con el techo sobre 2 m
  const loft = measureHouse(map, h, { floorY: loftY });
  const area = loft.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(area > 45, `altillo: ${area.toFixed(1)} m² para caminar de pie`);
  const big = loft.rooms[0];
  assert.ok(big.techo >= 2.0, `altillo: techo a ${big.techo} m`);
  // Sin tirantes cruzados a media pierna: el centro, el ala este y el puente son una sola zona (antes, cinco pedazos)
  assert.ok(big.area > 30, `altillo: la zona mayor mide ${big.area} m²`);
  // El puente se cruza de punta a punta sin treparse a nada (la baranda queda a 1,2 m: subir más de 0,5 m es treparla)
  const K = type.dims[0] / 13.6; // metros del juego por unidad del modelo a lo ancho (la casa mide 13,6 de alero a alero)
  for (const dir of [1, -1]) {
    const from = dhLocalToWorld(h, (dir > 0 ? -1.5 : 1.3) * K, 0, -0.45 * K);
    const e0 = dhLocalToWorld(h, 0, 0, 0);
    const e1 = dhLocalToWorld(h, dir, 0, 0);
    const go = { moveX: e1.x - e0.x, moveZ: e1.z - e0.z, yaw: Math.atan2(e1.x - e0.x, e1.z - e0.z), pitch: 0, buttons: 0 };
    const p = createPlayerKinematicState({ x: from.x, y: h.y + loftY + 0.05, z: from.z, onGround: true, state: PLAYER_STATE.GROUND });
    let top = -Infinity;
    for (let n = 0; n < 4 / SIM_DT; n++) {
      stepPlayer(p, go, SIM_DT, map);
      top = Math.max(top, p.y - h.y);
    }
    const moved = Math.hypot(p.x - from.x, p.z - from.z);
    assert.ok(moved > 3.5, `puente hacia ${dir > 0 ? 'el este' : 'el oeste'}: avanza ${moved.toFixed(1)} m`);
    assert.ok(top < loftY + 0.5, `puente: sube a ${top.toFixed(2)} m`);
  }
});
