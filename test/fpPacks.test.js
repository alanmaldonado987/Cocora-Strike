// test/fpPacks.test.js
// Packs de primera persona (brazos + arma animados, tools/import_fp_pack.mjs): cada ranura de
// client/assets/models/fp/packs.json trae su GLB ligero con los clips de juego, la pose de la cámara del animador y
// la boca y la línea de mira del arma del pack medidas en el espacio del rig (metros, cámara en el origen mirando a -Z).
// Los packs de arma blanca ("melee", ranura fists) traen en su lugar la hoja medida y el instante del golpe de cada clip.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { sliceTrack, sampleTrack, activeSpan, principalAxes, compose, decomposeUniform, apply, mul, invert } from '../tools/lib/fpPackMath.mjs';

const FP_DIR = new URL('../client/assets/models/fp/', import.meta.url);
const MAX_BYTES = 3 * 1024 * 1024;
/**
 * Clips de juego (y las fases de las recargas cartucho a cartucho y de revólver, ver fpPackState.reloadPhases; y los
 * golpes de arma blanca, fpMelee.js).
 */
const GAME_CLIPS = new Set(['draw', 'idle', 'fire', 'reload', 'reload_empty', 'holster', 'inspect',
  'reload_start', 'reload_insert', 'reload_end', 'reload_pump', 'reload_open', 'reload_close',
  'slash', 'slash2', 'stab', 'jab']);
/** Ranuras con pack: las 7 armas de fuego principales y el arma blanca (machete). */
const REQUIRED = ['assault_rifle', 'rifle', 'pistol', 'revolver', 'shotgun', 'smg', 'sniper', 'fists'];

/**
 * Distancia alza -> punto de mira (m) por ranura: pistola y revólver cortos; en el francotirador es el tramo medido del
 * eje del tubo de su mira telescópica; en la escopeta, del aro (al final del cajón) al punto de la boca; el resto, fusiles.
 */
const SIGHT_RADIUS = { pistol: [0.12, 0.3], revolver: [0.15, 0.35], sniper: [0.1, 0.45], shotgun: [0.5, 0.9] };
/** Fases que necesita cada recarga por fases (si el pack trae reload_insert). */
const PHASES = { shotgun: ['reload_start', 'reload_insert', 'reload_end', 'reload_pump'], revolver: ['reload_open', 'reload_insert', 'reload_close'] };

const packs = JSON.parse(fs.readFileSync(new URL('packs.json', FP_DIR), 'utf8'));

