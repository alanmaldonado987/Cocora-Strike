// `npm run dev` (tools/rust/arrancar.mjs --vigilar): el servidor se reinicia al cambiar rust/, pero no con gente jugando.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { esperarSinGente, hayGente } from '../tools/rust/espera.mjs';

test('con alguien conectado se espera; sin nadie, o sin respuesta, no', () => {
  assert.equal(hayGente({ humans: 2, players: 30 }), true);
  assert.equal(hayGente({ humans: 0, players: 29 }), false, 'solo bots: nadie a quien cortar');
  assert.equal(hayGente(null), false, 'caído: no hay nadie a quien cortar');
});

test('espera a que salga la última persona, avisa una vez y Enter lo fuerza', async () => {
  const salas = [{ humans: 2 }, { humans: 1 }, { humans: 0 }];
  const avisos = [];
  await esperarSinGente({ leer: async () => salas.shift(), forzado: () => false, avisar: (n) => avisos.push(n), pausaMs: 1 });
  assert.equal(salas.length, 0);
  assert.deepEqual(avisos, [2]);
  let vueltas = 0;
  await esperarSinGente({ leer: async () => ({ humans: 1 }), forzado: () => ++vueltas > 2, avisar: () => {}, pausaMs: 1 });
  assert.equal(vueltas, 3);
});

test('npm run dev usa este arranque y /health dice cuántas personas hay', () => {
  const leer = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.equal(JSON.parse(leer('package.json')).scripts.dev, 'node tools/rust/arrancar.mjs --vigilar');
  assert.match(leer('rust/cocora-server/src/web.rs'), /"humans": personas/);
});
