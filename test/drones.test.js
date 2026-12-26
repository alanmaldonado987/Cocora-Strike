// Drones del evento de Navidad (shared/drones.js, server/room/drones.js): Atlas X1 (se estrella contra casas y
// personajes), Halcón MQ-X (4 misiles + 2 GBU-12 + 2 BT-500, uno a la vez por persona), regalos del árbol y bono por baja.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { DRONE_TYPES, HALCON_WEAPONS } from '../shared/drones.js';
import { findOpenField, findFincaWall } from './helpers/mapSpots.js';
import { DEFAULT_MAP_SEED } from '../shared/mapData.js';

// El Halcón empieza la órbita en un ángulo al azar y desde algunos un árbol corta el vuelo del misil: aquí, siempre el 0
function fixOrbit(r) {
  const spawn = r.spawnHalcon;
  r.spawnHalcon = function (pl) {
    const random = Math.random;
    Math.random = () => 0;
    try {
      return spawn.call(this, pl);
    } finally {
      Math.random = random;
    }
  };
}

function playing() {
  const events = [];
  const io = { emit: (ev, data) => events.push({ ev, data }), to: () => ({ emit: (ev, data) => events.push({ ev, data, private: true }) }) };
  const r = new GameRoom(io);
  fixOrbit(r);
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
  // Un muro liso de una casa (delgado en x, sin puertas ni ventanas cerca): el dron llega de frente a su centro. Con el
  // primer fragmento de la primera casa de la lista dependía de qué casa y con qué giro tocara
  const wall = findFincaWall(r.map, 'x');
  assert.ok(wall, 'un muro de casa');
  const h = r.map.destructibleHouses[wall.meta.house];
  const cx = wall.maxX;
  const cy = (wall.minY + wall.maxY) / 2;
  const cz = (wall.minZ + wall.maxZ) / 2;
  // Quien lo maneja, cerca de esa casa: el Atlas no se aleja más de maxRange de su dueño
  Object.assign(p, { x: cx + 12, z: cz, y: r.map.getTerrainHeightAt(cx + 12, cz) });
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
  assert.deepEqual(d.ammo, { missile: 4, gbu: 2, bt500: 2, gun: 500 });
  d.ammo.gun = 0; // (la torreta tiene su propia prueba: aquí, solo misiles y bombas)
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
    r.handleDroneFire('p1', { weapon: w });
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
  const target = { x: p.x + 20, y: r.map.getTerrainHeightAt(p.x + 20, p.z), z: p.z };
  // La mira es un punto del suelo (handleDroneInput); el disparo va a donde pega el láser hacia ese punto
  r.handleDroneInput('p1', { ax: target.x, az: target.z, lock: false });
  r.handleDroneFire('p1', { weapon: 'missile' });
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
  // Halcón en órbita (ángulo de salida fijo: con algunos ángulos al azar el segundo misil no lo alcanzaba)
  r.grantDroneItem(b, 'halcon');
  const rnd = Math.random;
  Math.random = () => 0.4;
  try {
    r.handleDroneUse('p2', 'halcon');
  } finally {
    Math.random = rnd;
  }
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

test('drones: en el Pueblo atómico y el Carguero las armas del Halcón cruzan el techo invisible y caen donde marca el láser', async () => {
  const { SCENARIO_MAP_IDS, raycastVoxels } = await import('../shared/mapData.js');
  const { WALL_H } = await import('../shared/map/scenarios/scenarioBase.js');
  for (const mapId of SCENARIO_MAP_IDS) {
    const io = { emit() {}, to: () => io };
    const r = new GameRoom(io);
    fixOrbit(r);
    r.addHumanPlayer({ id: 'p1', emit() {} }, 'Uno');
    r.configureBots({ mapId });
    r.startGame({ practice: true, botCount: 0, mapId });
    clearInterval(r.tickInterval);
    const p = r.players.get('p1');
    // El techo sigue frenando lo que sube desde dentro (granadas, cohetes): solo las armas del Halcón lo cruzan
    const up = raycastVoxels(r.map, { x: p.x, y: p.y + 30, z: p.z }, { x: 0, y: 1, z: 0 }, 200);
    assert.equal(up.collider?.tag, 'bounds', `${mapId}: el techo invisible sigue ahí`);
    r.grantDroneItem(p, 'halcon');
    r.handleDroneUse('p1', 'halcon');
    const d = [...r.drones.values()][0];
    assert.ok(d && d.y > p.y + WALL_H, `${mapId}: el Halcón orbita por encima del techo`);
    const b = r.map.playBounds;
    const target = { x: Math.max(b.minX + 3, Math.min(b.maxX - 3, p.x + 10)), z: Math.max(b.minZ + 3, Math.min(b.maxZ - 3, p.z + 10)) };
    target.y = r.map.getGroundHeightAt(target.x, target.z);
    r.handleDroneInput('p1', { ax: target.x, az: target.z, lock: false });
    r.handleDroneFire('p1', { weapon: 'missile' });
    const pr = [...r.projectiles.values()].find((x) => x.type === 'uav_missile');
    assert.ok(pr, `${mapId}: salió el misil`);
    assert.ok(pr.ty < p.y + WALL_H - 5, `${mapId}: el láser marcó el suelo (y ${pr.ty.toFixed(1)}), no el techo`);
    const boom = [];
    r.io = { emit: (ev, data) => ev === S2C.EXPLOSION && boom.push(data), to: () => ({ emit() {} }) };
    for (let i = 0; i < 300 && !boom.length; i++) r.updateExplosives(0.05, Date.now() + i * 50);
    assert.equal(boom.length, 1, `${mapId}: explotó`);
    assert.ok(boom[0].y < p.y + WALL_H - 5, `${mapId}: estalló abajo (y ${boom[0].y}), no contra el techo`);
    const off = Math.hypot(boom[0].x - target.x, boom[0].z - target.z);
    assert.ok(off < 8, `${mapId}: a ${off.toFixed(1)} m del láser`);
  }
});

test('drones: la mira del Halcón es un punto del suelo que la torreta sigue al orbitar; el clic derecho lo fija', () => {
  const { r, p } = playing();
  r.grantDroneItem(p, 'halcon');
  r.handleDroneUse('p1', 'halcon');
  const d = [...r.drones.values()][0];
  const target = { x: p.x + 20, z: p.z - 10 };
  r.handleDroneInput('p1', { ax: target.x, az: target.z, lock: false });
  assert.equal(d.lock, null);
  assert.ok(Math.abs(d.aimY - r.map.getTerrainHeightAt(target.x, target.z)) < 0.5, 'aimY es la altura del suelo bajo la mira');
  // Mientras el dron da la vuelta, la torreta sigue apuntando al mismo punto del suelo
  for (let i = 0; i < 40; i++) {
    r.updateDrones(0.1, Date.now());
    const want = Math.atan2(target.x - d.x, target.z - d.z);
    assert.ok(Math.abs(Math.atan2(Math.sin(d.aimYaw - want), Math.cos(d.aimYaw - want))) < 1e-6, 'la torreta mira la mira');
    assert.ok(d.aimPitch < -0.3, 'hacia abajo');
  }
  // Fijar: el punto se queda aunque la mira siga moviéndose; soltar lo quita
  r.handleDroneInput('p1', { ax: target.x, az: target.z, lock: true });
  assert.ok(d.lock && Math.hypot(d.lock.x - target.x, d.lock.z - target.z) < 3, 'fijado cerca de la mira');
  const fixed = { ...d.lock };
  r.handleDroneInput('p1', { ax: target.x + 50, az: target.z + 50, lock: true });
  assert.deepEqual(d.lock, fixed, 'el punto fijado no sigue a la mira');
  const ser = r.serializeDrones().find((e) => e.id === d.id);
  assert.deepEqual(ser.lock.slice(0, 3).map(Math.round), [fixed.x, fixed.y, fixed.z].map(Math.round), 'el punto fijado viaja en la instantánea');
  assert.equal(ser.lock[3], null, 'sin blanco al que seguir');
  // Y el disparo va al punto fijado, no a la mira
  r.handleDroneFire('p1', { weapon: 'missile' });
  const pr = [...r.projectiles.values()].find((x) => x.type === 'uav_missile');
  assert.ok(Math.hypot(pr.tx - fixed.x, pr.tz - fixed.z) < 0.01, 'el misil va al punto fijado');
  r.handleDroneInput('p1', { ax: target.x, az: target.z, lock: false });
  assert.equal(d.lock, null, 'soltado');
  // La mira no pasa del alcance del láser
  r.handleDroneInput('p1', { ax: d.x + 5000, az: d.z, lock: false });
  assert.ok(Math.hypot(d.aimX - d.x, d.aimZ - d.z) <= DRONE_TYPES.halcon.laserRange + 1e-6, 'acotada al alcance');
});

test('drones: en los mapas sin árbol de Navidad los tres regalos con drones van junto al botín, separados entre sí', async () => {
  const { SCENARIO_MAP_IDS } = await import('../shared/mapData.js');
  for (const mapId of SCENARIO_MAP_IDS) {
    const io = { emit() {}, to: () => io };
    const r = new GameRoom(io);
    r.addHumanPlayer({ id: 'p1', emit() {} }, 'Uno');
    r.configureBots({ mapId });
    r.startGame({ practice: true, botCount: 0, mapId });
    clearInterval(r.tickInterval);
    const gifts = [...r.loot.values()].filter((g) => g.droneGift);
    assert.deepEqual(gifts.map((g) => g.contents[0].type).sort(), ['drone_atlas', 'drone_atlas', 'drone_halcon'], `${mapId}: un Halcón y dos Atlas`);
    const b = r.map.playBounds;
    for (const g of gifts) assert.ok(g.x > b.minX && g.x < b.maxX && g.z > b.minZ && g.z < b.maxZ, `${mapId}: dentro del escenario`);
    for (let i = 0; i < gifts.length; i++) for (let j = i + 1; j < gifts.length; j++) {
      assert.ok(Math.hypot(gifts[i].x - gifts[j].x, gifts[i].z - gifts[j].z) >= 15, `${mapId}: separados`);
    }
    // Se abre y se recoge: el jugador queda con el dron guardado
    const p = r.players.get('p1');
    const halcon = gifts.find((g) => g.contents[0].type === 'drone_halcon');
    r.openGift(p, halcon);
    const item = [...r.loot.values()].find((l) => l.type === 'drone_halcon');
    assert.ok(item, `${mapId}: el mando del Halcón salió del regalo`);
    assert.equal(r.applyLootToPlayer(p, item, true) !== false && p.droneItems.halcon, 1, `${mapId}: se recoge`);
  }
});

test('drones: ráfaga (F): tres misiles en línea recta desde el punto fijado hacia la mira, uno tras otro', async () => {
  const { HALCON_SALVO } = await import('../server/room/drones.js');
  const { r, p } = playing();
  r.grantDroneItem(p, 'halcon');
  r.handleDroneUse('p1', 'halcon');
  const d = [...r.drones.values()][0];
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    // Sin punto fijado no hay ráfaga
    r.handleDroneInput('p1', { ax: p.x + 20, az: p.z, lock: false });
    r.handleDroneFire('p1', { weapon: 'missile', salvo: true, dx: 0, dz: 1 });
    assert.equal(r.projectiles.size, 0, 'hace falta fijar el punto');
    r.handleDroneInput('p1', { ax: p.x + 20, az: p.z, lock: true });
    const lock = { ...d.lock };
    r.handleDroneFire('p1', { weapon: 'missile', salvo: true, dx: 0, dz: 1 });
    assert.equal(r.projectiles.size, 1, 'el primero sale en el acto');
    assert.ok(d.salvo, 'la ráfaga sigue');
    r.handleDroneFire('p1', { weapon: 'missile' });
    assert.equal(r.projectiles.size, 1, 'mientras dura la ráfaga no se dispara otra cosa');
    for (let i = 0; i < 6; i++) {
      now += HALCON_SALVO.staggerMs;
      r.updateDrones(0.05, now);
    }
    const prs = [...r.projectiles.values()].filter((x) => x.type === 'uav_missile');
    assert.equal(prs.length, HALCON_SALVO.count, 'tres misiles');
    assert.equal(d.salvo, null, 'ráfaga terminada');
    assert.equal(d.ammo.missile, HALCON_WEAPONS.missile.count - HALCON_SALVO.count);
    // El primero cae en el punto fijado; los demás, donde pega el láser hacia su sitio de la línea (una ladera o una
    // casa en medio lo acercan un poco al dron)
    prs.forEach((pr, k) => {
      const off = Math.hypot(pr.tx - lock.x, pr.tz - (lock.z + HALCON_SALVO.gapM * k));
      assert.ok(off < (k === 0 ? 0.01 : 4), `impacto ${k} a ${off.toFixed(1)} m de su sitio en la línea`);
    });
    // Con las bombas, solo las que quedan (2)
    now += 10000;
    r.handleDroneFire('p1', { weapon: 'gbu', salvo: true, dx: 1, dz: 0 });
    for (let i = 0; i < 4; i++) {
      now += HALCON_SALVO.staggerMs;
      r.updateDrones(0.05, now);
    }
    assert.equal([...r.projectiles.values()].filter((x) => x.type === 'uav_gbu12').length, 2, 'las dos GBU');
    assert.equal(d.ammo.gbu, 0);
  } finally {
    Date.now = realNow;
  }
});

