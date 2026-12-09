// test/sfxEngine.test.js
// Motor de sonido con los efectos nuevos (client/js/audio/sfxEngine.js mezclado en SoundEngine): explosiones por el bus
// con compresor, retardo y eco; impactos por material; pasadas de bala; vainas y mecanismo del disparo propio;
// recargas por fases que se cortan al disparar o cambiar de arma; motores en bucle sin nodos por fotograma; curación;
// marca de impacto; variantes sin repetir y alias del banco anterior.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SoundEngine } from '../client/js/audio/audio.js';
import { compressorMakeupGain } from '../client/js/audio/shotMix.js';
import {
  EXPLOSION_BUS_COMPRESSOR, EXPLOSION_BUS_GAIN, SPEED_OF_SOUND, casingDelaySec, reloadEvents, engineLoopMix
} from '../client/js/audio/sfxRegistry.js';
import { healCues } from '../client/js/player/healTimeline.js';
import { HEAL_HEAR_M } from '../client/js/audio/sfxRegistry.js';
import { planReload } from '../shared/reloadPlan.js';

function mockCtx() {
  const made = { compressors: [], sources: [], filters: [], gains: [], panners: [] };
  const param = (v) => ({
    value: v,
    setValueAtTime(x) { this.value = x; },
    linearRampToValueAtTime(x) { this.value = x; },
    exponentialRampToValueAtTime(x) { this.value = x; },
    setTargetAtTime(x) { this.value = x; },
    cancelScheduledValues() {}
  });
  const node = (extra) => ({ connect(dst) { this.out = dst; }, disconnect() {}, ...extra });
  return {
    currentTime: 1,
    sampleRate: 48000,
    state: 'running',
    destination: { name: 'destination' },
    made,
    createGain() { const g = node({ gain: param(1) }); made.gains.push(g); return g; },
    createBuffer(ch, len, rate) {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { duration: len / rate, numberOfChannels: ch, getChannelData: (i) => data[i] };
    },
    createBufferSource() {
      const s = node({ buffer: null, loop: false, playbackRate: param(1), start(when) { this.startedAt = when; }, stop(when) { this.stoppedAt = when; } });
      made.sources.push(s);
      return s;
    },
    createBiquadFilter() { const f = node({ type: 'lowpass', Q: param(1), frequency: param(1000) }); made.filters.push(f); return f; },
    createStereoPanner() { const p = node({ pan: param(0) }); made.panners.push(p); return p; },
    createOscillator() { return node({ type: 'sine', frequency: param(440), start() {}, stop() {} }); },
    createDynamicsCompressor() {
      const c = node({ threshold: param(-24), knee: param(30), ratio: param(12), attack: param(0.003), release: param(0.25) });
      made.compressors.push(c);
      return c;
    },
    createConvolver() { return node({ buffer: null, normalize: true }); }
  };
}

function engineWith(names) {
  const ctx = mockCtx();
  const engine = new SoundEngine();
  engine.musicWanted = false;
  engine.init(ctx);
  engine.samples = new Map(names.map((n) => [n, [0, 1, 2].map((i) => ({ duration: 1.2, tag: n, i }))]));
  engine.loops = new Map();
  return { engine, ctx };
}

const tags = (ctx) => ctx.made.sources.map((s) => s.buffer?.tag);
const src = (ctx, tag) => ctx.made.sources.filter((s) => s.buffer?.tag === tag);
/** Destino final de una cadena de nodos (sigue .out hasta un nodo sin salida o hasta `stop`). */
function reaches(node, target) {
  for (let n = node, k = 0; n && k < 12; n = n.out, k++) if (n === target) return true;
  return false;
}

