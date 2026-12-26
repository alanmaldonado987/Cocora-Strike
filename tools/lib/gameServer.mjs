// tools/lib/gameServer.mjs
// Arranca el servidor del juego (rust/cocora-server) para las herramientas que abren un navegador: capturas y medidas.
// Solo escucha en este equipo, sus errores no van con los de las partidas de verdad (logs/) y no guarda cuentas.

import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findServerExe } from '../../desktop/server/serverProcess.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

/**
 * No espera a que escuche: pregunta por /health.
 * @param {object} opts
 * @param {number} opts.port
 * @param {string} [opts.root] otra copia del juego, con su propio servidor compilado, para comparar dos versiones
 * @param {number | string} [opts.seed] azar fijo: el mismo mapa y el mismo botín cada vez
 * @param {string} [opts.host]
 * @param {import('node:child_process').StdioOptions} [opts.stdio]
 */
export function startGameServer({ port, root = ROOT, seed, host = '127.0.0.1', stdio = 'ignore' }) {
  const exe = findServerExe(root);
  if (!exe) throw new Error(`Falta el servidor compilado en ${root}: npm run compilar:servidor`);
  const args = ['--raiz', root, '--puerto', String(port), ...(seed ? ['--semilla', String(seed)] : [])];
  return spawn(exe, args, { env: { ...process.env, HOST: host, ACCOUNTS: '0', ERROR_LOG_DIR: path.join(tmpdir(), 'cocora-registro-herramientas') }, stdio });
}
