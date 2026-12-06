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
  PACK_DRAW_LOCK,
  fpViewFor,
  fpDrawnView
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

test('disparar en la primera mitad del sacar no lo corta; después sí', () => {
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

test('disparar con un pack sin clip de disparo (AKM): no cambia de clip (retroceso por código)', () => {
  const s = createPackState();
  packEquip(s, 'rifle', AKM);
  const serial = s.serial;
  assert.equal(packFire(s, AKM), false);
  assert.equal(s.clip, 'idle');
  assert.equal(s.serial, serial);
});

test('recarga táctica o en vacío según el plan, con la velocidad = duración del clip / reloadMs', () => {
  for (const [slot, clips] of [['assault_rifle', M4], ['rifle', AKM]]) {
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
      // El M4 trae recarga en vacío (empieza con el cerrojo atrás); el AKM usa su única recarga para las dos
      assert.equal(clip, plan.kind === 'empty' && clips.reload_empty ? 'reload_empty' : 'reload');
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
    const phases = reloadPhases(plan, SHOTGUN);
    assert.ok(phases, 'con reload_insert la recarga va por fases');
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
      assert.ok(near(mid.time, SHOTGUN.reload_insert / 2, 1e-9), `a mitad del cartucho ${i}: ${mid.time}`);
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
  // Sin clip de cartucho (los packs de cargador) no hay fases: el clip de recarga entero
  assert.equal(reloadPhases(planReload('shotgun', 0, 4), M4), null);
  assert.equal(reloadPhases(planReload('assault_rifle', 0, 30), M4), null);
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

test('revólver: abrir y expulsar, una carga por bala (las que caben sin pasar de PACK_PHASE_MAX_SPEED) y cerrar', () => {
  for (const need of [6, 3, 1]) {
    const plan = planReload('revolver', 6 - need, need);
    assert.equal(plan.kind, 'revolver');
    const phases = reloadPhases(plan, REVOLVER);
    assert.ok(phases);
    assert.equal(phases[0].clip, 'reload_open');
    assert.equal(phases[phases.length - 1].clip, 'reload_close');
    const inserts = phases.filter((p) => p.clip === 'reload_insert').length;
    assert.ok(inserts >= 1 && inserts <= need, `${need} balas: ${inserts} cargas`);
    // Todas las fases a la misma velocidad (proporcionales a sus clips) y nunca más rápido que el tope
    const sec = plan.durationMs / 1000;
    const speeds = phases.map((p) => REVOLVER[p.clip] / ((p.to - p.from) * sec));
    for (const v of speeds) assert.ok(near(v, speeds[0], 1e-9));
    assert.ok(speeds[0] <= PACK_PHASE_MAX_SPEED + 1e-9, `velocidad ${speeds[0]}`);
    // Con una carga más se pasaría del tope (o ya se cargan todas)
    const natural = REVOLVER.reload_open + REVOLVER.reload_close + (inserts + 1) * REVOLVER.reload_insert;
    assert.ok(inserts === need || natural / sec > PACK_PHASE_MAX_SPEED);
    assert.equal(phases[0].from, 0);
    assert.equal(phases[phases.length - 1].to, 1);
    for (let i = 1; i < phases.length; i++) assert.equal(phases[i].from, phases[i - 1].to);
    // La munición del servidor (0.62) entra con el tambor abierto: después de abrir y antes de cerrar
    assert.ok(plan.inserts[0].at > phases[0].to && plan.inserts[0].at < phases[phases.length - 1].from);
  }
  // Una sola bala: abrir, una carga, cerrar
  assert.equal(reloadPhases(planReload('revolver', 5, 1), REVOLVER).length, 3);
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
  // Sin reloj: una carga lenta (la caché fría tarda varios segundos, la práctica construye 7 rigs al aparecer) sigue en
  // nada; el de siempre solo con un fallo de verdad (la red atascada es un fallo: fetch con tiempo límite, fpPackRig.js)
  assert.equal(fpViewFor.length, 4, 'sin parámetro de tiempo de espera');
  assert.equal(fpViewFor(true, 'loading', false, 'ready', 60), 'wait');
  assert.equal(fpViewFor(false, 'loading', true, 'loading', 60), 'wait');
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
