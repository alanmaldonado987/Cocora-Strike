// Armas nuevas y cambios del arsenal: sin morteros, AK más lenta y fuerte, AWM más rápido y menos dañino, siete armas
// definidas (aún sin modelo: fuera del botín) con ráfagas y el disparo en triángulo de la pistola rápida
// (shared/fireModes.js), y el clic derecho que dispara en vez de apuntar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WEAPONS, WEAPON_SLOTS, WEAPONS_AWAITING_MODEL, LOOT_TYPES, EXPLOSIVES } from '../shared/config.js';
import { WEAPON_VARIANTS } from '../shared/weaponVariants.js';
import { weaponGroupOf } from '../shared/weaponGroups.js';
import {
  CADENCE_SLACK,
  burstInProgress,
  cancelBurst,
  hasAltFire,
  isBurstWeapon,
  noteShot,
  shotCadenceOk,
  shotRounds,
  stepBurstTrigger,
  triangleDirs
} from '../shared/fireModes.js';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { catalogLootEntries } from '../server/room/loot.js';

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

test('morteros fuera del juego: ni arma, ni botín, ni modelo, ni proyectil', () => {
  for (const id of ['mortar_60mm', 'tatuco']) {
    assert.equal(WEAPONS[id], undefined, id);
    assert.equal(WEAPON_SLOTS.includes(id), false, id);
    assert.equal(LOOT_TYPES[id], undefined, id);
    assert.equal(WEAPON_VARIANTS[id], undefined, id);
    assert.equal(weaponGroupOf(id), null, id);
  }
  assert.equal(EXPLOSIVES.mortar, undefined);
  assert.equal(EXPLOSIVES.tatuco, undefined);
  assert.equal(Object.values(WEAPONS).some((w) => w.deploy === 'mortar'), false);
  assert.equal(fs.existsSync(new URL('../client/js/player/deployAim.js', import.meta.url)), false);
});

test('AK-47 más lenta y con más daño que antes (y sigue siendo distinta de la M4); AWM menos daño y más cadencia', () => {
  const ak = WEAPONS.rifle;
  assert.ok(ak.fireRateMs > 135 && ak.damage > 22, 'AK');
  assert.ok(ak.fireRateMs > WEAPONS.assault_rifle.fireRateMs && ak.damage > WEAPONS.assault_rifle.damage);
  const awm = WEAPONS.sniper;
  assert.ok(awm.damage < 76 && awm.fireRateMs < 1150, 'AWM');
  assert.ok(awm.damage * awm.headshotMult >= 100, 'el AWM sigue tumbando de un tiro a la cabeza');
  assert.ok(awm.damage < 100, 'al cuerpo necesita dos');
});

test('armas nuevas: con su grupo, su balística y su modelo; se recogen y salen en el mapa', () => {
  const expect = {
    sawed_off: 'oneHand', burst_pistol: 'oneHand', rapid_pistol: 'oneHand',
    burst_rifle: 'twoHand', battle_rifle: 'twoHand', drum_shotgun: 'twoHand', heavy_sniper: 'twoHand'
  };
  assert.deepEqual([...WEAPONS_AWAITING_MODEL], [], 'ya no queda ninguna sin modelo');
  const loot = new Set(catalogLootEntries().map((e) => e.type));
  for (const [id, group] of Object.entries(expect)) {
    const w = WEAPONS[id];
    assert.ok(w, id);
    assert.equal(w.id, id);
    assert.equal(weaponGroupOf(id), group, id);
    assert.equal(w.slot, group === 'oneHand' ? 2 : 3, id);
    assert.ok(w.recoilPattern && w.muzzleVelocity > 0 && w.falloffEnd > 0, `${id}: retroceso y balística`);
    assert.equal(WEAPON_SLOTS.includes(id), true, `${id}: en el inventario`);
    assert.equal(loot.has(id), true, `${id}: en el botín`);
    assert.ok(LOOT_TYPES[id], `${id}: tipo de botín`);
  }
});

