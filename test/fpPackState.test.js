// test/fpPackState.test.js
// Máquina de estados de los packs de primera persona (client/js/player/fpPackState.js): traduce los eventos de juego
// (equipar, disparar, recargar, cambiar de arma) a qué clip del pack suena, en qué instante y a qué velocidad. Lógica
// pura: el rig (fpPackRig.js) la aplica al AnimationMixer.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createPackState,
  packEquip,
  packFire,
  packReload,
  packReloadEnd,
  packStep,
  reloadClipFor,
  reloadPhases,
  PACK_FADE,
  PACK_PHASE_MAX_SPEED,
  PACK_DRAW_MAX_S,
  PACK_DRAW_MAX_SPEED,
  PACK_DRAW_LOCK,
  PACK_DRAW_LOCK_S,
  PACK_MIN_SPEED,
  PACK_TIMING,
  packAim,
  fpViewFor,
  fpDrawnView,
  FP_WAIT_FALLBACK_MS
} from '../client/js/player/fpPackState.js';
import { ironSightLine } from '../client/js/player/fpPackSight.js';
import { planReload } from '../shared/reloadPlan.js';
import fs from 'node:fs';
import { WEAPONS } from '../shared/config.js';

/** Duraciones (s) de los clips de cada pack (las de client/assets/models/fp/packs.json). */
const M4 = { draw: 1.033, idle: 1, fire: 0.8, reload: 3.633, reload_empty: 3.767, holster: 0.567 };
const AKM = { idle: 1, reload: 4.333 };
/** Escopeta y revólver de DJMaesen: recarga por fases (preparar / abrir, un cartucho en bucle, final / bombeo / cerrar). */
const SHOTGUN = { draw: 0.7, idle: 1, fire: 0.867, reload: 1.533, reload_start: 0.266, reload_insert: 1.067, reload_end: 0.2, reload_pump: 0.634, holster: 0.333 };
const REVOLVER = { draw: 1.2, idle: 1, fire: 0.467, reload: 6.933, reload_open: 1.2, reload_insert: 0.766, reload_close: 1.133, holster: 0.4 };
const SNIPER = { draw: 1.7, idle: 1, fire: 2, reload: 1.5, reload_empty: 3.133, holster: 0.3 };
const PISTOL = { draw: 1.6, idle: 1, fire: 0.4, reload: 2.367, reload_empty: 2.7, holster: 0.333 };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

/** Avanza `sec` segundos en pasos de 1/60 s. */
function run(s, clips, sec, progress = -1) {
  const n = Math.round(sec * 60);
  for (let i = 0; i < n; i++) packStep(s, clips, 1 / 60, progress);
  return s;
}

test('equipar: sacar (draw) una vez desde el principio y después quieto en bucle', () => {
  const s = createPackState();
  packEquip(s, 'assault_rifle', M4);
  assert.equal(s.slot, 'assault_rifle');
  assert.equal(s.clip, 'draw');
  assert.equal(s.time, 0);
  assert.equal(s.loop, false);
  assert.equal(s.fade, 0, 'al equipar se corta sin fundido');
  assert.equal(s.codeDraw, false);
  // El sacar del M4 (1.033 s) se acelera a PACK_DRAW_MAX_S
  assert.ok(near(s.speed, M4.draw / PACK_DRAW_MAX_S));
  run(s, M4, 0.3);
  assert.equal(s.clip, 'draw');
  assert.ok(near(s.time, 0.3 * s.speed, 1e-6));
  run(s, M4, PACK_DRAW_MAX_S - 0.3 + 0.05);
  assert.equal(s.clip, 'idle');
  assert.equal(s.loop, true);
  assert.ok(s.fade > 0, 'de sacar a quieto con fundido corto');
  // El quieto se repite sin salir nunca
  run(s, M4, 5);
  assert.equal(s.clip, 'idle');
  assert.ok(s.time >= 0 && s.time < M4.idle);
});

test('equipar un pack sin clip de sacar (AKM): quieto desde el principio y el sacar lo hace el código', () => {
  const s = createPackState();
  packEquip(s, 'rifle', AKM);
  assert.equal(s.clip, 'idle');
  assert.equal(s.loop, true);
  assert.equal(s.codeDraw, true);
});

