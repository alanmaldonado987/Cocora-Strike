// test/sfxRegistry.test.js
// Registro de sonidos de todo lo que no es un disparo (client/js/audio/sfxRegistry.js): perfiles de explosión, curvas
// de distancia, retardo del sonido, eco del valle, materiales de impacto, vainas, recargas por fases, motores en bucle,
// curaciones y elección de variantes sin repetir.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  explosionProfile, explosionLayers, distanceGainDb, airLowpassHz, SPEED_OF_SOUND, impactMaterial, impactSample,
  IMPACT_MATERIALS, casingSample, casingDelaySec, reloadEvents, engineLoopMix, ENGINE_LOOPS, pickVariant, healEvents,
  SFX_SAMPLES, mechanismAfterShot, brakeTrigger, droneDownType
} from '../client/js/audio/sfxRegistry.js';
import { healCues } from '../client/js/player/healTimeline.js';
import { planReload } from '../shared/reloadPlan.js';
import { EXPLOSIVES } from '../shared/config.js';

const db = (g) => 20 * Math.log10(g);

test('perfil de explosión por tipo: cada explosivo del juego tiene el suyo y lo desconocido cae por radio', () => {
  for (const [type, cfg] of Object.entries(EXPLOSIVES)) {
    if (cfg.kind === 'smoke' || cfg.kind === 'fire') continue;
    const p = explosionProfile({ type, kind: cfg.kind, r: cfg.radius });
    assert.ok(p && p.near && p.far, type);
    assert.ok(SFX_SAMPLES.includes(p.near) && SFX_SAMPLES.includes(p.far), `${type}: muestras registradas`);
  }
  assert.equal(explosionProfile({ type: 'v2:granada-fragmentacion', kind: 'frag' }).id, 'grenade');
  assert.equal(explosionProfile({ type: 'v2:bomba-mochila', kind: 'frag' }).id, 'c4');
  assert.equal(explosionProfile({ type: 'glb:landmine', kind: 'mine' }).id, 'claymore');
  assert.equal(explosionProfile({ type: 'rocket', kind: 'frag' }).id, 'rocket');
  assert.equal(explosionProfile({ type: 'mortar', kind: 'frag' }).id, 'mortar');
  assert.equal(explosionProfile({ type: 'tatuco', kind: 'frag' }).id, 'tatuco');
  assert.equal(explosionProfile({ type: 'v2:granada-aturdidora', kind: 'stun' }).id, 'stun');
  assert.equal(explosionProfile({ type: 'vehicle', kind: 'frag' }).id, 'vehicle');
  // Armas del Halcón (main): el misil suena a cohete aunque su radio sea de granada; las bombas, a carga grande
  assert.equal(explosionProfile({ type: 'uav_missile', kind: 'frag', r: 6.5 }).id, 'rocket');
  assert.equal(explosionProfile({ type: 'uav_bt500', kind: 'frag', r: 16 }).id, 'heavy');
  // Drones que caen (a tiros, por el Javelin, por una onda o por su propio misil; el Atlas también al estrellarse): con
  // chatarra, nunca la granada pelada que les tocaba por su radio de 3 m
  assert.equal(droneDownType('atlas'), 'drone');
  assert.equal(droneDownType('halcon'), 'drone_halcon');
  const atlasDown = explosionProfile({ type: droneDownType('atlas'), kind: 'frag', r: 3 });
  assert.equal(atlasDown.id, 'drone');
  assert.equal(atlasDown.extra, 'exp_metal');
  assert.ok(SFX_SAMPLES.includes(atlasDown.near) && SFX_SAMPLES.includes(atlasDown.extra));
  assert.equal(explosionProfile({ type: 'drone', kind: 'frag', r: 3.2 }).id, 'drone', 'el choque del Atlas (servidor)');
  const halconDown = explosionProfile({ type: droneDownType('halcon'), kind: 'frag', r: 3 });
  assert.equal(halconDown.id, 'vehicle', 'el Halcón, grande y con combustible, como un vehículo');
  assert.ok(halconDown.gainDb > atlasDown.gainDb);
  // Sin tipo (cañón del avión): por radio; sin nada, la de granada
  assert.equal(explosionProfile({ x: 1, z: 2, r: 9 }).id, 'heavy');
  assert.equal(explosionProfile(null).id, 'grenade');
  // Lo grande suena más fuerte que la granada; el tatuco algo menos; la aturdidora es un estallido seco y corto
  const g = explosionProfile({ type: 'v2:granada-fragmentacion' }).gainDb;
  assert.ok(explosionProfile({ type: 'v2:bomba-mochila' }).gainDb > g);
  assert.ok(explosionProfile({ type: 'vehicle' }).gainDb > g);
  assert.ok(explosionProfile({ type: 'tatuco' }).gainDb < explosionProfile({ type: 'mortar' }).gainDb);
});

