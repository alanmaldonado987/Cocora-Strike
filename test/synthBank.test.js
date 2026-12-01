// Banco de sonidos sintetizados (recetas de CocoraStrikeUnity): duración, normalización, determinismo y bucles
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../client/js/audio/synthBank.js';

const peak = (d) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('banco: cada receta da audio normalizado al 92 % y sin valores inválidos', () => {
  const all = [S.synthBoom(0), S.synthGlass(0), S.synthCreak(0), S.synthWoodCrash(0), S.synthThud(0), S.synthSwoosh(0), S.synthStep(0), S.synthBirdCall(0)];
  for (const w of S.SHOT_WEAPONS) all.push(S.synthShot(w, 0));
  for (const d of all) {
    assert.ok(d.length > 1000);
    assert.ok(Math.abs(peak(d) - 0.92) < 1e-6);
    assert.ok(d.every(Number.isFinite));
  }
  assert.equal(S.synthBoom(0).length, S.SYNTH_RATE * 3, 'explosión de 3 s');
});

test('banco: misma variante = mismo sonido; distinta variante = distinto', () => {
  assert.deepEqual(S.synthShot('rifle', 1), S.synthShot('rifle', 1));
  assert.notDeepEqual(S.synthShot('rifle', 1), S.synthShot('rifle', 2));
  assert.notDeepEqual(S.synthShot('pistol', 0), S.synthShot('sniper', 0));
});

test('banco: los bucles de ambiente empalman sin salto (final ≈ principio)', () => {
  for (const d of [S.synthWindLoop(), S.synthRiverLoop(), S.synthCricketLoop()]) {
    // El fundido deja el inicio como continuación natural del final: el salto del empalme no puede ser mayor que
    // los saltos normales entre muestras seguidas de la misma señal (percentil 99.5)
    const diffs = [];
    for (let i = 1; i < d.length; i++) diffs.push(Math.abs(d[i] - d[i - 1]));
    diffs.sort((a, b) => a - b);
    const normal = diffs[Math.floor(diffs.length * 0.995)];
    const jump = Math.abs(d[0] - d[d.length - 1]);
    assert.ok(jump <= normal, `salto en el empalme ${jump.toFixed(3)} > ${normal.toFixed(3)}`);
  }
  assert.equal(S.synthWindLoop().length, S.SYNTH_RATE * 12);
});
