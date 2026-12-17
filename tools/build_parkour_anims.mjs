// tools/build_parkour_anims.mjs
// Empaqueta el catálogo de animaciones de movimiento, nado, parkour, puertas/ventanas y cobertura táctica
// generadas con Meshy sobre el esqueleto estándar de 24 huesos del juego:
//   1) Archivos individuales sin malla duplicada (0 triángulos, solo jerarquía de 24 huesos + AnimationClip)
//      en client/assets/models/animations/<nombre>.glb
//   2) Paquete unificado de una sola petición HTTP en client/assets/models/characters/soldier_parkour.anim.glb
//      (misma convención que soldier_moves.anim.glb y soldier_weapons.anim.glb para clipRetarget.js).
//
// Uso: node tools/build_parkour_anims.mjs <carpeta_cruda_meshy>

import fs from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

export const PARKOUR_ANIM_SPECS = Object.freeze([
  {
    outFile: 'anim_sprint_fluido.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 0, // action_id 644: Lean_Forward_Sprint_inplace
        name: 'anim_sprint_fluido',
        from: 0,
        to: 0.567,
        inPlace: 'pinXZ'
      }
    ]
  },
  {
    outFile: 'anim_salto_inicio_aire_caida.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 1, // action_id 466: Regular_Jump
        name: 'anim_salto_inicio_aire_caida',
        from: 0,
        to: 1.867,
        inPlace: 'pinXZ'
      }
    ]
  },
  {
    outFile: 'anim_nado_superficie_corriente.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 2, // action_id 569: Swim_Forward (2 ciclos cerrados de crol intenso)
        name: 'anim_nado_superficie_corriente',
        from: 0,
        to: 4.5,
        inPlace: 'removeDrift'
      },
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 3, // action_id 568: Swim_Idle (flotación / treading water en el sitio)
        name: 'anim_nado_flotacion_sitio',
        from: 0,
        to: 3.0,
        inPlace: 'pinXZ'
      }
    ]
  },
  {
    outFile: 'anim_saltar_muro_reja.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 4, // action_id 431: Parkour_Vault_1
        name: 'anim_saltar_muro_reja',
        from: 0,
        to: 1.167,
        inPlace: 'removeDrift'
      }
    ]
  },
  {
    outFile: 'anim_saltar_sobre_carro.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 5, // action_id 432: Parkour_Vault_2 (speed vault lateral)
        name: 'anim_saltar_sobre_carro',
        from: 0,
        to: 1.167,
        inPlace: 'removeDrift'
      }
    ]
  },
  {
    outFile: 'anim_abrir_puerta_normal.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 6, // action_id 288: open_door_3 (ventana útil: agarre de manija + empuje + recuperación)
        name: 'anim_abrir_puerta_normal',
        from: 0.9,
        to: 2.9,
        inPlace: 'removeDrift'
      }
    ]
  },
  {
    outFile: 'anim_abrir_puerta_golpe_sprint.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 7, // action_id 206: Spartan_Kick (patada frontal de brecha en carrera)
        name: 'anim_abrir_puerta_golpe_sprint',
        from: 0.05,
        to: 1.35,
        inPlace: 'pinXZ'
      }
    ]
  },
  {
    outFile: 'anim_saltar_ventana_cerrada.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 8, // action_id 426: Roll_Behind_Cover (salto protegiendo rostro/hombro + cruce + aterrizaje)
        name: 'anim_saltar_ventana_cerrada',
        from: 0.15,
        to: 1.85,
        inPlace: 'removeDrift'
      }
    ]
  },
  {
    outFile: 'anim_cubrirse_bajo.glb',
    clips: [
      {
        srcFile: 'meshy_batch_10.glb',
        clipIndex: 9, // action_id 258: CrouchLookAroundBow (postura agachada tras muro bajo lista para asomarse)
        name: 'anim_cubrirse_bajo',
        from: 0.9,
        to: 4.5,
        inPlace: 'pinXZ'
      }
    ]
  },
  {
    outFile: 'anim_cubrirse_alto_asomarse.glb',
    clips: [
      {
        srcFile: 'meshy_cover_high_peek.glb',
        clipIndex: 0, // Meshy text-to-motion 01a2753f-a7ae-7244-982b-8033177ba0fc -> animate 01a27540-b88b-7215-8a09-af9066a59aaf
        name: 'anim_cubrirse_alto_asomarse',
        from: 0,
        to: 3.467,
        inPlace: 'removeDriftKeepSway'
      }
    ]
  }
]);

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

