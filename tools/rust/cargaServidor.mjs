// tools/rust/cargaServidor.mjs
// Partidas de Resurgimiento una tras otra contra el servidor de Rust, alternando escenario, con gente que entra, sale, se cae
// y vuelve: la memoria no debe crecer ni quedar nada de las partidas viejas. Fase 2f de docs/MIGRACION_RUST.md.
//
//   node tools/rust/cargaServidor.mjs [--partidas 12] [--segundos 300] [--grabar <carpeta>]
//
// Con las 12 de siempre dura una hora; corre aparte. Cada partida deja una línea. Con menos `--segundos`, el anfitrión corta
// la partida antes de tiempo (para ensayar la herramienta). Sale con 1 si algo no pasa. La grabación se queda en la carpeta:
// se repite con `npm run repetir -- <archivo>`.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { C2S, S2C } from '../../shared/protocol.js';
import { RESURGENCE_MAP_IDS } from '../../shared/resurgenceMode.js';
import { AutoPlayer } from '../../test/helpers/jugadorAutomatico.mjs';
import { connect, memoryMb, startServer } from './pruebaSocket.mjs';

const MATCH_S = 300;
const PEOPLE = 8;
/** De ellas, las que no se van: la primera es la anfitriona. */
const STEADY = 5;
/** Cada cuánto le pasa algo a alguien. */
const CHANGE_EVERY_MS = 20_000;
const MAX_GROWTH_MB = 20;
const MAX_TICK_MS = 50;
/** Lo que /health puede tardar: la atiende el hilo de la sala después de todo lo que llegó antes. */
const MAX_HEALTH_MS = 500;

const { values } = parseArgs({
  options: { partidas: { type: 'string', default: '12' }, segundos: { type: 'string', default: String(MATCH_S) }, grabar: { type: 'string', default: 'recordings' } }
});
const matches = Number(values.partidas);
const seconds = Number(values.segundos);

const errorDir = await mkdtemp(path.join(tmpdir(), 'cocora-carga-'));
const server = await startServer([], {
  env: { LOG_CONNECTIONS: '0', COCORA_GRABAR: '1', COCORA_GRABAR_DIR: path.resolve(values.grabar), ERROR_LOG_DIR: errorDir }
});
const problems = [];
const seen = { drops: 0, leaves: 0, joins: 0, slowestHealthMs: 0, unexpected: 0 };

/** Una persona: su conexión de ahora y su jugador automático. */
class Person {
  constructor(name, seed) {
    Object.assign(this, { name, seed, player: null, socket: null, lobby: [], leaving: false });
  }

  /** Entra (y anota quién va quedando en la sala de espera), o vuelve con su ficha si se había caído. */
  async enter({ resume = false } = {}) {
    const socket = await connect(server.url, { transports: ['websocket'] });
    this.leaving = false;
    socket.on(S2C.LOBBY_STATE, ({ players }) => { this.lobby = players.filter((p) => !p.isBot).map((p) => p.name).sort(); });
    socket.on('disconnect', () => { if (!this.leaving) seen.unexpected++; });
    if (resume) this.player.use(socket);
    else this.player = new AutoPlayer(socket, this.seed);
    this.socket = socket;
    const joined = new Promise((resolve, reject) => {
      socket.once(S2C.LOBBY_JOINED, resolve);
      setTimeout(() => reject(new Error(`${this.name} no pudo entrar`)), 10_000).unref();
    });
    const before = this.player.id;
    socket.emit(C2S.JOIN_LOBBY, { name: this.name, resume: resume ? this.player.token : undefined });
    const { selfId } = await joined;
    if (resume && selfId !== before) problems.push(`${this.name} volvió como otra persona`);
    seen.joins++;
  }

  /** Se le cae la red: el servidor lo espera. */
  drop() {
    this.leaving = true;
    this.socket.io.engine.close();
    seen.drops++;
  }

  /** Cierra la pestaña. */
  leave() {
    this.leaving = true;
    this.player.stop();
    this.socket.disconnect();
    seen.leaves++;
  }
}

const people = Array.from({ length: PEOPLE }, (_, i) => new Person(`h${i + 1}`, 100 + i));
const [host] = people;

