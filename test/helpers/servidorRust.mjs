// test/helpers/servidorRust.mjs
// El servidor de Rust (rust/cocora-server) con clientes de Socket.IO de verdad, para test/rustServidor*.test.js. Lo que
// pasa en la sala solo se ve como lo ve un navegador: por sus mensajes y por /health.
import { mkdir, mkdtemp, rm, symlink, unlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect, startServer } from '../../tools/rust/pruebaSocket.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
/** Lo que el servidor lee de la carpeta del juego. */
const GAME_FOLDERS = ['client', 'shared', 'node_modules', 'Modelos 3D', 'server'];

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {string[]} args opciones del servidor
 * @param {(ctx: { server: { url: string, pid: number, output: () => string }, client: (options?: object) => Promise<any>,
 *   drop: (socket: any) => Promise<void>, health: (query?: string) => Promise<any> }) => Promise<void>} run
 * @param {{ env?: Record<string, string> }} [opts]
 */
export async function withServer(args, run, { env } = {}) {
  const server = await startServer(args, { env });
  const clients = [];
  /** Cliente que anota todo lo que recibe. */
  const client = async (options) => {
    const log = [];
    const s = await connect(server.url, { transports: ['websocket'], ...options }, (socket) => socket.onAny((ev, data) => log.push({ ev, data })));
    clients.push(s);
    s.log = log;
    s.all = (ev) => log.filter((e) => e.ev === ev).map((e) => e.data);
    /** Espera a que se cierre la conexión; falla si no. */
    s.closed = () => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('la conexión sigue abierta')), 8000);
      s.once('disconnect', (reason) => {
        clearTimeout(timer);
        resolve(reason);
      });
    });
    s.next = (ev, accept = () => true, ms = 8000) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`sin ${ev}`)), ms);
      const listener = (data) => {
        if (!accept(data)) return;
        clearTimeout(timer);
        s.off(ev, listener);
        resolve(data);
      };
      s.on(ev, listener);
    });
    return s;
  };
  /** Corte de red: el socket muere sin despedirse. */
  const drop = async (s) => {
    const gone = s.closed();
    s.io.engine.transport.ws.close();
    await gone;
    await wait(60);
  };
  const health = async (query = '') => (await fetch(`${server.url}/health${query}`)).json();
  try {
    await run({ server, client, drop, health });
  } finally {
    for (const s of clients) s.disconnect();
    server.stop();
  }
}

/**
 * Una carpeta del juego aparte, con espacios, eñe y enlaces a las de verdad: ahí se puede dejar un `.env` sin tocar el del
 * proyecto.
 * @param {(root: string) => Promise<void>} run
 */
export async function withGameFolder(run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cocora-carpeta-'));
  const root = path.join(dir, 'Juegos de Señal', 'Cocora Strike');
  await mkdir(root, { recursive: true });
  const links = GAME_FOLDERS.map((name) => path.join(root, name));
  for (const link of links) await symlink(path.join(ROOT, path.basename(link)), link, 'junction');
  try {
    await run(root);
  } finally {
    // Los enlaces, uno a uno y antes que la carpeta: lo de verdad no se toca
    for (const link of links) await unlink(link);
    await rm(dir, { recursive: true, force: true });
  }
}

/** Un puerto TCP libre de este equipo. @returns {Promise<number>} */
export function freePort() {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (probe.address());
      probe.close(() => resolve(port));
    });
  });
}

/** Entra en la sala (o vuelve, con su ficha). @returns {Promise<any>} lobby_joined */
export function join(s, name, resume) {
  const joined = s.next('lobby_joined');
  s.emit('join_lobby', { name, resume });
  return joined;
}

/** Las personas de la sala según el último lobby_state que recibió. */
export const people = (s) => s.all('lobby_state').at(-1).players.filter((p) => !p.isBot);