test('disparar: el clip fire arranca de 0 en cada tiro (fuego automático sin tartamudeo) y vuelve a quieto', () => {
  const s = createPackState();
  packEquip(s, 'assault_rifle', M4);
  run(s, M4, 1.2);
  assert.equal(packFire(s, M4), true);
  assert.equal(s.clip, 'fire');
  assert.equal(s.time, 0);
  assert.equal(s.fade, PACK_FADE.fire);
  // Ráfaga a 600 disparos/min (M4: un tiro cada 100 ms): cada tiro reinicia el clip y cambia el número de serie
  // (el rig alterna dos acciones del mismo clip con un fundido muy corto: nunca salta de golpe)
  let serial = s.serial;
  for (let k = 0; k < 10; k++) {
    run(s, M4, WEAPONS.assault_rifle.fireRateMs / 1000);
    assert.equal(s.clip, 'fire');
    assert.ok(s.time > 0.09 && s.time < 0.11, `tiempo ${s.time}`);
    packFire(s, M4);
    assert.equal(s.time, 0);
    assert.equal(s.serial, serial + 1);
    serial = s.serial;
  }
  run(s, M4, 1);
  assert.equal(s.clip, 'idle');
});

test('disparar mientras el arma sube (el principio del sacar) no lo corta; después sí', () => {
  const s = createPackState();
  packEquip(s, 'assault_rifle', M4);
  run(s, M4, 0.1);
  const serial = s.serial;
  assert.equal(packFire(s, M4), false);
  assert.equal(s.clip, 'draw');
  assert.equal(s.serial, serial);
  run(s, M4, PACK_DRAW_MAX_S * PACK_DRAW_LOCK);
  assert.equal(packFire(s, M4), true);
  assert.equal(s.clip, 'fire');
});

test('sacar largo (pistola, francotirador: suben y comprueban la recámara): como mucho PACK_DRAW_MAX_SPEED y el bloqueo del disparo solo mientras sube', () => {
  for (const [slot, clips] of [['pistol', PISTOL], ['sniper', SNIPER], ['revolver', REVOLVER]]) {
    const s = createPackState();
    packEquip(s, slot, clips);
    assert.equal(s.clip, 'draw');
    assert.ok(s.speed <= PACK_DRAW_MAX_SPEED + 1e-12 && s.speed >= 1, `${slot}: velocidad ${s.speed}`);
    // Las armas suben en los primeros ~0.3 s del clip: después un disparo ya corta el sacar
    assert.ok(PACK_DRAW_LOCK_S <= 0.3 + 1e-9);
    run(s, clips, (PACK_DRAW_LOCK_S + 0.02) / s.speed);
    assert.equal(packFire(s, clips), true, `${slot}: tras subir ya dispara con su clip`);
  }
  // Uno corto (escopeta 0.7 s, cuchillos) no se acelera ni se frena
  const sg = createPackState();
  packEquip(sg, 'shotgun', SHOTGUN);
  assert.equal(sg.speed, 1);
});

test('apuntar durante el sacar: tras subir el arma corta la comprobación de la recámara y queda quieta; antes, no', () => {
  const s = createPackState();
  packEquip(s, 'pistol', PISTOL);
  run(s, PISTOL, 0.05);
  assert.equal(packAim(s, PISTOL), false, 'aún sube');
  assert.equal(s.clip, 'draw');
  run(s, PISTOL, PACK_DRAW_LOCK_S / s.speed);
  const serial = s.serial;
  assert.equal(packAim(s, PISTOL), true);
  assert.equal(s.clip, 'idle');
  assert.equal(s.fade, PACK_FADE.idle);
  assert.ok(s.serial > serial);
  // Sin sacar en curso no hace nada (disparando, recargando o quieto)
  assert.equal(packAim(s, PISTOL), false);
  packFire(s, PISTOL);
  assert.equal(packAim(s, PISTOL), false);
  assert.equal(s.clip, 'fire');
  // Pack sin sacar (AKM, lo hace el código): nada
  const ak = createPackState();
  packEquip(ak, 'rifle', AKM);
  assert.equal(packAim(ak, AKM), false);
});

test('disparar con un pack sin clip de disparo (AKM): no cambia de clip (retroceso por código)', () => {
  const s = createPackState();
  packEquip(s, 'rifle', AKM);
  const serial = s.serial;
  assert.equal(packFire(s, AKM), false);
  assert.equal(s.clip, 'idle');
  assert.equal(s.serial, serial);
});

