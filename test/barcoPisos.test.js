// Barco del Carguero (shared/map/scenarios/ship.js): la cubierta, los dos pisos de abajo y la torre se recorren a pie con las
// mismas cajas que se ven, las puertas cierran el paso y se abren, y los bots saben bajar y subir.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { attachPhysicsWorld, createPlayerKinematicState, generateMap, initPhysicsEngine, PLAYER_STATE, stepPlayer } from '../shared/mapData.js';
import { CARGUERO_DECK_Y as DECK, CARGUERO_SEA_Y as SEA, SHIP_FLOORS } from '../shared/map/scenarios/carguero.js';
import { stepGrenade } from '../shared/grenade.js';

before(() => initPhysicsEngine({ loadAsset: (rel) => fs.readFile(new URL(`../client/assets/models/${rel}`, import.meta.url)) }));

const open = (map) => { for (const d of map.doors) { d.isOpen = true; d.collider.enabled = false; } return map; };
/** Camina por los puntos [x, z]; devuelve el estado final (falla si no llega a alguno). */
function walk(map, st, points) {
  for (const [x, z] of points) {
    let left = 1200;
    while (Math.hypot(x - st.x, z - st.z) > 0.25 && left-- > 0) {
      const yaw = Math.atan2(x - st.x, z - st.z);
      stepPlayer(st, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, pitch: 0, buttons: 0 }, 1 / 60, map, {});
    }
    assert.ok(left > 0, `no llegó a ${x},${z}: quedó en ${st.x.toFixed(2)},${(st.y - SEA).toFixed(2)},${st.z.toFixed(2)}`);
  }
  for (let i = 0; i < 30; i++) stepPlayer(st, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, 1 / 60, map, {});
  return st;
}
const at = (x, y, z) => createPlayerKinematicState({ x, y, z, yaw: 0, state: PLAYER_STATE.GROUND, onGround: true });
const level = (st, y, what) => assert.ok(Math.abs(st.y - (SEA + y)) < 0.1, `${what}: ${(st.y - SEA).toFixed(2)} en vez de ${y}`);

test('por la escotilla de proa se baja a los dos pisos y por dentro se llega a la sala de máquinas', () => {
  const map = open(generateMap(7, 'carguero'));
  const st = walk(map, at(0, DECK, -34), [[0, -41]]);
  level(st, SHIP_FLOORS.upper, 'piso de arriba');
  walk(map, st, [[-4, -41], [-4, -34.6], [-6, -34.6], [-6, -41]]);
  level(st, SHIP_FLOORS.lower, 'piso de abajo');
  walk(map, st, [[-4, -41], [-4, -36], [0, -33], [0, 42], [0, 45.5]]);
  level(st, SHIP_FLOORS.lower, 'sala de máquinas');
});

test('por la escotilla de popa se vuelve a subir a la cubierta', () => {
  const map = open(generateMap(7, 'carguero'));
  const st = walk(map, at(0, SEA + SHIP_FLOORS.upper, 42), [[0, 45.6], [1.6, 46], [1.6, 52.6], [0, 52.6], [0, 45]]);
  level(st, 8.6, 'cubierta');
});

test('de la cubierta al puente de mando por dentro de la torre', () => {
  const map = open(generateMap(7, 'carguero'));
  const st = walk(map, at(6, DECK, 50), [[6, 54]]);
  level(st, 8.6, 'primer piso');
  walk(map, st, [[0.5, 55], [0.5, 62], [6.6, 62.5], [6.6, 64.85], [0.6, 64.85]]);
  level(st, SHIP_FLOORS.l2, 'segundo piso');
  walk(map, st, [[-0.4, 64.85], [-6.4, 64.85]]);
  level(st, SHIP_FLOORS.l3, 'tercer piso');
});

test('una puerta cerrada no deja pasar; abierta, sí', () => {
  const map = generateMap(7, 'carguero');
  assert.equal(map.doors.length, 37);
  assert.equal(new Set(map.doors.map((d) => d.id)).size, 37);
  const door = map.doors.find((d) => Math.abs(d.y - DECK) < 0.1 && d.axis === 'z' && d.z === 52);
  const go = () => {
    const st = at(door.x, DECK, 50.5);
    for (let i = 0; i < 120; i++) stepPlayer(st, { moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 }, 1 / 60, map, {});
    return st.z;
  };
  assert.ok(go() < 52, 'la atravesó cerrada');
  door.collider.enabled = false;
  assert.ok(go() > 53, 'no pasó abierta');
});

test('la losa de la cubierta para las balas y las granadas; los pisos tienen techo', () => {
  const map = generateMap(7, 'carguero');
  attachPhysicsWorld(map);
  // (pasillo de través, sin contenedores)
  const down = map.physics.raycast(8, DECK + 1.5, 6, 0, -1, 0, 20);
  assert.ok(Math.abs(down.t - 1.5) < 0.01, `bala a ${down.t}`);
  const up = map.physics.raycast(8, SEA + 5.6, 6, 0, 1, 0, 20);
  assert.ok(up.t < 3.1, `techo a ${up.t}`);
  for (const [y, floor] of [[DECK, 8.6], [SEA + SHIP_FLOORS.upper, SHIP_FLOORS.upper], [SEA + SHIP_FLOORS.lower, SHIP_FLOORS.lower]]) {
    const g = { x: 0, y: y + 1.6, z: 8, vx: 0, vy: 2, vz: 5, resting: false };
    for (let i = 0; i < 900 && !g.resting; i++) stepGrenade(map, g);
    assert.ok(Math.abs(g.y - SEA - floor) < 0.4, `granada a ${(g.y - SEA).toFixed(2)} (piso ${floor})`);
  }
});

test('todo el botín está de pie en algún piso y hay en la cubierta, abajo y en la torre', () => {
  const map = generateMap(7, 'carguero');
  for (const l of map.lootSpawns) assert.ok(Math.abs(map.getFloorBelowY(l.x, l.y + 0.1, l.z) - l.y) < 0.06, `botín flotando en ${l.x},${(l.y - SEA).toFixed(2)},${l.z}`);
  const ys = map.lootSpawns.map((l) => l.y - SEA);
  for (const [a, b] of [[1.7, 1.9], [5.3, 5.5], [8.5, 8.9], [12, 12.2], [15.4, 15.6], [18.9, 19]]) assert.ok(ys.some((y) => y > a && y < b), `nada entre ${a} y ${b} m`);
});
