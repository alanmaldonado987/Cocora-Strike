// test/rustServidorPartidas.test.js
// Cuatro personas automáticas juegan con bots un minuto de Resurgimiento y uno de Battle Royale contra el servidor de Rust, que graba, y Node repite la grabación
// sin una sola diferencia: lo que llegó por la red de verdad, en el orden en que se atendió. Una de las cuatro pierde la red
// y vuelve. Fase 2e de docs/MIGRACION_RUST.md. Sin el binario (cargo build --release -p cocora-server --manifest-path
// rust/Cargo.toml) se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { replayRecording } from '../tools/replay/replayMatch.mjs';
import { startAutoMatch, startMode } from './helpers/jugadorAutomatico.mjs';
import { join, wait, withServer } from './helpers/servidorRust.mjs';

const PLAY_MS = 60_000;
/** El grabador vacía el archivo cada 5 s, y al servidor se lo cierra de golpe. */
const FLUSH_MS = 5500;
const TICK_MS = 50;
/**
 * Con más de 4 ticks de atraso (`MAX_SEGUIDOS`, ritmo.rs) el servidor se salta tiempo de partida. A solas ninguno pasa de 50 ms
 * (tools/rust/medirServidor.mjs), pero aquí el equipo corre además las otras pruebas.
 */
const MAX_TICK_MS = 4 * TICK_MS;

/** Node repite la única grabación de `dir` sin una sola diferencia. */
async function sameInNode(dir) {
  const [file] = await readdir(dir);
  const r = await replayRecording(path.join(dir, file));
  assert.equal(r.firstDivergence, null);
  assert.equal(r.inputErrors + r.tickErrors, 0);
}