test('explosión cercana: toma cercana por el bus de explosiones, con el retardo del sonido y el eco del valle después', () => {
  const { engine, ctx } = engineWith(['exp_grenade', 'exp_far', 'exp_echo']);
  engine.playExplosion(10, { type: 'v2:granada-fragmentacion', kind: 'frag', x: 10, y: 0, z: 0 });
  const near = src(ctx, 'exp_grenade');
  assert.equal(near.length, 1);
  assert.ok(Math.abs(near[0].startedAt - (1 + 10 / SPEED_OF_SOUND)) < 1e-6, 'llega 29 ms después');
  assert.equal(src(ctx, 'exp_far').length, 0);
  const echo = src(ctx, 'exp_echo');
  assert.equal(echo.length, 1);
  assert.ok(echo[0].startedAt > near[0].startedAt + 0.3);
  const comp = ctx.made.compressors.find((c) => c.threshold.value === EXPLOSION_BUS_COMPRESSOR.threshold);
  assert.ok(comp, 'compresor del bus de explosiones');
  assert.ok(reaches(near[0], comp), 'la explosión pasa por su compresor');
  assert.ok(reaches(comp, engine.catGains.explosions), 'y luego por el volumen de explosiones del menú');
  assert.equal(comp.ratio.value, EXPLOSION_BUS_COMPRESSOR.ratio);
  assert.ok(Math.abs(comp.out.gain.value - EXPLOSION_BUS_GAIN / compressorMakeupGain(EXPLOSION_BUS_COMPRESSOR)) < 1e-9);
});

test('explosión lejana: solo la toma lejana (con su retardo) y el eco; sin muestras, sintetizada como antes', () => {
  const { engine, ctx } = engineWith(['exp_grenade', 'exp_far', 'exp_echo', 'exp_heavy', 'exp_metal']);
  engine.playExplosion(400, { type: 'rocket', kind: 'frag', x: 400, y: 0, z: 0 });
  assert.deepEqual(src(ctx, 'exp_grenade').length + src(ctx, 'exp_heavy').length, 0);
  const far = src(ctx, 'exp_far');
  assert.equal(far.length, 1);
  assert.ok(far[0].startedAt > 2, 'retardo de más de un segundo');
  // Vehículo: capa de chatarra además de la cercana
  engine.playExplosion(15, { type: 'vehicle', kind: 'frag', x: 0, y: 0, z: 15 });
  assert.equal(src(ctx, 'exp_heavy').length, 1);
  assert.equal(src(ctx, 'exp_metal').length, 1);
  // Sin banco: el sintetizador de siempre (no revienta)
  const bare = engineWith([]);
  bare.engine.samples = null;
  bare.engine.playExplosion(10, { type: 'rocket', x: 10, y: 0, z: 0 });
  assert.ok(bare.ctx.made.sources.length > 0);
});

test('variantes: playSample no repite la anterior y los alias del banco anterior suenan con las muestras nuevas', async () => {
  const { engine, ctx } = engineWith(['exp_grenade']);
  let last = null;
  for (let i = 0; i < 30; i++) {
    engine.playSample('exp_grenade', {});
    const cur = ctx.made.sources[ctx.made.sources.length - 1].buffer.i;
    assert.notEqual(cur, last);
    last = cur;
  }
  // Carga del manifiesto con alias
  const ctx2 = mockCtx();
  ctx2.decodeAudioData = async (data) => ({ duration: 1, tag: data.name });
  const e2 = new SoundEngine();
  e2.musicWanted = false;
  const prevFetch = globalThis.fetch;
  // (el manifiesto se cachea en el módulo: una sola carga por proceso de prueba)
  const manifest = {
    samples: { exp_grenade: ['sfx/explosions/exp_grenade_1.flac'], veh_crash: ['sfx/vehicles/veh_crash_1.flac'], exp_claymore: ['sfx/explosions/exp_claymore_1.flac'] },
    gains: { exp_grenade: 2 },
    aliases: { explosion: 'exp_grenade' }
  };
  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () => manifest,
    arrayBuffer: async () => Object.assign(new ArrayBuffer(4), { name: url })
  });
  try {
    e2.init(ctx2);
    await e2.loadSampleBank();
    // Los raros (choque, Claymore...) no se decodifican al arrancar: al empezar la primera partida
    assert.ok(!e2.hasSample('veh_crash') && !e2.hasSample('exp_claymore'), 'diferidos');
    // En la sala, en ratos libres: un archivo por paso (el siguiente no empieza hasta que acaba el anterior)
    const w = e2.deferredSamplesWorker();
    assert.equal(w.done(), false);
    assert.equal(w.step(), 'sonido');
    assert.equal(w.step(), null, 'uno a la vez');
    for (let i = 0; i < 20 && !e2.hasSample('veh_crash'); i++) {
      await new Promise((r) => setTimeout(r, 0));
    }
    assert.ok(e2.hasSample('veh_crash'), 'el primero ya decodificado');
    assert.ok(!e2.hasSample('exp_claymore'), 'el segundo aún no');
    // Al empezar la partida (respaldo, memorizado) se termina lo que falte
    await e2.loadDeferredSamples();
    assert.ok(w.done());
    await e2.loadDeferredSamples(); // una sola vez
  } finally {
    globalThis.fetch = prevFetch;
  }
  assert.ok(e2.hasSample('veh_crash') && e2.hasSample('exp_claymore'), 'cargados al empezar la partida');
  assert.ok(e2.hasSample('explosion'), 'alias cargado');
  assert.equal(e2.samples.get('explosion'), e2.samples.get('exp_grenade'), 'mismos búferes: no se decodifica dos veces');
  assert.ok(Math.abs(e2.sampleGains.get('explosion') - 10 ** (2 / 20)) < 1e-9, 'el alias lleva la ganancia de su destino');
});

