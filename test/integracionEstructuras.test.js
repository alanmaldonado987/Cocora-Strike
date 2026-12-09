// Explosivos de la rama de primera persona contra lo de main: fincas y puentes destructibles y drones.
// - El C4 pegado a un fragmento de finca o a un tramo de puente que cae baja al piso de abajo (como el de un vehículo
//   destruido) y sigue esperando el detonador (server/room/placedExplosives.js dropUnsupportedCharges).
// - Un misil de espoleta con seguro (ARMING_CONFIG) que alcanza un dron antes de armarse es un tiro fallido: no daña.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { initPhysicsEngine, attachPhysicsWorld, ARMING_CONFIG, DEFAULT_MAP_SEED } from '../shared/mapData.js';
import { bridgeSectionCuts } from '../shared/map/bridges.js';
import { DRONE_TYPES } from '../shared/drones.js';

const C4 = 'v2:bomba-mochila';

before(async () => {
  await initPhysicsEngine({ loadAsset: (rel) => fs.readFile(path.join('client/assets/models', rel)) });
});

function room() {
  const events = [];
  const io = { emit: (ev, data) => events.push({ ev, data }), to: () => ({ emit() {} }) };
  const r = new GameRoom(io);
  r.addHumanPlayer({ id: 'p1', emit() {} }, 'Uno');
  // Mapa fijo: la partida elige una semilla al azar entre 900 y los muros, puentes y fincas cambian con ella
  r.nextSeed = DEFAULT_MAP_SEED;
  r.startGame({ autoFillBots: false, botCount: 0 });
  clearInterval(r.tickInterval);
  attachPhysicsWorld(r.map);
  r.resetBridges();
  return { r, events, p: r.players.get('p1') };
}

/** C4 del jugador pegado a la primera superficie del rayo (from, dir). */
function stickC4(r, p, from, dir, maxDist = 6) {
  const hit = r.stickRay(from, dir, maxDist);
  assert.ok(hit, 'hay superficie donde pegarlo');
  const pr = r.spawnProjectile(C4, p, hit.x, hit.y, hit.z, 0, 0, 0, Date.now());
  r.stickCharge(pr, hit, hit.n, null, Date.now());
  return pr;
}

test('C4 pegado al tablero de un puente: si cae el tramo (onda que no lo alcanza), baja al piso de abajo', () => {
  const { r, p } = room();
  const br = r.map.bridges[1]; // puente_madera_v2: el tablero tiene malla en todo el ancho
  const cuts = bridgeSectionCuts(br.x, br.sectionLen);
  const x = (cuts[1] + cuts[2]) / 2;
  const pr = stickC4(r, p, { x, y: br.deckY + 3, z: br.z }, { x: 0, y: -1, z: 0 });
  assert.ok(Math.abs(pr.y - br.deckY) < 1.2, 'pegado al tablero');
  const y0 = pr.y;
  // Una onda grande al costado del tramo: lo tumba, pero el C4 queda fuera del radio de la reacción en cadena (0,6 r)
  const cfg = { kind: 'frag', radius: 16, damage: 260 };
  const bz = br.z + br.widthHalf + 10;
  for (let i = 0; i < 4 && !br.broken[1]; i++) r.applyBlast(x, br.deckY, bz, cfg, null, Date.now());
  assert.equal(br.broken[1], true, 'el tramo cayó');
  assert.ok(r.projectiles.has(pr.id), 'la carga sigue (no estalló en cadena)');
  assert.equal(pr.fuseAt, Infinity, 'sigue esperando el detonador');
  assert.ok(pr.y < y0 - 1.5, `bajó al piso de abajo (${(pr.y - y0).toFixed(2)} m)`);
  assert.deepEqual([pr.nx, pr.ny, pr.nz], [0, 1, 0]);
});

