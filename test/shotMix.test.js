// test/shotMix.test.js
// Mezcla de los disparos: qué muestra suena (propia / cerca / lejos / silenciador), tono, filtro de distancia,
// compresor del bus de armas y limitador, corte de colas en ráfaga y sala del disparo propio.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseShotSample, distanceLowpassHz, compressorCurveDb, compressorMakeupGain, buildRoomImpulse, shouldChokeTail,
  WEAPON_BUS_COMPRESSOR, MASTER_LIMITER, SHOT_PITCH_JITTER, SUPPRESSED_PITCH_JITTER, FAR_SAMPLE_M, SUPPRESSED_FAR_M,
  DISTANCE_LOWPASS_START_M, SHOT_VOLUME, SHOT_BUS_GAIN, shotSoundDelay, shotEchoDelay, SHOT_ECHO, MAX_SHOT_DELAY_S
} from '../client/js/audio/shotMix.js';
import { SoundEngine, VOICE_PRIORITY } from '../client/js/audio/audio.js';
import { SUPPRESSED_MAX_HEAR } from '../shared/suppressor.js';
import fs from 'node:fs';

const ALL = (name) => true;

test('perspectiva: propio -> _own, cerca -> base, lejos (>60 m) -> _far', () => {
  assert.equal(chooseShotSample('rifle', { own: true }, ALL).name, 'shot_rifle_own');
  assert.equal(chooseShotSample('rifle', { distance: 20 }, ALL).name, 'shot_rifle');
  assert.equal(chooseShotSample('rifle', { distance: FAR_SAMPLE_M + 1 }, ALL).name, 'shot_rifle_far');
  assert.equal(chooseShotSample('rifle', { distance: FAR_SAMPLE_M - 1 }, ALL).name, 'shot_rifle');
  // Sin variante propia o lejana, la cercana; sin nada, null (sintetizador)
  const onlyNear = (n) => n === 'shot_rifle';
  assert.equal(chooseShotSample('rifle', { own: true }, onlyNear).name, 'shot_rifle');
  assert.equal(chooseShotSample('rifle', { distance: 150 }, onlyNear).name, 'shot_rifle');
  assert.equal(chooseShotSample('rifle', {}, () => false), null);
});

test('silenciador: muestra _sup con tono natural ±2 % y solo el filtro normal de distancia', () => {
  const near = chooseShotSample('smg', { distance: 10, suppressed: true, maxHear: 70 }, ALL);
  assert.equal(near.name, 'shot_smg_sup');
  assert.equal(near.pitch, 1, 'sin subir el tono (antes x1,22)');
  assert.ok(near.jitter <= 0.02 && near.jitter === SUPPRESSED_PITCH_JITTER);
  assert.equal(near.lowpass, 0, 'sin paso bajo de 1500 Hz fijo');
  const far = chooseShotSample('smg', { distance: SUPPRESSED_FAR_M + 15, suppressed: true, maxHear: 70 }, ALL);
  assert.equal(far.name, 'shot_smg_sup_far');
  assert.equal(far.lowpass, distanceLowpassHz(SUPPRESSED_FAR_M + 15, 70));
  // El propio silenciado es el cercano
  assert.equal(chooseShotSample('pistol', { own: true, suppressed: true }, ALL).name, 'shot_pistol_sup');
  // Arma sin variante silenciada: null (el motor usa su respaldo)
  assert.equal(chooseShotSample('pistol', { suppressed: true }, (n) => !n.includes('_sup')), null);
});

test('tono de los disparos: variación pequeña (1,5-2 %)', () => {
  const s = chooseShotSample('smg', { distance: 5 }, ALL);
  assert.ok(s.jitter >= 0.015 && s.jitter <= 0.02 && s.jitter === SHOT_PITCH_JITTER);
});

