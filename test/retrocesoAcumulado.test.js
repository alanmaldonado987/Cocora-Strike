// Retroceso que se acumula mientras se dispara y vuelve al soltar (pattern.sustain de shared/recoil.js y
// stepRecoilSpring de shared/math.js) en el M4, el AK y la MP5, y cómo lo corrige el ratón (client/js/core/input.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { WEAPONS, RECOIL_PATTERNS, WEAPON_FEEL_CONFIG } from '../shared/config.js';
import { stepRecoilSpring } from '../shared/math.js';
import { applyRecoilShot } from '../shared/recoil.js';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('/shared/')) return next(new URL(`..${spec}`, import.meta.url).href, ctx);
    return next(spec, ctx);
  }
});
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { inputMethods } = await import('../client/js/core/input.js');

const DEG = 180 / Math.PI;
const newState = () => ({ targetPitch: 0, targetYaw: 0, pitch: 0, pitchVel: 0, yaw: 0, yawVel: 0 });

/** Dispara `shots` tiros a la cadencia del arma y devuelve el estado justo antes de cada tiro (grados) y el estado final. */
function burst(id, shots, { ads = true, stepsPerShot = 6 } = {}) {
  const st = newState();
  const climb = [];
  const dt = WEAPONS[id].fireRateMs / 1000 / stepsPerShot;
  for (let i = 0; i < shots; i++) {
    climb.push(st.pitch * DEG);
    applyRecoilShot(st, RECOIL_PATTERNS[id], ads, false, 0);
    for (let k = 0; k < stepsPerShot; k++) stepRecoilSpring(st, dt, WEAPON_FEEL_CONFIG);
  }
  return { st, climb };
}

test('retroceso: apuntando con M4, AK y MP5 la mira sigue subiendo durante la ráfaga en vez de volver tras cada tiro', () => {
  for (const id of ['assault_rifle', 'rifle', 'smg']) {
    const { climb } = burst(id, 15);
    assert.ok(climb[4] > climb[1] * 1.8, `${id}: el quinto tiro va más alto que el segundo (${climb[1]} → ${climb[4]})`);
    assert.ok(climb[14] > climb[4] * 1.5, `${id}: el quince va más alto que el quinto (${climb[4]} → ${climb[14]})`);
  }
});

test('retroceso: el AK sube más que el M4 y el M4 más que la MP5 en la misma ráfaga', () => {
  const at10 = (id) => burst(id, 10).climb[9];
  assert.ok(at10('rifle') > at10('assault_rifle') * 1.3, `${at10('rifle')} frente a ${at10('assault_rifle')}`);
  assert.ok(at10('assault_rifle') > at10('smg') * 1.2, `${at10('assault_rifle')} frente a ${at10('smg')}`);
});

test('retroceso: al soltar el gatillo la mira vuelve al sitio en menos de medio segundo', () => {
  for (const id of ['assault_rifle', 'rifle', 'smg']) {
    const { st } = burst(id, 15);
    const peak = st.pitch;
    for (let t = 0; t < 0.5; t += 1 / 60) stepRecoilSpring(st, 1 / 60, WEAPON_FEEL_CONFIG);
    assert.ok(st.pitch < peak * 0.1, `${id}: queda ${st.pitch / peak}`);
  }
});

test('retroceso: de cadera se recupera más que apuntando, porque ahí ya manda la dispersión', () => {
  for (const id of ['assault_rifle', 'rifle', 'smg']) {
    const { ads, hip } = RECOIL_PATTERNS[id].sustain;
    assert.ok(hip > ads, id);
  }
});

test('retroceso: la subida objetivo es la misma a 30, 60 y 240 FPS', () => {
  const ref = burst('rifle', 12, { stepsPerShot: 9 }).st.targetPitch;
  for (const stepsPerShot of [4, 36]) {
    const got = burst('rifle', 12, { stepsPerShot }).st.targetPitch;
    assert.ok(Math.abs(got - ref) < 1e-12, `${stepsPerShot}: ${got} frente a ${ref}`);
  }
});

test('retroceso: cambiar a un arma sin acumulado no hereda el de la anterior', () => {
  const { st } = burst('rifle', 3);
  applyRecoilShot(st, RECOIL_PATTERNS.pistol, true, false, 0);
  assert.equal(st.holdSec, 0);
});

test('retroceso: corregir con el ratón, hacia abajo o de lado, no hace que la mira se pase al soltar', () => {
  const player = {
    yaw: 0, pitch: 0, recoilState: { ...newState(), targetPitch: 0.05, targetYaw: -0.02 }, fpRig: { addMouseSway() {} },
    aimingZoom: false, viewMode: 'first', camera: { fov: 78 }, lookDelta: inputMethods.lookDelta
  };
  // 1 px = 0,001 rad: 50 px hacia abajo y 20 hacia la izquierda compensan justo lo que se fue
  player.lookDelta(-20, 50, 0.001, 1, false);
  assert.ok(Math.abs(player.recoilState.targetPitch) < 1e-12 && Math.abs(player.recoilState.targetYaw) < 1e-12);
  assert.ok(Math.abs(player.pitch) < 1e-12 && Math.abs(player.yaw) < 1e-12, `${player.pitch}, ${player.yaw}`);
  // Hacia el mismo lado del retroceso gira normal
  player.recoilState.targetYaw = -0.02;
  player.lookDelta(20, 0, 0.001, 1, false);
  assert.ok(Math.abs(player.yaw + 0.02) < 1e-12);
  assert.equal(player.recoilState.targetYaw, -0.02);
});