test('distancia: ley inversa suavizada desde la referencia y aire que se come los agudos', () => {
  assert.equal(distanceGainDb(0, { ref: 10, k: 0.7 }), 0);
  assert.equal(distanceGainDb(10, { ref: 10, k: 0.7 }), 0);
  assert.ok(Math.abs(distanceGainDb(20, { ref: 10, k: 1 }) - -6.02) < 0.01, 'k = 1: -6 dB por cada doble de distancia');
  assert.ok(Math.abs(distanceGainDb(40, { ref: 10, k: 0.5 }) - -6.02) < 0.01);
  // Monótona
  let prev = 1;
  for (let d = 1; d < 700; d += 7) {
    const v = distanceGainDb(d, { ref: 10, k: 0.7 });
    assert.ok(v <= prev + 1e-9);
    prev = v;
  }
  assert.equal(airLowpassHz(5), 0, 'cerca, sin filtro');
  assert.ok(airLowpassHz(100) < airLowpassHz(50) && airLowpassHz(50) < 20000);
  assert.ok(airLowpassHz(1000) >= 500, 'nunca un corte absurdo');
});

test('explosión: llega con el retardo del sonido, pasa de la toma cercana a la lejana sin salto y el valle devuelve el eco', () => {
  const p = explosionProfile({ type: 'v2:granada-fragmentacion' });
  const near = explosionLayers(10, p);
  assert.ok(Math.abs(near.delay - 10 / SPEED_OF_SOUND) < 1e-9);
  assert.ok(near.near > 0.99 * 10 ** (p.gainDb / 20) && near.far === 0, 'a 10 m solo la cercana, a su nivel');
  const far = explosionLayers(400, p);
  assert.equal(far.near, 0);
  assert.ok(far.far > 0);
  assert.ok(far.delay > 1 && far.delay <= 2.01, 'retardo real, con tope');
  // Fundido de potencia constante: en todo el tramo la suma de potencias sigue la curva de distancia
  for (let d = 40; d <= 240; d += 10) {
    const l = explosionLayers(d, p);
    const power = l.near ** 2 + l.far ** 2;
    const expected = 10 ** ((p.gainDb + distanceGainDb(d, p.curve)) / 10);
    assert.ok(Math.abs(db(Math.sqrt(power)) - db(Math.sqrt(expected))) < 0.05, `d = ${d}`);
  }
  // Eco del valle: después del estallido, más débil que él y oscuro; cae más despacio con la distancia
  assert.ok(near.echo.delay > near.delay + 0.3);
  assert.ok(near.echo.gain < near.near * 0.4);
  assert.ok(near.echo.lowpass > 0 && near.echo.lowpass < 2000);
  assert.ok(far.echo.gain > 0);
  assert.ok(db(far.echo.gain) - db(near.echo.gain) > db(far.far) - db(near.near), 'el eco cae menos que el directo');
  // Se oye hasta maxHear; más allá, nada
  assert.equal(explosionLayers(p.maxHear + 1, p), null);
  // Filtro del aire en la cercana a media distancia
  assert.equal(near.nearLowpass, 0);
  assert.ok(explosionLayers(60, p).nearLowpass > 0);
});

test('material del impacto de bala: por etiqueta del colisionador, terreno, agua o jugador', () => {
  assert.equal(impactMaterial({ flesh: true }), 'flesh');
  assert.equal(impactMaterial({ water: true }), 'water');
  assert.equal(impactMaterial({ tag: 'tree_trunk' }), 'wood');
  assert.equal(impactMaterial({ tag: 'balcony_rail' }), 'wood');
  assert.equal(impactMaterial({ tag: 'wall' }), 'stone');
  assert.equal(impactMaterial({ tag: 'roof' }), 'metal');
  assert.equal(impactMaterial({ tag: 'heli_skid' }), 'metal');
  assert.equal(impactMaterial({ tag: 'vehicle' }), 'metal');
  assert.equal(impactMaterial({ tag: 'window' }), 'glass');
  assert.equal(impactMaterial({ terrain: 'sand' }), 'dirt');
  assert.equal(impactMaterial({ terrain: 'stone' }), 'stone');
  assert.equal(impactMaterial({}), 'dirt', 'lo desconocido: tierra');
  for (const m of IMPACT_MATERIALS) assert.ok(SFX_SAMPLES.includes(impactSample(m)), m);
});

