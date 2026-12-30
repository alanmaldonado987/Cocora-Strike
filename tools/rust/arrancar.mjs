// tools/rust/arrancar.mjs
// npm start: compila el servidor de Rust si cambió algo y lo arranca con el mismo entorno (PORT, HOST… y el .env de la
// carpeta). Ctrl+C lo cierra en orden, y si esto se cae el servidor se cierra solo (tools/lib/serverProcess.mjs).
// Si el puerto lo tiene un servidor viejo del juego y esto se lanzó desde una terminal, lo cierra y lo toma.
// npm run dev: con --vigilar, cada vez que cambia el código de rust/ lo compila y lo arranca otra vez. Con gente jugando
// espera a que salgan (Enter lo fuerza).

import { spawn } from 'node:child_process';
import path from 'node:path';
import { takePortFromOldServer } from '../lib/portTakeover.mjs';
import { findServerExe, startServerProcess } from '../lib/serverProcess.mjs';
import { esperarSinGente, leerSalud, puertoDe } from './espera.mjs';
import { watchSources } from './vigilar.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const PORT = puertoDe(ROOT);
const BUILD = ['build', '--release', '--locked', '-p', 'cocora-server',
  '--manifest-path', path.join(ROOT, 'rust', 'Cargo.toml'), '--target-dir', path.join(ROOT, 'rust', 'target')];

/** @returns {Promise<string | null>} por qué no se pudo compilar */
function build() {
  return new Promise((resolve) => {
    const cargo = spawn('cargo', BUILD, { stdio: 'inherit' });
    cargo.once('error', () => resolve('Falta Rust. Se instala desde https://rustup.rs (y luego se abre otra terminal).'));
    cargo.once('close', (code) => resolve(code === 0 ? null : 'No se pudo compilar el servidor. Si hay otro abierto, ciérralo: Windows no deja reemplazarlo mientras corre.'));
  });
}

/** @type {ReturnType<typeof startServerProcess> | null} */
let server = null;
let replacing = false;
let forced = false;

/** Compila y arranca. Si no se puede, dice por qué y `server` queda en null. */
async function launch() {
  const problem = await build();
  const exe = findServerExe(ROOT);
  if (problem || !exe) {
    console.error(`\n${problem ?? 'No se encontró el servidor compilado.'}`);
    return;
  }
  server = startServerProcess({
    exe, root: ROOT, env: process.env,
    onLine: (line) => console.log(line),
    onStatus: () => {},
    onExit: (code) => { if (!replacing) process.exit(code ?? 1); }
  });
}

/** Primero se cierra: Windows no deja reemplazar un ejecutable que está corriendo. */
async function relaunch() {
  forced = false;
  await esperarSinGente({
    leer: () => (server ? leerSalud(PORT) : Promise.resolve(null)),
    forzado: () => forced,
    avisar: (n) => console.log(`\nCambió el código de rust/. Hay ${n} persona${n === 1 ? '' : 's'} conectada${n === 1 ? '' : 's'}: se reinicia cuando salgan (Enter para hacerlo ya).`)
  });
  console.log('\nCambió el código de rust/: se compila y se arranca otra vez.');
  replacing = true;
  await server?.stop();
  replacing = false;
  server = null;
  await launch();
}

// En una terminal Ctrl+C le llega también al servidor; pedírselo otra vez no hace daño
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => (server ? server.stop() : process.exit(1)));
// Antes de compilar: Windows no deja reemplazar el ejecutable del servidor viejo mientras corre
await takePortFromOldServer(PORT);
await launch();
if (!server) process.exit(1);
if (process.argv.includes('--vigilar')) {
  if (process.stdin.isTTY) process.stdin.on('data', () => { forced = true; });
  watchSources(path.join(ROOT, 'rust'), relaunch);
}
