// Contenedores del Carguero (shared/map/containers.js, server/room/containers.js): pilas de 1, 2 y 3 por las que se sube de
// piso en piso, algunos abiertos en los que se entra, y destructibles: los de arriba caen.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { EXPLOSIVES, PLAYER_INPUT_BUTTONS, PLAYER_STATE, MOVE_MODE, generateMap, attachPhysicsWorld, initPhysicsEngine, stepPlayer, createPlayerKinematicState } from '../shared/mapData.js';
import { CARGUERO_DECK_Y as DECK } from '../shared/map/scenarios/carguero.js';
import { CARGUERO_MODELS, CONTAINER_FLOOR_Y } from '../shared/map/scenarios/carguero.data.js';
import { cargoStacks, stacksTouch } from '../shared/map/scenarios/cargueroStacks.js';
import { destroyContainers, destroyedContainerIds, resetContainers } from '../shared/map/containers.js';

const H = CARGUERO_MODELS.cont_boru.dims[1];
before(() => initPhysicsEngine({ loadAsset: (rel) => fs.readFile(new URL(`../client/assets/models/${rel}`, import.meta.url)) }));

const fresh = () => generateMap(7, 'carguero');
/** Pilas del mapa: [abajo, ..., arriba]. */
const stacksOf = (map) => {
  const out = [];
  for (const c of map.containers) (out[c.stack] ??= []).push(c);
  return out;
};

function room() {
  const events = [];
  const io = { emit: (name, data) => events.push({ name, data }), to: () => io };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  r.startGame({ botCount: 0, mapId: 'carguero' });
  return { r, events, p: r.players.get('h1'), q: r.players.get('h2') };
}
const stand = (p, x, y, z) => Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0, state: PLAYER_STATE.GROUND, onGround: true, alive: true, hp: 100, armor: 0 });

test('hay pilas de 1, 2 y 3 y los tres pisos quedan uno sobre otro', () => {
  const heights = stacksOf(fresh()).map((s) => s.length);
  for (const h of [1, 2, 3]) assert.ok(heights.filter((k) => k === h).length >= 8, `pocas pilas de ${h}`);
  assert.equal(Math.max(...heights), 3);
  for (const s of stacksOf(fresh())) s.forEach((c, i) => assert.ok(Math.abs(c.y - (DECK + i * H)) < 1e-6));
});

test('las nueve marcas se reparten y dos vecinos no repiten color', () => {
  const { containers } = fresh();
  const brand = (c) => c.model.split('_')[1];
  const count = {};
  for (const c of containers) count[brand(c)] = (count[brand(c)] || 0) + 1;
  assert.equal(Object.keys(count).length, 9);
  assert.ok(Math.max(...Object.values(count)) <= 22, JSON.stringify(count));
  let same = 0;
  for (const a of containers) for (const b of containers) {
    if (a.id < b.id && a.tier === b.tier && a.z === b.z && Math.abs(a.x - b.x) < 3 && brand(a) === brand(b)) same++;
    if (a.stack === b.stack && b.tier === a.tier + 1) assert.notEqual(brand(a), brand(b), 'dos iguales, uno sobre otro');
  }
  assert.ok(same <= 4, `${same} vecinos iguales`);
});

test('ningún contenedor se mete en otro ni en un punto de salida', () => {
  const map = fresh();
  const bottoms = stacksOf(map).map((s) => s[0]);
  bottoms.forEach((a, i) => bottoms.slice(i + 1).forEach((b) => {
    const ox = Math.min(a.foot.maxX, b.foot.maxX) - Math.max(a.foot.minX, b.foot.minX);
    const oz = Math.min(a.foot.maxZ, b.foot.maxZ) - Math.max(a.foot.minZ, b.foot.minZ);
    assert.ok(ox <= 0.001 || oz <= 0.001, `${a.id} y ${b.id} se pisan`);
  }));
  for (const s of [...map.spawnPoints, map.teamBases.A, map.teamBases.B]) {
    for (const c of map.containers) for (const { col } of c.parts) {
      const d = Math.hypot(Math.max(col.minX - s.x, 0, s.x - col.maxX), Math.max(col.minZ - s.z, 0, s.z - col.maxZ));
      assert.ok(d > 0.6, `salida ${s.x},${s.z} junto al contenedor ${c.id}`);
    }
  }
});

