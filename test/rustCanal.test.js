// test/rustCanal.test.js
// El canal UDP del servidor de Rust (rust/cocora-server/src/canal.rs) con Chrome de verdad, en una página como la de la LAN.
// Se salta sin el binario o sin Chrome.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import dgram from 'node:dgram';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { constants, gunzipSync, gzipSync } from 'node:zlib';
import { after, before, describe, test } from 'node:test';
import { WorldTickDecoder } from '../shared/snapshotCodec.js';
import { createRNG } from '../shared/math.js';
import { memoryMb, serverBinary, startServer } from '../tools/rust/pruebaSocket.mjs';
import { startBadUdp } from '../tools/rust/redMalaUdp.mjs';
import { launchChrome, openChannel, openPage } from './helpers/canalChrome.mjs';
import { ChannelSocket } from './helpers/canalJugador.mjs';
import { startAutoMatch } from './helpers/jugadorAutomatico.mjs';
import { wait, withServer } from './helpers/servidorRust.mjs';

const CHANNEL = { COCORA_CANAL: '1' };
const REPLAY = fileURLToPath(new URL('../tools/replay/replayMatch.mjs', import.meta.url));
/** Si el servidor no contesta, la prueba falla en vez de quedarse esperando. */
const TIMED = { timeout: 30_000 };
const browser = serverBinary() ? await launchChrome() : null;
after(() => browser?.close());

