// Cuentas de los jugadores (server/accounts.js): la base de datos sola y con conexiones de verdad (Socket.IO)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Server } from 'socket.io';
import { attachConnections, createRoomIo } from '../server/connections.js';
import { GameRoom } from '../server/gameRoom.js';
import { openAccountStore, accountKey, wonMatch, sanitizeImport, normalizeRecoveryCode, IMPORT_LIMITS } from '../server/accounts.js';
import { sanitizers } from '../server/validation.js';
import { C2S } from '../shared/protocol.js';

const src = fs.readFileSync(new URL('../node_modules/socket.io/client-dist/socket.io.esm.min.js', import.meta.url));
const { io: connect } = await import(`data:text/javascript;base64,${src.toString('base64')}`);

const TOKEN_A = 'A'.repeat(32);
const TOKEN_B = 'B'.repeat(32);

test('la cuenta se crea al presentarse y guarda la huella del código, no el código', async () => {
  const store = await openAccountStore({ file: ':memory:', now: () => 1000 });
  assert.equal(store.get(accountKey(TOKEN_A)), null);
  const acc = store.touch(accountKey(TOKEN_A), { ip: '10.0.0.5', name: 'Luis' });
  assert.equal(acc.migrated, false);
  assert.deepEqual(acc.data.stats, { games: 0, wins: 0, kills: 0 });
  assert.equal(acc.data.nombre, 'Luis');
  assert.equal(store.count(), 1);
  const rows = store.db.prepare('SELECT llave, ip FROM cuentas').all();
  assert.equal(rows[0].ip, '10.0.0.5');
  assert.ok(!JSON.stringify(rows).includes(TOKEN_A), 'el código no queda escrito');
  store.close();
});

test('la migración vale una sola vez y con topes', async () => {
  const store = await openAccountStore({ file: ':memory:' });
  const key = accountKey(TOKEN_A);
  store.touch(key);
  assert.equal(store.importOnce(key, { stats: { games: 12, wins: 3, kills: 40 }, novedades: 2 }), true);
  assert.equal(store.importOnce(key, { stats: { games: 999, wins: 999, kills: 999 } }), false, 'la segunda no entra');
  const acc = store.get(key);
  assert.equal(acc.migrated, true);
  assert.deepEqual(acc.data.stats, { games: 12, wins: 3, kills: 40 });
  assert.equal(acc.data.novedades, 2);

  const fake = sanitizeImport({ stats: { games: 1e9, wins: 1e9, kills: 1e9 }, loadout: { character: 'no_existe' }, skins: 'x', novedades: -4 });
  assert.equal(fake.stats.games, IMPORT_LIMITS.games);
  assert.equal(fake.stats.kills, IMPORT_LIMITS.kills);
  assert.ok(fake.stats.wins <= fake.stats.games);
  assert.equal(fake.novedades, 0);
  assert.notEqual(fake.loadout.character, 'no_existe');
  assert.deepEqual(sanitizeImport({ stats: { games: 2, wins: 9 } }).stats, { games: 2, wins: 2, kills: 0 }, 'no más victorias que partidas');
  store.close();
});

test('cada partida suma al total; los datos siguen tras cerrar y abrir la base', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuentas-'));
  const file = path.join(dir, 'sub', 'cuentas.db');
  try {
    let store = await openAccountStore({ file });
    const key = accountKey(TOKEN_A);
    store.touch(key);
    store.importOnce(key, { stats: { games: 5, wins: 1, kills: 9 } });
    store.addMatch(key, { kills: 4, won: true });
    store.addMatch(key, { kills: 0, won: false });
    store.patch(key, { loadout: { character: 'novia' } });
    store.close();
    store = await openAccountStore({ file });
    const acc = store.get(key);
    assert.deepEqual(acc.data.stats, { games: 7, wins: 2, kills: 13 });
    assert.equal(acc.data.loadout.character, 'novia');
    assert.equal(acc.migrated, true);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quién ganó: una persona en Battle Royale y Carrera de armas, el bando en Equipos', () => {
  assert.equal(wonMatch({ winnerId: 'a' }, { id: 'a' }), true);
  assert.equal(wonMatch({ winnerId: 'a' }, { id: 'b' }), false);
  assert.equal(wonMatch({ winnerId: 'a', teams: { winner: 'A' } }, { id: 'b', team: 'A' }), true);
  assert.equal(wonMatch({ winnerId: 'a', teams: { winner: null } }, { id: 'a', team: 'A' }), false, 'empate');
  assert.equal(wonMatch({ winnerId: 'a', teams: { kind: 'gungame', winner: null } }, { id: 'a' }), true);
});