test('recarga táctica o en vacío según el plan: el tramo del clip con movimiento (PACK_TIMING) en la duración del servidor', () => {
  for (const [slot, clips] of [['assault_rifle', M4], ['rifle', AKM], ['pistol', PISTOL]]) {
    for (const plan of [planReload(slot, 5, 10), planReload(slot, 0, 10)]) {
      const wins = PACK_TIMING[slot].reload[plan.kind];
      const phases = reloadPhases(plan, clips, slot);
      assert.ok(phases, `${slot}/${plan.kind}: por tramos`);
      assert.equal(phases.length, wins.length);
      const clip = reloadClipFor(plan, clips);
      const total = wins.reduce((a, w) => a + w[2] - w[1], 0);
      const sec = plan.durationMs / 1000;
      const anchored = wins.some((w) => w[3] === 'magIn');
      for (const [i, ph] of phases.entries()) {
        assert.equal(ph.clip, clip);
        assert.equal(ph.t0, wins[i][1]);
        assert.equal(ph.t1, wins[i][2]);
        // Sin ancla: la misma velocidad en todos los tramos (con ancla, ver la prueba del AKM)
        if (!anchored) assert.ok(near((ph.t1 - ph.t0) / ((ph.to - ph.from) * sec), total / sec, 1e-9));
      }
      const s = createPackState();
      packEquip(s, slot, clips);
      run(s, clips, 1.5);
      assert.equal(packReload(s, clips, plan), true);
      assert.equal(s.clip, clip);
      assert.ok(near(s.time, wins[0][1]), 'arranca donde empieza a moverse');
      if (!anchored) assert.ok(near(s.speed, total / sec, 1e-9));
      packStep(s, clips, 1 / 60, 1);
      assert.ok(near(s.time, wins[wins.length - 1][2], 1e-9), 'acaba donde vuelve a quieto');
      packReloadEnd(s, clips);
      assert.equal(s.fade, PACK_FADE.idle);
    }
  }
  // AKM táctica: sin la manija de carga (la recámara ya tiene bala): salta del cargador metido a la vuelta
  const akTac = PACK_TIMING.rifle.reload.tactical;
  assert.equal(akTac.length, 2);
  assert.ok(akTac[0][2] < akTac[1][1]);
});

test('AKM: el cargador se ve metido justo cuando el servidor suma las balas (magIn del plan), en táctica y en vacío', () => {
  for (const mag of [5, 0]) {
    const plan = planReload('rifle', mag, 30 - mag);
    const at = plan.inserts[0].at;
    const wins = PACK_TIMING.rifle.reload[plan.kind];
    const seatIdx = wins.findIndex((w) => w[3] === 'magIn');
    assert.ok(seatIdx >= 0 && seatIdx < wins.length - 1, `${plan.kind}: tramo que acaba con el cargador metido`);
    const seat = wins[seatIdx][2];
    const phases = reloadPhases(plan, AKM, 'rifle');
    assert.ok(near(phases[seatIdx].to, at, 1e-9), `${plan.kind}: el tramo del cargador acaba en magIn (${phases[seatIdx].to} vs ${at})`);
    assert.equal(phases[0].from, 0);
    assert.equal(phases[phases.length - 1].to, 1);
    for (let i = 1; i < phases.length; i++) assert.equal(phases[i].from, phases[i - 1].to);
    // Con el progreso del juego en magIn, el clip está en el cargador metido; un poco antes, aún no
    const s = createPackState();
    packEquip(s, 'rifle', AKM);
    packReload(s, AKM, plan);
    packStep(s, AKM, 1 / 60, at - 0.05);
    assert.ok(s.time < seat - 0.05, `${plan.kind}: antes de magIn aún no está metido (${s.time})`);
    packStep(s, AKM, 1 / 60, at - 1e-6); // en magIn justo empieza el tramo siguiente (la táctica salta a la vuelta)
    assert.ok(near(s.time, seat, 1e-4), `${plan.kind}: en magIn, cargador metido (${s.time} vs ${seat})`);
    // Velocidades dentro de los topes
    const sec = plan.durationMs / 1000;
    for (const p of phases) {
      const v = (p.t1 - p.t0) / ((p.to - p.from) * sec);
      assert.ok(v <= PACK_PHASE_MAX_SPEED + 1e-9, `${plan.kind} x${v.toFixed(2)}`);
    }
  }
});

test('recarga más larga que su clip (francotirador táctica 1.5 s en 2.25 s): a PACK_MIN_SPEED y quieto al final', () => {
  const plan = planReload('sniper', 2, 3);
  const sec = plan.durationMs / 1000;
  assert.ok(SNIPER.reload / sec < PACK_MIN_SPEED, 'el clip a la duración del servidor iría lento');
  const s = createPackState();
  packEquip(s, 'sniper', SNIPER);
  run(s, SNIPER, 2);
  packReload(s, SNIPER, plan);
  assert.equal(s.clip, 'reload');
  assert.equal(s.speed, PACK_MIN_SPEED);
  packStep(s, SNIPER, 1 / 60, 0.5);
  assert.ok(near(s.time, 0.5 * sec * PACK_MIN_SPEED, 1e-9));
  packStep(s, SNIPER, 1 / 60, 0.95);
  assert.equal(s.time, SNIPER.reload, 'acabado y quieto en su última pose (la de reposo)');
  packStep(s, SNIPER, 1 / 60, 1);
  packReloadEnd(s, SNIPER);
  assert.equal(s.fade, PACK_FADE.idle);
});

