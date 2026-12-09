// test/viewmodelMuzzle.test.js
// La boca del arma de primera persona (escena y cámara propias, otro FOV) se reproyecta al mundo sin perder dónde se ve.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { muzzleBeforeImpact, projectViewmodelPoint, tracerVisualStart, TRACER_VIEW, claimShotVisual, SHOT_VISUAL_MAX_AGE_MS, toViewLocal, pinnedTracerStart, muzzleSmokeOrigin, MUZZLE_SMOKE_VIEW } from '../client/js/player/muzzleProject.js';

function cams() {
  const vm = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 6);
  const world = new THREE.PerspectiveCamera(90, 16 / 9, 0.05, 500);
  world.position.set(10, 2, -5);
  world.rotation.set(0.3, 1.1, 0);
  world.updateMatrixWorld(true);
  return { vm, world };
}

test('boca: un punto en el centro de la vista del viewmodel cae en el eje de la cámara del mundo', () => {
  const { vm, world } = cams();
  const out = new THREE.Vector3();
  projectViewmodelPoint({ x: 0, y: 0, z: -0.7 }, vm, world, 0.7, out);
  const fwd = new THREE.Vector3(0, 0, -1).transformDirection(world.matrixWorld);
  const expected = world.position.clone().addScaledVector(fwd, 0.7);
  assert.ok(out.distanceTo(expected) < 1e-6, `${out.toArray()} vs ${expected.toArray()}`);
});

test('boca: un punto abajo a la derecha sigue abajo a la derecha tras proyectar', () => {
  const { vm, world } = cams();
  const out = new THREE.Vector3();
  projectViewmodelPoint({ x: 0.2, y: -0.15, z: -0.6 }, vm, world, 0.8, out);
  const ndcVm = new THREE.Vector3(0.2, -0.15, -0.6).applyMatrix4(vm.projectionMatrix);
  const ndcW = out.clone().project(world);
  assert.ok(ndcW.x > 0 && ndcW.y < 0, `abajo a la derecha: ${ndcW.toArray()}`);
  // Misma posición en pantalla pese a FOV distintos
  assert.ok(Math.abs(ndcW.x - ndcVm.x) < 1e-5 && Math.abs(ndcW.y - ndcVm.y) < 1e-5);
});

test('boca: detrás de la cámara del arma no hay proyección', () => {
  const { vm, world } = cams();
  assert.equal(projectViewmodelPoint({ x: 0, y: 0, z: 0.5 }, vm, world, 1, new THREE.Vector3()), null);
});

test('trazadora: pared pegada al ojo (impacto antes que la boca) conserva el origen; impacto lejano usa la boca', () => {
  const eye = { x: 0, y: 1.6, z: 0 };
  const fwd = { x: 0, y: 0, z: -1 };
  const muzzle = { x: 0.1, y: 1.5, z: -0.6 };
  assert.equal(muzzleBeforeImpact(eye, fwd, muzzle, { x: 0, y: 1.6, z: -0.4 }), false);
  assert.equal(muzzleBeforeImpact(eye, fwd, muzzle, { x: 0, y: 1.6, z: -0.62 }), false, 'dentro de la holgura');
  assert.equal(muzzleBeforeImpact(eye, fwd, muzzle, { x: 0, y: 1.6, z: -20 }), true);
});

// ---- Inicio visible de la trazadora propia (tracerVisualStart) ----
// Ojo en el origen mirando a -Z (derecha +X, arriba +Y); la boca abajo a la derecha en cadera y casi bajo la cruz al
// apuntar. Sin el salto inicial (skip 0) para medir la mezcla sola.
const EYE = { x: 0, y: 0, z: 0 };
const FWD = { x: 0, y: 0, z: -1 };
const UP = { x: 0, y: 1, z: 0 };
const NO_SKIP = { ...TRACER_VIEW, skipHip: 0, skipAds: 0 };
/** Posición en pantalla (tangentes) de un punto visto desde EYE. */
const screen = (p) => ({ x: p.x / -p.z, y: p.y / -p.z });

test('trazadora: en cadera sale exactamente de la boca', () => {
  const muzzle = { x: 0.12, y: -0.1, z: -0.7 };
  const out = tracerVisualStart(EYE, FWD, UP, muzzle, { x: 0, y: 0, z: -30 }, 0, { x: 0, y: 0, z: 0 }, NO_SKIP);
  assert.ok(Math.hypot(out.x - muzzle.x, out.y - muzzle.y, out.z - muzzle.z) < 1e-9, JSON.stringify(out));
});

