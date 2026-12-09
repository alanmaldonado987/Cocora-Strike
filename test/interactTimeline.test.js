// test/interactTimeline.test.js
// Historia de los gestos de la tecla E y del dron (client/js/player/interactTimeline.js): cortos, el arma fuera de la vista
// mientras se ven las manos, sin saltos, enderezar mientras se mantiene, cortes y la manija de la puerta (empujar o tirar).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const {
  INTERACT_SPECS, INTERACT_FAST_RAISE_S, FLIP_MAX_HOLD_S, FLIP_MIN_HOLD_S, createInteractSample, createInteractState, sampleInteract,
  startInteract, releaseInteract, cancelInteract, stepInteractState, interactDuration, interactSwitchAt, doorGrip, interactSendAt,
  interactCues, forEachInteractCue, INTERACT_CUES, FLIP_SHOVE_S
} = await import('../client/js/player/interactTimeline.js');

const DT = 1 / 60;
const TIMED = Object.keys(INTERACT_SPECS).filter((k) => !INTERACT_SPECS[k].hold);

/** Corre un gesto entero a 60 fps y devuelve las muestras (copias). */
function run(kind, { releaseAt = Infinity, cancelAt = Infinity, fast = true, maxS = 6 } = {}) {
  const s = createInteractState();
  const smp = createInteractSample();
  startInteract(s, kind);
  const out = [];
  for (let t = 0; t < maxS; t += DT) {
    if (t >= releaseAt) releaseInteract(s);
    if (t >= cancelAt && s.mode === 'active') cancelInteract(s, fast, smp.lower);
    const ev = stepInteractState(s, DT, smp);
    out.push({ t: t + DT, ...smp, mode: s.mode, kind: s.kind, ev });
    if (s.mode === 'idle') break;
  }
  return out;
}

test('cada gesto es corto (0.3–1 s) y acaba con el arma arriba y sin manos', () => {
  for (const kind of TIMED) {
    const d = interactDuration(kind);
    assert.ok(d >= 0.3 && d <= 1, `${kind}: ${d} s`);
    const f = run(kind);
    const last = f.at(-1);
    assert.equal(last.mode, 'idle', kind);
    assert.equal(last.lower, 0, `${kind}: el arma arriba al final`);
    assert.equal(last.present, 0, `${kind}: sin manos al final`);
    assert.equal(last.hide, false, kind);
    // (lanzar el dron o coger el mando sin que la vista pase al dron: sigue la vuelta, el mando baja)
    const max = INTERACT_SPECS[kind].switchAt ? interactDuration(kind) + interactDuration('drone_return') + 0.05 : 1.25;
    assert.ok(f.length / 60 < max, `${kind}: termina pronto (${(f.length / 60).toFixed(2)} s)`);
  }
});

test('las manos solo se ven con el arma fuera de la vista; las manos suben y el arma no asoma a la vez', () => {
  for (const kind of TIMED) {
    for (const f of run(kind)) {
      if (f.present > 1e-3) {
        assert.ok(f.hide, `${kind} t=${f.t.toFixed(2)}: arma oculta con las manos`);
        assert.ok(f.lower > 0.95, `${kind} t=${f.t.toFixed(2)}: arma abajo (${f.lower.toFixed(2)}) con las manos (${f.present.toFixed(2)})`);
      }
    }
  }
});

test('sin saltos: la bajada, las manos y el gesto cambian poco de un fotograma al siguiente', () => {
  for (const kind of [...TIMED, 'flip']) {
    const f = run(kind, { releaseAt: 1.2 });
    for (let i = 1; i < f.length; i++) {
      // (el gesto del dron sigue con la vuelta: su tramo act no cuenta)
      const same = f[i].kind === f[i - 1].kind;
      for (const k of same ? ['lower', 'present', 'act', 'act2', 'prop', 'shove'] : ['lower', 'present', 'prop']) {
        const d = Math.abs(f[i][k] - f[i - 1][k]);
        assert.ok(d <= 0.3, `${kind} ${k} salta ${d.toFixed(2)} en t=${f[i].t.toFixed(2)}`);
      }
    }
  }
});

test('puerta, recoger y ventana con la izquierda; regalo, caja, enderezar y el mando con las dos', () => {
  const smp = createInteractSample();
  for (const kind of ['door', 'loot', 'window']) {
    const sp = INTERACT_SPECS[kind];
    sampleInteract(kind, (sp.in[1] + sp.out[0]) / 2, Infinity, smp);
    assert.ok(smp.inL > 0.99 && smp.inR === 0, kind);
  }
  for (const kind of ['gift', 'crate', 'drone_launch', 'drone_link']) {
    const sp = INTERACT_SPECS[kind];
    sampleInteract(kind, sp.in[1] + 0.01, Infinity, smp);
    assert.ok(smp.inL > 0.99 && smp.inR > 0.99, kind);
  }
});

