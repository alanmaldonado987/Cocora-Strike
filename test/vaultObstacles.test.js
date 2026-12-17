// Salto de obstáculos en el Gran Malecón (shared/physics/vault.js): barandas (mano apoyada), rejas y cercas altas
// (se trepan, más lento), carros (por encima del capó) y nada de atravesar muros altos ni techos de carro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, DEFAULT_MAP_SEED, findVaultableObstacle, VAULT_CLIMB_MAX, VAULT_DURATION } from '../shared/mapData.js';
import { stepPlayer, createPlayerKinematicState } from '../shared/physics/playerController.js';
import { SIM_DT, PLAYER_STATE, MOVE_MODE, PLAYER_INPUT_BUTTONS, isVaultMoveMode } from '../shared/config.js';
import { MALECON_VEHICLE_SPAWNS, VEHICLE_TYPES } from '../shared/vehicles.js';
import { GameRoom } from '../server/gameRoom.js';

const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
const center = (c) => (c.type === 'cylinder' ? [c.x, c.z] : [(c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2]);

/** Primer sitio (a 1 m del colisionador, mirándolo) desde el que se salta a tierra firme. */
function findStart(tag, kind) {
  const cols = map.colliders.allColliders.filter((c) => c.tag === tag && c.enabled !== false);
  for (let i = 0; i < cols.length; i += 7) {
    const c = cols[i];
    const [cx, cz] = center(c);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const x = cx + Math.sin(a) * 1.0;
      const z = cz + Math.cos(a) * 1.0;
      const y = map.getFloorBelowY(x, c.maxY + 0.3, z);
      if (c.maxY - y < 0.4 || y < map.waterLevel) continue;
      const yaw = Math.atan2(cx - x, cz - z);
      const v = findVaultableObstacle(map, x, y, z, yaw);
      if (v && v.kind === kind && v.endY > map.waterLevel && Math.abs(v.endY - y) < 0.3) return { c, x, y, z, yaw, v };
    }
  }
  return null;
}

/** Corre hacia delante y salta (W+Espacio); devuelve el estado al terminar y lo que pasó por el camino. */
function runVault(start, vehicles = null) {
  const s = createPlayerKinematicState({ x: start.x, y: start.y, z: start.z, yaw: start.yaw, onGround: true, state: PLAYER_STATE.GROUND });
  const fx = Math.sin(start.yaw);
  const fz = Math.cos(start.yaw);
  const opts = vehicles ? { vaultVehicles: vehicles } : {};
  const modes = new Set();
  let maxY = s.y;
  let vaultSteps = 0;
  for (let i = 0; i < 3 / SIM_DT; i++) {
    const buttons = i === 0 ? PLAYER_INPUT_BUTTONS.JUMP : 0;
    const moving = i === 0 || s.isVaulting;
    stepPlayer(s, { moveX: moving ? fx : 0, moveZ: moving ? fz : 0, yaw: start.yaw, pitch: 0, buttons }, SIM_DT, map, opts);
    if (s.isVaulting) vaultSteps++;
    modes.add(s.moveMode);
    maxY = Math.max(maxY, s.y);
    if (i > 2 && !s.isVaulting && vaultSteps > 0) break;
  }
  return { s, modes, maxY, vaultSec: vaultSteps * SIM_DT, along: (s.x - start.x) * fx + (s.z - start.z) * fz };
}

test('salto: la baranda del malecón se salta apoyando una mano (modo vault) y se cae del otro lado', () => {
  const start = findStart('railing', 'vault');
  assert.ok(start, 'hay un tramo de baranda saltable hacia tierra firme');
  const r = runVault(start);
  assert.ok(r.modes.has(MOVE_MODE.VAULT), `modo vault (${[...r.modes]})`);
  assert.equal(r.s.isVaulting, false, 'termina el salto');
  assert.ok(r.maxY > start.c.maxY, `pasa por encima de la baranda (${r.maxY.toFixed(2)} > ${start.c.maxY.toFixed(2)})`);
  assert.ok(r.along > 1.3, `queda del otro lado (${r.along.toFixed(2)} m)`);
  assert.ok(Math.abs(r.vaultSec - VAULT_DURATION.vault) < 0.05);
});

