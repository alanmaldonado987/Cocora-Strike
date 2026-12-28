// Explosivos colocados (tarea 17): Claymore plantada con sensor de línea y daño dirigido; C4 que se pega y se detona con
// el detonador. Reglas del servidor (rust/cocora-sala/src/colocados.rs) y lógica pura (shared/placedExplosives.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXPLOSIVES } from '../shared/mapData.js';
import { WorldTickEncoder, WorldTickDecoder, KEYFRAME_TICKS } from '../shared/snapshotCodec.js';
import { plantSpot, sensorEnd, sensorCrossed, claymoreDamageFactor, plantedLimit, packPlaced, unpackPlaced, PRACTICE_PLANTED_CAP } from '../shared/placedExplosives.js';

const CLAYMORE = 'glb:landmine';
const C4 = 'v2:bomba-mochila';

// ------------------------------------------------------------------ lógica pura

test('colocados: plantSpot pone la Claymore ~1 m delante en suelo firme', () => {
  const probe = { floorAt: () => 0, water: () => false, clear: () => true };
  const s = plantSpot({ x: 0, y: 0, z: 0 }, Math.PI / 2, probe);
  assert.equal(s.fallback, false);
  assert.ok(s.x > 0.8 && s.x < 1.2 && Math.abs(s.z) < 1e-6, `delante en +X: ${s.x}, ${s.z}`);
});

test('colocados: plantSpot rechaza agua, barranco y pared y acaba a los pies', () => {
  const feet = { x: 0, y: 5, z: 0 };
  // Agua delante: a los pies
  let s = plantSpot(feet, 0, { floorAt: () => 5, water: (x, z) => z > 0.4, clear: () => true });
  assert.equal(s.fallback, true);
  assert.ok(s.z > 0 && s.z <= 0.4 && s.y === 5);
  // Barranco (el suelo cae 3 m a partir de 0.7 m): la más cercana que no cae
  s = plantSpot(feet, 0, { floorAt: (x, y, z) => (z > 0.7 ? 2 : 5), water: () => false, clear: () => true });
  assert.ok(s.fallback || s.dist < 0.7, `no debe quedar en el barranco (${s.dist})`);
  // Cuesta fuerte (rampa del 150 %): a los pies
  s = plantSpot(feet, 0, { floorAt: (x, y, z) => 5 + 1.5 * z, water: () => false, clear: () => true });
  assert.equal(s.fallback, true);
  // Pared en medio: a los pies
  s = plantSpot(feet, 0, { floorAt: () => 5, water: () => false, clear: () => false });
  assert.equal(s.fallback, true);
});

test('colocados: el sensor se cruza con el cuerpo barrido, no al lado ni por encima', () => {
  const s = sensorEnd({ x: 0, y: 0, z: 0, yaw: 0 }, 3.5, 0.3, { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 });
  assert.ok(Math.abs(s.bz - 3.6) < 1e-6 && Math.abs(s.ay - 0.3) < 1e-6);
  // Quieto sobre la línea
  assert.equal(sensorCrossed(s, 0.1, 2, 0.1, 2, 0, 1.8), true);
  // A 1.5 m al lado (la mina vieja de radio 1.6 sí explotaba)
  assert.equal(sensorCrossed(s, 1.5, 1, 1.5, 1.2, 0, 1.8), false);
  // Cruza de lado a lado entre dos ticks (de x=-0.8 a x=0.8): sí
  assert.equal(sensorCrossed(s, -0.8, 2, 0.8, 2, 0, 1.8), true);
  // Por delante del final de la línea: no
  assert.equal(sensorCrossed(s, -0.8, 4.4, 0.8, 4.4, 0, 1.8), false);
  // Muy por encima (en un balcón): no
  assert.equal(sensorCrossed(s, 0, 2, 0, 2, 2.5, 1.8), false);
});

test('colocados: en cuesta el sensor sigue la pendiente (inclinado), no se corta contra el suelo', () => {
  // Sube 0.5 m en 3.5 m: el final queda a 0.3 m sobre el suelo de allí
  const s = sensorEnd({ x: 0, y: 0, z: 0, yaw: 0, sensorSlope: 0.5 / 3.5 }, 3.5, 0.3, { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 });
  assert.ok(Math.abs(s.by - s.ay - 0.5) < 1e-6, 'sube 0.5 m');
  // Alguien que cruza al final, con los pies a 0.45 m (cuesta arriba): sí
  assert.equal(sensorCrossed(s, -0.8, 3.4, 0.8, 3.4, 0.45, 1.8), true);
  // Cerca del principio, con los pies a 0.6 m: la línea pasa por debajo de sus pies (0.34 m): no
  assert.equal(sensorCrossed(s, -0.8, 0.3, 0.8, 0.3, 0.6, 1.8), false);
});