test('filtro de distancia: nada hasta 40 m, luego baja monótono hasta 1 kHz', () => {
  assert.equal(distanceLowpassHz(0, 220), 0);
  assert.equal(distanceLowpassHz(DISTANCE_LOWPASS_START_M, 220), 0);
  let prev = Infinity;
  for (let d = 45; d <= 220; d += 5) {
    const f = distanceLowpassHz(d, 220);
    assert.ok(f > 0 && f <= prev, `${d} m -> ${f} Hz`);
    prev = f;
  }
  assert.ok(distanceLowpassHz(60, 220) > 12000, 'a 60 m casi intacto');
  assert.equal(distanceLowpassHz(220, 220), 1000);
});

test('compresor: curva lineal bajo el umbral, 1/ratio arriba, y compensación que hay que deshacer', () => {
  const c = WEAPON_BUS_COMPRESSOR;
  assert.equal(c.threshold, -6);
  assert.equal(c.ratio, 4);
  assert.ok(Math.abs(compressorCurveDb(-30, c) - -30) < 1e-6);
  const y1 = compressorCurveDb(2, c), y2 = compressorCurveDb(6, c);
  assert.ok(Math.abs((y2 - y1) / 4 - 1 / c.ratio) < 0.01, 'pendiente 1/4 sobre la rodilla');
  const mk = compressorMakeupGain(c);
  assert.ok(mk > 1.1 && mk < 2.5, `makeup ${mk}`);
  const lim = compressorMakeupGain(MASTER_LIMITER);
  assert.ok(lim > 1 && lim < 1.4, `makeup del limitador ${lim}`);
});

test('sala del disparo propio: estéreo decorrelado y energía unitaria', () => {
  const [l, r] = buildRoomImpulse(48000, 0.4, 3);
  assert.equal(l.length, 19200);
  let e = 0, lr = 0, ll = 0, rr = 0;
  for (let i = 0; i < l.length; i++) {
    e += l[i] * l[i] + r[i] * r[i];
    lr += l[i] * r[i]; ll += l[i] * l[i]; rr += r[i] * r[i];
  }
  assert.ok(Math.abs(e / 2 - 1) < 1e-6);
  assert.ok(Math.abs(lr / Math.sqrt(ll * rr)) < 0.2, 'izquierda y derecha distintas (amplitud sin peine)');
  // La cola cae: el último 10 % tiene muy poca energía
  let tail = 0;
  for (let i = Math.round(l.length * 0.9); i < l.length; i++) tail += l[i] * l[i];
  assert.ok(tail / ll < 0.01);
});

test('ráfagas: solo se corta la cola del mismo arma y tirador, y si es reciente', () => {
  const v = { shotWeapon: 'smg', shotOwn: false, shotX: 10, shotZ: 5, startTime: 1.0 };
  assert.equal(shouldChokeTail(v, 'smg', false, 10.5, 5.2, 1.08), true);
  assert.equal(shouldChokeTail(v, 'rifle', false, 10.5, 5.2, 1.08), false, 'otra arma');
  assert.equal(shouldChokeTail(v, 'smg', false, 30, 5, 1.08), false, 'otro tirador');
  assert.equal(shouldChokeTail(v, 'smg', false, 10, 5, 1.6), false, 'disparo suelto: cola entera');
  assert.equal(shouldChokeTail(v, 'smg', true, 0, 0, 1.08), false, 'el propio no corta a otro');
  assert.equal(shouldChokeTail({ shotWeapon: 'smg', shotOwn: true, startTime: 1 }, 'smg', true, NaN, NaN, 1.1), true);
});

// ==================== MOTOR ====================

function mockCtx() {
  const made = { compressors: [], sources: [], filters: [], gains: [], convolvers: [] };
  const param = (v) => ({
    value: v,
    calls: [],
    setValueAtTime(x) { this.value = x; },
    linearRampToValueAtTime(x) { this.value = x; },
    exponentialRampToValueAtTime(x) { this.value = x; },
    setTargetAtTime(x, t, tau) { this.calls.push(['target', x, t, tau]); },
    cancelScheduledValues() {}
  });
  const node = (extra) => ({ connect(dst) { this.out = dst; }, disconnect() {}, ...extra });
  const ctx = {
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
      const s = node({ buffer: null, playbackRate: param(1), start(when) { this.startedAt = when; }, stop(when) { this.stoppedAt = when; } });
      made.sources.push(s);
      return s;
    },
    createBiquadFilter() { const f = node({ type: 'lowpass', Q: param(1), frequency: param(1000) }); made.filters.push(f); return f; },
    createStereoPanner() { return node({ pan: param(0) }); },
    createOscillator() { return node({ type: 'sine', frequency: param(440), start() {}, stop() {} }); },
    createDynamicsCompressor() {
      const c = node({ threshold: param(-24), knee: param(30), ratio: param(12), attack: param(0.003), release: param(0.25) });
      made.compressors.push(c);
      return c;
    },
    createConvolver() { const c = node({ buffer: null, normalize: true }); made.convolvers.push(c); return c; }
  };
  return ctx;
}

