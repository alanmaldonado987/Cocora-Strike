// test/pointerLockSimulado.test.js
// En un navegador automatizado la captura del mouse se simula: un Chrome invisible encerraba el cursor real del equipo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installSimulatedPointerLock } from '../client/js/core/simulatedPointerLock.js';

/** Una página mínima; `real` cuenta las capturas que sí llegarían al sistema. */
function fakePage(webdriver) {
  const calls = { real: 0 };
  class Element {
    requestPointerLock() { calls.real++; }
  }
  const document = Object.assign(new EventTarget(), { pointerLockElement: null, exitPointerLock() { calls.real++; } });
  return { calls, win: { navigator: { webdriver }, Element, document } };
}
const changed = (doc) => new Promise((resolve) => doc.addEventListener('pointerlockchange', resolve, { once: true }));

test('automatizado: captura y suelta avisando, sin tocar el mouse del sistema', async () => {
  const { win, calls } = fakePage(true);
  assert.equal(installSimulatedPointerLock(win), true);
  const canvas = new win.Element();
  let event = changed(win.document);
  await canvas.requestPointerLock({ unadjustedMovement: true });
  await event;
  assert.equal(win.document.pointerLockElement, canvas);
  event = changed(win.document);
  win.document.exitPointerLock();
  await event;
  assert.equal(win.document.pointerLockElement, null);
  assert.equal(calls.real, 0);
});

test('automatizado: soltar sin haber capturado no avisa', async () => {
  const { win } = fakePage(true);
  installSimulatedPointerLock(win);
  let events = 0;
  win.document.addEventListener('pointerlockchange', () => events++);
  win.document.exitPointerLock();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(events, 0);
});

test('jugador: la captura es la del navegador', () => {
  for (const webdriver of [false, undefined]) {
    const { win, calls } = fakePage(webdriver);
    assert.equal(installSimulatedPointerLock(win), false);
    new win.Element().requestPointerLock();
    assert.equal(calls.real, 1);
    assert.equal(win.document.pointerLockElement, null);
  }
});
