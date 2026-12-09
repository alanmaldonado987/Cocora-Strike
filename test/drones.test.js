// Drones del evento de Navidad (shared/drones.js, server/room/drones.js): Atlas X1 (se estrella contra casas y
// personajes), Halcón MQ-X (4 misiles + 2 GBU-12 + 2 BT-500, uno a la vez por persona), regalos del árbol y bono por baja.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { DRONE_TYPES, HALCON_WEAPONS } from '../shared/drones.js';
import { findOpenField } from './helpers/mapSpots.js';
import { DEFAULT_MAP_SEED } from '../shared/mapData.js';

function playing() {
  const events = [];
  const io = { emit: (ev, data) => events.push({ ev, data }), to: () => ({ emit: (ev, data) => events.push({ ev, data, private: true }) }) };
  const r = new GameRoom(io);
  // Mapa fijo: cada partida sortea semilla y en algunas una casa se interpone en el tiro del test
  r.nextSeed = DEFAULT_MAP_SEED;
  r.addHumanPlayer({ id: 'p1', emit() {} }, 'Uno');
  r.startGame({ autoFillBots: false, botCount: 0 });
  clearInterval(r.tickInterval);
  const p = r.players.get('p1');
  const spot = findOpenField(r.map, { len: 10, halfW: 5, near: { x: 100, z: -150 } });
  Object.assign(p, { x: spot.x, z: spot.z, y: r.map.getTerrainHeightAt(spot.x, spot.z), state: 'ground', alive: true, onGround: true });
  return { r, p, events };
}

function fly(r, d, steps, input) {
  for (let i = 0; i < steps && r.drones.has(d.id); i++) {
    r.handleDroneInput('p1', typeof input === 'function' ? input(d) : input);
    r.updateDrones(0.05, Date.now());
  }
}

test('drones: J despliega el Atlas guardado (se gasta) y entra a su cámara; otra vez J sale', () => {
  const { r, p } = playing();
  r.handleDroneUse('p1', 'atlas');
  assert.equal(r.drones.size, 0, 'sin dron guardado no hay nada que desplegar');
  r.grantDroneItem(p, 'atlas');
  r.handleDroneUse('p1', 'atlas');
  assert.equal(r.drones.size, 1);
  assert.equal(p.droneItems.atlas, 0);
  const d = [...r.drones.values()][0];
  assert.equal(p.droneControl, d.id);
  r.handleDroneUse('p1', 'atlas');
  assert.equal(p.droneControl, null, 'J sale de la cámara; el dron sigue en el aire');
  assert.equal(r.drones.size, 1);
});

test('drones: el Atlas estrellado rápido contra un personaje lo daña y se pierde', () => {
  const { r, p } = playing();
  const t = r.createFreshParticipant('t1', 'Blanco');
  r.players.set('t1', t);
  Object.assign(t, { x: p.x, z: p.z + 9, y: r.map.getTerrainHeightAt(p.x, p.z + 9), state: 'ground', alive: true });
  r.grantDroneItem(p, 'atlas');
  p.yaw = 0;
  r.handleDroneUse('p1', 'atlas');
  const d = [...r.drones.values()][0];
  const hp0 = t.hp;
  // A la altura del pecho
  fly(r, d, 80, (dd) => ({ mx: 0, mz: 1, up: dd.y > t.y + 1.5 ? -0.5 : dd.y < t.y + 1.1 ? 0.5 : 0, yaw: 0, pitch: 0 }));
  assert.equal(r.drones.has(d.id), false, 'el dron explotó');
  assert.ok(t.hp < hp0 - 40, `el personaje recibió el golpe (${hp0} -> ${t.hp})`);
});

test('drones: el Atlas estrellado contra una casa la daña (la onda arranca fragmentos)', () => {
  const { r, p } = playing();
  const h = r.map.destructibleHouses[0];
  const cell = [...h.cells.values()][0];
  const cx = (cell.min[0] + cell.max[0]) / 2;
  const cy = (cell.min[1] + cell.max[1]) / 2;
  const cz = (cell.min[2] + cell.max[2]) / 2;
  r.grantDroneItem(p, 'atlas');
  r.handleDroneUse('p1', 'atlas');
  const d = [...r.drones.values()][0];
  // Justo frente a un fragmento de la casa, a toda velocidad hacia él
  Object.assign(d, { x: cx + 3, y: cy, z: cz, vx: -16, vy: 0, vz: 0 });
  const before = JSON.stringify([...h.cells.values()].map((c) => c.destroyed || c.hp));
  fly(r, d, 20, { mx: 0, mz: 1, up: 0, yaw: -Math.PI / 2, pitch: 0 });
  assert.equal(r.drones.has(d.id), false, 'explotó contra la casa');
  assert.notEqual(JSON.stringify([...h.cells.values()].map((c) => c.destroyed || c.hp)), before, 'la casa recibió daño');
});

