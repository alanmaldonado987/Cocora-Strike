// Silenciador: botín al azar con copias garantizadas, se guarda en los accesorios y el disparo sale "suppressed"
// solo si se tiene, va puesto y el arma lo admite
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUPPRESSIBLE_WEAPONS, canSuppress, isShotSuppressed } from '../shared/suppressor.js';

test('silenciador: qué armas lo admiten', () => {
  for (const w of ['pistol', 'smg']) assert.ok(canSuppress(w), w);
  for (const w of ['assault_rifle', 'rifle', 'sniper', 'revolver', 'shotgun', 'lmg_m60', 'rocket_launcher', 'fists', 'throwable']) assert.ok(!canSuppress(w), w);
  assert.equal(isShotSuppressed({ suppressor: true }, 'smg'), true);
  assert.equal(isShotSuppressed({ suppressor: true }, 'smg', false), false, 'quitado con U');
  assert.equal(isShotSuppressed({ suppressor: true }, 'shotgun'), false);
  assert.equal(isShotSuppressed({}, 'smg'), false);
  assert.equal(isShotSuppressed(undefined, 'smg'), false);
  assert.ok(SUPPRESSIBLE_WEAPONS.length === 2);
});