test('impactos de bala por material, rebote y alcance; el machete usa sus golpes', () => {
  const { engine, ctx } = engineWith(['imp_metal', 'imp_dirt', 'imp_flesh', 'ricochet', 'melee_hit', 'melee_hit_wood']);
  engine.playBulletImpact('rifle', { x: 5, y: 0, z: 0 }, { tag: 'roof' });
  assert.equal(src(ctx, 'imp_metal').length, 1);
  engine.playBulletImpact('rifle', { x: 8, y: 0, z: 0 }, { terrain: 'grass' });
  assert.equal(src(ctx, 'imp_dirt').length, 1);
  const n = ctx.made.sources.length;
  engine.playBulletImpact('rifle', { x: 300, y: 0, z: 0 }, { terrain: 'grass' });
  assert.equal(ctx.made.sources.length, n, 'lejos no suena');
  engine.playBulletImpact('fists', { x: 1, y: 0, z: 0 }, { flesh: true });
  assert.equal(src(ctx, 'melee_hit').length, 1);
  engine.playBulletImpact('fists', { x: 1, y: 0, z: 0 }, { tag: 'tree_trunk' });
  assert.equal(src(ctx, 'melee_hit_wood').length, 1);
  // Perdigones: varios impactos del mismo instante suenan como mucho 3
  const before = ctx.made.sources.length;
  for (let i = 0; i < 9; i++) engine.playBulletImpact('shotgun', { x: 4, y: 0, z: i * 0.1 }, { terrain: 'grass' });
  assert.ok(ctx.made.sources.length - before <= 3);
});

test('pasada de bala: chasquido si pasa cerca del oyente (supersónica), zumbido si es de pistola; nada si pasa lejos', () => {
  const { engine, ctx } = engineWith(['flyby_crack', 'flyby_whiz']);
  engine.updateListener(0, 1, 0, 0);
  engine.playBulletFlyby('assault_rifle', { x: 100, y: 1, z: 1 }, { x: -50, y: 1, z: 1 });
  assert.equal(src(ctx, 'flyby_crack').length, 1);
  engine.playBulletFlyby('pistol', { x: 30, y: 1, z: 1.5 }, { x: -20, y: 1, z: 1.5 });
  assert.equal(src(ctx, 'flyby_whiz').length, 1);
  engine.playBulletFlyby('assault_rifle', { x: 100, y: 1, z: 30 }, { x: -50, y: 1, z: 30 });
  engine.playBulletFlyby('assault_rifle', { x: 100, y: 1, z: 1 }, { x: 20, y: 1, z: 1 }); // se queda antes de llegar
  assert.equal(src(ctx, 'flyby_crack').length, 1);
});

test('disparo propio: la vaina cae después (blanda en pasto) y una sola por ráfaga muy seguida; bombeo de la escopeta', () => {
  const { engine, ctx } = engineWith(['shot_pistol_own', 'casing_small', 'casing_small_soft', 'shot_shotgun_own', 'shot_shotgun', 'mech_shotgun_pump', 'casing_shell_soft']);
  engine.playShot('pistol', 0, null);
  const c = src(ctx, 'casing_small_soft');
  assert.equal(c.length, 1, 'sin pasos todavía: pasto');
  assert.ok(Math.abs(c[0].startedAt - (1 + casingDelaySec('pistol'))) < 0.06);
  engine.playShot('pistol', 0, null);
  assert.equal(src(ctx, 'casing_small_soft').length, 1, 'mismo instante: una sola');
  engine.playFootstep('stone', false);
  ctx.currentTime = 1.5;
  engine.playShot('pistol', 0, null);
  assert.equal(src(ctx, 'casing_small').length, 1, 'sobre piedra tintinea');
  engine.playShot('shotgun', 0, null);
  const pump = src(ctx, 'mech_shotgun_pump');
  assert.equal(pump.length, 1);
  assert.ok(Math.abs(pump[0].startedAt - 1.77) < 1e-6);
  // Disparo ajeno: ni vaina ni bombeo
  const n = ctx.made.sources.length;
  engine.playShot('shotgun', 20, { x: 20, y: 0, z: 0 });
  assert.equal(src(ctx, 'mech_shotgun_pump').length, 1);
  assert.ok(ctx.made.sources.length <= n + 1);
});

