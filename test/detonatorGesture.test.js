// Gesto del detonador en tercera persona (client/js/player/detonatorGesture.js): subir, quitar el seguro, apretar y
// bajar, sin saltos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DETONATOR_GESTURE as G, sampleDetonatorGesture, createDetonatorGestureSample } from '../client/js/player/detonatorGesture.js';

test('detonador en tercera persona: sube, quita el seguro antes de apretar, aprieta y baja', () => {
  const s = createDetonatorGestureSample();
  assert.equal(sampleDetonatorGesture(-1, s).done, true);
  assert.equal(sampleDetonatorGesture(0, s).blend, 0);
  const up = { ...sampleDetonatorGesture(G.raiseS, s) };
  assert.ok(up.blend > 0.99 && up.safety === 0 && up.press === 0, 'arriba con el seguro puesto');
  const armed = { ...sampleDetonatorGesture(G.pressAtS - 0.01, s) };
  assert.ok(armed.safety > 0.99 && armed.press === 0, 'seguro quitado antes de apretar');
  const pressed = { ...sampleDetonatorGesture(G.pressAtS + G.pressDownS + 0.05, s) };
  assert.equal(pressed.press, 1);
  assert.ok(sampleDetonatorGesture(G.durationS - 0.01, s).blend < 0.05, 'baja al final');
  assert.equal(sampleDetonatorGesture(G.durationS, s).done, true);
});

test('detonador en tercera persona: sin saltos (pasos de 1/240 s)', () => {
  const s = createDetonatorGestureSample();
  let prev = null;
  for (let t = 0; t <= G.durationS + 0.01; t += 1 / 240) {
    const cur = { ...sampleDetonatorGesture(t, s) };
    if (prev) {
      assert.ok(Math.abs(cur.blend - prev.blend) < 0.05, `brazo a ${t.toFixed(3)}`);
      assert.ok(Math.abs(cur.press - prev.press) < 0.08, `palanca a ${t.toFixed(3)}`);
    }
    prev = cur;
  }
});
