// tools/build_weapon_anims.mjs
// Clips de armas del soldado generados con Meshy (rig del soldado + biblioteca de animaciones de Meshy) ->
// client/assets/models/characters/soldier_weapons.anim.glb: solo esqueleto y animaciones, cada clip recortado al
// tramo útil y con su nombre de juego (como soldier_moves.anim.glb). El juego los adapta a cada cuerpo
// (client/js/player/clipRetarget.js).
//
// Uso: node tools/build_weapon_anims.mjs <carpeta con los GLB de Meshy> [salida]
//   Los GLB de entrada son las descargas de `meshy animate` (result.animation_glb_url) con los nombres de abajo.
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

/**
 * file: descarga de Meshy (acción de su biblioteca entre paréntesis); from/to: tramo (s); reverse: al revés;
 * inPlace: se quita el avance horizontal de la cadera (el juego mueve al personaje), conservando el balanceo.
 */
export const WEAPON_ANIM_SOURCES = Object.freeze([
  { file: 'machete_slash.glb', name: 'machete_slash', from: 0, to: 1.53 }, // 219 Right-hand Sword Slash
  { file: 'machete_chop.glb', name: 'machete_chop', from: 3.8, to: 5.3 }, // 237 Charged Axe Chop: levantar y bajar
  { file: 'throw_overhand.glb', name: 'throw_overhand', from: 0.2, to: 2.2 }, // 421 Over Shoulder Throw (sin cubrirse)
  { file: 'place_side.glb', name: 'place_mine', from: 0.3, to: 3.6 }, // 274 Crouch Pick Up Place Side: agacharse y dejar
  { file: 'kneel_one_knee.glb', name: 'kneel_down', from: 0, to: 1.6, reverse: true }, // 365 Kneel on One Knee and Stand
  { file: 'kneel_reload.glb', name: 'kneel_reload', from: 0, to: 6.9 }, // 165 Kneeling Reload
  { file: 'carry_heavy.glb', name: 'carry_heavy', from: 0, to: 0.967 }, // 610 Carry Heavy Cannon Forward (en el sitio)
  // Cuerpo a tierra: pose de tendido con el fusil (se congela en 0 s) y arrastrarse (al revés y sin avance de cadera)
  { file: 'prone_reload.glb', name: 'prone_idle', from: 0, to: 0.5 }, // 168 Prone Reload: primer instante, fusil al frente
  { file: 'crawl_backward.glb', name: 'prone_crawl', from: 0, to: 1, reverse: true, inPlace: true } // 549 Crawl Backward
]);

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** Claves dentro de [from, to] (más los extremos interpolados), con el tiempo desde 0; al revés si se pide. */
function trimSampler(times, values, stride, from, to, reverse, isQuat) {
  const outT = [];
  const outV = [];
  const sample = (t) => {
    let i = 0;
    while (i < times.length - 1 && times[i + 1] < t) i++;
    const j = Math.min(times.length - 1, i + 1);
    const span = times[j] - times[i];
    const k = span > 1e-6 ? Math.min(1, Math.max(0, (t - times[i]) / span)) : 0;
    const v = [];
    for (let c = 0; c < stride; c++) v.push(values[i * stride + c] * (1 - k) + values[j * stride + c] * k);
    if (isQuat) {
      const l = Math.hypot(...v) || 1;
      for (let c = 0; c < stride; c++) v[c] /= l;
    }
    return v;
  };
  const push = (t, v) => { outT.push(t); outV.push(...v); };
  push(from, sample(from));
  for (let i = 0; i < times.length; i++) {
    if (times[i] > from + 1e-4 && times[i] < to - 1e-4) push(times[i], Array.from(values.slice(i * stride, i * stride + stride)));
  }
  push(to, sample(to));
  const n = outT.length;
  const T = new Float32Array(n);
  const V = new Float32Array(n * stride);
  for (let i = 0; i < n; i++) {
    const src = reverse ? n - 1 - i : i;
    T[i] = reverse ? to - outT[src] : outT[src] - from;
    for (let c = 0; c < stride; c++) V[i * stride + c] = outV[src * stride + c];
  }
  return { T, V };
}

/** Avance lineal de la cadera en X/Z (del primer al último fotograma) restado: el clip queda en el sitio y en bucle. */
function removeHorizontalDrift(T, V) {
  const n = T.length;
  if (n < 2) return;
  const dur = T[n - 1] - T[0] || 1;
  const dx = V[(n - 1) * 3] - V[0];
  const dz = V[(n - 1) * 3 + 2] - V[2];
  for (let i = 0; i < n; i++) {
    const k = (T[i] - T[0]) / dur;
    V[i * 3] -= dx * k;
    V[i * 3 + 2] -= dz * k;
  }
}

const [srcDir, outArg] = process.argv.slice(2);
if (!srcDir) {
  console.error('Uso: node tools/build_weapon_anims.mjs <carpeta con los GLB de Meshy> [salida]');
  process.exit(1);
}
const outPath = outArg || path.resolve('client/assets/models/characters/soldier_weapons.anim.glb');

// Documento de salida: el esqueleto del primer archivo, sin malla, piel ni texturas
const out = await io.read(path.join(srcDir, WEAPON_ANIM_SOURCES[0].file));
const root = out.getRoot();
for (const a of root.listAnimations()) a.dispose();
for (const n of root.listNodes()) {
  if (n.getMesh()) n.setMesh(null);
  if (n.getSkin()) n.setSkin(null);
}
for (const n of root.listNodes()) if (!n.getMesh() && !n.listChildren().length && !/^[A-Za-z]/.test(n.getName())) n.dispose();
const nodes = new Map(root.listNodes().map((n) => [n.getName(), n]));
const buffer = root.listBuffers()[0] || out.createBuffer();

for (const spec of WEAPON_ANIM_SOURCES) {
  const src = await io.read(path.join(srcDir, spec.file));
  const anim = src.getRoot().listAnimations()[0];
  if (!anim) throw new Error(`${spec.file}: sin animación`);
  const dst = out.createAnimation(spec.name);
  for (const ch of anim.listChannels()) {
    const target = nodes.get(ch.getTargetNode()?.getName());
    const pathName = ch.getTargetPath();
    if (!target || pathName === 'scale') continue; // escala constante: no aporta
    const sampler = ch.getSampler();
    const input = sampler.getInput();
    const output = sampler.getOutput();
    const stride = output.getElementSize();
    const { T, V } = trimSampler(input.getArray(), output.getArray(), stride, spec.from, Math.min(spec.to, input.getMax([])[0]), spec.reverse, pathName === 'rotation');
    if (spec.inPlace && pathName === 'translation' && target.getName() === 'Hips') removeHorizontalDrift(T, V);
    const s = out.createAnimationSampler()
      .setInput(out.createAccessor().setType('SCALAR').setArray(T).setBuffer(buffer))
      .setOutput(out.createAccessor().setType(output.getType()).setArray(V).setBuffer(buffer))
      .setInterpolation('LINEAR');
    dst.addSampler(s).addChannel(out.createAnimationChannel().setTargetNode(target).setTargetPath(pathName).setSampler(s));
  }
  console.log(spec.name, `${(spec.to - spec.from).toFixed(2)} s`, spec.reverse ? '(al revés)' : '');
}

await out.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(outPath, out);
console.log('->', outPath);
