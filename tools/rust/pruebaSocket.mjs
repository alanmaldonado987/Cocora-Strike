// tools/rust/pruebaSocket.mjs
// Prueba el servidor de Rust (rust/cocora-server) con el cliente de Socket.IO que descarga el navegador: arranca el binario
// y abre conexiones. Lo usa test/rustSocket.test.js. Con --atascado es un cliente aparte que deja de leer un rato: bloquea
// su proceso, como un teléfono que se congela con la conexión abierta.

import { execFile, fork, spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Lo que el cliente usa de XMLHttpRequest para el sondeo: Node no lo trae. */
class FetchXhr {
  withCredentials = false;
  readyState = 0;
  status = 0;
  responseText = '';
  onreadystatechange = null;
  #headers = {};
  #abort = new AbortController();

  open(method, url) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name, value) {
    this.#headers[name] = value;
  }

  getResponseHeader() {
    return null;
  }

  async send(body) {
    try {
      const res = await fetch(this.url, { method: this.method, headers: this.#headers, body, signal: this.#abort.signal });
      this.responseText = await res.text();
      this.status = res.status;
    } catch {
      this.status = 0; // sin red o cancelada: así lo cuenta el navegador
    }
    this.readyState = 4;
    if (!this.#abort.signal.aborted) this.onreadystatechange?.();
  }

  abort() {
    this.#abort.abort();
  }
}
globalThis.XMLHttpRequest ??= FetchXhr; // (antes de cargar el cliente, que mira al cargarse si existe)

/** El mismo archivo que sirve el servidor en /socket.io/socket.io.js. */
const { io } = createRequire(import.meta.url)('../../node_modules/socket.io/client-dist/socket.io.js');

/** Binario más reciente de cocora-server (o el de COCORA_SERVER_BIN), o null si no se ha compilado. */
export function serverBinary() {
  if (process.env.COCORA_SERVER_BIN) return process.env.COCORA_SERVER_BIN;
  const name = process.platform === 'win32' ? 'cocora-server.exe' : 'cocora-server';
  const built = ['release', 'debug'].map((profile) => path.join(ROOT, 'rust', 'target', profile, name)).filter(existsSync);
  built.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return built[0] ?? null;
}

/** Los errores de las pruebas no van con los de las partidas de verdad (logs/). */
const TEST_LOG_DIR = path.join(tmpdir(), 'cocora-registro-pruebas');

/**
 * Arranca el servidor en un puerto libre y solo para este equipo: por defecto se abre a la red, y Windows preguntaría por él.
 * @param {string[]} [args]
 * @param {{ env?: Record<string, string> }} [opts] variables de entorno de más
 * @returns {Promise<{ url: string, pid: number, output: () => string, stop: () => void }>} output: lo que ha escrito
 */
export async function startServer(args = [], { env } = {}) {
  let server = await launchServer(args, env);
  // El canal UDP usa el número del puerto TCP libre que tocó, y en UDP ese puede ser de otro programa (Chrome abre muchos)
  for (let left = PORT_ATTEMPTS; left > 0 && server.output().includes(NO_CHANNEL_PORT); left--) {
    server.stop();
    server = await launchServer(args, env, await freeInBoth());
  }
  if (server.output().includes(NO_CHANNEL_PORT)) {
    server.stop();
    throw new Error('ningún puerto sirvió para el canal UDP');
  }
  return server;
}

const PORT_ATTEMPTS = 10;
/** Windows reparte los puertos TCP en orden y puede tener cientos de UDP seguidos reservados: hay que buscar más allá. */
const PORTS_TO_LOOK_AT = 5000;

/** Un puerto libre en TCP y en UDP. */
async function freeInBoth() {
  for (let i = 0; i < PORTS_TO_LOOK_AT; i++) {
    const tcp = createServer();
    await new Promise((resolve) => tcp.listen(0, '127.0.0.1', () => resolve(null)));
    const { port } = /** @type {import('node:net').AddressInfo} */ (tcp.address());
    const udp = createSocket('udp4');
    const free = await new Promise((resolve) => {
      udp.once('error', () => resolve(false));
      udp.bind({ port, address: '127.0.0.1', exclusive: true }, () => resolve(true));
    });
    udp.close();
    await new Promise((resolve) => tcp.close(resolve));
    if (free) return port;
  }
  throw new Error('no hay un puerto libre en TCP y en UDP');
}

/** Lo que escribe rust/cocora-server/src/main.rs antes de decir dónde escucha. */
const NO_CHANNEL_PORT = 'canal UDP: no se pudo abrir';

function launchServer(args, env, port = 0) {
  const child = spawn(serverBinary(), ['--puerto', String(port), ...args], {
    cwd: ROOT, env: { ...process.env, HOST: '127.0.0.1', ERROR_LOG_DIR: TEST_LOG_DIR, ...env }, stdio: ['ignore', 'pipe', 'inherit']
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`cocora-server terminó con código ${code}`)));
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      const url = out.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url) resolve({ url, pid: child.pid, output: () => out, stop: () => child.kill() });
    });
  });
}