test('recarga por fases: cada pieza en su momento; disparar o cambiar de arma corta lo pendiente; el clic final no se duplica', () => {
  const names = ['rl_ar_magout', 'rl_ar_magin', 'rl_ar_charge', 'shot_assault_rifle_own', 'weapon_select'];
  const { engine, ctx } = engineWith(names);
  const plan = planReload('assault_rifle', 0, 30);
  engine.playReload('assault_rifle', plan);
  const ev = reloadEvents('assault_rifle', plan);
  for (const e of ev) {
    const s = src(ctx, e.name);
    assert.equal(s.length, 1, e.name);
    assert.ok(Math.abs(s[0].startedAt - (1 + e.t)) < 1e-6);
  }
  // Al completarse, el clic de cierre ya sonó en la secuencia
  const n = ctx.made.sources.length;
  engine.playReload();
  assert.equal(ctx.made.sources.length, n);
  // El juego corta la recarga (cambio de arma, escopeta que dispara, curarse, morir...): lo que aún no sonó se para.
  // Un clic de interfaz (mira, zoom, silenciador) NO la corta
  engine.playReload('assault_rifle', plan);
  const pending = ctx.made.sources.slice(n);
  engine.playSelect();
  for (const s of pending) assert.equal(s.stoppedAt, undefined, 'el clic de la mira no corta la recarga');
  engine.cancelReload();
  for (const s of pending) assert.ok(s.stoppedAt !== undefined && s.stoppedAt <= Math.max(1.02, s.startedAt), 'cortada');
  // Sin plan (otro llamador): plan táctico por defecto
  engine.playReload('assault_rifle');
  assert.ok(src(ctx, 'rl_ar_magin').length >= 3);
});

test('motores en bucle: dos fuentes por vehículo, ningún nodo nuevo por fotograma, frenada y apagado', () => {
  const { engine, ctx } = engineWith(['veh_hummer_low', 'veh_hummer_high', 'veh_brake', 'veh_heli_rotor', 'veh_heli_turbine']);
  engine.updateListener(0, 0, 0, 0);
  const pos = { x: 10, y: 0, z: 0 };
  engine.updateVehicleEngine('h1', 'hummer', 5, 1, pos);
  const created = ctx.made.sources.length + ctx.made.gains.length + ctx.made.filters.length;
  const loops = ctx.made.sources.filter((s) => s.loop);
  assert.equal(loops.length, 2);
  for (let i = 0; i < 30; i++) {
    ctx.currentTime += 1 / 60;
    engine.updateVehicleEngine('h1', 'hummer', 5 + i * 0.2, 1, pos);
  }
  assert.equal(ctx.made.sources.length + ctx.made.gains.length + ctx.made.filters.length, created, 'sin asignaciones por fotograma');
  assert.ok(loops[0].playbackRate.value > 1, 'el régimen sube el tono');
  // Frenazo fuerte (20 m/s² sostenidos): chirrido una vez
  for (let i = 0, v = 10.8; i < 20; i++) {
    v -= 20 / 60;
    ctx.currentTime += 1 / 60;
    engine.updateVehicleEngine('h1', 'hummer', v, 0, pos, 1 / 60);
  }
  assert.equal(src(ctx, 'veh_brake').length, 1);
  // Helicóptero: rotor y turbina
  engine.updateVehicleEngine('x1', 'helicopter', 0, 0.8, { x: 0, y: 30, z: 40 });
  assert.equal(src(ctx, 'veh_heli_rotor').length, 1);
  assert.equal(src(ctx, 'veh_heli_turbine').length, 1);
  ctx.currentTime += 2;
  engine.pruneVehicleEngines(0.25);
  assert.ok(loops.every((s) => s.stoppedAt !== undefined), 'apagados al dejar de oírse');
});

