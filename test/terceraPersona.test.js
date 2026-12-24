// test/terceraPersona.test.js
// Tercera persona: cámara pegada al hombro, cambio de hombro, aviso de disparo bloqueado y el cuerpo (giro en el
// sitio, retroceso por arma, inclinación al esprintar). client/js/player/gameFeel.js, camera.js y tpAim.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import * as THREE from 'three';
import { generateCocoraMap } from '../shared/mapData.js';
import { PLAYER_STATE, PLAYER_EYE_HEIGHT, CAMERA_FEEL_CONFIG } from '../shared/mapData.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const {
  TP_CAMERA, shoulderSign, coverPeekSide, tpCameraPosition, TP_TURN, needsTurnStep, tpRecoilFor, TP_RECOIL,
  bodyLeanTarget, TP_LEAN, BODY_FADE
} = await import('../client/js/player/gameFeel.js');
const { cameraMethods } = await import('../client/js/player/camera.js');
const { muzzleBlocked, shotOriginKind, TP_AIM_BLOCK_MARGIN } = await import('../client/js/player/tpAim.js');

test('cámara pegada: sin resorte a pie, más cerca al apuntar y el resto de resortes cortos', () => {
  assert.equal(TP_CAMERA.followOnFoot, 0);
  assert.ok(TP_CAMERA.distAds < 2.15 && TP_CAMERA.distAds < TP_CAMERA.dist, 'apuntar acerca más que antes (2,15 m)');
  // Resortes críticos: 1/omega es la constante de tiempo; el encuadre llega en ~60-100 ms, el hombro en ~150
  assert.ok(1 / TP_CAMERA.frameOmega < 0.04 && 1 / TP_CAMERA.shoulderOmega < 0.05);
  assert.ok(TP_CAMERA.fireKickM > 0 && TP_CAMERA.fireKickM <= 0.03, 'el empujón del disparo es de centímetros');
  const out = { x: 0, y: 0, z: 0 };
  tpCameraPosition({ x: 1, y: 2, z: 3 }, { x: 0, y: 0, z: -1 }, 3, out);
  assert.deepEqual(out, { x: 1, y: 2, z: 0 });
});

test('hombro: signo, y al asomarse en cobertura el del lado por el que se asoma', () => {
  assert.equal(shoulderSign(1), 1);
  assert.equal(shoulderSign(-1), -1);
  assert.equal(shoulderSign(undefined), 1, 'por defecto, el derecho');
  // Derecha de la vista = +X: asomarse a +X es el hombro derecho, a -X el izquierdo, por encima ninguno
  assert.equal(coverPeekSide(0.3, 0, 1, 0), 1);
  assert.equal(coverPeekSide(-0.3, 0, 1, 0), -1);
  assert.equal(coverPeekSide(0.02, 0, 1, 0), 0);
  assert.equal(coverPeekSide(0, 0.4, 1, 0), 0, 'hacia adelante no es un lado');
});

/** Jugador mínimo para cameraMethods.updateCamera (lo que lee la rama de tercera persona a pie). */
function fakePlayer() {
  const p = Object.create(cameraMethods);
  Object.assign(p, {
    camera: new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 2000),
    x: 0, y: 10, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0,
    state: PLAYER_STATE.GROUND, alive: true, onGround: true, viewMode: 'third', cameraMode: 'third', equipped: 'fists',
    smoothCamPos: new THREE.Vector3(0, 40, -30), smoothCamVel: new THREE.Vector3(),
    eyeHeightSpring: { value: PLAYER_EYE_HEIGHT, vel: 0 }, camDistSpring: { value: 3.35, vel: 0 },
    fovSpring: { value: CAMERA_FEEL_CONFIG.baseThirdFov, vel: 0 }, landingSpring: { value: 0, vel: 0 },
    getAdsFov: () => 50
  });
  return p;
}
/** Posición de la cámara respecto al jugador, en ejes de su vista (derecha, arriba, atrás). */
function camInView(p) {
  const rel = p.camera.position.clone().sub(new THREE.Vector3(p.x, p.y, p.z));
  const right = new THREE.Vector3(-Math.cos(p.yaw), 0, Math.sin(p.yaw));
  const back = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
  return { right: rel.dot(right), up: rel.y, back: rel.dot(back) };
}

test('cámara pegada: tras girar 90° de golpe está ya en su sitio (sin retraso) y caminando no se balancea', () => {
  const p = fakePlayer();
  for (let i = 0; i < 30; i++) p.updateCamera(1 / 60, null, null, null, false, false, false);
  const before = camInView(p);
  assert.ok(before.back > 3 && before.right > 0.4, `detrás y al hombro derecho: ${JSON.stringify(before)}`);
  // Giro de 90° en un fotograma: la cámara ya está detrás del hombro en el mismo fotograma
  p.yaw += Math.PI / 2;
  p.updateCamera(1 / 60, null, null, null, false, false, false);
  const after = camInView(p);
  for (const k of ['right', 'up', 'back']) assert.ok(Math.abs(after[k] - before[k]) < 1e-3, `${k}: ${before[k]} → ${after[k]}`);
  // Caminando (con el balanceo activado) la cámara no sube ni baja respecto al jugador
  p.headBobEnabled = true;
  p.vx = 4;
  const ys = [];
  for (let i = 0; i < 40; i++) {
    p.walkPhase = i * 0.4;
    p.x += 4 / 60;
    p.updateCamera(1 / 60, null, null, null, true, false, false);
    ys.push(camInView(p).up);
  }
  assert.ok(Math.max(...ys) - Math.min(...ys) < 1e-3, 'sin balanceo en tercera persona');
});

