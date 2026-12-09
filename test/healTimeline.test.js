// Curarse con animación real (client/js/player/healTimeline.js, tarea 20): fases de la venda y del botiquín, pesos sin
// saltos, vueltas de la venda, avisos para los sonidos, cancelar limpio y pistas de poses suavizadas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HEAL_PHASES, BANDAGE_TURNS, HEAL_EXIT_S, HEAL_COMPLETE_AT, healItemOf, createHealSample, sampleHeal, healCues, cuesBetween,
  createHealState, stepHealState, sampleKeys, phaseAt, remoteHealDone
} from '../client/js/player/healTimeline.js';

const DUR = 2;

test('fases contiguas de 0 a 1 en el orden de la historia', () => {
  assert.deepEqual(HEAL_PHASES.bandage.map((p) => p.name), ['holster', 'take', 'wrap', 'tape', 'stow']);
  assert.deepEqual(HEAL_PHASES.medkit.map((p) => p.name), ['holster', 'take', 'open', 'grab', 'inject', 'close', 'stow']);
  for (const phases of Object.values(HEAL_PHASES)) {
    assert.equal(phases[0].from, 0);
    assert.equal(phases[phases.length - 1].to, 1);
    for (let i = 1; i < phases.length; i++) assert.equal(phases[i].from, phases[i - 1].to);
    for (const p of phases) assert.ok(p.to > p.from);
  }
  assert.equal(phaseAt('bandage', 0.5).name, 'wrap');
  assert.equal(phaseAt('medkit', 0.999).name, 'stow');
  assert.equal(phaseAt('medkit', 1.5).name, 'stow', 'pasado el final, la última fase');
});

test('objeto: venda y botiquín; lo demás, botiquín (como el servidor por defecto)', () => {
  assert.equal(healItemOf('bandage'), 'bandage');
  assert.equal(healItemOf('medkit'), 'medkit');
  assert.equal(healItemOf(null), 'medkit');
  assert.equal(healItemOf('otro'), 'medkit');
});

test('venda: el arma baja, sube el brazo, la venda se enrolla BANDAGE_TURNS vueltas, se corta, se aprieta y se guarda', () => {
  const s = createHealSample();
  sampleHeal('bandage', 0, DUR, s);
  assert.equal(s.lower, 0, 'el arma empieza arriba');
  assert.equal(s.armsIn, 0);
  const wrap = HEAL_PHASES.bandage[2];
  sampleHeal('bandage', wrap.from * DUR, DUR, s);
  assert.equal(s.lower, 1, 'arma guardada antes de vendar');
  assert.ok(s.armsIn > 0.99, 'brazo arriba al empezar a vendar');
  assert.equal(s.wound, 0);
  assert.equal(s.roll, 1, 'rollo en la mano');
  sampleHeal('bandage', wrap.to * DUR, DUR, s);
  assert.ok(Math.abs(s.wound - 1) < 1e-9, 'venda entera al acabar las vueltas');
  assert.ok(Math.abs(s.angle - BANDAGE_TURNS * Math.PI * 2) < 1e-6, 'vueltas completas');
  const tape = HEAL_PHASES.bandage[3];
  sampleHeal('bandage', ((tape.from + tape.to) / 2) * DUR, DUR, s);
  assert.equal(s.roll, 0, 'rollo cortado a mitad del remate');
  assert.ok(s.tear > 0.99);
  const end = { ...sampleHeal('bandage', DUR, DUR, s) };
  assert.ok(end.armsIn < 1e-6, 'brazos abajo al terminar');
  assert.equal(end.wound, 1, 'la venda queda puesta');
  assert.equal(end.lower, 1, 'el arma vuelve después (estado de salida)');
});

