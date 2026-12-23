// test/audioEngine.test.js
// Tests unitarios del motor Web Audio: planificador lookahead, límite de 24 voces,
// offset aleatorio de ruido y espacialización estéreo direccional.

import test from 'node:test';
import assert from 'node:assert/strict';
import { AUDIO_CONFIG } from '../shared/mapData.js';
import { SoundEngine, computeStereoPan, VOICE_PRIORITY } from '../client/js/audio/audio.js';

function createMockAudioContext() {
  const events = {
    oscStarts: [],
    bufferStarts: [],
    stoppedNodes: [],
    stereoPans: []
  };

  const makeParam = (initial = 0, onSet = null) => ({
    value: initial,
    setValueAtTime(val, t) {
      this.value = val;
      onSet?.(val, t);
    },
    linearRampToValueAtTime(val) {
      this.value = val;
    },
    exponentialRampToValueAtTime(val) {
      this.value = val;
    },
    setTargetAtTime(val) {
      this.value = val;
    },
    cancelScheduledValues() {}
  });

  const ctx = {
    currentTime: 0,
    sampleRate: 44100,
    state: 'running',
    destination: {},
    events,
    resume() {
      this.state = 'running';
    },
    createGain() {
      return {
        gain: makeParam(1),
        connect() {}
      };
    },
    createOscillator() {
      const node = {
        type: 'sine',
        frequency: makeParam(440),
        onended: null,
        connect() {},
        start(when = 0) {
          events.oscStarts.push(when);
        },
        stop(when = 0) {
          events.stoppedNodes.push({ kind: 'osc', when, node });
        }
      };
      return node;
    },
    createBuffer(channels, length, sampleRate) {
      const arr = new Float32Array(length);
      return {
        duration: length / sampleRate,
        getChannelData: () => arr
      };
    },
    createBufferSource() {
      const node = {
        buffer: null,
        playbackRate: makeParam(1),
        onended: null,
        connect() {},
        start(when = 0, offset = 0, duration = 0) {
          events.bufferStarts.push({ when, offset, duration });
        },
        stop(when = 0) {
          events.stoppedNodes.push({ kind: 'buf', when, node });
        }
      };
      return node;
    },
    createBiquadFilter() {
      return {
        type: 'bandpass',
        Q: { value: 1 },
        frequency: makeParam(1000),
        connect() {}
      };
    },
    createStereoPanner() {
      return {
        pan: makeParam(0, (val) => events.stereoPans.push(val)),
        connect() {}
      };
    }
  };

  return ctx;
}

test('AUDIO_CONFIG establece el límite de 24 voces y ventana lookahead', () => {
  assert.equal(AUDIO_CONFIG.maxVoices, 24);
  assert.ok(AUDIO_CONFIG.scheduleAheadTimeSec > 0);
  assert.ok(AUDIO_CONFIG.lookaheadIntervalMs > 0);
});

