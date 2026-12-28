// test/arrancarRust.test.js
// npm start (tools/rust/arrancar.mjs): compila si hace falta y arranca el servidor de Rust con el mismo entorno. Sin
// Rust instalado dice qué instalar. Fase 5 de docs/MIGRACION_RUST.md. Lo que compila se salta
// sin cargo o sin el binario (la primera compilación tarda varios minutos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { freePort, wait } from './helpers/servidorRust.mjs';

const SCRIPT = path.resolve(import.meta.dirname, '..', 'tools', 'rust', 'arrancar.mjs');
const LOG_DIR = path.join(tmpdir(), 'cocora-registro-pruebas');
const hasCargo = spawnSync('cargo', ['--version']).status === 0;
const skip = hasCargo && serverBinary() ? false : 'faltan cargo o cocora-server compilado';

function launch(env) {
  const child = spawn(process.execPath, [SCRIPT], { env: { ...env, HOST: env.HOST ?? '127.0.0.1', ACCOUNTS: '0', ERROR_LOG_DIR: LOG_DIR }, stdio: ['ignore', 'pipe', 'pipe'] });
  const run = { child, output: '', code: new Promise((resolve) => child.once('close', resolve)) };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { run.output += d; });
  return run;
}

const online = (port) => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false);
const portOpen = (port) => new Promise((resolve) => {
  const probe = net.connect(port, '127.0.0.1');
  probe.once('connect', () => { probe.destroy(); resolve(true); });
  probe.once('error', () => resolve(false));
});

test('sin Rust instalado dice dónde está', async () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  const run = launch({ ...env, PATH: path.dirname(process.execPath) });
  assert.equal(await run.code, 1);
  assert.match(run.output, /rustup\.rs/);
});

test('arranca en el puerto pedido, y si se lo mata no queda el servidor suelto', { skip, timeout: 180_000 }, async (t) => {
  const port = await freePort();
  const run = launch({ ...process.env, PORT: String(port) });
  t.after(() => run.child.kill('SIGKILL')); // si algo falla, que no quede abierto
  let ended = false;
  run.code.then(() => { ended = true; });
  // Contesta un poco antes de que su primera línea llegue hasta aquí
  while (!ended && !(await online(port) && /servidor en Rust/.test(run.output))) await wait(100);
  assert.ok(!ended, run.output);
  assert.doesNotMatch(run.output, /@estado/);
  run.child.kill('SIGKILL');
  for (let i = 0; i < 50 && await portOpen(port); i++) await wait(100);
  assert.equal(await portOpen(port), false);
});

test('termina con el código del servidor', { skip, timeout: 180_000 }, async () => {
  const run = launch({ ...process.env, HOST: 'aquí' });
  assert.equal(await run.code, 2);
  assert.match(run.output, /HOST ilegible: aquí/);
});
