// Campo de pruebas: mapa plano (shared/map/flatMap.js), el modo en la sala (server/room/testField.js) y el saneado de
// sus comandos (shared/testField.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { generateCocoraMap } from '../shared/mapGen.js';
import { FLAT_TEST_MAP_SEED, GRID_SIZE, WATER_LEVEL, DEFAULT_MAP_SEED } from '../shared/config.js';
import {
  FLAT_GROUND_Y,
  FLOOR_HEIGHT,
  TEST_FIELD_ZONES,
  TEST_FIELD_FLOORS,
  TEST_FIELD_TERMINALS,
  TEST_FIELD_SPAWN,
  TEST_FIELD_PADS,
  vehicleBaySpot,
  testFieldLayout,
  testFieldZoneAt,
  findTestFieldZone,
  SHOWCASE_COUNT,
  HANGAR
} from '../shared/map/flatMap.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';
import { SHIELD_MAX } from '../shared/shield.js';
import { sanitizeTestFieldCmd } from '../shared/testField.js';
import { sanitizers } from '../server/validation.js';
import { C2S } from '../shared/protocol.js';
import { DUMMY_COUNT } from '../server/room/dummies.js';
import { ERA_STRUCTURE_MODELS } from '../shared/map/eraStructures.js';
import { CASAS_3D } from '../shared/map/casas3d.data.js';
import { EVENTOS_3D } from '../shared/map/eventos3d.data.js';

test('mapa plano: misma forma que el del Valle, suelo a 20 m, sin agua y con sus zonas', () => {
  const flat = generateCocoraMap(FLAT_TEST_MAP_SEED);
  const valley = generateCocoraMap(DEFAULT_MAP_SEED);
  assert.equal(flat.kind, 'flat');
  assert.equal(valley.kind, undefined); // el Valle no lleva kind: su huella (mapFingerprint) no cambia
  // Todas las claves del mapa del Valle están (los consumidores no necesitan ramas)
  for (const k of Object.keys(valley)) assert.ok(k in flat, `falta ${k}`);
  for (const k of Object.keys(valley.props)) assert.ok(Array.isArray(flat.props[k]), `falta props.${k}`);
  assert.equal(flat.heightGrid.length, (GRID_SIZE + 1) ** 2);
  assert.ok(FLAT_GROUND_Y > WATER_LEVEL + 1);
  for (const [x, z] of [[0, 0], [300, -300], [-310, 310], [55, 77]]) {
    assert.equal(flat.getTerrainHeightAt(x, z), FLAT_GROUND_Y);
    assert.equal(flat.isInWater(x, FLAT_GROUND_Y - 10, z), false);
  }
  assert.ok(flat.landmarks.length >= Object.keys(TEST_FIELD_ZONES).length, 'landmarks no vacío (los bots lo usan)');
  // Pasillo de estructuras: uno de cada modelo, menos las casas (van al barrio) y el decorado de eventos
  const hallKeys = Object.keys(ERA_STRUCTURE_MODELS).filter((k) => !(k in CASAS_3D) && !(k in EVENTOS_3D));
  assert.ok(hallKeys.length >= 5, 'pasillo de estructuras con modelos');
  for (const key of hallKeys) assert.ok(flat.eraStructures.some((e) => e.key === key), `pasillo de estructuras sin ${key}`);
  assert.ok(flat.destructibleHouses.length >= 5, 'barrio destructible');
  assert.ok(flat.doors.length > 0 && flat.windows.length > 0, 'las casas traen puertas y ventanas');
  assert.equal(flat.bridges.length, 0);
  assert.equal(flat.wildlifeSpawns.length, 0);
  assert.equal(testFieldLayout().pedestals.length, SHOWCASE_COUNT);
});

test('mapa plano: las cajas del circuito tienen colisión y su techo se pisa', () => {
  const flat = generateCocoraMap(FLAT_TEST_MAP_SEED);
  const tallest = testFieldLayout().boxes.find((b) => b.kind === 'vault' && b.maxY - b.minY === 3);
  const cx = (tallest.minX + tallest.maxX) / 2;
  const cz = (tallest.minZ + tallest.maxZ) / 2;
  const near = flat.colliders.queryNear(cx, cz, 0.5);
  assert.ok(near.some((c) => c.tag === 'test_field'), 'colisionador del circuito');
  assert.equal(flat.getFloorBelowY(cx, tallest.maxY + 0.5, cz), tallest.maxY, 'se puede estar de pie encima');
});