test('trazadora: apuntando no se desvía de lado (recta en pantalla hacia el impacto, también con dispersión)', () => {
  // Boca algo a la derecha de la línea de mira (arma ladeada o mira desplazada) e impacto fuera del centro
  const muzzle = { x: 0.02, y: -0.06, z: -0.8 };
  for (const end of [{ x: 0, y: 0, z: -40 }, { x: 0.6, y: -0.2, z: -25 }]) {
    const out = tracerVisualStart(EYE, FWD, UP, muzzle, end, 1, { x: 0, y: 0, z: 0 }, NO_SKIP);
    const s = screen(out);
    const e = screen(end);
    assert.ok(Math.abs(s.x - e.x) < 1e-9, `sin desvío lateral: ${s.x} vs ${e.x}`);
    assert.ok(s.y < e.y, 'sale por debajo de la cruz y sube hacia ella');
    assert.ok(e.y - s.y < Math.abs(muzzle.y / muzzle.z), 'más cerca de la cruz que la boca');
  }
});

test('trazadora: el desvío lateral baja de forma continua al apuntar', () => {
  const muzzle = { x: 0.12, y: -0.1, z: -0.7 };
  let prev = Infinity;
  for (const ads of [0, 0.25, 0.5, 0.75, 1]) {
    const out = tracerVisualStart(EYE, FWD, UP, muzzle, { x: 0, y: 0, z: -30 }, ads, { x: 0, y: 0, z: 0 }, NO_SKIP);
    const lat = Math.abs(screen(out).x);
    assert.ok(lat < prev || lat < 1e-9, `ads ${ads}: ${lat} >= ${prev}`);
    prev = lat;
  }
});

test('trazadora: empieza unos metros más allá sobre el tramo boca→impacto (más en mira), sin pasar de una fracción', () => {
  const muzzle = { x: 0.12, y: -0.1, z: -0.7 };
  const end = { x: 0, y: 0, z: -40 };
  const base = tracerVisualStart(EYE, FWD, UP, muzzle, end, 0, { x: 0, y: 0, z: 0 }, NO_SKIP);
  const hip = tracerVisualStart(EYE, FWD, UP, muzzle, end, 0, { x: 0, y: 0, z: 0 });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  assert.ok(Math.abs(dist(base, hip) - TRACER_VIEW.skipHip) < 1e-9, 'salto de cadera');
  // Sobre la recta boca→impacto
  const along = dist(base, hip) + dist(hip, end);
  assert.ok(Math.abs(along - dist(base, end)) < 1e-9, 'colineal');
  const adsBase = tracerVisualStart(EYE, FWD, UP, muzzle, end, 1, { x: 0, y: 0, z: 0 }, NO_SKIP);
  const ads = tracerVisualStart(EYE, FWD, UP, muzzle, end, 1, { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(dist(adsBase, ads) - TRACER_VIEW.skipAds) < 1e-9, 'salto en mira');
  // Disparo corto (pared a 2 m): el salto se limita a una fracción del tramo
  const near = { x: 0, y: 0, z: -2 };
  const nb = tracerVisualStart(EYE, FWD, UP, muzzle, near, 1, { x: 0, y: 0, z: 0 }, NO_SKIP);
  const n = tracerVisualStart(EYE, FWD, UP, muzzle, near, 1, { x: 0, y: 0, z: 0 });
  assert.ok(dist(nb, n) <= dist(nb, near) * TRACER_VIEW.skipMaxFrac + 1e-9, 'fracción máxima');
});

test('trazadora: con la pared pegada (impacto antes que la boca) no hay inicio visual (se usa el del servidor)', () => {
  const muzzle = { x: 0.12, y: -0.1, z: -0.7 };
  assert.equal(tracerVisualStart(EYE, FWD, UP, muzzle, { x: 0, y: 0, z: -0.5 }, 0.5, { x: 0, y: 0, z: 0 }), null);
});

test('trazadora: el eco del servidor se empareja con el disparo guardado (origen, arma, antigüedad y puntería)', () => {
  const fwd = { x: 0, y: 0, z: -1 };
  const slot = (t, weapon, x, forward = fwd) => ({ t, weapon, ox: x, oy: 1.6, oz: 0, forward });
  const end = (x) => ({ x, y: 1.6, z: -30 });
  let slots = [slot(1000, 'smg', 0), slot(1075, 'smg', 0.3), slot(1150, 'smg', 0.6), slot(-1, '', 0)];
  // El que coincide con el origen (5 cm) y el arma
  assert.equal(claimShotVisual(slots, { x: 0.31, y: 1.6, z: 0 }, end(0.31), 'smg', 1200), 1);
  assert.equal(slots[1].t, -1, 'queda libre');
  assert.equal(slots[0].t, -1, 'los más viejos del mismo arma sin eco se descartan (el servidor no los aceptó)');
  assert.equal(slots[2].t, 1150, 'el más nuevo sigue esperando su eco');
  slots = [slot(1000, 'smg', 0)];
  assert.equal(claimShotVisual(slots, { x: 0, y: 1.6, z: 0 }, end(0), 'pistol', 1200), -1, 'otra arma');
  assert.equal(claimShotVisual(slots, { x: 2, y: 1.6, z: 0 }, end(2), 'smg', 1200), -1, 'el servidor cambió el origen');
  assert.equal(claimShotVisual(slots, { x: 0, y: 1.6, z: 0 }, end(0), 'smg', 1000 + SHOT_VISUAL_MAX_AGE_MS + 1), -1, 'viejo');
});

test('trazadora: un disparo que el servidor no aceptó no desplaza el emparejamiento (gana la puntería)', () => {
  // Mismo sitio, el retroceso subió la mira entre tiros: el viejo (sin eco) apuntaba más abajo
  const low = { x: 0, y: -0.05, z: -1 };
  const l = Math.hypot(low.y, low.z);
  const slots = [
    { t: 1000, weapon: 'smg', ox: 0, oy: 1.6, oz: 0, forward: { x: 0, y: low.y / l, z: low.z / l } },
    { t: 1075, weapon: 'smg', ox: 0, oy: 1.6, oz: 0, forward: { x: 0, y: 0, z: -1 } }
  ];
  // Eco del segundo: impacto recto delante
  assert.equal(claimShotVisual(slots, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -30 }, 'smg', 1200), 1);
  assert.equal(slots[0].t, -1, 'el viejo sin eco se descarta');
  // Dos tiros iguales: primero el más viejo
  const same = [
    { t: 1100, weapon: 'smg', ox: 0, oy: 1.6, oz: 0, forward: { x: 0, y: 0, z: -1 } },
    { t: 1000, weapon: 'smg', ox: 0, oy: 1.6, oz: 0, forward: { x: 0, y: 0, z: -1 } }
  ];
  assert.equal(claimShotVisual(same, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -30 }, 'smg', 1200), 1);
});

