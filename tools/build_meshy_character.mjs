// tools/build_meshy_character.mjs
// Personaje hecho con Meshy (imagen -> 3D -> rigging automático) -> cuerpo listo para el juego.
//
// El GLB con esqueleto que entrega Meshy (`rigged.glb`) ya tiene la misma armadura de 24 huesos, escala y pose A que
// los cuerpos del Ejército (soldier_selva.glb, …), así que el juego le adapta los clips del soldado sin más
// (client/js/player/clipRetarget.js). Aquí solo se deja como los demás cuerpos:
//   - textura de color a 1024 JPEG, sin mapas de normales ni metal (como las variantes);
//   - sin las animaciones de Meshy (el juego usa las suyas);
//   - dedos añadidos para cerrar la mano sobre el arma (tools/lib/handRig.mjs);
//   - comprimido con meshopt.
//
// Uso: node tools/build_meshy_character.mjs <rigged.glb de Meshy> <salida .glb>
//   p. ej. node tools/build_meshy_character.mjs meshy_output/personaje-Abelardo/rigged.glb client/assets/models/characters/character_alan.glb
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { addFingerBones } from './lib/handRig.mjs';

const TEXTURE_SIZE = 1024;

/**
 * Exportación de Meshy con nombres de Mixamo («mixamorig:Spine»…): mismos 24 huesos y jerarquía que los cuerpos del
 * juego, con otros nombres. La columna va al revés: Mixamo cuenta desde la cadera (Spine, Spine1, Spine2) y el juego
 * desde el cuello (Spine02 junto a la cadera, luego Spine01 y Spine).
 */
const MIXAMO_NAMES = Object.freeze({ Spine: 'Spine02', Spine1: 'Spine01', Spine2: 'Spine', Neck: 'neck', HeadTop_End: 'head_end' });
export function normalizeMixamoNames(root) {
  let renamed = 0;
  for (const node of root.listNodes()) {
    const m = /^mixamorig\d*:(.+)$/.exec(node.getName());
    if (!m) continue;
    node.setName(MIXAMO_NAMES[m[1]] ?? m[1]);
    renamed++;
  }
  return renamed;
}

/**
 * Imagen -> JPEG cuadrado de TEXTURE_SIZE. En un proceso aparte: @gltf-transform/functions carga otra versión de
 * sharp (vía ndarray-pixels) y las dos libvips no conviven en el mismo proceso.
 * @param {Uint8Array} image
 */
function toJpeg(image) {
  const code = `const sharp=require('sharp');const c=[];process.stdin.on('data',d=>c.push(d)).on('end',async()=>{` +
    `process.stdout.write(await sharp(Buffer.concat(c)).resize(${TEXTURE_SIZE},${TEXTURE_SIZE}).jpeg({quality:82}).toBuffer())})`;
  return new Uint8Array(execFileSync(process.execPath, ['-e', code], { input: Buffer.from(image), maxBuffer: 64 << 20 }));
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/**
 * @param {string} src rigged.glb de Meshy
 * @param {string} out GLB del juego
 */
export async function buildMeshyCharacter(src, out) {
  const doc = await io.read(src);
  const root = doc.getRoot();
  normalizeMixamoNames(root);
  if (root.listSkins().length !== 1) throw new Error(`${src}: se esperaba un solo esqueleto`);
  const joints = root.listSkins()[0].listJoints().map((j) => j.getName());
  for (const name of ['Hips', 'Head', 'LeftHand', 'RightHand', 'LeftFoot', 'RightFoot']) {
    if (!joints.includes(name)) throw new Error(`${src}: falta el hueso ${name} (¿no es un rigging de Meshy?)`);
  }

  for (const anim of root.listAnimations()) anim.dispose();

  for (const mat of root.listMaterials()) {
    const tex = mat.getBaseColorTexture();
    if (tex) {
      tex.setImage(toJpeg(tex.getImage())).setMimeType('image/jpeg').setURI('');
    }
    mat
      .setNormalTexture(null)
      .setMetallicRoughnessTexture(null)
      .setOcclusionTexture(null)
      .setEmissiveTexture(null)
      .setMetallicFactor(0)
      .setRoughnessFactor(1);
  }

  const fingers = addFingerBones(doc);
  await doc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(out, doc);
  return { joints: root.listSkins()[0].listJoints().length, fingers };
}

if (process.argv[1]?.endsWith('build_meshy_character.mjs')) {
  const [src, out] = process.argv.slice(2);
  if (!src || !out) {
    console.error('Uso: node tools/build_meshy_character.mjs <rigged.glb de Meshy> <salida .glb>');
    process.exit(1);
  }
  const info = await buildMeshyCharacter(path.resolve(src), path.resolve(out));
  console.log(path.basename(out), info);
}