test('botiquín: abre la tapa, saca el inyector, lo clava, lo devuelve y cierra', () => {
  const s = createHealSample();
  const ph = Object.fromEntries(HEAL_PHASES.medkit.map((p) => [p.name, p]));
  sampleHeal('medkit', ph.open.from * DUR, DUR, s);
  assert.equal(s.kit, 1);
  assert.equal(s.lid, 0);
  sampleHeal('medkit', ph.grab.from * DUR, DUR, s);
  assert.ok(s.lid > 0.99, 'tapa abierta antes de meter la mano');
  assert.equal(s.injector, 0, 'inyector aún dentro');
  sampleHeal('medkit', ph.grab.to * DUR, DUR, s);
  assert.equal(s.injector, 1, 'inyector en la mano al acabar de sacarlo');
  sampleHeal('medkit', (ph.inject.from + (ph.inject.to - ph.inject.from) * 0.7) * DUR, DUR, s);
  assert.ok(s.inject > 0.99 && s.plunger > 0.99, 'clavado y apretado');
  sampleHeal('medkit', ph.close.to * DUR, DUR, s);
  assert.equal(s.injector, 0, 'devuelto al botiquín');
  assert.ok(s.lid < 1e-6, 'tapa cerrada');
  assert.equal(s.wound, 0, 'el botiquín no deja venda');
});

test('sin saltos: cada peso cambia poco entre fotogramas de 1/60 s y el ángulo avanza sin retroceder', () => {
  for (const item of ['bandage', 'medkit']) {
    const a = createHealSample();
    const b = createHealSample();
    sampleHeal(item, 0, DUR, a);
    // Movimientos grandes, como mucho 0.2 por fotograma; apretar (unos milímetros), 0.4
    const keys = ['lower', 'armsIn', 'wound', 'tear', 'press', 'twist', 'lid', 'grab', 'inject', 'plunger', 'back'];
    const small = new Set(['press', 'plunger']);
    for (let i = 1; i <= DUR * 60; i++) {
      sampleHeal(item, i / 60, DUR, b);
      for (const k of keys) assert.ok(Math.abs(b[k] - a[k]) < (small.has(k) ? 0.4 : 0.2), `${item}.${k} salta en ${i}/60: ${a[k]} -> ${b[k]}`);
      assert.ok(b.angle >= a.angle - 1e-9, 'el rollo no da marcha atrás');
      Object.assign(a, b);
    }
  }
});

test('duración distinta (HEAL_CONFIG): la historia se estira igual', () => {
  const s = createHealSample();
  sampleHeal('bandage', 3 * HEAL_PHASES.bandage[2].to, 3, s);
  assert.ok(Math.abs(s.wound - 1) < 1e-9);
  sampleHeal('bandage', 99, 3, s);
  assert.equal(s.phase, 'stow');
});

test('avisos de sonido: ordenados, con nombre del sonido y del momento, y dentro de la duración', () => {
  const b = healCues('bandage', 2000);
  assert.equal(b.filter((c) => c.event === 'wrap').length, BANDAGE_TURNS, 'una vuelta, un roce');
  assert.ok(b.some((c) => c.event === 'tear' && c.name === 'heal_tape'));
  const m = healCues('medkit', 2000);
  for (const ev of ['take', 'open', 'grab', 'inject', 'close', 'stow']) assert.ok(m.some((c) => c.event === ev), ev);
  assert.ok(m.find((c) => c.event === 'inject').name === 'heal_inject');
  assert.ok(m.find((c) => c.event === 'open').name === 'heal_zip');
  for (const list of [b, m]) {
    for (let i = 1; i < list.length; i++) assert.ok(list[i].t >= list[i - 1].t);
    for (const c of list) assert.ok(c.t >= 0 && c.t <= 2);
  }
  // Las vueltas suenan cuando el rollo pasa por arriba (cada 2π del ángulo)
  const s = createHealSample();
  for (const c of b.filter((x) => x.event === 'wrap')) {
    sampleHeal('bandage', c.t, DUR, s);
    const turn = s.angle / (Math.PI * 2);
    assert.ok(Math.abs(turn - Math.round(turn)) < 0.02, `vuelta entera en ${c.t}: ${turn}`);
  }
  // Escala con la duración
  assert.ok(Math.abs(healCues('medkit', 4000).find((c) => c.event === 'inject').t - 2 * m.find((c) => c.event === 'inject').t) < 1e-9);
});