test('trazadora: inicio vivo cada fotograma: con la boca de ahora sigue al arma; sin ella, pegado a la cámara', () => {
  const end = { x: 0, y: 0, z: -30 };
  const local = toViewLocal(EYE, FWD, UP, { x: 0.12, y: -0.1, z: -0.7 }, { x: 0, y: 0, z: 0 });
  // La cámara se desplazó 5 cm a la derecha en un fotograma (correr de lado): el inicio se mueve con ella
  const eye2 = { x: 0.05, y: 0, z: 0 };
  const a = pinnedTracerStart(eye2, FWD, UP, null, end, 0, local, { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(a.x - 0.17) < 1e-9 && Math.abs(a.y + 0.1) < 1e-9 && Math.abs(a.z + 0.7) < 1e-9, JSON.stringify(a));
  // Con la boca de este fotograma (el clip de disparo la subió): sale de ella, como tracerVisualStart
  const live = { x: 0.17, y: -0.06, z: -0.7 };
  const b = pinnedTracerStart(eye2, FWD, UP, live, end, 0.3, local, { x: 0, y: 0, z: 0 });
  const c = tracerVisualStart(eye2, FWD, UP, live, end, 0.3, { x: 0, y: 0, z: 0 });
  assert.ok(Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z) < 1e-12);
  // Al apuntar con la cámara movida, sin desvío lateral respecto al impacto visto desde el ojo de ahora
  const d = pinnedTracerStart(eye2, FWD, UP, { x: 0.07, y: -0.06, z: -0.7 }, { x: 0.05, y: 0, z: -30 }, 1, local, { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(d.x - 0.05) < 1e-9, `recta: ${d.x}`);
});

test('trazadora: el inicio pasa a coordenadas de la cámara del disparo (queda pegado al arma en pantalla)', () => {
  const eye = { x: 3, y: 1.6, z: -2 };
  const fwd = { x: 1, y: 0, z: 0 }; // mira a +X: la derecha (adelante × arriba) es +Z
  const up = { x: 0, y: 1, z: 0 };
  const p = { x: 3 + 0.7, y: 1.6 - 0.1, z: -2 + 0.12 };
  const out = toViewLocal(eye, fwd, up, p, { x: 0, y: 0, z: 0 });
  // Adelante = -Z de la cámara; derecha = adelante × arriba = (0,0,1) en el mundo
  assert.ok(Math.abs(out.z + 0.7) < 1e-9 && Math.abs(out.y + 0.1) < 1e-9 && Math.abs(out.x - 0.12) < 1e-9, JSON.stringify(out));
  // Con THREE: la cámara con esa orientación devuelve el mismo punto al pasarlo al mundo
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(eye.x, eye.y, eye.z);
  cam.lookAt(eye.x + 1, eye.y, eye.z);
  cam.updateMatrixWorld(true);
  const w = cam.localToWorld(new THREE.Vector3(out.x, out.y, out.z));
  assert.ok(w.distanceTo(new THREE.Vector3(p.x, p.y, p.z)) < 1e-9, w.toArray().join());
});

test('humo de la boca: en cadera sale de la boca proyectada, entero', () => {
  const eye = new THREE.Vector3(1, 1.6, 2);
  const fwd = new THREE.Vector3(0, 0, -1);
  const up = new THREE.Vector3(0, 1, 0);
  const muzzle = new THREE.Vector3(1.18, 1.42, 1.4);
  const out = new THREE.Vector3();
  const scale = muzzleSmokeOrigin(eye, fwd, up, muzzle, 0, 1, out);
  assert.equal(scale, 1);
  assert.ok(out.distanceTo(muzzle) < 1e-9);
});

test('humo de la boca: apuntando (cualquier mira) va centrado bajo la cruz, a la profundidad de la boca y más tenue', () => {
  const eye = new THREE.Vector3(1, 1.6, 2);
  const fwd = new THREE.Vector3(0, 0, -1);
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(fwd, up);
  // Boca un poco a la derecha y bajo la línea de mira (el arma ladeada o el sway): el humo salía de lado en la mira
  const muzzle = new THREE.Vector3(1.05, 1.54, 1.45);
  const out = new THREE.Vector3();
  for (const mag of [1, 1.25, 3, 4, 9]) {
    const scale = muzzleSmokeOrigin(eye, fwd, up, muzzle, 1, mag, out);
    const d = out.clone().sub(eye);
    assert.ok(Math.abs(d.dot(right)) < 1e-9, `mag ${mag}: sin desvío lateral`);
    assert.ok(Math.abs(d.dot(fwd) - muzzle.clone().sub(eye).dot(fwd)) < 1e-9, 'a la profundidad de la boca');
    const drop = muzzle.clone().sub(eye).dot(up);
    assert.ok(Math.abs(d.dot(up) - drop * MUZZLE_SMOKE_VIEW.keepDrop) < 1e-9, 'bajo la cruz, con parte de la caída');
    assert.ok(d.dot(up) < 0, 'por debajo de la cruz');
    assert.ok(Math.abs(scale - MUZZLE_SMOKE_VIEW.adsScale / mag) < 1e-9, `mag ${mag}: x${scale}`);
  }
  // A medio apuntar: entre la boca y el punto centrado, sin saltos
  muzzleSmokeOrigin(eye, fwd, up, muzzle, 0.5, 1, out);
  const mid = out.clone();
  const full = muzzleSmokeOrigin(eye, fwd, up, muzzle, 1, 1, new THREE.Vector3());
  assert.ok(full < 1);
  assert.ok(Math.abs(mid.clone().sub(eye).dot(right) - 0.5 * muzzle.clone().sub(eye).dot(right)) < 1e-9, 'la mitad del desvío');
});

test('humo de la boca: con la mira tapada (sin arma dibujada, sin boca) va centrado bajo la cruz a la distancia de siempre', () => {
  const eye = new THREE.Vector3(0, 1.6, 0);
  const fwd = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3(0, 1, 0);
  const out = new THREE.Vector3();
  const scale = muzzleSmokeOrigin(eye, fwd, up, null, 1, 4, out);
  const d = out.clone().sub(eye);
  assert.ok(Math.abs(d.dot(fwd) - MUZZLE_SMOKE_VIEW.depth) < 1e-9);
  assert.ok(Math.abs(d.dot(up) + MUZZLE_SMOKE_VIEW.drop * MUZZLE_SMOKE_VIEW.keepDrop) < 1e-9);
  assert.ok(Math.abs(d.z) < 1e-9, 'centrado');
  assert.ok(Math.abs(scale - MUZZLE_SMOKE_VIEW.adsScale / 4) < 1e-9);
  // Sin boca y en cadera (el arma aún carga, o sin boca medida): el desfase de siempre (delante, a la derecha y abajo),
  // entero; a medio apuntar, a medio camino hacia el punto centrado
  const right = new THREE.Vector3().crossVectors(fwd, up);
  assert.equal(muzzleSmokeOrigin(eye, fwd, up, null, 0, 1, out), 1);
  const hip = out.clone().sub(eye);
  assert.ok(Math.abs(hip.dot(fwd) - MUZZLE_SMOKE_VIEW.hipDepth) < 1e-9);
  assert.ok(Math.abs(hip.dot(right) - MUZZLE_SMOKE_VIEW.hipRight) < 1e-9);
  assert.ok(Math.abs(hip.dot(up) + MUZZLE_SMOKE_VIEW.hipDrop) < 1e-9);
  muzzleSmokeOrigin(eye, fwd, up, null, 0.5, 1, out);
  const centred = new THREE.Vector3();
  muzzleSmokeOrigin(eye, fwd, up, null, 1, 1, centred);
  assert.ok(out.distanceTo(hip.clone().add(eye).lerp(centred, 0.5)) < 1e-9);
});