test('cambio de hombro: la cámara pasa al otro lado y la sacudida no la mueve de sitio', async () => {
  const { updateSettings, getSettings } = await import('../client/js/core/settings.js');
  const was = getSettings().shoulderLeft;
  try {
    const p = fakePlayer();
    for (let i = 0; i < 30; i++) p.updateCamera(1 / 60, null, null, null, false, false, false);
    assert.ok(camInView(p).right > 0.4);
    p.toggleShoulder();
    assert.equal(getSettings().shoulderLeft, !was);
    for (let i = 0; i < 40; i++) p.updateCamera(1 / 60, null, null, null, false, false, false);
    assert.ok(camInView(p).right < -0.4, `hombro izquierdo: ${camInView(p).right}`);
    // Una explosión cerca: la cámara sigue en el mismo sitio respecto al jugador (solo gira)
    const at = camInView(p);
    p.triggerCameraShake(0.6, 0.5);
    p.updateCamera(1 / 60, null, null, null, false, false, false);
    const shaken = camInView(p);
    for (const k of ['right', 'up', 'back']) assert.ok(Math.abs(shaken[k] - at[k]) < 1e-3, `${k} quieto con la sacudida`);
  } finally {
    updateSettings({ shoulderLeft: was });
  }
});

test('disparo bloqueado: la bala choca con una pared entre la boca y el blanco; sin pared, no', () => {
  const map = generateCocoraMap(7);
  // Una caja ancha de verdad (una pared, no un poste) con aire libre a 1 m de su cara oeste
  const wall = map.colliders.allColliders.find((c) => {
    if (c.type !== 'box' || c.enabled === false || c.maxX - c.minX < 3 || c.maxZ - c.minZ < 3 || c.maxY - c.minY < 2.5) return false;
    const o = { x: c.minX - 1, y: (c.minY + c.maxY) / 2, z: (c.minZ + c.maxZ) / 2 };
    const r = muzzleBlocked(map, o, { x: c.maxX + 6, y: o.y, z: o.z });
    return r.blocked && Math.abs(r.point.x - c.minX) < 0.2 && !muzzleBlocked(map, o, { x: o.x - 2, y: o.y, z: o.z }).blocked;
  });
  assert.ok(wall, 'el mapa tiene una caja ancha despejada por delante');
  const y = (wall.minY + wall.maxY) / 2;
  const z = (wall.minZ + wall.maxZ) / 2;
  const origin = { x: wall.minX - 1, y, z };
  const target = { x: wall.maxX + 6, y, z };
  const r = muzzleBlocked(map, origin, target);
  assert.equal(r.blocked, true);
  assert.ok(Math.abs(r.point.x - wall.minX) < 0.2, `choca en la cara de la caja: ${r.point.x} ≈ ${wall.minX}`);
  // Hacia atrás (lejos de la caja) no hay nada en 2 m
  const free = muzzleBlocked(map, origin, { x: origin.x - 2, y, z });
  assert.equal(free.blocked, false);
  // Un choque más cerca que el margen al blanco no cuenta (el blanco es la pared)
  assert.equal(muzzleBlocked(map, origin, { x: wall.minX + TP_AIM_BLOCK_MARGIN * 0.5, y, z }).blocked, false);
  // Blanco detrás de la boca: la bala sale de los ojos
  const dir = { x: 1, y: 0, z: 0 };
  assert.equal(shotOriginKind(map, { x: origin.x - 0.4, y, z }, origin, { x: origin.x - 1, y, z }, dir), 'eye');
});

test('giro en el sitio: los pies dan un paso pasado el umbral, y no antes', () => {
  assert.equal(needsTurnStep(0.5), false);
  assert.equal(needsTurnStep(-0.5), false);
  assert.equal(needsTurnStep(TP_TURN.stepRad), true);
  assert.equal(needsTurnStep(-TP_TURN.stepRad - 0.1), true);
  assert.ok(TP_TURN.stepRad < TP_TURN.maxTwistRad && TP_TURN.stepRad > 0.52, 'el tronco gira más que antes (0,52 rad)');
});

