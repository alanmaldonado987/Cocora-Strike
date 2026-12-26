// tools/rust/arrancar.mjs
// npm start: compila el servidor de Rust si cambió algo y lo arranca con el mismo entorno (PORT, HOST… y el .env de la
// carpeta). Ctrl+C lo cierra en orden, y si esto se cae el servidor se cierra solo (desktop/server/serverProcess.js).
// npm run dev: con --vigilar, cada vez que cambia el código de rust/ lo compila y lo arranca otra vez (saca a quien esté jugando).

import { spawn } from 'node:child_process';
import path from 'node:path';
import { findServerExe, startServerProcess } from '../../desktop/server/serverProcess.js';
import { watchSources } from './vigilar.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const MEANWHILE = 'Mientras tanto se juega con: npm run start:node';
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

/** Compila y arranca. Si no se puede, dice por qué y `server` queda en null. */
async function launch() {
  const problem = await build();
  const exe = findServerExe(ROOT);
  if (problem || !exe) {
    console.error(`\n${problem ?? 'No se encontró el servidor compilado.'}\n${MEANWHILE}`);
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
  console.log('\nCambió el código de rust/: se compila y se arranca otra vez.');
  replacing = true;
  await server?.stop();
  replacing = false;
  server = null;
  await launch();
}

// En una terminal Ctrl+C le llega también al servidor; pedírselo otra vez no hace daño
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => (server ? server.stop() : process.exit(1)));
await launch();
if (!server) process.exit(1);
if (process.argv.includes('--vigilar')) watchSources(path.join(ROOT, 'rust'), relaunch);