test('cuesBetween: cada aviso una sola vez al avanzar por fotogramas', () => {
  const out = [];
  const seen = [];
  for (let i = 0; i < DUR * 60; i++) {
    out.length = 0;
    cuesBetween('medkit', i / 60, (i + 1) / 60, DUR, out);
    seen.push(...out.map((c) => c.event));
  }
  assert.deepEqual(seen, healCues('medkit', DUR * 1000).map((c) => c.event));
  out.length = 0;
  assert.equal(cuesBetween('medkit', 0.5, 0.5, DUR, out), 0);
});

test('estado: empieza, termina (completa) o se cancela, y la salida dura HEAL_EXIT_S', () => {
  const s = createHealState();
  assert.equal(stepHealState(s, false, 'bandage', 0, DUR, 1 / 60), null);
  assert.equal(s.mode, 'idle');
  assert.equal(stepHealState(s, true, 'bandage', 0, DUR, 1 / 60), 'start');
  assert.equal(s.mode, 'active');
  assert.equal(s.item, 'bandage');
  stepHealState(s, true, 'bandage', 0.5, DUR, 1 / 60);
  assert.ok(Math.abs(s.t - 1) < 1e-9, 'tiempo desde el progreso del controlador');
  assert.equal(stepHealState(s, false, 'bandage', 0, DUR, 1 / 60), 'cancel', 'a medias = cancelada');
  assert.equal(s.mode, 'exit');
  assert.equal(s.completed, false);
  let ev = null;
  for (let i = 0; i < Math.ceil(HEAL_EXIT_S * 60) + 1 && ev !== 'end'; i++) ev = stepHealState(s, false, 'bandage', 0, DUR, 1 / 60);
  assert.equal(ev, 'end');
  assert.equal(s.mode, 'idle');
  // Completa: el último progreso pasó HEAL_COMPLETE_AT
  stepHealState(s, true, 'medkit', 0, DUR, 1 / 60);
  stepHealState(s, true, 'medkit', HEAL_COMPLETE_AT + 0.01, DUR, 1 / 60);
  assert.equal(stepHealState(s, false, 'medkit', 0, DUR, 1 / 60), 'complete');
  assert.equal(s.completed, true);
  // Sin progreso (avatares de los demás: solo saben que se cura): el reloj avanza con dt
  const r = createHealState();
  stepHealState(r, true, 'bandage', -1, DUR, 0.5);
  stepHealState(r, true, 'bandage', -1, DUR, 0.5);
  assert.ok(Math.abs(r.t - 0.5) < 1e-9, 'el primer paso empieza en 0');
  // Una curación nueva durante la salida empieza limpia
  stepHealState(r, false, 'bandage', -1, DUR, 0.1);
  assert.equal(stepHealState(r, true, 'medkit', -1, DUR, 0.1), 'start');
  assert.equal(r.t, 0);
  assert.equal(r.item, 'medkit');
});

test('pistas de poses: pasa por cada clave y entre ellas se suaviza (llega y sale parada)', () => {
  const keys = [[0, 0, 0, 0], [0.5, 1, 2, -1], [1, 1, 2, -1]];
  const o = { x: 0, y: 0, z: 0 };
  sampleKeys(keys, 0, o);
  assert.deepEqual([o.x, o.y, o.z], [0, 0, 0]);
  sampleKeys(keys, 0.5, o);
  assert.deepEqual([o.x, o.y, o.z], [1, 2, -1]);
  sampleKeys(keys, 0.25, o);
  assert.ok(Math.abs(o.x - 0.5) < 1e-9, 'mitad a mitad de tramo');
  sampleKeys(keys, 0.01, o);
  assert.ok(o.x < 0.01, 'sale despacio');
  sampleKeys(keys, -1, o);
  assert.equal(o.x, 0);
  sampleKeys(keys, 2, o);
  assert.equal(o.x, 1);
});

