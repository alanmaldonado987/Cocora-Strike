// test/rustServidorPartidas.test.js
// Cuatro personas automáticas juegan un minuto con bots contra el servidor de Rust, que graba, y Node repite la grabación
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
import { startAutoMatch } from './helpers/jugadorAutomatico.mjs';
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

describe('partidas por la red en el servidor de Rust, repetidas en Node', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 2 }, () => {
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
  }
});
