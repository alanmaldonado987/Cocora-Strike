// tools/bake_ambiente.mjs
// Hornea y optimiza los 3 modelos celestes/atmosféricos de "Modelos 3D/Ambiente/" hacia
// "client/assets/models/environment/" listos para LAN local y 30-60+ FPS en GPU integrada:
//   - sol_pintura_3d.glb   (fusionado en 4 nodos animados por capa: núcleo, rayos int, rayos ext y halos; ~2.4k tris)
//   - luna_pintura_3d.glb  (fusionado en 2 grupos: cuerpo/volutas y estrellas; ~2.6k tris)
//   - nube_niebla_3d.glb   (3 capas translúcidas simplificadas de 29.1k -> ~820 tris para InstancedMesh de 3 draw calls)
//
// Uso: npm run ambiente (o node tools/bake_ambiente.mjs)

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'Modelos 3D', 'Ambiente');
const OUT_DIR = path.join(ROOT, 'client', 'assets', 'models', 'environment');

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder
  });

/**
 * Convierte un PNG/JPEG en WebP reducido usando un subproceso separado de Node para evitar
 * conflicto de doble instancia nativa de sharp/libvips con @gltf-transform/functions.
 */
function toWebp(imageBytes, width, height, quality = 80) {
  const code =
    'const sharp=require("sharp");const c=[];process.stdin.on("data",d=>c.push(d)).on("end",async()=>{' +
    `process.stdout.write(await sharp(Buffer.concat(c)).resize(${width},${height},{fit:"fill"}).webp({quality:${quality}}).toBuffer())})`;
  return new Uint8Array(
    execFileSync(process.execPath, ['-e', code], {
      input: Buffer.from(imageBytes),
      maxBuffer: 64 << 20
    })
  );
}

/** Calcula la matriz mundial 4x4 de cada nodo del documento glTF. */
function computeWorldMatrices(doc) {
  const map = new Map();
  const walk = (node, parentMat) => {
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(...node.getTranslation()),
      new THREE.Quaternion(...node.getRotation()),
      new THREE.Vector3(...node.getScale())
    );
    const world = parentMat ? new THREE.Matrix4().multiplyMatrices(parentMat, local) : local;
    map.set(node, world);
    for (const child of node.listChildren()) walk(child, world);
  };
  for (const rootNode of doc.getRoot().getDefaultScene().listChildren()) {
    walk(rootNode, null);
  }
  return map;
}

/**
 * Hornea y agrupa todos los primitivos de un documento fuente por función `groupOf(nodeName, matName)`,
 * aplicando sus transformaciones mundiales, unificando por material dentro de cada grupo, comprimiendo
 * texturas baseColor a WebP (reutilizadas también como emissiveTexture) y descartando normalMaps innecesarios en cielo.
 */