test('a cada pila de 2 o 3 se sube desde una vecina un piso más baja', () => {
  const stacks = stacksOf(fresh());
  const gap = (a, b) => Math.hypot(
    Math.max(a.minX - b.maxX, 0, b.minX - a.maxX), Math.max(a.minZ - b.maxZ, 0, b.minZ - a.maxZ)
  );
  for (const s of stacks) {
    if (s.length === 1) continue;
    const ok = stacks.some((t) => t.length === s.length - 1 && gap(t[0].foot, s[0].foot) < 0.35);
    assert.ok(ok, `pila de ${s.length} en ${s[0].x},${s[0].z} sin escalón`);
  }
});

test('con W + Espacio se trepa de la cubierta al primer piso, y de ahí al segundo y al tercero', () => {
  const map = fresh();
  const stacks = stacksOf(map);
  /** Corre hacia (tx, tz) y salta hasta quedar quieto arriba. */
  const climb = (st, tx, tz) => {
    const yaw = Math.atan2(tx - st.x, tz - st.z);
    let vaulted = false;
    for (let i = 0; i < 240; i++) {
      const near = Math.hypot(tx - st.x, tz - st.z) < 0.5;
      stepPlayer(st, { moveX: near ? 0 : Math.sin(yaw), moveZ: near ? 0 : Math.cos(yaw), yaw, pitch: 0, buttons: !vaulted && i % 12 === 0 ? PLAYER_INPUT_BUTTONS.JUMP : 0 }, 1 / 60, map, {});
      if (st.moveMode === MOVE_MODE.VAULT_CLIMB) vaulted = true;
      if (vaulted && !st.isVaulting && st.onGround) break;
    }
    return vaulted;
  };
  // Una pila de 3 con su escalera 1-2-3 en la misma fila, a lo largo, y el de 1 de cara a un pasillo de través
  const beside = (s, h) => s && stacks.find((t) => t.length === h && Math.abs(t[0].yaw - s[0].yaw) < 0.1 && Math.abs(t[0].z - s[0].z) < 0.1 && Math.abs(Math.abs(t[0].x - s[0].x) - 2.5) < 0.1);
  const rowEnd = (s) => !stacks.some((t) => t !== s && Math.abs(t[0].x - s[0].x) < 2 && Math.abs(t[0].z - (s[0].z + Math.cos(s[0].yaw) * 5)) < 2);
  const three = stacks.find((s) => s.length === 3 && Math.abs(Math.sin(s[0].yaw)) < 0.1 && beside(beside(s, 2), 1) && rowEnd(beside(beside(s, 2), 1)));
  const two = beside(three, 2);
  const one = beside(two, 1);
  assert.ok(two && one, 'ninguna pila de 3 tiene su escalera 1-2-3 en la misma fila');
  // Desde el pasillo, por la cara corta del de un piso
  const front = one[0].z + (one[0].yaw > 1 ? -1 : 1) * 3.6;
  const st = createPlayerKinematicState({ x: one[0].x, y: DECK, z: front, yaw: 0, state: PLAYER_STATE.GROUND, onGround: true });
  assert.ok(climb(st, one[0].x, one[0].z), 'no trepa desde la cubierta');
  assert.ok(Math.abs(st.y - (DECK + H)) < 0.1, `primer piso: ${st.y}`);
  assert.ok(climb(st, two[0].x, st.z), 'no trepa al segundo');
  assert.ok(Math.abs(st.y - (DECK + 2 * H)) < 0.1, `segundo piso: ${st.y}`);
  assert.ok(climb(st, three[0].x, st.z), 'no trepa al tercero');
  assert.ok(Math.abs(st.y - (DECK + 3 * H)) < 0.1, `tercer piso: ${st.y}`);
});