describe('partidas por la red en el servidor de Rust, repetidas en Node', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 4 }, () => {
  for (const mapId of ['pueblo_atomico', 'carguero']) {
    test(mapId, async () => {
      const dir = await mkdtemp(path.join(tmpdir(), 'cocora-red-'));
      try {
        const seen = {};
        const events = ['shot_fired', 'player_damaged', 'player_eliminated', 'loot_picked'];
        await withServer([], async ({ server, client, drop, health }) => {
          const sockets = [await client(), await client(), await client(), await client()];
          const players = await startAutoMatch(sockets, { mapId });
          try {
            await wait(500);
            // Armar el mapa y la partida no puede atrasar el tick que sigue
            seen.start = (await health('?perf')).perf.tick;
            await wait(PLAY_MS / 2);
            // Se corta la cuarta y vuelve con su ficha
            const cut = players[3];
            await drop(sockets[3]);
            const back = await client();
            cut.use(back);
            assert.equal((await join(back, 'h4', cut.token)).selfId, cut.id);
            await wait(PLAY_MS / 2);
          } finally {
            for (const p of players) p.stop();
          }
          seen.ticks = players.map((p) => p.ticks);
          for (const ev of events) seen[ev] = sockets[0].all(ev).length;
          seen.perf = (await health('?perf')).perf.tick;
          await wait(FLUSH_MS);
          assert.doesNotMatch(server.output(), /error/i);
        }, { env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
        for (const n of seen.ticks) assert.ok(n > (PLAY_MS / TICK_MS) * 0.95, `recibió ${n} ticks`);
        for (const ev of events) assert.ok(seen[ev] > 0, `nadie vio ${ev}`);
        for (const { tickMs, lateMs } of [seen.start, seen.perf]) {
          assert.ok(tickMs.max < MAX_TICK_MS, `el tick más largo: ${tickMs.max} ms`);
          assert.ok(lateMs.max < MAX_TICK_MS, `el tick más atrasado: ${lateMs.max} ms`);
        }

        const [file] = await readdir(dir);
        const r = await replayRecording(path.join(dir, file));
        assert.equal(r.firstDivergence, null);
        assert.equal(r.inputErrors, 0);
        assert.equal(r.tickErrors, 0);
        assert.ok(r.ticks > PLAY_MS / TICK_MS, `la grabación tiene ${r.ticks} ticks`);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });

    test(`${mapId}, Battle Royale con ocho bots y drones`, async () => {
      const dir = await mkdtemp(path.join(tmpdir(), 'cocora-red-'));
      try {
        const seen = {};
        await withServer([], async ({ server, client }) => {
          const sockets = [await client(), await client(), await client(), await client()];
          const over = new Promise((resolve) => sockets[0].once('game_over', resolve));
          const players = await startAutoMatch(sockets, { mapId, royale: { botCount: 8, botDifficulty: 'easy' } });
          await Promise.race([wait(PLAY_MS), over]);
          for (const p of players) p.stop();
          for (const ev of ['player_eliminated', 'drone_items', 'drone_fired']) seen[ev] = sockets.reduce((n, s) => n + s.all(ev).length, 0);
          await wait(FLUSH_MS);
          assert.doesNotMatch(server.output(), /error/i);
        }, { env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
        for (const [ev, n] of Object.entries(seen)) assert.ok(n > 0, `nadie vio ${ev}`);
        await sameInNode(dir);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }

  for (const [mapId, nombre] of [['cocora', 'el Valle'], ['malecon_rio', 'el Gran Malecón']]) test(`${nombre} con ocho bots: del avión al suelo, con el mapa armado de antes`, { timeout: 180_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cocora-red-'));
    try {
      const seen = {};
      await withServer([], async ({ server, client, health }) => {
        const sockets = [await client(), await client(), await client(), await client()];
        if (mapId !== 'cocora') {
          await join(sockets[0], 'h1');
          sockets[0].emit('configure_bots', { mapId });
        }
        await wait(2000); // el mapa de la sala se arma apenas abre o apenas se elige
        const over = new Promise((resolve) => sockets[0].once('game_over', resolve));
        const players = await startAutoMatch(sockets, { mapId, royale: { botCount: 8, botDifficulty: 'normal' } });
        await wait(500);
        seen.start = (await health('?perf')).perf.tick;
        await Promise.race([wait(PLAY_MS), over]);
        for (const p of players) p.stop();
        for (const ev of ['player_eliminated', 'loot_picked', 'shot_fired']) seen[ev] = sockets[0].all(ev).length;
        await wait(FLUSH_MS);
        assert.doesNotMatch(server.output(), /error/i);
      }, { env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
      const { tickMs } = seen.start;
      assert.ok(tickMs.max < MAX_TICK_MS, `el tick más largo al empezar: ${tickMs.max} ms`);
      for (const ev of ['player_eliminated', 'loot_picked', 'shot_fired']) assert.ok(seen[ev] > 0, `nadie vio ${ev}`);
      await sameInNode(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  /** Los otros tres modos, cada uno en un mapa grande y en uno pequeño si se juega en los dos, y lo que debe verse en cada uno. */
  const MODOS = [
    ['teams', 'malecon_rio', { zone: 'small', roundTimeSec: 60, revive: true }, ['player_damaged', 'team_downed']],
    ['teams', 'carguero', { roundTimeSec: 60 }, ['player_damaged', 'player_eliminated', 'team_round_over']],
    ['gunGame', 'pueblo_atomico', {}, ['player_eliminated', 'gun_game_level']],
    ['practice', 'cocora', {}, ['shot_fired']]
  ];
  for (const [mode, mapId, config, events] of MODOS) test(`${mode} (${mapId})`, { timeout: 180_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cocora-red-'));
    try {
      const seen = {};
      await withServer([], async ({ server, client }) => {
        const sockets = [await client(), await client(), await client(), await client()];
        const players = await startAutoMatch(sockets, { mapId, mode, config });
        await wait(PLAY_MS + 10_000); // la ronda más corta de Equipos dura un minuto
        for (const p of players) p.stop();
        for (const ev of events) seen[ev] = sockets.reduce((n, s) => n + s.all(ev).length, 0);
        await wait(FLUSH_MS);
        assert.doesNotMatch(server.output(), /error/i);
      }, { env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
      for (const ev of events) assert.ok(seen[ev] > 0, `nadie vio ${ev}`);
      await sameInNode(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('el campo de pruebas: una persona pelea con bots, cae, reaparece y lo rehace', { timeout: 180_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cocora-red-'));
    try {
      const seen = {};
      await withServer([], async ({ server, client }) => {
        const host = await client();
        const players = await startAutoMatch([host], { mapId: 'cocora', mode: 'testField' });
        const type = (line) => {
          const [cmd, ...args] = line.split(' ');
          host.emit('test_field_cmd', { cmd, args });
        };
        for (const floor of ['arena', 'barrio', 'pista']) {
          for (const line of ['reiniciar', `tp ${floor}`, 'dificultad dificil', 'bot 6', 'animal jaguar', 'vehiculo hummer', 'airdrop', 'tormenta on']) {
            type(line);
            await wait(150);
          }
          await wait(PLAY_MS / 3);
        }
        for (const p of players) p.stop();
        seen.bad = host.all('test_field_reply').filter((r) => !r.ok);
        for (const ev of ['test_field_respawn', 'player_damaged', 'shot_fired', 'airdrop_inbound']) seen[ev] = host.all(ev).length;
        await wait(FLUSH_MS);
        assert.doesNotMatch(server.output(), /error/i);
      }, { env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
      const { bad, ...events } = seen;
      assert.ok(bad.every((r) => r.text.startsWith('Estás caído')), JSON.stringify(bad));
      for (const [ev, n] of Object.entries(events)) assert.ok(n > 0, `nadie vio ${ev}`);
      await sameInNode(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('un modo tras otro en la misma sala, volviendo a la sala entre uno y otro', { timeout: 180_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cocora-red-'));
    try {
      const bySeq = [['teams', 'pueblo_atomico'], ['practice', 'carguero'], ['gunGame', 'carguero'], ['royale', 'cocora'], ['resurgence', 'pueblo_atomico'], ['teams', 'cocora']];
      await withServer([], async ({ server, client }) => {
        const sockets = [await client(), await client(), await client(), await client()];
        const [first, ...rest] = bySeq;
        const players = await startAutoMatch(sockets, { mode: first[0], mapId: first[1] });
        await wait(8000);
        for (const [mode, mapId] of rest) {
          const back = sockets[0].next('returned_to_lobby');
          sockets[0].emit('reset_lobby');
          await back;
          await startMode(sockets, { mode, mapId });
          await wait(8000);
        }
        for (const p of players) p.stop();
        // En Equipos cada ronda avisa otra vez que empieza
        const played = sockets[1].all('game_started').map((g) => `${g.practice ? 'practice' : (g.teams ? g.teams.kind ?? 'teams' : 'royale')} ${g.mapId}`);
        assert.deepEqual(played.filter((name, i) => name !== played[i - 1]), bySeq.map(([mode, mapId]) => `${mode === 'gunGame' ? 'gungame' : mode} ${mapId}`));
        await wait(FLUSH_MS);
        assert.doesNotMatch(server.output(), /error/i);
      }, { env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
      for (const file of await readdir(dir)) {
        const r = await replayRecording(path.join(dir, file));
        assert.equal(r.firstDivergence, null, file);
        assert.equal(r.inputErrors + r.tickErrors, 0);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('el mapa que se armó de antes solo se juega si es el elegido, y sin él la partida empieza igual', { timeout: 180_000 }, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cocora-red-'));
    try {
      await withServer([], async ({ server, client }) => {
        const host = await client();
        await join(host, 'Ana');
        const play = async (mapId, thinking) => {
          host.emit('configure_bots', { mapId });
          await wait(thinking);
          const started = host.next('game_started');
          host.emit('start_game', { mapId, botCount: 8 });
          assert.equal((await started).mapId, mapId);
          host.emit('map_ready');
          await host.next('world_tick');
          await wait(1000);
          const lobby = host.next('returned_to_lobby');
          host.emit('reset_lobby');
          await lobby;
          await wait(600); // hasta dos por segundo
        };
        await play('cocora', 1500);
        await play('carguero', 0); // el Valle siguiente ya se estaba armando
        await play('cocora', 0); // nada listo
        await play('cocora', 1500);
        await wait(FLUSH_MS);
        assert.doesNotMatch(server.output(), /error/i);
      }, { env: { COCORA_GRABAR: '1', COCORA_GRABAR_DIR: dir } });
      await sameInNode(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