describe('la conexión del canal', { skip: browser ? false : 'falta compilar cocora-server, o Chrome' }, () => {
  let server;
  before(async () => {
    server = await startServer(['--eco'], { env: CHANNEL });
    // La primera conexión de un Chrome recién abierto tarda 1,1 s en preparar su WebRTC; las demás abren en 0,1 s
    const page = await openPage(browser, server.url);
    await openChannel(page);
    await page.close();
  });
  after(() => server?.stop());

  test('abre en una página http que no es local, y lleva mensajes de cualquier tamaño que usemos', TIMED, async () => {
    const page = await openPage(browser, server.url);
    const { secure, webTransport, openMs } = await openChannel(page);
    assert.equal(secure, false, 'la página debe ser como la de la LAN');
    assert.equal(webTransport, 'undefined');
    assert.ok(openMs !== null && openMs < 2000, `abrió en ${openMs} ms`);
    const same = await page.evaluate(async (sizes) => {
      const { channel } = globalThis.prueba;
      const results = [];
      for (const size of sizes) {
        const sent = Uint8Array.from({ length: size }, (_, i) => (i * 7 + size) & 255);
        const back = new Promise((resolve) => channel.addEventListener('message', (e) => resolve(new Uint8Array(e.data)), { once: true }));
        channel.send(sent);
        const got = await back;
        results.push(got.length === size && got.every((b, i) => b === sent[i]));
      }
      return results;
    }, [1, 100, 1500, 12_000]);
    assert.deepEqual(same, [true, true, true, true]);
    await page.close();
  });

  test('la basura no abre nada, no tumba el servidor ni le gasta memoria', TIMED, async () => {
    const page = await openPage(browser, server.url);
    const memory = await memoryMb(server.pid);
    const udp = dgram.createSocket('udp4');
    const port = Number(new URL(server.url).port);
    for (let i = 0; i < 10_000; i++) {
      const junk = Buffer.from({ length: 1 + ((i * 37) % 1200) }, () => (Math.random() * 256) | 0);
      if (i % 3 === 0) junk[0] = i % 4; // con el primer byte de un mensaje STUN
      await new Promise((resolve) => udp.send(junk, port, '127.0.0.1', resolve));
    }
    udp.close();
    const answered = await page.evaluate(async () => {
      const socket = globalThis.io({ transports: ['websocket'], forceNew: true });
      await new Promise((resolve) => socket.once('channel_ready', resolve));
      let answers = 0;
      socket.on('channel_answer', () => answers++);
      for (const offer of [null, 7, {}, { sdp: 5 }, { sdp: '' }, { sdp: 'v=0' }, { sdp: 'x'.repeat(20_000) }]) {
        socket.emit('channel_offer', offer);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      const alive = new Promise((resolve) => socket.once('eco', resolve));
      socket.emit('eco', 'sigo aquí');
      return { answers, alive: await alive };
    });
    assert.deepEqual(answered, { answers: 0, alive: 'sigo aquí' });
    assert.ok((await memoryMb(server.pid)) - memory < 5);
    await page.close();
  });

  test('una oferta nueva reemplaza al canal anterior', TIMED, async () => {
    const page = await openPage(browser, server.url);
    const first = await openChannel(page);
    assert.ok(first.openMs !== null);
    const closed = await page.evaluate(async () => {
      const { socket, channel } = globalThis.prueba;
      const gone = new Promise((resolve) => channel.addEventListener('close', () => resolve(true), { once: true }));
      await new Promise((resolve) => setTimeout(resolve, 1100)); // una oferta por segundo
      const peer = new globalThis.RTCPeerConnection();
      const other = peer.createDataChannel('estado', { ordered: false });
      const opened = new Promise((resolve) => other.addEventListener('open', () => resolve(true), { once: true }));
      socket.once('channel_answer', ({ sdp }) => peer.setRemoteDescription({ type: 'answer', sdp }));
      await peer.setLocalDescription();
      socket.emit('channel_offer', { sdp: peer.localDescription.sdp });
      const until = new Promise((resolve) => setTimeout(() => resolve(false), 4000));
      return [await Promise.race([opened, until]), await Promise.race([gone, until])];
    });
    assert.deepEqual(closed, [true, true]);
    await page.close();
  });
});

/**
 * Una partida de Resurgimiento en el pueblo con una persona por el canal y otra por el WebSocket.
 * @param {(ctx: { channel: ChannelSocket, players: any[], socket: any, worlds: Map<number, any>[] }) => Promise<void>} run
 *   worlds: lo que vio cada una en cada tick, ya decodificado
 * @param {any} [o] network: la red mala por la que pasa el canal; mode y config: los de la partida; lo demás, de ChannelSocket
 */
async function playByChannel(run, { env = {}, network = null, mode, config = {}, ...opts } = {}) {
  await withServer([], async ({ server, client }) => {
    const [a, b] = [await client(), await client()];
    const channel = new ChannelSocket(a, opts);
    const page = await openPage(browser, server.url);
    const port = new URL(server.url).port;
    const bad = network && await startBadUdp(Number(port), network);
    const route = bad ? (sdp) => sdp.replaceAll(new RegExp(`\\b${port}\\b`, 'g'), String(bad.port)) : undefined;
    await channel.open(page, route).catch((e) => { throw new Error(`${e.message} ${a.log.map((x) => x.ev)} ${server.output()}`); });
    const worlds = [channel, b].map((s) => {
      const seen = new Map();
      const decoder = new WorldTickDecoder();
      s.on('game_started', (d) => decoder.seedPlayers(d.players));
      s.on('world_tick', (msg) => {
        const world = decoder.decode(msg);
        seen.set(msg.n, decoder.needsKeyframe ? null : world);
      });
      return seen;
    });
    const players = await startAutoMatch([channel, b], { mapId: 'pueblo_atomico', mode, config });
    try {
      await run({ channel, players, socket: b, worlds });
    } finally {
      for (const p of players) p.stop();
      await page.close();
      bad?.close();
    }
    assert.doesNotMatch(server.output(), /error/i);
  }, { env: { ...CHANNEL, ...env } });
}

/** Solo los fotogramas clave van por el WebSocket: por el canal podrían no caber a tiempo. */
function assertByChannel(ticks) {
  assert.deepEqual(ticks.filter((t) => (t.by === 'ws') !== t.k), []);
}

/** Sin saltos: cada tick con el número que sigue. */
function assertNoGaps(ticks) {
  ticks.forEach((t, i) => i > 0 && assert.equal(t.n, ticks[i - 1].n + 1, `tras el ${ticks[i - 1].n} llegó el ${t.n}`));
}

describe('el estado del mundo por el canal', { skip: browser ? false : 'falta compilar cocora-server, o Chrome', concurrency: 4 }, () => {
  // (15 s de partida y dos repeticiones: con el equipo cargado no cabe en TIMED)
  test('da el mismo mundo que el WebSocket, y la grabación se repite igual', { timeout: 90_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cocora-canal-'));
    try {
      await playByChannel(async ({ channel, players, worlds }) => {
        await wait(10_000);
        const { ticks } = channel;
        assert.ok(ticks.length > 190, `llegaron ${ticks.length} ticks`);
        assertByChannel(ticks);
        assertNoGaps(ticks);
        const both = [...worlds[0].keys()].filter((n) => worlds[1].has(n));
        assert.ok(both.length > 190);
        for (const n of both) assert.deepEqual(worlds[0].get(n), worlds[1].get(n), `tick ${n}`);
        assert.ok(players[0].me.lastSeq > 300, `el servidor simuló hasta el paso ${players[0].me.lastSeq}`);
        await wait(5500); // el grabador vacía el archivo cada 5 s
      }, { env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
      const file = path.join(dir, (await readdir(dir))[0]);
      // Al servidor se lo cerró de golpe: `repetir` no lee una grabación sin su final
      await writeFile(file, gzipSync(gunzipSync(await readFile(file), { finishFlush: constants.Z_SYNC_FLUSH })));
      const exe = fileURLToPath(new URL(`../rust/target/release/repetir${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
      // Aparte: repetirla aquí congelaría a los clientes de las demás pruebas, y el servidor les soltaría el canal
      const run = promisify(execFile);
      const [node] = await Promise.all([run(process.execPath, [REPLAY, file]), run(exe, [file])]); // (terminan en 1 si difiere)
      assert.doesNotMatch(node.stdout, /con errores/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('uno de cada cinco paquetes perdido no se nota: ni un tick de menos ni un fotograma clave de más', TIMED, async () => {
    await playByChannel(async ({ channel, socket, worlds }) => {
      await wait(8000);
      assert.ok(channel.ticks.length > 150);
      assertByChannel(channel.ticks);
      assertNoGaps(channel.ticks);
      const keys = new Set(socket.all('world_tick').filter((m) => m.k).map((m) => m.n));
      const extra = channel.ticks.slice(1).filter((t) => t.k && !keys.has(t.n));
      assert.deepEqual(extra, []);
      assert.ok([...worlds[0].values()].every(Boolean), 'nunca le faltó una base');
    }, { loses: (n) => n % 5 === 4 });
  });

  // Debajo del canal va SCTP, que ante una pérdida frena a quien manda: aquí se pierden datagramas, no paquetes ya entregados
  test('con una red que pierde uno de cada diez datagramas, nadie espera más de 400 ms por un tick', TIMED, async () => {
    await playByChannel(async ({ channel }) => {
      await wait(10_000);
      const { ticks } = channel;
      assert.ok(ticks.length > 180, `llegaron ${ticks.length} ticks`);
      assertByChannel(ticks);
      const worst = Math.max(...ticks.slice(1).map((t, i) => t.at - ticks[i].at));
      assert.ok(worst < 400, `el más largo esperó ${Math.round(worst)} ms`);
    }, { network: { delayMs: 30, jitterMs: 10, lossPct: 10, random: createRNG(7) } });
  });

  for (const [what, flag] of [['el cliente deja de contestar', 'silent'], ['al cliente no le llega nada, aunque sus pasos sí salgan', 'deaf']]) {
    test(`si ${what}, nadie espera más de 0,7 s por un tick, y antes de 1,5 s todo va por el WebSocket`, TIMED, async () => {
      await playByChannel(async ({ channel }) => {
        await wait(3000);
        channel[flag] = true;
        const since = performance.now();
        await wait(3000);
        const after = channel.ticks.filter((t) => t.at > since);
        const waits = after.map((t, i) => t.at - (after[i - 1]?.at ?? since));
        assert.ok(Math.max(...waits) < 700, `esperó ${Math.round(Math.max(...waits))} ms por un tick`);
        const settled = after.filter((t) => t.at > since + 1500);
        assert.ok(settled.length > 25 && settled.every((t) => t.by === 'ws'));
        assertNoGaps(after.slice(after.findLastIndex((t) => t.k)));
      });
    });
  }

  test('si en esa red el canal no da abasto una y otra vez, se deja y no se vuelve a abrir', TIMED, async () => {
    await playByChannel(async ({ channel }) => {
      await wait(1500);
      for (let i = 0; i < 3; i++) { // nunca calla un segundo entero, pero a cada rato se le juntan más ticks de los que caben
        channel.deaf = true;
        await wait(600);
        channel.deaf = false;
        await wait(500);
      }
      const since = performance.now();
      let answered = false;
      channel.on('channel_answer', () => { answered = true; });
      channel.emit('channel_offer', { sdp: channel.pipe.offer });
      await wait(1500);
      const after = channel.ticks.filter((t) => t.at > since + 200);
      assert.ok(after.length > 20 && after.every((t) => t.by === 'ws'), 'sigue por el WebSocket');
      assertNoGaps(after);
      assert.equal(answered, false, 'y una oferta nueva no se contesta');
    });
  });

  test('si el canal se cierra, el siguiente tick llega por el WebSocket', TIMED, async () => {
    await playByChannel(async ({ channel }) => {
      await wait(2000);
      const since = performance.now(); // (antes de cerrar: el fotograma clave puede llegar mientras la página contesta)
      await channel.pipe.close();
      await wait(1500);
      const first = channel.ticks.find((t) => t.by === 'ws' && t.at > since);
      assert.ok(first?.k && first.at - since < 500, `volvió a los ${first?.at - since} ms`);
    });
  });

  test('un disparo corriendo da en el blanco aunque se pierda el paquete con sus pasos, y los pasos llegan en el siguiente', TIMED, async () => {
    await playByChannel(async ({ channel, players: [player, other] }) => {
      other.stop();
      player.stop();
      const hits = [];
      channel.on('player_damaged', (d) => d.attackerId === player.id && hits.push(d));
      await wait(1500);
      const dummy = Object.values(player.world.players).find((p) => p.name?.startsWith('Muñeco'));
      channel.emit('dev_teleport', { x: dummy.x + 6, z: dummy.z - 2 }); // (desde ahí nada lo tapa)
      channel.emit('player_switch_weapon', { weapon: 'assault_rifle' });
      await wait(1500);
      let seq = player.me.lastSeq;
      const score = [];
      for (const losing of [0, 2]) {
        hits.length = 0;
        for (let shot = 0; shot < 8; shot++) {
          for (let k = 0; k < 12; k++) { // va y viene de lado, 0,6 s por disparo
            const fires = k === 5;
            if (fires) channel.losing = losing;
            const steps = Array.from({ length: 3 }, () => ({ seq: ++seq, moveX: 0, moveZ: shot % 2 ? -1 : 1, yaw: 0, pitch: 0, buttons: 0 }));
            channel.emit('player_input', { yaw: 0, pitch: 0, steps });
            if (fires) {
              const { x, y, z } = player.me;
              const origin = { x, y: y + 1.64, z };
              const dir = { x: dummy.x - x, y: dummy.y + 1.1 - origin.y, z: dummy.z - z };
              channel.emit('player_shoot', { origin, dir, viewTime: player.world.t - 100, ads: true });
            }
            await wait(50);
          }
        }
        channel.send({ yaw: 0, pitch: 0, steps: channel.steps }); // el siguiente, que trae los pasos perdidos
        await wait(400);
        score.push(hits.length);
      }
      assert.deepEqual(score, [8, 8], 'sin pérdida y con pérdida');
      assert.equal(player.me.lastSeq, seq, 'ningún paso se queda por el camino');
    }, { mode: 'practice' });
  });

  test('un paquete viejo, repetido o de otra partida no mueve a nadie', TIMED, async () => {
    await playByChannel(async ({ channel, players }) => {
      await wait(2000);
      for (const p of players) p.stop();
      await wait(1000);
      const before = players[0].me.lastSeq;
      const steps = Array.from({ length: 12 }, (_, i) => ({ seq: before + 1 + i, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }));
      const { matchId, number } = channel;
      channel.matchId = matchId + 1; // (y sus confirmaciones tampoco cuentan)
      channel.send({ yaw: 0, pitch: 0, steps });
      channel.matchId = matchId;
      channel.number = number - 20;
      for (let i = 0; i < 5; i++) channel.send({ yaw: 0, pitch: 0, steps });
      channel.number = number + 100;
      await wait(500);
      assert.equal(players[0].me.lastSeq, before);
      channel.send({ yaw: 0, pitch: 0, steps });
      await wait(700);
      assert.equal(players[0].me.lastSeq, before + 12, `y uno bueno sí (vivo: ${players[0].me.alive}, último tick por ${channel.ticks.at(-1).by})`);
    }, { config: { fillBots: false } }); // (a quien se queda quieto lo matarían)
  });
});

describe('sin canal', { skip: browser ? false : 'falta compilar cocora-server, o Chrome' }, () => {
  for (const [why, env] of [['sin pedirlo', {}], ['detrás de un proxy', { ...CHANNEL, TRUST_PROXY: '1' }]]) {
    test(`${why} no se ofrece`, TIMED, async () => {
      const server = await startServer(['--eco'], { env });
      const page = await openPage(browser, server.url);
      try {
        const offered = await page.evaluate(async () => {
          const socket = globalThis.io({ transports: ['websocket'] });
          const ready = new Promise((resolve) => socket.once('channel_ready', () => resolve(true)));
          return Promise.race([ready, new Promise((resolve) => setTimeout(() => resolve(false), 800))]);
        });
        assert.equal(offered, false);
      } finally {
        await page.close();
        server.stop();
      }
    });
  }
});
