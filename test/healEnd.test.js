// Resultado de la curación de los demás: el servidor manda en el campo frío `healEnd` ("done#n" | "cancel#n") cómo
// acabó la última, y el cliente lo usa en vez de deducirlo de la vida y las curas (fallaba si el objeto bajaba por otra
// causa al cortarla, o si isHealing caía antes de que llegara el cambio de vida o de curas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { remoteHealDone, healEndVerdict } from '../client/js/player/healTimeline.js';

test('healEndVerdict: solo un valor nuevo decide; vacío, el mismo o desconocido no', () => {
  assert.equal(healEndVerdict('done#4', 'cancel#3'), true);
  assert.equal(healEndVerdict('cancel#4', 'done#3'), false);
  assert.equal(healEndVerdict('done#3', 'done#3'), null, 'el de la curación anterior');
  assert.equal(healEndVerdict('', ''), null);
  assert.equal(healEndVerdict(undefined, ''), null, 'servidor anterior');
  assert.equal(healEndVerdict('raro#1', ''), null);
});

test('remoteHealDone: con healEnd manda el servidor; sin él, la deducción de siempre', () => {
  const base = { healHp: 40, healItems: 3, healEndBase: 'done#1' };
  // Cortada mientras gastaba un objeto por otra causa (lo soltó): antes contaba como curada
  assert.equal(remoteHealDone({ ...base, hp: 40, medkits: 1, bandages: 1, healEnd: 'cancel#2' }), false);
  // isHealing cayó antes de que llegara la vida o la cura gastada: antes contaba como cortada
  assert.equal(remoteHealDone({ ...base, hp: 40, medkits: 2, bandages: 1, healEnd: 'done#2' }), true);
  // Aún sin el resultado nuevo (o servidor anterior): como antes
  assert.equal(remoteHealDone({ ...base, hp: 60, medkits: 2, bandages: 1, healEnd: 'done#1' }), true);
  assert.equal(remoteHealDone({ healHp: 40, healItems: 3, hp: 40, medkits: 2, bandages: 1 }), false);
});

test('remoteAvatarState: lo dibujado curándose guarda el healEnd de entonces; al acabar decide healEnd; un "curó" tardío corrige', async () => {
  const { applyRemoteHealDrawn, noteRemoteHealEnd } = await import('../client/js/net/remoteAvatarState.js');
  const told = [];
  const entry = { avatar: { setHealDone: (d) => told.push(d) }, healEnd: 'done#1' };
  // Curándose (lo dibujado) con el resultado anterior
  let r = applyRemoteHealDrawn(entry, { isHealing: true, hp: 40, medkits: 1, bandages: 2, healEnd: 'done#1' });
  assert.deepEqual(r, { healing: true, healDone: false, changed: true });
  // Lo último recibido: la cortó soltando una venda a la vez (las curas bajan por otra causa)
  entry.hp = 40;
  entry.medkits = 1;
  entry.bandages = 1;
  noteRemoteHealEnd(entry, 'cancel#2');
  r = applyRemoteHealDrawn(entry, { isHealing: false });
  assert.equal(r.healDone, false, 'manda healEnd: cortada');
  assert.deepEqual(told, [false]);
  // Otra: isHealing cae antes de que llegue el resultado (vida y curas sin cambiar todavía) => cortada; llega "curó"
  applyRemoteHealDrawn(entry, { isHealing: true, hp: 40, medkits: 1, bandages: 1, healEnd: 'cancel#2' });
  r = applyRemoteHealDrawn(entry, { isHealing: false });
  assert.equal(r.healDone, false);
  noteRemoteHealEnd(entry, 'done#3');
  assert.equal(entry.healVerdict, true);
  assert.deepEqual(told, [false, false, true], 'se corrige el avatar');
  noteRemoteHealEnd(entry, 'done#3');
  assert.equal(told.length, 3, 'el mismo valor no repite');
});

test('network.js usa remoteAvatarState para la curación de los demás', () => {
  const src = fs.readFileSync(new URL('../client/js/net/network.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /noteRemoteHealEnd\(entry, pData\.healEnd\);/);
  assert.match(src, /const heal = applyRemoteHealDrawn\(entry, data\);\n\s*if \(heal\.changed\) this\.callbacks\.onRemoteHeal\?\.\(entry, heal\.healing, heal\.healDone\);/);
});

test('applyRemoteHealDrawn no crea objetos por fotograma: devuelve siempre el mismo', async () => {
  const { applyRemoteHealDrawn } = await import('../client/js/net/remoteAvatarState.js');
  const e1 = { avatar: {} };
  const e2 = { avatar: {} };
  const a = applyRemoteHealDrawn(e1, { isHealing: true, hp: 10 });
  assert.equal(a.changed, true);
  const b = applyRemoteHealDrawn(e2, { isHealing: false });
  assert.equal(a, b, 'el mismo objeto');
  assert.deepEqual({ ...b }, { healing: false, healDone: false, changed: false });
});