test('colocados: el daño de la Claymore va al cono de delante y poco detrás', () => {
  const cfg = EXPLOSIVES[CLAYMORE];
  const yaw = 0; // mira a +Z
  const front = claymoreDamageFactor(cfg, yaw, 0, 3, 3);
  const edge = claymoreDamageFactor(cfg, yaw, Math.sin(0.45) * 3, Math.cos(0.45) * 3, 3); // 26° del eje
  const side = claymoreDamageFactor(cfg, yaw, 3, 0, 3);
  const back = claymoreDamageFactor(cfg, yaw, 0, -3, 3);
  const backNear = claymoreDamageFactor(cfg, yaw, 0, -1, 1);
  const far = claymoreDamageFactor(cfg, yaw, 0, cfg.radius + 0.5, cfg.radius + 0.5);
  assert.ok(front > 0.5, `delante ${front}`);
  assert.ok(edge > 0.5, `borde del cono ${edge}`);
  assert.equal(side, 0);
  assert.equal(back, 0);
  assert.ok(backNear > 0 && backNear < 0.4, `rebufo ${backNear}`);
  assert.equal(far, 0);
  // Daño máximo parecido al de antes (135)
  assert.ok(cfg.damage >= 120 && cfg.damage <= 150);
  assert.ok(cfg.radius >= 5 && cfg.radius <= 7 && cfg.coneDeg >= 50 && cfg.coneDeg <= 70);
});

test('colocados: límites por jugador y práctica', () => {
  assert.equal(plantedLimit(EXPLOSIVES[CLAYMORE], false), 2);
  assert.equal(plantedLimit(EXPLOSIVES[C4], false), 3);
  assert.equal(plantedLimit(EXPLOSIVES[C4], true), PRACTICE_PLANTED_CAP);
  assert.ok(!EXPLOSIVES[C4].fuseMs, 'el C4 no tiene mecha');
  assert.equal(EXPLOSIVES[C4].remote, true);
});

test('colocados: packPlaced / unpackPlaced ida y vuelta', () => {
  const pr = { id: 7, type: CLAYMORE, x: 1.234, y: 2.5, z: -3, nx: 0, ny: 1, nz: 0, yaw: 1.2345, mine: true, armedAt: 10, sensorLen: 3.456, owner: 'p1' };
  const u = unpackPlaced(packPlaced(pr, 20));
  assert.equal(u.id, 7);
  assert.equal(u.type, CLAYMORE);
  assert.equal(u.x, 1.23);
  assert.equal(u.armed, true);
  assert.equal(u.sensorLen, 3.46);
  assert.equal(u.owner, 'p1');
  assert.equal(u.vehicleId, null);
  const onVeh = unpackPlaced(packPlaced({ ...pr, mine: false, vehicleId: 'v1', lx: 0.5, ly: 1, lz: -1, lnx: 0, lny: 1, lnz: 0 }, 0));
  assert.equal(onVeh.vehicleId, 'v1');
  assert.equal(onVeh.x, 0);
  assert.equal(onVeh.lz, -1);
});

// ------------------------------------------------------------------ Claymore en la sala

// ------------------------------------------------------------------ C4

// ------------------------------------------------------------------ bots, red y códec

// ------------------------------------------------------------------ revisión (bucle 1)

test('códec: los colocados viajan solo al cambiar y en el fotograma clave; uno nuevo los recibe', () => {
  const enc = new WorldTickEncoder();
  const dec = new WorldTickDecoder();
  const base = { players: {}, wildlife: null, plane: null, storm: null, aliveCount: 0, projectiles: [] };
  const placed = [packPlaced({ id: 3, type: CLAYMORE, x: 1, y: 2, z: 3, yaw: 0.5, mine: true, armedAt: 0, sensorLen: 3.5, owner: 'p1' }, 10)];
  let msg = enc.encode({ ...base, t: 1, placed });
  assert.ok(msg.xp, 'primero: se manda');
  assert.deepEqual(dec.decode(msg).placed, placed);
  msg = enc.encode({ ...base, t: 2, placed: [placed[0].slice()] });
  assert.equal(msg.xp, undefined, 'igual: no se repite');
  assert.deepEqual(dec.decode(msg).placed, placed, 'el decodificador conserva la lista');
  msg = enc.encode({ ...base, t: 3, placed: [] });
  assert.deepEqual(msg.xp, [], 'vacía al cambiar');
  assert.deepEqual(dec.decode(msg).placed, []);
  // Cliente que llega a mitad de partida: la recibe en el siguiente fotograma clave
  const enc2 = new WorldTickEncoder();
  const late = new WorldTickDecoder();
  let got = null;
  for (let i = 0; i <= KEYFRAME_TICKS && !got; i++) {
    const m = enc2.encode({ ...base, t: 10 + i, placed });
    if (i > 0) got = late.decode(m).placed;
  }
  assert.deepEqual(got, placed);
});
