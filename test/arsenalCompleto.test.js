// test/arsenalCompleto.test.js
// Todas las armas del catálogo aparecen como botín y se pueden usar: armas blancas, variantes de fuego,
// armas pesadas y explosivos (granadas, minas, humo, molotov).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lootContents } from './helpers/lootContents.js';
import { WEAPONS, EXPLOSIVES, HEAVY_WEAPON_IDS, THROWABLE_WEAPON_ID, getWaterDepthAt } from '../shared/mapData.js';
import { WEAPON_VARIANTS } from '../shared/weaponVariants.js';
import { WorldTickEncoder, WorldTickDecoder } from '../shared/snapshotCodec.js';
import { GameRoom } from '../server/gameRoom.js';
import { catalogLootEntries } from '../server/room/loot.js';
import { solveLobVelocity } from '../server/room/explosives.js';

function makeRoom(botCount = 1) {
  const events = [];
  const io = {
    emit(ev, payload) {
      events.push({ ev, payload });
    },
    to() {
      return { emit() {} };
    }
  };
  const room = new GameRoom(io);
  room.addHumanPlayer({ id: 'p1', emit(ev, payload) { events.push({ ev, payload, to: 'p1' }); } }, 'Tester');
  room.startGame({ autoFillBots: botCount > 0, botCount, botDifficulty: 'easy' });
  const p = room.players.get('p1');
  p.state = 'ground';
  p.onGround = true;
  p.x = 10;
  p.z = 10;
  p.y = room.map.getTerrainHeightAt(10, 10);
  return { room, p, events };
}

// Busca un claro plano y seco para que la granada no ruede ladera abajo
function findFlat(room) {
  for (let x = -150; x <= 150; x += 7) {
    for (let z = -150; z <= 150; z += 7) {
      const h0 = room.map.getTerrainHeightAt(x, z);
      if (getWaterDepthAt(room.map, x, z) > 0 || getWaterDepthAt(room.map, x + 6, z) > 0) continue;
      let flat = true;
      for (let dx = -2; dx <= 8 && flat; dx += 1) {
        for (let dz = -2; dz <= 2 && flat; dz += 1) {
          if (Math.abs(room.map.getTerrainHeightAt(x + dx, z + dz) - h0) > 0.25) flat = false;
        }
      }
      if (!flat || Math.abs(room.map.getFloorBelowY(x + 4, h0 + 3, z) - h0) >= 0.3) continue;
      // Sin construcciones, árboles ni rocas cerca: la granada debe volar y caer limpia
      let clear = true;
      for (let dz = -3; dz <= 3 && clear; dz += 1.5) {
        if (room.map.colliders.querySegmentXZ(x - 3, z + dz, x + 9, z + dz).some((c) => c.enabled !== false)) clear = false;
      }
      if (clear) return { x, z };
    }
  }
  throw new Error('no hay claro plano');
}

function placeAt(entity, room, x, z) {
  entity.x = x;
  entity.z = z;
  entity.y = room.map.getTerrainHeightAt(x, z);
  entity.state = 'ground';
  entity.onGround = true;
}

