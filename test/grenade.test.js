// Granada: daño por distancia, mecha cocinada, física de rebote sobre el mundo Rapier y flujo en la sala
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  GRENADE_CONFIG, grenadeDamageAt, fuseLeftAfterCook, launchGrenade, grenadeHandPoint, stepGrenade, stepGrenadeN, grenadeDamageTo
} from '../shared/grenade.js';
import { generateCocoraMap, initPhysicsEngine, attachPhysicsWorld, DEFAULT_MAP_SEED } from '../shared/mapData.js';
import { GameRoom } from '../server/gameRoom.js';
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

test('granada: daño completo cerca, cae lineal y es 0 desde 7 m', () => {
  assert.equal(grenadeDamageAt(0), 100);
  assert.equal(grenadeDamageAt(GRENADE_CONFIG.innerRadius), 100);
  const mid = grenadeDamageAt((GRENADE_CONFIG.innerRadius + GRENADE_CONFIG.outerRadius) / 2);
  assert.ok(mid >= 49 && mid <= 51, `a media distancia ${mid}`);
  assert.equal(grenadeDamageAt(GRENADE_CONFIG.outerRadius), 0);
  assert.equal(grenadeDamageAt(NaN), 0);
});

test('granada: cocinar resta mecha y nunca da negativo', () => {
  assert.equal(fuseLeftAfterCook(0), GRENADE_CONFIG.fuseMs);
  assert.equal(fuseLeftAfterCook(1500), GRENADE_CONFIG.fuseMs - 1500);
  assert.equal(fuseLeftAfterCook(99999), 0);
  assert.equal(fuseLeftAfterCook(-5), GRENADE_CONFIG.fuseMs);
});

test('granada: lanzada en llano vuela unos metros, rebota y queda quieta sobre el suelo', () => {
  const eye = { x: flat.x, y: flat.y + 1.65, z: flat.z };
  const dir = { x: 0, y: 0, z: 1 };
  const g = launchGrenade(grenadeHandPoint(eye, dir), dir);
  let minAbove = Infinity;
  for (let i = 0; i < 60 * 5 && !g.resting; i++) {
    stepGrenade(map, g);
    minAbove = Math.min(minAbove, g.y - map.getTerrainHeightAt(g.x, g.z));
  }
  assert.ok(g.resting, 'se detiene antes de 5 s');
  const dist = Math.hypot(g.x - flat.x, g.z - flat.z);
  assert.ok(dist > 6 && dist < 30, `alcance ${dist.toFixed(1)} m`);
  assert.ok(minAbove > GRENADE_CONFIG.radius - 0.02, `nunca bajo el terreno (${minAbove})`);
});

test('granada: misma entrada => misma trayectoria (servidor y cliente coinciden)', () => {
  const hand = { x: flat.x, y: flat.y + 1.5, z: flat.z };
  const a = launchGrenade(hand, { x: 0.3, y: 0.2, z: 1 });
  const b = launchGrenade(hand, { x: 0.3, y: 0.2, z: 1 });
  stepGrenadeN(map, a, 150);
  for (let i = 0; i < 3; i++) stepGrenadeN(map, b, 50);
  assert.deepEqual(a, b);
});