test('armas nuevas: cada una cumple su papel', () => {
  const W = WEAPONS;
  // Recortada: muy de cerca, mucho daño de golpe y abre más que la 870
  assert.ok(W.sawed_off.pellets * W.sawed_off.damage >= 90 && W.sawed_off.spread > W.shotgun.spread * 1.5 && W.sawed_off.range < W.shotgun.range);
  // Pistola de ráfagas: tres balas por clic y poca pausa
  assert.equal(W.burst_pistol.burst, 3);
  assert.ok(W.burst_pistol.fireRateMs <= 350 && W.burst_pistol.burstIntervalMs < W.pistol.fireRateMs);
  // Pistola rápida: poco daño, algo menos de cadencia que la Makarov y el triángulo en el clic derecho (también más lento)
  assert.ok(W.rapid_pistol.damage < W.pistol.damage && W.rapid_pistol.fireRateMs > W.pistol.fireRateMs);
  assert.ok(W.rapid_pistol.fireRateMs <= W.pistol.fireRateMs * 1.25, 'solo un poco menos de cadencia');
  assert.ok(W.rapid_pistol.altFire.fireRateMs > 420);
  // Armas de ráfagas: menos daño por bala que antes (19)
  assert.ok(W.burst_pistol.damage < 19 && W.burst_rifle.damage < 19);
  assert.ok(hasAltFire(W.rapid_pistol) && W.rapid_pistol.altFire.pellets === 3);
  // Fusil de ráfagas de cuatro; fusil de infantería: más daño por bala y más tiempo entre balas que la AK
  assert.equal(W.burst_rifle.burst, 4);
  assert.ok(W.battle_rifle.damage > W.rifle.damage * 1.5 && W.battle_rifle.fireRateMs > W.rifle.fireRateMs * 1.5);
  // Escopeta de tambor: más cadencia y menos daño por perdigón que la 870
  assert.ok(W.drum_shotgun.auto && W.drum_shotgun.fireRateMs < W.shotgun.fireRateMs / 2 && W.drum_shotgun.damage < W.shotgun.damage);
  // Antimaterial: más daño y menos cadencia que el AWM, tres balas
  assert.ok(W.heavy_sniper.damage > W.sniper.damage && W.heavy_sniper.fireRateMs > W.sniper.fireRateMs);
  assert.equal(W.heavy_sniper.magSize, 3);
  assert.ok(W.heavy_sniper.damage >= 100, 'tumba de un tiro al cuerpo sin blindaje');
});

test('ráfaga (cliente): un clic suelta todas sus balas aunque se suelte el botón, luego la pausa', () => {
  const spec = WEAPONS.burst_rifle;
  const st = {};
  const times = [];
  let pressedOnce = true;
  for (let t = 0; t <= 1000; t += 5) {
    if (stepBurstTrigger(st, t, pressedOnce, spec)) times.push(t);
    pressedOnce = false;
  }
  assert.equal(times.length, 4, `balas ${times}`);
  for (let i = 1; i < 4; i++) assert.ok(Math.abs(times[i] - times[i - 1] - spec.burstIntervalMs) <= 5);
  // Otro clic antes de la pausa no hace nada; después, otra ráfaga
  const last = times[3];
  assert.equal(stepBurstTrigger(st, last + spec.fireRateMs - 10, true, spec), 0);
  assert.equal(stepBurstTrigger(st, last + spec.fireRateMs + 1, true, spec), 1);
  assert.equal(burstInProgress(st), true);
  cancelBurst(st, last + spec.fireRateMs + 2, spec);
  assert.equal(burstInProgress(st), false);
  assert.equal(stepBurstTrigger(st, last + spec.fireRateMs + 60, true, spec), 0, 'tras cortarla, la pausa normal');
});

test('ráfaga (servidor): acepta las balas seguidas de la ráfaga, no una quinta, y otra ráfaga tras la pausa', () => {
  const spec = WEAPONS.burst_rifle;
  const s = { lastShotAt: 0 };
  let t = 10000;
  for (let i = 0; i < 4; i++) {
    assert.equal(shotCadenceOk(spec, s, t), true, `bala ${i + 1}`);
    noteShot(spec, s, t);
    t += spec.burstIntervalMs;
  }
  assert.equal(shotCadenceOk(spec, s, t - spec.burstIntervalMs + spec.burstIntervalMs), false, 'una quinta seguida no');
  const after = t - spec.burstIntervalMs + spec.fireRateMs * CADENCE_SLACK + 1;
  assert.equal(shotCadenceOk(spec, s, after), true, 'otra ráfaga tras la pausa');
  // Un arma normal no cambia: la cadencia de siempre
  const ak = { lastShotAt: 0 };
  noteShot(WEAPONS.rifle, ak, 5000);
  assert.equal(shotCadenceOk(WEAPONS.rifle, ak, 5000 + 60), false);
  assert.equal(shotCadenceOk(WEAPONS.rifle, ak, 5000 + WEAPONS.rifle.fireRateMs), true);
  assert.equal(isBurstWeapon(WEAPONS.rifle), false);
});

