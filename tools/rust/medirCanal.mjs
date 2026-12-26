// tools/rust/medirCanal.mjs
// Lo que gana el canal UDP con una red que pierde paquetes: la misma partida en el servidor de Rust, con jugadores
// automáticos en páginas de Chrome que cargan solo la red del cliente (client/js/net/worldChannel.js), sin dibujar. El
// WebSocket pasa por redMala.mjs y el canal por redMalaUdp.mjs, con el mismo retardo y la misma pérdida. Fase 4 de
// docs/MIGRACION_RUST.md.
//
//   node tools/rust/medirCanal.mjs [--sin-canal] [--perdida 0|1|3|5] [--mapa cocora] [--personas 8] [--segundos 60]
//     [--retardo 30]
//
// Son partidas de Battle Royale con 8 bots, con 30 ± 10 ms de retardo en cada sentido (--retardo 0: ninguno). La
// medida se corta si la partida termina antes. Los casos no van a la vez: cada uno le quitaría tiempo al otro.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { launchChrome, openPage } from '../../test/helpers/canalChrome.mjs';
import { startServer } from './pruebaSocket.mjs';
import { startBadNetwork } from './redMala.mjs';
import { startBadUdp } from './redMalaUdp.mjs';

const AUTO_PLAYER = '/test/helpers/jugadorAutomatico.mjs';
/** La malla de los bots, el salto del avión y el arranque quedan fuera de la medida. */
const WARM_UP_MS = 12_000;

const { values } = parseArgs({
  options: {
    'sin-canal': { type: 'boolean', default: false }, retardo: { type: 'string', default: '30' }, perdida: { type: 'string', default: '0' },
    mapa: { type: 'string', default: 'cocora' }, personas: { type: 'string', default: '8' }, segundos: { type: 'string', default: '60' }
  }
});
const people = Number(values.personas);
const delayMs = Number(values.retardo);
const network = { delayMs, jitterMs: Math.min(10, delayMs), lossPct: Number(values.perdida) };
const useChannel = !values['sin-canal'];

/** Corre en la página: entra a la sala con un jugador automático, y deja en `window.medida` cómo le va. */
async function enter({ autoPlayer, name, seed, serverPort, udpPort, enabled }) {
  const { AutoPlayer } = await import(autoPlayer);
  const { WorldChannel } = await import('/js/net/worldChannel.js');
  const socket = globalThis.io({ transports: ['websocket'] });
  const m = { pings: [], gaps: [], ticks: 0, keyframes: 0, resyncs: 0, wsBytes: 0, drops: 0, last: null, player: null, channel: null };
  const listeners = [];
  const tick = (msg) => {
    const now = performance.now();
    if (m.last !== null) m.gaps.push(now - m.last);
    m.last = now;
    m.ticks++;
    if (msg.k) m.keyframes++;
    for (const listener of listeners) listener(msg);
  };
  // La respuesta trae el puerto del servidor: se cambia por el de la red mala
  const throughBadNetwork = (listener) => ({ sdp }) => listener({ sdp: sdp.replaceAll(new RegExp(`\\b${serverPort}\\b`, 'g'), String(udpPort)) });
  m.channel = new WorldChannel({
    enabled,
    onTick: tick,
    socket: { on: (ev, f) => socket.on(ev, ev === 'channel_answer' ? throughBadNetwork(f) : f), emit: (...args) => socket.emit(...args) }
  });
  const setMatch = (d) => m.channel.setMatch(d.matchId);
  socket.on('game_started', setMatch);
  socket.on('disconnect', () => { m.drops++; });
  let steps = [];
  const facade = {
    get connected() { return socket.connected; },
    once: (ev, f) => socket.once(ev, f),
    on: (ev, f) => (ev === 'world_tick' ? listeners.push(f) : socket.on(ev, f)),
    emit(ev, data, ...rest) {
      if (ev === 'world_resync') m.resyncs++;
      if (ev !== 'player_input' || !m.channel.open) {
        socket.emit(ev, data, ...rest);
        return;
      }
      steps = [...steps.filter((s) => s.seq > (m.player.me?.lastSeq ?? 0)), ...(data.steps ?? [])];
      m.channel.sendSteps({ yaw: data.yaw, pitch: data.pitch }, steps, data.steps?.length ?? 0);
    }
  };
  socket.on('world_tick', (msg) => { if (m.channel.acceptFromSocket(msg)) tick(msg); });
  await new Promise((resolve) => socket.once('connect', resolve));
  socket.io.engine.on('packet', ({ data }) => { m.wsBytes += typeof data === 'string' ? data.length : data?.byteLength ?? 0; });
  m.player = new AutoPlayer(facade, seed);
  // Como el juego (net/network.js askAlive), pero una medida cada medio segundo
  setInterval(() => {
    const asked = performance.now();
    if (m.channel.open) m.channel.askPing((ms) => m.pings.push(ms));
    else socket.emit('alive', () => m.pings.push(performance.now() - asked));
  }, 550);
  globalThis.medida = m;
  globalThis.sala = facade;
  const joined = new Promise((resolve) => socket.once('lobby_joined', resolve));
  socket.emit('join_lobby', { name });
  await joined;
}