test('recargas sin tramo propio: el clip entero a duración del clip / reloadMs', () => {
  for (const [slot, clips] of [['smg', { draw: 1.233, idle: 1, fire: 0.233, reload: 1.6, reload_empty: 2.433 }]]) {
    const tactical = planReload(slot, 12, 18);
    const empty = planReload(slot, 0, 30);
    assert.equal(tactical.kind, 'tactical');
    assert.equal(empty.kind, 'empty');
    assert.equal(tactical.durationMs, WEAPONS[slot].reloadMs, 'la táctica dura lo del servidor');
    for (const plan of [tactical, empty]) {
      const s = createPackState();
      packEquip(s, slot, clips);
      run(s, clips, 1.5);
      packReload(s, clips, plan);
      const clip = reloadClipFor(plan, clips);
      assert.equal(clip, plan.kind === 'empty' ? 'reload_empty' : 'reload');
      assert.equal(reloadPhases(plan, clips, slot), null);
      assert.equal(s.clip, clip);
      assert.equal(s.time, 0);
      assert.equal(s.reloading, true);
      assert.ok(near(s.speed, clips[clip] / (plan.durationMs / 1000)), `${slot}/${plan.kind}: velocidad ${s.speed}`);
      assert.equal(s.fade, PACK_FADE.reload);
      // Sin progreso del juego avanza con la velocidad: el clip entero dura exactamente lo de la recarga
      run(s, clips, (plan.durationMs / 1000) * 0.5);
      assert.ok(near(s.time / clips[clip], 0.5, 0.02), `${slot}/${plan.kind}: a mitad ${s.time / clips[clip]}`);
      // Con el progreso del juego (0..1) el clip queda pegado a él
      packStep(s, clips, 1 / 60, 0.75);
      assert.ok(near(s.time, 0.75 * clips[clip], 1e-9));
      // Al terminar la recarga el clip ya está al final y pasa a quieto
      packStep(s, clips, 1 / 60, 1);
      packReloadEnd(s, clips);
      assert.equal(s.clip, 'idle');
      assert.equal(s.reloading, false);
    }
  }
});

test('recarga cortada a medias (p. ej. escopeta que dispara o el servidor la cancela): vuelve a quieto con fundido', () => {
  const s = createPackState();
  packEquip(s, 'assault_rifle', M4);
  run(s, M4, 1.5);
  packReload(s, M4, planReload('assault_rifle', 5, 25));
  run(s, M4, 0.4, 0.3);
  packReloadEnd(s, M4);
  assert.equal(s.clip, 'idle');
  assert.equal(s.fade, PACK_FADE.cancel);
  assert.equal(s.reloading, false);
  // Sin recarga en curso no hace nada
  const serial = s.serial;
  packReloadEnd(s, M4);
  assert.equal(s.serial, serial);
});

test('cambiar de arma corta cualquier clip: el nuevo arranca limpio desde 0 sin fundido', () => {
  for (const cut of ['reload', 'fire', 'draw']) {
    const s = createPackState();
    packEquip(s, 'assault_rifle', M4);
    if (cut !== 'draw') run(s, M4, 1.2);
    if (cut === 'reload') packReload(s, M4, planReload('assault_rifle', 0, 30));
    if (cut === 'fire') packFire(s, M4);
    run(s, M4, 0.3, cut === 'reload' ? 0.2 : -1);
    const serial = s.serial;
    packEquip(s, 'rifle', AKM);
    assert.equal(s.slot, 'rifle');
    assert.equal(s.clip, 'idle');
    assert.equal(s.time, 0);
    assert.equal(s.fade, 0, `${cut}: sin fundido desde el clip anterior`);
    assert.equal(s.reloading, false);
    assert.ok(s.serial > serial);
    // Y de vuelta al M4: sacar desde el principio
    packEquip(s, 'assault_rifle', M4);
    assert.equal(s.clip, 'draw');
    assert.equal(s.time, 0);
    assert.equal(s.fade, 0);
  }
});

test('el paso no crea objetos ni pierde el estado con dt raros', () => {
  const s = createPackState();
  packEquip(s, 'assault_rifle', M4);
  packStep(s, M4, 0);
  packStep(s, M4, Number.NaN);
  packStep(s, M4, -1);
  assert.equal(s.clip, 'draw');
  assert.ok(Number.isFinite(s.time) && s.time >= 0);
  // Sin pack equipado no hace nada
  const e = createPackState();
  packStep(e, M4, 1 / 60);
  assert.equal(e.clip, null);
});

test('disparo con cerrojo o bombeo dentro del clip: se acelera para acabar antes del siguiente tiro', () => {
  const s = createPackState();
  packEquip(s, 'sniper', SNIPER);
  run(s, SNIPER, 2);
  const cycle = WEAPONS.sniper.fireRateMs / 1000;
  assert.equal(packFire(s, SNIPER, cycle), true);
  assert.ok(near(s.speed, SNIPER.fire / cycle), `velocidad ${s.speed}`);
  run(s, SNIPER, cycle - 0.02);
  assert.equal(s.clip, 'fire', 'aún en el cerrojo');
  run(s, SNIPER, 0.05);
  assert.equal(s.clip, 'idle', 'el cerrojo acabó antes del siguiente tiro');
  // Un clip más corto que el ciclo no se frena; sin ciclo, velocidad 1 (fuego automático)
  packFire(s, SHOTGUN, 1.5);
  assert.equal(s.speed, 1);
  packFire(s, M4);
  assert.equal(s.speed, 1);
});