test('curación: venda y botiquín suenan en secuencia y se cortan al cancelar; marca de impacto y pisada en chapa grabadas', () => {
  const { engine, ctx } = engineWith(['heal_cloth', 'heal_tape', 'heal_zip', 'heal_inject', 'ui_hit', 'ui_headshot', 'step_metal']);
  engine.playBandagingStart('medkit', 2000);
  // La secuencia de la animación (healTimeline.healCues): cremallera al abrir y al cerrar, el inyector al clavarlo
  assert.equal(src(ctx, 'heal_zip').length, 2);
  assert.equal(src(ctx, 'heal_inject').length, 1);
  const cue = (ev) => healCues('medkit', 2000).find((c) => c.event === ev).t;
  assert.ok(Math.abs(src(ctx, 'heal_inject')[0].startedAt - (1 + cue('inject'))) < 1e-6, 'el inyector suena al clavarlo');
  assert.ok(Math.abs(src(ctx, 'heal_zip')[0].startedAt - (1 + cue('open'))) < 1e-6, 'la cremallera al abrir la tapa');
  const pending = src(ctx, 'heal_inject');
  engine.stopBandaging();
  assert.ok(pending[0].stoppedAt !== undefined);
  engine.playBandagingStart('bandage', 2000);
  assert.ok(src(ctx, 'heal_tape').length >= 2);
  engine.playHitmarker(false);
  engine.playHitmarker(true);
  assert.equal(src(ctx, 'ui_hit').length, 1);
  assert.equal(src(ctx, 'ui_headshot').length, 1);
  engine.playFootstep('metal', false);
  assert.equal(src(ctx, 'step_metal').length, 1);
  assert.ok(tags(ctx).length > 0);
});

test('curación de otro jugador: suena desde su posición si está cerca, se corta si deja de curarse y lejos no suena', () => {
  const { engine, ctx } = engineWith(['heal_cloth', 'heal_tape', 'heal_zip', 'heal_inject']);
  const pos = { x: 5, y: 0, z: 0 };
  engine.playHealAt('p2', 'bandage', 2000, 5, pos);
  const band = ctx.made.sources.filter((x) => /^heal_/.test(x.buffer?.tag));
  assert.equal(band.length, healCues('bandage', 2000).length, 'toda la secuencia de la venda');
  const tear = healCues('bandage', 2000).find((c) => c.event === 'tear').t;
  assert.ok(src(ctx, 'heal_tape').some((x) => Math.abs(x.startedAt - (1 + tear)) < 1e-6), 'la cinta al cortar');
  engine.playHealAt('p2', null);
  assert.ok(band.every((x) => x.stoppedAt !== undefined), 'cancelada: se calla');
  const before = ctx.made.sources.length;
  engine.playHealAt('p3', 'medkit', 2000, HEAL_HEAR_M + 5, pos);
  assert.equal(ctx.made.sources.length, before, 'lejos no suena');
});

test('explosivos: anilla y cuchara de la granada, detonador propio (no la anilla) y nada de anilla en C4/Claymore', () => {
  const { engine, ctx } = engineWith(['pin_pull', 'spoon_release', 'detonator_click', 'throw_whoosh']);
  engine.playGrenadePin();
  assert.equal(src(ctx, 'pin_pull').length, 1);
  const spoon = src(ctx, 'spoon_release');
  assert.equal(spoon.length, 1);
  assert.ok(spoon[0].startedAt > 1.1);
  engine.playDetonatorClick();
  assert.equal(src(ctx, 'detonator_click').length, 1);
  assert.equal(src(ctx, 'pin_pull').length, 1);
  engine.playThrow({ pin: true, type: 'v2:bomba-mochila' });
  engine.playThrow({ pin: true, type: 'glb:landmine' });
  assert.equal(src(ctx, 'pin_pull').length, 1, 'el C4 y la Claymore no tienen anilla');
  engine.playThrow({ pin: true, type: 'v2:granada-fragmentacion' });
  assert.equal(src(ctx, 'pin_pull').length, 2);
});

// ==================== Revisión 1 ====================

