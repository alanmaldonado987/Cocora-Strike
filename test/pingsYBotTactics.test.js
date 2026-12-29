// test/pingsYBotTactics.test.js
// Marcas (shared/pings.js, rust/cocora-sala/src/acciones.rs) y tácticas de los bots (rust/cocora-sala/src/bots_tacticas.rs): esquivar
// granadas, cubrirse para curarse y conducir vehículos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sanitizePing, PING_KINDS, PING_MAX_PER_PLAYER, PING_TTL_MS, PING_DOUBLE_MS, pingPressAction } from '../shared/pings.js';

test('marcas: azul con una pulsación, roja con dos seguidas, la mira sobre la propia la quita; una por jugador, 5 s', () => {
  assert.equal(PING_MAX_PER_PLAYER, 1);
  assert.equal(PING_TTL_MS, 5000);
  assert.equal(PING_KINDS.go.color, '#3b82f6');
  assert.equal(PING_KINDS.enemy.color, '#ef4444');
  for (const k of Object.values(PING_KINDS)) assert.equal(k.ttlMs, PING_TTL_MS);
  assert.equal(pingPressAction(1000, null, false), 'go');
  assert.equal(pingPressAction(1000 + PING_DOUBLE_MS - 1, { t: 1000, kind: 'go' }, true), 'enemy');
  assert.equal(pingPressAction(1000 + PING_DOUBLE_MS + 50, { t: 1000, kind: 'go' }, false), 'go');
  assert.equal(pingPressAction(1000 + PING_DOUBLE_MS + 50, { t: 1000, kind: 'go' }, true), 'clear');
  // Una tercera pulsación seguida no vuelve a cambiarla: la quita si se apunta a ella
  assert.equal(pingPressAction(1100, { t: 1000, kind: 'enemy' }, true), 'clear');
});

test('marcas: el cliente las manda con la T (la rueda cambia el apuntado en 3.ª persona) y las dibuja en el minimapa', () => {
  const input = fs.readFileSync(new URL('../client/js/core/input.js', import.meta.url), 'utf8');
  assert.match(input, /code === 'KeyT'[\s\S]{0,40}onPingRequest/);
  // La L ya no marca: ahora toma la bebida (shared/drinks.js)
  assert.doesNotMatch(input, /code === 'KeyL'[^\n]*onPingRequest/);
  assert.match(input, /code === 'KeyL'[^\n]*tryDrink/);
  // Clic de la rueda: modo de apuntar en tercera persona, ya no marca
  assert.match(input, /button === 1\)[\s\S]{0,60}toggleTpAimMode/);
  const main = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.match(main, /getPings: \(\) => pingMarkers\.list\(\)/);
  assert.match(main, /onPing\(data\) \{\s*pingMarkers\.add\(data\);/);
});

test('marca: el nombre pierde los caracteres invisibles (de control, de ancho cero y bidireccionales) igual que antes', () => {
  const p = sanitizePing({ kind: 'go', x: 0, y: 0, z: 0, label: 'M\u200b4\u202eA\u20661\u0085!' });
  assert.equal(p.label, 'M4A1!');
  assert.equal(sanitizePing({ kind: 'go', x: 0, y: 0, z: 0, label: 'ñandú 😀' }).label, 'ñandú 😀');
});
