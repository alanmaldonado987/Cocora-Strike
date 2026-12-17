// test/sfxHooks.test.js
// Contrato entre el juego y el audio de la recarga (revisión de la tarea 19A): el sonido de la recarga NO lo corta el
// eco del disparo propio (llega un RTT tarde) sino el juego, en cada sitio donde deja de recargar. Estos módulos del
// cliente importan rutas absolutas del navegador, así que se revisa su código fuente (como test/awmScope.test.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../client/js/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Líneas `reloading = false` sin un cancelReload/stopPendingSfx a 3 líneas o menos. */
function uncancelled(src, allow = []) {
  const lines = src.split('\n');
  const out = [];
  lines.forEach((l, i) => {
    if (!/\breloading = false;/.test(l)) return;
    const near = lines.slice(Math.max(0, i - 3), i + 4).join('\n');
    if (/cancelReload|stopPendingSfx/.test(near)) return;
    if (allow.some((re) => re.test(lines.slice(Math.max(0, i - 12), i + 1).join('\n')))) return;
    out.push(`${i + 1}: ${l.trim()}`);
  });
  return out;
}

test('cada sitio donde el juego deja de recargar corta también el sonido de la recarga', () => {
  // Fin normal de la recarga (onReloadComplete) y el constructor del jugador no cortan nada
  assert.deepEqual(uncancelled(read('main.js'), [/onReloadComplete\(data\) \{/]), []);
  assert.deepEqual(uncancelled(read('player/weapons.js')), []);
  assert.deepEqual(uncancelled(read('player/controller.js'), [/constructor\(scene, camera, domElement, audio\)|this\.healItemType = 'medkit';/]), []);
});

test('morir, subir a un vehículo, empezar y salir de la partida cortan el audio pendiente', () => {
  const main = read('main.js');
  const elim = main.slice(main.indexOf('onPlayerEliminated(data)'), main.indexOf('onPlayerEliminated(data)') + 400);
  assert.match(elim, /audio\.cancelReload/);
  assert.ok((main.match(/audio\.stopPendingSfx/g) || []).length >= 3, 'empezar partida y los dos caminos de salida');
  // Al subir (boarding) a un asiento sin arma se corta la recarga: en una sola condición o dentro del bloque de subida
  const driving = read('player/vehicleDriving.js');
  const boardAt = driving.search(/if \(boarding( &&|\))/);
  assert.ok(boardAt >= 0, 'rama de subida al vehículo');
  assert.match(driving.slice(boardAt, boardAt + 700), /!this\.seatIsArmed\?\.\(\)\) this\.audio\?\.cancelReload/);
  // El disparo propio ya no corta la recarga desde el audio
  const eng = read('audio/sfxEngine.js');
  const own = eng.slice(eng.indexOf('_sfxOwnShot(weaponId) {'), eng.indexOf('_sfxOwnShot(weaponId) {') + 600);
  assert.doesNotMatch(own, /_sfxCancelReload\(\)/);
});