/** Pared (caja delgada a lo largo de Z) con suelo parejo a ambos lados y más de 2.5 m de alto sobre él. */
function findWall() {
  const wall = map.colliders.allColliders.find((c) => {
    if (c.type !== 'box' || c.tag === 'door' || c.tag === 'window') return false;
    const t = c.maxX - c.minX;
    if (!(t > 0.12 && t < 1.2 && c.maxZ - c.minZ > 3)) return false;
    const zc = (c.minZ + c.maxZ) / 2;
    const g1 = map.getTerrainHeightAt(c.minX - 3, zc);
    const g2 = map.getTerrainHeightAt(c.maxX + 1, zc);
    return Math.abs(g1 - g2) < 1 && c.maxY - Math.max(g1, g2) > 2.5 && c.minY < Math.min(g1, g2) + 0.3;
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

test('granada: sin línea de visión no hay daño', () => {
  const { wall, z, base } = findWall();
  const y = base;
  const open = grenadeDamageTo(map, wall.minX - 1.0, y + 0.3, z, wall.minX - 2.5, map.getTerrainHeightAt(wall.minX - 2.5, z), z, 1.8);
  const covered = grenadeDamageTo(map, wall.minX - 1.0, y + 0.3, z, wall.maxX + 0.8, map.getTerrainHeightAt(wall.maxX + 0.8, z), z, 1.8);
  assert.ok(open > 50, `a la vista ${open}`);
  assert.equal(covered, 0, 'detrás de la pared');
});

function room() {
  const events = [];
  const io = { emit(ev, d) { events.push([ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  return { r, events };
}

test('sala: lanzar gasta una granada, explota al vencer la mecha y daña según la distancia', () => {
  const { r, events } = room();
  r.addHumanPlayer({ id: 'a', emit() {} }, 'A');
  r.addHumanPlayer({ id: 'b', emit() {} }, 'B');
  r.addHumanPlayer({ id: 'c', emit() {} }, 'C');
  r.startGame({ botCount: 0 });
  r.map = map; // mismo mapa con mundo Rapier
  const place = (id, dx, dz) => {
    const p = r.players.get(id);
    Object.assign(p, { state: 'ground', x: flat.x + dx, z: flat.z + dz, y: map.getTerrainHeightAt(flat.x + dx, flat.z + dz), vx: 0, vy: 0, vz: 0 });
    return p;
  };
  const a = place('a', 0, 0);
  const b = place('b', 0, 4);
  const c = place('c', 0, 25);
  a.grenades = 2;
  const now = Date.now();
  const g = r.throwGrenadeFor(a, { x: 0, y: -0.6, z: 1 }, 2500, now);
  assert.ok(g, 'lanzada');
  assert.equal(a.grenades, 1);
  assert.equal(r.throwGrenadeFor(a, { x: 0, y: 0, z: 1 }, 0, now + 100), null, 'enfriamiento entre lanzamientos');
  assert.ok(events.some(([ev]) => ev === S2C.GRENADE_THROWN));
  r.updateGrenades(now + 500);
  assert.equal(r.grenades.size, 1, 'aún no explota');
  r.updateGrenades(now + 1001);
  assert.equal(r.grenades.size, 0, 'explotó al vencer la mecha');
  const boom = events.find(([ev]) => ev === S2C.GRENADE_EXPLODED)?.[1];
  assert.ok(boom);
  assert.ok(b.hp < 100, `B a pocos metros recibe daño (hp ${b.hp})`);
  assert.equal(c.hp, 100, 'C a 25 m no recibe daño');
  const kills = events.filter(([ev, d]) => ev === S2C.PLAYER_DAMAGED && d.source === 'grenade');
  assert.ok(kills.length >= 1);
});

test('sala: sin granadas, en el aire o muerto no se lanza; cocinarla de más explota en la mano', () => {
  const { r, events } = room();
  r.addHumanPlayer({ id: 'a', emit() {} }, 'A');
  r.addHumanPlayer({ id: 'b', emit() {} }, 'B');
  r.startGame({ botCount: 0 });
  r.map = map;
  const a = r.players.get('a');
  Object.assign(a, { state: 'ground', x: flat.x, z: flat.z, y: flat.y, vx: 0, vy: 0, vz: 0, grenades: 0 });
  assert.equal(r.throwGrenadeFor(a, { x: 0, y: 0, z: 1 }), null);
  a.grenades = 1;
  a.state = 'parachuting';
  assert.equal(r.throwGrenadeFor(a, { x: 0, y: 0, z: 1 }), null);
  a.state = 'ground';
  r.throwGrenadeFor(a, { x: 0, y: 0, z: 1 }, GRENADE_CONFIG.fuseMs);
  assert.equal(r.grenades.size, 0, 'explotó al instante');
  assert.ok(events.some(([ev]) => ev === S2C.GRENADE_EXPLODED));
  assert.ok(a.hp < 100, 'quien la cocinó de más se hiere');
});

test('sala: en la partida libre se empieza con granadas; en una partida normal, sin ellas', () => {
  const practice = room().r;
  practice.addHumanPlayer({ id: 'a', emit() {} }, 'A');
  practice.startGame({ practice: true });
  assert.equal(practice.players.get('a').grenades, GRENADE_CONFIG.maxCarry);
  const normal = room().r;
  normal.addHumanPlayer({ id: 'a', emit() {} }, 'A');
  normal.addHumanPlayer({ id: 'b', emit() {} }, 'B');
  normal.startGame({ botCount: 0 });
  assert.equal(normal.players.get('a').grenades, 0);
});