/** Fase (clip e índice) en la que está el estado tras un paso con el progreso `p` de la recarga. */
function phaseAt(s, clips, p) {
  packStep(s, clips, 1 / 60, p);
  return { clip: s.clip, time: s.time, serial: s.serial, phase: s.phase };
}

test('escopeta cartucho a cartucho: preparar, un clip de cartucho por cartucho (cada uno desde 0) y bombeo si estaba vacía', () => {
  for (const [mag, need] of [[0, 4], [3, 3], [5, 1]]) {
    const plan = planReload('shotgun', mag, need);
    const phases = reloadPhases(plan, SHOTGUN, 'shotgun');
    assert.ok(phases, 'con reload_insert la recarga va por fases');
    const [i0, i1] = PACK_TIMING.shotgun.insert;
    // Fases contiguas de 0 a 1, en los tramos del plan del servidor
    assert.equal(phases.length, plan.shells + 2);
    assert.equal(phases[0].clip, 'reload_start');
    assert.equal(phases[0].from, 0);
    assert.ok(near(phases[0].to, plan.startFrac, 1e-12));
    for (let i = 0; i < plan.shells; i++) {
      const ph = phases[i + 1];
      assert.equal(ph.clip, 'reload_insert');
      // El cartucho del servidor entra dentro de su fase
      assert.ok(plan.inserts[i].at > ph.from && plan.inserts[i].at < ph.to, `cartucho ${i}`);
    }
    const last = phases[phases.length - 1];
    assert.equal(last.clip, plan.pump ? 'reload_pump' : 'reload_end');
    assert.ok(near(last.from, plan.endFrac, 1e-12));
    assert.equal(last.to, 1);
    for (let i = 1; i < phases.length; i++) assert.equal(phases[i].from, phases[i - 1].to);

    const s = createPackState();
    packEquip(s, 'shotgun', SHOTGUN);
    run(s, SHOTGUN, 1.5);
    assert.equal(packReload(s, SHOTGUN, plan), true);
    assert.equal(s.clip, 'reload_start');
    const seen = new Set();
    for (let i = 0; i < plan.shells; i++) {
      const ph = phases[i + 1];
      const mid = phaseAt(s, SHOTGUN, (ph.from + ph.to) / 2);
      assert.equal(mid.clip, 'reload_insert');
      // Cada cartucho: el tramo del clip con la mano (sin la espera final en la pose lejos)
      assert.ok(near(mid.time, (i0 + i1) / 2, 1e-9), `a mitad del cartucho ${i}: ${mid.time}`);
      assert.ok(near(s.speed, (i1 - i0) / ((ph.to - ph.from) * (plan.durationMs / 1000)), 1e-9));
      assert.ok(!seen.has(mid.serial), 'cada cartucho arranca su propio clip (el rig funde entre dos acciones)');
      seen.add(mid.serial);
    }
    const end = phaseAt(s, SHOTGUN, (last.from + 1) / 2);
    assert.equal(end.clip, plan.pump ? 'reload_pump' : 'reload_end');
    packStep(s, SHOTGUN, 1 / 60, 1);
    packReloadEnd(s, SHOTGUN);
    assert.equal(s.clip, 'idle');
    assert.equal(s.fade, PACK_FADE.idle, 'terminada: fundido normal');
  }
  // Sin clip de cartucho (los packs de cargador) ni tramos propios no hay fases: el clip de recarga entero
  assert.equal(reloadPhases(planReload('shotgun', 0, 4), M4), null);
  assert.equal(reloadPhases(planReload('assault_rifle', 0, 30), M4), null);
});

test('escopeta: preparar y volver (clips cortos) no van a cámara lenta: PACK_MIN_SPEED y quietos al final de su fase', () => {
  const plan = planReload('shotgun', 2, 1);
  const s = createPackState();
  packEquip(s, 'shotgun', SHOTGUN);
  run(s, SHOTGUN, 1.5);
  packReload(s, SHOTGUN, plan);
  assert.equal(s.clip, 'reload_start');
  assert.ok(SHOTGUN.reload_start / (plan.startFrac * plan.durationMs / 1000) < PACK_MIN_SPEED);
  assert.equal(s.speed, PACK_MIN_SPEED);
  packStep(s, SHOTGUN, 1 / 60, plan.startFrac * 0.99);
  assert.equal(s.time, SHOTGUN.reload_start, 'ya preparada, espera quieta al cartucho');
});

