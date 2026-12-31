// tools/build_zombie_beasts.mjs
// Arma los .glb de los zombis de cuatro patas (Modo Zombie) a partir de lo que deja Meshy con el esqueleto de
// cuadrúpedo: la malla con huesos y los clips de andar y correr que trae el rigging (walk.glb, run.glb) y los de la
// biblioteca pedidos en un solo archivo (anim.glb, en el orden idle, zarpazo, dead, alert). El zarpazo se descarta: los
// ataques de esa biblioteca levantan al animal sobre las patas traseras, y la mordida la hace por código
// client/js/player/zombieBeast.js. Un archivo por bestia con todos los clips, textura a 1024 px y compresión meshopt,
// como tools/build_fauna.mjs.
// Uso: node tools/build_zombie_beasts.mjs <carpeta con una subcarpeta por id> [--ids grimfang,acechador]
//   p. ej. node tools/build_zombie_beasts.mjs meshy_output/zombis-comunidad --ids grimfang
// Salida: client/assets/models/zombies/<id>_rig.glb (los dibuja client/js/player/zombieBeast.js)

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

/** Clips de anim.glb, en el orden en que se pidieron a Meshy (`--action-ids 1251,1196,1250,1249`); null se descarta. */
const LIBRARY_CLIPS = ['idle', null, 'dead', 'alert'];
const srcDir = process.argv[2];
if (!srcDir) throw new Error('Falta la carpeta con las subcarpetas de Meshy');
const idsArg = process.argv.indexOf('--ids');
const outDir = 'client/assets/models/zombies';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const ids = idsArg > 0
  ? process.argv[idsArg + 1].split(',')
  : fs.readdirSync(srcDir).filter((d) => fs.existsSync(path.join(srcDir, d, 'walk.glb')) && fs.existsSync(path.join(srcDir, d, 'anim.glb')));