/** Colisionadores sólidos a la altura del cuerpo (r m alrededor de x, z). */
function blockers(map, x, z, r = 0.8) {
  return map.colliders.queryNear(x, z, r + 1).filter((c) => {
    if (c.enabled === false || c.minY > FLAT_GROUND_Y + 1.8 || c.maxY < FLAT_GROUND_Y + 0.3) return false;
    if (c.r) return Math.hypot(c.x - x, c.z - z) < c.r + r;
    return x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r;
  });
}

test('torre: cada piso es una sala cerrada; se llega por el ascensor a un sitio libre y dentro de su piso', () => {
  const flat = generateCocoraMap(FLAT_TEST_MAP_SEED);
  assert.deepEqual(TEST_FIELD_FLOORS, ['recepcion', 'tiro', 'obstaculos', 'arena', 'barrio', 'estructuras', 'vitrinas', 'pista']);
  for (const [key, zone] of Object.entries(TEST_FIELD_ZONES)) {
    const a = zone.arrive;
    assert.equal(blockers(flat, a.x, a.z).length, 0, `salida del ascensor libre en ${key}`);
    assert.equal(testFieldZoneAt(a.x, a.z), key, `la salida de ${key} está en su piso`);
    assert.equal(flat.getGroundHeightAt(a.x, a.z), FLAT_GROUND_Y, `${key}: el techo no cuenta como suelo`);
  }
  // Se aparece fuera, en la plaza, mirando a la entrada de la recepción
  assert.equal(testFieldZoneAt(TEST_FIELD_SPAWN.x, TEST_FIELD_SPAWN.z), 'entrada');
  assert.equal(TEST_FIELD_SPAWN.yaw, Math.PI);
  // Las salas no se tocan y tienen muros (y techo, salvo la arena y el hangar)
  const halls = TEST_FIELD_FLOORS.map((k) => [k, TEST_FIELD_ZONES[k].hall]);
  for (let i = 0; i < halls.length; i++) {
    for (let j = i + 1; j < halls.length; j++) {
      const [ka, a] = halls[i];
      const [kb, b] = halls[j];
      const apart = a.maxX + 3 < b.minX || b.maxX + 3 < a.minX || a.maxZ + 3 < b.minZ || b.maxZ + 3 < a.minZ;
      assert.ok(apart, `${ka} y ${kb} separados`);
    }
  }
  const boxes = testFieldLayout().boxes;
  for (const key of TEST_FIELD_FLOORS.slice(1)) {
    const h = TEST_FIELD_ZONES[key].hall;
    const walls = boxes.filter((b) => b.kind === 'hall_wall' && b.maxX >= h.minX - 1 && b.minX <= h.maxX + 1 && b.maxZ >= h.minZ - 1 && b.minZ <= h.maxZ + 1);
    assert.equal(walls.length, 4, `${key}: cuatro muros`);
    const roof = boxes.some((b) => b.kind === 'ceiling' && b.minX <= h.minX && b.maxX >= h.maxX && b.minZ <= h.minZ && b.maxZ >= h.maxZ && b.minY === FLAT_GROUND_Y + FLOOR_HEIGHT);
    assert.equal(roof, TEST_FIELD_ZONES[key].roof, `${key}: techo`);
  }
});

