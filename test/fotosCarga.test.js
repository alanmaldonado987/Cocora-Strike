import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadingPhotos, PHOTOS_PER_MAP } from '../client/js/ui/mapLoading.js';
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
