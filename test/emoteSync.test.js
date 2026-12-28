// Gesto (baile) del jugador local y servidor de acuerdo, sin ventanas de tiempo: el cliente manda con la petición su
// último paso de entrada; el servidor decide cuando ha simulado ese paso (su estado ya es el del cliente al pedirlo) y
// el cliente da el baile por rechazado solo cuando el snapshot muestra que el servidor ya pasó de ese paso (dos veces).
// Si el servidor no lo empezó o lo cortó, el cliente lo corta con el mismo camino que moverse (el arma de primera
// persona se vuelve a sacar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EMOTE_CONFIRM_SAFETY_MS, emoteServerVerdict } from '../shared/emotes.js';

const read = (rel) => fs.readFileSync(new URL(`../client/js/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('cliente: canEmote no deja empezar moviéndose (estado predicho); el menú sí se abre', async () => {
  const { pl, sent } = fakeLocalPlayer(await loadEmoteMethods());
  pl.vx = 3;
  pl.vz = 0;
  assert.equal(pl.canEmote(), false);
  assert.equal(pl.canEmote(false), true);
  pl.toggleEmoteMenu(true);
  assert.equal(pl.emoteMenuOpen, true, 'el menú se abre');
  pl.updateEmote();
  assert.equal(pl.emoteMenuOpen, true, 'y no se cierra por ir frenando');
  pl.vx = 0.5;
  assert.equal(pl.canEmote(), true);
  assert.equal(pl.startEmote('salsa'), true, 'parado (bajo EMOTE_CANCEL_SPEED): sí');
  assert.equal(sent.length, 1);
});

test('cliente: pedido al soltar W (aún frenando) no se pierde: espera y empieza al parar', async () => {
  // Antes se descartaba en silencio: al soltar W y pulsar el gesto, no hacía nada
  const { pl, sent } = fakeLocalPlayer(await loadEmoteMethods());
  pl.vx = 3;
  assert.equal(pl.startEmote('salsa'), true, 'aceptado (en cola)');
  assert.ok(!pl.emoteId, 'todavía no baila');
  assert.equal(sent.length, 0, 'ni se pide al servidor frenando (lo cortaría)');
  pl.updateEmote();
  assert.ok(!pl.emoteId);
  pl.vx = 0.4; // ya paró
  pl.updateEmote();
  assert.equal(pl.emoteId, 'salsa', 'empieza en cuanto para');
  assert.equal(sent[0][0], 'salsa');
  // Volver a moverse mientras espera lo descarta
  const b = fakeLocalPlayer(await loadEmoteMethods());
  b.pl.vx = 3;
  b.pl.startEmote('salsa');
  b.pl.keys.KeyW = true;
  b.pl.updateEmote();
  b.pl.keys.KeyW = false;
  b.pl.vx = 0;
  b.pl.updateEmote();
  assert.ok(!b.pl.emoteId, 'moverse lo cancela');
  assert.equal(b.sent.length, 0);
  // Con una tecla de movimiento pulsada no se encola (se está moviendo a propósito)
  const c = fakeLocalPlayer(await loadEmoteMethods());
  c.pl.vx = 3;
  c.pl.keys.KeyW = true;
  assert.equal(c.pl.startEmote('salsa'), false);
});

test('emoteServerVerdict: confirma con un valor nuevo; rechaza solo cuando el servidor pasó del paso en dos snapshots', () => {
  const st = (seq, base = '') => ({ confirmed: false, base, seq, seen: 0, sentAt: 0 });
  const a = st(50);
  // Ida y vuelta lenta: muchos snapshots con lastSeq por detrás y más de un segundo, sin rechazar
  for (let t = 0; t < 2000; t += 50) assert.equal(emoteServerVerdict(a, '', 30 + Math.floor(t / 100), t), null);
  assert.equal(emoteServerVerdict(a, '', 50, 2100), null, 'justo en el paso: aún no');
  assert.equal(emoteServerVerdict(a, '', 51, 2150), null, 'primer snapshot pasado el paso: aún no (un tick)');
  assert.equal(emoteServerVerdict(a, '', 52, 2200), 'reject');
  const b = st(50);
  assert.equal(emoteServerVerdict(b, '', 51, 100), null);
  assert.equal(emoteServerVerdict(b, 'salsa#4', 52, 150), 'confirm', 'el servidor lo empezó');
  // El gesto de antes sigue llegando en snapshots que ya iban de camino: no confirma el nuevo
  const c = st(50, 'salsa#3');
  assert.equal(emoteServerVerdict(c, 'salsa#3', 40, 100), null);
  assert.equal(emoteServerVerdict(c, 'salsa#4', 51, 150), 'confirm');
  // Sin seq (o un servidor que no contesta): solo el tope de seguridad
  const d = st(null);
  assert.equal(emoteServerVerdict(d, '', 999, EMOTE_CONFIRM_SAFETY_MS - 1), null);
  assert.equal(emoteServerVerdict(d, '', 999, EMOTE_CONFIRM_SAFETY_MS), 'reject');
  const ok = { confirmed: true, base: '', seq: 50, seen: 0, sentAt: 0 };
  assert.equal(emoteServerVerdict(ok, 'salsa#4', 60, 5000), null);
  assert.equal(emoteServerVerdict(ok, '', 61, 5050), 'cut', 'el servidor lo cortó (un golpe)');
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
    active: true, alive: true, state: 'ground', keys: {}, yaw: 0.3, viewMode: 'first', inputSeq: 200,
    fpRig: { redrawWeapon: () => { redraws++; } },
    onEmoteRequest: (id, seq) => sent.push([id, seq])
  };
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(emoteMethods))) Object.defineProperty(pl, k, d);
  return { pl, sent, redraws: () => redraws };
}

test('cliente: manda su último paso; con la vuelta lenta no corta, y rechazado lo corta al pasar el servidor de ese paso', async () => {
  const { pl, sent, redraws } = fakeLocalPlayer(await loadEmoteMethods());
  pl.syncEmoteFromServer('', 180);
  assert.ok(pl.startEmote('salsa'));
  assert.deepEqual(sent[0], ['salsa', 200]);
  const t0 = pl.emoteHandshake.sentAt;
  // Un segundo de snapshots con el servidor por detrás (cola atrasada, Wi-Fi): sigue bailando
  for (let i = 0; i < 20; i++) pl.syncEmoteFromServer('', 180 + i, t0 + 50 * i);
  assert.equal(pl.emoteId, 'salsa');
  pl.syncEmoteFromServer('', 201, t0 + 1050);
  assert.equal(pl.emoteId, 'salsa', 'un snapshot pasado el paso: espera un tick');
  pl.syncEmoteFromServer('', 204, t0 + 1100);
  assert.equal(pl.emoteId, null, 'rechazado');
  assert.deepEqual(sent[1], [null, undefined]);
  assert.equal(redraws(), 1, 'el arma de primera persona se vuelve a sacar');
});

test('cliente: confirmado sigue bailando aunque pase tiempo; si el servidor lo corta, se corta sin volver a avisar', async () => {
  const { pl, sent, redraws } = fakeLocalPlayer(await loadEmoteMethods());
  pl.syncEmoteFromServer('', 190);
  pl.startEmote('vallenato');
  const t0 = pl.emoteHandshake.sentAt;
  pl.syncEmoteFromServer('vallenato#7', 201, t0 + 600);
  pl.syncEmoteFromServer('vallenato#7', 260, t0 + 5000);
  assert.equal(pl.emoteId, 'vallenato');
  pl.syncEmoteFromServer('', 261, t0 + 5050);
  assert.equal(pl.emoteId, null);
  assert.equal(sent.length, 1);
  assert.equal(redraws(), 1);
});

test('cliente: la petición lleva el seq a la red y cada snapshot pasa lastSeq', () => {
  assert.match(read('main.js'), /localPlayer\.syncEmoteFromServer\?\.\(me\.emote, me\.lastSeq\);/);
  assert.match(read('main.js'), /localPlayer\.onEmoteRequest = \(id, seq\) => net\.sendEmote\(id, seq\);/);
  assert.match(read('net/network.js'), /sendEmote\(id, seq\) \{\n\s*this\.socket\.emit\(C2S\.PLAYER_EMOTE, Number\.isFinite\(seq\) && id \? \{ id, seq \} : \{ id: id \?\? null \}\);/);
});