test('drones: el fijado se engancha a un enemigo cercano al láser, lo sigue y el misil lo persigue (como el Javelin)', () => {
  const { r, p } = playing();
  const t = r.createFreshParticipant('t1', 'Blanco');
  r.players.set('t1', t);
  Object.assign(t, { x: p.x + 20, z: p.z, y: r.map.getTerrainHeightAt(p.x + 20, p.z), state: 'ground', alive: true });
  r.grantDroneItem(p, 'halcon');
  r.handleDroneUse('p1', 'halcon');
  const d = [...r.drones.values()][0];
  // La mira a 3 m del enemigo: al fijar, se engancha a él
  r.handleDroneInput('p1', { ax: t.x + 3, az: t.z, lock: true });
  assert.equal(d.lock?.lockId, 't1', 'fijado al enemigo');
  assert.equal(d.lock.name, 'Blanco');
  // El enemigo se mueve: el punto fijado lo sigue
  t.x += 12;
  t.z -= 5;
  r.updateDrones(0.05, Date.now());
  assert.ok(Math.hypot(d.lock.x - t.x, d.lock.z - t.z) < 0.01, 'el fijado sigue al enemigo');
  const ser = r.serializeDrones().find((e) => e.id === d.id);
  assert.equal(ser.lock[3], 'Blanco', 'el nombre viaja en la instantánea');
  // El misil sale con el blanco fijado y lo persigue
  r.handleDroneFire('p1', { weapon: 'missile' });
  const pr = [...r.projectiles.values()].find((x) => x.type === 'uav_missile');
  assert.equal(pr.lockId, 't1');
  t.x += 15;
  const boom = [];
  r.io = { emit: (ev, data) => ev === S2C.EXPLOSION && boom.push(data), to: () => ({ emit() {} }) };
  for (let i = 0; i < 200 && !boom.length; i++) {
    r.updateDrones(0.05, Date.now() + i * 50);
    r.updateExplosives(0.05, Date.now() + i * 50);
  }
  assert.equal(boom.length, 1, 'explotó');
  assert.ok(Math.hypot(boom[0].x - t.x, boom[0].z - t.z) < 4, `alcanzó al enemigo que se movió (a ${Math.hypot(boom[0].x - t.x, boom[0].z - t.z).toFixed(1)} m)`);
  // Un aliado no se fija; sin nadie cerca, punto fijo del suelo
  r.handleDroneInput('p1', { ax: t.x, az: t.z, lock: false });
  t.team = 'A';
  p.team = 'A';
  r.handleDroneInput('p1', { ax: t.x, az: t.z, lock: true });
  assert.equal(d.lock.lockId, null, 'a un aliado no se le fija');
  // (según dónde estalle, el misil de antes lo deja vivo o no: aquí hace falta vivo)
  Object.assign(t, { alive: true, hp: 100, downed: false });
  // Si el blanco muere, el fijado se queda donde estaba
  p.team = t.team = null;
  r.handleDroneInput('p1', { ax: t.x, az: t.z, lock: false });
  r.handleDroneInput('p1', { ax: t.x, az: t.z, lock: true });
  assert.equal(d.lock.lockId, 't1');
  t.alive = false;
  r.updateDrones(0.05, Date.now());
  assert.equal(d.lock.lockId, null, 'muerto: el punto se queda fijo');
  assert.ok(d.lock, 'sigue fijado al último sitio');
});