test('escopeta: disparar a media recarga la corta (el gatillo la interrumpe) y vuelve a quieto con fundido', () => {
  const plan = planReload('shotgun', 1, 5);
  const s = createPackState();
  packEquip(s, 'shotgun', SHOTGUN);
  run(s, SHOTGUN, 1.5);
  packReload(s, SHOTGUN, plan);
  phaseAt(s, SHOTGUN, 0.5);
  packReloadEnd(s, SHOTGUN);
  assert.equal(s.clip, 'idle');
  assert.equal(s.fade, PACK_FADE.cancel);
  assert.equal(packFire(s, SHOTGUN, WEAPONS.shotgun.fireRateMs / 1000), true);
  assert.equal(s.clip, 'fire');
});

test('revólver: abrir y expulsar, una carga por bala en su recámara (las que caben sin pasar de PACK_PHASE_MAX_SPEED) y cerrar', () => {
  const ins = PACK_TIMING.revolver.inserts;
  for (const need of [6, 3, 1]) {
    const plan = planReload('revolver', 6 - need, need);
    assert.equal(plan.kind, 'revolver');
    const phases = reloadPhases(plan, REVOLVER, 'revolver');
    assert.ok(phases);
    assert.equal(phases[0].clip, 'reload_open');
    assert.equal(phases[phases.length - 1].clip, 'reload_close');
    const loads = phases.filter((p) => p.clip === ins.clip);
    // Cada carga es la bala siguiente del clip entero (bala k en la recámara k), no la primera repetida, sin sus dos
    // esperas quietas (PACK_TIMING.revolver.inserts.skip): tramos dentro de [at + k·step, at + (k+1)·step]
    const byLoad = new Map();
    for (const p of loads) {
      const k = Math.floor((p.t0 - ins.at) / ins.step + 1e-9);
      assert.ok(p.t0 >= ins.at + k * ins.step - 1e-9 && p.t1 <= ins.at + (k + 1) * ins.step + 1e-9, `tramo ${p.t0}-${p.t1} fuera de la carga ${k}`);
      byLoad.set(k, (byLoad.get(k) || 0) + (p.t1 - p.t0));
    }
    const inserts = byLoad.size;
    assert.deepEqual([...byLoad.keys()], [...Array(inserts).keys()], 'cargas 0, 1, ... seguidas');
    assert.ok(inserts >= 1 && inserts <= need, `${need} balas: ${inserts} cargas`);
    const skipped = (ins.skip || []).reduce((a, [x, y]) => a + y - x, 0);
    for (const len of byLoad.values()) assert.ok(near(len, ins.step - skipped, 1e-9), `carga de ${len} s`);
    // Todas las fases a la misma velocidad (proporcionales a sus tramos) y nunca más rápido que el tope
    const sec = plan.durationMs / 1000;
    const speeds = phases.map((p) => (p.t1 - p.t0) / ((p.to - p.from) * sec));
    // Abrir y cargar a una velocidad y cerrar a la misma (o algo más rápido si la última carga se alargó hasta que entra la
    // munición del servidor, una sola bala)
    const nClose = phases.filter((p) => p.clip === 'reload_close').length;
    for (const v of speeds.slice(0, -nClose)) assert.ok(near(v, speeds[0], 1e-9));
    for (const v of speeds.slice(-nClose)) assert.ok(near(v, speeds.at(-1), 1e-9) && v >= speeds[0] - 1e-9);
    for (const v of speeds) assert.ok(v <= PACK_PHASE_MAX_SPEED + 1e-9, `velocidad ${v}`);
    // Con una carga más se pasaría del tope (o ya se cargan todas)
    const span = (wins) => wins.reduce((a, [x, y]) => a + y - x, 0);
    const natural = span(PACK_TIMING.revolver.open) + span(PACK_TIMING.revolver.close) + (inserts + 1) * (ins.step - skipped);
    assert.ok(inserts === need || natural / sec > (ins.maxSpeed ?? PACK_PHASE_MAX_SPEED));
    assert.ok(inserts === 1 || speeds[0] <= (ins.maxSpeed ?? PACK_PHASE_MAX_SPEED) + 1e-9);
    // Recarga completa (6 balas, 1680 ms): dos cargas a ~x2 como mucho (sin las esperas quietas; antes x2.30)
    if (need === 6) {
      assert.equal(inserts, 2);
      assert.ok(speeds[0] <= 2.0 + 1e-9, `recarga completa a x${speeds[0].toFixed(2)}`);
    }
    assert.equal(phases[0].from, 0);
    assert.equal(phases[phases.length - 1].to, 1);
    for (let i = 1; i < phases.length; i++) assert.equal(phases[i].from, phases[i - 1].to);
    // La munición del servidor (0.62) entra con el tambor abierto: después de abrir y antes de cerrar
    const opened = phases.filter((p) => p.clip === 'reload_open').at(-1).to;
    const closing = phases.find((p) => p.clip === 'reload_close').from;
    assert.ok(plan.inserts[0].at > opened && plan.inserts[0].at <= closing + 1e-9);
  }
  // Una sola bala: abrir, una carga, cerrar
  const one = reloadPhases(planReload('revolver', 5, 1), REVOLVER, 'revolver');
  assert.equal(new Set(one.filter((p) => p.clip === ins.clip).map((p) => Math.floor((p.t0 - ins.at) / ins.step + 1e-9))).size, 1);
  // Los tramos de abrir y cerrar (sin sus esperas quietas) caben en sus clips y abrir acaba en la pose de la carga
  for (const [a, b] of PACK_TIMING.revolver.open) assert.ok(a >= 0 && b > a && b <= REVOLVER.reload_open + 1e-9);
  for (const [a, b] of PACK_TIMING.revolver.close) assert.ok(a >= 0 && b > a && b <= REVOLVER.reload_close + 1e-9);
  // Sin los tramos de la ranura (otro pack con reload_insert): el clip de carga repetido
  const generic = reloadPhases(planReload('revolver', 5, 1), REVOLVER);
  assert.equal(generic[1].clip, 'reload_insert');
  assert.equal(generic[1].t0, 0);
  assert.equal(generic[1].t1, REVOLVER.reload_insert);
});