test('triángulo: tres balas a la misma distancia del centro, una arriba y dos abajo a los lados', () => {
  for (const dir of [{ x: 0, y: 0, z: 1 }, { x: 0.6, y: 0.3, z: -0.74 }, { x: -1, y: 0, z: 0 }]) {
    const l = Math.hypot(dir.x, dir.y, dir.z);
    const d = { x: dir.x / l, y: dir.y / l, z: dir.z / l };
    const spread = WEAPONS.rapid_pistol.altFire.spreadRad;
    const out = triangleDirs(d, spread);
    for (const v of out) {
      assert.ok(Math.abs(Math.hypot(v.x, v.y, v.z) - 1) < 1e-9);
      assert.ok(Math.abs(Math.acos(Math.min(1, dot(v, d))) - spread) < 1e-6, 'a la misma distancia del centro');
    }
    if (Math.abs(d.y) < 0.5) {
      assert.ok(out[0].y > d.y && out[1].y < d.y && out[2].y < d.y, 'una arriba y dos abajo');
      assert.ok(Math.abs(out[1].y - out[2].y) < 1e-9, 'las de abajo a la misma altura');
    }
  }
  assert.deepEqual(shotRounds(WEAPONS.rapid_pistol, true, 21), { rounds: 3, pellets: 3 });
  assert.deepEqual(shotRounds(WEAPONS.rapid_pistol, true, 2), { rounds: 2, pellets: 2 }, 'con dos balas salen dos');
  assert.deepEqual(shotRounds(WEAPONS.rapid_pistol, false, 21), { rounds: 1, pellets: 1 });
  assert.deepEqual(shotRounds(WEAPONS.shotgun, true, 6), { rounds: 1, pellets: WEAPONS.shotgun.pellets }, 'sin disparo alterno, el normal');
});

/** Sala con un jugador que lleva un arma nueva (a mano: aún no está en el inventario). */
function room(weapon, mag) {
  const events = [];
  const io = { emit(ev, d) { events.push([ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.phase = 'playing';
  const p = r.createFreshParticipant('p1', 'Uno');
  r.players.set('p1', p);
  Object.assign(p, { x: 0, y: r.map.getTerrainHeightAt(0, 0), z: 0, state: 'ground', alive: true, yaw: 0, equipped: weapon });
  p.weapons[weapon] = { unlocked: true, mag, reserve: 0 };
  const shoot = (alt, at) => {
    const real = Date.now;
    Date.now = () => at;
    try {
      r.executeAuthoritativeShot(p, { x: 0, y: p.y + 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, weapon, 1, null, null, 0, alt);
    } finally {
      Date.now = real;
    }
  };
  return { r, p, events, shoot };
}
const shots = (events) => events.filter(([ev]) => ev === S2C.SHOT_FIRED).map(([, d]) => d);

test('servidor: el disparo en triángulo de la pistola rápida gasta tres balas y saca tres trazadoras', () => {
  const { p, events, shoot } = room('rapid_pistol', 21);
  shoot(true, 100000);
  const s = shots(events);
  assert.equal(s.length, 1);
  assert.equal(1 + s[0].extraEnds.length, 3, 'tres balas');
  assert.equal(p.weapons.rapid_pistol.mag, 18);
  // Otro triángulo antes de su cadencia: no
  shoot(true, 100000 + 100);
  assert.equal(shots(events).length, 1);
  shoot(true, 100000 + WEAPONS.rapid_pistol.altFire.fireRateMs);
  assert.equal(shots(events).length, 2);
  // Un arma sin disparo alterno: el alt no cambia nada (una bala)
  const n = room('pistol', 15);
  n.p.weapons.pistol.unlocked = true;
  n.shoot(false, 200000);
  assert.equal(n.p.weapons.pistol.mag, 14);
});

test('servidor: la pistola de ráfagas acepta sus tres balas seguidas', () => {
  const spec = WEAPONS.burst_pistol;
  const { p, events, shoot } = room('burst_pistol', spec.magSize);
  for (let i = 0; i < 4; i++) shoot(false, 300000 + i * spec.burstIntervalMs);
  assert.equal(shots(events).length, 3, 'la cuarta seguida no');
  assert.equal(p.weapons.burst_pistol.mag, spec.magSize - 3);
});

test('cliente: el clic derecho dispara con la pistola rápida y apunta con las demás; la petición lleva `alt`', () => {
  const input = fs.readFileSync(new URL('../client/js/core/input.js', import.meta.url), 'utf8');
  assert.match(input, /hasAltFire\(WEAPONS\[this\.equipped\]\)\) this\.pendingAltShot = true;\s*else this\.aimingZoom = true;/);
  const weapons = fs.readFileSync(new URL('../client/js/player/weapons.js', import.meta.url), 'utf8');
  assert.match(weapons, /slot\.alt = this\.fireAltShot === true;/);
  assert.match(weapons, /stepBurstTrigger\(st, nowMs, trigger, wSpec\)/);
  const validation = fs.readFileSync(new URL('../server/validation.js', import.meta.url), 'utf8');
  assert.match(validation, /alt: p\.alt === true/);
  // Teclas: 3 y 4 las principales, 5 las bombas
  assert.match(input, /code === 'Digit3'\) this\.selectPrimarySlot\(0\)/);
  assert.match(input, /code === 'Digit4'\) this\.selectPrimarySlot\(1\)/);
  assert.match(input, /code === 'Digit5'\) this\.selectOrCycleThrowable\(\)/);
});