/** q1 * q2 (cuaterniones [x, y, z, w]). */
function mulQuat([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Gira el vector v con el cuaternión q. */
function rotateVec(q, v) {
  return mulQuat(mulQuat(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);
}

/**
 * El giro que la armadura del archivo de origen lleva de más respecto a la del destino. Los clips de la biblioteca
 * de Meshy a veces vienen con la armadura girada 90° en X (y el hueso raíz girado al revés, en el marco de esa
 * armadura): copiados tal cual sobre el esqueleto del rigging, que no lleva ese giro, levantan al animal de manos.
 * Las pistas del hueso raíz se pasan al marco del destino con este giro; los demás huesos son relativos a su padre.
 * @returns {number[] | null} cuaternión, o null si las armaduras coinciden
 */
function armatureFix(srcRoot, dstRoot, rootName) {
  const parentOf = (root) => root.listNodes().find((n) => n.getName() === rootName)?.getParentNode?.();
  const src = parentOf(srcRoot)?.getRotation() ?? [0, 0, 0, 1];
  const dst = parentOf(dstRoot)?.getRotation() ?? [0, 0, 0, 1];
  const fix = mulQuat([-dst[0], -dst[1], -dst[2], dst[3]], src);
  return Math.abs(fix[3]) > 0.99999 ? null : fix;
}

/** Copia a `doc` los clips de otro archivo con el mismo esqueleto, emparejando los huesos por nombre. */
async function copyClips(doc, otherFile, names) {
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
  const other = await io.read(otherFile);
  const rootJoint = root.listSkins()[0].listJoints()[0];
  const fix = armatureFix(other.getRoot(), root, rootJoint.getName());
  if (fix) console.log(`  ${path.basename(otherFile)}: armadura girada ${(2 * Math.acos(fix[3]) * 180 / Math.PI).toFixed(0)}°; se corrige la raíz`);
  other.getRoot().listAnimations().forEach((src, k) => {
    const name = names[k];
    if (!name) return;
    const anim = doc.createAnimation(name);
    const samplers = new Map();
    for (const ch of src.listChannels()) {
      const node = byName.get(ch.getTargetNode().getName());
      if (!node) continue;
      const s = ch.getSampler();
      let sampler = samplers.get(s);
      if (!sampler) {
        const copy = (acc) => doc.createAccessor().setType(acc.getType()).setArray(acc.getArray().slice()).setBuffer(buffer);
        const output = copy(s.getOutput());
        if (fix && node === rootJoint) fixRootTrack(output, ch.getTargetPath(), fix);
        sampler = doc.createAnimationSampler().setInput(copy(s.getInput())).setOutput(output).setInterpolation(s.getInterpolation());
        samplers.set(s, sampler);
        anim.addSampler(sampler);
      }
      anim.addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(ch.getTargetPath()).setSampler(sampler));
    }
  });
}

/** Pasa al marco del destino las claves de giro o de posición del hueso raíz (ver armatureFix). */
function fixRootTrack(accessor, targetPath, fix) {
  const arr = accessor.getArray();
  if (targetPath === 'rotation') {
    for (let i = 0; i < arr.length; i += 4) arr.set(mulQuat(fix, [arr[i], arr[i + 1], arr[i + 2], arr[i + 3]]), i);
  } else if (targetPath === 'translation') {
    for (let i = 0; i < arr.length; i += 3) arr.set(rotateVec(fix, [arr[i], arr[i + 1], arr[i + 2]]), i);
  }
  accessor.setArray(arr);
}

for (const id of ids) {
  const dir = path.join(srcDir, id);
  const doc = await io.read(path.join(dir, 'walk.glb'));
  const root = doc.getRoot();
  root.listAnimations()[0].setName('walk');
  if (fs.existsSync(path.join(dir, 'run.glb'))) await copyClips(doc, path.join(dir, 'run.glb'), ['run']);
  await copyClips(doc, path.join(dir, 'anim.glb'), LIBRARY_CLIPS);

  // Los huesos no cambian de tamaño: fuera los canales de escala
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      if (ch.getTargetPath() !== 'scale') continue;
      const s = ch.getSampler();
      ch.dispose();
      if (!s.listParents().some((p) => p.propertyType === 'AnimationChannel')) s.dispose();
    }
  }
  // Aviso si un clip arrastra la cadera (el juego mueve al zombi, no el clip)
  const drift = [];
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      const n = ch.getTargetNode().getName().toLowerCase();
      if (ch.getTargetPath() !== 'translation' || !/^(root|hips|pelvis)$/.test(n)) continue;
      const out = ch.getSampler().getOutput();
      const a = out.getElement(0, []);
      const b = out.getElement(out.getCount() - 1, []);
      const d = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (d > 0.05) drift.push(`${anim.getName()}/${n} ${d.toFixed(2)} m`);
    }
  }
  // Textura a 1024 px, en otro proceso: sharp choca con la copia que carga @gltf-transform/functions
  for (const tex of root.listTextures()) {
    const r = spawnSync(process.execPath, ['-e', "const c=[];process.stdin.on('data',d=>c.push(d)).on('end',async()=>{const sharp=require('sharp');process.stdout.write(await sharp(Buffer.concat(c)).resize(1024,1024,{fit:'inside'}).jpeg({quality:84}).toBuffer())})"], { input: Buffer.from(tex.getImage()), maxBuffer: 64 << 20 });
    if (r.status !== 0 || !r.stdout.length) throw new Error(`textura: ${r.stderr}`);
    tex.setImage(new Uint8Array(r.stdout)).setMimeType('image/jpeg');
  }
  for (const m of root.listMaterials()) {
    m.setNormalTexture(null); m.setMetallicRoughnessTexture(null); m.setOcclusionTexture(null); m.setEmissiveTexture(null);
    m.setEmissiveFactor([0, 0, 0]); m.setMetallicFactor(0); m.setRoughnessFactor(1);
  }
  await doc.transform(resample(), prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `${id}_rig.glb`);
  await io.write(out, doc);
  console.log(`${id}: ${root.listAnimations().map((a) => a.getName()).join(', ')} | ${root.listNodes().length} nodos | ${(fs.statSync(out).size / 1024).toFixed(0)} KB${drift.length ? ` | arrastre: ${drift.join(', ')}` : ''}`);
}
