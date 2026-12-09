// test/memoriaTexturas.test.js
// Memoria de texturas (auditoría A5/A8): la imagen decodificada de las texturas del mundo se suelta en cuanto three la
// sube a la GPU, se puede releer del GLB si el contexto WebGL se pierde, y las armas con pack de primera persona no
// guardan su PBR.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import {
  parseGlbContainer,
  gltfImageIndex,
  gltfImageSource,
  createTextureReleaser,
  textureUploadKey,
  placeholderKindOf,
  RESTORE_PARALLEL
} from '../client/js/world/textureRelease.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { releasesTextureImages, hasFirstPersonPack, ERA_WEAPON_MODEL, COCORA_MODELS, fetchCocoraModelBytes, releaseSharedCocoraModelBytes } = await import('../client/js/world/cocoraAssets.js');

const glbBytes = (rel) => {
  const b = fs.readFileSync(new URL(`../client/assets/models/${rel}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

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

/** Textura falsa con lo que usan three y el registro: Source compartido, muestreo, needsUpdate, clone y dispose. */
class FakeTexture {
  constructor(source, name = 'tex') {
    this.source = source;
    this.name = name;
    this.version = 0;
    this.onUpdate = null;
    this.disposed = 0;
    Object.assign(this, { wrapS: 1000, wrapT: 1000, magFilter: 1006, minFilter: 1008, anisotropy: 4, format: 1023, type: 1009, generateMipmaps: true, mipmapsAutoUpdate: true, premultiplyAlpha: false, flipY: false, unpackAlignment: 4, colorSpace: 'srgb', internalFormat: null });
  }
  get image() {
    return this.source.data;
  }
  set image(v) {
    this.source.data = v;
  }
  set needsUpdate(v) {
    // Como three: sube la versión de la textura y la de su imagen (Source)
    if (!v) return;
    this.version++;
    this.source.version = (this.source.version || 0) + 1;
  }
  clone() {
    // Como Texture.copy de three r187: comparte el Source y marca needsUpdate
    const c = new FakeTexture(this.source, this.name);
    for (const k of ['wrapS', 'wrapT', 'magFilter', 'minFilter', 'anisotropy', 'colorSpace']) c[k] = this[k];
    c.needsUpdate = true;
    return c;
  }
  dispose() {
    this.disposed++;
  }
}
function fakeBitmap(tag = '') {
  return { tag, closed: false, close() { this.closed = true; } };
}
/** Subida como la hace three: lee texture.image (null = avisa y no sube) y llama a onUpdate. */
function upload(t) {
  const img = t.image;
  if (img === null || img === undefined) return 'aviso';
  t.onUpdate?.(t);
  return img;
}
/**
 * Renderizador falso con la lógica de three r187 (WebGLTextures.setTexture2D / uploadTexture): el primer dibujo de cada
 * objeto Texture (o tras needsUpdate) lee texture.image; sin imagen avisa y no enlaza nada. Una textura de GPU por imagen
 * y muestreo; solo se sube (y dispara onUpdate) si es nueva o la imagen cambió de versión.
 */
function createFakeRenderer() {
  const props = new Map();
  const gpu = new Map(); // Source -> { keys: Set, version }
  return {
    draw(t) {
      const p = props.get(t) ?? {};
      props.set(t, p);
      if (!(t.version > 0 && p.version !== t.version)) return 'enlaza';
      const img = t.image;
      if (img === null || img === undefined) return 'aviso';
      let g = gpu.get(t.source);
      if (!g) gpu.set(t.source, (g = { keys: new Set(), version: undefined }));
      const key = textureUploadKey(t);
      const fresh = !g.keys.has(key);
      g.keys.add(key);
      p.version = t.version;
      if (!fresh && g.version === t.source.version) return 'enlaza';
      g.version = t.source.version;
      t.onUpdate?.(t);
      return 'sube';
    }
  };
}
const PH = { color: { ph: 'color' }, normal: { ph: 'normal' }, emissive: { ph: 'emissive' }, data: { ph: 'data' } };
/** Registro con descarga y decodificador falsos que se pueden controlar. */
function makeReleaser({ decodeDelay = null } = {}) {
  const st = { loads: [], decodes: 0, active: 0, maxActive: 0, reports: [], made: [] };
  const rel = createTextureReleaser({
    load: async (url) => {
      st.loads.push(url);
      return glbBytes(url);
    },
    decode: async (src) => {
      assert.ok(src.bytes.length > 100);
      st.decodes++;
      st.active++;
      st.maxActive = Math.max(st.maxActive, st.active);
      if (decodeDelay) await decodeDelay();
      else await new Promise((r) => setTimeout(r, 2));
      st.active--;
      const b = fakeBitmap('nuevo');
      st.made.push(b);
      return b;
    },
    placeholder: (kind) => PH[kind],
    report: (m) => st.reports.push(m)
  });
  return { rel, st };
}

test('dos texturas sobre la misma imagen y con el mismo muestreo: se suelta con la primera y la segunda solo enlaza', () => {
  const { rel, st } = makeReleaser();
  const r = createFakeRenderer();
  const bmp = fakeBitmap();
  const source = { data: bmp };
  const a = new FakeTexture(source, 'a');
  a.needsUpdate = true; // GLTFLoader
  const b = a.clone(); // p. ej. el clon de KHR_texture_transform que hace GLTFLoader antes de registrarlas
  rel.track(a, { url: 'nature/boulder.glb', image: 0 });
  rel.track(b, { url: 'nature/boulder.glb', image: 0 });
  assert.equal(rel.pendingCount(), 1);
  assert.equal(r.draw(a), 'sube');
  assert.equal(source.data, null, 'soltada sin esperar un onUpdate de b que three no da');
  assert.equal(bmp.closed, true);
  assert.equal(r.draw(b), 'enlaza', 'b lee la imagen en su primer dibujo pero solo enlaza la de la GPU');
  assert.equal(st.reports.length, 0, 'sin falso error de clon');
  assert.equal(source.data, null, 'ni se relee ni se queda la imagen');
  assert.equal(st.loads.length, 0);
  assert.ok(rel.isReleased(a) && rel.isReleased(b));
  assert.equal(r.draw(a), 'enlaza');
  assert.equal(r.draw(b), 'enlaza');
});

test('dos texturas sobre la misma imagen con distinto muestreo: three sube las dos y se suelta tras la segunda', () => {
  const { rel, st } = makeReleaser();
  const r = createFakeRenderer();
  const bmp = fakeBitmap();
  const source = { data: bmp };
  const c = new FakeTexture(source, 'c');
  const d = new FakeTexture(source, 'd');
  d.anisotropy = 8;
  c.needsUpdate = true;
  d.needsUpdate = true;
  rel.track(c, { url: 'nature/boulder.glb', image: 1 });
  rel.track(d, { url: 'nature/boulder.glb', image: 1 });
  assert.equal(r.draw(c), 'sube');
  assert.equal(source.data, bmp, 'd aún la necesita');
  assert.equal(r.draw(d), 'sube');
  assert.equal(source.data, null);
  assert.equal(rel.releasedCount(), 1);
  assert.equal(rel.pendingCount(), 0);
  assert.equal(st.reports.length, 0);
});

test('reproducción de la revisión con THREE.Texture: el clon hecho antes de registrar solo enlaza', async () => {
  const THREE = await import('three');
  const { rel, st } = makeReleaser();
  const r = createFakeRenderer();
  const a = new THREE.Texture(fakeBitmap());
  a.needsUpdate = true;
  const b = a.clone();
  rel.track(a, { url: 'nature/boulder.glb', image: 0 });
  rel.track(b, { url: 'nature/boulder.glb', image: 0 });
  assert.equal(r.draw(a), 'sube');
  assert.ok(rel.isReleased(a));
  assert.equal(r.draw(b), 'enlaza');
  assert.equal(st.reports.length, 0);
  // Si alguien la marca para subir de verdad (la imagen cambió de versión), entonces sí: relleno, aviso y relectura
  b.needsUpdate = true;
  assert.equal(r.draw(b), 'sube');
  assert.equal(st.reports.length, 1);
});

test('keepImage: una textura que se va a clonar o a dibujar en otro contexto conserva su imagen', () => {
  const { rel } = makeReleaser();
  const bmp = fakeBitmap();
  const t = new FakeTexture({ data: bmp });
  rel.track(t, { url: 'loot/medkit.glb', image: 0 });
  rel.keepImage(t);
  assert.equal(t.onUpdate, null);
  upload(t);
  assert.equal(t.source.data, bmp);
  assert.equal(bmp.closed, false);
  assert.equal(rel.pendingCount(), 0);
});

test('clonar ANTES de soltar: la imagen se queda (el clon la necesitará) y el clon sube bien', () => {
  const { rel, st } = makeReleaser();
  const bmp = fakeBitmap();
  const t = new FakeTexture({ data: bmp }, 'roca');
  rel.track(t, { url: 'nature/boulder.glb', image: 0 });
  const c = t.clone(); // mismo muestreo: aun así three la vuelve a subir (copy marca needsUpdate)
  assert.equal(c.version, 1);
  upload(t);
  assert.equal(upload(c), bmp, 'el clon tiene imagen');
  assert.equal(bmp.closed, false);
  assert.equal(st.reports.length, 0);
});

test('clonar DESPUÉS de soltar: error claro una vez, relleno al momento (sin aviso de three) y se relee del GLB', async () => {
  const { rel, st } = makeReleaser();
  const t = new FakeTexture({ data: fakeBitmap() }, 'roca_color');
  rel.track(t, { url: 'nature/boulder.glb', image: 0, kind: 'color' });
  upload(t);
  assert.ok(rel.isReleased(t));
  const c = t.clone();
  assert.equal(st.reports.length, 1);
  assert.match(st.reports[0], /roca_color/);
  assert.match(st.reports[0], /nature\/boulder\.glb/);
  assert.equal(upload(c), PH.color, 'color plano un momento, nunca null');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(st.decodes, 1);
  assert.equal(c.image.tag, 'nuevo');
  assert.ok(t.disposed >= 1 && c.disposed >= 1, 'se recrea la textura de la GPU a su tamaño');
  upload(c);
  upload(t);
  assert.equal(c.image.tag, 'nuevo', 'ya no se suelta');
  const c2 = t.clone();
  upload(c2);
  assert.equal(st.reports.length, 1, 'un solo error');
});

test('pedir subir una textura soltada (needsUpdate, otro contexto): relleno al momento, error una vez y relectura', async () => {
  const { rel, st } = makeReleaser();
  const t = new FakeTexture({ data: fakeBitmap() }, 'relieve');
  rel.track(t, { url: 'nature/boulder.glb', image: 1, kind: 'normal' });
  upload(t);
  t.needsUpdate = true;
  assert.equal(upload(t), PH.normal, 'normal plana, no negro');
  assert.equal(upload(t), PH.normal);
  assert.equal(st.reports.length, 1);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(t.image.tag, 'nuevo');
});

test('contexto WebGL recuperado: relleno al momento en todas, relectura 3 a la vez y un GLB leído una vez', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { rel, st } = makeReleaser({ decodeDelay: () => gate });
  const url = 'structures/finca_modular_v2.glb';
  const { json } = parseGlbContainer(glbBytes(url));
  const tex = [];
  for (let ti = 0; ti < json.textures.length; ti++) {
    const t = new FakeTexture({ data: fakeBitmap() }, `t${ti}`);
    rel.track(t, { url, image: gltfImageIndex(json, ti), kind: ti % 2 ? 'normal' : 'color' });
    tex.push(t);
  }
  assert.ok(tex.length > RESTORE_PARALLEL);
  for (const t of tex) upload(t);
  assert.equal(rel.releasedCount(), tex.length);

  const done = rel.restoreAll();
  // Antes de decodificar nada: ninguna sin imagen (three no avisa ni dibuja negro)
  for (const [i, t] of tex.entries()) assert.equal(t.image, i % 2 ? PH.normal : PH.color);
  for (const t of tex) assert.equal(upload(t), t.image, 'el relleno se sube y no se suelta');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(st.maxActive, RESTORE_PARALLEL, 'como mucho 3 a la vez');
  release();
  assert.equal(await done, tex.length);
  assert.deepEqual(st.loads, [url], 'el GLB se lee una vez');
  assert.equal(st.reports.length, 0, 'recuperar el contexto no es un error');
  for (const t of tex) {
    assert.equal(t.image.tag, 'nuevo');
    assert.ok(t.disposed >= 1);
    upload(t);
    assert.equal(t.source.data, null, 'se vuelve a soltar al subirla');
  }
  assert.ok(st.made.every((b) => b.closed));
});

test('restoreAll: las texturas aún sin soltar vuelven a contar sus subidas (las del contexto viejo no valen)', () => {
  const { rel } = makeReleaser();
  const source = { data: fakeBitmap() };
  const a = new FakeTexture(source, 'a');
  const b = new FakeTexture(source, 'b');
  b.anisotropy = 8;
  rel.track(a, { url: 'nature/boulder.glb', image: 0 });
  rel.track(b, { url: 'nature/boulder.glb', image: 0 });
  upload(a); // en el contexto viejo
  rel.restoreAll(); // contexto nuevo: hay que volver a subir a también
  upload(b);
  assert.ok(source.data, 'no se suelta solo con b: a aún no subió en el contexto nuevo');
  upload(a);
  assert.equal(source.data, null);
});

test('restoreAll dos veces seguidas: la relectura vieja se ignora y cierra sus imágenes', async () => {
  const gates = [];
  const { rel, st } = makeReleaser({ decodeDelay: () => new Promise((r) => gates.push(r)) });
  const t = new FakeTexture({ data: fakeBitmap() }, 'x');
  rel.track(t, { url: 'nature/boulder.glb', image: 0 });
  upload(t);
  const first = rel.restoreAll();
  await new Promise((r) => setTimeout(r, 5));
  const second = rel.restoreAll();
  await new Promise((r) => setTimeout(r, 5));
  for (const g of gates.splice(0)) g();
  const [n1, n2] = await Promise.all([first, second]);
  assert.equal(n1, 0, 'la primera llegó tarde');
  assert.equal(n2, 1);
  assert.equal(st.made.length, 2);
  assert.equal(st.made[0].closed, true, 'la imagen vieja se cerró');
  assert.equal(t.image, st.made[1]);
});

test('sin red al recuperar: no rompe nada, se quedan con el relleno', async () => {
  const rel = createTextureReleaser({
    load: async () => {
      throw new Error('sin red');
    },
    decode: async () => fakeBitmap(),
    placeholder: (kind) => PH[kind],
    report: () => {}
  });
  const t = new FakeTexture({ data: fakeBitmap() });
  rel.track(t, { url: 'nature/boulder.glb', image: 0 });
  upload(t);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await rel.restoreAll(), 0);
  } finally {
    console.warn = warn;
  }
  assert.equal(t.image, PH.color);
  assert.equal(upload(t), PH.color);
});

test('el muestreo que separa texturas es el de three r187 (WebGLTextures.getTextureCacheKey)', () => {
  const src = fs.readFileSync(new URL('../node_modules/three/src/renderers/webgl/WebGLTextures.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function getTextureCacheKey'), src.indexOf('return array.join();'));
  const fields = [...body.matchAll(/array\.push\( texture\.(\w+)/g)].map((m) => m[1]);
  assert.deepEqual(fields, ['wrapS', 'wrapT', 'wrapR', 'magFilter', 'minFilter', 'anisotropy', 'internalFormat', 'format', 'type', 'generateMipmaps', 'mipmapsAutoUpdate', 'premultiplyAlpha', 'flipY', 'unpackAlignment', 'colorSpace'],
    'si three cambia la clave, actualizar textureUploadKey');
  const t = new FakeTexture({ data: null });
  const u = new FakeTexture({ data: null });
  assert.equal(textureUploadKey(t), textureUploadKey(u));
  u.colorSpace = '';
  assert.notEqual(textureUploadKey(t), textureUploadKey(u));
  assert.equal(placeholderKindOf('map'), 'color');
  assert.equal(placeholderKindOf('normalMap'), 'normal');
  assert.equal(placeholderKindOf('emissiveMap'), 'emissive');
  assert.equal(placeholderKindOf('roughnessMap'), 'data');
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

test('con THREE.Texture de verdad: clon registrado, imagen de relleno y version de three al recuperarla', async () => {
  const THREE = await import('three');
  const { rel, st } = makeReleaser();
  const t = new THREE.Texture(fakeBitmap());
  t.name = 'real';
  t.needsUpdate = true;
  rel.track(t, { url: 'nature/boulder.glb', image: 0 });
  t.onUpdate(t); // three la subió
  assert.equal(t.source.data, null);
  const v = t.version;
  const c = t.clone();
  assert.ok(c instanceof THREE.Texture);
  assert.equal(c.source, t.source);
  assert.equal(c.image, PH.color, 'el clon recibe el relleno al leer la imagen');
  assert.equal(st.reports.length, 1);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c.image.tag, 'nuevo');
  assert.ok(t.version > v, 'three la vuelve a subir');
  // three r187 sigue leyendo la imagen por su accesor de siempre (Texture.prototype.image)
  assert.equal(Object.getOwnPropertyDescriptor(THREE.Texture.prototype, 'image') !== undefined, true);
});

test('contexto recuperado: el aviso de dispose del contexto muerto se quita antes de recrear la textura', async () => {
  const THREE = await import('three');
  const { rel } = makeReleaser();
  const t = new THREE.Texture(fakeBitmap());
  let oldContextDeletes = 0;
  t.addEventListener('dispose', () => oldContextDeletes++); // WebGLTextures del contexto perdido
  rel.track(t, { url: 'nature/boulder.glb', image: 0 });
  t.onUpdate(t);
  const done = rel.restoreAll();
  let newContextDeletes = 0;
  t.addEventListener('dispose', () => newContextDeletes++); // el contexto nuevo sube el relleno
  await done;
  assert.equal(oldContextDeletes, 0, 'nada se borra en el contexto muerto');
  assert.equal(newContextDeletes, 1, 'la del relleno sí se recrea a su tamaño');
});

test('relectura de varios GLB a la vez: cada uno se lee una sola vez aunque sus imágenes se crucen entre trabajos', async () => {
  const { rel, st } = makeReleaser();
  const urls = ['nature/boulder.glb', 'structures/mirador.glb'];
  const tex = [];
  for (let i = 0; i < 3; i++) {
    for (const url of urls) {
      const t = new FakeTexture({ data: fakeBitmap() }, `${url}#${i}`);
      rel.track(t, { url, image: i % parseGlbContainer(glbBytes(url)).json.images.length });
      upload(t);
      tex.push(t);
    }
  }
  assert.equal(await rel.restoreAll(), tex.length);
  assert.deepEqual([...st.loads].sort(), [...urls].sort());
});