test('drones: se derriba a tiros (balas contra su esfera) y se avisa', () => {
  const { r, p, events } = playing();
  r.grantDroneItem(p, 'atlas');
  r.handleDroneUse('p1', 'atlas');
  const d = [...r.drones.values()][0];
  const hit = r.rayHitsDrone({ x: d.x, y: d.y, z: d.z - 20 }, { x: 0, y: 0, z: 1 }, 50, 'otro');
  assert.ok(hit && hit.drone === d && Math.abs(hit.dist - (20 - DRONE_TYPES.atlas.radius)) < 0.01);
  assert.equal(r.rayHitsDrone({ x: d.x, y: d.y, z: d.z - 20 }, { x: 0, y: 0, z: 1 }, 50, 'p1'), null, 'su dueño no lo derriba');
  r.damageDrone(d, 200, 'otro');
  assert.equal(r.drones.size, 0);
  assert.ok(events.some((e) => e.ev === S2C.DRONE_DESTROYED && e.data.reason === 'shot'));
});

test('drones: el Halcón trae 4 misiles, 2 GBU-12 y 2 BT-500; gastadas todas se retira; uno a la vez', () => {
  const { r, p } = playing();
  r.grantDroneItem(p, 'halcon');
  r.handleDroneUse('p1', 'halcon');
  const d = [...r.drones.values()][0];
  assert.deepEqual(d.ammo, { missile: 4, gbu: 2, bt500: 2 });
  assert.ok(d.y - p.y > 60, 'vuela alto');
  // Otro Halcón no se puede activar mientras este siga en el aire (aunque encuentre otro)
  assert.equal(r.grantDroneItem(p, 'halcon'), true);
  r.handleDroneUse('p1', 'halcon'); // sale de la cámara
  r.handleDroneUse('p1', 'halcon'); // vuelve a entrar
  assert.equal([...r.drones.values()].filter((x) => x.type === 'halcon').length, 1);
  assert.equal(p.droneControl, d.id);
  let shots = 0;
  for (const w of ['missile', 'missile', 'missile', 'missile', 'missile', 'gbu', 'gbu', 'gbu', 'bt500', 'bt500', 'bt500']) {
    d.nextShotAt = 0;
    const before = r.projectiles.size;
    r.handleDroneFire('p1', { weapon: w, dir: { x: p.x - d.x, y: p.y - d.y, z: p.z - d.z } });
    if (r.projectiles.size > before) shots++;
  }
  assert.equal(shots, HALCON_WEAPONS.missile.count + HALCON_WEAPONS.gbu.count + HALCON_WEAPONS.bt500.count, 'límite de disparos');
  assert.ok(d.leavingAt > 0, 'sin armas se retira');
  assert.deepEqual(d.fired.length, 8, 'se esconden los 8 misiles y bombas del modelo');
});

test('drones: el misil del Halcón cae donde marca el láser', () => {
  const { r, p } = playing();
  r.grantDroneItem(p, 'halcon');
  r.handleDroneUse('p1', 'halcon');
  const d = [...r.drones.values()][0];
  const target = { x: p.x + 20, y: r.map.getTerrainHeightAt(p.x + 20, p.z), z: p.z };
  r.handleDroneFire('p1', { weapon: 'missile', dir: { x: target.x - d.x, y: target.y - d.y, z: target.z - d.z } });
  const boom = [];
  r.io = { emit: (ev, data) => ev === S2C.EXPLOSION && boom.push(data), to: () => ({ emit() {} }) };
  for (let i = 0; i < 200 && !boom.length; i++) r.updateExplosives(0.05, Date.now() + i * 50);
  assert.equal(boom.length, 1, 'explotó');
  assert.ok(Math.hypot(boom[0].x - target.x, boom[0].z - target.z) < 4, `a ${Math.hypot(boom[0].x - target.x, boom[0].z - target.z).toFixed(1)} m del láser`);
});

test('drones: cada baja da el Halcón (modo TEST) y los 3 regalos del árbol traen drones', () => {
  const { r, p, events } = playing();
  const v = r.createFreshParticipant('v1', 'Víctima');
  r.players.set('v1', v);
  Object.assign(v, { x: p.x + 3, z: p.z, y: p.y, state: 'ground', alive: true });
  r.damagePlayer(v, 999, p, 'rifle', false, { x: v.x, y: v.y + 1, z: v.z });
  assert.equal(p.droneItems.halcon, 1);
  assert.ok(events.some((e) => e.ev === S2C.DRONE_ITEMS && /BONO/.test(e.data.message || '')), 'mensaje del bono');
  const tree = [...r.loot.values()].filter((g) => g.treeGift);
  assert.equal(tree.length, 3);
  const T = r.map.christmasTree;
  assert.equal(tree.filter((g) => g.y - T.y > 80).length, 2, 'dos en la copa');
  assert.equal(tree.filter((g) => Math.abs(g.y - T.y - T.height / 2) < 3).length, 1, 'uno a media escalera');
  assert.deepEqual(tree.map((g) => g.contents[0].type).sort(), ['drone_atlas', 'drone_atlas', 'drone_halcon']);
});

