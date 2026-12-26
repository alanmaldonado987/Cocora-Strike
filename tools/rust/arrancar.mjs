// tools/rust/arrancar.mjs
// npm run start:rust: compila el servidor de Rust si cambió algo y lo arranca con el mismo entorno (PORT, HOST… y el .env de
// la carpeta). Ctrl+C lo cierra en orden, y si esto se cae el servidor se cierra solo (desktop/server/serverProcess.js).

import { spawn } from 'node:child_process';
import path from 'node:path';
import { findServerExe, startServerProcess } from '../../desktop/server/serverProcess.js';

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

const problem = await build();
const exe = findServerExe(ROOT);
if (problem || !exe) {
  console.error(`\n${problem ?? 'No se encontró el servidor compilado.'}\n${MEANWHILE}`);
  process.exit(1);
}
const server = startServerProcess({
  exe, root: ROOT, env: process.env,
  onLine: (line) => console.log(line),
  onStatus: () => {},
  onExit: (code) => process.exit(code ?? 1)
});
// En una terminal Ctrl+C le llega también al servidor; pedírselo otra vez no hace daño
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => server.stop());