function engineWith(names) {
  const ctx = mockCtx();
  const engine = new SoundEngine();
  engine.musicWanted = false;
  engine.init(ctx);
  engine.samples = new Map(names.map((n) => [n, [{ duration: 1.5, tag: n }]]));
  engine.loops = new Map();
  return { engine, ctx };
}

const lastSource = (ctx) => ctx.made.sources[ctx.made.sources.length - 1];

test('nivel de entrada: el disparo suelto más fuerte entra al compresor en el umbral o por debajo (no lo aplasta)', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../client/assets/sounds/manifest.json', import.meta.url), 'utf8'));
  // Archivos a -1 dBTP como mucho; cada perspectiva a la distancia más corta a la que suena (lejos desde 60 m,
  // silenciado lejano desde 30 m, con la atenuación del motor; la menor: francotirador, que se oye más lejos)
  const atten = (d, maxHear) => 40 * Math.log10(1 - d / maxHear);
  const minDist = (k) => (k.endsWith('_sup_far') ? atten(SUPPRESSED_FAR_M, SUPPRESSED_MAX_HEAR * 1.3) : k.endsWith('_far') ? atten(FAR_SAMPLE_M, 380) : 0);
  const hottestDb = Math.max(...Object.keys(manifest.samples).filter((k) => k.startsWith('shot_'))
    .map((k) => -1 + 20 * Math.log10(SHOT_VOLUME) + (manifest.gains?.[k] || 0) + minDist(k)));
  assert.ok(hottestDb <= WEAPON_BUS_COMPRESSOR.threshold + 0.5, `entra a ${hottestDb.toFixed(1)} dBFS`);
  assert.ok(WEAPON_BUS_COMPRESSOR.attack >= 0.005 && WEAPON_BUS_COMPRESSOR.attack <= 0.01, 'ataque que deja pasar el transitorio');
  assert.ok(SHOT_BUS_GAIN > 1, 'el nivel se recupera después del compresor');
});

test('motor: compresor en el bus de disparos (no en recargas) y limitador suave al final, con su compensación deshecha', () => {
  const { engine, ctx } = engineWith(['shot_rifle']);
  const bus = ctx.made.compressors.find((c) => engine._shotBus.out === c);
  // La salida general pasa por un paso-bajo abierto (muffleMix, explosiones cercanas y aturdido) antes del limitador
  assert.equal(engine.masterGain.out, engine._muffle, 'paso-bajo de la mezcla antes del limitador');
  assert.equal(engine._muffle.frequency.value, 20000, 'abierto mientras no hay explosión cerca');
  const master = ctx.made.compressors.find((c) => engine._muffle.out === c);
  assert.ok(bus && master, 'dos compresores');
  assert.equal(engine.catGains.weapons.out, engine.sfxGain, 'recargas y selección no pasan por el compresor');
  assert.equal(bus.out.out, engine.catGains.weapons, 'tras el compresor, al bus de armas (volumen del menú)');
  engine.playShot('rifle', 25, { x: 25, y: 0, z: 0 });
  assert.equal(lastSource(ctx).out.out.out, engine._shotBus, 'el disparo ajeno (con paneo) entra al bus de disparos');
  assert.equal(bus.threshold.value, WEAPON_BUS_COMPRESSOR.threshold);
  assert.equal(bus.knee.value, WEAPON_BUS_COMPRESSOR.knee);
  assert.equal(bus.ratio.value, WEAPON_BUS_COMPRESSOR.ratio);
  assert.equal(bus.attack.value, WEAPON_BUS_COMPRESSOR.attack);
  assert.equal(bus.release.value, WEAPON_BUS_COMPRESSOR.release);
  assert.equal(master.ratio.value, MASTER_LIMITER.ratio);
  // Salida del compresor: ganancia 1/makeup por la recuperación de nivel
  assert.ok(Math.abs(bus.out.gain.value - SHOT_BUS_GAIN / compressorMakeupGain(WEAPON_BUS_COMPRESSOR)) < 1e-9);
  assert.equal(master.out.out, ctx.destination);
});