test('latencia: el eco del servidor de un disparo anterior NO corta la recarga que empezó después', () => {
  const { engine, ctx } = engineWith(['shot_mortar_60mm_own', 'rl_mortar_round', 'rl_tube_load', 'launch_mortar', 'shot_assault_rifle_own', 'rl_ar_magout', 'rl_ar_magin', 'rl_ar_charge']);
  // Mortero: el cliente dispara y enseguida empieza la recarga; el eco del disparo llega 80 ms después
  engine.playReload('mortar_60mm', planReload('mortar_60mm', 0, 1));
  const reload = ctx.made.sources.filter((s) => /^rl_/.test(s.buffer?.tag));
  assert.ok(reload.length >= 2);
  ctx.currentTime += 0.08;
  engine.playShot('mortar_60mm', 0, null);
  for (const s of reload) assert.equal(s.stoppedAt, undefined, 'el eco no la corta');
  // Automática que se queda sin balas: recarga automática y luego los ecos de la ráfaga
  engine.playReload('assault_rifle', planReload('assault_rifle', 0, 30));
  const ar = ctx.made.sources.filter((s) => /^rl_ar_/.test(s.buffer?.tag));
  ctx.currentTime += 0.05;
  engine.playShot('assault_rifle', 0, null);
  ctx.currentTime += 0.05;
  engine.playShot('assault_rifle', 0, null);
  for (const s of ar) assert.equal(s.stoppedAt, undefined);
});

test('cancelReload público; curarse corta la recarga; stopPendingSfx para explosiones, ecos, curación y recarga pendientes', () => {
  const { engine, ctx } = engineWith(['rl_ar_magout', 'rl_ar_magin', 'rl_ar_charge', 'heal_cloth', 'heal_tape', 'heal_zip', 'heal_inject', 'exp_grenade', 'exp_far', 'exp_echo']);
  engine.playReload('assault_rifle', planReload('assault_rifle', 0, 30));
  const rl = ctx.made.sources.filter((s) => /^rl_/.test(s.buffer?.tag));
  engine.playBandagingStart('medkit', 2000);
  for (const s of rl) assert.ok(s.stoppedAt !== undefined, 'curarse corta la recarga');
  const heal = ctx.made.sources.filter((s) => /^heal_/.test(s.buffer?.tag));
  engine.playExplosion(300, { type: 'v2:granada-fragmentacion', x: 300, y: 0, z: 0 });
  const boom = ctx.made.sources.filter((s) => /^exp_/.test(s.buffer?.tag));
  assert.ok(boom.length >= 2 && boom.every((s) => s.startedAt > 1.5), 'pendientes (retardo del sonido)');
  engine.playReload('assault_rifle', planReload('assault_rifle', 0, 30));
  const rl2 = ctx.made.sources.filter((s) => /^rl_/.test(s.buffer?.tag)).slice(rl.length);
  engine.stopPendingSfx();
  for (const s of [...heal, ...boom, ...rl2]) assert.ok(s.stoppedAt !== undefined, s.buffer.tag);
});

test('motores: engineLoopMix escribe en el objeto que se le pasa (sin objetos nuevos por fotograma)', () => {
  const out = { rpm: 0, low: { rate: 1, gain: 0 }, high: { rate: 1, gain: 0 }, level: 0, cutoff: 0 };
  const a = engineLoopMix('hummer', 5, 1, out);
  const lowRef = out.low, highRef = out.high;
  const b = engineLoopMix('moto', 9, 0.4, out);
  const c = engineLoopMix('helicopter', 0, 0.7, out);
  assert.ok(a === out && b === out && c === out);
  assert.ok(out.low === lowRef && out.high === highRef, 'mismos objetos internos');
  assert.ok(Math.abs(c.low.rate - (0.45 + 0.55 * 0.7)) < 1e-9);
  // Sin objeto de salida sigue funcionando (pruebas y llamadas sueltas)
  assert.ok(engineLoopMix('hummer', 0, 0).rpm > 0);
});

test('frenada con el dt del juego: la velocidad a saltos de un vehículo remoto no chirría; un frenazo de verdad sí', () => {
  const { engine, ctx } = engineWith(['veh_hummer_low', 'veh_hummer_high', 'veh_brake']);
  engine.updateListener(0, 0, 0, 0);
  const pos = { x: 10, y: 0, z: 0 };
  const dt = 1 / 60;
  // Remoto que decelera suave (4 m/s²) con la velocidad del snapshot a escalones cada 3 fotogramas
  let v = 14;
  for (let i = 0; i < 120; i++) {
    if (i % 3 === 0) v -= 4 * dt * 3;
    ctx.currentTime += dt;
    engine.updateVehicleEngine('r1', 'hummer', v, 0.3, pos, dt);
  }
  assert.equal(ctx.made.sources.filter((s) => s.buffer?.tag === 'veh_brake').length, 0);
  // Frenazo de verdad: 20 m/s² sostenidos (también a escalones)
  v = 16;
  for (let i = 0; i < 40; i++) {
    if (i % 3 === 0) v = Math.max(0, v - 20 * dt * 3);
    ctx.currentTime += dt;
    engine.updateVehicleEngine('r2', 'hummer', v, 0, pos, dt);
  }
  assert.equal(ctx.made.sources.filter((s) => s.buffer?.tag === 'veh_brake').length, 1);
});