test('torre: las consolas y el ascensor de cada piso se alcanzan; lo de cada piso queda dentro de su sala', () => {
  const flat = generateCocoraMap(FLAT_TEST_MAP_SEED);
  for (const key of TEST_FIELD_FLOORS) {
    const mine = TEST_FIELD_TERMINALS.filter((t) => t.zone === key);
    const kinds = mine.map((t) => t.kind).sort();
    assert.deepEqual(kinds, key === 'pista' ? ['console', 'elevator', 'garage'] : ['console', 'elevator'], `${key}: ascensor y consola`);
    for (const t of mine) {
      assert.equal(testFieldZoneAt(t.x, t.z), key, `${t.id} dentro de su piso`);
      // Delante de la pantalla, a 1,3 m, se puede estar de pie
      const fx = t.x + Math.sin(t.yaw) * 1.3;
      const fz = t.z + Math.cos(t.yaw) * 1.3;
      assert.equal(blockers(flat, fx, fz, 0.35).length, 0, `delante de ${t.id} hay sitio`);
    }
  }
  for (const h of flat.destructibleHouses) assert.equal(testFieldZoneAt(h.x, h.z), 'barrio', `casa ${h.key} en el barrio`);
  const hall = TEST_FIELD_ZONES.barrio.hall;
  for (const c of flat.colliders.allColliders) {
    if (c.tag !== 'house_chunk') continue;
    assert.ok(c.minX >= hall.minX && c.maxX <= hall.maxX && c.minZ >= hall.minZ && c.maxZ <= hall.maxZ, 'trozos de casa dentro del barrio');
  }
  for (const s of flat.eraStructures) assert.equal(testFieldZoneAt(s.x, s.z), 'estructuras', `${s.key} en el pasillo`);
  for (const p of testFieldLayout().pedestals) assert.equal(testFieldZoneAt(p.x, p.z), 'vitrinas');
  Object.keys(VEHICLE_TYPES).forEach((type, i) => {
    const { x, z } = vehicleBaySpot(i);
    assert.equal(testFieldZoneAt(x, z), 'pista', `${type} en el hangar`);
    assert.equal(blockers(flat, x, z, 3).length, 0, `${type}: sitio libre`);
  });
  // Los sitios donde sale lo que se pide desde las consolas: dentro de su piso y libres
  for (const [name, pad] of Object.entries(TEST_FIELD_PADS)) {
    const zone = pad.zone;
    for (let i = 0; i < pad.count; i++) {
      const x = pad.x + pad.dx * i;
      const z = pad.z + pad.dz * i;
      assert.equal(testFieldZoneAt(x, z), zone, `${name}[${i}] en ${zone}`);
      assert.equal(blockers(flat, x, z, 1).length, 0, `${name}[${i}] libre`);
    }
  }
});

test('hangar: circuito dentro de la sala; plazas y slalom dentro del óvalo; zonas del garaje cerca del ascensor', () => {
  const { cx, cz, half, r, w } = HANGAR.track;
  const hall = TEST_FIELD_ZONES.pista.hall;
  // Óvalo completo (con los pianos) dentro de la sala
  assert.ok(cx - half - r - w / 2 - 1.2 > hall.minX && cx + half + r + w / 2 + 1.2 < hall.maxX);
  assert.ok(cz - r - w / 2 - 1.2 > hall.minZ && cz + r + w / 2 + 1.2 < hall.maxZ);
  /** Distancia de (x, z) a la línea central del óvalo. */
  const toTrack = (x, z) => {
    const dx = Math.max(Math.abs(x - cx) - half, 0);
    return Math.abs(Math.hypot(dx, z - cz) - r);
  };
  const bayHalf = Math.hypot(HANGAR.bay.w, HANGAR.bay.d) / 2;
  Object.keys(VEHICLE_TYPES).forEach((type, i) => {
    const { x, z } = vehicleBaySpot(i);
    assert.ok(toTrack(x, z) > w / 2 + bayHalf, `plaza de ${type} fuera del asfalto`);
    assert.ok(Math.hypot(Math.max(Math.abs(x - cx) - half, 0), z - cz) < r, `plaza de ${type} dentro del óvalo`);
  });
  const arrive = TEST_FIELD_ZONES.pista.arrive;
  for (const name of ['terrestre', 'helipuerto']) {
    const pad = TEST_FIELD_PADS[name];
    for (let i = 0; i < pad.count; i++) {
      const x = pad.x + pad.dx * i;
      const z = pad.z + pad.dz * i;
      assert.ok(Math.hypot(x - arrive.x, z - arrive.z) < 65, `${name}[${i}] cerca del ascensor`);
      assert.ok(toTrack(x, z) > w / 2 + 6, `${name}[${i}] fuera del circuito`);
    }
  }
  const g = HANGAR.ground;
  assert.ok(g.x + g.w / 2 < HANGAR.helipads[0].x - HANGAR.helipadR, 'la zona terrestre no pisa el helipuerto');
});

