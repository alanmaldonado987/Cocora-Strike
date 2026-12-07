// Explosivos que rebotan (shared/grenade.js) dentro del arsenal de explosives.js: física sobre el mundo Rapier,
// mecha cocinada, explosión en la mano, partida libre y tiro parabólico de los bots
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { GRENADE_CONFIG, canCookExplosive, fuseLeftAfterCook, stepGrenade, stepGrenadeN } from '../shared/grenade.js';
import { generateCocoraMap, initPhysicsEngine, attachPhysicsWorld, DEFAULT_MAP_SEED, EXPLOSIVES, EXPLOSIVE_GRAVITY, THROWABLE_WEAPON_ID } from '../shared/mapData.js';
import { GameRoom } from '../server/gameRoom.js';
import { PRACTICE_THROWABLE } from '../server/room/explosives.js';
import { S2C } from '../shared/protocol.js';

let map;
let flat;
before(async () => {
  await initPhysicsEngine();
  map = generateCocoraMap(DEFAULT_MAP_SEED);
  attachPhysicsWorld(map);
  flat = findFlatSpot(map);
});

/** Punto casi plano (±1.5 m en 12 m), sobre el agua y sin colisionadores en 18 m (el valle es ondulado y boscoso). */
function findFlatSpot(m) {
  const cols = m.colliders.allColliders;
  for (let x = -250; x <= 250; x += 9) {
    for (let z = -250; z <= 250; z += 9) {
      const h = m.getTerrainHeightAt(x, z);
      if (h < 14) continue;
      let ok = true;
      for (let dx = -12; dx <= 12 && ok; dx += 4) {
        for (let dz = -12; dz <= 12 && ok; dz += 4) {
          if (Math.abs(m.getTerrainHeightAt(x + dx, z + dz) - h) > 1.5) ok = false;
        }
      }
      for (let i = 0; i < cols.length && ok; i++) {
        const c = cols[i];
        const cx = c.type === 'box' ? (c.minX + c.maxX) / 2 : c.x;
        const cz = c.type === 'box' ? (c.minZ + c.maxZ) / 2 : c.z;
        if (Math.hypot(cx - x, cz - z) < 18) ok = false;
      }
      if (ok) return { x, z, y: h };
    }
  }
  throw new Error('no hay zona plana despejada');
}

test('granada: qué explosivos se cocinan (mecha y rebote) y cuánto queda de mecha', () => {
  assert.ok(canCookExplosive(EXPLOSIVES['v2:granada-fragmentacion']));
  assert.ok(canCookExplosive(EXPLOSIVES['v2:granada-aturdidora']));
  assert.ok(canCookExplosive(EXPLOSIVES['v2:casera-tuberia']));
  assert.ok(!canCookExplosive(EXPLOSIVES['v2:granada-humo']), 'el humo no');
  assert.ok(!canCookExplosive(EXPLOSIVES['v2:molotov']), 'el molotov estalla al impactar');
  assert.ok(!canCookExplosive(EXPLOSIVES['glb:landmine']), 'la mina no tiene mecha');
  assert.ok(!canCookExplosive(EXPLOSIVES.rocket));
  assert.equal(fuseLeftAfterCook(3000, 0), 3000);
  assert.equal(fuseLeftAfterCook(3000, 1200), 1800);
  assert.equal(fuseLeftAfterCook(3000, 99999), 0);
  assert.equal(fuseLeftAfterCook(3000, -5), 3000);
  assert.equal(fuseLeftAfterCook(3000, NaN), 3000);
});

/** Estado de un lanzamiento como el de throwExplosive (dirección de la mira + 0.16 hacia arriba). */
function launched(from, dir, speed, gravity = EXPLOSIVE_GRAVITY) {
  const len = Math.hypot(dir.x, dir.y + 0.16, dir.z);
  return { x: from.x, y: from.y, z: from.z, vx: (dir.x / len) * speed, vy: ((dir.y + 0.16) / len) * speed, vz: (dir.z / len) * speed, gravity, resting: false };
}

