// test/fruitTrees.test.js
// Árboles con fruta del Gran Malecón (uva de playa): comer cura y gasta el racimo, vuelve a crecer, de lejos no se
// alcanza y derribado (machete, balas, explosivos) ya no da fruta.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { FRUIT_TREE, isFruitTree, fruitClusterOffsets, fruitReachable } from '../shared/fruitTrees.js';
import { PLAYER_STATE } from '../shared/config.js';

function createFakeIo() {
  const events = [];
  const io = {
    events,
    emit(name, data) {
      events.push({ name, data });
    },
    to() {
      return io;
    }
  };
  return io;
}

function maleconRoom() {
  const io = createFakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  const socket = { id: 'h1', emit() {} };
  room.addHumanPlayer(socket, 'Comelon');
  room.startGame({ practice: true, mapId: 'malecon_rio' });
  const p = room.players.get('h1');
  p.state = PLAYER_STATE.GROUND;
  p.alive = true;
  return { io, room, p };
}

test('frutas: solo la uva de playa da racimos, 3 por árbol, colgando al alcance de la mano', () => {
  const { room } = maleconRoom();
  const trees = room.map.maleconTrees.filter((t) => isFruitTree(t) && !t.destroyed);
  assert.ok(trees.length >= 30, `hay árboles con fruta (${trees.length})`);
  assert.ok(trees.every((t) => t.fruits === FRUIT_TREE.maxFruits), 'empiezan llenos');
  assert.ok(room.map.maleconTrees.filter((t) => !isFruitTree(t)).every((t) => !t.fruits), 'los demás no dan fruta');
  for (const o of fruitClusterOffsets(trees[0])) assert.ok(o.dy > 1.4 && o.dy < 2.6, 'racimo a la altura de la mano');
});

test('frutas: comer cura y gasta el racimo; vuelve a crecer; de lejos no se alcanza; derribado ya no da', () => {
  const { io, room, p } = maleconRoom();
  const tree = room.map.maleconTrees.find((t) => isFruitTree(t) && !t.destroyed);
  // Lejos: nada
  p.x = tree.x + 30;
  p.z = tree.z;
  p.y = tree.y;
  p.hp = 40;
  room.handlePickFruit('h1', tree.id);
  assert.equal(tree.fruits, FRUIT_TREE.maxFruits);
  assert.equal(p.hp, 40);
  // Junto al tronco: cura y se gasta un racimo (y lo sabe toda la sala)
  p.x = tree.x + 1.2;
  assert.ok(fruitReachable(tree, p.x, p.y, p.z));
  room.handlePickFruit('h1', tree.id);
  assert.equal(p.hp, 40 + FRUIT_TREE.heal);
  assert.equal(tree.fruits, FRUIT_TREE.maxFruits - 1);
  assert.ok(io.events.some((e) => e.name === 'fruit_state' && e.data.treeId === tree.id && e.data.fruits === FRUIT_TREE.maxFruits - 1));
  // Se come los otros dos: el árbol queda sin fruta y ya no cura
  room.handlePickFruit('h1', tree.id);
  room.handlePickFruit('h1', tree.id);
  assert.equal(tree.fruits, 0);
  const hp = p.hp;
  room.handlePickFruit('h1', tree.id);
  assert.equal(p.hp, hp, 'sin racimos no cura');
  // Pasado el tiempo vuelve a crecer uno
  room.attractionClockSec += FRUIT_TREE.regrowSec + 0.1;
  room.updateFruitTrees();
  assert.equal(tree.fruits, 1, 'vuelve a crecer un racimo');
  p.hp = p.maxHp - 3;
  room.handlePickFruit('h1', tree.id);
  assert.equal(p.hp, p.maxHp, 'no pasa del máximo');
  // Derribado a machetazos: no da fruta ni vuelve a crecer
  room.attractionClockSec += FRUIT_TREE.regrowSec + 0.1;
  room.updateFruitTrees();
  assert.equal(tree.fruits, 1);
  for (let i = 0; i < 5 && !tree.destroyed; i++) room.damageMaleconTree(tree.id, 48, tree.x, tree.y + 1, tree.z, 1, 0, 'melee');
  assert.equal(tree.destroyed, true, 'se derriba con el machete');
  assert.equal(tree.fruits, 0);
  room.attractionClockSec += FRUIT_TREE.regrowSec * 4;
  room.updateFruitTrees();
  assert.equal(tree.fruits, 0, 'derribado no vuelve a dar');
  // El estado para quien entra a mitad de partida no lista los derribados
  assert.ok(!room.serializeMaleconFruits().some(([id]) => id === tree.id));
});