/** Recorta un sampler al intervalo [from, to] reindexando tiempos desde t = 0 s y normalizando cuaterniones. */
function trimSampler(times, values, stride, from, to, isQuat) {
  const maxTime = times[times.length - 1] ?? 0;
  const end = Math.min(to, maxTime);
  const outT = [];
  const outV = [];

  const sampleAt = (t) => {
    let i = 0;
    while (i < times.length - 1 && times[i + 1] < t) i++;
    const j = Math.min(times.length - 1, i + 1);
    const span = times[j] - times[i];
    const k = span > 1e-6 ? Math.min(1, Math.max(0, (t - times[i]) / span)) : 0;
    const v = new Array(stride);
    for (let c = 0; c < stride; c++) {
      v[c] = values[i * stride + c] * (1 - k) + values[j * stride + c] * k;
    }
    if (isQuat) {
      const len = Math.hypot(...v) || 1;
      for (let c = 0; c < stride; c++) v[c] /= len;
    }
    return v;
  };

  const push = (t, v) => {
    outT.push(t - from);
    outV.push(...v);
  };

  push(from, sampleAt(from));
  for (let i = 0; i < times.length; i++) {
    if (times[i] > from + 1e-4 && times[i] < end - 1e-4) {
      const slice = Array.from(values.slice(i * stride, (i + 1) * stride));
      if (isQuat) {
        const len = Math.hypot(...slice) || 1;
        for (let c = 0; c < stride; c++) slice[c] /= len;
      }
      push(times[i], slice);
    }
  }
  if (end > from + 1e-4) push(end, sampleAt(end));

  return { T: new Float32Array(outT), V: new Float32Array(outV) };
}

/** Normaliza la traslación horizontal de Hips para control desde la física compartida sin patinaje ni doble avance. */
function processHipsTranslation(T, V, mode) {
  const n = T.length;
  if (n < 2) return;
  const x0 = V[0];
  const z0 = V[2];
  if (mode === 'pinXZ') {
    for (let i = 0; i < n; i++) {
      V[i * 3] = 0;
      V[i * 3 + 2] = 0;
    }
    return;
  }
  const dur = T[n - 1] - T[0] || 1;
  const dx = V[(n - 1) * 3] - x0;
  const dz = V[(n - 1) * 3 + 2] - z0;
  for (let i = 0; i < n; i++) {
    const k = (T[i] - T[0]) / dur;
    if (mode === 'removeDriftKeepSway') {
      // Conserva la inclinación/desplazamiento lateral del peek pero ancla inicio y fin en (0, 0)
      V[i * 3] = V[i * 3] - x0 - dx * k;
      V[i * 3 + 2] = V[i * 3 + 2] - z0 - dz * k;
    } else {
      // removeDrift: anula avance neto en Z/X dejando solo micro-balanceo orgánico centrado en 0
      V[i * 3] = (V[i * 3] - x0 - dx * k) * 0.25;
      V[i * 3 + 2] = 0;
    }
  }
}

/** Crea un documento glTF limpio con SOLO la jerarquía de 24 huesos en reposo (0 mallas, 0 skins, 0 texturas). */
async function createSkeletonOnlyDoc(templatePath) {
  const doc = await io.read(templatePath);
  const root = doc.getRoot();
  for (const a of [...root.listAnimations()]) a.dispose();
  for (const n of root.listNodes()) {
    if (n.getMesh()) n.setMesh(null);
    if (n.getSkin()) n.setSkin(null);
  }
  for (const s of [...root.listSkins()]) s.dispose();
  for (const m of [...root.listMeshes()]) m.dispose();
  for (const mat of [...root.listMaterials()]) mat.dispose();
  for (const tex of [...root.listTextures()]) tex.dispose();
  for (const acc of [...root.listAccessors()]) acc.dispose();
  for (const n of [...root.listNodes()]) {
    if (!n.getMesh() && !n.listChildren().length && /^char\d*$/i.test(n.getName())) {
      n.dispose();
    }
  }
  return doc;
}

