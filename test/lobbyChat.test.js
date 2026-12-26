import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatLineHtml } from '../client/js/ui/lobbyChat.js';

test('chat: la línea escapa el HTML y marca el mensaje propio', () => {
  const html = chatLineHtml({ id: 'm1', from: 'a', name: '<b>x</b>', text: '<img onerror=1>', t: 0 }, 'a');
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('lb-chat-self'));
});
