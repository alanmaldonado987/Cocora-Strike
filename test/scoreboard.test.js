import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreboardRows, scoreboardTeamGroups } from '../client/js/ui/scoreboard.js';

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

test('tabla por equipos: tu bando primero, cuenta vivos y bajas, sin bando al final', () => {
  const rows = scoreboardRows(
    {
      a: { name: 'Ana', alive: true, kills: 2, team: 'A' },
      b: { name: 'Beto', alive: false, kills: 1, team: 'B' },
      c: { name: 'Cata', alive: true, kills: 3, team: 'B' },
      s: { name: 'Espectador', alive: false, kills: 0 }
    },
    'b'
  );
  const groups = scoreboardTeamGroups(rows, { A: 1, B: 2 });
  assert.deepEqual(groups.map((g) => g.id), ['B', 'A', null]);
  assert.equal(groups[0].isMine, true);
  assert.equal(groups[0].score, 2);
  assert.equal(groups[0].alive, 1);
  assert.equal(groups[0].kills, 4);
  assert.deepEqual(groups[0].rows.map((r) => r.id), ['c', 'b']);
  assert.deepEqual(groups[2].rows.map((r) => r.id), ['s']);
});
