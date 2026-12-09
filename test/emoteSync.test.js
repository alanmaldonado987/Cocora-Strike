// Gesto (baile) del jugador local y servidor de acuerdo: el servidor espera un momento si su estado va por detrás
// (acaba de soltar agacharse, terminar la recarga...) y el cliente corta el baile si el servidor no lo empezó o lo
// cortó, con el mismo camino que moverse (el arma de primera persona se vuelve a sacar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameRoom } from '../server/gameRoom.js';
import { EMOTE_START_GRACE_MS, EMOTE_CONFIRM_MS, emoteServerVerdict } from '../shared/emotes.js';

const read = (rel) => fs.readFileSync(new URL(`../client/js/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function roomOnGround() {
  const io = { emit() {}, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  r.startGame({ practice: true });
  const me = r.players.get('h1');
  Object.assign(me, { state: 'ground', x: 0, y: 0, z: 0, vx: 0, vz: 0, alive: true, isCrouching: false, isProne: false, isSliding: false });
  return { r, me };
}

test('servidor: pedido agachado (el estado va un tick por detrás), el baile empieza al levantarse dentro del plazo', () => {
  const { r, me } = roomOnGround();
  me.isCrouching = true;
  r.handleEmote('h1', 'salsa');
  assert.equal(me.emote, '', 'aún agachado: no empieza');
  assert.ok(me.emotePending, 'queda en espera');
  const now = Date.now();
  r.updateEmote(me, now + 50);
  assert.equal(me.emote, '', 'sigue agachado en el tick siguiente');
  me.isCrouching = false;
  r.updateEmote(me, now + 100);
  assert.match(me.emote, /^salsa#\d+$/, 'al levantarse empieza');
  assert.equal(me.emotePending, null);
  // Y no se corta en el tick siguiente
  r.updateEmote(me, now + 150);
  assert.match(me.emote, /^salsa#\d+$/);
});

test('servidor: la recarga que acaba justo después también deja empezar el baile pedido', () => {
  const { r, me } = roomOnGround();
  const now = Date.now();
  me.reloadingUntil = now + 80;
  r.handleEmote('h1', 'vallenato');
  assert.equal(me.emote, '');
  r.updateEmote(me, now + 100);
  assert.match(me.emote, /^vallenato#\d+$/);
});

test('servidor: pasado el plazo, moviéndose o cortado con null, el baile en espera se descarta', () => {
  const { r, me } = roomOnGround();
  const now = Date.now();
  me.isCrouching = true;
  r.handleEmote('h1', 'salsa');
  r.updateEmote(me, now + EMOTE_START_GRACE_MS + 60);
  assert.equal(me.emotePending, null, 'plazo vencido');
  me.isCrouching = false;
  r.updateEmote(me, now + EMOTE_START_GRACE_MS + 110);
  assert.equal(me.emote, '', 'ya no empieza');

  me.isCrouching = true;
  r.handleEmote('h1', 'salsa');
  me.isCrouching = false;
  me.vx = 4;
  r.updateEmote(me, Date.now() + 20);
  assert.equal(me.emote, '', 'moviéndose no empieza');
  me.vx = 0;

  me.isCrouching = true;
  r.handleEmote('h1', 'salsa');
  r.handleEmote('h1', null);
  me.isCrouching = false;
  r.updateEmote(me, Date.now() + 20);
  assert.equal(me.emote, '', 'cortado con null antes de empezar');
});

test('servidor: sin nada que lo impida empieza al momento, como antes', () => {
  const { r, me } = roomOnGround();
  r.handleEmote('h1', 'raya');
  assert.match(me.emote, /^raya#\d+$/);
  assert.equal(me.emotePending, null);
});

test('emoteServerVerdict: confirma con un valor nuevo, rechaza pasado el plazo y corta si el servidor lo quita', () => {
  const t0 = 1000;
  const pending = { confirmed: false, base: '', sentAt: t0 };
  assert.equal(emoteServerVerdict(pending, '', t0 + 100), null, 'esperando');
  assert.equal(emoteServerVerdict(pending, 'salsa#4', t0 + 100), 'confirm');
  assert.equal(emoteServerVerdict(pending, '', t0 + EMOTE_CONFIRM_MS), 'reject');
  assert.ok(EMOTE_CONFIRM_MS >= 250 && EMOTE_CONFIRM_MS <= 400);
  assert.ok(EMOTE_CONFIRM_MS > EMOTE_START_GRACE_MS + 100, 'cubre la espera del servidor, un tick y el ping');
  // El gesto de antes sigue llegando en snapshots que ya iban de camino: no confirma el nuevo
  const again = { confirmed: false, base: 'salsa#3', sentAt: t0 };
  assert.equal(emoteServerVerdict(again, 'salsa#3', t0 + 100), null);
  assert.equal(emoteServerVerdict(again, 'salsa#3', t0 + EMOTE_CONFIRM_MS + 1), 'reject');
  assert.equal(emoteServerVerdict(again, 'salsa#4', t0 + 100), 'confirm');
  const ok = { confirmed: true, base: '', sentAt: t0 };
  assert.equal(emoteServerVerdict(ok, 'salsa#4', t0 + 5000), null);
  assert.equal(emoteServerVerdict(ok, '', t0 + 5000), 'cut', 'el servidor lo cortó (un golpe)');
});

test('cliente: cada snapshot pasa el gesto del servidor; rechazado o cortado, se corta como al moverse (vuelve a sacar el arma)', () => {
  const emotes = read('player/emotes.js');
  assert.match(emotes, /startEmote\(id\) \{[\s\S]*?this\.emoteConfirmed = false;[\s\S]*?this\.emoteServerBase = this\.lastServerEmote \|\| '';/);
  assert.match(emotes, /syncEmoteFromServer\(value, now = performance\.now\(\)\) \{[\s\S]*?emoteServerVerdict\(/);
  assert.match(emotes, /verdict === 'reject'\) this\.stopEmote\(true, true\);/);
  assert.match(emotes, /verdict === 'cut'\) this\.stopEmote\(false, true\);/);
  assert.match(read('main.js'), /const me = snapshot\.players\?\.\[net\.selfId\];[\s\S]*?localPlayer\.syncEmoteFromServer\?\.\(me\.emote\);/);
});

/** emoteMethods del cliente (player/emotes.js) con sus imports '/shared/...' apuntando al disco. */
async function loadEmoteMethods() {
  const shared = new URL('../shared/', import.meta.url).href;
  const src = read('player/emotes.js').replace(/from '\/shared\//g, `from '${shared}`);
  const mod = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
  return mod.emoteMethods;
}

function fakeLocalPlayer(emoteMethods) {
  const sent = [];
  let redraws = 0;
  const pl = {
    active: true, alive: true, state: 'ground', keys: {}, yaw: 0.3, viewMode: 'first',
    fpRig: { redrawWeapon: () => { redraws++; } },
    onEmoteRequest: (id) => sent.push(id)
  };
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(emoteMethods))) Object.defineProperty(pl, k, d);
  return { pl, sent, redraws: () => redraws };
}

