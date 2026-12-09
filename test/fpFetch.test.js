// test/fpFetch.test.js
// Descargas de primera persona (client/js/player/fpFetch.js): el tiempo límite es de inactividad, no total. Una
// descarga lenta pero que avanza (red móvil, varios GLB a la vez) llega entera; una atascada (sin bytes durante idleMs)
// se corta y cuenta como fallo, que es lo que hace que se vea el viewmodel de siempre y se reintente (fpPackState.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchBytesIdle, FP_FETCH_IDLE_MS } from '../client/js/player/fpFetch.js';

/**
 * fetch de prueba: las cabeceras a los `headMs` y después un trozo de `chunk` bytes cada `everyMs` (`count` trozos; con
 * `stallAfter` se queda callada tras ese número de trozos). Respeta la señal de aborto como el fetch de verdad.
 */
function fakeFetch({ headMs = 0, everyMs = 10, count = 5, chunk = 4, stallAfter = Infinity, status = 200 } = {}) {
  const calls = { aborted: false, cancelled: false };
  const fn = (url, init) => new Promise((resolve, reject) => {
    const signal = init?.signal;
    let head = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined);
    // Como el fetch de verdad: abortar antes de las cabeceras no deja nada pendiente
    const onAbort = () => { calls.aborted = true; clearTimeout(head); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); };
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    head = setTimeout(() => {
      if (signal?.aborted) return;
      signal?.removeEventListener('abort', onAbort);
      let sent = 0;
      let timer = 0;
      const body = new ReadableStream({
        start(ctrl) {
          signal?.addEventListener('abort', () => { calls.aborted = true; clearTimeout(timer); ctrl.error(new Error('aborted')); }, { once: true });
          const tick = () => {
            if (sent >= count) return ctrl.close();
            if (sent >= stallAfter) return; // sin más bytes ni cierre
            ctrl.enqueue(new Uint8Array(chunk).fill(sent + 1));
            sent++;
            timer = setTimeout(tick, everyMs);
          };
          timer = setTimeout(tick, everyMs);
        },
        cancel() { calls.cancelled = true; clearTimeout(timer); }
      });
      resolve({ ok: status >= 200 && status < 300, status, body, arrayBuffer: async () => new ArrayBuffer(0) });
    }, headMs);
  });
  return { fn, calls };
}

test('descarga lenta pero que avanza: llega entera aunque dure mucho más que el tiempo de inactividad', async () => {
  const { fn } = fakeFetch({ everyMs: 30, count: 8, chunk: 3 });
  const t0 = Date.now();
  const buf = await fetchBytesIdle('/x.glb', 80, fn);
  assert.ok(Date.now() - t0 >= 200, 'duró más que idleMs');
  const bytes = new Uint8Array(buf);
  assert.equal(bytes.length, 24);
  assert.deepEqual([...bytes.slice(0, 4)], [1, 1, 1, 2]);
  assert.equal(bytes[23], 8);
});

test('descarga atascada (sin bytes durante idleMs): se corta con un error y aborta la petición', async () => {
  const { fn, calls } = fakeFetch({ everyMs: 10, count: 10, stallAfter: 2 });
  await assert.rejects(fetchBytesIdle('/x.glb', 60, fn), /sin datos/);
  assert.equal(calls.aborted, true);
});

test('servidor que no contesta: se corta a los idleMs sin cabeceras', async () => {
  const { fn, calls } = fakeFetch({ headMs: 10000 });
  const t0 = Date.now();
  await assert.rejects(fetchBytesIdle('/x.glb', 50, fn), /sin datos/);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(calls.aborted, true);
});

/** Temporizadores vivos del proceso (setTimeout sin disparar ni cancelar). */
const liveTimers = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;

test('error HTTP: falla con el código y cancela el cuerpo (no se queda descargando); sin cuerpo legible, el arrayBuffer', async () => {
  const before = liveTimers();
  const { fn, calls } = fakeFetch({ status: 404, everyMs: 5, count: 1000 });
  await assert.rejects(fetchBytesIdle('/x.glb', 50, fn), /HTTP 404/);
  assert.equal(calls.cancelled, true, 'el cuerpo del 404 se cancela');
  const plain = async () => ({ ok: true, status: 200, body: null, arrayBuffer: async () => new Uint8Array([7, 8]).buffer });
  assert.deepEqual([...new Uint8Array(await fetchBytesIdle('/y.json', 50, plain))], [7, 8]);
  assert.equal(liveTimers(), before, 'ningún temporizador suelto después de acabar');
  assert.ok(FP_FETCH_IDLE_MS >= 5000, 'en el juego, segundos de margen');
});

test('abortada antes de las cabeceras: no queda ningún temporizador vivo (ni el de inactividad ni el del servidor)', async () => {
  const before = liveTimers();
  const { fn } = fakeFetch({ headMs: 60000 });
  await assert.rejects(fetchBytesIdle('/x.glb', 30, fn), /sin datos/);
  assert.equal(liveTimers(), before);
});
