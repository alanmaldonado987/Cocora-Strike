// Texto de los jugadores (shared/text.js): lo mismo se quita del nombre, del chat y de la etiqueta de un ping
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripInvisible } from '../shared/text.js';

const ch = (code) => String.fromCharCode(code);
// Control C0 y C1, ancho cero, marcas y aislados de dirección
const HIDDEN = [0x00, 0x1b, 0x7f, 0x85, 0x9f, 0x200b, 0x200f, 0x202e, 0x2066].map(ch).join('');

test('text: stripInvisible quita control C0/C1, ancho cero y control bidireccional; deja tildes, ñ y emojis', () => {
  assert.equal(stripInvisible(`Án${HIDDEN}gel ñ 🎯`), 'Ángel ñ 🎯');
});
