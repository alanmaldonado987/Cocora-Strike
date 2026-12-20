// Mejoras de armas: miras (accesorios), balística (caída de bala), retroceso por arma, balance de daño por clase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  WEAPONS,
  LOOT_TYPES,
  BALLISTICS_CONFIG,
  RECOIL_PATTERNS,
  WEAPON_FEEL_CONFIG,
  stepRecoilSpring
} from '../shared/mapData.js';
import {
  createBulletPath,
  computeBulletPath,
  damageFalloffMult,
  bulletDropAt,
  bulletTimeOfFlight
} from '../shared/ballistics.js';
import {
  SIGHTS,
  SNIPER_ZOOMS,
  ATTACHABLE_SIGHT_IDS,
  compatibleSights,
  isSightCompatible,
  bestSight,
  nextSight,
  adsFovForSight,
  fovForMagnification,
  sightIdFromLootType,
  sightLootType,
  RETICLES
} from '../shared/sights.js';
import { computeRecoilKick, applyRecoilShot, RECOIL_BURST_RESET_SEC } from '../shared/recoil.js';
import { GameRoom } from '../server/gameRoom.js';
import { sightCatalogEntries, pickSightLootType } from '../server/room/loot.js';
import { RETICLE_SVG } from '../client/js/ui/reticles.js';
import { findOpenField } from './helpers/mapSpots.js';