test('salto: hacia el río la baranda también se salta y se cae al agua a flote', () => {
  const cols = map.colliders.allColliders.filter((c) => c.tag === 'railing');
  let found = null;
  for (let i = 0; i < cols.length && !found; i += 5) {
    const [cx, cz] = center(cols[i]);
    for (let a = 0; a < Math.PI * 2 && !found; a += Math.PI / 8) {
      const x = cx + Math.sin(a);
      const z = cz + Math.cos(a);
      const y = map.getFloorBelowY(x, cols[i].maxY + 0.3, z);
      if (y < map.waterLevel) continue;
      const v = findVaultableObstacle(map, x, y, z, Math.atan2(cx - x, cz - z));
      if (v && v.endY < map.waterLevel) found = v;
    }
  }
  assert.ok(found, 'algún tramo da al agua');
  assert.ok(found.endY > map.waterLevel - 1.5, 'cae flotando, no al fondo del río');
});

test('salto: la reja o cerca alta se trepa (modo vault_climb, más lento) y se pasa por encima', () => {
  const start = findStart('tall_fence', 'climb');
  assert.ok(start, 'hay una reja alta trepable');
  assert.ok(start.c.maxY - start.y > 1.4, 'es alta (más que una baranda)');
  const r = runVault(start);
  assert.ok(r.modes.has(MOVE_MODE.VAULT_CLIMB), `modo vault_climb (${[...r.modes]})`);
  assert.ok(r.maxY > start.c.maxY, 'por encima de la reja, no a través');
  assert.ok(r.along > 1.3, `queda del otro lado (${r.along.toFixed(2)} m)`);
  assert.ok(r.vaultSec > VAULT_DURATION.vault * 1.8, `la trepada es más lenta (${r.vaultSec.toFixed(2)} s)`);
});

test('salto: los carros se pasan por encima del capó (modo vault_hood); el techo y uno en marcha, no', () => {
  let done = false;
  for (const sp of MALECON_VEHICLE_SPAWNS) {
    const t = VEHICLE_TYPES[sp.type];
    if (t.category !== 'car') continue;
    const y = map.getGroundHeightAt(sp.x, sp.z, map.getTerrainHeightAt(sp.x, sp.z) + 0.6);
    const veh = { id: 'car', type: sp.type, x: sp.x, y, z: sp.z, heading: sp.heading, vx: 0, vz: 0 };
    const h = veh.heading;
    const rx = Math.cos(h);
    const rz = -Math.sin(h);
    const at = (lz) => {
      const x = veh.x + Math.sin(h) * lz + rx * (t.width / 2 + 0.75);
      const z = veh.z + Math.cos(h) * lz + rz * (t.width / 2 + 0.75);
      return { x, y: map.getGroundHeightAt(x, z, y + 0.5), z, yaw: Math.atan2(-rx, -rz) };
    };
    const hood = at(1.3);
    const v = findVaultableObstacle(map, hood.x, hood.y, hood.z, hood.yaw, [veh]);
    if (!v || v.kind !== 'hood') continue;
    // Por el costado de la cabina (techo) no se salta; ni un carro que va andando
    const roof = at(0);
    const overRoof = findVaultableObstacle(map, roof.x, roof.y, roof.z, roof.yaw, [veh]);
    assert.ok(!overRoof || overRoof.kind !== 'hood', 'no por encima del techo');
    assert.equal(findVaultableObstacle(map, hood.x, hood.y, hood.z, hood.yaw, [{ ...veh, vx: 6 }])?.kind === 'hood', false, 'no uno en marcha');
    // Sin la lista de vehículos (el mapa no los conoce) no hay salto
    assert.ok(!findVaultableObstacle(map, hood.x, hood.y, hood.z, hood.yaw) || findVaultableObstacle(map, hood.x, hood.y, hood.z, hood.yaw).kind !== 'hood');
    const r = runVault(hood, [veh]);
    assert.ok(r.modes.has(MOVE_MODE.VAULT_HOOD), `modo vault_hood (${[...r.modes]})`);
    assert.ok(r.maxY > y + 0.9, 'por encima del capó');
    assert.ok(r.along > t.width + 0.6, `del otro lado del carro (${r.along.toFixed(2)} m)`);
    done = true;
    break;
  }
  assert.ok(done, 'algún carro del malecón se salta por el capó');
});

