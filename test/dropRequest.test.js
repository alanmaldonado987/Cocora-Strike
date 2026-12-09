// test/dropRequest.test.js
// Soltar el arma (Y, client/js/player/dropRequest.js): con gesto el aviso sale a su tiempo y solo si el gesto sigue;
// sin gesto (tercera persona) o si el gesto falla, en el acto.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestDrop } from '../client/js/player/dropRequest.js';

function harness({ played = 0.62, still = true, throws = false } = {}) {
  const sent = [];
  const timers = [];
  const state = { still };
  const ms = requestDrop({
    play: () => {
      if (throws) throw new Error('roto');
      return played;
    },
    sendAt: 0.16,
    stillDropping: () => state.still,
    send: () => sent.push(1),
    schedule: (fn, t) => timers.push({ fn, t })
  });
  return { ms, sent, timers, state };
}

test('primera persona: el aviso sale a los 160 ms si el gesto sigue', () => {
  const h = harness();
  assert.equal(h.ms, 160);
  assert.equal(h.sent.length, 0, 'aún no');
  assert.equal(h.timers[0].t, 160);
  h.timers[0].fn();
  assert.equal(h.sent.length, 1);
});

test('disparar o apuntar en ese rato corta el gesto: el arma vuelve y no se suelta', () => {
  const h = harness();
  h.state.still = false;
  h.timers[0].fn();
  assert.equal(h.sent.length, 0);
});

test('sin gesto (tercera persona) o si el gesto falla: el aviso en el acto', () => {
  for (const h of [harness({ played: 0 }), harness({ throws: true })]) {
    assert.equal(h.ms, 0);
    assert.equal(h.sent.length, 1);
    assert.equal(h.timers.length, 0);
  }
});
