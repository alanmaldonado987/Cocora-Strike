// `npm run dev` (tools/dev_server.mjs): el servidor se reinicia al cambiar su código, pero no con gente jugando.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { restartDecision, isServerCode, WATCHED_DIRS } from '../tools/dev_server.mjs';

test('con alguien conectado el cambio espera; sin nadie, reinicia', () => {
  assert.equal(restartDecision({ dirty: true, alive: true, health: { humans: 2, players: 30 } }), 'wait');
  assert.equal(restartDecision({ dirty: true, alive: true, health: { humans: 0, players: 29 } }), 'restart', 'solo bots: nadie a quien cortar');
  assert.equal(restartDecision({ dirty: true, alive: true, health: { humans: 0, players: 0 } }), 'restart');
  assert.equal(restartDecision({ dirty: false, alive: true, health: { humans: 0 } }), 'none');
});

test('sin respuesta del servidor se espera; caído, se levanta; a pedido, siempre', () => {
  assert.equal(restartDecision({ dirty: true, alive: true, health: null }), 'wait', 'arrancando o con el hilo ocupado');
  assert.equal(restartDecision({ dirty: true, alive: false, health: null }), 'restart');
  assert.equal(restartDecision({ dirty: false, force: true, alive: true, health: { humans: 5 } }), 'restart');
  // Un servidor viejo que no dice cuántas personas hay: cuenta a todos
  assert.equal(restartDecision({ dirty: true, alive: true, health: { players: 3 } }), 'wait');
});

test('solo cuenta el código del servidor', () => {
  assert.equal(isServerCode('room\\combat.js'), true);
  assert.equal(isServerCode('map/casas3d.data.js'), true);
  assert.equal(isServerCode('notas.md'), false);
  assert.equal(isServerCode('room/.combat.js.swp'), false);
  assert.equal(isServerCode('node_modules/x/index.js'), false);
  assert.deepEqual([...WATCHED_DIRS], ['server', 'shared']);
});

test('npm run dev usa este arranque y /health dice cuántas personas hay', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.dev, 'node tools/dev_server.mjs');
  // (las personas de todas las salas, server/rooms.js)
  assert.match(fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8'), /humans: hub\.humans\(\)/);
});