test('enderezar: empuja a golpes mientras se mantiene E y sale al soltar (con un mínimo y un tope)', () => {
  const held = run('flip', { maxS: 2 });
  const holdF = held.filter((f) => f.t > INTERACT_SPECS.flip.in[1] + 0.05);
  assert.ok(holdF.every((f) => f.present > 0.99 && f.hide), 'manos en el vehículo mientras se mantiene');
  const shoves = holdF.map((f) => f.shove);
  assert.ok(Math.max(...shoves) > 0.95 && Math.min(...shoves) < 0.05, 'empujones de ida y vuelta');
  // Soltar pronto: aun así se ve el empujón mínimo
  const quick = run('flip', { releaseAt: 0.05 });
  const pushT = quick.filter((f) => f.present > 0.99).length / 60;
  assert.ok(pushT >= FLIP_MIN_HOLD_S - 0.02, `empujón mínimo (${pushT.toFixed(2)} s)`);
  assert.equal(quick.at(-1).mode, 'idle');
  // Soltar a 1 s: acaba en menos de medio segundo
  const rel = run('flip', { releaseAt: 1 });
  assert.ok(rel.at(-1).t < 1.45, `sale al soltar (${rel.at(-1).t.toFixed(2)} s)`);
  // Sin soltar nunca: tope
  const stuck = run('flip', { maxS: 10 });
  assert.ok(stuck.at(-1).mode === 'idle' && stuck.at(-1).t < FLIP_MAX_HOLD_S + 0.5, 'no se queda pegado');
  assert.ok(interactDuration('flip') <= FLIP_MAX_HOLD_S + 0.4, 'sin soltar, hasta el tope');
});

test('cortar rápido (disparar, apuntar): las manos se van ya y el arma sube en menos de 0.2 s', () => {
  for (const kind of TIMED.filter((k) => !INTERACT_SPECS[k].startIn && INTERACT_SPECS[k].in)) {
    const sp = INTERACT_SPECS[kind];
    const at = sp.in[1] + 0.02;
    const f = run(kind, { cancelAt: at });
    const after = f.filter((x) => x.t > at + DT);
    assert.ok(after.length > 0, kind);
    assert.ok(after.every((x) => x.present === 0 && !x.hide), `${kind}: sin manos tras cortar`);
    const tEnd = f.at(-1).t - at;
    assert.ok(tEnd <= INTERACT_FAST_RAISE_S + 0.05, `${kind}: arma arriba en ${tEnd.toFixed(2)} s`);
    assert.equal(f.at(-1).lower, 0);
  }
});

test('cortar en seco (morir, vehículo, cambiar de arma): nada en el acto', () => {
  const s = createInteractState();
  const smp = createInteractSample();
  startInteract(s, 'gift');
  for (let i = 0; i < 25; i++) stepInteractState(s, DT, smp);
  assert.ok(smp.present > 0);
  cancelInteract(s, false, smp.lower);
  stepInteractState(s, DT, smp);
  assert.equal(s.mode, 'idle');
  assert.equal(smp.lower, 0);
  assert.equal(smp.present, 0);
  assert.equal(smp.hide, false);
});

test('dron: el mando está en las manos cuando pasa la vista; al volver empieza arriba y acaba con el arma', () => {
  const smp = createInteractSample();
  for (const kind of ['drone_launch', 'drone_link']) {
    const sw = interactSwitchAt(kind);
    assert.ok(sw > 0.3 && sw < interactDuration(kind), kind);
    sampleInteract(kind, sw, Infinity, smp);
    assert.ok(smp.prop > 0.99 && smp.present > 0.99 && smp.hide, `${kind}: mando en las manos en el cambio`);
  }
  // Lanzar: antes del mando, el impulso con las manos vacías
  const ln = INTERACT_SPECS.drone_launch;
  sampleInteract('drone_launch', (ln.act[0] + ln.act[1]) / 2, Infinity, smp);
  assert.equal(smp.prop, 0);
  assert.ok(smp.act > 0.3 && smp.act < 0.7);
  const back = run('drone_return');
  assert.ok(back[0].prop > 0.99 && back[0].present > 0.99 && back[0].lower === 1 && back[0].hide, 'empieza con el mando arriba');
  assert.equal(back.at(-1).lower, 0);
  assert.equal(back.at(-1).prop, 0);
  assert.equal(interactSwitchAt('door'), 0);
});

test('lanzar el dron sin que se cambie la vista: el arma acaba volviendo igual', () => {
  const f = run('drone_launch', { maxS: 3 });
  assert.equal(f.at(-1).mode, 'idle');
  assert.equal(f.at(-1).lower, 0);
});

