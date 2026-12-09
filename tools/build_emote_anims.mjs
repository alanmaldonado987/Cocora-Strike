// tools/build_emote_anims.mjs
// Gestos (bailes y demás) generados con Meshy -> client/assets/models/characters/emotes.anim.glb: esqueleto y clips.
//
// Los clips salen de `meshy animate` sobre un rig de Meshy (biblioteca de animaciones o text-to-motion). Ese rig no es
// el del soldado, así que el archivo conserva sus nodos (esqueleto en reposo): el juego lee de ahí el reposo de los
// clips (por el nombre de cada hueso: el compresor quita el skin sin malla) y los adapta a cada cuerpo con
// clipRetarget.js, igual que los del soldado.
// Por clip: tramo útil, cadera sin el desplazamiento por el suelo (se conserva el balanceo: se resta solo la deriva
// lenta) y, en los que se repiten, el final empalmado con el principio para que el bucle no salte.
//
// Uso: node tools/build_emote_anims.mjs <carpeta con los GLB de Meshy> [salida]
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

/**
 * file: descarga de `meshy animate` (result.animation_glb_url); name: id del gesto (shared/emotes.js);
 * from/to: tramo (s); loop: se empalma el final con el principio.
 */
export const EMOTE_ANIM_SOURCES = Object.freeze([
  { file: 'salsa.glb', name: 'emote_salsa', from: 0, to: 7.9, loop: true }, // text-to-motion
  { file: 'vallenato.glb', name: 'emote_vallenato', from: 0, to: 7.9, loop: true }, // text-to-motion
  { file: 'caballito.glb', name: 'emote_caballito', from: 0, to: 10.1, loop: true }, // 74 Gangnam Groove
  { file: 'fumar2.glb', name: 'emote_fumar', from: 0, to: 9.97, loop: false }, // text-to-motion: sacar, prender, 2 caladas
  { file: 'raya.glb', name: 'emote_raya', from: 0, to: 5.9, loop: false } // text-to-motion
]);

/** Segundos de la deriva que se resta a la cadera (media móvil) y del empalme del bucle. */
const DRIFT_WINDOW_S = 1.2;
const LOOP_BLEND_S = 0.45;
/** Fotogramas por segundo de los clips (los de Meshy vienen a 30: a 20 pesan menos y el baile se ve igual). */
const SAMPLE_FPS = 20;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** Valor interpolado de un muestreo en el tiempo t. */
function sampleAt(times, values, stride, t, isQuat) {
  let i = 0;
  while (i < times.length - 1 && times[i + 1] < t) i++;
  const j = Math.min(times.length - 1, i + 1);
  const span = times[j] - times[i];
  const k = span > 1e-6 ? Math.min(1, Math.max(0, (t - times[i]) / span)) : 0;
  const a = values.slice(i * stride, i * stride + stride);
  const b = values.slice(j * stride, j * stride + stride);
  if (isQuat && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0) for (let c = 0; c < 4; c++) b[c] = -b[c];
  const v = [];
  for (let c = 0; c < stride; c++) v.push(a[c] * (1 - k) + b[c] * k);
  if (isQuat) {
    const l = Math.hypot(...v) || 1;
    for (let c = 0; c < stride; c++) v[c] /= l;
  }
  return v;
}

/** Remuestreo a SAMPLE_FPS entre from y to, con el tiempo desde 0. */
function resample(times, values, stride, from, to, isQuat) {
  const n = Math.max(2, Math.round((to - from) * SAMPLE_FPS) + 1);
  const T = new Float32Array(n);
  const V = new Float32Array(n * stride);
  for (let i = 0; i < n; i++) {
    const t = from + ((to - from) * i) / (n - 1);
    T[i] = t - from;
    V.set(sampleAt(times, values, stride, t, isQuat), i * stride);
  }
  return { T, V };
}

/** Cadera en el sitio: a X/Z se le resta su media móvil (la deriva por el suelo) y se deja en la posición inicial. */
function removeHipsDrift(T, V) {
  const n = T.length;
  const dt = T[1] - T[0] || 1 / SAMPLE_FPS;
  const half = Math.max(1, Math.round(DRIFT_WINDOW_S / dt / 2));
  const x0 = V[0];
  const z0 = V[2];
  const sx = new Float32Array(n);
  const sz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let ax = 0, az = 0, c = 0;
    for (let k = Math.max(0, i - half); k <= Math.min(n - 1, i + half); k++) { ax += V[k * 3]; az += V[k * 3 + 2]; c++; }
    sx[i] = ax / c;
    sz[i] = az / c;
  }
  for (let i = 0; i < n; i++) {
    V[i * 3] = V[i * 3] - sx[i] + x0;
    V[i * 3 + 2] = V[i * 3 + 2] - sz[i] + z0;
  }
}

