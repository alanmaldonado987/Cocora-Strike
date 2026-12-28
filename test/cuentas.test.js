// Cuentas de los jugadores con el servidor de Rust y conexiones de verdad. La base de datos sola se prueba en
// rust/cocora-server/src/cuentas.rs, y lo que se limpia de cada mensaje, en limpieza.rs. Sin el binario se salta.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { serverBinary } from '../tools/rust/pruebaSocket.mjs';
import { wait, withServer } from './helpers/servidorRust.mjs';

const TOKEN_A = 'A'.repeat(32);
const TOKEN_B = 'B'.repeat(32);
/** Los mensajes de la cuenta admiten uno por segundo. */
const NEXT_ALLOWED_MS = 1100;

/** Un servidor con su base de datos en una carpeta aparte. `run` recibe también cómo reiniciarlo con la misma base. */
async function withAccounts(run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cocora-cuentas-'));
  const start = (play) => withServer([], play, { env: { ACCOUNTS: '1', DATA_DIR: dir } });
  try {
    await run(start);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

/** Entra a la sala con su código y devuelve [lobby_joined, account]. */
function join(s, name, account) {
  const got = Promise.all([s.next('lobby_joined'), s.next('account')]);
  s.emit('join_lobby', { name, account });
  return got;
}

/** Manda y espera la respuesta. */
function ask(s, ev, data, answer = 'account') {
  const got = s.next(answer);
  s.emit(ev, data);
  return got;
}

describe('cuentas', { skip: serverBinary() ? false : 'falta compilar cocora-server', concurrency: 4 }, () => {
  test('entrar con código: pide la migración una vez y después manda el servidor, también tras reiniciarlo', async () => {
    await withAccounts(async (start) => {
      const stats = { games: 30, wins: 4, kills: 77 };
      await start(async ({ client }) => {
        const a = await client();
        const [, first] = await join(a, 'Luis', TOKEN_A);
        assert.equal(first.needsImport, true);
        const imported = await ask(a, 'account_import', { stats, novedades: 1 });
        assert.equal(imported.needsImport, false);
        assert.deepEqual(imported.data.stats, stats);

        // Un segundo intento (o un cliente tramposo) no cambia nada
        await wait(NEXT_ALLOWED_MS);
        const again = await ask(a, 'account_import', { stats: { games: 9000, wins: 9000, kills: 9000 } });
        assert.deepEqual(again.data.stats, stats);

        a.emit('account_news_seen', { id: 3 });
        a.emit('set_loadout', { character: 'novia' });
        a.emit('set_weapon_skins', { skins: {} });
        await wait(150);
      });
      await start(async ({ client }) => {
        const [, back] = await join(await client(), 'Luis', TOKEN_A);
        assert.equal(back.needsImport, false);
        assert.deepEqual(back.data.stats, stats);
        assert.equal(back.data.novedades, 3);
        assert.equal(back.data.nombre, 'Luis');
        assert.equal(back.data.loadout.character, 'novia');
        assert.equal(typeof back.data.skins.fists, 'string', 'las apariencias elegidas');
      });
    });
  });

  test('al terminar la partida el servidor suma a cada cuenta y le manda el total', async () => {
    await withAccounts((start) => start(async ({ client }) => {
      const a = await client();
      const b = await client();
      await join(a, 'Ana', TOKEN_A);
      await join(b, 'Beto', TOKEN_B);
      const started = Promise.all([a.next('game_started'), b.next('game_started')]);
      a.emit('start_game', { autoFillBots: false, botCount: 0, mapId: 'carguero' });
      await started;
      const totals = Promise.all([a.next('account'), b.next('account')]);
      b.emit('player_forfeit');
      const [forA, forB] = await totals;
      assert.deepEqual(forA.data.stats, { games: 1, wins: 1, kills: 0 });
      assert.deepEqual(forB.data.stats, { games: 1, wins: 0, kills: 0 });
    }));
  });

  test('sin código de cuenta se entra igual, sin cuenta', async () => {
    await withAccounts((start) => start(async ({ client }) => {
      const s = await client();
      await ask(s, 'join_lobby', { name: 'Invitado' }, 'lobby_joined');
      s.emit('account_recovery_new');
      await wait(200);
      assert.deepEqual([...s.all('account'), ...s.all('account_recovery')], []);
    }));
  });

  test('tras un corte de red sigue con su cuenta', async () => {
    await withAccounts((start) => start(async ({ client, drop }) => {
      const a = await client();
      const [{ resumeToken }] = await join(a, 'Ana', TOKEN_A);
      await drop(a);
      const back = await client();
      const joined = back.next('lobby_joined');
      back.emit('join_lobby', { name: 'Ana', resume: resumeToken, account: TOKEN_A });
      await joined;
      const { code } = await ask(back, 'account_recovery_new', undefined, 'account_recovery');
      assert.match(code, /^([A-HJKMNP-TV-Z2-9]{4}-){3}[A-HJKMNP-TV-Z2-9]{4}$/);
    }));
  });

  test('recuperar desde otro navegador: recibe los datos de la cuenta y al volver a entrar sigue en ella', async () => {
    await withAccounts((start) => start(async ({ client }) => {
      const stats = { games: 30, wins: 4, kills: 77 };
      const a = await client();
      await join(a, 'Luis', TOKEN_A);
      await ask(a, 'account_import', { stats, novedades: 2 });
      const { code } = await ask(a, 'account_recovery_new', undefined, 'account_recovery');

      const b = await client();
      await join(b, 'Nuevo', TOKEN_B);
      assert.deepEqual(await ask(b, 'account_recover', { code: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ' }, 'account_recovery'), { error: 'invalid' });
      await wait(NEXT_ALLOWED_MS);
      const got = await ask(b, 'account_recover', { code });
      assert.equal(got.recovered, true);
      assert.equal(got.needsImport, false);
      assert.equal(got.data.nombre, 'Luis');
      assert.deepEqual(got.data.stats, stats);

      // El navegador nuevo recarga y entra con su propio código de cuenta: llega a la recuperada
      b.disconnect();
      const [, back] = await join(await client(), 'Luis', TOKEN_B);
      assert.equal(back.needsImport, false);
      assert.deepEqual(back.data.stats, stats);
    }));
  });
});