test('drones: consola de Práctica «dron halcon» da el dron guardado; fuera de Práctica no', () => {
  const { r, p } = playing();
  assert.equal(r.handleDevGrantDrone('p1', 'halcon'), false, 'solo en práctica');
  r.practice = true;
  assert.equal(r.handleDevGrantDrone('p1', 'halcon'), true);
  assert.equal(p.droneItems.halcon, 1);
  assert.equal(r.handleDevGrantDrone('p1', 'halcon'), false, 'ya lo tenía');
  assert.equal(r.handleDevGrantDrone('p1', 'avion'), false);
  assert.equal(r.handleDevGrantDrone('p1', 'atlas'), true);
  assert.equal(p.droneItems.atlas, 1);
});

/** Ticks de 50 ms con el reloj falso, el disparador puesto (o no) y las balas avanzando. */
function holdTrigger(r, ticks, clock, input) {
  for (let i = 0; i < ticks; i++) {
    clock.now += 50;
    r.handleDroneInput('p1', input);
    r.updateDrones(0.05, clock.now);
    r.updateBullets(clock.now);
  }
}

test('drones: la torreta .50 dispara mientras se tiene el disparador, gasta de 500 en 500 y daña al fijado', () => {
  const { r, p, events } = playing();
  const t = r.createFreshParticipant('t1', 'Blanco');
  r.players.set('t1', t);
  Object.assign(t, { x: p.x + 20, z: p.z, y: r.map.getTerrainHeightAt(p.x + 20, p.z), state: 'ground', alive: true, hp: 100000, maxHp: 100000 });
  r.grantDroneItem(p, 'halcon');
  r.handleDroneUse('p1', 'halcon');
  const d = [...r.drones.values()][0];
  const shots = () => events.filter((e) => e.ev === S2C.SHOT_FIRED && e.data.droneId === d.id);
  const realNow = Date.now;
  const clock = { now: realNow() };
  Date.now = () => clock.now;
  try {
    // No sale por DRONE_FIRE: solo con el disparador del mando
    r.handleDroneFire('p1', { weapon: 'gun' });
    assert.equal(shots().length, 0);
    const aim = { ax: t.x, az: t.z, lock: true };
    holdTrigger(r, 40, clock, { ...aim, trigger: true });
    assert.ok(shots().length >= 19 && shots().length <= 21, `2 s a 10 balas/s (${shots().length})`);
    assert.equal(d.ammo.gun, HALCON_WEAPONS.gun.count - shots().length);
    assert.ok(t.hp < 100000 - 100, `el fijado recibe las balas (${100000 - t.hp} de daño)`);
    // Soltar la detiene
    const n = shots().length;
    holdTrigger(r, 10, clock, { ...aim, trigger: false });
    assert.equal(shots().length, n);
    // Sin mandos nuevos (se cayó la red) tampoco sigue disparando
    r.handleDroneInput('p1', { ...aim, trigger: true });
    clock.now += 2000;
    r.updateDrones(0.05, clock.now);
    assert.equal(shots().length, n);
    // Fuera de la cámara no dispara
    r.handleDroneInput('p1', { ...aim, trigger: true });
    p.droneControl = null;
    r.updateDrones(0.05, clock.now);
    assert.equal(shots().length, n);
    p.droneControl = d.id;
    // Con los misiles y bombas gastados sigue en el aire; al acabar las balas se retira
    Object.assign(d.ammo, { missile: 0, gbu: 0, bt500: 0, gun: 3 });
    holdTrigger(r, 2, clock, { ...aim, trigger: true });
    assert.equal(d.leavingAt, 0);
    holdTrigger(r, 10, clock, { ...aim, trigger: true });
    assert.equal(d.ammo.gun, 0);
    assert.equal(shots().length, n + 3);
    assert.ok(d.leavingAt > 0, 'sin balas se retira');
  } finally {
    Date.now = realNow;
  }
});