test('el código de cuenta mal formado se ignora al entrar', () => {
  const s = sanitizers[C2S.JOIN_LOBBY];
  assert.equal(s({ name: 'Ana', account: TOKEN_A }).account, TOKEN_A);
  assert.equal(s({ name: 'Ana', account: 'corto' }).account, undefined);
  assert.equal(s({ name: 'Ana', account: { $ne: 1 } }).account, undefined);
  assert.equal(sanitizers[C2S.ACCOUNT_NEWS_SEEN]({ id: 3.7 }).id, 3);
  assert.equal(sanitizers[C2S.ACCOUNT_NEWS_SEEN]({ id: 'x' }), null);
});

async function withServer(run) {
  const accounts = await openAccountStore({ file: ':memory:' });
  const server = http.createServer();
  const io = new Server(server, { transports: ['websocket'] });
  const room = new GameRoom(createRoomIo(io));
  const conns = attachConnections(io, room, { accounts, ipOf: () => '192.168.1.20' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const clients = [];
  const client = async () => {
    const s = connect(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'], reconnection: false, forceNew: true });
    s.next = (ev, ms = 8000) => new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error(`sin ${ev}`)), ms);
      s.once(ev, (d) => { clearTimeout(t); res(d); });
    });
    clients.push(s);
    await new Promise((res, rej) => { s.on('connect', res); s.on('connect_error', rej); });
    return s;
  };
  try {
    await run({ room, client, conns, accounts });
  } finally {
    for (const s of clients) s.disconnect();
    conns.dispose();
    clearTimeout(room.tickInterval);
    room.tickInterval = null;
    room.runScheduledTicks = () => {};
    await new Promise((r) => io.close(r));
    clearTimeout(room.tickInterval);
    accounts.close();
  }
}

/** Entra a la sala con su código y devuelve [LOBBY_JOINED, ACCOUNT]. */
const join = async (s, name, account) => {
  const got = Promise.all([s.next('lobby_joined'), s.next('account')]);
  s.emit('join_lobby', { name, account });
  return got;
};

test('entrar con código: pide la migración una vez y después manda el servidor', async () => {
  await withServer(async ({ client, accounts, conns }) => {
    const a = await client();
    const [joined, first] = await join(a, 'Luis', TOKEN_A);
    assert.equal(first.needsImport, true);
    assert.equal(conns.hasAccount(joined.selfId), true);

    let reply = a.next('account');
    a.emit('account_import', { stats: { games: 30, wins: 4, kills: 77 }, novedades: 1 });
    const imported = await reply;
    assert.equal(imported.needsImport, false);
    assert.deepEqual(imported.data.stats, { games: 30, wins: 4, kills: 77 });

    // Un segundo intento (o un cliente tramposo) no cambia nada. Se espera: el mensaje admite uno por segundo
    await new Promise((r) => setTimeout(r, 1100));
    reply = a.next('account');
    a.emit('account_import', { stats: { games: 9000, wins: 9000, kills: 9000 } });
    assert.deepEqual((await reply).data.stats, { games: 30, wins: 4, kills: 77 });

    a.emit('account_news_seen', { id: 3 });
    a.emit('set_loadout', { character: 'novia' });
    await new Promise((r) => setTimeout(r, 150));
    const saved = accounts.get(accountKey(TOKEN_A)).data;
    assert.equal(saved.novedades, 3);
    assert.equal(saved.nombre, 'Luis');
    assert.ok(saved.loadout, 'el equipamiento queda en la cuenta');

    // Vuelve otro día (otra conexión, mismo código): ya no se le pide nada y trae lo suyo
    a.disconnect();
    const b = await client();
    const [, back] = await join(b, 'Luis', TOKEN_A);
    assert.equal(back.needsImport, false);
    assert.deepEqual(back.data.stats, { games: 30, wins: 4, kills: 77 });
    assert.equal(back.data.novedades, 3);
  });
});

test('al terminar la partida el servidor suma a cada cuenta y le manda el total', async () => {
  await withServer(async ({ client, room, accounts }) => {
    const a = await client();
    const b = await client();
    const [ja] = await join(a, 'Ana', TOKEN_A);
    const [jb] = await join(b, 'Beto', TOKEN_B);
    const gotA = a.next('account');
    const gotB = b.next('account');
    room.announceGameOver({
      winnerId: ja.selfId,
      winnerName: 'Ana',
      winnerKills: 5,
      ranking: [
        { id: ja.selfId, name: 'Ana', isBot: false, kills: 5, placement: 1 },
        { id: jb.selfId, name: 'Beto', isBot: false, kills: 2, placement: 2 },
        { id: 'bot_1', name: 'Bot', isBot: true, kills: 9, placement: 3 }
      ]
    });
    assert.deepEqual((await gotA).data.stats, { games: 1, wins: 1, kills: 5 });
    assert.deepEqual((await gotB).data.stats, { games: 1, wins: 0, kills: 2 });
    assert.equal(accounts.count(), 2, 'los bots no tienen cuenta');
  });
});