test('C4 pegado a un muro de finca: al romperse ese fragmento cae al suelo; en otro muro entero no se mueve', () => {
  const { r, p } = room();
  // Muro exterior de una finca: caja delgada en X, alta, con terreno al lado de +X
  // (se busca un muro con la cara de fuera despejada; la búsqueda sirve también con otras semillas)
  const walls = r.map.colliders.allColliders.filter(
    (c) => c.tag === 'house_chunk' && c.maxZ - c.minZ > 1 && c.maxX - c.minX < 0.6 && c.maxY - c.minY > 1.5 && c.minY < r.map.getTerrainHeightAt(c.maxX + 1, (c.minZ + c.maxZ) / 2) + 1
  );
  let wall = null;
  let pr = null;
  for (const c of walls) {
    const zc = (c.minZ + c.maxZ) / 2;
    // Por encima del suelo de fuera: el muro baja más que el terreno en cuesta, y a 1,2 m de su base la carga podía
    // quedar enterrada (al caer "subía" al terreno: semillas 202703 y 202744)
    const ground = r.map.getTerrainHeightAt(c.maxX + 0.05, zc);
    const yc = Math.min(c.maxY - 0.3, Math.max(c.minY + 1.2, ground + 0.6));
    if (yc < ground + 0.4 || r.map.getFloorBelowY(c.maxX + 0.05, yc + 0.1, zc) > yc - 0.3) continue;
    const hit = r.stickRay({ x: c.maxX + 1.5, y: yc, z: zc }, { x: -1, y: 0, z: 0 }, 3);
    if (!hit || Math.abs(hit.x - c.maxX) > 0.05 || hit.n.x < 0.9) continue;
    wall = c;
    pr = stickC4(r, p, { x: c.maxX + 1.5, y: yc, z: zc }, { x: -1, y: 0, z: 0 });
    break;
  }
  assert.ok(wall && pr, `muro con la cara de fuera despejada (${walls.length} candidatos)`);
  const h = r.map.destructibleHouses.find((x) => x.id === wall.meta.house);
  // Sin romper nada: no se mueve
  const x0 = pr.x;
  r.dropUnsupportedCharges();
  assert.equal(pr.nx > 0.9 && pr.x === x0, true, 'sigue pegada');
  const y0 = pr.y;
  const gone = r.breakHouseCells(h, [wall.meta.cell], pr.x, pr.y, pr.z);
  assert.ok(gone.some((b) => b.min && b === h.cells.get(wall.meta.cell)), 'devuelve el fragmento que cayó');
  // Solo se miran las cargas junto a lo que cayó: con la lista vacía, con algo lejano o tras una onda lejana que no
  // tumba nada, la carga no se revisa (aunque su muro ya no esté)
  r.dropUnsupportedCharges([]);
  r.dropUnsupportedCharges([{ min: [pr.x + 30, pr.y - 1, pr.z - 1], max: [pr.x + 32, pr.y + 1, pr.z + 1] }]);
  r.applyBlast(pr.x + 400, pr.y, pr.z + 400, { kind: 'frag', radius: 3, damage: 50 }, null, Date.now());
  assert.ok(pr.nx > 0.9 && pr.x === x0 && pr.y === y0, 'sin revisar');
  r.dropUnsupportedCharges(gone);
  assert.ok(r.projectiles.has(pr.id));
  assert.deepEqual([pr.nx, pr.ny, pr.nz], [0, 1, 0], 'quedó en el suelo');
  assert.ok(pr.y < y0, 'bajó');
  assert.ok(Math.abs(pr.y - r.map.getFloorBelowY(pr.x, pr.y + 0.5, pr.z)) < 0.1, 'sobre el piso');
});

test('Javelin que alcanza un dron antes de armar la espoleta: tiro fallido, el dron no pierde vida', () => {
  const { r, events, p } = room();
  const now = Date.now();
  const drone = { id: 'drone_t', type: 'atlas', owner: 'otro', x: p.x + 3, y: p.y + 4, z: p.z, vx: 0, vy: 0, vz: 0, hp: DRONE_TYPES.atlas.hp };
  r.drones = new Map([[drone.id, drone]]);
  const pr = r.spawnProjectile('javelin', p, drone.x - 0.5, drone.y, drone.z, 10, 0, 0, now, 0);
  Object.assign(pr, { guided: true, guideStage: 'dive', lockId: drone.id, tx: drone.x, ty: drone.y, tz: drone.z, startX: pr.x, startZ: pr.z, apexY: pr.y });
  Object.assign(pr, { armM: ARMING_CONFIG.javelin.armM, armX: pr.x, armY: pr.y, armZ: pr.z });
  r.updateExplosives(1 / 60, now);
  assert.equal(r.projectiles.has(pr.id), false, 'el misil se quitó');
  assert.equal(drone.hp, DRONE_TYPES.atlas.hp, 'sin daño');
  assert.ok(events.some((e) => e.ev === S2C.EXPLOSION && e.data.id === pr.id && e.data.kind === 'dud'), 'golpe seco');
  // Ya armado (lejos del punto de salida) sí lo derriba
  const pr2 = r.spawnProjectile('javelin', p, drone.x - 0.5, drone.y, drone.z, 10, 0, 0, now, 0);
  Object.assign(pr2, { guided: true, guideStage: 'dive', lockId: drone.id, tx: drone.x, ty: drone.y, tz: drone.z, startX: pr2.x, startZ: pr2.z, apexY: pr2.y });
  Object.assign(pr2, { armM: ARMING_CONFIG.javelin.armM, armX: pr2.x - 30, armY: pr2.y, armZ: pr2.z });
  r.updateExplosives(1 / 60, now);
  assert.equal(r.drones.has(drone.id), false, 'derribado');
});