test('drones: el Javelin fija un dron ajeno y lo derriba (el Atlas de un misil, el Halcón de dos)', async () => {
  const { WEAPONS } = await import('../shared/mapData.js');
  const { sanitizeLockTarget } = await import('../server/room/combat.js');
  const { r, p } = playing();
  const b = r.createFreshParticipant('p2', 'Dos');
  r.players.set('p2', b);
  Object.assign(b, { x: p.x, z: p.z + 40, y: r.map.getTerrainHeightAt(p.x, p.z + 40), state: 'ground', alive: true });
  const fire = (d) => {
    const eye = { x: p.x, y: p.y + 1.6, z: p.z };
    const len = Math.hypot(d.x - eye.x, d.y - eye.y, d.z - eye.z);
    const dir = { x: (d.x - eye.x) / len, y: (d.y - eye.y) / len, z: (d.z - eye.z) / len };
    r.launchHeavyProjectile(p, eye, dir, WEAPONS.javelin, Date.now(), { x: d.x, y: d.y, z: d.z, lockId: d.id });
    for (let i = 0; i < 400 && r.drones.has(d.id) && r.projectiles.size; i++) {
      r.updateDrones(0.05, Date.now());
      r.updateExplosives(0.05, Date.now());
    }
  };
  // Atlas en el aire
  r.grantDroneItem(b, 'atlas');
  r.handleDroneUse('p2', 'atlas');
  const atlas = [...r.drones.values()][0];
  atlas.y += 15;
  // El servidor acepta el dron como blanco fijado (y no uno propio)
  const lock = sanitizeLockTarget(r, p, { target: { x: atlas.x, y: atlas.y, z: atlas.z }, lockId: atlas.id }, WEAPONS.javelin);
  assert.equal(lock?.lockId, atlas.id);
  assert.equal(sanitizeLockTarget(r, b, { target: { x: atlas.x, y: atlas.y, z: atlas.z }, lockId: atlas.id }, WEAPONS.javelin)?.lockId ?? null, null);
  fire(atlas);
  assert.equal(r.drones.has(atlas.id), false, 'el Atlas cae de un misil');
  // Halcón en órbita
  r.grantDroneItem(b, 'halcon');
  r.handleDroneUse('p2', 'halcon');
  const halcon = [...r.drones.values()].find((d) => d.type === 'halcon');
  for (let i = 0; i < 5; i++) r.updateDrones(0.05, Date.now());
  fire(halcon);
  assert.ok(r.drones.has(halcon.id) && halcon.hp < DRONE_TYPES.halcon.hp * 0.5, `el primer misil lo deja tocado (${Math.round(halcon.hp)})`);
  fire(halcon);
  assert.equal(r.drones.has(halcon.id), false, 'el segundo lo derriba');
});

test('drones: la Claymore los trata como a los jugadores (cono delante y rebufo cerca), no con la onda entera', async () => {
  const { EXPLOSIVES } = await import('../shared/mapData.js');
  const { r, p } = playing();
  const cfg = EXPLOSIVES['glb:landmine'];
  const x = p.x;
  const y = p.y + 0.2;
  const z = p.z;
  const atlas = (id, dx, dz) => ({ id, type: 'atlas', owner: 'otro', x: x + dx, y: y + 0.5, z: z + dz, vx: 0, vy: 0, vz: 0, hp: DRONE_TYPES.atlas.hp });
  // Claymore mirando a +Z (yaw 0): uno delante a 2 m, uno detrás y otro a un lado a 4 m (fuera del rebufo de 1,5 m)
  const front = atlas('d_front', 0, 2);
  const back = atlas('d_back', 0, -4);
  const side = atlas('d_side', 4, 0);
  r.drones = new Map([front, back, side].map((d) => [d.id, d]));
  r.applyBlast(x, y, z, cfg, null, Date.now(), 0);
  assert.equal(r.drones.has(front.id), false, 'el de delante cae');
  assert.equal(back.hp, DRONE_TYPES.atlas.hp, 'el de detrás no recibe nada');
  assert.equal(side.hp, DRONE_TYPES.atlas.hp, 'el del lado no recibe nada');
  // La misma carga sin dirección (como antes) sí le llegaba al del lado
  r.applyBlast(x, y, z, cfg, null, Date.now());
  assert.ok(side.hp < DRONE_TYPES.atlas.hp, 'sin cono, la onda le llega');
  // Pegado a la Claymore por detrás: el rebufo
  const close = atlas('d_close', 0, -0.9);
  close.y = y;
  r.drones = new Map([[close.id, close]]);
  r.applyBlast(x, y, z, cfg, null, Date.now(), 0);
  assert.ok(close.hp < DRONE_TYPES.atlas.hp && r.drones.has(close.id), `el rebufo lo toca sin tumbarlo (${Math.round(close.hp)})`);
});