test('fotograma lento al cortarse: manda el aviso del servidor; sin aviso, una cancelación al 94 % no es curación', () => {
  const s = createHealState();
  stepHealState(s, true, 'bandage', 0, DUR, 1 / 60);
  stepHealState(s, true, 'bandage', 0.8, DUR, 0.4); // fotograma lento (capturas, pestaña ocupada)
  assert.equal(stepHealState(s, false, 'bandage', 0, DUR, 0.4, true), 'complete', 'el servidor curó: terminada');
  // Cancelación real al 94 % con un fotograma lento: sin aviso, cancelada (antes el tiempo del fotograma la completaba)
  const c = createHealState();
  stepHealState(c, true, 'bandage', 0, DUR, 1 / 60);
  stepHealState(c, true, 'bandage', 0.94, DUR, 1 / 60);
  assert.equal(stepHealState(c, false, 'bandage', 0, DUR, 0.1), 'cancel', '94 %: cancelada');
  // El servidor la cortó sin gastar el objeto: cancelada aunque se viera al 97 %
  const x = createHealState();
  stepHealState(x, true, 'medkit', 0, DUR, 1 / 60);
  stepHealState(x, true, 'medkit', 0.97, DUR, 1 / 60);
  assert.equal(stepHealState(x, false, 'medkit', 0, DUR, 1 / 60, false), 'cancel');
});

test('el aviso de que curó llega durante la salida: la cancelación pasa a terminada (una vez)', () => {
  const s = createHealState();
  stepHealState(s, true, 'bandage', 0, DUR, 1 / 60);
  stepHealState(s, true, 'bandage', 0.9, DUR, 1 / 60);
  assert.equal(stepHealState(s, false, 'bandage', 0, DUR, 1 / 60), 'cancel');
  assert.equal(stepHealState(s, false, 'bandage', 0, DUR, 1 / 60, true), 'complete');
  assert.equal(s.completed, true);
  assert.equal(stepHealState(s, false, 'bandage', 0, DUR, 1 / 60, true), null, 'no se repite');
  assert.equal(s.mode, 'exit');
});

test('el servidor dice que terminó (done): terminada aunque el reloj del cliente vaya atrasado', () => {
  const s = createHealState();
  stepHealState(s, true, 'bandage', 0, DUR, 1 / 60);
  stepHealState(s, true, 'bandage', 0.7, DUR, 1 / 60); // empezó tarde en el cliente
  assert.equal(stepHealState(s, false, 'bandage', 0, DUR, 1 / 60, true), 'complete');
});

test('avatar de otro: curó si subió la vida o gastó una cura respecto al último instante visto curándose', () => {
  const base = { healHp: 40, healItems: 3 };
  assert.equal(remoteHealDone({ ...base, hp: 60, medkits: 1, bandages: 1 }), true, 'vida y cura');
  assert.equal(remoteHealDone({ ...base, hp: 40, medkits: 1, bandages: 1 }), true, 'cura gastada (vida igual: daño a la vez)');
  assert.equal(remoteHealDone({ ...base, hp: 60, medkits: 2, bandages: 1 }), true, 'práctica: la cura no se gasta');
  assert.equal(remoteHealDone({ ...base, hp: 40, medkits: 2, bandages: 1 }), false, 'cortada sin gastar');
  assert.equal(remoteHealDone({ ...base, hp: 30, medkits: 2, bandages: 1 }), false, 'daño: cortada');
  assert.equal(remoteHealDone({ hp: 80 }), false, 'sin datos de cuando se curaba: no se sabe');
});