test('granada: lanzada en llano vuela, rebota y queda quieta sobre el suelo (no patina)', () => {
  const g = launched({ x: flat.x, y: flat.y + 1.5, z: flat.z }, { x: 0, y: 0, z: 1 }, EXPLOSIVES['v2:granada-fragmentacion'].throwSpeed);
  let minAbove = Infinity;
  for (let i = 0; i < 60 * 5 && !g.resting; i++) {
    stepGrenade(map, g);
    minAbove = Math.min(minAbove, g.y - map.getTerrainHeightAt(g.x, g.z));
  }
  assert.ok(g.resting, 'se detiene antes de 5 s');
  const dist = Math.hypot(g.x - flat.x, g.z - flat.z);
  assert.ok(dist > 6 && dist < 35, `alcance ${dist.toFixed(1)} m`);
  assert.ok(minAbove > GRENADE_CONFIG.radius - 0.02, `nunca bajo el terreno (${minAbove})`);
});

test('granada: misma entrada => misma trayectoria (paso fijo)', () => {
  const from = { x: flat.x, y: flat.y + 1.5, z: flat.z };
  const a = launched(from, { x: 0.3, y: 0.2, z: 1 }, 18);
  const b = launched(from, { x: 0.3, y: 0.2, z: 1 }, 18);
  stepGrenadeN(map, a, 150);
  for (let i = 0; i < 3; i++) stepGrenadeN(map, b, 50);
  assert.deepEqual(a, b);
});

/** Muro de una finca (caja delgada a lo largo de Z) con suelo parejo a ambos lados y alto sobre él. */
function findWall() {
  const wall = map.colliders.allColliders.find((c) => {
    if (c.type !== 'box' || c.tag !== 'house_chunk') return false;
    const t = c.maxX - c.minX;
    if (!(t > 0.12 && t < 0.6 && c.maxZ - c.minZ > 1.4)) return false;
    const zc = (c.minZ + c.maxZ) / 2;
    const g1 = map.getTerrainHeightAt(c.minX - 3, zc);
    const g2 = map.getTerrainHeightAt(c.maxX + 1, zc);
    // Nada más (porche, columnas, baranda) en la trayectoria del lanzamiento, entre el lanzador y el muro
    const base = Math.max(g1, g2);
    const clear = map.colliders.queryNear(c.minX - 1.5, zc, 3).every(
      (k) => k === c || k.type !== 'box' || k.maxX <= c.minX - 3.2 || k.minX >= c.minX - 0.01 || k.maxZ < zc - 0.2 || k.minZ > zc + 0.2 || k.maxY < base + 0.7 || k.minY > base + 1.9
    );
    return clear && Math.abs(g1 - g2) < 1 && c.maxY - base > 1.7 && c.minY < Math.min(g1, g2) + 0.9;
  });
  assert.ok(wall, 'hay una pared en el mapa');
  const z = (wall.minZ + wall.maxZ) / 2;
  const base = Math.max(map.getTerrainHeightAt(wall.minX - 3, z), map.getTerrainHeightAt(wall.maxX + 1, z));
  return { wall, z, base };
}

test('granada: rebota contra una pared en vez de atravesarla', () => {
  const { wall, z, base } = findWall();
  const y = base + 1.2;
  const g = { x: wall.minX - 3, y, z, vx: 14, vy: 0.5, vz: 0, resting: false };
  stepGrenadeN(map, g, 120);
  assert.ok(g.x < wall.minX, `quedó del lado del lanzamiento (x=${g.x.toFixed(2)}, pared ${wall.minX.toFixed(2)})`);
});