test('drones: la torreta atraviesa el techo invisible del Pueblo y el Carguero', async () => {
  const { SCENARIO_MAP_IDS } = await import('../shared/mapData.js');
  for (const mapId of SCENARIO_MAP_IDS) {
    const events = [];
    const io = { emit: (ev, data) => events.push({ ev, data }), to: () => ({ emit() {} }) };
    const r = new GameRoom(io);
    fixOrbit(r);
    r.addHumanPlayer({ id: 'p1', emit() {} }, 'Uno');
    r.configureBots({ mapId });
    r.startGame({ practice: true, botCount: 0, mapId });
    clearInterval(r.tickInterval);
    const p = r.players.get('p1');
    r.grantDroneItem(p, 'halcon');
    r.handleDroneUse('p1', 'halcon');
    const d = [...r.drones.values()][0];
    r.handleDroneInput('p1', { ax: p.x + 3, az: p.z, lock: false, trigger: true });
    r.updateDrones(0.05, Date.now());
    const shot = events.find((e) => e.ev === S2C.SHOT_FIRED && e.data.droneId === d.id);
    assert.ok(shot, `${mapId}: disparó`);
    for (let i = 1; i < 10; i++) r.updateBullets(Date.now() + i * 50);
    const impact = events.find((e) => e.ev === S2C.BULLET_IMPACT);
    const end = impact ? impact.data.point : shot.data.endPoint;
    assert.ok(end.y < p.y + 25, `${mapId}: la bala llega abajo (acaba a ${(end.y - p.y).toFixed(1)} m sobre los pies)`);
  }
});