test('se entra caminando en los abiertos, adentro no se atraviesa el techo y en los cerrados no se entra', () => {
  const map = fresh();
  const open = map.containers.filter((c) => c.open);
  assert.ok(open.length >= 10 && open.length <= 12, `${open.length} abiertos`);
  for (const c of open) {
    assert.equal(c.tier, 0);
    const dx = Math.round(Math.sin(c.yaw));
    const dz = Math.round(Math.cos(c.yaw));
    const st = createPlayerKinematicState({ x: c.x + dx * 4.6, y: DECK, z: c.z + dz * 4.6, yaw: c.yaw + Math.PI, state: PLAYER_STATE.GROUND, onGround: true });
    for (let i = 0; i < 150; i++) stepPlayer(st, { moveX: -dx, moveZ: -dz, yaw: st.yaw, pitch: 0, buttons: i % 20 === 0 ? PLAYER_INPUT_BUTTONS.JUMP : 0 }, 1 / 60, map, {});
    const { minX, maxX, minZ, maxZ } = c.foot;
    assert.ok(st.x > minX && st.x < maxX && st.z > minZ && st.z < maxZ, `no entró en ${c.id}: ${st.x.toFixed(1)},${st.z.toFixed(1)}`);
    assert.ok(st.y < DECK + 1.6, `atravesó el techo de ${c.id}: ${st.y}`);
    assert.ok(map.lootSpawns.some((l) => l.x === c.x && l.z === c.z && Math.abs(l.y - DECK - CONTAINER_FLOOR_Y) < 1e-6), 'sin botín adentro');
  }
});

test('al destruir uno, los de arriba bajan un piso, también para las balas', () => {
  const map = fresh();
  attachPhysicsWorld(map);
  const s = stacksOf(map).find((k) => k.length === 3);
  const topHit = () => DECK + 20 - map.physics.raycast(s[0].x, DECK + 20, s[0].z, 0, -1, 0, 30).t;
  assert.ok(Math.abs(topHit() - (DECK + 3 * H)) < 0.01);
  const { destroyed, fallen } = destroyContainers(map, [s[0].id]);
  assert.deepEqual(destroyed.map((c) => c.id), [s[0].id]);
  assert.deepEqual(fallen.map((f) => f.c.id), [s[1].id, s[2].id]);
  assert.ok(Math.abs(s[1].y - DECK) < 1e-6 && Math.abs(s[2].y - DECK - H) < 1e-6);
  assert.ok(Math.abs(topHit() - (DECK + 2 * H)) < 0.01, 'las balas ven la pila nueva');
  assert.ok(Math.abs(map.getFloorBelowY(s[0].x, DECK + 9, s[0].z) - (DECK + 2 * H)) < 0.01, 'y los pies también');
  // El del medio: solo baja el de arriba. Y el orden no cambia el resultado
  destroyContainers(map, [s[2].id]);
  const again = fresh();
  destroyContainers(again, destroyedContainerIds(map));
  const state = (m) => m.containers.filter((c) => !c.destroyed).map((c) => [c.id, c.y.toFixed(3)]);
  assert.deepEqual(state(again), state(map));
  resetContainers(map);
  assert.deepEqual(destroyedContainerIds(map), []);
  assert.ok(Math.abs(topHit() - (DECK + 3 * H)) < 0.01, 'enteros otra vez');
});

test('un C4 pegado lo destruye; un cohete no, dos sí; lejos no le pasa nada', () => {
  for (const [type, shots] of [['v2:bomba-mochila', 1], ['rocket', 2]]) {
    const { r, events } = room();
    const c = r.map.containers.find((k) => k.tier === 0 && !k.open && Math.abs(Math.cos(k.yaw)) > 0.9);
    const x = c.x;
    const z = c.z + Math.cos(c.yaw) * 3.1;
    for (let i = 1; i <= shots; i++) {
      assert.equal(c.destroyed, false, `${type}: cayó antes de tiempo`);
      r.applyBlast(x, DECK + 1, z, EXPLOSIVES[type], null, Date.now());
    }
    assert.equal(c.destroyed, true, type);
    const ev = events.find((e) => e.name === S2C.CONTAINERS_DESTROYED);
    assert.ok(ev.data.ids.includes(c.id));
    assert.ok(ev.data.ids.length <= 3, `${type} destruyó ${ev.data.ids.length} de una vez`);
    assert.deepEqual(r.serializeWorldState().containers, destroyedContainerIds(r.map));
  }
  const { r } = room();
  r.applyBlast(0, DECK + 1, -62, EXPLOSIVES.rocket, null, Date.now());
  assert.deepEqual(r.serializeContainers(), []);
});