test('auditoría de velocidades con los clips de packs.json: ninguna recarga, sacar o disparo fuera de rango', () => {
  const meta = JSON.parse(fs.readFileSync(new URL('../client/assets/models/fp/packs.json', import.meta.url), 'utf8')).slots;
  for (const [slot, m] of Object.entries(meta)) {
    const clips = m.clips;
    // Los tramos de PACK_TIMING caben en sus clips
    const t = PACK_TIMING[slot];
    for (const wins of Object.values(t?.reload || {})) for (const [c, a, b] of wins) assert.ok(clips[c] > 0 && a >= 0 && b > a && b <= clips[c] + 1e-6, `${slot}: tramo ${c} ${a}-${b}`);
    if (t?.insert) assert.ok(t.insert[1] <= clips.reload_insert + 1e-6);
    if (t?.inserts) assert.ok(t.inserts.at + t.inserts.count * t.inserts.step <= clips[t.inserts.clip] + 1e-3);
    const s = createPackState();
    packEquip(s, slot, clips);
    if (clips.draw) assert.ok(s.speed >= 1 && s.speed <= PACK_DRAW_MAX_SPEED + 1e-12, `${slot}: sacar x${s.speed}`);
    const w = WEAPONS[slot];
    if (!w || !w.magSize) continue;
    for (const mag of [0, 1, w.magSize - 1]) {
      const plan = planReload(slot, mag, w.magSize - mag);
      if (!packReload(s, clips, plan)) continue;
      const sec = plan.durationMs / 1000;
      const phases = s.phases || [{ clip: s.clip, from: 0, to: 1, t0: 0, t1: clips[s.clip] }];
      for (const p of phases) {
        const v = Math.max(PACK_MIN_SPEED, (p.t1 - p.t0) / ((p.to - p.from) * sec));
        assert.ok(v >= PACK_MIN_SPEED - 1e-9 && v <= PACK_PHASE_MAX_SPEED + 1e-9, `${slot} mag ${mag} ${p.clip}: x${v.toFixed(2)}`);
      }
      packReloadEnd(s, clips);
    }
  }
});

test('mira de hierro del pack: el ojo sube `lift` sobre el alza y mira a la cima del poste (AKM)', () => {
  const ak = JSON.parse(fs.readFileSync(new URL('../client/assets/models/fp/packs.json', import.meta.url), 'utf8')).slots.rifle;
  const { rear, front } = ak.sight;
  const up = ak.weapon.up;
  const ul = Math.hypot(...up);
  const u = up.map((x) => x / ul);
  const relief = 0.18;
  // Sin subir: la línea medida (fondo de la ranura -> cima del poste)
  const flat = ironSightLine(rear, front, u, 0, relief);
  const d0 = front.map((x, k) => x - rear[k]);
  const l0 = Math.hypot(...d0);
  for (let k = 0; k < 3; k++) assert.ok(near(flat.dir[k], d0[k] / l0, 1e-12));
  for (let k = 0; k < 3; k++) assert.ok(near(flat.eye[k], rear[k] - flat.dir[k] * relief, 1e-12));
  // Subiendo 3 mm: el ojo está 3 mm por encima del alza (a lo largo de `up`) y la mirada pasa por la cima del poste
  const lift = 0.003;
  const l = ironSightLine(rear, front, u, lift, relief);
  assert.ok(near(Math.hypot(...l.dir), 1, 1e-12));
  const toFront = front.map((x, k) => x - l.eye[k]);
  const along = toFront.reduce((s, x, k) => s + x * l.dir[k], 0);
  const miss = Math.hypot(...toFront.map((x, k) => x - l.dir[k] * along));
  assert.ok(miss < 1e-9, `la cima del poste en el centro (${miss})`);
  // El fondo de la ranura queda por debajo de la línea: ~lift en el alza (el poste asoma por la ranura)
  const toRear = rear.map((x, k) => x - l.eye[k]);
  const a2 = toRear.reduce((s, x, k) => s + x * l.dir[k], 0);
  const below = toRear.map((x, k) => x - l.dir[k] * a2).reduce((s, x, k) => s + x * u[k], 0);
  assert.ok(below < -0.002 && below > -0.0035, `fondo de la ranura bajo la línea: ${below}`);
  // El ojo queda a `relief` del alza elevada
  const rl = rear.map((x, k) => x + u[k] * lift);
  assert.ok(near(Math.hypot(...rl.map((x, k) => x - l.eye[k])), relief, 1e-12));
});

