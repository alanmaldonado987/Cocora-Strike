// tools/rust/medirServidor.mjs
// Cuánto le cuesta la misma partida a cada servidor, y si aguanta a la gente con mala red: jugadores automáticos en
// Resurgimiento, grabando como en una sesión de verdad, con el tick completo (con sus instantáneas), su retraso, la memoria,
// lo que baja cada cliente y los ticks que recibió. Fases 2e y 2f de docs/MIGRACION_RUST.md.
//
//   node tools/rust/medirServidor.mjs rust|node [--mapa pueblo_atomico] [--segundos 60] [--personas 4]
//     [--bots hard] [--red-mala] [--repetir]
//
// Los bandos se completan con bots hasta 4 contra 4. Con --red-mala, la mitad de las personas tiene 80 ± 40 ms en cada
// sentido, una pausa de 300 ms cada 5 s y, a la mitad, una de 10 s. Con --repetir, Node repite la grabación al final.
// Sale con 1 si alguien con buena red se desconecta o recibe menos del 98 % de sus ticks, o si la repetición difiere. Los dos
// servidores no van a la vez: cada uno le quitaría tiempo al otro.
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { startAutoMatch } from '../../test/helpers/jugadorAutomatico.mjs';
import { replayRecording } from '../replay/replayMatch.mjs';
import { connect, memoryMb, startNodeServer, startServer } from './pruebaSocket.mjs';
import { startBadNetwork } from './redMala.mjs';

const TICK_MS = 50;
const BAD_NETWORK = { delayMs: 80, jitterMs: 40, pauseMs: 300, pauseEveryMs: 5000 };
const LONG_PAUSE_MS = 10_000;
const MIN_TICK_SHARE = 0.98;
/** El grabador vacía el archivo cada 5 s, y al servidor se lo cierra de golpe. */
const FLUSH_MS = 5500;

const { positionals: [which], values } = parseArgs({
  allowPositionals: true,
  options: {
    mapa: { type: 'string', default: 'pueblo_atomico' }, segundos: { type: 'string', default: '60' }, personas: { type: 'string', default: '4' },
    bots: { type: 'string', default: 'normal' }, 'red-mala': { type: 'boolean', default: false }, repetir: { type: 'boolean', default: false }
  }
});
if (!['rust', 'node'].includes(which)) throw new Error('uso: node tools/rust/medirServidor.mjs rust|node [opciones] (están al principio del archivo)');
const seconds = Number(values.segundos);
const people = Number(values.personas);

const dir = await mkdtemp(path.join(tmpdir(), 'cocora-medir-'));
const env = { LOG_CONNECTIONS: '0', COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir };
const server = which === 'rust' ? await startServer([], { env }) : await startNodeServer({ env });
const badNetwork = values['red-mala'] ? await startBadNetwork(server.url, BAD_NETWORK) : null;
let players = [];
let passed = true;
const clients = [];
try {
  const idleMb = await memoryMb(server.pid);
  for (let i = 0; i < people; i++) {
    const bad = badNetwork !== null && i % 4 > 1; // la mitad de cada bando
    const socket = await connect(bad ? badNetwork.url : server.url, { transports: ['websocket'] });
    const c = { socket, bad, bytes: 0, ticks: [], keyframes: 0, dropped: null };
    socket.io.engine.on('packet', ({ data }) => { c.bytes += typeof data === 'string' ? Buffer.byteLength(data) : data?.byteLength ?? 0; });
    socket.on('world_tick', ({ n, k }) => {
      c.ticks.push(n);
      if (k) c.keyframes++;
    });
    socket.on('disconnect', (reason) => { c.dropped = reason; });
    clients.push(c);
  }
  players = await startAutoMatch(clients.map((c) => c.socket), { mapId: values.mapa, config: { teamSize: 4, botDifficulty: values.bots } });
  await wait(8000); // la malla de los bots y el arranque, fuera de la medida
  for (const c of clients) Object.assign(c, { bytes: 0, ticks: [], keyframes: 0 });
  const began = performance.now();
  await wait(seconds * 500);
  badNetwork?.pause(LONG_PAUSE_MS);
  await wait(seconds * 500);
  const expected = (performance.now() - began) / TICK_MS;
  const { perf: { tick } } = await (await fetch(`${server.url}/health?perf`)).json();
  const mb = await memoryMb(server.pid);
  const share = (c) => c.ticks.length / expected;
  const healthy = clients.filter((c) => !c.bad);
  passed = healthy.every((c) => !c.dropped && share(c) >= MIN_TICK_SHARE);
  const group = (list) => ({
    bajadaKBporCliente: +(list.reduce((sum, c) => sum + c.bytes, 0) / 1024 / seconds / list.length).toFixed(1),
    ticksRecibidos: `${(Math.min(...list.map(share)) * 100).toFixed(1)} % (el que menos)`,
    fotogramasClave: list.map((c) => c.keyframes).join(' '),
    desconectados: list.filter((c) => c.dropped).map((c) => c.dropped)
  });
  console.log(JSON.stringify({
    servidor: which, mapa: values.mapa, personas: people, tickMs: tick.tickMs, retrasoMs: tick.lateMs, recuperaciones: tick.catchups,
    memoriaMb: { sinPartida: Math.round(idleMb), jugando: Math.round(mb) },
    sanos: group(healthy), malaRed: badNetwork ? group(clients.filter((c) => c.bad)) : undefined, pasa: passed
  }));
  if (values.repetir) await wait(FLUSH_MS);
} finally {
  for (const p of players) p.stop();
  for (const c of clients) c.socket.disconnect();
  badNetwork?.close();
  server.stop();
}
if (values.repetir) {
  const r = await replayRecording(path.join(dir, (await readdir(dir))[0]));
  passed &&= !r.firstDivergence && !r.inputErrors && !r.tickErrors;
  console.log(JSON.stringify({ repeticion: { ticks: r.ticks, diferencia: r.firstDivergence, errores: r.inputErrors + r.tickErrors } }));
}
await wait(300); // que el servidor suelte el archivo
await rm(dir, { recursive: true, force: true });
process.exit(passed ? 0 : 1);