test('motor: el disparo propio usa la toma _own por la sala estéreo; el ajeno cerca/lejos la suya', () => {
  const { engine, ctx } = engineWith(['shot_rifle', 'shot_rifle_own', 'shot_rifle_far']);
  engine.playShot('rifle', 0, null);
  assert.equal(lastSource(ctx).buffer.tag, 'shot_rifle_own');
  // Dos salas compartidas: la corta y la larga de los interiores (su envío lo abre setEnclosure)
  assert.ok(ctx.made.convolvers.length === 2 && ctx.made.convolvers.every((c) => c.buffer), 'sala corta y larga compartidas');
  engine.playShot('rifle', 25, { x: 25, y: 0, z: 0 });
  assert.equal(lastSource(ctx).buffer.tag, 'shot_rifle');
  engine.playShot('rifle', 90, { x: 90, y: 0, z: 0 });
  // A 90 m: la toma lejana y, después, su eco exterior (la misma, más grave: shotEchoDelay)
  const shot = ctx.made.sources[ctx.made.sources.length - 2];
  const echo = lastSource(ctx);
  assert.equal(shot.buffer.tag, 'shot_rifle_far');
  assert.equal(echo.buffer.tag, 'shot_rifle_far');
  const rate = shot.playbackRate.value;
  assert.ok(rate >= 1 - SHOT_PITCH_JITTER && rate <= 1 + SHOT_PITCH_JITTER);
  assert.ok(echo.playbackRate.value < rate, 'el eco, más grave');
  // Las mismas dos salas aunque se dispare mucho
  for (let i = 0; i < 5; i++) engine.playShot('rifle', 0, null);
  assert.equal(ctx.made.convolvers.length, 2);
});

test('motor: disparo silenciado = muestra _sup sin cambio de tono ni paso bajo extra', () => {
  const { engine, ctx } = engineWith(['shot_assault_rifle', 'shot_assault_rifle_sup', 'shot_assault_rifle_sup_far']);
  const filtersBefore = ctx.made.filters.length;
  engine.playShot('assault_rifle', 12, { x: 12, y: 0, z: 0 }, true);
  const src = lastSource(ctx);
  assert.equal(src.buffer.tag, 'shot_assault_rifle_sup');
  assert.ok(Math.abs(src.playbackRate.value - 1) <= SUPPRESSED_PITCH_JITTER + 1e-9, `tono ${src.playbackRate.value}`);
  assert.equal(ctx.made.filters.length, filtersBefore, 'a 12 m sin filtro');
  assert.equal(ctx.made.sources.length, 1, 'sin chasquido sintético añadido (ya va en la muestra)');
  engine.playShot('assault_rifle', 50, { x: 50, y: 0, z: 0 }, true);
  assert.equal(lastSource(ctx).buffer.tag, 'shot_assault_rifle_sup_far');
  const f = ctx.made.filters[ctx.made.filters.length - 1];
  assert.equal(f.frequency.value, distanceLowpassHz(50, SUPPRESSED_MAX_HEAR));
});