const NODE_PORT = 3977;

/**
 * Arranca el servidor de Node, para compararlo, y espera a que termine de cargar.
 * @param {{ env?: Record<string, string> }} [opts]
 * @returns {Promise<{ url: string, pid: number, stop: () => void }>}
 */
export async function startNodeServer({ env } = {}) {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(NODE_PORT), HOST: '127.0.0.1', ERROR_LOG_DIR: TEST_LOG_DIR, ...env }, stdio: ['ignore', 'ignore', 'inherit']
  });
  const url = `http://127.0.0.1:${NODE_PORT}`;
  for (let i = 0; i < 240; i++) {
    if (await fetch(`${url}/health`).then((r) => r.ok, () => false)) return { url, pid: child.pid, stop: () => child.kill() };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.kill();
  throw new Error('el servidor de Node no arrancó');
}

/**
 * Cliente conectado.
 * @param {string} url
 * @param {Record<string, any>} options opciones de io()
 * @param {(socket: any) => void} [prepare] antes de conectar: para no perderse los primeros mensajes
 */
export function connect(url, options, prepare = () => {}) {
  const socket = io(url, { reconnection: false, forceNew: true, ...options });
  prepare(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

/** El siguiente mensaje de ese evento que cumpla la condición. */
export function nextEvent(socket, event, accept = () => true) {
  return new Promise((resolve) => {
    const listener = (data) => {
      if (!accept(data)) return;
      socket.off(event, listener);
      resolve(data);
    };
    socket.on(event, listener);
  });
}

/** Memoria residente de un proceso, en MB. Sin bloquear: quien la pide también está leyendo ticks. */
export async function memoryMb(pid) {
  if (process.platform === 'win32') {
    const { stdout } = await promisify(execFile)('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
    return Number(stdout.split('","').at(-1).replace(/\D/g, '')) / 1024;
  }
  return Number(readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]) / 1024;
}

/**
 * Cliente en otro proceso que recibe ticks, deja de leer `freezeMs` y sigue.
 * @returns {{ frozen: Promise<void>, ticks: Promise<{ n: number, k: boolean }[]> }} frozen: ya no lee; ticks: los que
 *   recibió hasta ponerse al día
 */
export function frozenClient(url, freezeMs) {
  const child = fork(fileURLToPath(import.meta.url), ['--atascado', url, String(freezeMs)]);
  const message = (type) => new Promise((resolve, reject) => {
    child.on('message', (m) => m.type === type && resolve(m.ticks));
    child.once('exit', (code) => reject(new Error(`el cliente atascado terminó con código ${code}`)));
  });
  return { frozen: message('frozen'), ticks: message('ticks') };
}

async function runFrozenClient(url, freezeMs) {
  const socket = await connect(url, { transports: ['websocket'] });
  const ticks = [];
  socket.on('world_tick', ({ n, k }) => ticks.push({ n, k }));
  socket.on('disconnect', (reason) => { throw new Error(`desconectado: ${reason}`); });
  await nextEvent(socket, 'world_tick', ({ n }) => n > 0 && ticks.length >= 5);
  await new Promise((resolve) => process.send({ type: 'frozen' }, resolve));
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, freezeMs);
  // Al día: ya recibió el fotograma clave de la vuelta y varios ticks más
  await nextEvent(socket, 'world_tick', () => ticks.slice(5).some((t) => t.k) && !ticks.at(-1).k);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await new Promise((resolve) => process.send({ type: 'ticks', ticks }, resolve));
  process.exit(0);
}

if (process.argv[2] === '--atascado' && process.argv[1] === fileURLToPath(import.meta.url)) {
  await runFrozenClient(process.argv[3], Number(process.argv[4]));
}