test('torre: nombres de los pisos para tp', () => {
  assert.equal(findTestFieldZone('arena'), 'arena');
  assert.equal(findTestFieldZone('3'), 'arena');
  assert.equal(findTestFieldZone('0'), 'recepcion');
  assert.equal(findTestFieldZone('PB'), 'recepcion');
  assert.equal(findTestFieldZone('base'), 'entrada');
  assert.equal(findTestFieldZone('hangar'), 'pista');
  assert.equal(findTestFieldZone('99'), null);
  assert.equal(findTestFieldZone('luna'), null);
  assert.equal(findTestFieldZone('constructor'), null);
});

test('mapa plano: no cambia el mapa del Valle (misma semilla, mismo mapa)', () => {
  const a = generateCocoraMap(DEFAULT_MAP_SEED);
  const b = generateCocoraMap(DEFAULT_MAP_SEED);
  assert.equal(a.eraStructures.length, b.eraStructures.length);
  assert.equal(a.colliders.allColliders.length, b.colliders.allColliders.length);
  assert.equal(a.getTerrainHeightAt(56, 4), b.getTerrainHeightAt(56, 4));
});

function fieldRoom({ humans = 1 } = {}) {
  const events = [];
  const replies = [];
  const io = {
    emit(ev, d) {
      events.push([ev, d]);
      if (ev === S2C.TEST_FIELD_REPLY) replies.push(d);
    },
    to() {
      return io;
    }
  };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  for (let i = 1; i <= humans; i++) r.addHumanPlayer({ id: `h${i}`, emit() {} }, `Jugador${i}`);
  r.hostId = 'h1';
  r.startGame({ testField: true });
  const cmd = (cmd, args = [], at) => {
    replies.length = 0;
    const clean = sanitizeTestFieldCmd({ cmd, args, at });
    assert.ok(clean, `comando ${cmd} válido`);
    r.handleTestFieldCmd('h1', clean);
    return replies.at(-1);
  };
  return { r, events, me: r.players.get('h1'), cmd };
}

test('campo: solo el anfitrión a solas; aparece en el suelo, fuera de la torre, sin avión y con el arsenal', () => {
  const two = fieldRoom({ humans: 2 });
  assert.notEqual(two.r.testField, true, 'con dos personas no se abre');
  assert.equal(two.r.phase, 'lobby');

  const { r, me, events } = fieldRoom();
  assert.equal(r.testField, true);
  assert.equal(r.phase, 'playing');
  assert.equal(r.seed, FLAT_TEST_MAP_SEED);
  assert.equal(r.map.kind, 'flat');
  assert.equal(r.plane, null);
  assert.equal(me.state, 'ground');
  assert.equal(me.y, FLAT_GROUND_Y);
  assert.ok(Math.hypot(me.x - TEST_FIELD_SPAWN.x, me.z - TEST_FIELD_SPAWN.z) < 1, 'en la plaza');
  assert.equal(me.yaw, TEST_FIELD_SPAWN.yaw, 'mirando a la entrada');
  assert.equal(me.weapons.sniper.unlocked, true, 'arsenal completo');
  for (const v of r.vehicles.values()) assert.equal(testFieldZoneAt(v.x, v.z), 'pista', 'los vehículos, en el hangar');
  for (const d of [...r.players.values()].filter((p) => p.isDummy)) assert.equal(testFieldZoneAt(d.x, d.z), 'tiro', 'muñecos en el polígono');
  assert.equal(r.vehicles.size, 12, 'un vehículo de cada tipo');
  assert.equal([...r.players.values()].filter((p) => p.isDummy).length, DUMMY_COUNT, 'muñecos en el polígono');
  const started = events.find(([ev]) => ev === S2C.GAME_STARTED)?.[1];
  assert.equal(started.testField, true);
  assert.equal(started.seed, FLAT_TEST_MAP_SEED);
});

