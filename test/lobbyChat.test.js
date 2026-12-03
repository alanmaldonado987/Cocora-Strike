import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeChatText, sanitizers, CHAT_MAX_LENGTH } from '../server/validation.js';
import { C2S } from '../shared/protocol.js';
import { GameRoom } from '../server/gameRoom.js';
import { chatLineHtml } from '../client/js/ui/lobbyChat.js';

function createFakeIo() {
  const events = [];
  const io = { events, emit(name, data) { events.push({ name, data }); }, to() { return io; } };
  return io;
}

test('chat: el texto se limpia, se recorta y lo vacío no se envía', () => {
  assert.equal(sanitizeChatText('  hola​   mundo \n'), 'hola mundo');
  assert.equal(sanitizeChatText('x'.repeat(500)).length, CHAT_MAX_LENGTH);
  assert.equal(sanitizeChatText('   '), '');
  assert.equal(sanitizeChatText(42), '');
  assert.equal(sanitizers[C2S.LOBBY_CHAT]({ text: '  ' }), null);
  assert.deepEqual(sanitizers[C2S.LOBBY_CHAT]({ text: ' gg ' }), { text: 'gg' });
});

test('chat: el mensaje llega a todos, se guarda y quien entra recibe el historial', () => {
  const io = createFakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  const sent = [];
  room.addHumanPlayer({ id: 'a', emit() {} }, 'Ana');
  const msg = room.handleLobbyChat('a', 'hola sala');
  assert.equal(msg.name, 'Ana');
  assert.ok(io.events.some((e) => e.name === 'lobby_chat_message' && e.data.text === 'hola sala'));
  assert.equal(room.handleLobbyChat('nadie', 'x'), null, 'quien no está en la sala no escribe');
  room.addHumanPlayer({ id: 'b', emit: (name, data) => sent.push({ name, data }) }, 'Beto');
  const history = sent.find((e) => e.name === 'lobby_chat_history');
  assert.ok(history, 'el que entra recibe el historial');
  assert.equal(history.data.messages.at(-1).text, 'hola sala');
  for (let i = 0; i < 60; i++) room.handleLobbyChat('a', `m${i}`);
  assert.ok(room.lobbyChat.length <= 40, 'solo se guardan los últimos');
});

test('chat: la línea escapa el HTML y marca el mensaje propio', () => {
  const html = chatLineHtml({ id: 'm1', from: 'a', name: '<b>x</b>', text: '<img onerror=1>', t: 0 }, 'a');
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('lb-chat-self'));
});