test('salto: el servidor (cola de entradas, choques con vehículos) hace el mismo salto que la predicción', () => {
  const io = { emit() {}, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.map = map;
  room.phase = 'playing';
  room.resetVehicles();
  const p = room.createFreshParticipant('p1', 'Saltador');
  room.players.set('p1', p);
  let seq = 1;
  /** Coloca al jugador, corre W+Espacio por la sala (3 pasos por tick) y devuelve dónde quedó y los modos vistos. */
  const serverRun = (start) => {
    Object.assign(p, { alive: true, state: PLAYER_STATE.GROUND, x: start.x, y: start.y, z: start.z, yaw: start.yaw, onGround: true, isVaulting: false, vx: 0, vy: 0, vz: 0 });
    p.inputQueue = [];
    const fx = Math.sin(start.yaw);
    const fz = Math.cos(start.yaw);
    const modes = new Set();
    for (let tick = 0; tick < 40; tick++) {
      const stepsIn = [];
      for (let i = 0; i < 3; i++) {
        stepsIn.push({ seq: seq++, moveX: tick < 1 || p.isVaulting ? fx : 0, moveZ: tick < 1 || p.isVaulting ? fz : 0, yaw: start.yaw, pitch: 0, buttons: tick === 0 && i === 0 ? PLAYER_INPUT_BUTTONS.JUMP : 0 });
      }
      room.handlePlayerInput('p1', { yaw: start.yaw, pitch: 0, steps: stepsIn });
      room.runQueuedInputSteps(p);
      room.vehicleCollisions();
      modes.add(p.moveMode);
    }
    return { modes, along: (p.x - start.x) * fx + (p.z - start.z) * fz };
  };
  const rail = findStart('railing', 'vault');
  const r1 = serverRun(rail);
  assert.ok(r1.modes.has(MOVE_MODE.VAULT) && r1.along > 1.3, `baranda en el servidor (${[...r1.modes]}, ${r1.along.toFixed(2)} m)`);
  const fence = findStart('tall_fence', 'climb');
  const r2 = serverRun(fence);
  assert.ok(r2.modes.has(MOVE_MODE.VAULT_CLIMB) && r2.along > 1.3, `reja en el servidor (${[...r2.modes]}, ${r2.along.toFixed(2)} m)`);
  // Un carro de la sala (asentado en el suelo, con su cabeceo y alabeo): por encima del capó, sin que el choque lo aparte
  let hoodDone = false;
  for (const veh of room.vehicles.values()) {
    const t = VEHICLE_TYPES[veh.type];
    if (t.category !== 'car') continue;
    const h = veh.heading;
    const rx = Math.cos(h);
    const rz = -Math.sin(h);
    const x = veh.x + Math.sin(h) * 1.3 + rx * (t.width / 2 + 0.75);
    const z = veh.z + Math.cos(h) * 1.3 + rz * (t.width / 2 + 0.75);
    const start = { x, y: map.getGroundHeightAt(x, z, veh.y + 0.5), z, yaw: Math.atan2(-rx, -rz) };
    const v = findVaultableObstacle(map, start.x, start.y, start.z, start.yaw, room.vehicles);
    if (!v || v.kind !== 'hood') continue;
    const r3 = serverRun(start);
    assert.ok(r3.modes.has(MOVE_MODE.VAULT_HOOD), `capó en el servidor (${[...r3.modes]})`);
    assert.ok(r3.along > t.width + 0.6, `del otro lado del carro (${r3.along.toFixed(2)} m)`);
    hoodDone = true;
    break;
  }
  assert.ok(hoodDone, 'algún carro de la sala se salta por el capó');
});

test('salto: los muros altos no se saltan ni se trepan', () => {
  const walls = map.colliders.allColliders.filter(
    (c) => c.type === 'box' && c.enabled !== false && c.maxY - c.minY > VAULT_CLIMB_MAX + 0.6 && c.minY < 0.5
  );
  let tried = 0;
  for (let i = 0; i < walls.length && tried < 300; i += 3) {
    const c = walls[i];
    const [cx, cz] = center(c);
    // A 0,6 m de su cara más cercana, mirándola
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = dx ? (dx > 0 ? c.maxX + 0.6 : c.minX - 0.6) : cx;
      const z = dz ? (dz > 0 ? c.maxZ + 0.6 : c.minZ - 0.6) : cz;
      const y = map.getFloorBelowY(x, c.minY + 0.6, z);
      if (c.maxY - y < VAULT_CLIMB_MAX + 0.3) continue;
      tried++;
      const v = findVaultableObstacle(map, x, y, z, Math.atan2(-dx, -dz));
      if (v) assert.ok(v.obstacleTopY - y <= VAULT_CLIMB_MAX, `muro de ${(c.maxY - y).toFixed(1)} m (${c.tag}) en ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  }
  assert.ok(tried > 50, `se probaron muros (${tried})`);
  assert.ok(isVaultMoveMode(MOVE_MODE.VAULT_CLIMB) && isVaultMoveMode(MOVE_MODE.VAULT_HOOD) && !isVaultMoveMode(MOVE_MODE.JUMP));
});