test('campo: caer no termina la partida y se reaparece en el ascensor del piso (o en la plaza) con todo', () => {
  const { r, me, events } = fieldRoom();
  me.x = 120;
  me.z = 40;
  r.damagePlayer(me, 999, null, 'storm');
  assert.equal(me.alive, false);
  assert.equal(r.phase, 'playing', 'no termina');
  assert.equal(events.filter(([ev, d]) => ev === S2C.LOOT_SPAWNED && d.items.some((i) => i.type === 'crate')).length, 0, 'sin caja de muerte');
  const t0 = Date.now();
  r.updateTestField(t0);
  r.updateTestField(t0 + 3500);
  assert.equal(me.alive, true);
  assert.equal(me.state, 'ground');
  assert.ok(Math.hypot(me.x - TEST_FIELD_SPAWN.x, me.z - TEST_FIELD_SPAWN.z) < 1, 'fuera de la torre: a la plaza');
  assert.equal(me.weapons.sniper.unlocked, true);
  assert.ok(events.some(([ev]) => ev === S2C.TEST_FIELD_RESPAWN));

  // Dentro de un piso: a la salida de su ascensor
  const arena = TEST_FIELD_ZONES.arena;
  me.x = arena.x + 10;
  me.z = arena.z - 10;
  r.damagePlayer(me, 999, null, 'storm');
  r.updateTestField(t0 + 10000);
  r.updateTestField(t0 + 14000);
  assert.equal(me.alive, true);
  assert.ok(Math.hypot(me.x - arena.arrive.x, me.z - arena.arrive.z) < 1, 'en el ascensor de la arena');
  assert.match(events.filter(([ev]) => ev === S2C.TEST_FIELD_RESPAWN).at(-1)[1].place, /Arena/);
});

test('campo: dios, vida, dar y tp', () => {
  const { r, me, cmd } = fieldRoom();
  assert.match(cmd('dios', ['on']).text, /activado/);
  r.damagePlayer(me, 80, null, 'storm');
  assert.equal(me.hp, 100, 'en modo dios no hay daño');
  cmd('dios', ['off']);
  r.damagePlayer(me, 30, null, 'storm');
  assert.equal(me.hp, 70);
  cmd('vida', ['250']);
  assert.equal(me.hp, 250);
  assert.equal(me.maxHp, 250);
  cmd('dar', ['todo']);
  assert.equal(me.armor, 100);
  assert.equal(me.shield, SHIELD_MAX);
  assert.equal(me.droneItems.halcon, 1);
  assert.match(cmd('tp', ['obstaculos']).text, /Piso 2/);
  assert.equal(me.x, TEST_FIELD_ZONES.obstaculos.arrive.x);
  assert.equal(me.z, TEST_FIELD_ZONES.obstaculos.arrive.z);
  assert.equal(me.yaw, TEST_FIELD_ZONES.obstaculos.arrive.yaw, 'mirando hacia dentro de la sala');
  cmd('tp', ['3']);
  assert.equal(testFieldZoneAt(me.x, me.z), 'arena');
  cmd('tp', ['entrada']);
  assert.equal(testFieldZoneAt(me.x, me.z), 'entrada');
  cmd('tp', ['-100', '50']);
  assert.equal(me.x, -100);
  assert.equal(me.z, 50);
  assert.equal(cmd('tp', ['luna']).ok, false);
});

test('campo: aparecer vehículos, bots, animales, botín y explosiones; quitar los retira', () => {
  const { r, me, cmd, events } = fieldRoom();
  const at = { x: me.x + 20, y: FLAT_GROUND_Y, z: me.z };
  const vehicles = r.vehicles.size;
  assert.equal(cmd('vehiculo', ['hummer'], at).ok, true);
  assert.equal(r.vehicles.size, vehicles + 1);
  assert.equal(cmd('vehiculo', ['ovni'], at).ok, false);
  // Garaje: rumbo dado en grados (180 = hacia -z)
  cmd('vehiculo', ['moto', '180'], at);
  assert.ok(Math.abs([...r.vehicles.values()].at(-1).heading - Math.PI) < 1e-6);

  cmd('bot', ['3', 'pasivo'], at);
  const bots = [...r.players.values()].filter((p) => p.isBot && !p.isDummy);
  assert.equal(bots.length, 3);
  for (const b of bots) {
    assert.equal(b.state, 'ground');
    assert.equal(b.alive, true);
    assert.equal(b.testPassive, true);
  }
  cmd('dificultad', ['dificil']);
  assert.equal(r.botDifficulty, 'hard');

  cmd('animal', ['bear'], at);
  cmd('animal', ['condor'], at);
  assert.equal(r.wildlife.size, 2);
  const condor = [...r.wildlife.values()].find((a) => a.species === 'condor');
  assert.ok(condor.y > FLAT_GROUND_Y + 20, 'el cóndor vuela');

  cmd('botin', ['sniper'], at);
  cmd('botin', ['throwable', 'v2:molotov'], at);
  cmd('caja', [], at);
  assert.equal(r.loot.size, 3);

  const explosions = events.filter(([ev]) => ev === S2C.EXPLOSION).length;
  cmd('explosion', ['rocket'], { x: me.x + 60, y: FLAT_GROUND_Y, z: me.z });
  assert.equal(events.filter(([ev]) => ev === S2C.EXPLOSION).length, explosions + 1);

  // Lejos del jugador no: aparece delante de él
  cmd('vehiculo', ['moto'], { x: me.x + 290, y: FLAT_GROUND_Y, z: me.z });
  const moto = [...r.vehicles.values()].at(-1);
  assert.ok(Math.hypot(moto.x - me.x, moto.z - me.z) < 30);

  assert.match(cmd('quitar', ['todo']).text, /vehículos/);
  assert.equal(r.vehicles.size, 0);
  assert.equal([...r.players.values()].filter((p) => p.isBot && !p.isDummy).length, 0);
  assert.equal(r.wildlife.size, 0);
  assert.equal(r.loot.size, 0);
  const cleared = events.filter(([ev]) => ev === S2C.TEST_FIELD_CLEARED).at(-1)[1];
  assert.ok(cleared.vehicles.length > 0 && cleared.loot.length === 3);
});