const health = async () => {
  const asked = performance.now();
  const body = await (await fetch(`${server.url}/health?perf`)).json();
  seen.slowestHealthMs = Math.max(seen.slowestHealthMs, performance.now() - asked);
  return body;
};

/** A una de las que no se quedan le pasa algo: se cae y vuelve, o se va y entra de nuevo como una persona nueva. */
async function change(n) {
  const p = people[STEADY + (n % (PEOPLE - STEADY))];
  if (n % 2) {
    p.drop();
    await wait(3000);
    await p.enter({ resume: true });
  } else {
    p.leave();
    await wait(5000);
    p.seed += 1000;
    await p.enter();
  }
}

/** Una partida entera. @returns {Promise<Record<string, any>>} lo que se vio */
async function playMatch(n) {
  const mapId = RESURGENCE_MAP_IDS[n % RESURGENCE_MAP_IDS.length];
  people.forEach((p, i) => p.socket.emit(C2S.SET_TEAM, { team: i % 2 ? 'B' : 'A' }));
  host.socket.emit(C2S.SET_RESURGENCE_CONFIG, { config: { teamSize: 4, durationSec: MATCH_S, weapons: 'all', fillBots: true, botDifficulty: 'hard', mapId } });
  let over = false;
  host.socket.once(S2C.GAME_OVER, () => { over = true; });
  const started = new Promise((resolve) => host.socket.once(S2C.GAME_STARTED, resolve));
  host.socket.emit(C2S.START_GAME, { resurgence: true });
  await started;
  const began = performance.now();
  const worst = { tickMs: 0, lateMs: 0 };
  let changes = 0;
  let changing = Promise.resolve();
  while (!over && performance.now() - began < Math.min(seconds, MATCH_S + 30) * 1000) {
    await wait(1000);
    const { perf: { tick } } = await health();
    worst.tickMs = Math.max(worst.tickMs, tick.tickMs.max);
    worst.lateMs = Math.max(worst.lateMs, tick.lateMs.max);
    if (performance.now() - began > (changes + 1) * CHANGE_EVERY_MS) changing = change(n * 100 + changes++);
  }
  await changing;
  if (!over && seconds >= MATCH_S) problems.push(`la partida ${n + 1} no terminó`);
  const back = new Promise((resolve) => host.socket.once(S2C.RETURNED_TO_LOBBY, resolve));
  host.socket.emit(C2S.RESET_LOBBY);
  await back;
  await wait(2000);
  if (host.lobby.join() !== people.map((p) => p.name).sort().join()) problems.push(`tras la partida ${n + 1} quedan en la sala: ${host.lobby}`);
  if (worst.tickMs > MAX_TICK_MS) problems.push(`un tick de ${worst.tickMs} ms en la partida ${n + 1}`);
  return { partida: n + 1, mapa: mapId, minutos: +((performance.now() - began) / 60_000).toFixed(1), tickMaxMs: worst.tickMs, retrasoMaxMs: worst.lateMs, memoriaMb: +(await memoryMb(server.pid)).toFixed(1) };
}

try {
  for (const p of people) await p.enter();
  const memory = [];
  for (let n = 0; n < matches; n++) {
    const row = await playMatch(n);
    memory.push(row.memoriaMb);
    console.log(JSON.stringify(row));
  }
  const growth = memory.at(-1) - memory[Math.min(1, memory.length - 1)];
  if (growth > MAX_GROWTH_MB) problems.push(`la memoria creció ${growth.toFixed(1)} MB desde la segunda partida`);
  if (seen.slowestHealthMs > MAX_HEALTH_MS) problems.push(`una consulta esperó ${Math.round(seen.slowestHealthMs)} ms`);
  if (seen.unexpected) problems.push(`${seen.unexpected} conexiones se cerraron solas`);
  for (const f of await readdir(errorDir)) problems.push(await readFile(path.join(errorDir, f), 'utf8')); // los pánicos de la sala
  console.log(JSON.stringify({ ...seen, slowestHealthMs: Math.round(seen.slowestHealthMs), crecioMb: +growth.toFixed(1), problemas: problems }));
  await wait(5500); // el grabador vacía el archivo cada 5 s, y al servidor se lo cierra de golpe
} finally {
  for (const p of people) p.player?.stop();
  server.stop();
  await rm(errorDir, { recursive: true, force: true });
}
process.exit(problems.length ? 1 : 0);