test('puerta: la manija junto al canto sin bisagra, a 1,05 m; empujar desde un lado y tirar desde el otro', () => {
  // Puerta en x (axis 'z'): hoja de 1 m centrada en (10, 0, 5), bisagra en x = 9.5, gira hacia +swingSign
  const d = { x: 10, y: 0, z: 5, width: 1, height: 2.1, axis: 'z', hingeMax: false, swingSign: 1, isOpen: false };
  const o = { x: 0, y: 0, z: 0, push: true };
  doorGrip(d, 0, 10, 7, o);
  assert.ok(Math.abs(o.x - 10.3) < 1e-6 && Math.abs(o.z - 5.08) < 1e-6, `manija (${o.x}, ${o.z})`);
  assert.ok(Math.abs(o.y - 1.05) < 1e-6);
  // Girar +Y lleva el canto libre (+x) hacia −z: desde +z la hoja se aleja (empujar), desde −z se acerca (tirar)
  assert.equal(doorGrip(d, 0, 10, 7, o).push, true);
  assert.equal(doorGrip(d, 0, 10, 3, o).push, false);
  // Cerrar desde dentro (la hoja abierta hacia −z) vuelve hacia +z: desde −z empuja
  const open = { ...d, isOpen: true };
  assert.equal(doorGrip(open, 1.48, 10, 3, o).push, true);
  // Con la hoja abierta la manija gira con ella
  doorGrip(open, Math.PI / 2, 10, 3, o);
  assert.ok(Math.abs(o.x - 9.58) < 1e-6 && Math.abs(o.z - (5 - 0.8)) < 1e-6, `manija girada (${o.x.toFixed(3)}, ${o.z.toFixed(3)})`);
  // Puerta en z con la bisagra en el canto mayor
  const dz = { x: 0, y: 1, z: 0, width: 1.2, height: 2.2, axis: 'x', hingeMax: true, swingSign: -1, isOpen: false };
  doorGrip(dz, 0, 2, 0, o);
  assert.ok(Math.abs(o.x - 0.08) < 1e-6 && Math.abs(o.z + 0.4) < 1e-6 && Math.abs(o.y - 2.05) < 1e-6, `(${o.x}, ${o.y}, ${o.z})`);
});

test('soltar el arma (Y): el arma se va abajo y afuera sin manos del gesto, el aviso al servidor con ella ya fuera', () => {
  const f = run('drop');
  assert.ok(f.every((x) => x.present === 0), 'sin manos del gesto');
  const send = interactSendAt('drop');
  assert.ok(send > 0.08 && send < 0.25);
  const at = f.find((x) => x.t >= send);
  assert.ok(at.fling > 0.6 && at.lower > 0.6, `fuera al avisar (fling ${at.fling.toFixed(2)}, lower ${at.lower.toFixed(2)})`);
  // Si el servidor no lo cambia (no pudo soltarlo), el arma vuelve sola
  assert.equal(f.at(-1).lower, 0);
  assert.equal(f.at(-1).fling, 0);
  assert.equal(interactSendAt('door'), 0);
});

test('recoger: la vista baja y vuelve; el Atlas sale de las manos arriba del impulso', () => {
  const f = run('loot');
  const dips = f.map((x) => x.dip);
  assert.ok(Math.max(...dips) > 0.99, 'baja entera mientras coge');
  assert.equal(f.at(-1).dip, 0);
  const sp = INTERACT_SPECS.loot;
  assert.ok(f.find((x) => Math.abs(x.t - (sp.act[0] + sp.act[1]) / 2) < 0.01).dip > 0.99, 'abajo al agarrar');
  assert.ok(run('door').every((x) => x.dip === 0), 'la puerta no baja la vista');
  const l = run('drone_launch', { maxS: 0.9 });
  const rel = INTERACT_SPECS.drone_launch.releaseAt;
  assert.ok(l.filter((x) => x.t < rel - 0.01).every((x) => x.held), 'en las manos hasta soltarlo');
  assert.ok(l.filter((x) => x.t > rel + 0.01).every((x) => !x.held), 'suelto después');
  const ln = INTERACT_SPECS.drone_launch;
  const smp = createInteractSample();
  sampleInteract('drone_launch', rel, Infinity, smp);
  assert.ok(smp.act > 0.75, `lo suelta arriba del impulso (${smp.act.toFixed(2)})`);
  assert.ok(rel < ln.prop[0], 'antes de que suba el mando');
});

test('sonidos: cada uno dentro de su gesto y en su momento; enderezar uno por empujón', () => {
  for (const [kind, list] of Object.entries(INTERACT_CUES)) {
    const k = kind === 'door_pull' ? 'door' : kind;
    const d = interactSwitchAt(k) || interactDuration(k);
    for (const c of list) assert.ok(c.t >= 0 && c.t < d, `${kind} ${c.name} en ${c.t}`);
  }
  assert.equal(interactCues('door', false)[0].name, 'door_latch');
  assert.equal(interactCues('door', true)[0].name, 'door_push');
  assert.equal(interactCues('nada').length, 0);
  // Fotograma a fotograma: cada aviso una sola vez
  const seen = [];
  for (let t = 0; t < 1; t += 1 / 60) forEachInteractCue('gift', true, t, t + 1 / 60, Infinity, (n) => seen.push(n));
  assert.deepEqual(seen, ['cloth', 'paper']);
  const shoves = [];
  forEachInteractCue('flip', true, 0, 10, 1.5, (n, t) => shoves.push(t));
  assert.ok(shoves.length >= 2 && shoves.every((t) => t <= 1.5), 'un golpe por empujón hasta soltar');
  for (let i = 1; i < shoves.length; i++) assert.ok(Math.abs(shoves[i] - shoves[i - 1] - FLIP_SHOVE_S) < 1e-9);
});
