// El servidor de Rust con la sala de verdad y el cliente de Socket.IO de hoy: entrar, volver tras un corte, fichas de un
// solo uso, tope de jugadores y mensajes solo para quien entró (los casos de test/connections.test.js; el del final que se
// repite a quien vuelve está en el guion «relevo» de test/salaRust.test.js: un Resurgimiento dura minutos). Fase 2e de
// docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p cocora-server --manifest-path rust/Cargo.toml) se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { WorldTickDecoder } from '../shared/snapshotCodec.js';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { join, people, wait, withServer } from './helpers/servidorRust.mjs';

const RESURGENCE = { resurgence: true };

describe('la sala de Rust con su red', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 4 }, () => {
  test('al conectarse llegan la red y la sala, y al entrar su id, su ficha y la sala con él de anfitrión', async () => {
    await withServer([], async ({ server, client, health }) => {
      const s = await client();
      if (!s.log.some((e) => e.ev === 'lobby_state')) await s.next('lobby_state');
      assert.deepEqual(s.log.map((e) => e.ev), ['network_info', 'lobby_state']);
      const [info] = s.all('network_info');
      assert.equal(info.port, Number(new URL(server.url).port));
      assert.deepEqual(info.lanUrls, [], 'solo escucha en este equipo');
      assert.equal(info.publicUrl, null);
      const state = s.next('lobby_state');
      const joined = await join(s, '  Ana  ');
      assert.equal(joined.selfId, s.id);
      assert.equal(joined.phase, 'lobby');
      assert.match(joined.resumeToken, /^[\w-]{32}$/);
      const { hostId, players } = await state;
      assert.equal(hostId, s.id);
      assert.deepEqual(players.filter((p) => !p.isBot).map((p) => p.name), ['Ana']);
      // Apodo nuevo: el mismo jugador
      const again = await join(s, 'Anita');
      assert.equal(again.selfId, s.id);
      await wait(30);
      assert.deepEqual(people(s).map((p) => p.name), ['Anita']);
      assert.equal((await health()).phase, 'lobby');
    });
  });

  test('corte de red en partida: quien vuelve con su ficha sigue siendo el mismo jugador', async () => {
    await withServer([], async ({ client, drop }) => {
      const host = await client();
      await join(host, 'Anfitrión');
      const s = await client();
      const { selfId, resumeToken } = await join(s, 'Ana');
      const started = s.next('game_started');
      host.emit('start_game', RESURGENCE);
      const { matchId } = await started;
      await s.next('world_tick');
      await drop(s);

      const back = await client();
      assert.notEqual(back.id, selfId, 'otro socket');
      const resumed = back.next('resumed');
      const joined = await join(back, 'Ana', resumeToken);
      const data = await resumed;
      assert.equal(joined.selfId, selfId);
      assert.equal(joined.resumed, true);
      assert.notEqual(joined.resumeToken, resumeToken, 'ficha nueva para la próxima');
      assert.equal(data.matchId, matchId);
      assert.equal(data.alive, true);
      assert.equal(people(back).length, 2, 'sin cuerpo fantasma ni espectador');
      // Lo suyo y un fotograma completo solo para él
      const dec = new WorldTickDecoder();
      dec.setSelf(selfId, back.all('self_state')[0]);
      if (back.all('world_tick').length === 0) await back.next('world_tick');
      const snap = dec.decode(back.all('world_tick')[0]);
      assert.equal(dec.needsKeyframe, false);
      assert.equal(snap.players[selfId].name, 'Ana');
      // Los mensajes de su jugador salen del socket nuevo
      const yaw = 1.5;
      back.emit('player_input', { yaw, pitch: 0 });
      const seen = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('nadie lo vio girar')), 4000);
        back.on('world_tick', (msg) => {
          const p = dec.decode(msg)?.players[selfId];
          if (p && Math.abs(p.yaw - yaw) < 0.01) {
            clearTimeout(timer);
            resolve(p);
          }
        });
      });
      assert.ok(seen);
    });
  });

  test('ficha gastada, robada a medias o inventada: entra como uno nuevo', async () => {
    await withServer([], async ({ client, drop }) => {
      const s = await client();
      const { selfId, resumeToken } = await join(s, 'Ana');
      const other = await client();
      for (const bad of ['x'.repeat(32), resumeToken.slice(0, 31), { token: 1 }]) {
        const r = await join(other, 'Intruso', bad);
        assert.notEqual(r.selfId, selfId);
        assert.ok(!r.resumed);
      }
      await drop(s);
      const a = await client();
      assert.equal((await join(a, 'Ana', resumeToken)).selfId, selfId);
      const moved = a.next('lobby_state');
      a.emit('set_team', { team: 'A' }); // su primer mensaje de jugador: la ficha nueva le llegó
      await moved;
      const b = await client();
      const r = await join(b, 'Ana', resumeToken);
      assert.notEqual(r.selfId, selfId, 'confirmada la nueva, la vieja no vale');
      assert.ok(people(b).some((p) => p.id === selfId));
      assert.ok(a.connected);
    });
  });

  test('la respuesta al volver se pierde con otro corte: la misma ficha vale otra vez, y nunca hay dos sockets en un cuerpo', async () => {
    await withServer([], async ({ client, drop }) => {
      const s = await client();
      const { selfId, resumeToken } = await join(s, 'Ana');
      await drop(s);
      const a = await client();
      const { resumeToken: lost } = await join(a, 'Ana', resumeToken); // el cliente no llegó a saberlo
      const b = await client();
      const closed = a.closed();
      const back = await join(b, 'Ana', resumeToken);
      assert.equal(back.selfId, selfId, 'sigue siendo el mismo jugador');
      await closed;
      assert.deepEqual(a.all('kicked').map((d) => d.reason), ['replaced'], 'el anterior se cierra');
      await wait(30);
      assert.equal(people(b).length, 1);
      const c = await client();
      assert.notEqual((await join(c, 'Otra', lost)).selfId, selfId, 'la ficha que no llegó a nadie ya no vale');
      await drop(b);
      const d = await client();
      assert.equal((await join(d, 'Ana', back.resumeToken)).selfId, selfId, 'la última sí');
    });
  });

  test('la ficha anterior deja de valer al pasar el plazo aunque nadie confirme la nueva', async () => {
    await withServer(['--relevo-ficha', '80'], async ({ client, drop }) => {
      const s = await client();
      const { selfId, resumeToken } = await join(s, 'Ana');
      await drop(s);
      const a = await client();
      const { resumeToken: fresh } = await join(a, 'Ana', resumeToken);
      await wait(150);
      const b = await client();
      assert.notEqual((await join(b, 'Ana', resumeToken)).selfId, selfId);
      assert.ok(a.connected, 'quien la tiene ahora sigue jugando');
      await drop(a);
      const c = await client();
      assert.equal((await join(c, 'Ana', fresh)).selfId, selfId);
    });
  });

  test('el servidor aún no notó el corte: el socket nuevo toma el jugador y el viejo se cierra', async () => {
    await withServer([], async ({ client }) => {
      const s = await client();
      const { selfId, resumeToken } = await join(s, 'Ana');
      const closed = s.closed();
      const b = await client();
      assert.equal((await join(b, 'Ana', resumeToken)).selfId, selfId);
      await closed;
      assert.deepEqual(s.all('kicked').map((d) => d.reason), ['replaced']);
      await wait(50);
      assert.deepEqual(people(b).map((p) => p.id), [selfId], 'cerrar el viejo no saca al jugador');
      assert.equal(b.all('lobby_state').at(-1).hostId, selfId);
    });
  });

  test('sin volver a tiempo, el jugador sale; y cerrar la página a propósito lo saca ya', async () => {
    await withServer(['--gracia', '150', '--gracia-sala', '150'], async ({ client, drop }) => {
      const host = await client();
      await join(host, 'Anfitrión');
      const s = await client();
      const { selfId, resumeToken } = await join(s, 'Ana');
      await drop(s);
      await wait(300);
      assert.ok(!people(host).some((p) => p.id === selfId));
      const late = await client();
      assert.notEqual((await join(late, 'Ana', resumeToken)).selfId, selfId);
      late.disconnect();
      await wait(80);
      assert.equal(people(host).length, 1);
    });
  });

  test('el anfitrión que pierde la red en la sala deja el mando a otro conectado, y su puesto lo espera', async () => {
    await withServer([], async ({ client, drop }) => {
      const host = await client();
      const h = await join(host, 'Anfitrión');
      const c = await client();
      const cj = await join(c, 'Caro');
      await drop(host);
      assert.equal(c.all('lobby_state').at(-1).hostId, cj.selfId);
      assert.ok(people(c).some((p) => p.id === h.selfId));
    });
  });

  test('quien volvió a tiempo ya no tiene plazo: no sale cuando vence el de su corte', async () => {
    await withServer(['--gracia-sala', '1500'], async ({ client, drop }) => {
      const host = await client();
      await join(host, 'Anfitrión');
      const s = await client();
      const { selfId, resumeToken } = await join(s, 'Ana');
      await drop(s);
      await join(await client(), 'Ana', resumeToken);
      await wait(1800);
      assert.ok(people(host).some((p) => p.id === selfId));
    });
  });

  test('quien no entró en la sala no recibe la partida, y una conexión nueva no repite la sala a todos', async () => {
    await withServer([], async ({ client }) => {
      const s = await client();
      await join(s, 'Ana');
      await wait(60);
      s.log.length = 0;
      const watcher = await client();
      await wait(60);
      assert.equal(s.all('lobby_state').length, 0);
      assert.equal(watcher.all('lobby_state').length, 1, 'a quien se conecta, sí');
      watcher.emit('start_game', RESURGENCE);
      watcher.emit('player_input', { yaw: 1, pitch: 0 });
      s.emit('start_game', RESURGENCE);
      await s.next('world_tick');
      await s.next('world_tick');
      assert.deepEqual(watcher.log.filter((e) => e.ev !== 'lobby_state' && e.ev !== 'network_info'), []);
    });
  });

  test('tope de jugadores: el que sobra recibe «sala llena» y no entra; con muchas conexiones de más, ni conecta', async () => {
    await withServer(['--personas', '2'], async ({ client }) => {
      const [ana] = [await client(), await client()];
      await join(ana, 'Ana');
      await join(await client(), 'Beto');
      const c = await client();
      const kicked = c.next('kicked');
      const closed = c.closed();
      c.emit('join_lobby', { name: 'Caro' });
      assert.deepEqual(await kicked, { reason: 'full', max: 2 });
      await closed;
      assert.equal(people(ana).length, 2);
      // El motivo llega siempre antes del cierre, aunque se eche a muchos a la vez
      for (let round = 0; round < 20; round++) {
        const extra = await Promise.all(Array.from({ length: 12 }, () => client()));
        const gone = extra.map((s) => s.closed());
        for (const s of extra) s.emit('join_lobby', { name: 'De más' });
        await Promise.all(gone);
        assert.deepEqual(extra.map((s) => s.all('kicked').length), extra.map(() => 1), `ronda ${round}`);
        await wait(20); // el servidor termina de soltarlas
      }
      for (let open = 3; open < 2 + 16; open++) await client();
      await assert.rejects(client(), /lleno/);
    }, { env: { TOKIO_WORKER_THREADS: '1' } }); // con un solo hilo de red, el cierre le gana al motivo si no se espera
  });

  test('expulsar y pasar el mando: solo el anfitrión', async () => {
    await withServer([], async ({ client }) => {
      const [host, s] = [await client(), await client()];
      const h = await join(host, 'Ana');
      const b = await join(s, 'Beto');
      s.emit('kick_player', { targetId: h.selfId });
      s.emit('transfer_host', { targetId: b.selfId });
      host.emit('kick_player', { targetId: h.selfId }); // a sí mismo no
      await wait(80);
      assert.ok(host.connected);
      assert.equal(people(host).length, 2);
      const handed = s.next('lobby_state', (d) => d.hostId === b.selfId);
      host.emit('transfer_host', { targetId: b.selfId });
      await handed;
      const closed = host.closed();
      s.emit('kick_player', { targetId: h.selfId });
      await closed;
      assert.deepEqual(host.all('kicked'), [{ by: 'Beto' }]);
      await wait(60);
      assert.deepEqual(people(s).map((p) => p.id), [b.selfId]);
    });
  });

  test('un Battle Royale empieza en un escenario, el pedido o el elegido en la sala, con los bots pedidos', async () => {
    for (const [chosen, options] of [[null, { mapId: 'carguero', botCount: 3 }], [{ mapId: 'carguero', botCount: 3 }, {}]]) {
      await withServer([], async ({ client }) => {
        const host = await client();
        await join(host, 'Ana');
        if (chosen) {
          const state = host.next('lobby_state', (d) => d.nextMapId === 'carguero');
          host.emit('configure_bots', chosen);
          await state;
        }
        const started = host.next('game_started');
        host.emit('start_game', options);
        const { mapId, players } = await started;
        assert.equal(mapId, 'carguero');
        assert.equal(Object.keys(players).length, 4);
        await host.next('world_tick');
      });
    }
  });

  test('en Equipos, un abatido solo puede arrastrarse y mirar: lo demás no llega a la sala', async () => {
    await withServer([], async ({ client }) => {
      const [a, b, c] = [await client(), await client(), await client()];
      const [ana, beto] = [await join(a, 'Ana'), await join(b, 'Beto')];
      await join(c, 'Caro');
      a.emit('set_team', { team: 'A' });
      b.emit('set_team', { team: 'A' });
      c.emit('set_team', { team: 'B' });
      const config = { preset: 'custom', teamSize: 2, fillBots: false, friendlyFire: true, revive: true, weapons: 'all', planeDrop: false };
      a.emit('set_team_config', { config });
      await a.next('lobby_state', (d) => d.teamConfig.friendlyFire === true);
      const started = a.next('game_started');
      a.emit('start_game', { teams: true, mapId: 'carguero' });
      const { players } = await started;
      const [from, to] = [players[ana.selfId], players[beto.selfId]];
      const origin = { x: from.x, y: from.y + 1.64, z: from.z };
      const dir = { x: to.x - origin.x, y: to.y + 1.1 - origin.y, z: to.z - origin.z };
      const downed = b.next('team_downed');
      const shooting = setInterval(() => a.emit('player_shoot', { origin, dir }), 100);
      const { victimId } = await downed.finally(() => clearInterval(shooting));
      assert.equal(victimId, beto.selfId);
      const dec = new WorldTickDecoder();
      const watcher = await client();
      await join(watcher, 'Dani');
      let seen;
      const turned = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('nadie lo vio girar')), 4000);
        watcher.on('world_tick', (msg) => {
          seen = dec.decode(msg)?.players[beto.selfId] ?? seen;
          if (seen && Math.abs(seen.yaw - 2.5) < 0.01) {
            clearTimeout(timer);
            resolve(seen);
          }
        });
      });
      watcher.emit('world_resync');
      b.emit('player_switch_weapon', { weapon: 'assault_rifle' });
      b.emit('player_input', { yaw: 2.5, pitch: 0 }); // girarse sí, y llega después
      const p = await turned;
      assert.ok(p.downed > 0);
      assert.equal(p.equipped, 'fists', 'tendido no saca un arma');
    });
  });

  test('el campo de pruebas lo abre quien es anfitrión y está a solas, y solo esa persona usa su consola', async () => {
    await withServer([], async ({ client, health }) => {
      const [host, s] = [await client(), await client()];
      const command = async (socket, cmd, ...args) => {
        const reply = socket.next('test_field_reply');
        socket.emit('test_field_cmd', { cmd, args });
        return reply;
      };
      await join(host, 'Ana');
      await join(s, 'Beto');
      host.emit('start_game', { testField: true });
      await wait(550); // hasta dos por segundo
      assert.equal((await health()).phase, 'lobby', 'con dos personas no se abre');
      assert.deepEqual(await command(host, 'dios'), { text: 'No estás en el campo de pruebas.', ok: false });
      const alone = host.next('lobby_state', (d) => d.players.filter((p) => !p.isBot).length === 1);
      s.disconnect();
      await alone;
      const started = host.next('game_started');
      host.emit('start_game', { testField: true });
      const { testField, practice, plane, mapId } = await started;
      assert.deepEqual([testField, practice, plane, mapId], [true, true, null, 'cocora']);
      assert.deepEqual(await command(host, 'tp', 'arena'), { text: 'Piso 3 · Arena de bots y fauna.', ok: true });
      const watcher = await client();
      await join(watcher, 'Caro');
      assert.equal((await command(watcher, 'dios')).ok, false, 'quien mira no manda');
      const back = host.next('returned_to_lobby');
      host.emit('player_forfeit');
      await back;
    });
  });

  test('el latido contesta, un mensaje mal formado o de más no hace nada y la conexión sigue', async () => {
    await withServer([], async ({ client }) => {
      const s = await client();
      await join(s, 'Ana');
      await s.timeout(5000).emitWithAck('alive');
      s.emit('alive'); // sin respuesta que dar
      for (let i = 0; i < 40; i++) s.emit('lobby_chat', { text: `hola ${i}` });
      await wait(100);
      const texts = s.all('lobby_chat_message').map((m) => m.text);
      assert.ok(texts.length > 0 && texts.length < 40, `${texts.length} de 40: el límite por segundo`);
      assert.deepEqual(texts, texts.map((_, i) => `hola ${i}`), 'en orden');
      for (const bad of [null, 7, 'x', [], {}, { mapId: { a: 1 } }]) s.emit('set_loadout', bad);
      s.emit('set_loadout');
      s.emit('no_existe', { a: 1 });
      s.emit('perf_report', { a: 1 });
      await s.timeout(5000).emitWithAck('alive');
    });
  });
});