/** Añade un clip recortado y limpio a un documento destino con el esqueleto de 24 huesos. */
function appendClipToDoc(dstDoc, srcDoc, clipSpec) {
  const dstRoot = dstDoc.getRoot();
  const dstNodes = new Map(dstRoot.listNodes().map((n) => [n.getName(), n]));
  const buffer = dstRoot.listBuffers()[0] || dstDoc.createBuffer();
  const srcAnim = srcDoc.getRoot().listAnimations()[clipSpec.clipIndex];
  if (!srcAnim) {
    throw new Error(`No existe clip[${clipSpec.clipIndex}] en ${clipSpec.srcFile}`);
  }

  const dstAnim = dstDoc.createAnimation(clipSpec.name);
  let maxDur = 0;
  let trackCount = 0;

  for (const ch of srcAnim.listChannels()) {
    const boneName = ch.getTargetNode()?.getName();
    const pathName = ch.getTargetPath();
    const targetNode = boneName ? dstNodes.get(boneName) : null;
    // Ignorar pistas de escala constante (idéntico a build_weapon_anims.mjs)
    if (!targetNode || pathName === 'scale') continue;
    // Conservar traslación solo en Hips para que clipRetarget.js respete las longitudes óseas de cada personaje
    if (pathName === 'translation' && boneName !== 'Hips') continue;

    const sampler = ch.getSampler();
    const input = sampler.getInput();
    const output = sampler.getOutput();
    const stride = output.getElementSize();
    const { T, V } = trimSampler(
      input.getArray(),
      output.getArray(),
      stride,
      clipSpec.from,
      clipSpec.to,
      pathName === 'rotation'
    );
    if (pathName === 'translation' && boneName === 'Hips' && clipSpec.inPlace) {
      processHipsTranslation(T, V, clipSpec.inPlace);
    }
    if (T.length > 0 && T[T.length - 1] > maxDur) maxDur = T[T.length - 1];

    const dstSampler = dstDoc
      .createAnimationSampler()
      .setInput(dstDoc.createAccessor().setType('SCALAR').setArray(T).setBuffer(buffer))
      .setOutput(dstDoc.createAccessor().setType(output.getType()).setArray(V).setBuffer(buffer))
      .setInterpolation('LINEAR');

    dstAnim
      .addSampler(dstSampler)
      .addChannel(dstDoc.createAnimationChannel().setTargetNode(targetNode).setTargetPath(pathName).setSampler(dstSampler));
    trackCount++;
  }

  return { name: clipSpec.name, duration: maxDur, trackCount };
}

const srcDir = process.argv[2];
if (!srcDir) {
  console.error('Uso: node tools/build_parkour_anims.mjs <carpeta_cruda_meshy>');
  process.exit(1);
}

const outIndivDir = path.resolve('client/assets/models/animations');
const outPackPath = path.resolve('client/assets/models/characters/soldier_parkour.anim.glb');
await fs.mkdir(outIndivDir, { recursive: true });

const templateGlb = path.join(srcDir, 'meshy_batch_10.glb');
const srcCache = new Map();
for (const f of ['meshy_batch_10.glb', 'meshy_cover_high_peek.glb']) {
  srcCache.set(f, await io.read(path.join(srcDir, f)));
}

const packDoc = await createSkeletonOnlyDoc(templateGlb);

for (const fileSpec of PARKOUR_ANIM_SPECS) {
  const singleDoc = await createSkeletonOnlyDoc(templateGlb);
  const summaries = [];
  for (const clipSpec of fileSpec.clips) {
    const srcDoc = srcCache.get(clipSpec.srcFile);
    const info = appendClipToDoc(singleDoc, srcDoc, clipSpec);
    appendClipToDoc(packDoc, srcDoc, clipSpec);
    summaries.push(`${info.name} (${info.duration.toFixed(3)}s, ${info.trackCount} tracks)`);
  }
  await singleDoc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const fullOut = path.join(outIndivDir, fileSpec.outFile);
  await io.write(fullOut, singleDoc);
  const st = await fs.stat(fullOut);
  console.log(`[individual] ${fileSpec.outFile} (${(st.size / 1024).toFixed(1)} KB) -> ${summaries.join(', ')}`);
}

await packDoc.transform(prune({ keepLeaves: true }), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(outPackPath, packDoc);
const packStat = await fs.stat(outPackPath);
console.log(`[paquete unificado] ${path.relative(process.cwd(), outPackPath)} (${(packStat.size / 1024).toFixed(1)} KB)`);
