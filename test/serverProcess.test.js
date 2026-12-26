// test/serverProcess.test.js
// El servidor de Rust como proceso del programa de escritorio (desktop/server/serverProcess.js y --panel): manda su estado sin
// abrir nada en la red, se cierra en orden con la grabación completa, y si el programa se cae no deja el puerto ocupado.
// Fase 5a de docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p cocora-server --manifest-path rust/Cargo.toml)
// se salta lo que lo necesita.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findServerExe, lineReader, startServerProcess } from '../desktop/server/serverProcess.js';
import { connect, serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { replayInRust } from '../tools/rust/repetirGrabacion.mjs';
import { startAutoMatch } from './helpers/jugadorAutomatico.mjs';
import { freePort, wait, withGameFolder, withServer } from './helpers/servidorRust.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const LOG_DIR = path.join(tmpdir(), 'cocora-registro-pruebas');
const STATUS_KEYS = ['type', 'phase', 'humans', 'bots', 'eventLoopP95Ms', 'rssMb'];

/** Espera a que se cumpla; falla si tarda más de `ms`. */
async function until(what, ready, ms = 8000) {
  for (const limit = Date.now() + ms; !(await ready());) {
    if (Date.now() > limit) throw new Error(`no llegó: ${what}`);
    await wait(50);
  }
}

const portOpen = (port) => new Promise((resolve) => {
  const probe = net.connect(port, '127.0.0.1');
  probe.once('connect', () => { probe.destroy(); resolve(true); });
  probe.once('error', () => resolve(false));
});

/** Arranca el servidor como lo hace el programa de escritorio. */
async function launch({ root = ROOT, exe = serverBinary(), env = {} } = {}) {
  const port = await freePort();
  const seen = { lines: [], status: [], exits: [] };
  const server = startServerProcess({
    exe, root, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ACCOUNTS: '0', ERROR_LOG_DIR: LOG_DIR, ...env },
    onLine: (l) => seen.lines.push(l), onStatus: (s) => seen.status.push(s), onExit: (code) => seen.exits.push(code)
  });
  return { ...seen, server, port, url: `http://127.0.0.1:${port}` };
}

test('una línea partida en dos trozos llega entera, y las vacías no llegan', () => {
  const lines = [];
  const read = lineReader((l) => lines.push(l));
  for (const chunk of ['pri', 'mera\r', '\nsegunda\n\n  \nter', 'cera\n', 'a medias']) read(chunk);
  assert.deepEqual(lines, ['primera', 'segunda', 'tercera']);
});

test('si el ejecutable no arranca lo dice y avisa una sola vez', async () => {
  const { server, lines, exits } = await launch({ exe: path.join(ROOT, 'no-esta.exe') });
  await until('el aviso', () => exits.length);
  await server.stop();
  assert.deepEqual(exits, [null]);
  assert.match(lines.join('\n'), /No se pudo arrancar el servidor/);
  assert.equal(findServerExe(path.join(ROOT, 'docs')), null);
});

describe('servidor de Rust para el programa de escritorio', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 4 }, () => {
  test('sin --panel no escribe su estado', async () => {
    await withServer([], async ({ server }) => {
      await wait(2500);
      assert.doesNotMatch(server.output(), /@estado/);
    });
  });

  test('cada segundo manda su estado, aparte de lo que escribe en la consola; al parar guarda la partida completa', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cocora-red-'));
    try {
      const { server, lines, status, exits, url } = await launch({ env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
      await until('estar en línea', () => fetch(`${url}/health`).then((r) => r.ok, () => false));
      const first = status.length;
      await wait(3000);
      assert.ok(status.length >= first + 2, `llegaron ${status.length - first} estados en 3 s`);
      assert.deepEqual(Object.keys(status.at(-1)), STATUS_KEYS);
      assert.deepEqual([status.at(-1).phase, status.at(-1).humans], ['lobby', []]);
      assert.ok(status.at(-1).rssMb > 1);

      const socket = await connect(url, { transports: ['websocket'] });
      const [player] = await startAutoMatch([socket], { mapId: 'pueblo_atomico' });
      await wait(3500);
      const { phase, humans, bots } = status.at(-1);
      assert.deepEqual([phase, humans.length, humans[0].name, humans[0].state, bots > 0], ['playing', 1, 'h1', 'Jugando', true]);

      // A mitad de partida, y pedido dos veces
      const asked = Date.now();
      await Promise.all([server.stop(), server.stop()]);
      await server.stop();
      player.stop();
      socket.disconnect();
      assert.ok(Date.now() - asked < 3000, 'se cierra en menos de 3 s');
      assert.deepEqual(exits, [0]);
      assert.ok(lines.some((l) => l.includes('[grabación] guardada:')), lines.join('\n'));
      assert.ok(lines.every((l) => !l.includes('@estado')));
      const [file] = await readdir(dir);
      const { same, truncated, output } = await replayInRust(path.join(dir, file));
      assert.deepEqual([same, truncated], [true, false], output);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('desde una carpeta con espacios y eñe sirve el juego y sus modelos', async () => {
    await withGameFolder(async (root) => {
      const { server, url } = await launch({ root });
      try {
        await until('estar en línea', () => fetch(`${url}/health`).then((r) => r.ok, () => false));
        for (const file of ['/', '/js/main.js', '/shared/config.js', '/vendor/three/three.module.js', '/js/models/armasV1.js']) {
          const res = await fetch(url + file);
          await res.arrayBuffer();
          assert.equal(res.status, 200, file);
        }
      } finally {
        await server.stop();
      }
    });
  });

  test('si el programa se cae, el servidor se cierra solo y suelta el puerto', async () => {
    const port = await freePort();
    // Un padre aparte que arranca el servidor como el programa de escritorio y al que se mata de golpe
    const code = `import { startServerProcess } from ${JSON.stringify(new URL('../desktop/server/serverProcess.js', import.meta.url).href)};
      startServerProcess({ exe: ${JSON.stringify(serverBinary())}, root: ${JSON.stringify(ROOT)}, env: process.env, onLine() {}, onStatus() {}, onExit() {} });`;
    const parent = spawn(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ACCOUNTS: '0', ERROR_LOG_DIR: LOG_DIR }, stdio: 'ignore'
    });
    await until('abrir el puerto', () => portOpen(port));
    parent.kill('SIGKILL');
    await until('soltar el puerto', async () => !(await portOpen(port)), 5000);
  });
});