test('cliente: baile rechazado por el servidor se corta a los EMOTE_CONFIRM_MS, avisa y vuelve a sacar el arma', async () => {
  const { pl, sent, redraws } = fakeLocalPlayer(await loadEmoteMethods());
  pl.syncEmoteFromServer('');
  assert.ok(pl.startEmote('salsa'));
  const t0 = pl.emoteSentAt;
  pl.syncEmoteFromServer('', t0 + 100);
  assert.equal(pl.emoteId, 'salsa', 'aún dentro del plazo');
  pl.syncEmoteFromServer('', t0 + EMOTE_CONFIRM_MS + 1);
  assert.equal(pl.emoteId, null, 'cortado');
  assert.deepEqual(sent, ['salsa', null]);
  assert.equal(redraws(), 1, 'el arma de primera persona se vuelve a sacar');
});

test('cliente: confirmado sigue bailando; si el servidor lo corta, se corta sin volver a avisar', async () => {
  const { pl, sent, redraws } = fakeLocalPlayer(await loadEmoteMethods());
  pl.syncEmoteFromServer('');
  pl.startEmote('vallenato');
  const t0 = pl.emoteSentAt;
  pl.syncEmoteFromServer('vallenato#7', t0 + 80);
  pl.syncEmoteFromServer('vallenato#7', t0 + 2000);
  assert.equal(pl.emoteId, 'vallenato');
  pl.syncEmoteFromServer('', t0 + 2050);
  assert.equal(pl.emoteId, null);
  assert.deepEqual(sent, ['vallenato']);
  assert.equal(redraws(), 1);
});