test('vainas: cada arma la suya, blanda en pasto y arena, ninguna en revólver, lanzadores ni armas blancas', () => {
  assert.equal(casingSample('pistol', 'stone'), 'casing_small');
  assert.equal(casingSample('pistol', 'grass'), 'casing_small_soft');
  assert.equal(casingSample('assault_rifle', 'wood'), 'casing_rifle');
  assert.equal(casingSample('hmg_m2', 'metal'), 'casing_heavy');
  assert.equal(casingSample('shotgun', 'stone'), 'casing_shell');
  assert.equal(casingSample('shotgun', 'sand'), 'casing_shell_soft');
  assert.equal(casingSample('revolver', 'stone'), null);
  assert.equal(casingSample('rocket_launcher', 'stone'), null);
  assert.equal(casingSample('fists', 'stone'), null);
  assert.equal(casingSample('pistol', 'water'), null, 'en el agua no tintinea');
  for (const w of ['pistol', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'hmg_m2', 'shotgun']) {
    for (const s of ['grass', 'stone']) assert.ok(SFX_SAMPLES.includes(casingSample(w, s)), `${w} ${s}`);
  }
  // Cerrojo y corredera: la vaina sale al accionarlos; luego cae ~0,5 s
  assert.ok(casingDelaySec('sniper') > casingDelaySec('assault_rifle'));
  assert.ok(casingDelaySec('pistol') > 0.35 && casingDelaySec('pistol') < 0.8);
});

test('mecanismo tras el disparo propio: bombeo de la escopeta y cerrojo del francotirador', () => {
  assert.deepEqual(mechanismAfterShot('shotgun'), { name: 'mech_shotgun_pump', delay: 0.27 });
  assert.equal(mechanismAfterShot('sniper').name, 'mech_sniper_bolt');
  assert.equal(mechanismAfterShot('assault_rifle'), null);
  assert.ok(SFX_SAMPLES.includes(mechanismAfterShot('sniper').name));
});

test('recarga por fases: los sonidos caen en los momentos del plan (táctica, vacía, revólver, escopeta)', () => {
  const tac = planReload('assault_rifle', 10, 20);
  const ev = reloadEvents('assault_rifle', tac);
  const dur = tac.durationMs / 1000;
  const at = (name) => ev.find((e) => e.name === name)?.t;
  assert.ok(Math.abs(at('rl_ar_magout') - 0.47 * dur) < 0.03);
  assert.ok(Math.abs(at('rl_ar_magin') - 0.66 * dur) < 0.03);
  assert.equal(at('rl_ar_charge'), undefined, 'táctica: no toca la manija');
  const empty = planReload('assault_rifle', 0, 30);
  const ev2 = reloadEvents('assault_rifle', empty);
  assert.ok(Math.abs(ev2.find((e) => e.name === 'rl_ar_charge').t - 0.84 * (empty.durationMs / 1000)) < 0.03);
  // Escopeta: un cartucho por inserto y bombeo al final si estaba vacía
  const sh = planReload('shotgun', 0, 3);
  const ev3 = reloadEvents('shotgun', sh);
  assert.equal(ev3.filter((e) => e.name === 'rl_shell_insert').length, 3);
  assert.ok(ev3.some((e) => e.name === 'mech_shotgun_pump'));
  assert.ok(!reloadEvents('shotgun', planReload('shotgun', 2, 2)).some((e) => e.name === 'mech_shotgun_pump'));
  // Revólver: abrir, casquillos al suelo, cargador rápido, cerrar
  const rv = reloadEvents('revolver', planReload('revolver', 0, 6)).map((e) => e.name);
  assert.deepEqual(rv, ['rl_revolver_open', 'rl_revolver_eject', 'rl_revolver_load', 'rl_revolver_close']);
  // Ordenados, dentro de la duración y todos registrados; cada arma de fuego tiene recarga
  for (const w of ['pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'hmg_m2',
    'rocket_launcher', 'javelin', 'mortar_60mm', 'tatuco']) {
    const plan = planReload(w, 0, 5);
    const list = reloadEvents(w, plan);
    assert.ok(list.length >= 2, w);
    for (let i = 0; i < list.length; i++) {
      assert.ok(SFX_SAMPLES.includes(list[i].name), `${w}: ${list[i].name}`);
      assert.ok(list[i].t >= 0 && list[i].t <= plan.durationMs / 1000 + 1e-9, `${w}: ${list[i].t}`);
      if (i) assert.ok(list[i].t >= list[i - 1].t);
    }
  }
  assert.deepEqual(reloadEvents('fists', planReload('fists', 0, 0)), []);
});

