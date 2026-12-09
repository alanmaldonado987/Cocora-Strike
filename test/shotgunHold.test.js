// Escopeta en tercera persona: va algo más pegada al cuerpo que el resto de armas largas para que la mano izquierda
// quede sobre la bomba (el modelo la trae ~10 cm más adelante que una 870 de verdad) y no solo en su borde trasero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../client/js/player/soldierAvatar.js', import.meta.url), 'utf8');

test('RIFLE_HOLD_BY_WEAPON: la escopeta, a 0.20 del cuello (antes 0.26); la M249 y el resto, igual', () => {
  const holds = /const RIFLE_HOLD_BY_WEAPON = \{ shotgun: \{ x: (-?[\d.]+), y: (-?[\d.]+), z: ([\d.]+) \}, lmg_m60: \{ x: -0\.13, y: -0\.15, z: 0\.27 \} \};/.exec(src);
  assert.ok(holds, 'la tabla por arma');
  assert.deepEqual(holds.slice(1).map(Number), [-0.13, -0.15, 0.2]);
  assert.match(src, /const RIFLE_HOLD = \{ x: -0\.13, y: -0\.18, z: 0\.3 \};/);
});