async function bakeEnvironmentModel({ srcFile, outFile, groupOf, simplifyRatio, simplifyError, texSize }) {
  const srcDoc = await io.read(srcFile);
  const worldMats = computeWorldMatrices(srcDoc);

  const dstDoc = new Document();
  dstDoc.createExtension(EXTTextureWebP).setRequired(false);
  const buffer = dstDoc.createBuffer();
  const scene = dstDoc.createScene('Scene');

  const texCache = new Map();
  const matCache = new Map();

  const convertMaterial = (srcMat) => {
    const key = srcMat.getName() || 'mat';
    if (matCache.has(key)) return matCache.get(key);

    const dstMat = dstDoc
      .createMaterial(key)
      .setBaseColorFactor(srcMat.getBaseColorFactor())
      .setEmissiveFactor(srcMat.getEmissiveFactor())
      .setRoughnessFactor(srcMat.getRoughnessFactor())
      .setMetallicFactor(srcMat.getMetallicFactor())
      .setAlphaMode(srcMat.getAlphaMode())
      .setAlphaCutoff(srcMat.getAlphaCutoff())
      .setDoubleSided(srcMat.getDoubleSided());

    const srcTex = srcMat.getBaseColorTexture() || srcMat.getEmissiveTexture();
    if (srcTex?.getImage()) {
      let dstTex = texCache.get(srcTex);
      if (!dstTex) {
        const webpBytes = toWebp(srcTex.getImage(), texSize[0], texSize[1], 80);
        dstTex = dstDoc.createTexture(key + '_tex').setMimeType('image/webp').setImage(webpBytes);
        texCache.set(srcTex, dstTex);
      }
      dstMat.setBaseColorTexture(dstTex);
      const em = srcMat.getEmissiveFactor();
      if (em[0] + em[1] + em[2] > 0.01) {
        dstMat.setEmissiveTexture(dstTex);
      }
    }

    matCache.set(key, dstMat);
    return dstMat;
  };

  // groupName -> Map<Material, { pos: number[], nor: number[], uv: number[], idx: number[] }>
  const groups = new Map();
  const vTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();

  for (const [node, wm] of worldMats.entries()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const normalMat = new THREE.Matrix3().getNormalMatrix(wm);
    const det = wm.determinant();

    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION');
      if (!posAcc) continue;
      const norAcc = prim.getAttribute('NORMAL');
      const uvAcc = prim.getAttribute('TEXCOORD_0');
      const idxAcc = prim.getIndices();
      const srcMat = prim.getMaterial();
      const dstMat = convertMaterial(srcMat);

      const gName = groupOf(node.getName() || '', srcMat?.getName() || '');
      if (!groups.has(gName)) groups.set(gName, new Map());
      const byMat = groups.get(gName);
      if (!byMat.has(dstMat)) byMat.set(dstMat, { pos: [], nor: [], uv: [], idx: [] });
      const bucket = byMat.get(dstMat);

      const baseVertex = bucket.pos.length / 3;
      const vCount = posAcc.getCount();
      for (let i = 0; i < vCount; i++) {
        vTmp.fromArray(posAcc.getElement(i, [])).applyMatrix4(wm);
        bucket.pos.push(vTmp.x, vTmp.y, vTmp.z);

        if (norAcc) {
          nTmp.fromArray(norAcc.getElement(i, [])).applyMatrix3(normalMat).normalize();
          bucket.nor.push(nTmp.x, nTmp.y, nTmp.z);
        } else {
          bucket.nor.push(0, 1, 0);
        }

        if (uvAcc) {
          const uv = uvAcc.getElement(i, []);
          bucket.uv.push(uv[0], uv[1]);
        } else {
          bucket.uv.push(0, 0);
        }
      }

      if (idxAcc) {
        const iCount = idxAcc.getCount();
        for (let t = 0; t < iCount; t += 3) {
          const a = baseVertex + idxAcc.getScalar(t);
          const b = baseVertex + idxAcc.getScalar(t + 1);
          const c = baseVertex + idxAcc.getScalar(t + 2);
          if (det < 0) bucket.idx.push(a, c, b);
          else bucket.idx.push(a, b, c);
        }
      } else {
        for (let t = 0; t < vCount; t += 3) {
          const a = baseVertex + t;
          const b = baseVertex + t + 1;
          const c = baseVertex + t + 2;
          if (det < 0) bucket.idx.push(a, c, b);
          else bucket.idx.push(a, b, c);
        }
      }
    }
  }

  for (const [gName, byMat] of groups.entries()) {
    const dstMesh = dstDoc.createMesh(gName);
    for (const [dstMat, b] of byMat.entries()) {
      if (!b.idx.length) continue;
      const prim = dstDoc
        .createPrimitive()
        .setMaterial(dstMat)
        .setAttribute('POSITION', dstDoc.createAccessor().setType('VEC3').setArray(new Float32Array(b.pos)).setBuffer(buffer))
        .setAttribute('NORMAL', dstDoc.createAccessor().setType('VEC3').setArray(new Float32Array(b.nor)).setBuffer(buffer))
        .setAttribute('TEXCOORD_0', dstDoc.createAccessor().setType('VEC2').setArray(new Float32Array(b.uv)).setBuffer(buffer))
        .setIndices(dstDoc.createAccessor().setType('SCALAR').setArray(new Uint32Array(b.idx)).setBuffer(buffer));
      dstMesh.addPrimitive(prim);
    }
    const dstNode = dstDoc.createNode(gName).setMesh(dstMesh);
    scene.addChild(dstNode);
  }

  await dstDoc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: simplifyRatio, error: simplifyError, lockBorder: false }),
    dedup(),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' })
  );

  const outPath = path.join(OUT_DIR, outFile);
  await io.write(outPath, dstDoc);

  let finalTris = 0;
  for (const m of dstDoc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      finalTris += p.getIndices() ? p.getIndices().getCount() / 3 : 0;
    }
  }
  const st = await fs.stat(outPath);
  console.log(`[ambiente] ${outFile.padEnd(22)} -> ${(st.size / 1024).toFixed(1).padStart(6)} KB | ${Math.round(finalTris)} tris | nodos: ${[...groups.keys()].join(', ')}`);
}

await fs.mkdir(OUT_DIR, { recursive: true });

await bakeEnvironmentModel({
  srcFile: path.join(SRC_DIR, 'Sol', 'sol_pintura_3d.glb'),
  outFile: 'sol_pintura_3d.glb',
  groupOf: (nodeName, matName) => {
    if (/Rayo_Int|Rayos_Interior/i.test(nodeName) || /Rayos_Interior/i.test(matName)) return 'Sol_Rayos_Interior';
    if (/Rayo_Ext|Rayos_Exterior/i.test(nodeName) || /Rayos_Exterior/i.test(matName)) return 'Sol_Rayos_Exterior';
    if (/Halo/i.test(nodeName) || /Halo/i.test(matName)) return 'Sol_Halos';
    return 'Sol_Nucleo';
  },
  simplifyRatio: 0.045,
  simplifyError: 0.065,
  texSize: [512, 256]
});

await bakeEnvironmentModel({
  srcFile: path.join(SRC_DIR, 'Luna', 'luna_pintura_3d.glb'),
  outFile: 'luna_pintura_3d.glb',
  groupOf: (nodeName, matName) => {
    if (/Estrella/i.test(nodeName) || /Estrella/i.test(matName)) return 'Luna_Estrellas';
    return 'Luna_Cuerpo';
  },
  simplifyRatio: 0.11,
  simplifyError: 0.05,
  texSize: [512, 256]
});

await bakeEnvironmentModel({
  srcFile: path.join(SRC_DIR, 'Nube', 'nube_niebla_3d.glb'),
  outFile: 'nube_niebla_3d.glb',
  groupOf: (nodeName, matName) => {
    if (/Capa_01|Nucleo/i.test(nodeName) || /Nucleo/i.test(matName)) return 'Nube_Capa_01_Nucleo';
    if (/Capa_02|Media|Algodonoso/i.test(nodeName) || /Algodonoso/i.test(matName)) return 'Nube_Capa_02_Media';
    return 'Nube_Capa_03_Exterior';
  },
  simplifyRatio: 0.032,
  simplifyError: 0.08,
  texSize: [256, 256]
});