test('motor: en ráfaga el disparo nuevo apaga la cola del anterior del mismo tirador (y nada más)', () => {
  const { engine, ctx } = engineWith(['shot_smg', 'shot_smg_own']);
  engine.playShot('smg', 0, null);
  // El disparo propio suma capas (golpe grave, mecanismo, eco del valle): la voz de la toma es la marcada con el arma
  const firstGain = engine.activeVoices.find((v) => v.shotWeapon === 'smg' && v.shotOwn).gainNode;
  engine.playShot('smg', 20, { x: 20, y: 0, z: 0 }); // otro jugador: no corta al propio
  assert.equal(firstGain.gain.calls.length, 0);
  ctx.currentTime = 1.08;
  engine.playShot('smg', 0, null);
  assert.ok(firstGain.gain.calls.some(([k, v]) => k === 'target' && v === 0), 'cola del primero en fundido');
  const first = engine.activeVoices.find((v) => v.gainNode === firstGain);
  assert.ok(!first || first.endTime <= 1.08 + 0.3, 'la voz cortada se libera pronto');
});

test('motor: la ganancia del manifiesto (lo que no cupo bajo el techo de pico) se aplica al disparo', (t) => {
  const { engine, ctx } = engineWith(['shot_pistol']);
  // Sin la variación de volumen de cada disparo (shotVolumeJitter: con 0,5 da 1)
  const rnd = Math.random;
  Math.random = () => 0.5;
  t.after(() => { Math.random = rnd; });
  engine.sampleGains = new Map([['shot_pistol', 10 ** (3 / 20)]]);
  engine.playShot('pistol', 10, { x: 10, y: 0, z: 0 });
  const g = ctx.made.gains[ctx.made.gains.length - 1].gain.value;
  engine.sampleGains = new Map();
  engine.playShot('pistol', 10, { x: 10, y: 0, z: 0 });
  const g0 = ctx.made.gains[ctx.made.gains.length - 1].gain.value;
  assert.ok(Math.abs(20 * Math.log10(g / g0) - 3) < 0.01);
});

test('motor: si el disparo nuevo no entra al pool (todas las voces importan más), la cola anterior sigue entera', () => {
  const { engine, ctx } = engineWith(['shot_smg', 'shot_smg_far']);
  const pos = { x: 59, y: 0, z: 0 };
  engine.playShot('smg', 59, pos);
  const prev = engine.activeVoices[engine.activeVoices.length - 1];
  for (let i = engine.activeVoices.length; i < 24; i++) {
    engine.activeVoices.push({ gainNode: { gain: { value: 1 } }, startTime: 1, endTime: 9, distance: 1, priority: VOICE_PRIORITY.NORMAL });
  }
  ctx.currentTime = 1.07;
  engine.playShot('smg', 61, { x: 61, y: 0, z: 0 }); // ya lejos (prioridad FAR): no roba a nadie
  assert.equal(prev.choked, undefined, 'no se cortó');
  assert.equal(prev.gainNode.gain.calls.length, 0);
});

test('motor: el sintetizador de respaldo también varía el tono como mucho 1,8 %', () => {
  const { engine, ctx } = engineWith([]);
  for (let i = 0; i < 20; i++) engine.playShot('smg', 5, { x: 5, y: 0, z: 0 });
  for (const s of ctx.made.sources) assert.ok(Math.abs(s.playbackRate.value - 1) <= SHOT_PITCH_JITTER + 1e-9, `tono ${s.playbackRate.value}`);
});

test('el disparo ajeno llega a 343 m/s (hasta 1,2 s) y el propio suena ya', () => {
  assert.equal(shotSoundDelay(0), 0);
  assert.equal(shotSoundDelay(120, true), 0, 'el propio no espera');
  assert.ok(Math.abs(shotSoundDelay(343) - 1) < 1e-9);
  assert.ok(Math.abs(shotSoundDelay(68.6) - 0.2) < 1e-9);
  assert.equal(shotSoundDelay(5000), MAX_SHOT_DELAY_S);
});

test('eco exterior solo en disparos ajenos lejanos', () => {
  assert.equal(shotEchoDelay(40), 0);
  assert.equal(shotEchoDelay(SHOT_ECHO.minM), 0);
  assert.equal(shotEchoDelay(200, true), 0);
  const e = shotEchoDelay(200);
  assert.ok(e > SHOT_ECHO.delay && e <= SHOT_ECHO.delay + SHOT_ECHO.maxExtra);
  assert.ok(shotEchoDelay(300) > shotEchoDelay(100), 'más lejos, el eco tarda más');
});