const FIREARMS = ['pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'hmg_m2'];

// ---------- Balance por clase ----------

/** Tiempo para matar a 100 PV en el cuerpo a corta distancia (ms). */
function bodyTtk(id, hp = 100) {
  const w = WEAPONS[id];
  const shots = Math.ceil(hp / w.damage - 1e-9);
  return { shots, ms: (shots - 1) * w.fireRateMs };
}

test('balance: TTK al cuerpo por clase dentro de los objetivos', () => {
  const inRange = (id, lo, hi) => {
    const { ms } = bodyTtk(id);
    assert.ok(ms >= lo && ms <= hi, `${id}: ${ms} ms fuera de ${lo}-${hi}`);
  };
  inRange('smg', 400, 480);
  inRange('assault_rifle', 480, 560);
  inRange('rifle', 480, 600);
  inRange('lmg_m60', 440, 500);
  inRange('hmg_m2', 280, 340);
  assert.ok(bodyTtk('rifle').ms > bodyTtk('assault_rifle').ms, 'el AK es más lento que el M4');
  assert.ok(WEAPONS.rifle.damage > WEAPONS.assault_rifle.damage, 'el AK pega más fuerte por bala');
  assert.ok(bodyTtk('pistol').shots >= 3 && bodyTtk('pistol').shots <= 4);
  assert.equal(bodyTtk('revolver').shots, 3);
  assert.equal(bodyTtk('sniper').shots, 2);
  assert.ok(WEAPONS.sniper.damage * WEAPONS.sniper.headshotMult >= 100, 'sniper: cabeza = 1 disparo');
});

test('balance: todas las armas de fuego tienen balística, caída de daño y patrón de retroceso', () => {
  for (const id of FIREARMS) {
    const w = WEAPONS[id];
    assert.ok(w.muzzleVelocity > 0, `${id} muzzleVelocity`);
    assert.ok([12.5, 13.2, 14.5].includes(w.bulletGravity), `${id} bulletGravity (tabla 2.2 B)`);
    assert.ok(w.armorPen > 0 && w.armorPen < 1 && w.drawMs > 0 && w.penPower >= 0, `${id} armorPen, drawMs, penPower`);
    assert.ok(w.zeroRange > 0 && w.zeroRange <= w.range, `${id} zeroRange`);
    assert.ok(w.falloffEnd >= w.falloffStart, `${id} falloff`);
    assert.ok(w.minDamageMult > 0 && w.minDamageMult <= 1);
    assert.equal(w.recoilPattern, RECOIL_PATTERNS[id]);
  }
  assert.equal(WEAPONS.sniper.minDamageMult, 0.88, 'el francotirador casi no pierde daño con la distancia');
  assert.ok(WEAPONS.shotgun.minDamageMult < WEAPONS.smg.minDamageMult && WEAPONS.smg.minDamageMult < WEAPONS.assault_rifle.minDamageMult);
  assert.equal(WEAPONS.assault_rifle.muzzleVelocity, 740);
  assert.equal(WEAPONS.rifle.muzzleVelocity, 610);
  assert.ok(WEAPONS.hmg_m2.armorPen > WEAPONS.sniper.armorPen && WEAPONS.sniper.armorPen > WEAPONS.pistol.armorPen);
});

// ---------- Balística ----------

test('balística: caída de daño lineal entre falloffStart y falloffEnd', () => {
  const w = WEAPONS.smg;
  assert.equal(damageFalloffMult(w, 0), 1);
  assert.equal(damageFalloffMult(w, w.falloffStart), 1);
  assert.equal(damageFalloffMult(w, w.falloffEnd), w.minDamageMult);
  assert.equal(damageFalloffMult(w, 1e6), w.minDamageMult);
  const mid = damageFalloffMult(w, (w.falloffStart + w.falloffEnd) / 2);
  assert.ok(Math.abs(mid - (1 + w.minDamageMult) / 2) < 1e-9);
  assert.equal(damageFalloffMult(WEAPONS.sniper, 100), 1);
  assert.equal(damageFalloffMult(WEAPONS.sniper, 500), WEAPONS.sniper.minDamageMult);
  assert.equal(damageFalloffMult(WEAPONS.fists, 3), 1, 'sin parámetros: sin caída');
});

test('balística: la trayectoria es una parábola que cae por debajo de la línea de mira lejos del cero', () => {
  const path = createBulletPath();
  const w = WEAPONS.assault_rifle;
  computeBulletPath(0, 10, 0, 0, 0, 1, w, path);
  assert.ok(path.count >= BALLISTICS_CONFIG.minSegments && path.count <= BALLISTICS_CONFIG.maxSegments);
  assert.equal(path.pts[0], 0);
  assert.equal(path.pts[1], 10);
  const k = path.count * 3;
  const endZ = path.pts[k + 2];
  const endY = path.pts[k + 1];
  assert.ok(endZ > 0.9 * w.range && endZ <= w.range + 1e-6, 'avanza hasta el alcance');
  assert.ok(endY < 10, 'al final del alcance la bala cae bajo la línea de mira');
  // El punto final coincide con la fórmula de caída
  assert.ok(Math.abs(endY - (10 + bulletDropAt(w, endZ))) < 0.05);
  // Y la caída nunca decrece al alejarse más allá de la distancia de cero
  assert.ok(bulletDropAt(w, w.zeroRange) > -1e-9 && bulletDropAt(w, w.zeroRange) < 1e-9, 'cruza la línea de mira a zeroRange');
  assert.ok(bulletDropAt(w, 200) < bulletDropAt(w, 150));
  assert.ok(bulletDropAt(w, 20) > 0, 'antes del cero la bala va ligeramente por encima');
  assert.ok(path.flightTime > 0 && path.flightTime < 1);
  assert.ok(Math.abs(bulletTimeOfFlight(w, w.muzzleVelocity) - 1) < 1e-9);
});

test('balística: más lenta cae más y el francotirador cae menos que la pistola a la misma distancia', () => {
  const dist = 100;
  assert.ok(bulletDropAt(WEAPONS.pistol, dist) < bulletDropAt(WEAPONS.sniper, dist));
  assert.ok(bulletDropAt(WEAPONS.rifle, 250) < bulletDropAt(WEAPONS.assault_rifle, 250), 'AK (610 m/s) cae más que M4 (740 m/s)');
});

test('balística: armas sin velocidad de boca (machete, bots sin compensar) dan un tramo recto', () => {
  const path = createBulletPath();
  computeBulletPath(1, 2, 3, 0, 1, 0, { range: 50 }, path);
  assert.equal(path.count, 1);
  assert.equal(path.pts[3], 1);
  assert.equal(path.pts[4], 52);
  assert.equal(path.totalLen, 50);
});

test('balística: la polilínea es continua y reutiliza el mismo buffer (sin asignar por disparo)', () => {
  const path = createBulletPath();
  const buf = path.pts;
  for (const id of FIREARMS) {
    computeBulletPath(0, 5, 0, 0.6, 0.1, 0.79, WEAPONS[id], path);
    assert.equal(path.pts, buf);
    let len = 0;
    for (let i = 0; i < path.count; i++) {
      const a = i * 3;
      len += Math.hypot(path.pts[a + 3] - path.pts[a], path.pts[a + 4] - path.pts[a + 1], path.pts[a + 5] - path.pts[a + 2]);
    }
    assert.ok(Math.abs(len - path.totalLen) < 1e-6, `${id} longitud`);
    assert.ok(Math.abs(path.totalLen - WEAPONS[id].range) < WEAPONS[id].range * 0.02, `${id} alcance`);
  }
});

function openFieldRoom() {
  const io = { emit() {}, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.phase = 'playing';
  return room;
}

test('servidor: la caída de daño por distancia reduce el daño de un disparo real', () => {
  const room = openFieldRoom();
  const shooter = room.createFreshParticipant('a', 'A');
  const near = room.createFreshParticipant('b', 'B');
  const far = room.createFreshParticipant('c', 'C');
  // Campo abierto al norte (sin muros ni árboles en los primeros 10 m), dos blancos a distinta distancia
  const { x: sx, z: sz } = findOpenField(room.map, { len: 10, halfW: 4 });
  const sy = room.map.getTerrainHeightAt(sx, sz);
  Object.assign(shooter, { alive: true, state: 'ground', x: sx, y: sy, z: sz, equipped: 'smg' });
  shooter.weapons.smg.unlocked = true;
  shooter.weapons.smg.mag = 30;
  const place = (t, dx, dz) => {
    const ty = room.map.getTerrainHeightAt(sx + dx, sz + dz);
    Object.assign(t, { alive: true, state: 'ground', x: sx + dx, y: ty, z: sz + dz });
    room.players.set(t.id, t);
    return ty;
  };
  room.players.set('a', shooter);
  const eye = { x: sx, y: sy + 1.64, z: sz };

  const nearY = place(near, 0, 8);
  const hp0 = near.hp;
  room.executeAuthoritativeShot(shooter, eye, { x: 0, y: nearY + 0.9 - eye.y, z: 8 }, 'smg', 1, null);
  const nearDmg = hp0 - near.hp;
  assert.ok(nearDmg >= WEAPONS.smg.damage - 1, `cuerpo a cuerpo ~daño completo (${nearDmg})`);

  room.players.delete('b');
  const farDist = WEAPONS.smg.falloffEnd - 5;
  const farY = place(far, 0, farDist);
  const hpF = far.hp;
  shooter.lastShotAt = 0;
  // Se apunta algo por encima: la trayectoria con caída compensada del subfusil a esa distancia
  const aimY = farY + 0.9 + 0.35 - eye.y;
  room.executeAuthoritativeShot(shooter, eye, { x: 0, y: aimY, z: farDist }, 'smg', 1, null);
  const farDmg = hpF - far.hp;
  if (farDmg > 0) {
    assert.ok(farDmg < nearDmg, `a ${farDist} m el daño baja (${farDmg} < ${nearDmg})`);
    assert.ok(farDmg >= Math.round(WEAPONS.smg.damage * WEAPONS.smg.minDamageMult) - 1);
  }
});

// ---------- Miras ----------

test('miras: definiciones completas, retículas válidas y botín por cada accesorio', () => {
  assert.deepEqual(ATTACHABLE_SIGHT_IDS, ['red_dot', 'reflex', 'holo', 'x1_5', 'x2', 'x2_5', 'x3', 'x4', 'night']);
  const reticles = new Set();
  for (const id of ATTACHABLE_SIGHT_IDS) {
    const s = SIGHTS[id];
    assert.ok(RETICLES.includes(s.reticle), `${id} retícula`);
    assert.ok(RETICLE_SVG[s.reticle] && RETICLE_SVG[s.reticle].length > 20, `${id} svg`);
    reticles.add(s.reticle);
    const loot = LOOT_TYPES[sightLootType(id)];
    assert.ok(loot, `${id} en LOOT_TYPES`);
    assert.equal(loot.autoPickup, false);
    assert.equal(sightIdFromLootType(loot.id), id);
  }
  assert.equal(reticles.size, 9, 'nueve formas distintas');
  assert.equal(SIGHTS.reflex.reticle, 'reflex');
  assert.equal(SIGHTS.x1_5.magnification, 1.5);
  assert.equal(SIGHTS.x2.magnification, 2);
  assert.ok(RETICLE_SVG.sniper);
  assert.equal(sightIdFromLootType('pistol'), null);
  assert.equal(sightIdFromLootType('sight_iron'), null);
  assert.ok(SIGHTS.night.nightVision && !SIGHTS.x3.nightVision);
  assert.equal(SIGHTS.red_dot.magnification, 1);
  assert.equal(SIGHTS.holo.magnification, 1.25);
});

test('miras: compatibilidad por arma', () => {
  assert.deepEqual([...compatibleSights('pistol')], ['red_dot', 'reflex']);
  assert.deepEqual([...compatibleSights('revolver')], ['red_dot', 'reflex']);
  assert.deepEqual([...compatibleSights('shotgun')], ['red_dot', 'reflex']);
  assert.deepEqual([...compatibleSights('smg')], ['red_dot', 'reflex', 'holo', 'x1_5', 'x2']);
  assert.ok(!isSightCompatible('smg', 'x4'));
  for (const w of ['assault_rifle', 'rifle', 'lmg_m60']) {
    for (const id of ATTACHABLE_SIGHT_IDS) assert.ok(isSightCompatible(w, id), `${w} ${id}`);
  }
  for (const w of ['fists', 'throwable', 'hmg_m2', 'rocket_launcher', 'mortar_60mm']) assert.equal(compatibleSights(w).length, 0, w);
  assert.ok(!isSightCompatible('shotgun', 'x3'));
  assert.ok(!isSightCompatible('pistol', 'holo'));
});

test('miras: la mejor mira se monta sola y la tecla de cambio rota entre las que se tienen', () => {
  assert.equal(bestSight('assault_rifle', {}), 'iron');
  assert.equal(bestSight('assault_rifle', { red_dot: true }), 'red_dot');
  assert.equal(bestSight('assault_rifle', { red_dot: true, x3: true, holo: true }), 'x3');
  assert.equal(bestSight('pistol', { x4: true, red_dot: true }), 'red_dot', 'ignora las incompatibles');
  assert.equal(bestSight('pistol', { x4: true }), 'iron');
  const owned = { red_dot: true, x3: true };
  assert.equal(nextSight('rifle', owned, 'x3'), 'iron');
  assert.equal(nextSight('rifle', owned, 'iron'), 'red_dot');
  assert.equal(nextSight('rifle', owned, 'red_dot'), 'x3');
  assert.equal(nextSight('pistol', { red_dot: true }, 'red_dot'), 'iron');
  assert.equal(nextSight('fists', owned, 'iron'), 'iron');
});

test('miras: FOV al apuntar según los aumentos y el francotirador con dos niveles', () => {
  const ar = WEAPONS.assault_rifle.adsFov;
  assert.equal(adsFovForSight('iron', ar), ar);
  assert.equal(adsFovForSight('red_dot', ar), ar);
  assert.ok(adsFovForSight('holo', ar) < ar);
  const f25 = adsFovForSight('x2_5', ar);
  const f3 = adsFovForSight('x3', ar);
  const f4 = adsFovForSight('x4', ar);
  assert.ok(f25 > f3 && f3 > f4 && f4 < ar, `${f25} ${f3} ${f4}`);
  assert.equal(adsFovForSight('night', ar), f3, 'la visión nocturna es 3x');
  // la relación de tangentes duplica los aumentos
  const t = (deg) => Math.tan((deg * Math.PI) / 360);
  assert.ok(Math.abs(t(fovForMagnification(60, 2)) * 2 - t(60)) < 1e-9);
  assert.equal(SNIPER_ZOOMS.length, 2);
  assert.equal(SNIPER_ZOOMS[0].fov, WEAPONS.sniper.adsFov);
  assert.ok(SNIPER_ZOOMS[1].fov < SNIPER_ZOOMS[0].fov);
});

test('miras: el botín de miras es más raro para las ópticas potentes y garantiza una de cada tipo', () => {
  const entries = sightCatalogEntries();
  const types = new Set(entries.map((e) => e.type));
  for (const id of ATTACHABLE_SIGHT_IDS) assert.ok(types.has(sightLootType(id)), id);
  const count = (id) => entries.filter((e) => e.type === sightLootType(id)).length;
  assert.ok(count('red_dot') > count('x4'));
  assert.ok(SIGHTS.red_dot.lootWeight > SIGHTS.x4.lootWeight && SIGHTS.x4.lootWeight > SIGHTS.night.lootWeight);
  // Muestreo: el punto rojo sale más que la visión nocturna
  const tally = {};
  for (let i = 0; i < 4000; i++) {
    const t = pickSightLootType((i + 0.5) / 4000);
    tally[t] = (tally[t] || 0) + 1;
  }
  assert.ok(tally[sightLootType('red_dot')] > tally[sightLootType('night')] * 3);
});

test('miras: recogerla la guarda en el inventario de accesorios y no se duplica; práctica las da todas', () => {
  const room = openFieldRoom();
  const p = room.createFreshParticipant('p1', 'Uno');
  room.players.set('p1', p);
  const item = room.createLootItem(sightLootType('x3'), 0, 0, 0, false);
  assert.equal(room.applyLootToPlayer(p, item), true);
  assert.equal(p.attachments.x3, true);
  const again = room.createLootItem(sightLootType('x3'), 0, 0, 0, false);
  assert.equal(room.applyLootToPlayer(p, again), false, 'ya la tiene: se queda en el suelo');
  room.givePracticeArsenal(p);
  for (const id of ATTACHABLE_SIGHT_IDS) assert.equal(p.attachments[id], true, id);
});

// ---------- Retroceso ----------

test('retroceso: cada arma tiene su carácter (AK sube y deriva a la derecha, M4 más recto, SMG tiembla, sniper un golpe)', () => {
  const out = { pitch: 0, yaw: 0 };
  const kick = (id, idx = 0, ads = false, crouch = false, rand = 0) => ({ ...computeRecoilKick(RECOIL_PATTERNS[id], idx, ads, crouch, rand, out) });
  const ak = kick('rifle', 3);
  const m4 = kick('assault_rifle', 3);
  assert.ok(ak.pitch > m4.pitch, 'el AK sube más');
  assert.ok(ak.yaw < 0 && Math.abs(ak.yaw) > Math.abs(m4.yaw) * 2, 'el AK deriva claramente a la derecha (yaw negativo)');
  assert.ok(kick('sniper').pitch > 3 * kick('assault_rifle').pitch, 'sniper: un golpe grande');
  assert.ok(kick('smg').pitch < kick('assault_rifle').pitch, 'SMG: patada pequeña');
  // El SMG tiene mucha dispersión lateral aleatoria
  assert.ok(Math.abs(kick('smg', 0, false, false, 1).yaw - kick('smg', 0, false, false, -1).yaw) > 0.5 * kick('smg').pitch);
  // Primer disparo fuerte y trepada en ráfaga
  assert.ok(kick('rifle', 0).pitch > kick('rifle', 1).pitch * 1.1 || RECOIL_PATTERNS.rifle.firstShotMult >= 1.3);
  assert.ok(kick('lmg_m60', 10).pitch > kick('lmg_m60', 1).pitch * 1.5, 'la ametralladora trepa');
  assert.ok(kick('hmg_m2', 10).pitch > kick('hmg_m2', 1).pitch * 1.5);
  // Reducción al apuntar y agachado
  const base = kick('rifle', 2).pitch;
  assert.ok(kick('rifle', 2, true).pitch < base);
  assert.ok(kick('rifle', 2, false, true).pitch < base);
  assert.ok(kick('rifle', 2, true, true).pitch < kick('rifle', 2, true).pitch);
});

test('retroceso: una ráfaga acumula hasta el tope, se reinicia tras una pausa y fija la recuperación del arma', () => {
  const st = { targetPitch: 0, targetYaw: 0, pitch: 0, pitchVel: 0, yaw: 0, yawVel: 0 };
  const pat = RECOIL_PATTERNS.rifle;
  const firsts = [];
  for (let i = 0; i < 30; i++) {
    applyRecoilShot(st, pat, false, false, 0);
    firsts.push(st.targetPitch);
    stepRecoilSpring(st, 0.05, WEAPON_FEEL_CONFIG); // 50 ms entre disparos (menor que el reinicio)
  }
  assert.ok(st.shots >= 30);
  assert.ok(Math.max(...firsts) <= pat.maxPitch + 1e-9);
  assert.equal(st.recover, pat.recovery);
  // Pausa larga: la siguiente bala vuelve a ser la primera
  for (let t = 0; t < RECOIL_BURST_RESET_SEC + 0.1; t += 0.02) stepRecoilSpring(st, 0.02, WEAPON_FEEL_CONFIG);
  applyRecoilShot(st, pat, false, false, 0);
  assert.equal(st.shots, 1);
});

test('retroceso: stepRecoilSpring converge, respeta la velocidad de recuperación por arma y no crea objetos', () => {
  const run = (recover) => {
    const st = { targetPitch: 0.1, targetYaw: 0, pitch: 0, pitchVel: 0, yaw: 0, yawVel: 0, recover };
    let frames = 0;
    while (st.targetPitch > 0 && frames < 600) {
      stepRecoilSpring(st, 1 / 60, WEAPON_FEEL_CONFIG);
      frames++;
    }
    return frames;
  };
  assert.ok(run(1.35) < run(0.6), 'pistola (recuperación rápida) vuelve antes que la LMG');
  const st = { targetPitch: 0.08, targetYaw: -0.03, pitch: 0, pitchVel: 0, yaw: 0, yawVel: 0 };
  const keys = Object.keys(st).length;
  for (let i = 0; i < 200; i++) stepRecoilSpring(st, 1 / 60, WEAPON_FEEL_CONFIG);
  assert.ok(Math.abs(st.pitch) < 1e-3 && Math.abs(st.yaw) < 1e-3);
  assert.ok(Object.keys(st).length <= keys + 1, 'solo añade el contador sinceShot');
});

// ---------- Recarga ----------

test('recarga: empieza y termina en el guardamanos, sin saltos, y la escopeta mete cartuchos uno a uno', async () => {
  const { sampleReloadMotion, createReloadSample } = await import('../client/js/player/reloadMotion.js');
  const forend = { x: 0, y: -0.035, z: 0.25 };
  const muzzle = { x: 0, y: 0.04, z: 0.5 };
  for (const id of ['pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60']) {
    const out = createReloadSample();
    sampleReloadMotion(id, 0, forend, muzzle, out);
    assert.deepEqual(out.hand, forend, `${id} inicio`);
    assert.ok(Math.abs(out.tiltZ) < 1e-9 && Math.abs(out.tiltX) < 1e-9, `${id} sin inclinación al empezar`);
    const prev = { x: out.hand.x, y: out.hand.y, z: out.hand.z, tz: out.tiltZ, tx: out.tiltX };
    let maxJump = 0;
    let maxTilt = 0;
    for (let i = 1; i <= 2000; i++) {
      sampleReloadMotion(id, i / 2000, forend, muzzle, out);
      maxJump = Math.max(maxJump, Math.hypot(out.hand.x - prev.x, out.hand.y - prev.y, out.hand.z - prev.z));
      maxTilt = Math.max(maxTilt, Math.abs(out.tiltZ - prev.tz), Math.abs(out.tiltX - prev.tx));
      prev.x = out.hand.x; prev.y = out.hand.y; prev.z = out.hand.z; prev.tz = out.tiltZ; prev.tx = out.tiltX;
    }
    assert.ok(maxJump < 0.02, `${id}: salto de mano ${maxJump}`);
    assert.ok(maxTilt < 0.02, `${id}: salto de inclinación ${maxTilt}`);
    assert.ok(Math.hypot(out.hand.x - forend.x, out.hand.y - forend.y, out.hand.z - forend.z) < 1e-9, `${id} final`);
  }
  // Escopeta: el cartucho aparece en la mano varias veces (un ciclo por cartucho)
  const out = createReloadSample();
  let rises = 0;
  let was = false;
  for (let i = 0; i <= 1000; i++) {
    sampleReloadMotion('shotgun', i / 1000, forend, muzzle, out);
    if (out.shellInHand && !was) rises++;
    was = out.shellInHand;
  }
  assert.ok(rises >= 4, `ciclos de cartucho: ${rises}`);
});
