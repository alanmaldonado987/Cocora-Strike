// test/airdrop.test.js
// Paquete de suministros: el C-130 sale cuando ya hay jugadores en tierra, anuncia la ruta una vez y, al tocar
// suelo, la caja pasa a ser botín con armas, munición y curación, dentro de la zona segura.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { AIRDROP_CONFIG } from '../server/room/airdrops.js';
import { S2C } from '../shared/protocol.js';
import { buildAirdropContents } from '../shared/crate.js';
import { WEAPONS } from '../shared/config.js';

function room({ practice = false } = {}) {
  const events = [];
  const io = { emit(ev, d) { events.push([ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  r.startGame({ practice });
  return { r, events };
}

test('contenido del paquete: un arma rara y una principal con el cargador lleno, munición y curación', () => {
  for (let i = 0; i < 20; i++) {
    const c = buildAirdropContents(() => (i * 0.137) % 1);
    const weapons = c.filter((e) => e.kind === 'weapon');
    assert.equal(weapons.length, 2);
    for (const w of weapons) assert.equal(w.mag, WEAPONS[w.type].magSize);
    assert.ok(c.some((e) => e.kind === 'ammo' && e.amount > 0));
    assert.ok(c.some((e) => e.kind === 'bandage'));
    assert.ok(c.some((e) => e.kind === 'medkit'));
  }
});

test('servidor: el avión espera a que alguien aterrice, anuncia la ruta y la caja cae dentro de la zona', () => {
  const { r, events } = room();
  let now = 1_000_000;
  // Todos en el avión de salto: no sale el de suministros
  for (let i = 0; i < 20; i++) r.updateAirdrops(AIRDROP_CONFIG.firstAfterSec, (now += 1000));
  assert.equal(events.filter(([ev]) => ev === S2C.AIRDROP_INBOUND).length, 0);

  r.players.get('h1').state = 'ground';
  r.updateAirdrops(AIRDROP_CONFIG.firstAfterSec + 1, (now += 1000));
  const inbound = events.filter(([ev]) => ev === S2C.AIRDROP_INBOUND).map(([, d]) => d);
  assert.equal(inbound.length, 1);
  const d = inbound[0];
  assert.ok(!('contents' in d), 'el contenido no viaja hasta que aterriza');
  assert.ok(Math.hypot(d.tx - r.storm.centerX, d.tz - r.storm.centerZ) <= r.storm.radius, 'cae dentro de la zona segura');
  assert.ok(d.altY > d.ty + 50, 'el avión vuela alto');
  assert.ok(d.landInMs > d.dropInMs);

  // Antes de tocar suelo no hay caja
  r.updateAirdrops(0.05, now + d.landInMs - 100);
  assert.ok(![...r.loot.values()].some((it) => it.airdrop));
  r.updateAirdrops(0.05, now + d.landInMs + 50);
  const crate = [...r.loot.values()].find((it) => it.airdrop);
  assert.ok(crate, 'la caja aterrizó como botín');
  assert.equal(crate.type, 'crate');
  assert.ok(crate.contents.length >= 5);
  const landed = events.filter(([ev]) => ev === S2C.AIRDROP_LANDED).map(([, x]) => x);
  assert.equal(landed.length, 1);
  assert.equal(landed[0].lootId, crate.id);
});

test('servidor: como mucho maxPerMatch paquetes por partida', () => {
  const { r, events } = room();
  r.players.get('h1').state = 'ground';
  let now = 0;
  for (let i = 0; i < 40; i++) r.updateAirdrops(AIRDROP_CONFIG.everySec, (now += 400_000));
  assert.equal(events.filter(([ev]) => ev === S2C.AIRDROP_INBOUND).length, AIRDROP_CONFIG.maxPerMatch);
});
