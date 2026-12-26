// test/healDuration.test.js
// Curarse dura según el objeto (la venda 3 s, el botiquín 4 s; shared/config.js healDurationMs): el servidor fija
// healingUntil y envía esa duración, los bots usan la misma, va lento toda la curación y cancelar sigue funcionando.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEAL_CONFIG, healDurationMs } from '../shared/mapData.js';
import { HEAL_PHASES, healCues, sampleHeal, createHealSample } from '../client/js/player/healTimeline.js';

const EXPECTED = { bandage: 3000, medkit: 4000 };

test('duración por objeto: la venda 3 s, el botiquín 4 s (y el respaldo para lo desconocido)', () => {
  assert.deepEqual({ bandage: healDurationMs('bandage'), medkit: healDurationMs('medkit') }, EXPECTED);
  assert.equal(healDurationMs(null), HEAL_CONFIG.durationMs);
  assert.equal(healDurationMs('pocion'), HEAL_CONFIG.durationMs);
});

test('la historia se reparte sin prisa en la duración nueva: ninguna fase demasiado corta ni demasiado larga', () => {
  const s = createHealSample();
  for (const item of ['bandage', 'medkit']) {
    const dur = EXPECTED[item] / 1000;
    for (const ph of HEAL_PHASES[item]) {
      const sec = (ph.to - ph.from) * dur;
      assert.ok(sec >= 0.25 && sec <= 1.6, `${item}/${ph.name}: ${sec.toFixed(2)} s`);
    }
    // Los avisos de sonido dentro de la curación, en orden y separados (no se pisan)
    const cues = healCues(item, EXPECTED[item]);
    assert.ok(cues.at(-1).t < dur);
    for (let i = 1; i < cues.length; i++) assert.ok(cues[i].t - cues[i - 1].t >= 0.2, `${item}: ${cues[i - 1].event} → ${cues[i].event}`);
    sampleHeal(item, dur, dur, s);
    assert.equal(s.phase, 'stow');
  }
});
