// test/interactSounds.test.js
// Sonidos de los gestos de las manos (sfxRegistry.INTERACT_SOUNDS, audio.playInteractSound / playInteractCues): cada
// aviso de la historia tiene sonido, las muestras existen, suenan a su tiempo y los de otros jugadores solo de cerca.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { INTERACT_SOUNDS, INTERACT_HEAR_M, SFX_SAMPLES } = await import('../client/js/audio/sfxRegistry.js');
const { INTERACT_CUES } = await import('../client/js/player/interactTimeline.js');
const { SoundEngine } = await import('../client/js/audio/audio.js');

const manifest = JSON.parse(fs.readFileSync(new URL('../client/assets/sounds/manifest.json', import.meta.url), 'utf8'));
const legacy = new Set(Object.keys(manifest.samples || manifest));

test('cada aviso de los gestos tiene su sonido y sus muestras existen', () => {
  const names = new Set(Object.values(INTERACT_CUES).flatMap((l) => l.map((c) => c.name)));
  names.add('shove');
  for (const n of names) assert.ok(INTERACT_SOUNDS[n]?.length, `${n} sin sonido`);
  for (const [n, layers] of Object.entries(INTERACT_SOUNDS)) {
    for (const l of layers) {
      if (l.sample) assert.ok(SFX_SAMPLES.includes(l.sample) || legacy.has(l.sample), `${n}: ${l.sample} no existe`);
      else assert.ok(l.beep > 200 && l.beep < 5000, `${n}: pitido`);
      assert.ok(l.gain > 0 && l.gain <= 0.6, `${n}: nivel discreto`);
      assert.ok(l.delay >= 0 && l.delay < 0.3);
    }
  }
});

/** Motor con lo justo: anota las muestras y los pitidos. */
function fakeEngine() {
  const e = Object.create(SoundEngine.prototype);
  const log = [];
  Object.assign(e, {
    ctx: { currentTime: 10 },
    muted: false,
    playSample: (name, o) => {
      log.push({ name, when: o.when, distance: o.distance, sourcePos: o.sourcePos });
      return true;
    },
    _playPunchOsc: (type, f, f2, dur, gain, o) => log.push({ beep: f, when: o.when, gain }),
    playFilteredNoise: () => log.push({ noise: true })
  });
  return { e, log };
}

test('el propio suena sin posición; el de otro, en su sitio y solo de cerca', () => {
  const { e, log } = fakeEngine();
  assert.equal(e.playInteractSound('door_push'), true);
  assert.equal(log[0].name, 'imp_wood');
  assert.equal(log[0].sourcePos, null);
  log.length = 0;
  const pos = { x: 3, y: 1, z: 2 };
  e.playInteractSound('cloth', 8, pos);
  assert.equal(log[0].sourcePos, pos);
  assert.equal(log[0].distance, 8);
  log.length = 0;
  assert.equal(e.playInteractSound('cloth', INTERACT_HEAR_M + 1, pos), false, 'lejos no se oye');
  assert.equal(log.length, 0);
  assert.equal(e.playInteractSound('nada'), false);
  // El mando: clic y dos pitidos al encender
  e.playInteractSound('ctrl_on');
  assert.deepEqual(log.map((x) => (x.beep ? 'beep' : x.name)), ['detonator_click', 'beep', 'beep']);
});

test('un gesto entero (tercera persona y otros jugadores): cada sonido a su tiempo', () => {
  const { e, log } = fakeEngine();
  e.playInteractCues('gift', true, 5, { x: 0, y: 0, z: 0 });
  const t = INTERACT_CUES.gift;
  assert.equal(log[0].name, 'heal_cloth');
  assert.ok(Math.abs(log[0].when - (10 + t[0].t)) < 1e-9);
  assert.ok(log.some((x) => x.name === 'heal_tape' && Math.abs(x.when - (10 + t[1].t)) < 1e-9), 'el papel a su tiempo');
  log.length = 0;
  e.playInteractCues('door', false);
  assert.equal(log[0].name, 'rl_tube_unlock', 'tirar: el pestillo');
  log.length = 0;
  e.playInteractCues('flip', true, 3, { x: 0, y: 0, z: 0 });
  assert.ok(log.some((x) => x.name === 'imp_metal'), 'un empujón');
});