test('quien está encima cae con ellos y quien está adentro, debajo, muere aplastado', () => {
  const { r, p, q } = room();
  const s = stacksOf(r.map).find((k) => k.length >= 2 && k[0].open);
  const top = r.map.containerBaseY + s.length * H;
  stand(p, s[0].x, top, s[0].z);
  stand(q, s[0].x, DECK + CONTAINER_FLOOR_Y, s[0].z);
  s[0].hp = 1;
  // (una carga chica fuera, del lado cerrado: la pared protege a quien está adentro de la onda)
  r.applyBlast(s[0].x, DECK + 1, s[0].z - Math.cos(s[0].yaw) * 3.4, { radius: 3, damage: 20 }, p, Date.now());
  assert.equal(s[0].destroyed, true);
  assert.equal(q.alive, false, 'sobrevivió debajo');
  assert.equal(p.alive, true);
  for (let i = 0; i < 60; i++) stepPlayer(p, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, 1 / 60, r.map, {});
  assert.ok(Math.abs(p.y - (top - H)) < 0.1, `quedó a ${(p.y - DECK).toFixed(2)} m`);
});

test('el botín no queda flotando ni encerrado cuando la pila cambia', () => {
  const { r, events } = room();
  const s = stacksOf(r.map).find((k) => k.length >= 2 && k[0].open);
  const inside = r.createLootItem('medkit', s[0].x, DECK + CONTAINER_FLOOR_Y, s[0].z);
  const above = r.createLootItem('ammo', s[0].x + 0.4, DECK + s.length * H, s[0].z);
  s[0].hp = 1;
  r.applyBlast(s[0].x, DECK + 1, s[0].z - Math.cos(s[0].yaw) * 3.4, { radius: 3, damage: 20 }, null, Date.now());
  assert.ok(Math.abs(above.y - (DECK + (s.length - 1) * H)) < 0.05, `el de arriba quedó a ${above.y - DECK}`);
  assert.ok(Math.abs(inside.y - DECK) < 0.05);
  for (const c of r.map.containers) if (!c.destroyed && c.tier < 2) {
    const f = c.foot;
    assert.ok(!(inside.x > f.minX && inside.x < f.maxX && inside.z > f.minZ && inside.z < f.maxZ && c.y < DECK + 1 && !c.open), 'quedó dentro de un contenedor');
  }
  assert.ok(events.find((e) => e.name === S2C.CONTAINERS_DESTROYED).data.loot.length >= 2);
});

test('cada partida empieza con todos enteros', () => {
  const { r } = room();
  destroyContainers(r.map, [0, 5, 9]);
  r.resetMatchInteractState();
  assert.deepEqual(r.serializeContainers(), []);
});

test('cada pila de 3 tiene pegada una de 2, y esa una de 1 que da a un pasillo; una explosión abajo tumba toda la columna', () => {
  const stacks = cargoStacks();
  const reach = (s) => {
    if (s.height === 1) return s.edge;
    return stacks.some((t) => t !== s && t.height === s.height - 1 && stacksTouch(s, t) && reach(t));
  };
  for (const s of stacks) assert.ok(reach(s), `sin subida: pila de ${s.height} en ${s.x.toFixed(1)},${s.z.toFixed(1)}`);
  assert.ok(stacks.filter((s) => s.height === 3).length >= 25);
  assert.ok(new Set(stacks.map((s) => Math.round(Math.abs(Math.sin(s.yaw))))).size === 2, 'a lo largo y de través');
});

test('entre bloques quedan pasillos de 2,5 m o más, y las escotillas y las grúas, libres', () => {
  const map = fresh();
  const free = (x0, z0, x1, z1) => map.containers.every((c) => c.foot.maxX <= x0 || c.foot.minX >= x1 || c.foot.maxZ <= z0 || c.foot.minZ >= z1);
  assert.ok(free(-2.1, -60, 2.1, 60), 'pasillo del centro');
  for (const s of [-1, 1]) assert.ok(free(Math.min(s * 12.2, s * 14.9), -40, Math.max(s * 12.2, s * 14.9), 50), 'pasillo del costado');
  for (const z of [-16, 6, 28]) assert.ok(free(-16, z - 1.25, 16, z + 1.25), `pasillo de través en z = ${z}`);
});