const browser = await launchChrome();
if (!browser) throw new Error('no se pudo abrir Chrome');
const server = await startServer([], { env: { LOG_CONNECTIONS: '0', MAX_PLAYERS: String(people), ...(useChannel ? { COCORA_CANAL: '1' } : {}) } });
const serverPort = Number(new URL(server.url).port);
const tcp = await startBadNetwork(server.url, network);
const udp = await startBadUdp(serverPort, network);
try {
  const source = await readFile(fileURLToPath(new URL(`../..${AUTO_PLAYER}`, import.meta.url)), 'utf8');
  const pages = [];
  for (let i = 0; i < people; i++) {
    const page = await openPage(browser, tcp.url);
    await page.route(`**${AUTO_PLAYER}`, (route) => route.fulfill({ contentType: 'text/javascript', body: source }));
    await page.evaluate(enter, { autoPlayer: AUTO_PLAYER, name: `h${i + 1}`, seed: 100 + i, serverPort, udpPort: udp.port, enabled: useChannel });
    pages.push(page);
  }
  await pages[0].evaluate(async ({ autoPlayer, mapId }) => {
    const { startMode } = await import(autoPlayer);
    await startMode([globalThis.sala], { mapId, mode: 'royale', config: { botCount: 8 } });
  }, { autoPlayer: AUTO_PLAYER, mapId: values.mapa });
  await wait(WARM_UP_MS);
  const down = udp.bytes.down;
  await Promise.all(pages.map((p) => p.evaluate(() => Object.assign(globalThis.medida, { pings: [], gaps: [], ticks: 0, keyframes: 0, resyncs: 0, wsBytes: 0 }))));
  const began = performance.now();
  await Promise.race([
    wait(Number(values.segundos) * 1000),
    pages[0].evaluate(() => new Promise((resolve) => globalThis.sala.once('game_over', () => resolve(null))))
  ]);
  const seconds = (performance.now() - began) / 1000;
  const { perf: { tick } } = await (await fetch(`${server.url}/health?perf`)).json();
  const seen = await Promise.all(pages.map((p) => p.evaluate(() => {
    const { pings, gaps, ticks, keyframes, resyncs, wsBytes, drops, channel } = globalThis.medida;
    return { pings, gaps, ticks, keyframes, resyncs, wsBytes, drops, isOpen: channel.open, switches: channel.switches };
  })));
  const all = (key) => seen.flatMap((s) => s[key]).sort((a, b) => a - b);
  const at = (list, q) => Math.round(list[Math.max(0, Math.ceil(q * list.length) - 1)] ?? NaN);
  const sum = (key) => seen.reduce((total, s) => total + s[key], 0);
  const summary = (key) => ({ p50: at(all(key), 0.5), p99: at(all(key), 0.99), max: at(all(key), 1), medidas: all(key).length });
  console.log(JSON.stringify({
    camino: useChannel ? 'udp' : 'ws', mapa: values.mapa, personas: people, retardo: delayMs, perdida: network.lossPct, segundos: Math.round(seconds),
    pingMs: summary('pings'), entreTicksMs: summary('gaps'),
    bajadaKBporPersona: +((sum('wsBytes') + udp.bytes.down - down) / 1024 / seconds / people).toFixed(1),
    clave: sum('keyframes'), clavePedidos: sum('resyncs'), desconexiones: sum('drops'),
    porCanal: seen.filter((s) => s.isOpen).length, cambiosDeCamino: sum('switches') - (useChannel ? people : 0), tickMs: tick.tickMs
  }));
} finally {
  await browser.close();
  tcp.close();
  udp.close();
  server.stop();
}
process.exit(0);
