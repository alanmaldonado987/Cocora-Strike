// test/memoriaTexturas.test.js
// Memoria de texturas (auditoría A5/A8): la imagen decodificada de las texturas del mundo se suelta en cuanto three la
// sube a la GPU, se puede releer del GLB si el contexto WebGL se pierde, y las armas con pack de primera persona no
// guardan su PBR.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { parseGlbContainer, gltfImageIndex, gltfImageSource, createTextureReleaser } from '../client/js/world/textureRelease.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { releasesTextureImages, hasFirstPersonPack, ERA_WEAPON_MODEL, COCORA_MODELS, fetchCocoraModelBytes, releaseSharedCocoraModelBytes } = await import('../client/js/world/cocoraAssets.js');

const glbBytes = (rel) => {
  const b = fs.readFileSync(new URL(`../client/assets/models/${rel}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

/** Textura falsa con lo que usa el registro: source compartido, needsUpdate y onUpdate (como three). */
function fakeTexture(source) {
  return {
    source,
    version: 0,
    onUpdate: null,
    set needsUpdate(v) {
      if (v) this.version++;
    }
  };
}
function fakeBitmap() {
  return { closed: false, close() { this.closed = true; } };
}

test('GLB del mundo: cada textura apunta a una imagen embebida que se puede releer (webp/jpeg/png)', () => {
  for (const rel of ['nature/boulder.glb', 'structures/mirador.glb', 'vehicles/ac130_transport.glb']) {
    const { json, bin } = parseGlbContainer(glbBytes(rel));
    assert.ok(json.textures?.length > 0, `${rel}: sin texturas`);
    for (let ti = 0; ti < json.textures.length; ti++) {
      const image = gltfImageIndex(json, ti);
      assert.ok(Number.isInteger(image), `${rel}: textura ${ti} sin imagen`);
      const src = gltfImageSource(json, bin, image);
      assert.ok(src && 'bytes' in src, `${rel}: imagen ${image} no se puede releer`);
      const b = src.bytes;
      const magic = b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg'
        : b[0] === 0x89 && b[1] === 0x50 ? 'image/png'
          : String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP' ? 'image/webp' : '?';
      assert.equal(src.mimeType, magic, `${rel}: imagen ${image}`);
    }
  }
});

test('la imagen se suelta cuando ya subieron todas las texturas que la comparten (y se cierra el bitmap)', () => {
  const rel = createTextureReleaser();
  const bmp = fakeBitmap();
  const source = { data: bmp };
  const a = fakeTexture(source);
  const b = fakeTexture(source); // otro muestreo sobre la misma imagen
  assert.ok(rel.track(a, { url: 'nature/boulder.glb', image: 0 }));
  assert.ok(rel.track(b, { url: 'nature/boulder.glb', image: 0 }));
  assert.equal(typeof a.onUpdate, 'function');
  assert.equal(rel.pendingCount(), 1);

  a.onUpdate(a); // three: subida de la primera
  assert.equal(source.data, bmp, 'la segunda aún necesita la imagen');
  assert.equal(bmp.closed, false);
  b.onUpdate(b);
  assert.equal(source.data, null, 'three avisa y no sube nada si se vuelve a pedir');
  assert.equal(bmp.closed, true);
  assert.ok(rel.isReleased(a) && rel.isReleased(b));
  assert.equal(rel.releasedCount(), 1);
  assert.equal(rel.pendingCount(), 0);
  a.onUpdate(a); // una subida repetida no rompe nada
  assert.equal(rel.releasedCount(), 1);
});

test('keepImage: una textura que se va a clonar o a dibujar en otro contexto conserva su imagen', () => {
  const rel = createTextureReleaser();
  const bmp = fakeBitmap();
  const t = fakeTexture({ data: bmp });
  rel.track(t, { url: 'loot/medkit.glb', image: 0 });
  rel.keepImage(t);
  assert.equal(t.onUpdate, null);
  assert.equal(t.source.data, bmp);
  assert.equal(bmp.closed, false);
  assert.equal(rel.pendingCount(), 0);
});

test('contexto WebGL recuperado: las imágenes soltadas se releen del GLB y se vuelven a soltar al subirlas', async () => {
  const rel = createTextureReleaser();
  const url = 'nature/boulder.glb';
  const { json } = parseGlbContainer(glbBytes(url));
  const tex = [];
  for (let ti = 0; ti < json.textures.length; ti++) {
    const t = fakeTexture({ data: fakeBitmap() });
    rel.track(t, { url, image: gltfImageIndex(json, ti) });
    tex.push(t);
  }
  for (const t of tex) t.onUpdate(t);
  assert.ok(tex.every((t) => t.source.data === null));

  const loads = [];
  const decoded = [];
  const n = await rel.restore(
    async (u) => {
      loads.push(u);
      return glbBytes(u);
    },
    async (src) => {
      assert.ok(src.bytes.length > 100);
      const bmp = fakeBitmap();
      decoded.push(bmp);
      return bmp;
    }
  );
  assert.equal(n, tex.length);
  assert.deepEqual(loads, [url], 'un GLB se lee una sola vez');
  for (const t of tex) {
    assert.ok(t.source.data, 'imagen de vuelta');
    assert.equal(t.version, 1, 'three la vuelve a subir');
    assert.equal(rel.isReleased(t), false);
    t.onUpdate(t);
    assert.equal(t.source.data, null);
  }
  assert.ok(decoded.every((b) => b.closed));
  // Sin red: no rompe nada, se quedan sin recuperar (negras) y se puede volver a intentar
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await rel.restore(async () => { throw new Error('sin red'); }, async () => null), 0);
  } finally {
    console.warn = warn;
  }
  assert.equal(rel.releasedCount(), tex.length);
});

test('solo sueltan su imagen los GLB que no dibujan la sala, la armería ni los retratos', () => {
  for (const url of ['structures/mirador.glb', 'nature/boulder.glb', 'loot/medkit.glb', 'vehicles/dron_atlas.glb', 'wildlife/tapir.glb', 'destructible/finca.glb']) {
    assert.equal(releasesTextureImages(url), true, url);
  }
  for (const url of ['weapons/m4a1.glb', 'weapons/grenade_frag.glb', 'characters/soldier.glb', 'parachutes/default.glb']) {
    assert.equal(releasesTextureImages(url), false, url);
  }
});

test('las armas con pack de primera persona no guardan su PBR; las que no tienen pack, sí', () => {
  const packs = JSON.parse(fs.readFileSync(new URL('../client/assets/models/fp/packs.json', import.meta.url), 'utf8')).slots;
  for (const [slot, key] of Object.entries(ERA_WEAPON_MODEL)) {
    assert.ok(packs[slot], `${slot} debería tener pack (si no, su arma en mano perdería el PBR)`);
    assert.equal(hasFirstPersonPack(COCORA_MODELS[key].url), true, key);
  }
  for (const key of ['m249', 'rpg7', 'm2_50cal', 'mortar_60mm', 'javelin', 'tatuco', 'knife_tactical', 'knife_combat']) {
    assert.equal(hasFirstPersonPack(COCORA_MODELS[key].url), false, key);
  }
});

test('las edificaciones se descargan una sola vez para el dibujo y la física (auditoría C10)', async () => {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(url);
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
  };
  try {
    const url = `structures/${Object.keys(COCORA_MODELS).find((k) => k.startsWith('era_')).slice(4)}.glb`;
    const a = fetchCocoraModelBytes(url); // dibujo (cocoraAssets)
    const b = fetchCocoraModelBytes(url); // física (rapierWorld)
    assert.equal(a, b, 'la misma descarga');
    assert.equal(await a, await b);
    assert.equal(asked.length, 1);
    await fetchCocoraModelBytes(url); // ya la usaron los dos: no se guarda más
    assert.equal(asked.length, 2);
    // Otros modelos no se guardan nunca
    await fetchCocoraModelBytes('loot/medkit.glb');
    await fetchCocoraModelBytes('loot/medkit.glb');
    assert.equal(asked.length, 4);
    // Con un solo lado (?fisica=legacy) la descarga se suelta al terminar la carga
    const c = fetchCocoraModelBytes(url);
    releaseSharedCocoraModelBytes();
    assert.notEqual(fetchCocoraModelBytes(url), c);
  } finally {
    globalThis.fetch = real;
  }
});
