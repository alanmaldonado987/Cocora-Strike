// Atajos del navegador que se cancelan durante la partida (client/js/core/browserShortcuts.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBrowserShortcut } from '../client/js/core/browserShortcuts.js';

test('se cancelan Ctrl/Alt + tecla y F1–F10; no Ctrl solo (deslizarse), F11 ni las herramientas', () => {
  assert.equal(isBrowserShortcut({ code: 'KeyW', ctrlKey: true }), true, 'Ctrl+W');
  assert.equal(isBrowserShortcut({ code: 'KeyR', ctrlKey: true }), true, 'Ctrl+R');
  assert.equal(isBrowserShortcut({ code: 'KeyS', metaKey: true }), true, '⌘+S');
  assert.equal(isBrowserShortcut({ code: 'ArrowLeft', altKey: true }), true, 'Alt+← (atrás)');
  assert.equal(isBrowserShortcut({ code: 'F5' }), true);
  assert.equal(isBrowserShortcut({ code: 'ControlLeft', ctrlKey: true }), false, 'Ctrl solo');
  assert.equal(isBrowserShortcut({ code: 'KeyW' }), false, 'W sola');
  assert.equal(isBrowserShortcut({ code: 'F11' }), false);
  assert.equal(isBrowserShortcut({ code: 'F12' }), false);
  assert.equal(isBrowserShortcut({ code: 'KeyI', ctrlKey: true, shiftKey: true }), false, 'herramientas');
});