test('mortero contra una finca: fallido (sin armar) no la toca; armado le arranca fragmentos como las demás explosiones', () => {
  const { r, p } = room();
  const h = r.map.destructibleHouses.find((x) => x.cells.size > 0);
  const cell = [...h.cells.values()][0];
  const at = { x: (cell.min[0] + cell.max[0]) / 2, y: cell.min[1] + 0.5, z: (cell.min[2] + cell.max[2]) / 2 };
  const hpSum = () => [...h.cells.values()].reduce((s, c) => s + c.hp, 0);
  const hp0 = hpSum();
  const dud = r.spawnProjectile('mortar', p, at.x, at.y, at.z, 0, 0, 0, Date.now());
  Object.assign(dud, { armM: ARMING_CONFIG.mortar.armM, armX: at.x, armY: at.y + 1, armZ: at.z });
  r.impactDetonate(dud, Date.now());
  assert.equal(hpSum(), hp0, 'el fallido no daña la casa');
  const live = r.spawnProjectile('mortar', p, at.x, at.y, at.z, 0, 0, 0, Date.now());
  Object.assign(live, { armM: ARMING_CONFIG.mortar.armM, armX: at.x, armY: at.y + 40, armZ: at.z });
  r.impactDetonate(live, Date.now());
  assert.ok(hpSum() < hp0, 'armado sí');
  assert.ok(cell.destroyed, 'el fragmento del impacto cae');
});

test('C4 pegado a una puerta: al abrirla cae al piso; en una puerta cerrada no se mueve', () => {
  const { r, p } = room();
  let door = null;
  let pr = null;
  for (const d of r.map.doors || []) {
    const c = d.collider;
    if (!c || d.shutter || d.destroyed) continue;
    const thinX = c.maxX - c.minX < c.maxZ - c.minZ;
    const yc = c.minY + 1.1;
    if (yc > c.maxY - 0.2) continue;
    const cx = (c.minX + c.maxX) / 2;
    const cz = (c.minZ + c.maxZ) / 2;
    const from = thinX ? { x: c.maxX + 1.2, y: yc, z: cz } : { x: cx, y: yc, z: c.maxZ + 1.2 };
    const dir = thinX ? { x: -1, y: 0, z: 0 } : { x: 0, y: 0, z: -1 };
    const hit = r.stickRay(from, dir, 2);
    if (!hit) continue;
    if (thinX ? Math.abs(hit.x - c.maxX) > 0.05 : Math.abs(hit.z - c.maxZ) > 0.05) continue;
    const floor = r.map.getFloorBelowY(hit.x, hit.y - 0.3, hit.z);
    if (!Number.isFinite(floor) || floor > hit.y - 0.5) continue;
    door = d;
    pr = stickC4(r, p, from, dir, 2);
    break;
  }
  assert.ok(door && pr, 'puerta con una cara despejada');
  Object.assign(p, { x: door.x, y: door.y, z: door.z, state: 'ground', alive: true });
  const y0 = pr.y;
  // Una explosión lejana que tumba otra cosa no la mueve
  r.dropUnsupportedCharges([{ minX: door.x + 50, maxX: door.x + 51, minY: 0, maxY: 1, minZ: door.z, maxZ: door.z + 1 }]);
  assert.equal(pr.y, y0, 'sigue pegada a la puerta cerrada');
  r.handleInteractDoor('p1', door.id);
  assert.equal(door.isOpen, true, 'se abrió');
  assert.ok(r.projectiles.has(pr.id));
  assert.deepEqual([pr.nx, pr.ny, pr.nz], [0, 1, 0], 'quedó en el suelo');
  assert.ok(pr.y < y0, 'bajó');
});
