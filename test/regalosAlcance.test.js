// Lo que sueltan los regalos al abrirse (server/room/loot.js openGift) tiene que poder recogerse: desde algún punto
// alrededor, un jugador de pie tiene línea de visión hasta el objeto (la misma comprobación de canPlayerReachLoot).
// Antes, si no había sitio a la vista hacia un lado, el objeto caía a 0,6 m sin mirar y a veces quedaba dentro del
// mueble en que estaba el regalo (visto con una bebida en una casa: el aviso decía «RECOGER» y la E no hacía nada).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { hasLineOfSight } from '../shared/physics/raycast.js';

test('todo lo que sale de los regalos de un mapa se puede recoger', () => {
  const io = { emit() {}, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.startGame({ autoFillBots: false });
  const me = r.players.get('h1');
  const gifts = [...r.loot.values()].filter((i) => i.type === 'gift');
  assert.ok(gifts.length > 50, 'el mapa trae regalos');
  let total = 0;
  const bad = [];
  for (const g of gifts) {
    const before = new Set(r.loot.keys());
    r.openGift(me, g);
    for (const it of r.loot.values()) {
      if (before.has(it.id)) continue;
      total++;
      const lootPt = { x: it.x, y: it.y + 0.16, z: it.z };
      let ok = false;
      for (let k = 0; k < 16 && !ok; k++) {
        for (const d of [0.6, 1.0, 1.5]) {
          const a = (k / 16) * Math.PI * 2;
          const px = it.x + Math.cos(a) * d;
          const pz = it.z + Math.sin(a) * d;
          const py = r.map.getFloorBelowY(px, it.y + 0.9, pz);
          if (it.y < py - 0.85 || it.y > py + 1.8 + 0.55) continue;
          if (hasLineOfSight(r.map, { x: px, y: py + 0.95, z: pz }, lootPt, 0.22)) {
            ok = true;
            break;
          }
        }
      }
      if (!ok) bad.push(`${it.type} en ${it.x.toFixed(1)}, ${it.y.toFixed(1)}, ${it.z.toFixed(1)} (semilla ${r.map.seed})`);
    }
  }
  assert.ok(total > 200, 'los regalos sueltan objetos');
  assert.deepEqual(bad, [], 'objetos que nadie puede recoger');
});