test('retroceso del cuerpo por arma y la inclinación al esprintar', () => {
  assert.ok(tpRecoilFor('pistol').wrist > tpRecoilFor('assault_rifle').wrist, 'la pistola sube la muñeca');
  assert.ok(tpRecoilFor('sniper').shoulder > tpRecoilFor('smg').shoulder, 'el francotirador empuja el hombro');
  assert.ok(tpRecoilFor('no_existe').shoulder > 0);
  for (const r of Object.values(TP_RECOIL)) assert.ok(r.shoulder <= 0.15 && r.wrist <= 0.3 && r.spine <= 0.1);
  // Esprintando y girando a la izquierda: se inclina a la izquierda (roll < 0) y nada quieto
  const sprint = 7;
  const turnL = bodyLeanTarget(2, sprint, 0, sprint);
  assert.ok(turnL.roll < 0 && Math.abs(turnL.roll) <= TP_LEAN.rollMax);
  assert.ok(bodyLeanTarget(-2, sprint, 0, sprint).roll > 0);
  assert.ok(Math.abs(bodyLeanTarget(2, 0, 0, sprint).roll) < 1e-12);
  // Frenando se echa atrás; acelerando no
  assert.ok(bodyLeanTarget(0, sprint, -10, sprint).pitch > 0);
  assert.equal(bodyLeanTarget(0, sprint, 5, sprint).pitch, 0);
  assert.ok(BODY_FADE.nearM > 0.3 && BODY_FADE.nearM + BODY_FADE.spanM < TP_CAMERA.distAds, 'apuntando, el cuerpo se ve entero');
});

test('escalones: un bordillo de 30 cm no da un salto en la vista; una cuesta se sigue sin retraso', () => {
  const p = fakePlayer();
  for (let i = 0; i < 30; i++) p.updateCamera(1 / 60, null, null, null, false, false, false);
  const flat = camInView(p).up;
  // Bordillo: el personaje sube 0,3 m de un fotograma al otro
  p.y += 0.3;
  p.updateCamera(1 / 60, null, null, null, true, false, false);
  const afterStep = camInView(p).up;
  assert.ok(afterStep < flat - 0.2, `la vista no sube de golpe con él: ${flat.toFixed(3)} → ${afterStep.toFixed(3)}`);
  for (let i = 0; i < 40; i++) p.updateCamera(1 / 60, null, null, null, true, false, false);
  assert.ok(Math.abs(camInView(p).up - flat) < 0.01, 'y llega en menos de 0,7 s');
  // Cuesta: sube 2 cm por fotograma sin parar; la cámara va pegada (misma altura relativa)
  for (let i = 0; i < 60; i++) {
    p.y += 0.02;
    p.updateCamera(1 / 60, null, null, null, true, false, false);
  }
  assert.ok(Math.abs(camInView(p).up - flat) < 1e-3, `cuesta sin retraso: ${(camInView(p).up - flat).toFixed(4)}`);
});

test('apuntar en 3.ª persona: el clic de la rueda alterna «por la mira» y «zoom de cámara», con aviso', async () => {
  const { tpAimsThroughSight, TP_AIM_MODES } = await import('../client/js/player/gameFeel.js');
  const { getSettings, updateSettings, KEY_ACTIONS } = await import('../client/js/core/settings.js');
  assert.equal(tpAimsThroughSight('assault_rifle', 'sight'), true);
  assert.equal(tpAimsThroughSight('assault_rifle', 'zoom'), false);
  assert.equal(tpAimsThroughSight('sniper', 'sight'), false, 'el francotirador tiene su propia óptica');
  updateSettings({ tpAimMode: 'sight' });
  const p = fakePlayer();
  const said = [];
  p.onTpAimModeChange = (m) => said.push(m);
  assert.equal(p.toggleTpAimMode(), true);
  assert.equal(getSettings().tpAimMode, 'zoom');
  assert.equal(p.toggleTpAimMode(), true);
  assert.equal(getSettings().tpAimMode, 'sight');
  assert.deepEqual(said, ['zoom', 'sight']);
  assert.ok(TP_AIM_MODES.zoom && TP_AIM_MODES.sight);
  // En primera persona no cambia nada
  p.cameraMode = 'first';
  assert.equal(p.toggleTpAimMode(), false);
  // Valor guardado raro: por la mira
  updateSettings({ tpAimMode: 'otra' });
  assert.equal(getSettings().tpAimMode, 'sight');
  // Teclas: marcar en T, cambiar mira en Alt y ya no hay cubrirse
  const code = (id) => KEY_ACTIONS.find((a) => a.id === id)?.code;
  assert.equal(code('ping'), 'KeyT');
  assert.equal(code('sight'), 'AltLeft');
  assert.equal(code('cover'), undefined);
});

test('apuntar en 3.ª persona con zoom: el campo de visión se cierra como el del arma, sin los aumentos de la mira', async () => {
  const { updateSettings } = await import('../client/js/core/settings.js');
  const map = generateCocoraMap(12345);
  const run = (mode) => {
    updateSettings({ tpAimMode: mode });
    const p = fakePlayer();
    p.equipped = 'assault_rifle';
    p.aimingZoom = true;
    p.getAdsFov = () => 20; // mira 4x
    for (let i = 0; i < 120; i++) p.updateCamera(1 / 60, map, null, null, false, false, false);
    return p.camera.fov;
  };
  const zoomFov = run('zoom');
  updateSettings({ tpAimMode: 'sight' });
  assert.ok(zoomFov > 40, `con zoom de cámara no se usa el 4x (fov ${zoomFov.toFixed(1)})`);
});
