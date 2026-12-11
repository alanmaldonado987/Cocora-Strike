// tools/build_meshy_character.mjs
// Personaje hecho con Meshy (imagen -> 3D -> rigging automático) -> cuerpo listo para el juego.
//
// El GLB con esqueleto que entrega Meshy (`rigged.glb`) ya tiene la misma armadura de 24 huesos, escala y pose A que
// los cuerpos del Ejército (soldier_selva.glb, …), así que el juego le adapta los clips del soldado sin más
// (client/js/player/clipRetarget.js). Aquí solo se deja como los demás cuerpos:
//   - textura de color a 1024 JPEG, sin mapas de normales ni metal (como las variantes);
//   - sin las animaciones de Meshy (el juego usa las suyas);
//   - dedos añadidos para cerrar la mano sobre el arma (tools/lib/handRig.mjs), salvo con --sin-dedos: en manos de
//     muy pocos vértices (La garra) doblar los nudillos pliega la malla, y es mejor dejar la mano rígida;
//   - manos despegadas de las piernas: el rigging automático a veces pega los dedos al muslo (detachHandsFromLegs);
//   - faldones despegados de los brazos: las colas de un abrigo junto a la mano subían con el brazo (detachSkirtFromArms);
//   - comprimido con meshopt.
//
// Uso: node tools/build_meshy_character.mjs <rigged.glb de Meshy> <salida .glb> [--sin-dedos]
//   p. ej. node tools/build_meshy_character.mjs meshy_output/personaje-Abelardo/rigged.glb client/assets/models/characters/character_alan.glb
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as THREE from 'three';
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

/**
 * Despega las manos de las piernas. En la pose de enlace Meshy deja la mano junto al muslo y su rigging automático a
 * veces reparte el peso de los dedos entre LeftHand y LeftUpLeg (La garra): al mover el brazo los dedos se quedan
 * estirados hacia la pierna y la mano parece larguísima. Cada vértice con peso de una mano y de una pierna (o la
 * cadera) pasa entero al hueso más cercano: la mano (segmento muñeca -> muñeca + HAND_LEN en la dirección del
 * antebrazo) o la pierna (segmento cadera -> rodilla).
 * @param {import('@gltf-transform/core').Document} doc
 */
function detachHandsFromLegs(doc) {
  const HAND_LEN = 0.22;
  const skin = doc.getRoot().listSkins()[0];
  const joints = skin.listJoints();
  const ibm = skin.getInverseBindMatrices();
  const idx = (name) => joints.findIndex((j) => j.getName() === name);
  const at = (i) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(ibm.getElement(i, [])).invert());
  const segDist = (p, a, b) => new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
  const LEG = /^(Left|Right)(UpLeg|Leg)$|^Hips$/;
  const legs = joints.map((j, i) => (LEG.test(j.getName()) ? i : -1)).filter((i) => i >= 0);
  const legSeg = new Map(legs.map((i) => {
    const name = joints[i].getName();
    // Muslo: cadera -> rodilla; pierna: rodilla -> tobillo; la cadera, un punto
    const child = name.endsWith('UpLeg') ? name.replace(/UpLeg$/, 'Leg') : name.replace(/Leg$/, 'Foot');
    const a = at(i);
    return [i, [a, idx(child) >= 0 ? at(idx(child)) : a]];
  }));
  const hands = new Map();
  for (const side of ['Left', 'Right']) {
    const h = idx(`${side}Hand`);
    const f = idx(`${side}ForeArm`);
    const wrist = at(h);
    hands.set(h, [wrist, wrist.clone().add(wrist.clone().sub(at(f)).normalize().multiplyScalar(HAND_LEN))]);
  }
  let fixed = 0;
  const p = new THREE.Vector3();
  const jj = [];
  const ww = [];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION');
      const J = prim.getAttribute('JOINTS_0');
      const W = prim.getAttribute('WEIGHTS_0');
      if (!P || !J || !W) continue;
      for (let v = 0; v < P.getCount(); v++) {
        J.getElement(v, jj);
        W.getElement(v, ww);
        const hand = jj.find((j, k) => ww[k] > 0 && hands.has(j));
        const legW = jj.reduce((s, j, k) => s + (legSeg.has(j) ? ww[k] : 0), 0);
        if (hand === undefined || legW <= 0) continue;
        p.fromArray(P.getElement(v, []));
        const dHand = segDist(p, ...hands.get(hand));
        let leg = -1;
        let dLeg = Infinity;
        for (let k = 0; k < 4; k++) {
          if (ww[k] > 0 && legSeg.has(jj[k])) {
            const d = segDist(p, ...legSeg.get(jj[k]));
            if (d < dLeg) [dLeg, leg] = [d, jj[k]];
          }
        }
        // Gana el hueso más cercano; el otro lado pierde su peso (el antebrazo, si lo hay, se queda como estaba)
        const toHand = dHand <= dLeg;
        const keep = jj.map((j, k) => (toHand ? !legSeg.has(j) : !hands.has(j)) ? ww[k] : 0);
        const moved = 1 - keep.reduce((a, b) => a + b, 0);
        const target = toHand ? hand : leg;
        const k0 = jj.indexOf(target);
        keep[k0] += moved;
        W.setElement(v, keep);
        fixed++;
      }
    }
  }
  return fixed;
}

