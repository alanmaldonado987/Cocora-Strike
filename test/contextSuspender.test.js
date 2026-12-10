// test/contextSuspender.test.js
// Escaparate de la sala (auditoría A7, revisión M4/M5): el contexto WebGL se suelta en partida y se recupera en la sala.
// No se suelta con una compilación a medias (three la sondearía cada 10 ms toda la partida) y restoreContext se pide
// solo después del evento webglcontextlost, reintentándolo si el navegador lo rechaza.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContextSuspender, MAX_RESTORE_TRIES } from '../client/js/ui/contextSuspender.js';

/** Lienzo falso: lose/restore como WEBGL_lose_context, con los eventos en otra tarea (como el navegador). */
function fakeCanvas({ refuseRestores = 0 } = {}) {
  const st = { lost: false, loses: 0, restores: 0, resumed: 0, frames: [], refuse: refuseRestores, compile: null, events: [] };
  let s = null;
  s = createContextSuspender({
    isLost: () => st.lost,
    lose: () => {
      st.loses++;
      st.lost = true;
      st.events.push(() => s.onContextLost());
    },
    restore: () => {
      st.restores++;
      if (st.refuse > 0) {
        st.refuse--;
        return; // INVALID_OPERATION: nada
      }
      st.events.push(() => {
        st.lost = false;
        s.onContextRestored();
      });
    },
    pendingCompile: () => st.compile,
    nextFrame: (fn) => st.frames.push(fn),
    onResumed: () => st.resumed++
  });
  const flush = async () => {
    await null;
    await null;
    while (st.events.length) st.events.shift()();
  };
  const frame = () => {
    const f = st.frames.splice(0);
    for (const fn of f) fn();
  };
  return { s, st, flush, frame };
}

test('partida y vuelta a la sala: se pierde el contexto, y se recupera después del evento de pérdida', async () => {
  const { s, st, flush } = fakeCanvas();
  s.suspend();
  assert.equal(st.loses, 1);
  // Vuelve a la sala ANTES de que llegue webglcontextlost: no se pide aún (el navegador lo rechazaría)
  s.resume();
  assert.equal(st.restores, 0);
  await flush(); // llega webglcontextlost -> se pide; luego webglcontextrestored
  assert.equal(st.restores, 1);
  await flush();
  assert.equal(st.lost, false);
  assert.equal(st.resumed, 1, 'compila y vuelve a dibujar');
  // Segunda partida
  s.suspend();
  await flush();
  assert.equal(st.loses, 2);
  s.resume();
  await flush();
  await flush();
  assert.equal(st.resumed, 2);
});

test('si el navegador rechaza restoreContext, se reintenta en el siguiente fotograma', async () => {
  const { s, st, flush, frame } = fakeCanvas({ refuseRestores: 2 });
  s.suspend();
  await flush();
  s.resume();
  assert.equal(st.restores, 1);
  frame();
  assert.equal(st.restores, 2);
  frame();
  assert.equal(st.restores, 3);
  await flush();
  assert.equal(st.lost, false);
  assert.equal(st.resumed, 1);
  frame();
  assert.equal(st.restores, 3, 'ya recuperado: no más intentos');
});

test('los reintentos tienen tope', async () => {
  const { s, st, flush, frame } = fakeCanvas({ refuseRestores: 1e9 });
  s.suspend();
  await flush();
  s.resume();
  for (let i = 0; i < MAX_RESTORE_TRIES * 2; i++) frame();
  assert.ok(st.restores <= MAX_RESTORE_TRIES + 1, `${st.restores}`);
});

test('con una compilación en curso se espera a que acabe para soltar el contexto (sin sondeo toda la partida)', async () => {
  const { s, st, flush } = fakeCanvas();
  let finish;
  st.compile = new Promise((r) => (finish = r));
  s.suspend();
  await flush();
  assert.equal(st.loses, 0, 'aún compilando');
  finish();
  st.compile = null;
  await flush();
  assert.equal(st.loses, 1);
});

test('si vuelve a la sala antes de que acabe la compilación, el contexto ni se suelta', async () => {
  const { s, st, flush } = fakeCanvas();
  let finish;
  st.compile = new Promise((r) => (finish = r));
  s.suspend();
  s.resume();
  assert.equal(st.resumed, 1, 'sigue dibujando');
  finish();
  await flush();
  assert.equal(st.loses, 0);
  assert.equal(s.suspended, false);
});

test('se vuelve a suspender mientras se recupera: al volver el contexto, se suelta otra vez', async () => {
  const { s, st, flush } = fakeCanvas();
  s.suspend();
  await flush();
  s.resume();
  s.suspend(); // la recuperación ya estaba pedida
  await flush();
  assert.equal(st.resumed, 0);
  assert.equal(st.loses, 2);
  assert.equal(st.lost, true);
});

test('una pérdida de verdad (no pedida) se recupera sola cuando el navegador la devuelve', () => {
  const { s, st } = fakeCanvas();
  s.onContextLost();
  assert.equal(st.restores, 0, 'la pide el navegador, no nosotros');
  s.onContextRestored();
  assert.equal(st.resumed, 1);
});

test('una compilación larga (más de 3 s) no hace soltar el contexto a medias: se espera lo que haga falta', async () => {
  const { s, st, flush } = fakeCanvas();
  let finish;
  st.compile = new Promise((r) => (finish = r));
  s.suspend();
  await new Promise((r) => setTimeout(r, 50));
  await flush();
  assert.equal(st.loses, 0, 'sin tope de espera: three no queda sondeando con el contexto perdido');
  finish();
  await flush();
  assert.equal(st.loses, 1);
});
