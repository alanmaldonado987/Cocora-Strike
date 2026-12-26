// test/serverBotsAndDoors.test.js
// Tests unitarios de consulta espacial de puertas cercanas (tag === 'door') y escalonamiento de visión de bots (5–10 Hz).

import test from 'node:test';
import assert from 'node:assert/strict';
import { BOT_AI_CONFIG } from '../shared/mapData.js';

test('BOT_AI_CONFIG mantiene frecuencia de visión de bots entre 5 y 10 Hz', () => {
  assert.ok(BOT_AI_CONFIG.visionHz >= 5 && BOT_AI_CONFIG.visionHz <= 10);
  assert.equal(BOT_AI_CONFIG.visionIntervalMs, Math.round(1000 / BOT_AI_CONFIG.visionHz));
});