test('vista en mano: con el pack o los brazos del pack cargando no se ve el viewmodel de siempre (nada hasta que llegan)', () => {
  // Ranura con pack propio (armas de fuego, arma blanca elegida)
  assert.equal(fpViewFor(true, 'ready', false, 'loading'), 'pack');
  assert.equal(fpViewFor(true, 'loading', false, 'ready'), 'wait', 'cargando: nada (ni brazos del soldado ni el arma de siempre)');
  assert.equal(fpViewFor(true, 'failed', false, 'ready'), 'legacy', 'solo si el pack falla: el de siempre');
  // Ranura con los brazos del pack sosteniendo nuestra arma (pesadas, explosivos) y al curarse
  assert.equal(fpViewFor(false, 'loading', true, 'ready'), 'arms');
  assert.equal(fpViewFor(false, 'loading', true, 'loading'), 'wait');
  assert.equal(fpViewFor(false, 'loading', true, 'failed'), 'legacy');
  // Sin pack ni brazos del pack (ninguna ranura hoy): el de siempre
  assert.equal(fpViewFor(false, 'ready', false, 'ready'), 'legacy');
  // Sin reloj aquí: una carga lenta sigue en nada hasta que viewmodel.js dice que la mano lleva FP_WAIT_FALLBACK_MS vacía
  // (slow); entonces el de siempre mientras tanto (bug de la mano vacía con una descarga lenta pero viva)
  assert.equal(fpViewFor(true, 'loading', false, 'ready', false), 'wait');
  assert.equal(fpViewFor(true, 'loading', false, 'ready', true), 'legacy');
  assert.equal(fpViewFor(false, 'loading', true, 'loading', true), 'legacy');
  assert.equal(fpViewFor(true, 'ready', false, 'loading', true), 'pack', 'listo: el pack aunque se esperara mucho');
  assert.equal(fpViewFor(false, 'loading', true, 'ready', true), 'arms');
  assert.equal(fpViewFor(true, 'loading', false, 'ready', /** @type {any} */ (60)), 'wait', 'solo true cuenta');
  assert.ok(FP_WAIT_FALLBACK_MS >= 2000 && FP_WAIT_FALLBACK_MS <= 4000, 'unos 3 s');
});

test('vista dibujada: el pack que llega con nada en pantalla aparece ya; con el de siempre en pantalla, este baja antes', () => {
  // Desde nada (cargando) o al equipar: el pack en el acto (su clip de sacar lo sube)
  assert.equal(fpDrawnView('pack', 'wait', false, false), 'pack');
  assert.equal(fpDrawnView('pack', 'pack', false, false), 'pack');
  assert.equal(fpDrawnView('pack', 'arms', false, true), 'pack');
  // El de siempre en pantalla (el pack falló y cargó al reintentar): baja y después cambia
  assert.equal(fpDrawnView('pack', 'legacy', false, false), 'swap');
  assert.equal(fpDrawnView('pack', 'swap', false, false), 'swap');
  assert.equal(fpDrawnView('pack', 'swap', true, false), 'pack');
  // Apuntando o recargando no empieza el cambio (el de siempre se queda arriba)...
  assert.equal(fpDrawnView('pack', 'legacy', false, true), 'legacy');
  // ...pero uno ya empezado no rebota a arriba al apuntar: sigue bajando y cambia abajo
  assert.equal(fpDrawnView('pack', 'swap', false, true), 'swap');
  assert.equal(fpDrawnView('pack', 'swap', true, true), 'pack');
  // Lo demás se dibuja tal cual
  for (const v of ['wait', 'arms', 'legacy']) assert.equal(fpDrawnView(v, 'legacy', true, false), v);
});