test('motores en bucle: tono por régimen, fundido entre la toma baja y la alta, y el rotor que acelera', () => {
  for (const type of ['hummer', 'moto', 'helicopter']) {
    for (const n of Object.values(ENGINE_LOOPS[type].names)) assert.ok(SFX_SAMPLES.includes(n), `${type} ${n}`);
  }
  const idle = engineLoopMix('hummer', 0, 0);
  const fast = engineLoopMix('hummer', 14, 1);
  assert.ok(fast.rpm > idle.rpm);
  assert.ok(idle.low.gain > idle.high.gain, 'en ralentí manda la toma baja');
  assert.ok(fast.high.gain >= fast.low.gain);
  // Potencia constante en el fundido
  for (let s = 0; s < 20; s += 0.5) {
    const m = engineLoopMix('moto', s, 0.6);
    assert.ok(Math.abs(m.low.gain ** 2 + m.high.gain ** 2 - 1) < 1e-6);
    assert.ok(Math.abs(m.low.rate - m.rpm / ENGINE_LOOPS.moto.lowRpm) < 1e-9);
    assert.ok(m.low.rate > 0.4 && m.high.rate < 2.6, 'el tono no se dispara');
  }
  assert.ok(engineLoopMix('hummer', 5, 1).level > engineLoopMix('hummer', 5, 0).level, 'con carga suena más');
  // Rotor: más rápido y más fuerte con el régimen
  const h0 = engineLoopMix('helicopter', 0, 0.2);
  const h1 = engineLoopMix('helicopter', 0, 1);
  assert.ok(h1.low.rate > h0.low.rate && h1.level > h0.level);
});

test('frenada: solo al frenar fuerte sobre el suelo y con velocidad', () => {
  assert.equal(brakeTrigger(12, 11.9, 1 / 60), false, 'deceleración suave');
  assert.equal(brakeTrigger(12, 11.7, 1 / 60), true, '18 m/s²');
  assert.equal(brakeTrigger(2, 1.6, 1 / 60), false, 'casi parado');
  assert.equal(brakeTrigger(12, 6, 1 / 60), false, 'eso es un choque, no una frenada');
});

test('curación: venda y botiquín con su secuencia dentro de la duración', () => {
  const b = healEvents('bandage', 3000);
  const m = healEvents('medkit', 5000);
  assert.ok(b.length >= 3 && m.length >= 3);
  assert.ok(b.some((e) => e.name === 'heal_tape'));
  assert.ok(m.some((e) => e.name === 'heal_zip'));
  for (const e of [...b, ...m]) assert.ok(SFX_SAMPLES.includes(e.name) && e.t >= 0);
  assert.ok(b[b.length - 1].t < 3);
  assert.ok(m[m.length - 1].t < 5);
  // Es la secuencia de la animación (tarea 20): cada sonido en su gesto y escala con la duración
  assert.deepEqual(healEvents('medkit', 2000).map((e) => [e.t, e.name]), healCues('medkit', 2000).map((c) => [c.t, c.name]));
  assert.equal(b.find((e) => e.event === 'tear').name, 'heal_tape');
  assert.equal(m.find((e) => e.event === 'inject').name, 'heal_inject');
  assert.ok(Math.abs(healEvents('bandage', 4000).find((e) => e.event === 'tear').t - 2 * healEvents('bandage', 2000).find((e) => e.event === 'tear').t) < 1e-9);
});

test('variantes: nunca repite la anterior si hay más de una y recorre todas', () => {
  let rnd = 0;
  const seq = [0.1, 0.1, 0.1, 0.9, 0.5, 0.5, 0.2];
  const r = () => seq[rnd++ % seq.length];
  let last = -1;
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const v = pickVariant(3, last, r);
    assert.ok(v >= 0 && v < 3);
    assert.notEqual(v, last);
    seen.add(v);
    last = v;
  }
  assert.equal(seen.size, 3);
  assert.equal(pickVariant(1, 0, r), 0);
});