test('campo: tormenta on/off y reiniciar', () => {
  const { r, me, cmd } = fieldRoom();
  cmd('tormenta', ['on']);
  assert.equal(r.testFieldStorm, true);
  cmd('tormenta', ['off']);
  assert.equal(r.testFieldStorm, false);
  cmd('quitar', ['vehiculos']);
  cmd('reiniciar');
  assert.equal(r.testField, true);
  assert.equal(r.vehicles.size, 12);
  assert.equal(me.state, 'ground');
});

test('campo: fuera del campo o sin ser anfitrión no hace nada; salir vuelve a la sala del Valle', () => {
  const { r, me } = fieldRoom();
  const replies = [];
  r.io = { emit: (ev, d) => ev === S2C.TEST_FIELD_REPLY && replies.push(d), to: () => r.io };
  r.hostId = 'otro';
  r.handleTestFieldCmd('h1', { cmd: 'dios', args: ['on'] });
  assert.notEqual(me.godMode, true);
  assert.equal(replies.at(-1).ok, false);
  r.hostId = 'h1';
  r.handleForfeit('h1');
  assert.equal(r.phase, 'lobby');
  assert.equal(r.testField, false);
  assert.notEqual(r.nextSeed, FLAT_TEST_MAP_SEED);
  r.handleTestFieldCmd('h1', { cmd: 'dios', args: ['on'] });
  assert.notEqual(me.godMode, true);
});

test('saneado: solo comandos conocidos, palabras cortas y puntos finitos', () => {
  assert.deepEqual(sanitizeTestFieldCmd({ cmd: 'tp', args: ['-120', 40] }), { cmd: 'tp', args: ['-120', '40'] });
  assert.deepEqual(sanitizeTestFieldCmd({ cmd: 'vehiculo', args: ['HUMMER'], at: { x: 1, y: 20, z: 2 } }), {
    cmd: 'vehiculo',
    args: ['hummer'],
    at: { x: 1, y: 20, z: 2 }
  });
  assert.equal(sanitizeTestFieldCmd({ cmd: 'rm -rf', args: [] }), null);
  assert.equal(sanitizeTestFieldCmd({ cmd: 'dios', args: ['<script>'] }), null);
  assert.equal(sanitizeTestFieldCmd({ cmd: 'dios', args: ['a', 'b', 'c', 'd', 'e'] }), null);
  assert.equal(sanitizeTestFieldCmd({ cmd: 'caja', at: { x: NaN, y: 0, z: 0 } }), null);
  assert.equal(sanitizeTestFieldCmd({ cmd: 'caja', at: { x: 9999, y: 0, z: 0 } }), null);
  assert.equal(sanitizeTestFieldCmd(null), null);
  // Está conectado al saneado del servidor, y START_GAME deja pasar la bandera
  assert.equal(typeof sanitizers[C2S.TEST_FIELD_CMD], 'function');
  assert.equal(sanitizers[C2S.START_GAME]({ testField: true }).testField, true);
  assert.equal(sanitizers[C2S.START_GAME]({ testField: 'si' }).testField, false);
});
