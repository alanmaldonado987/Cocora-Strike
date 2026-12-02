import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreboardRows } from '../client/js/ui/scoreboard.js';

test('tabla: vivos primero, luego más bajas; marca al jugador propio y omite los de la sala', () => {
  const rows = scoreboardRows(
    {
      a: { name: 'Ana', alive: false, kills: 5 },
      b: { name: 'Beto', alive: true, kills: 1, isBot: true },
      c: { name: 'Cata', alive: true, kills: 3 },
      d: { name: 'Lobby', alive: true, kills: 0, state: 'lobby' }
    },
    'b'
  );
  assert.deepEqual(rows.map((r) => r.id), ['c', 'b', 'a']);
  assert.equal(rows.find((r) => r.id === 'b').isSelf, true);
  assert.equal(rows.find((r) => r.id === 'b').isBot, true);
  assert.equal(rows.find((r) => r.id === 'a').alive, false);
});

test('tabla: datos raros no rompen (sin nombre, bajas no numéricas)', () => {
  const rows = scoreboardRows({ x: { kills: 'abc' } }, null);
  assert.equal(rows[0].name, 'Jugador');
  assert.equal(rows[0].kills, 0);
  assert.deepEqual(scoreboardRows(null, null), []);
});