/** GLB de una ranura con GLTFLoader (en Node las imágenes se cambian por texturas vacías). */
async function loadPack(file) {
  const buf = fs.readFileSync(new URL(file, FP_DIR));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  return loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

const isVec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

/** JSON y bloque binario de un GLB. */
function readGlb(file) {
  const b = fs.readFileSync(new URL(file, FP_DIR));
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  return { json, bin: b.subarray(binStart + 8, binStart + 8 + b.readUInt32LE(binStart)) };
}

/** Ancho y alto de una imagen JPEG o PNG. */
function imageSize(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  for (let i = 2; i < buf.length;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xc3) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error('imagen sin tamaño');
}

const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tol;

test('packs.json: trae las ranuras de esta fase', () => {
  for (const slot of REQUIRED) assert.ok(packs.slots?.[slot], `falta la ranura ${slot}`);
});

for (const [slot, pack] of Object.entries(packs.slots ?? {})) {
  test(`${slot}: GLB ligero con sus clips de juego`, async () => {
    const bytes = fs.statSync(new URL(pack.file, FP_DIR)).size;
    assert.ok(bytes <= MAX_BYTES, `${pack.file}: ${(bytes / 1048576).toFixed(2)} MB`);
    const gltf = await loadPack(pack.file);
    const clips = new Map(gltf.animations.map((c) => [c.name, c]));
    const listed = Object.entries(pack.clips ?? {});
    assert.ok(listed.length > 0, 'sin clips');
    // Quieto y recarga siempre (el AKM solo trae recarga: sacar y disparo se completan por código en el cliente); las
    // armas blancas, quieto, sacar y al menos un golpe con su instante de impacto dentro del clip
    const required = pack.melee ? ['idle', 'draw'] : ['idle', 'reload'];
    for (const name of required) assert.ok(pack.clips[name] > 0, `${slot}: falta el clip ${name}`);
    if (pack.melee) {
      const hits = Object.entries(pack.melee.impacts ?? {});
      assert.ok(hits.length > 0, `${slot}: sin golpes`);
      for (const [name, t] of hits) assert.ok(t > 0 && t < pack.clips[name], `${slot}/${name}: impacto ${t} fuera del clip`);
    }
    for (const [name, duration] of listed) {
      assert.ok(GAME_CLIPS.has(name), `${slot}: clip ${name} no es un nombre de juego`);
      const clip = clips.get(name);
      assert.ok(clip, `${slot}: el GLB no trae el clip ${name}`);
      assert.ok(clip.duration > 0, `${slot}/${name}: duración 0`);
      assert.ok(Math.abs(clip.duration - duration) < 0.02, `${slot}/${name}: ${clip.duration} s en el GLB, ${duration} s en packs.json`);
    }
    // Recarga por fases (escopeta, revólver): con el clip de un cartucho, todas las fases de su recarga
    if (pack.clips.reload_insert > 0) {
      for (const name of PHASES[slot] ?? []) assert.ok(pack.clips[name] > 0, `${slot}: recarga por fases sin ${name}`);
    }
    // Las piezas del arma que la recarga mueve existen con ese nombre
    for (const [part, name] of Object.entries(pack.parts ?? {})) {
      if (name) assert.ok(gltf.scene.getObjectByName(name), `${slot}: falta el nodo ${name} (${part})`);
    }
    assert.ok(gltf.scene.getObjectByName(pack.weapon.node), `${slot}: falta el nodo del arma ${pack.weapon.node}`);
    assert.ok(pack.author && pack.license && pack.url, `${slot}: faltan los créditos`);
  });

  test(`${slot}: cámara, boca y línea de mira en el espacio del rig`, async () => {
    const cam = pack.camera ?? {};
    const hasPose = isVec(cam.position) && isVec(cam.quaternion, 4);
    let hasNode = false;
    if (cam.node) hasNode = !!(await loadPack(pack.file)).scene.getObjectByName(cam.node);
    assert.ok(hasPose || hasNode, `${slot}: sin pose ni nodo de cámara`);
    if (pack.melee) {
      // Arma blanca: la hoja delante de la cámara, de la guarda hacia la punta (35 cm a 1.2 m) y su eje y filo unitarios
      const { rig, local, length } = pack.melee.blade;
      for (const k of ['grip', 'guard', 'tip']) assert.ok(isVec(rig[k]) && rig[k][2] < 0, `${slot}: hoja ${k} ${rig[k]}`);
      for (const k of ['pommel', 'grip', 'guard', 'tip', 'axis', 'edge']) assert.ok(isVec(local[k]), `${slot}: melee.blade.local.${k}`);
      assert.ok(length > 0.15 && length < 1.2, `${slot}: hoja de ${length} m`);
      assert.ok(Math.abs(Math.hypot(...local.axis) - 1) < 1e-6 && Math.abs(Math.hypot(...local.edge) - 1) < 1e-6);
      assert.ok(Math.abs(local.axis.reduce((s, x, k) => s + x * local.edge[k], 0)) < 1e-6, `${slot}: eje y filo no perpendiculares`);
      return;
    }
    assert.ok(isVec(pack.muzzle), `${slot}: boca`);
    assert.ok(isVec(pack.sight?.rear) && isVec(pack.sight?.front), `${slot}: línea de mira`);
    // Delante de la cámara (que mira a -Z), en orden alza -> punto de mira -> boca, abajo y a la derecha en reposo
    const [rear, front, muzzle] = [pack.sight.rear, pack.sight.front, pack.muzzle];
    assert.ok(rear[2] < 0 && front[2] < rear[2] && muzzle[2] <= front[2] + 0.01, `${slot}: orden en z ${rear[2]} ${front[2]} ${muzzle[2]}`);
    assert.ok(muzzle[0] > 0 && muzzle[1] < 0, `${slot}: la boca debería quedar abajo a la derecha (${muzzle})`);
    // Línea de mira: 0.3-0.8 m entre alza y punto de mira en un fusil (SIGHT_RADIUS para las demás)
    const d = Math.hypot(front[0] - rear[0], front[1] - rear[1], front[2] - rear[2]);
    const [dMin, dMax] = SIGHT_RADIUS[slot] ?? [0.3, 0.8];
    assert.ok(d > dMin && d < dMax, `${slot}: alza a punto de mira ${d.toFixed(3)} m`);
    // También en el espacio del nodo del arma, para seguirla mientras se anima
    for (const k of ['muzzle', 'rear', 'front']) assert.ok(isVec(pack.weapon.local?.[k]), `${slot}: weapon.local.${k}`);
  });

  test(`${slot}: las medidas de packs.json corresponden al GLB (pose de reposo = idle)`, async () => {
    // weapon.local llevado al rig con la matriz de mundo del nodo del arma en el GLB cargado: si packs.json quedara
    // viejo frente al GLB (otra escala, otra pose), no coincidiría
    const gltf = await loadPack(pack.file);
    gltf.scene.updateMatrixWorld(true);
    const weapon = gltf.scene.getObjectByName(pack.weapon.node);
    const toRig = (v) => weapon.localToWorld(new THREE.Vector3(...v)).toArray();
    const L = pack.weapon.local;
    const B = pack.melee?.blade;
    const pairs = B
      ? [['hoja.grip', B.local.grip, B.rig.grip], ['hoja.guard', B.local.guard, B.rig.guard], ['hoja.tip', B.local.tip, B.rig.tip]]
      : [['muzzle', L.muzzle, pack.muzzle], ['rear', L.rear, pack.sight.rear], ['front', L.front, pack.sight.front]];
    if (pack.rail) pairs.push(['rail.from', L.rail.from, pack.rail.from], ['rail.to', L.rail.to, pack.rail.to]);
    for (const [name, local, rig] of pairs) {
      const got = toRig(local);
      assert.ok(near(got, rig, 0.0015), `${slot}: ${name} del GLB ${got.map((x) => x.toFixed(4))} vs packs.json ${rig}`);
    }
    // La escala anotada es la del nodo raíz del rig
    const rigRoot = gltf.scene.getObjectByName('fp_rig');
    assert.ok(Math.abs(rigRoot.scale.x - pack.scale) <= 1e-5 * pack.scale, `${slot}: escala ${rigRoot.scale.x} vs ${pack.scale}`);
  });

  test(`${slot}: texturas (color ≤ 1024 px, relieve y metal/rugosidad ≤ 512 px) y compresión meshopt`, () => {
    const { json, bin } = readGlb(pack.file);
    assert.ok(json.extensionsUsed?.includes('EXT_meshopt_compression'), `${slot}: sin EXT_meshopt_compression`);
    const limit = new Map(); // índice de imagen -> lado máximo permitido
    const use = (info, px) => {
      if (!info) return;
      const img = json.textures[info.index].source;
      limit.set(img, Math.min(px, limit.get(img) ?? Infinity));
    };
    for (const m of json.materials ?? []) {
      use(m.pbrMetallicRoughness?.baseColorTexture, 1024);
      use(m.pbrMetallicRoughness?.metallicRoughnessTexture, 512);
      use(m.normalTexture, 512);
      use(m.occlusionTexture, 512);
      use(m.emissiveTexture, 512);
    }
    assert.ok(limit.size > 0, `${slot}: sin texturas`);
    for (const [img, px] of limit) {
      const view = json.bufferViews[json.images[img].bufferView];
      const [w, h] = imageSize(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
      assert.ok(Math.max(w, h) <= px, `${slot}: imagen ${img} de ${w}x${h} (máx. ${px})`);
    }
  });
}

test('fpPackMath: recortar una pista conserva el valor en los bordes y empieza en 0', () => {
  const times = [0, 1, 2, 3];
  const values = [0, 10, 20, 30];
  const out = sliceTrack(times, values, 1, 0.5, 2.5, false);
  assert.deepEqual(Array.from(out.times), [0, 0.5, 1.5, 2]);
  assert.deepEqual(Array.from(out.values), [5, 10, 20, 25]);
  // Cuaterniones: interpolación esférica, resultado unitario
  const q = sampleTrack([0, 1], [0, 0, 0, 1, 0, Math.SQRT1_2, 0, Math.SQRT1_2], 4, 0.5, true);
  assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-6);
  assert.ok(Math.abs(q[1] - Math.sin(Math.PI / 8)) < 1e-6);
});

test('fpPackMath: ejes principales y matriz raíz (giro + escala uniforme) ida y vuelta', () => {
  const pts = [];
  for (let i = 0; i <= 100; i++) pts.push([0.01 * Math.sin(i), 0.05 * Math.cos(i * 0.7), -0.5 + i * 0.01]);
  const { axes } = principalAxes(pts);
  assert.ok(Math.abs(Math.abs(axes[0][2]) - 1) < 1e-3, `eje largo ${axes[0]}`);
  const q = [0.1, -0.3, 0.2, 0.9].map((x, _, a) => x / Math.hypot(...a));
  const m = compose([1, 2, 3], q, 0.03);
  const d = decomposeUniform(m);
  assert.ok(Math.abs(d.s - 0.03) < 1e-9 && d.t.every((x, k) => Math.abs(x - [1, 2, 3][k]) < 1e-9));
  assert.ok(Math.abs(Math.abs(d.q.reduce((s, x, k) => s + x * q[k], 0)) - 1) < 1e-9);
  const p = apply(mul(invert(m), m), [0.3, -0.2, 0.7]);
  assert.ok(p.every((x, k) => Math.abs(x - [0.3, -0.2, 0.7][k]) < 1e-9));
});

test('fpPackMath: tramo activo de una pista (sin las colas quietas)', () => {
  const times = [0, 1, 2, 3, 4, 5];
  const values = [7, 7, 8, 9, 9, 9];
  assert.deepEqual(activeSpan(times, values, 1), [1, 3]);
  assert.equal(activeSpan([0, 1], [2, 2], 1), null);
});