test('música del lobby: el tema suena en bucle, se detiene al entrar a la partida y no arranca tarde', async () => {
  const mockCtx = createMockAudioContext();
  const engine = new SoundEngine(AUDIO_CONFIG);
  engine.init(mockCtx);
  const started = [];
  mockCtx.createBufferSource = () => {
    const src = { loop: false, buffer: null, connect() {}, disconnect() {}, start() { started.push(src); }, stop() { src.stopped = true; } };
    return src;
  };
  const fakeBuffer = { duration: 123 };
  const hadLocation = 'location' in globalThis;
  globalThis.location ??= { href: 'http://localhost/' };
  engine._musicBufferPromise = Promise.resolve(fakeBuffer);

  engine.musicWanted = true;
  engine.startAmbientMusic();
  await engine._musicBufferPromise;
  await null;
  assert.equal(started.length, 1);
  assert.equal(started[0].loop, true, 'el tema se repite sin cortes');
  assert.equal(started[0].buffer, fakeBuffer);

  engine.startAmbientMusic(); // pedirla otra vez no la duplica
  await null;
  assert.equal(started.length, 1);

  engine.stopAmbientMusic();
  assert.equal(started[0].stopped, true);
  // En partida no se guarda el tema decodificado (~47 MB): se suelta al pararlo
  assert.equal(engine._musicBufferPromise, null);

  // Al volver a la sala se vuelve a pedir y a decodificar (la descarga sale de la caché HTTP)
  const realFetch = globalThis.fetch;
  const fetched = [];
  let release = null;
  globalThis.fetch = async (url) => {
    fetched.push(url);
    await new Promise((r) => (release = r));
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  const decoded = { duration: 123 };
  mockCtx.decodeAudioData = async () => decoded;
  try {
    // Si la partida empieza mientras el tema aún carga, no debe sonar después (y no se guarda lo decodificado)
    engine.musicWanted = true;
    engine.startAmbientMusic();
    const pending = engine._musicBufferPromise;
    engine.musicWanted = false;
    engine.stopAmbientMusic();
    release();
    await pending;
    await null;
    assert.equal(started.length, 1);
    assert.equal(engine._musicBufferPromise, null);

    engine.musicWanted = true;
    engine.startAmbientMusic();
    release();
    await engine._musicBufferPromise;
    await null;
    assert.equal(fetched.length, 2, 'cada vuelta a la sala vuelve a pedir el tema');
    assert.equal(started.length, 2);
    assert.equal(started[1].buffer, decoded);
    assert.equal(started[1].loop, true);
  } finally {
    globalThis.fetch = realFetch;
  }
  engine.dispose();
  if (!hadLocation) delete globalThis.location;
});

test('gestor de polifonía aplica límite estricto de 24 voces robando la voz más lejana/antigua', () => {
  const mockCtx = createMockAudioContext();
  const engine = new SoundEngine(AUDIO_CONFIG);
  engine.init(mockCtx);
  engine.stopAmbientMusic();

  // Disparar 20 ráfagas de rifle (cada tiro genera 2 voces = 40 voces solicitadas en t=1.0s)
  mockCtx.currentTime = 1.0;
  for (let i = 0; i < 20; i++) {
    const dist = i === 3 ? 180 : 12 + i;
    engine.playShot('rifle', dist, { x: 10 + i, y: 0, z: 5 });
    assert.ok(
      engine.activeVoices.length <= AUDIO_CONFIG.maxVoices,
      `Superó el tope de 24 voces: ${engine.activeVoices.length}`
    );
  }
  assert.equal(engine.activeVoices.length, 24);
  // La voz lejana a 180m debe haber sido robada antes que las cercanas
  assert.equal(engine.activeVoices.some((v) => v.distance === 180), false);

  engine.dispose();
});

test('playFilteredNoise aplica offsets aleatorios variados sobre noiseBuffer evitando efecto metralleta', () => {
  const mockCtx = createMockAudioContext();
  const engine = new SoundEngine(AUDIO_CONFIG);
  engine.init(mockCtx);
  engine.stopAmbientMusic();

  mockCtx.events.bufferStarts.length = 0;
  for (let i = 0; i < 12; i++) {
    mockCtx.currentTime = 2.0 + i * 0.08;
    engine.playShot('smg', 5, { x: 4, y: 0, z: 3 });
  }

  const offsets = mockCtx.events.bufferStarts.map((b) => b.offset);
  assert.equal(offsets.length, 12);
  const uniqueOffsets = new Set(offsets.map((v) => v.toFixed(4)));
  assert.ok(uniqueOffsets.size >= 8, 'Los disparos deben arrancar desde offsets aleatorios distintos del buffer');
  for (const off of offsets) {
    assert.ok(off >= 0 && off < AUDIO_CONFIG.noiseBufferDurationSec);
  }

  engine.dispose();
});

test('computeStereoPan y playShot espacializan correctamente izquierda, centro y derecha según yaw de cámara', () => {
  // Oyente en (0,0) mirando hacia +Z (yaw = 0): derecha es -X, izquierda es +X
  const panRight = computeStereoPan(0, 0, 0, -20, 0);
  const panLeft = computeStereoPan(0, 0, 0, 20, 0);
  const panFront = computeStereoPan(0, 0, 0, 0, 25);
  const panSelf = computeStereoPan(10, 10, 0.7, 10.05, 10.02);

  assert.ok(panRight > 0.85, `Fuente a la derecha debe panear positivo (+1): ${panRight}`);
  assert.ok(panLeft < -0.85, `Fuente a la izquierda debe panear negativo (-1): ${panLeft}`);
  assert.equal(Math.abs(panFront) < 1e-6, true);
  assert.equal(panSelf, 0);

  // Verificar integración con StereoPannerNode en SoundEngine
  const mockCtx = createMockAudioContext();
  const engine = new SoundEngine(AUDIO_CONFIG);
  engine.init(mockCtx);
  engine.stopAmbientMusic();

  engine.updateListener(0, 1.6, 0, 0);
  mockCtx.events.stereoPans.length = 0;
  engine.playShot('pistol', 25, { x: -25, y: 1.5, z: 0 });
  assert.ok(mockCtx.events.stereoPans.length >= 1);
  assert.ok(mockCtx.events.stereoPans[0] > 0.85);

  engine.dispose();
});

test('prioridad de voces: disparos lejanos de bots nunca roban los pasos, el salto ni la recogida del jugador', () => {
  const mockCtx = createMockAudioContext();
  const engine = new SoundEngine(AUDIO_CONFIG);
  engine.init(mockCtx);
  engine.stopAmbientMusic();
  mockCtx.currentTime = 2.0;

  // Pool lleno de disparos de bots a media y larga distancia
  for (let i = 0; i < 30; i++) engine.playShot('assault_rifle', i % 2 ? 90 : 25, { x: 30, y: 0, z: 30 });
  assert.equal(engine.activeVoices.length, AUDIO_CONFIG.maxVoices);

  // Sonidos propios: entran robando primero las voces lejanas y luego las normales
  engine.playFootstep('stone', true);
  engine.playJump(false);
  engine.playPickup();
  engine.playParachuteOpen();
  const local = engine.activeVoices.filter((v) => v.priority === VOICE_PRIORITY.LOCAL).length;
  assert.ok(local >= 14, `deberían sonar todas las voces locales (${local})`);

  // Más disparos lejanos después: ninguna voz local se pierde
  for (let i = 0; i < 40; i++) engine.playShot('sniper', 150, { x: -80, y: 0, z: 10 });
  const localAfter = engine.activeVoices.filter((v) => v.priority === VOICE_PRIORITY.LOCAL).length;
  assert.equal(localAfter, local);
  assert.ok(engine.activeVoices.length <= AUDIO_CONFIG.maxVoices);

  engine.dispose();
});

test('robo de voz con fundido corto (sin clic) y AudioContext suspendido/interrumpido se reanuda', () => {
  const mockCtx = createMockAudioContext();
  const engine = new SoundEngine(AUDIO_CONFIG);
  engine.init(mockCtx);
  engine.stopAmbientMusic();
  mockCtx.currentTime = 1.0;
  for (let i = 0; i < 25; i++) engine.playShot('pistol', 10 + i, { x: 5, y: 0, z: 5 });
  // (los disparos ajenos suenan cuando llega su sonido, 343 m/s: una voz robada que aún no empezaba se para en su inicio)
  const latest = 1.0 + (10 + 24) / 343;
  const stops = mockCtx.events.stoppedNodes.filter((n) => n.when > 1.0 && n.when < latest + 0.05);
  assert.ok(stops.length >= 1, 'la voz robada se detiene tras un fundido breve, no en seco');

  mockCtx.state = 'interrupted';
  engine.ensureRunning();
  assert.equal(mockCtx.state, 'running');
  mockCtx.state = 'suspended';
  engine.init(); // cualquier interacción posterior reanuda
  assert.equal(mockCtx.state, 'running');
  engine.dispose();
});

test('pasos por superficie: cada material produce un timbre distinto y la firma antigua sigue funcionando', () => {
  const mockCtx = createMockAudioContext();
  const engine = new SoundEngine(AUDIO_CONFIG);
  engine.init(mockCtx);
  engine.stopAmbientMusic();
  const counts = {};
  for (const surf of ['grass', 'stone', 'wood', 'metal', 'sand', 'water']) {
    const before = mockCtx.events.oscStarts.length + mockCtx.events.bufferStarts.length;
    engine.playFootstep(surf, false);
    counts[surf] = mockCtx.events.oscStarts.length + mockCtx.events.bufferStarts.length - before;
    assert.ok(counts[surf] >= 2, `${surf} usa al menos dos capas`);
  }
  assert.ok(counts.metal > counts.sand, 'el metal suma parciales resonantes');
  // Compatibilidad con la firma anterior (booleano = agua)
  assert.doesNotThrow(() => engine.playFootstep(true));
  assert.doesNotThrow(() => engine.playFootstep(false, true));
  engine.dispose();
});
