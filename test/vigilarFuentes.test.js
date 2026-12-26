// test/vigilarFuentes.test.js
// npm run dev (tools/rust/arrancar.mjs --vigilar) vuelve a compilar cuando cambia el código de rust/: watchSources avisa una vez
// por tanda de cambios, no se pierde los que llegan mientras compila y no mira lo que escribe la propia compilación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { watchSources } from '../tools/rust/vigilar.mjs';
import { wait } from './helpers/servidorRust.mjs';

const QUIET_MS = 600; // de sobra para una tanda (vigilar.mjs espera 200 ms)

async function withSources(run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cocora-vigilar-'));
  await mkdir(path.join(dir, 'crate', 'src'), { recursive: true });
  await mkdir(path.join(dir, 'target'));
  await writeFile(path.join(dir, 'crate', 'src', 'main.rs'), '// uno');
  const write = (file, text) => writeFile(path.join(dir, file), text);
  await wait(50);
  let watcher;
  try {
    await run({ dir, write, watch: (onChange) => { watcher = watchSources(dir, onChange); } });
  } finally {
    watcher?.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test('avisa una vez por tanda, y no por lo que deja la compilación ni por leer un archivo', async () => {
  await withSources(async ({ dir, write, watch }) => {
    let changes = 0;
    watch(() => { changes++; });
    await write('target/salida.rs', 'x');
    await write('crate/notas.txt', 'x');
    await readFile(path.join(dir, 'crate/src/main.rs'));
    await wait(QUIET_MS);
    assert.equal(changes, 0);
    await write('crate/src/main.rs', '// dos');
    await write('crate/Cargo.toml', '[package]');
    await wait(QUIET_MS);
    assert.equal(changes, 1);
  });
});

test('un cambio mientras compila se compila después, nunca a la vez', async () => {
  await withSources(async ({ write, watch }) => {
    let running = 0;
    let most = 0;
    let done = 0;
    watch(async () => {
      most = Math.max(most, ++running);
      await wait(QUIET_MS);
      running--;
      done++;
    });
    await write('crate/src/main.rs', '// dos');
    await wait(400);
    await write('crate/src/main.rs', '// tres');
    await wait(QUIET_MS * 3);
    assert.deepEqual({ most, done }, { most: 1, done: 2 });
  });
});

test('npm start y npm run dev son el servidor de Rust, y Node queda a un comando', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(scripts.start, 'node tools/rust/arrancar.mjs');
  assert.equal(scripts.dev, 'node tools/rust/arrancar.mjs --vigilar');
  assert.equal(scripts['start:node'], 'node server/index.js');
  assert.equal(scripts['dev:node'], 'node --watch server/index.js');
});