/** Últimos LOOP_BLEND_S segundos llevados poco a poco hacia el primer fotograma (bucle sin salto). */
function blendLoopEnd(T, V, stride, isQuat) {
  const n = T.length;
  const end = T[n - 1];
  const first = V.slice(0, stride);
  for (let i = 0; i < n; i++) {
    const w = (T[i] - (end - LOOP_BLEND_S)) / LOOP_BLEND_S;
    if (w <= 0) continue;
    const k = Math.min(1, w) ** 2 * (3 - 2 * Math.min(1, w)); // suavizado
    const b = Array.from(first);
    if (isQuat) {
      let d = 0;
      for (let c = 0; c < 4; c++) d += V[i * 4 + c] * b[c];
      if (d < 0) for (let c = 0; c < 4; c++) b[c] = -b[c];
    }
    for (let c = 0; c < stride; c++) V[i * stride + c] = V[i * stride + c] * (1 - k) + b[c] * k;
    if (isQuat) {
      const l = Math.hypot(V[i * 4], V[i * 4 + 1], V[i * 4 + 2], V[i * 4 + 3]) || 1;
      for (let c = 0; c < 4; c++) V[i * 4 + c] /= l;
    }
  }
}

const [srcDir, outArg] = process.argv.slice(2);
if (!srcDir) {
  console.error('Uso: node tools/build_emote_anims.mjs <carpeta con los GLB de Meshy> [salida]');
  process.exit(1);
}
const outPath = outArg || path.resolve('client/assets/models/characters/emotes.anim.glb');

// Base: el primer GLB sin malla ni materiales; quedan los nodos del esqueleto en su pose de reposo
const out = await io.read(path.join(srcDir, EMOTE_ANIM_SOURCES[0].file));
const root = out.getRoot();
for (const a of root.listAnimations()) a.dispose();
for (const n of root.listNodes()) {
  if (n.getMesh()) n.setMesh(null);
  if (n.getSkin()) n.setSkin(null);
}
for (const m of root.listMeshes()) {
  for (const p of m.listPrimitives()) p.dispose();
  m.dispose();
}
for (const m of root.listMaterials()) m.dispose();
for (const t of root.listTextures()) t.dispose();
for (const n of root.listNodes()) if (!n.listChildren().length && !root.listSkins().some((s) => s.listJoints().includes(n)) && n.getName() !== 'Armature') n.dispose();
const nodes = new Map(root.listNodes().map((n) => [n.getName(), n]));
const buffer = root.listBuffers()[0] || out.createBuffer();

for (const spec of EMOTE_ANIM_SOURCES) {
  const src = await io.read(path.join(srcDir, spec.file));
  const anim = src.getRoot().listAnimations()[0];
  if (!anim) throw new Error(`${spec.file}: sin animación`);
  const dst = out.createAnimation(spec.name);
  for (const ch of anim.listChannels()) {
    const target = nodes.get(ch.getTargetNode()?.getName());
    const pathName = ch.getTargetPath();
    if (!target || pathName === 'scale') continue;
    if (pathName === 'translation' && target.getName() !== 'Hips') continue; // longitudes de hueso: las del cuerpo
    const sampler = ch.getSampler();
    const input = sampler.getInput().getArray();
    const output = sampler.getOutput();
    const stride = output.getElementSize();
    const isQuat = pathName === 'rotation';
    const to = Math.min(spec.to, input[input.length - 1]);
    const { T, V } = resample(input, output.getArray(), stride, spec.from, to, isQuat);
    if (pathName === 'translation') removeHipsDrift(T, V);
    if (spec.loop) blendLoopEnd(T, V, stride, isQuat);
    const s = out.createAnimationSampler()
      .setInput(out.createAccessor().setType('SCALAR').setArray(T).setBuffer(buffer))
      .setOutput(out.createAccessor().setType(output.getType()).setArray(V).setBuffer(buffer))
      .setInterpolation('LINEAR');
    dst.addSampler(s).addChannel(out.createAnimationChannel().setTargetNode(target).setTargetPath(pathName).setSampler(s));
  }
  console.log(spec.name, `${(spec.to - spec.from).toFixed(1)} s`, spec.loop ? '(bucle)' : '(una vez)');
}

for (const acc of root.listAccessors()) if (!acc.listParents().some((p) => p !== root)) acc.dispose();
await out.transform(dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(outPath, out);
console.log('->', outPath);
