// tools/rust/cargaServidor.mjs
// Partidas una tras otra contra el servidor de Rust, en vueltas iguales por los cinco modos y los cuatro mapas, con gente que
// entra, sale, se cae y vuelve: la memoria no debe crecer de una vuelta a otra ni quedar nada de las partidas viejas. Fases 2f y
// 3g de docs/MIGRACION_RUST.md.
//
//   node tools/rust/cargaServidor.mjs [--vueltas 4] [--segundos 150] [--grabar <carpeta>]
//
// Con las 4 vueltas de siempre dura una hora; corre aparte. Cada partida deja una línea. A los `--segundos`, el anfitrión corta
// la que no haya terminado. Sale con 1 si algo no pasa. La grabación se queda en la carpeta:
// se repite con `npm run repetir -- <archivo>`.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { C2S, S2C } from '../../shared/protocol.js';
import { AutoPlayer, startMode } from '../../test/helpers/jugadorAutomatico.mjs';
import { connect, memoryMb, startServer } from './pruebaSocket.mjs';

/** Las partidas de cada vuelta. */
const ROUND = Object.freeze([
  { mode: 'resurgence', mapId: 'pueblo_atomico', config: { botDifficulty: 'hard' } },
  { mode: 'royale', mapId: 'cocora', config: { botCount: 8, botDifficulty: 'hard' } },
  { mode: 'gunGame', mapId: 'carguero', config: { players: 12, botDifficulty: 'hard' } },
  { mode: 'royale', mapId: 'malecon_rio', config: { botCount: 8, botDifficulty: 'hard' } },
  { mode: 'practice', mapId: 'cocora', config: {} },
  { mode: 'teams', mapId: 'malecon_rio', config: { preset: 'custom', teamSize: 6, roundsToWin: 5, botDifficulty: 'hard' } }
]);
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
  options: { vueltas: { type: 'string', default: '4' }, segundos: { type: 'string', default: '150' }, grabar: { type: 'string', default: 'recordings' } }
});
const matches = Number(values.vueltas) * ROUND.length;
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
  const match = ROUND[n % ROUND.length];
  people.forEach((p, i) => p.socket.emit(C2S.SET_TEAM, { team: i % 2 ? 'B' : 'A' }));
  let over = false;
  host.socket.once(S2C.GAME_OVER, () => { over = true; });
  await startMode(people.map((p) => p.socket), match);
  const began = performance.now();
  const worst = { tickMs: 0, lateMs: 0 };
  let changes = 0;
  let changing = Promise.resolve();
  while (!over && performance.now() - began < seconds * 1000) {
    await wait(1000);
    const { perf: { tick } } = await health();
    worst.tickMs = Math.max(worst.tickMs, tick.tickMs.max);
    worst.lateMs = Math.max(worst.lateMs, tick.lateMs.max);
    if (performance.now() - began > (changes + 1) * CHANGE_EVERY_MS) changing = change(n * 100 + changes++);
  }
  await changing;
  const back = new Promise((resolve) => host.socket.once(S2C.RETURNED_TO_LOBBY, resolve));
  host.socket.emit(C2S.RESET_LOBBY);
  await back;
  await wait(2000);
  if (host.lobby.join() !== people.map((p) => p.name).sort().join()) problems.push(`tras la partida ${n + 1} quedan en la sala: ${host.lobby}`);
  if (worst.tickMs > MAX_TICK_MS) problems.push(`un tick de ${worst.tickMs} ms en la partida ${n + 1}`);
  return { partida: n + 1, modo: match.mode, mapa: match.mapId, terminada: over, minutos: +((performance.now() - began) / 60_000).toFixed(1), tickMaxMs: worst.tickMs, retrasoMaxMs: worst.lateMs, memoriaMb: +(await memoryMb(server.pid)).toFixed(1) };
}

try {
  for (const p of people) await p.enter();
  const memory = [];
  for (let n = 0; n < matches; n++) {
    const row = await playMatch(n);
    memory.push(row.memoriaMb);
    console.log(JSON.stringify(row));
  }
  const rounds = Array.from({ length: matches / ROUND.length }, (_, r) => memory.slice(r * ROUND.length, (r + 1) * ROUND.length));
  const means = rounds.map((r) => r.reduce((sum, mb) => sum + mb, 0) / r.length);
  const growth = means.at(-1) - means[Math.min(1, means.length - 1)]; // en la primera se cargan los mapas
  if (growth > MAX_GROWTH_MB) problems.push(`la memoria creció ${growth.toFixed(1)} MB desde la segunda vuelta`);
  if (seen.slowestHealthMs > MAX_HEALTH_MS) problems.push(`una consulta esperó ${Math.round(seen.slowestHealthMs)} ms`);
  if (seen.unexpected) problems.push(`${seen.unexpected} conexiones se cerraron solas`);
  for (const f of await readdir(errorDir)) problems.push(await readFile(path.join(errorDir, f), 'utf8')); // los pánicos de la sala
  console.log(JSON.stringify({ ...seen, slowestHealthMs: Math.round(seen.slowestHealthMs), porVueltaMb: means.map(Math.round), crecioMb: +growth.toFixed(1), problemas: problems }));
  await wait(5500); // el grabador vacía el archivo cada 5 s, y al servidor se lo cierra de golpe
} finally {
  for (const p of people) p.player?.stop();
  server.stop();
  await rm(errorDir, { recursive: true, force: true });
}
process.exit(problems.length ? 1 : 0);
