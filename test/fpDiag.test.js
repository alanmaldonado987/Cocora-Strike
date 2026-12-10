// test/fpDiag.test.js
// Diagnóstico de la primera persona (client/js/ui/fpDiag.js, ?diag o F9): qué muestra para la captura de un jugador sin
// manos ni arma, la bandera "INTERBLOQUEO?" de la cola de construcción, los avisos guardados y que cerrado no haga nada
// por fotograma.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readyRig, fakeRenderer, frame } from './helpers/fpRigHarness.js';

const { fpDiagSnapshot, formatFpDiag, captureFpWarnings, installFpDiag, DIAG_STUCK_MS } = await import('../client/js/ui/fpDiag.js');

const player = (rig) => ({ fpRig: rig, alive: true, state: 'ground', cameraMode: 'first', viewMode: 'first', isSwimming: false, emoteId: null, isDriving: () => false, isMountFp: () => false });

test('instantánea: motor, jugador, arma, cola, banderas y cámara del arma; sin interbloqueo con la cola normal', async () => {
  const rig = await readyRig({ compileMs: 5 });
  for (let i = 0; i < 3; i++) frame(rig);
  const renderer = Object.assign(fakeRenderer(), { userData: { backend: 'WebGL' }, debug: { checkShaderErrors: false } });
  const snap = fpDiagSnapshot({ renderer, localPlayer: player(rig), droneControl: { isControlling: () => false, viewOnDrone: () => false }, quality: 'media' });
  assert.equal(snap.motor.backend, 'WebGL');
  assert.equal(snap.motor.calidad, 'media');
  assert.equal(snap.jugador.vista, 'first');
  assert.equal(snap.arma.ranura, 'fists');
  assert.equal(snap.arma.dibujado, 'pack');
  assert.equal(snap.arma.estadoPack, 'ready');
  assert.ok(snap.arma.mallasVisibles > 0);
  assert.equal(snap.cola.interbloqueo, false);
  assert.equal(snap.camaraArma.nanProyeccion, false);
  assert.equal(snap.camaraArma.capas, 1);
  const text = formatFpDiag(snap);
  assert.match(text, /DIAGNÓSTICO PRIMERA PERSONA/);
  assert.match(text, /dibujado=pack/);
  assert.doesNotMatch(text, /INTERBLOQUEO/);
  assert.doesNotThrow(() => JSON.stringify(snap), 'se copia como JSON');
});

test('cola: dos construcciones paradas más de 10 s -> "INTERBLOQUEO?" arriba del todo', async () => {
  const rig = await readyRig({ compileMs: 5 });
  const now = performance.now();
  const old = now - DIAG_STUCK_MS - 1000;
  rig._building.add({ key: 'smg', slot: 'smg', phase: 'interpretar', phaseAt: old, startAt: old });
  rig._building.add({ key: 'assault_rifle', slot: 'assault_rifle', phase: 'texturas', phaseAt: old, startAt: old });
  try {
    const snap = fpDiagSnapshot({ renderer: fakeRenderer(), localPlayer: player(rig) }, now);
    assert.equal(snap.cola.interbloqueo, true);
    assert.equal(snap.cola.construyendo.length, 2);
    assert.match(snap.cola.construyendo[0], /smg \(prio \d, interpretar 11 s/);
    assert.ok(formatFpDiag(snap).startsWith('*** INTERBLOQUEO?'));
  } finally {
    rig._building.clear();
  }
});

test('avisos: se guardan los últimos 5 de la primera persona; los demás no', () => {
  const warn = console.warn;
  const err = console.error;
  // Por debajo del capturador, consolas mudas: los avisos de prueba no salen en la salida
  console.warn = () => {};
  console.error = () => {};
  captureFpWarnings();
  try {
    for (let i = 0; i < 7; i++) console.warn(`[viewmodel] aviso ${i}`);
    console.warn('[otro] no cuenta');
    console.error('THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false');
  } finally {
    console.warn = warn;
    console.error = err;
  }
  const { avisos } = fpDiagSnapshot({ renderer: null, localPlayer: null });
  assert.equal(avisos.length, 5);
  assert.match(avisos.at(-1), /Shader Error/);
  assert.match(avisos[0], /\[viewmodel\] aviso 3/);
  assert.ok(!avisos.some((a) => a.includes('[otro]')));
});

test('cerrado no hace nada por fotograma: solo el oyente de F9; F9 abre (y refresca cada 500 ms) y vuelve a cerrar', async () => {
  const listeners = [];
  const appended = [];
  const el = () => ({ style: {}, textContent: '', addEventListener() {}, append(...c) { this.children = c; }, remove() {} });
  const realDoc = globalThis.document;
  const realWin = globalThis.window;
  const realInterval = globalThis.setInterval;
  let intervals = 0;
  globalThis.setInterval = (fn, ms) => {
    intervals++;
    return realInterval(fn, ms);
  };
  globalThis.document = /** @type {any} */ ({ createElement: el, body: { appendChild: (c) => appended.push(c) } });
  globalThis.window = /** @type {any} */ ({ ...realWin, location: { search: '' }, addEventListener: (type, fn) => listeners.push([type, fn]) });
  try {
    const rig = await readyRig({ compileMs: 5 });
    const diag = installFpDiag({ renderer: fakeRenderer(), localPlayer: player(rig) });
    assert.deepEqual(listeners.map((l) => l[0]), ['keydown']);
    assert.equal(appended.length, 0, 'sin DOM hasta abrirlo');
    assert.equal(intervals, 0, 'sin trabajo periódico cerrado');
    const key = listeners[0][1];
    key({ code: 'F9', repeat: false, shiftKey: false, preventDefault() {} });
    assert.equal(appended.length, 1);
    assert.equal(intervals, 1);
    assert.match(appended[0].children[1].textContent, /DIAGNÓSTICO PRIMERA PERSONA/);
    key({ code: 'F9', repeat: false, shiftKey: false, preventDefault() {} });
    assert.equal(appended[0].style.display, 'none');
    diag.close();
  } finally {
    globalThis.setInterval = realInterval;
    globalThis.document = realDoc;
    globalThis.window = realWin;
  }
});
