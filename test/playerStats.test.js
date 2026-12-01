// test/playerStats.test.js
// Perfil local del lobby: el nivel sube con la experiencia y las partidas se acumulan en el navegador.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// localStorage mínimo en memoria (en Node no existe)
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};

const { loadStats, recordMatch, levelOf, loadNickname, saveNickname } = await import('../client/js/ui/playerStats.js');

test('perfil: sin datos empieza en nivel 1 sin progreso', () => {
  store.clear();
  const s = loadStats();
  assert.deepEqual(s, { games: 0, wins: 0, kills: 0 });
  assert.deepEqual(levelOf(s), { level: 1, xp: 0, progress: 0 });
});

test('perfil: las partidas suman bajas y victorias y suben el nivel', () => {
  store.clear();
  recordMatch({ kills: 3, won: false });
  const s = recordMatch({ kills: 5, won: true });
  assert.deepEqual(s, { games: 2, wins: 1, kills: 8 });
  const { level, xp, progress } = levelOf(s);
  assert.equal(xp, 2 * 20 + 8 * 35 + 150);
  assert.ok(level >= 3, `nivel ${level}`);
  assert.ok(progress >= 0 && progress < 1);
});

test('perfil: datos corruptos no rompen la carga y el apodo se recorta', () => {
  store.set('cocora.stats.v1', '{roto');
  assert.deepEqual(loadStats(), { games: 0, wins: 0, kills: 0 });
  saveNickname('UnApodoMuyLargoDeMasDe16');
  assert.equal(loadNickname().length, 16);
});