test('sin código de cuenta se entra igual, sin cuenta', async () => {
  await withServer(async ({ client, conns, accounts }) => {
    const a = await client();
    const joined = a.next('lobby_joined');
    a.emit('join_lobby', { name: 'Invitado' });
    const { selfId } = await joined;
    assert.equal(conns.hasAccount(selfId), false);
    assert.equal(accounts.count(), 0);
  });
});

test('código de recuperación: lleva otro navegador a la misma cuenta; generar otro anula el anterior', async () => {
  const store = await openAccountStore({ file: ':memory:' });
  const [a, b] = [accountKey(TOKEN_A), accountKey(TOKEN_B)];
  store.touch(a);
  store.importOnce(a, { stats: { games: 8, wins: 2, kills: 20 } });
  store.touch(b);
  const code = store.newRecoveryCode(a);
  assert.match(code, /^([A-HJKMNP-TV-Z2-9]{4}-){3}[A-HJKMNP-TV-Z2-9]{4}$/);
  assert.ok(!JSON.stringify(store.db.prepare('SELECT * FROM cuentas').all()).includes(code.replaceAll('-', '')), 'solo se guarda la huella');

  assert.equal(store.recover('AAAA-BBBB-CCCC-DDDD', b), null, 'un código cualquiera no vale');
  assert.equal(store.resolve(b), b);
  // Se acepta como lo escriba: minúsculas, espacios, sin guiones
  assert.equal(store.recover(` ${code.toLowerCase().replaceAll('-', ' ')} `, b), a);
  assert.equal(store.resolve(b), a, 'el navegador B ahora entra a la cuenta de A');
  assert.equal(store.resolve(a), a);
  store.addMatch(store.resolve(b), { kills: 1, won: false });
  assert.deepEqual(store.get(a).data.stats, { games: 9, wins: 2, kills: 21 });

  const again = store.newRecoveryCode(a);
  assert.notEqual(again, code);
  assert.equal(store.recover(code, accountKey('C'.repeat(32))), null, 'el anterior ya no sirve');
  assert.equal(store.recover(again, a), a, 'en su propio navegador no cambia nada');
  assert.equal(normalizeRecoveryCode('abc'), null);
  assert.equal(normalizeRecoveryCode(12), null);
  store.close();
});

test('una base creada antes del código de recuperación se actualiza sola', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuentas-'));
  const file = path.join(dir, 'cuentas.db');
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE cuentas (llave TEXT PRIMARY KEY, creada INTEGER NOT NULL, vista INTEGER NOT NULL, ip TEXT NOT NULL DEFAULT '',
      migrada INTEGER NOT NULL DEFAULT 0, datos TEXT NOT NULL) WITHOUT ROWID`);
    old.prepare('INSERT INTO cuentas (llave, creada, vista, datos) VALUES (?, 1, 1, ?)').run(accountKey(TOKEN_A), JSON.stringify({ stats: { games: 3, wins: 1, kills: 4 } }));
    old.close();
    const store = await openAccountStore({ file });
    assert.deepEqual(store.get(accountKey(TOKEN_A)).data.stats, { games: 3, wins: 1, kills: 4 });
    assert.ok(store.newRecoveryCode(accountKey(TOKEN_A)));
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('recuperar desde otro navegador: recibe los datos de la cuenta y al volver a entrar sigue en ella', async () => {
  await withServer(async ({ client, accounts }) => {
    const a = await client();
    await join(a, 'Luis', TOKEN_A);
    let reply = a.next('account');
    a.emit('account_import', { stats: { games: 30, wins: 4, kills: 77 }, novedades: 2 });
    await reply;
    const gotCode = a.next('account_recovery');
    a.emit('account_recovery_new');
    const { code } = await gotCode;

    const b = await client();
    await join(b, 'Nuevo', TOKEN_B);
    const bad = b.next('account_recovery');
    b.emit('account_recover', { code: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ' });
    assert.deepEqual(await bad, { error: 'invalid' });

    await new Promise((r) => setTimeout(r, 1100)); // un intento por segundo
    reply = b.next('account');
    b.emit('account_recover', { code });
    const got = await reply;
    assert.equal(got.recovered, true);
    assert.equal(got.needsImport, false);
    assert.equal(got.data.nombre, 'Luis');
    assert.deepEqual(got.data.stats, { games: 30, wins: 4, kills: 77 });

    // El navegador nuevo recarga y entra con su propio código de cuenta: llega a la cuenta recuperada
    b.disconnect();
    const c = await client();
    const [, back] = await join(c, 'Luis', TOKEN_B);
    assert.equal(back.needsImport, false);
    assert.deepEqual(back.data.stats, { games: 30, wins: 4, kills: 77 });
    assert.equal(accounts.resolve(accountKey(TOKEN_B)), accountKey(TOKEN_A));
  });
});