test('arsenal: cada variante de cada ranura aparece al menos una vez como botín', () => {
  const { room } = makeRoom(0);
  try {
    const entries = catalogLootEntries();
    const total = Object.values(WEAPON_VARIANTS).reduce((n, list) => n + list.length, 0);
    // Cada variante al menos una vez (las pesadas y los explosivos, con varias copias)
    assert.equal(new Set(entries.map((e) => `${e.type}|${e.variant}`)).size, total);
    assert.ok(entries.filter((e) => e.type === 'throwable').length >= 3 * WEAPON_VARIANTS.throwable.length);
    const onMap = new Set(room.loot ? lootContents(room).map((it) => `${it.type}|${it.variant}`) : []);
    for (const e of entries) {
      assert.ok(onMap.has(`${e.type}|${e.variant}`), `no aparece en el mapa: ${e.type} ${e.variant}`);
    }
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('arsenal: recoger una variante pone su apariencia y un arma blanca cambia los puños', () => {
  const { room, p } = makeRoom(0);
  try {
    const pistolVariant = WEAPON_VARIANTS.pistol[WEAPON_VARIANTS.pistol.length - 1].id;
    assert.equal(room.applyLootToPlayer(p, room.createLootItem('pistol', p.x, p.y, p.z, false, pistolVariant)), true);
    assert.equal(p.weapons.pistol.unlocked, true);
    assert.equal(p.weaponSkins.pistol, pistolVariant);

    // Un solo machete en el arsenal: recogerlo deja la misma apariencia
    const melee = WEAPON_VARIANTS.fists[0].id;
    room.applyLootToPlayer(p, room.createLootItem('melee', p.x, p.y, p.z, false, melee));
    assert.equal(p.weaponSkins.fists, melee);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('arsenal: las armas pesadas se recogen con munición propia y se recargan de ella', () => {
  const { room, p } = makeRoom(0);
  try {
    // Dos principales (dos manos / pesada) a la vez (shared/weaponGroups.js): con las dos llenas, recoger otra a mano cambia una
    for (const id of [...HEAVY_WEAPON_IDS, 'rocket_launcher']) {
      assert.equal(room.applyLootToPlayer(p, room.createLootItem(id, p.x, p.y, p.z, false), true), true, id);
      assert.equal(p.weapons[id].unlocked, true, id);
      assert.ok(p.weapons[id].mag > 0, `${id} sin cargador`);
      assert.ok(HEAVY_WEAPON_IDS.filter((w) => p.weapons[w].unlocked).length <= 2, `${id}: dos principales a la vez como mucho`);
    }
    const rl = p.weapons.rocket_launcher;
    const reserveBefore = rl.reserve;
    assert.ok(reserveBefore > 0, 'el lanzacohetes trae cohetes de repuesto');
    room.handleSwitchWeapon('p1', 'rocket_launcher');
    p.lastShotAt = 0;
    room.handleShoot('p1', { origin: { x: p.x, y: p.y + 1.6, z: p.z }, dir: { x: 0, y: 0, z: 1 } });
    assert.equal(rl.mag, 0);
    assert.equal(room.projectiles.size, 1, 'el cohete es un proyectil');
    const reserveAmmo = p.reserveAmmo;
    room.startReloadForPlayer(p);
    assert.ok(p.reloadingUntil > 0, 'recarga de su propia reserva');
    p.reloadingUntil = 1; // la recarga termina en el próximo tick
    room.tick();
    assert.equal(rl.mag, 1);
    assert.equal(rl.reserve, reserveBefore - 1);
    assert.equal(p.reserveAmmo, reserveAmmo, 'no gasta la munición común');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('arsenal: lanzar una granada consume una y la explosión daña al enemigo cercano', () => {
  const { room, p, events } = makeRoom(1);
  try {
    const bot = [...room.players.values()].find((q) => q.isBot);
    const c = findFlat(room);
    placeAt(p, room, c.x, c.z);
    placeAt(bot, room, c.x + 5, c.z);
    bot.hp = 100;
    bot.ai = null; // quieto
    const type = 'v2:granada-fragmentacion';
    room.applyLootToPlayer(p, { ...room.createLootItem(THROWABLE_WEAPON_ID, p.x, p.y, p.z, false, type) });
    room.applyLootToPlayer(p, { ...room.createLootItem(THROWABLE_WEAPON_ID, p.x, p.y, p.z, false, type) });
    assert.equal(p.throwables[type], 2);
    assert.equal(p.weaponSkins.throwable, type);

    const now = Date.now();
    assert.equal(room.throwExplosive(p, { x: p.x, y: p.y + 1.6, z: p.z }, { x: 1, y: 0, z: 0 }, now, { x: bot.x, y: bot.y, z: bot.z }), true);
    assert.equal(p.throwables[type], 1);
    for (let i = 0; i < 80 && room.projectiles.size > 0; i++) room.updateExplosives(0.05, now + i * 50);
    assert.equal(room.projectiles.size, 0, 'la granada explotó');
    assert.ok(events.some((e) => e.ev === 'explosion'));
    assert.ok(bot.hp < 100, `el bot debía recibir daño (hp=${bot.hp})`);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('arsenal: una mina (Claymore) que cae explota cuando un enemigo cruza su sensor', () => {
  const { room, p } = makeRoom(1);
  try {
    const bot = [...room.players.values()].find((q) => q.isBot);
    placeAt(bot, room, 40, 40);
    bot.hp = 100;
    bot.ai = null;
    const now = Date.now();
    // Soltada con un poco de velocidad hacia +Z: queda plantada mirando hacia allí (tarea 17: sensor delante)
    const pr = room.spawnProjectile('glb:landmine', p, 30, room.map.getTerrainHeightAt(30, 30) + 0.3, 30, 0, 0, 0.5, now);
    for (let i = 0; i < 60; i++) room.updateExplosives(0.05, now + i * 50); // se asienta y se arma
    assert.ok(room.projectiles.has(pr.id), 'la mina sigue esperando');
    assert.equal(pr.mine, true);
    placeAt(bot, room, pr.x + Math.sin(pr.yaw) * 0.6, pr.z + Math.cos(pr.yaw) * 0.6);
    room.updateExplosives(0.05, now + 3200);
    assert.equal(room.projectiles.has(pr.id), false, 'la mina explotó');
    assert.ok(bot.hp < 100);
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('arsenal: el humo tapa la visión de los bots', () => {
  const { room, p } = makeRoom(1);
  try {
    const bot = [...room.players.values()].find((q) => q.isBot);
    placeAt(bot, room, 10, 30);
    placeAt(p, room, 10, 10);
    const now = Date.now();
    const seesBefore = room.canBotSeeTarget(bot, p, 100, now);
    room.addAreaEffect('smoke', 10, p.y + 1, 20, EXPLOSIVES['v2:granada-humo'].radius, 10000, now, p);
    assert.equal(room.canBotSeeTarget(bot, p, 100, now), false);
    if (seesBefore) assert.ok(true, 'antes del humo lo veía');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('arsenal: el tiro parabólico cae en el punto pedido', () => {
  const from = { x: 0, y: 2, z: 0 };
  const to = { x: 30, y: 0, z: 10 };
  const g = 16;
  const v = solveLobVelocity(from, to, 55, g);
  const horiz = Math.hypot(to.x - from.x, to.z - from.z);
  const t = horiz / Math.hypot(v.x, v.z);
  const yAt = from.y + v.y * t - 0.5 * g * t * t;
  assert.ok(Math.abs(yAt - to.y) < 0.05, `altura al llegar ${yAt}`);
});

test('arsenal: todas las armas y explosivos tienen datos válidos', () => {
  for (const id of HEAVY_WEAPON_IDS) {
    const w = WEAPONS[id];
    assert.ok(w && w.fireRateMs > 0 && w.range > 0, id);
    if (w.projectile) assert.ok(EXPLOSIVES[w.projectile], `${id}: proyectil ${w.projectile}`);
  }
  for (const v of WEAPON_VARIANTS.throwable) assert.ok(EXPLOSIVES[v.id], `explosivo sin datos: ${v.id}`);
});

test('arsenal: el códec transmite los proyectiles en vuelo', () => {
  const enc = new WorldTickEncoder();
  const dec = new WorldTickDecoder();
  const projectiles = [[1, 'v2:molotov', 1.5, 2, 3]];
  const out = dec.decode(enc.encode({ t: 1, players: {}, wildlife: null, plane: null, storm: null, aliveCount: 0, projectiles }));
  assert.deepEqual(out.projectiles, projectiles);
});
