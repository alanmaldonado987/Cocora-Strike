// El servidor avisa cuando shared/ cambia en el disco mientras él sigue abierto con el código de antes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { watchSharedCode } from '../server/buildId.js';

function carpeta() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codigo-viejo-'));
  fs.mkdirSync(path.join(dir, 'shared'));
  const file = path.join(dir, 'shared', 'a.js');
  fs.writeFileSync(file, 'export const A = 1;\n');
  return { dir, file };
}

test('sin cambios en shared/ el servidor no queda viejo', async () => {
  const { dir } = carpeta();
  const w = watchSharedCode(dir, { everyMs: 1e6 });
  assert.equal(await w.check(), false);
  assert.equal(w.stale, false);
  w.stop();
  fs.rmSync(dir, { recursive: true });
});

test('un cambio en shared/ lo marca y avisa una sola vez', async () => {
  const { dir, file } = carpeta();
  let avisos = 0;
  const w = watchSharedCode(dir, { everyMs: 1e6, onStale: () => avisos++ });
  await w.check();
  fs.writeFileSync(file, 'export const A = 2;\n');
  assert.equal(await w.check(), true);
  assert.equal(await w.check(), true);
  assert.equal(w.stale, true);
  assert.equal(avisos, 1);
  w.stop();
  fs.rmSync(dir, { recursive: true });
});

test('cambiar solo los finales de línea no cuenta, y deshacer el cambio lo limpia', async () => {
  const { dir, file } = carpeta();
  const w = watchSharedCode(dir, { everyMs: 1e6 });
  await w.check();
  fs.writeFileSync(file, 'export const A = 1;\r\n');
  assert.equal(await w.check(), false);
  fs.writeFileSync(file, 'export const A = 2;\n');
  assert.equal(await w.check(), true);
  fs.writeFileSync(file, 'export const A = 1;\n');
  assert.equal(await w.check(), false);
  w.stop();
  fs.rmSync(dir, { recursive: true });
});