test('bomba de tubo y C4 al cocinar: sin anilla ni cuchara; la granada sí', () => {
  const { engine, ctx } = engineWith(['pin_pull', 'spoon_release']);
  engine.playGrenadePin('v2:bomba-tubo');
  engine.playGrenadePin('v2:bomba-mochila');
  assert.equal(ctx.made.sources.length, 0);
  engine.playGrenadePin('v2:granada-fragmentacion');
  assert.equal(ctx.made.sources.filter((s) => s.buffer?.tag === 'pin_pull').length, 1);
});

test('aturdidora lejana: un estallido pequeño propio, nunca el "bum" grande de las demás', () => {
  const { engine, ctx } = engineWith(['exp_stun', 'exp_stun_far', 'exp_far', 'exp_echo']);
  engine.playExplosion(160, { type: 'v2:granada-aturdidora', kind: 'stun', x: 160, y: 0, z: 0 });
  assert.equal(ctx.made.sources.filter((s) => s.buffer?.tag === 'exp_far').length, 0);
  assert.ok(ctx.made.sources.some((s) => s.buffer?.tag === 'exp_stun_far'));
});

// ==================== Pulido ====================

test('explosión con la toma cercana aún sin decodificar (diferida): suena entera por el camino de antes, no solo lejos y eco', () => {
  const { engine, ctx } = engineWith(['exp_far', 'exp_echo', 'explosion', 'explosion_far']);
  engine.playExplosion(20, { type: 'rocket', kind: 'frag', x: 20, y: 0, z: 0 });
  assert.equal(src(ctx, 'exp_echo').length, 0, 'sin eco suelto');
  assert.equal(src(ctx, 'exp_far').length, 0, 'sin la lejana sola');
  assert.equal(src(ctx, 'explosion').length, 1, 'la explosión de siempre (alias de la granada)');
  // Lejos, la lejana existe: suena el camino nuevo
  engine.playExplosion(400, { type: 'rocket', kind: 'frag', x: 400, y: 0, z: 0 });
  assert.equal(src(ctx, 'exp_far').length, 1);
});

test('curación de otro: si curó, lo que suena acaba solo (la tela de guardar entera); cancelar, irse o una partida nueva la callan', () => {
  const { engine, ctx } = engineWith(['heal_cloth', 'heal_tape', 'heal_zip', 'heal_inject']);
  const pos = { x: 5, y: 0, z: 0 };
  const heal = () => ctx.made.sources.filter((x) => /^heal_/.test(x.buffer?.tag) && x.stoppedAt === undefined);
  // Curó: nada se corta y se olvida su entrada
  engine.playHealAt('p2', 'bandage', 2000, 5, pos);
  const done = heal();
  ctx.currentTime += 2;
  engine.endHealAt('p2', true);
  assert.ok(done.length > 0 && done.every((x) => x.stoppedAt === undefined), 'curó: suena hasta el final');
  assert.equal(engine._remoteHeal.has('p2'), false);
  // Cancelada: se calla
  engine.playHealAt('p3', 'medkit', 2000, 5, pos);
  const cancel = heal().filter((x) => !done.includes(x));
  engine.endHealAt('p3', false);
  assert.ok(cancel.every((x) => x.stoppedAt !== undefined), 'cancelada: se calla');
  assert.equal(engine._remoteHeal.has('p3'), false);
  // Una partida nueva (o salir) calla también las de los demás
  engine.playHealAt('p4', 'bandage', 2000, 5, pos);
  const pending = heal().filter((x) => !done.includes(x));
  engine.stopPendingSfx();
  assert.ok(pending.length > 0 && pending.every((x) => x.stoppedAt !== undefined), 'stopPendingSfx');
  assert.equal(engine._remoteHeal.size, 0);
  engine.endHealAt('nadie', false); // sin entrada: nada
});
