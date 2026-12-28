import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadingPhotos, PHOTOS_PER_MAP, LOADING_THEMES } from '../client/js/ui/mapLoading.js';
import { MAP_IDS } from '../shared/maps.js';

const file = (url) => fileURLToPath(new URL(`../client${url}`, import.meta.url));

test('cada mapa tiene sus fotos de carga y pesan poco', () => {
  for (const mapId of MAP_IDS) {
    const photos = loadingPhotos(mapId);
    assert.equal(new Set(photos).size, PHOTOS_PER_MAP, mapId);
    for (const url of photos) assert.ok(fs.statSync(file(url)).size < 300 * 1024, url);
  }
});

test('las portadas existen y pesan poco', () => {
  for (const name of ['splash', 'splash_43', 'splash_movil']) {
    assert.ok(fs.statSync(file(`/assets/ui/${name}.jpg`)).size < 320 * 1024, name);
  }
});

test('los sectores del Malecón usan las fotos del mapa entero', () => {
  assert.ok(loadingPhotos('malecon_sur').every((url) => url.includes('/malecon_rio/')));
});

test('el Modo Zombie tiene su propia pantalla, con sus fotos y consejos', () => {
  const own = LOADING_THEMES.zombies;
  const photos = loadingPhotos('pueblo_atomico', Math.random, 'zombies');
  assert.equal(new Set(photos).size, own.photos);
  for (const url of photos) {
    assert.ok(url.includes(`/carga/${own.folder}/`), url);
    assert.ok(fs.statSync(file(url)).size < 300 * 1024, url);
  }
  assert.ok(own.tips.length >= 4);
  // Sin tema, el mismo mapa sigue con sus fotos de siempre
  assert.ok(loadingPhotos('pueblo_atomico').every((url) => url.includes('/pueblo_atomico/')));
});
