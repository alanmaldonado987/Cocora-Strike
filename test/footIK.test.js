// Pies en el terreno: desfase por pie, descenso de cadera y suavizado
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOOT_IK, createFootIKState, updateFootIK } from '../client/js/player/footIK.js';

const settle = (st, ...args) => {
  for (let i = 0; i < 120; i++) updateFootIK(st, 1 / 60, ...args);
  return st;
};
const near = (a, b, eps = 1e-3) => Math.abs(a - b) < eps;

test('pies: en suelo plano no corrige nada', () => {
  const st = settle(createFootIKState(), true, 10, 10, 10, 10);
  assert.ok(near(st.w, 1));
  assert.ok(near(st.off[0], 0) && near(st.off[1], 0) && near(st.drop, 0));
});

test('pies: pie sobre un escalón sube y la cadera no baja', () => {
  const st = settle(createFootIKState(), true, 10, 10, 10.3, 10);
  assert.ok(near(st.off[0], 0.3));
  assert.ok(near(st.off[1], 0));
  assert.ok(near(st.drop, 0));
});

test('pies: pie sobre un hueco baja y la cadera baja lo mismo', () => {
  const st = settle(createFootIKState(), true, 10, 10, 10, 9.75);
  assert.ok(near(st.off[1], -0.25));
  assert.ok(near(st.drop, -0.25));
});

test('pies: un borde más alto que un escalón se recorta', () => {
  const st = settle(createFootIKState(), true, 10, 10, 12, 8);
  assert.ok(near(st.off[0], FOOT_IK.maxStepM));
  assert.ok(near(st.off[1], -FOOT_IK.maxStepM));
});

test('pies: en el aire, lejos o sin suelo válido el peso vuelve a 0 sin saltos', () => {
  const st = settle(createFootIKState(), true, 10, 10, 10.3, 10);
  const before = st.off[0];
  updateFootIK(st, 1 / 60, true, 11, 10, 10.3, 10); // saltando: centro 1 m sobre el suelo
  assert.ok(st.off[0] < before && st.off[0] > before * 0.7, 'se suaviza, no salta a 0');
  settle(st, true, 11, 10, 10.3, 10);
  assert.ok(st.w < 0.01);
  settle(createFootIKState(), true, 10, NaN, NaN, NaN);
  const off = settle(createFootIKState(), false, 10, 10, 10.3, 10);
  assert.ok(off.w < 0.01 && near(off.off[0], 0));
});