/**
 * Despega de los brazos los faldones (frac, gabardina, falda). En la pose A las colas del abrigo cuelgan junto a las
 * manos y el rigging automático les da peso del brazo (La Maga): al apuntar, un trozo del faldón sube con el brazo como
 * una tabla. Cada vértice por debajo de la cintura (el hueso Spine02) con peso de un hueso del brazo y más cerca del
 * tronco o de una pierna que de ese brazo (segmentos hombro -> codo -> muñeca -> punta de la mano), o a más de
 * ARM_RADIUS de él, pasa ese peso al hueso de tronco o pierna más cercano. La mano y la manga quedan como estaban: están pegadas a su hueso.
 * @param {import('@gltf-transform/core').Document} doc
 */
function detachSkirtFromArms(doc) {
  const HAND_LEN = 0.22;
  const ARM_RADIUS = 0.12;
  const skin = doc.getRoot().listSkins()[0];
  const joints = skin.listJoints();
  const ibm = skin.getInverseBindMatrices();
  const idx = (name) => joints.findIndex((j) => j.getName() === name);
  const at = (i) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(ibm.getElement(i, [])).invert());
  const segDist = (p, a, b) => new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
  const seg = (from, to) => [at(idx(from)), at(idx(to))];
  // Brazo: cada hueso con su segmento (la mano, de la muñeca hacia fuera en la dirección del antebrazo)
  const arm = new Map();
  for (const s of ['Left', 'Right']) {
    if (idx(`${s}Hand`) < 0 || idx(`${s}ForeArm`) < 0 || idx(`${s}Arm`) < 0) continue;
    const wrist = at(idx(`${s}Hand`));
    arm.set(idx(`${s}Arm`), seg(`${s}Arm`, `${s}ForeArm`));
    arm.set(idx(`${s}ForeArm`), seg(`${s}ForeArm`, `${s}Hand`));
    arm.set(idx(`${s}Hand`), [wrist, wrist.clone().add(wrist.clone().sub(at(idx(`${s}ForeArm`))).normalize().multiplyScalar(HAND_LEN))]);
    if (idx(`${s}Shoulder`) >= 0) arm.set(idx(`${s}Shoulder`), seg(`${s}Shoulder`, `${s}Arm`));
  }
  // Tronco bajo y piernas, a los que pasa el peso
  const body = new Map();
  const addBody = (from, to) => { if (idx(from) >= 0 && idx(to) >= 0) body.set(idx(from), seg(from, to)); };
  addBody('Hips', 'Spine02');
  addBody('Spine02', 'Spine01');
  for (const s of ['Left', 'Right']) {
    addBody(`${s}UpLeg`, `${s}Leg`);
    addBody(`${s}Leg`, `${s}Foot`);
  }
  if (!arm.size || !body.size || idx('Spine02') < 0) return 0;
  const waistY = at(idx('Spine02')).y;
  let fixed = 0;
  const p = new THREE.Vector3();
  const jj = [];
  const ww = [];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION');
      const J = prim.getAttribute('JOINTS_0');
      const W = prim.getAttribute('WEIGHTS_0');
      if (!P || !J || !W) continue;
      for (let v = 0; v < P.getCount(); v++) {
        J.getElement(v, jj);
        W.getElement(v, ww);
        if (!jj.some((j, k) => ww[k] > 0 && arm.has(j))) continue;
        p.fromArray(P.getElement(v, []));
        if (p.y > waistY) continue;
        let dArm = Infinity;
        for (let k = 0; k < 4; k++) if (ww[k] > 0 && arm.has(jj[k])) dArm = Math.min(dArm, segDist(p, ...arm.get(jj[k])));
        let target = -1;
        let dBody = Infinity;
        for (const [b, s] of body) {
          const d = segDist(p, ...s);
          if (d < dBody) [dBody, target] = [d, b];
        }
        // La manga y la mano quedan a pocos cm de su hueso (< 8 cm en La Maga); el faldón, mucho más lejos
        if (dBody >= dArm && dArm <= ARM_RADIUS) continue;
        // El peso de los huesos del brazo pasa al hueso del tronco o pierna más cercano (en su ranura, si ya la tenía)
        const keep = jj.map((j, k) => (arm.has(j) ? 0 : ww[k]));
        const moved = 1 - keep.reduce((a, b) => a + b, 0);
        let k0 = jj.indexOf(target);
        if (k0 < 0) k0 = keep.findIndex((w) => w === 0);
        jj[k0] = target;
        keep[k0] += moved;
        J.setElement(v, jj);
        W.setElement(v, keep);
        fixed++;
      }
    }
  }
  return fixed;
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/**
 * @param {string} src rigged.glb de Meshy
 * @param {string} out GLB del juego
 * @param {{ fingers?: boolean }} [opts] fingers: false deja las manos sin huesos de dedos
 */
export async function buildMeshyCharacter(src, out, { fingers: withFingers = true } = {}) {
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

  const handVerts = detachHandsFromLegs(doc);
  const skirtVerts = detachSkirtFromArms(doc);
  const fingers = withFingers ? addFingerBones(doc) : { skipped: 'sin dedos' };
  await doc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(out, doc);
  return { joints: root.listSkins()[0].listJoints().length, fingers, handVerts, skirtVerts };
}

if (process.argv[1]?.endsWith('build_meshy_character.mjs')) {
  const args = process.argv.slice(2);
  const [src, out] = args.filter((a) => !a.startsWith('--'));
  if (!src || !out) {
    console.error('Uso: node tools/build_meshy_character.mjs <rigged.glb de Meshy> <salida .glb> [--sin-dedos]');
    process.exit(1);
  }
  const info = await buildMeshyCharacter(path.resolve(src), path.resolve(out), { fingers: !args.includes('--sin-dedos') });
  console.log(path.basename(out), info);
}