function room() {
  const events = [];
  const io = { emit(ev, d) { events.push([ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  return { r, events };
}


/** Sala con tres jugadores en la zona plana: A lanza, B a 4 m y C a 25 m. */
function arena() {
  const { r, events } = room();
  for (const id of ['a', 'b', 'c']) r.addHumanPlayer({ id, emit() {} }, id.toUpperCase());
  r.startGame({ botCount: 0 });
  r.map = map; // mismo mapa con mundo Rapier
  const place = (id, dx, dz) => {
    const p = r.players.get(id);
    Object.assign(p, { state: 'ground', x: flat.x + dx, z: flat.z + dz, y: map.getTerrainHeightAt(flat.x + dx, flat.z + dz), vx: 0, vy: 0, vz: 0 });
    return p;
  };
  return { r, events, a: place('a', 0, 0), b: place('b', 0, 4), c: place('c', 0, 25) };
}

const eyeOf = (p) => ({ x: p.x, y: p.y + 1.6, z: p.z });
const explosions = (events) => events.filter(([ev]) => ev === S2C.EXPLOSION).map(([, d]) => d);
/** Avanza la sala en ticks de 50 ms hasta `ms`. */
function run(r, t0, ms) {
  for (let t = 50; t <= ms; t += 50) r.updateExplosives(0.05, t0 + t);
}

test('sala: cocinar adelanta la espoleta; sin cocinar dura la mecha completa', () => {
  const { r, events, a } = arena();
  r.givePracticeThrowables(a, 'v2:granada-fragmentacion');
  const fuse = EXPLOSIVES['v2:granada-fragmentacion'].fuseMs;
  const now = 1_000_000;
  assert.ok(r.throwExplosive(a, eyeOf(a), { x: 0, y: -0.3, z: 1 }, now, null, 2000));
  const pr = [...r.projectiles.values()][0];
  assert.equal(pr.fuseAt, now + fuse - 2000, 'la mecha se acorta lo cocinado');
  run(r, now, fuse - 2000 - 100);
  assert.equal(explosions(events).length, 0, 'aún no explota');
  run(r, now, fuse - 2000 + 100);
  assert.equal(explosions(events).length, 1, 'explotó al vencer la mecha cocinada');
  assert.ok(r.throwExplosive(a, eyeOf(a), { x: 0, y: -0.3, z: 1 }, now));
  const second = [...r.projectiles.values()][0];
  assert.equal(second.fuseAt, now + fuse, 'sin cocinar, mecha completa');
});

test('sala: cocinarla de más explota en la mano y hiere a quien la lanzó', () => {
  const { r, events, a, c } = arena();
  r.givePracticeThrowables(a, 'v2:granada-fragmentacion');
  const before = a.throwables['v2:granada-fragmentacion'];
  r.throwExplosive(a, eyeOf(a), { x: 0, y: 0, z: 1 }, Date.now(), null, 60_000);
  assert.equal(a.throwables['v2:granada-fragmentacion'], before - 1, 'se gasta');
  assert.equal(r.projectiles.size, 0, 'no quedó en vuelo');
  assert.equal(explosions(events).length, 1);
  assert.ok(a.hp < 100, `quien la cocinó de más se hiere (hp ${a.hp})`);
  assert.equal(c.hp, 100, 'a 25 m no llega');
});

test('sala: la granada rebota y queda quieta antes de explotar (física compartida)', () => {
  const { r, a } = arena();
  r.givePracticeThrowables(a, 'v2:granada-fragmentacion');
  const now = 2_000_000;
  r.throwExplosive(a, eyeOf(a), { x: 0, y: 0, z: 1 }, now);
  const pr = [...r.projectiles.values()][0];
  run(r, now, 2500);
  assert.ok(r.projectiles.has(pr.id), 'aún sin explotar');
  assert.ok(pr.resting, 'ya quieta');
  const d = Math.hypot(pr.x - a.x, pr.z - a.z);
  assert.ok(d > 5 && d < 30, `cayó a ${d.toFixed(1)} m`);
  assert.ok(pr.y >= map.getTerrainHeightAt(pr.x, pr.z) - 0.02, 'sobre el terreno');
});

test('sala: el tiro parabólico de los bots deja la granada cerca del objetivo', () => {
  for (const dist of [11, 17, 23]) {
    const { r, a } = arena();
    r.givePracticeThrowables(a, 'v2:granada-fragmentacion');
    const target = { x: a.x, z: a.z + dist };
    target.y = map.getTerrainHeightAt(target.x, target.z);
    const now = 3_000_000;
    r.throwExplosive(a, eyeOf(a), { x: 0, y: 1, z: 0 }, now, target);
    const pr = [...r.projectiles.values()][0];
    run(r, now, 2400);
    const miss = Math.hypot(pr.x - target.x, pr.z - target.z);
    assert.ok(miss < 6, `a ${dist} m queda a ${miss.toFixed(1)} m del objetivo`);
  }
});

test('sala: en la partida libre se empieza con granadas de fragmentación; en una normal, sin explosivos', () => {
  const practice = room().r;
  practice.addHumanPlayer({ id: 'a', emit() {} }, 'A');
  practice.startGame({ practice: true });
  const p = practice.players.get('a');
  assert.equal(p.throwables[PRACTICE_THROWABLE], EXPLOSIVES[PRACTICE_THROWABLE].maxCarry);
  assert.ok(p.weapons[THROWABLE_WEAPON_ID].unlocked);
  assert.equal(p.weaponSkins[THROWABLE_WEAPON_ID], PRACTICE_THROWABLE);
  const normal = room().r;
  normal.addHumanPlayer({ id: 'a', emit() {} }, 'A');
  normal.addHumanPlayer({ id: 'b', emit() {} }, 'B');
  normal.startGame({ botCount: 0 });
  assert.deepEqual(normal.players.get('a').throwables, {});
});
