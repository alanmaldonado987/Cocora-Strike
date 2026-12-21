// tools/import_malecon.mjs
// Empaqueta los 3 sectores GLB del Gran Malecón del Río en client/assets/models/maps/malecon/ (100 % LAN local)
// y genera shared/map/maleconData.data.js con 3 mapas INDEPENDIENTES:
//   - south   (Gran Malecón - Sector Sur)
//   - central (Gran Malecón - Sector Central)
//   - north   (Gran Malecón - Sector Norte)
// Cada sector queda centrado en su propio origen (0, 0, 0), con su propia escala (2.6 en Sur, 1:1 en Central/Norte),
// sus colisionadores de barandas (EXT_mesh_gpu_instancing), destructibles, vegetación, spawns de vehículos civiles
// sobre su propia Avenida del Río y perfil exacto del muro de contención del Río Magdalena (Y = -1.38 m).
// Uso: node tools/import_malecon.mjs

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import * as THREE from 'three';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = 'C:/Users/P210/Documents/Luis/Mapa_malecon/Map_v1/Finales';
const OUT_MODELS_DIR = path.join(ROOT, 'client', 'assets', 'models', 'maps', 'malecon');
const OUT_DATA_FILE = path.join(ROOT, 'shared', 'map', 'maleconData.data.js');

const SQRT1_2 = Math.SQRT1_2;
const CORRIDOR_ROT_Y = -Math.PI / 4; // -45°: corredor local +X -> Sureste, -X -> Noroeste (flujo del río)
const invCorridorMat = new THREE.Matrix4().makeRotationY(-CORRIDOR_ROT_Y);
const fwdCorridorMat = new THREE.Matrix4().makeRotationY(CORRIDOR_ROT_Y);

const CIVIL_TYPES = [
  'taxi_co',
  'spark_gt',
  'tesla_m3',
  'suzuki_swift',
  'akt_nkd',
  'suzuki_gixxer',
  'suzuki_gsxr',
  'bajaj_boxer'
];

function round(n, d = 3) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

function nodeLocalMat(n) {
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(...n.getTranslation()),
    new THREE.Quaternion(...n.getRotation()),
    new THREE.Vector3(...n.getScale())
  );
  return m;
}

function collectMeshPoints(node, parentMat, out) {
  const wm = new THREE.Matrix4().multiplyMatrices(parentMat, nodeLocalMat(node));
  const inst = node.getExtension('EXT_mesh_gpu_instancing');
  const mesh = node.getMesh();
  const v = new THREE.Vector3();

  if (inst && mesh) {
    const tAcc = inst.getAttribute('TRANSLATION');
    const rAcc = inst.getAttribute('ROTATION');
    const sAcc = inst.getAttribute('SCALE');
    const count = tAcc ? tAcc.getCount() : 0;
    const localBox = new THREE.Box3();
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        localBox.expandByPoint(v.fromArray(pos.getElement(i, [0, 0, 0])));
      }
    }
    const corners = localBox.isEmpty()
      ? [new THREE.Vector3()]
      : [
          new THREE.Vector3(localBox.min.x, localBox.min.y, localBox.min.z),
          new THREE.Vector3(localBox.max.x, localBox.max.y, localBox.max.z)
        ];
    const im = new THREE.Matrix4();
    const ip = new THREE.Vector3();
    const iq = new THREE.Quaternion();
    const is = new THREE.Vector3();
    const step = count > 240 ? Math.ceil(count / 240) : 1;
    for (let i = 0; i < count; i += step) {
      ip.fromArray(tAcc ? tAcc.getElement(i, [0, 0, 0]) : [0, 0, 0]);
      if (rAcc) iq.fromArray(rAcc.getElement(i, [0, 0, 0, 1]));
      else iq.identity();
      if (sAcc) is.fromArray(sAcc.getElement(i, [1, 1, 1]));
      else is.set(1, 1, 1);
      im.compose(ip, iq, is).premultiply(wm);
      for (const c of corners) out.push(c.clone().applyMatrix4(im));
    }
  } else if (mesh) {
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      const step = pos.getCount() > 1500 ? Math.ceil(pos.getCount() / 1500) : 1;
      for (let i = 0; i < pos.getCount(); i += step) {
        out.push(v.fromArray(pos.getElement(i, [0, 0, 0])).applyMatrix4(wm).clone());
      }
    }
  }

  for (const c of node.listChildren()) collectMeshPoints(c, wm, out);
}

function buildTightWorldBoxes(points, maxBoxes = 4) {
  if (!points.length) return [];
  const cBox = new THREE.Box3();
  const wBox = new THREE.Box3();
  for (const pt of points) {
    wBox.expandByPoint(pt);
    cBox.expandByPoint(pt.clone().applyMatrix4(invCorridorMat));
  }
  const cSize = cBox.getSize(new THREE.Vector3());
  const wSize = wBox.getSize(new THREE.Vector3());
  const cArea = cSize.x * cSize.z;
  const wArea = wSize.x * wSize.z;

  if (wArea <= cArea * 1.28 || Math.max(cSize.x, cSize.z) < 9.5) {
    return [[round(wBox.min.x, 2), round(wBox.max.x, 2), round(wBox.min.y, 2), round(wBox.max.y, 2), round(wBox.min.z, 2), round(wBox.max.z, 2)]];
  }

  const alongX = cSize.x >= cSize.z;
  const longLen = alongX ? cSize.x : cSize.z;
  const shortLen = Math.max(1.2, alongX ? cSize.z : cSize.x);
  const slices = Math.min(maxBoxes, Math.max(2, Math.ceil(longLen / Math.max(shortLen * 1.15, 6.0))));
  const out = [];
  const halfShort = shortLen * 0.5;
  const step = longLen / slices;
  const halfStep = step * 0.5 + 0.15;

  for (let i = 0; i < slices; i++) {
    const cx = alongX ? cBox.min.x + (i + 0.5) * step : (cBox.min.x + cBox.max.x) * 0.5;
    const cz = alongX ? (cBox.min.z + cBox.max.z) * 0.5 : cBox.min.z + (i + 0.5) * step;
    const centerW = new THREE.Vector3(cx, 0, cz).applyMatrix4(fwdCorridorMat);
    const hx = (alongX ? halfStep : halfShort) * SQRT1_2 + (alongX ? halfShort : halfStep) * SQRT1_2;
    const clampedH = Math.min(hx, Math.max(halfShort, halfStep) * 1.05);
    out.push([
      round(centerW.x - clampedH, 2),
      round(centerW.x + clampedH, 2),
      round(cBox.min.y, 2),
      round(cBox.max.y, 2),
      round(centerW.z - clampedH, 2),
      round(centerW.z + clampedH, 2)
    ]);
  }
  return out;
}

function estimateDestructibleHp(name, type, sizeVec) {
  if (/ferris|carousel/i.test(name)) return 650;
  if (/pabellon|caiman_del_rio|bridge/i.test(name)) return 460;
  if (/warehouse|commercial|restaurant/i.test(name) || type === 'industrial-warehouse') return 320;
  if (/kiosk|statue|sculpture/i.test(name)) return 210;
  const vol = sizeVec.x * sizeVec.y * sizeVec.z;
  return vol > 400 ? 360 : 220;
}

function collectByRegex(doc, nameRegex, scale = 1) {
  const pts = [];
  const rootMat = new THREE.Matrix4().makeScale(scale, scale, scale);
  const walk = (n, pm) => {
    const wm = new THREE.Matrix4().multiplyMatrices(pm, nodeLocalMat(n));
    if (nameRegex.test(n.getName()) && n.getMesh()) {
      collectMeshPoints(n, pm, pts);
    }
    for (const c of n.listChildren()) walk(c, wm);
  };
  for (const c of doc.getRoot().getDefaultScene().listChildren()) walk(c, rootMat);
  return pts;
}

const avgVec = (arr) => arr.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(Math.max(1, arr.length));

async function resolveSouthSourceFile() {
  for (const candidate of ['gran-malecon-southern-entrance_2.glb', 'gran-malecon-southern-entrance.glb']) {
    try {
      await fs.access(path.join(SRC_DIR, candidate));
      return candidate;
    } catch {
      // probar siguiente nombre
    }
  }
  return 'gran-malecon-southern-entrance.glb';
}

const southSrcFile = await resolveSouthSourceFile();
const FILES = {
  south: southSrcFile,
  central: 'gran-malecon-central-sector.glb',
  north: 'gran-malecon-northern-sector.glb'
};

const GRASS_MESH_NAMES = {
  south: 'Grass and earth terrain',
  central: 'Modular grass terrain southwest of the avenue',
  north: 'Inland terrain'
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await fs.mkdir(OUT_MODELS_DIR, { recursive: true });

// 1. Copiar los 3 GLB a client/assets/models/maps/malecon/ para servirlos en LAN local
for (const file of Object.values(FILES)) {
  await fs.copyFile(path.join(SRC_DIR, file), path.join(OUT_MODELS_DIR, file));
  console.log(`[copiado] ${file}`);
}

const docs = {
  south: await io.read(path.join(OUT_MODELS_DIR, FILES.south)),
  central: await io.read(path.join(OUT_MODELS_DIR, FILES.central)),
  north: await io.read(path.join(OUT_MODELS_DIR, FILES.north))
};

// 1b. Los nodos exportados traen extras.pivot ("ground-center" o el eje de giro [x, y, z] de la noria). El GLTFLoader
// de three (r187) lo toma como el patrón de pivote de GLTFExporter: resta el pivote a la posición (NaN con texto) y pone
// en cero la posición del primer hijo. Bodegas y puente quedaban invisibles y la Luna del Río enterrada. Se renombra
for (const [key, doc] of Object.entries(docs)) {
  let fixed = 0;
  for (const n of doc.getRoot().listNodes()) {
    const ex = n.getExtras();
    if (ex && ex.pivot !== undefined) {
      const { pivot, ...rest } = ex;
      n.setExtras({ ...rest, pivotMode: pivot });
      fixed++;
    }
  }
  if (fixed) {
    await io.write(path.join(OUT_MODELS_DIR, FILES[key]), doc);
    console.log(`[pivote] ${FILES[key]}: ${fixed} nodos con extras.pivot renombrados a pivotMode`);
  }
}

// 2. Calcular transformación independiente (centrada en 0,0,0) para cada uno de los 3 mapas
const southScene = docs.south.getRoot().getDefaultScene();
const southRootNode = southScene.listChildren()[0];
const southMetersPerUnit = Number(southRootNode?.getExtras()?.metersPerUnit || 2.6);
const southYellowRaw = collectByRegex(docs.south, /Double yellow center line/i, southMetersPerUnit);
southYellowRaw.sort((a, b) => a.z - b.z);
const southTipN = avgVec(southYellowRaw.slice(0, Math.max(4, Math.floor(southYellowRaw.length * 0.12))));
const southTipS = avgVec(southYellowRaw.slice(Math.floor(southYellowRaw.length * 0.85)));
const southMid = avgVec(southYellowRaw);
const southDir = southTipN.clone().sub(southTipS);
const southRotY = round(Math.atan2(southDir.z, southDir.x) - (-Math.PI * 0.75), 5);
const rotMid = southMid.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), southRotY);
// Centrar el Sector Sur alrededor de su propia Avenida del Río y alinear asfalto (0.42 -> 0.25)
const southPos = [round(-rotMid.x, 3), round(0.25 - 0.42, 3), round(-rotMid.z, 3)];

const SECTOR_CONFIGS = {
  south: {
    mapId: 'malecon_sur',
    name: 'Gran Malecón - Sector Sur',
    worldHalf: 340,
    transform: { file: FILES.south, pos: southPos, rotY: southRotY, scale: southMetersPerUnit }
  },
  central: {
    mapId: 'malecon_central',
    name: 'Gran Malecón - Sector Central',
    worldHalf: 290,
    transform: { file: FILES.central, pos: [0, 0, 0], rotY: 0, scale: 1 }
  },
  north: {
    mapId: 'malecon_norte',
    name: 'Gran Malecón - Sector Norte',
    worldHalf: 260,
    transform: { file: FILES.north, pos: [0, 0, 0], rotY: 0, scale: 1 }
  }
};

const sectorsOutput = {};

for (const [sectorKey, cfg] of Object.entries(SECTOR_CONFIGS)) {
  const tf = cfg.transform;
  const doc = docs[sectorKey];
  const scene = doc.getRoot().getDefaultScene();
  const sectorMat = new THREE.Matrix4().compose(
    new THREE.Vector3(...tf.pos),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tf.rotY),
    new THREE.Vector3(tf.scale, tf.scale, tf.scale)
  );

  const destructibles = [];
  const railingBoxes = [];
  const staticBoxes = [];
  const waterBoxes = [];
  const riverEdgeSamples = [];
  const roadSamplesC = [];
  const palms = [];
  const mangroves = [];
  const nightLights = [];
  const riverSurfaces = [];
  let ferris = null;
  let carousel = null;

  const visit = (n, pm) => {
    const wm = new THREE.Matrix4().multiplyMatrices(pm, nodeLocalMat(n));
    const name = n.getName();
    const ex = n.getExtras() || {};

    // Cuerpos de agua activos: excluir Winding river creek de waterBoxes (su AABB diagonal cubría la Avenida del Río)
    if (/river_water_surface|Cano La Campina channel outlet|Wetland lagoon/i.test(name) && n.getMesh()) {
      const pts = [];
      collectMeshPoints(n, pm, pts);
      if (pts.length) {
        const box = new THREE.Box3().setFromPoints(pts);
        if (name === 'river_water_surface') {
          riverSurfaces.push({
            sector: sectorKey,
            y: round(box.min.y, 2),
            uvScrollPerSecond: ex.uvScrollPerSecond || [0.032, 0]
          });
        } else {
          // Solo sub-cajas al lado del río (cZ < -16), nunca bajo la calzada ni los potreros
          const wBoxes = buildTightWorldBoxes(pts, 6);
          for (const b of wBoxes) {
            const midX = (b[0] + b[1]) * 0.5;
            const midZ = (b[4] + b[5]) * 0.5;
            const cz = (-midX + midZ) * SQRT1_2;
            if (cz < -16) waterBoxes.push([b[0], b[1], b[4], b[5]]);
          }
        }
      }
    }

    // Colisionadores fijos con EXT_mesh_gpu_instancing en el Sector Sur: muros perimetrales, postes y cerchas del puente
    if (sectorKey === 'south' && /Concrete perimeter walls|Y-shaped silver streetlight poles|Modular red truss members/i.test(name)) {
      const inst = n.getExtension('EXT_mesh_gpu_instancing');
      const tAcc = inst?.getAttribute('TRANSLATION');
      const rAcc = inst?.getAttribute('ROTATION');
      const sAcc = inst?.getAttribute('SCALE');
      const mesh = n.getMesh();
      const count = tAcc ? tAcc.getCount() : 0;
      if (count > 0 && mesh) {
        const localBox = new THREE.Box3();
        const vTmp = new THREE.Vector3();
        for (const p of mesh.listPrimitives()) {
          const pos = p.getAttribute('POSITION');
          if (!pos) continue;
          for (let i = 0; i < pos.getCount(); i++) {
            localBox.expandByPoint(vTmp.fromArray(pos.getElement(i, [0, 0, 0])));
          }
        }
        const im = new THREE.Matrix4();
        const ip = new THREE.Vector3();
        const iq = new THREE.Quaternion();
        const is = new THREE.Vector3();
        const isPole = /streetlight poles/i.test(name);
        const isTruss = /truss/i.test(name);
        for (let i = 0; i < count; i++) {
          ip.fromArray(tAcc.getElement(i, [0, 0, 0]));
          if (rAcc) iq.fromArray(rAcc.getElement(i, [0, 0, 0, 1]));
          else iq.identity();
          if (sAcc) is.fromArray(sAcc.getElement(i, [1, 1, 1]));
          else is.set(1, 1, 1);
          im.compose(ip, iq, is).premultiply(wm);
          if (isPole) {
            const wp = new THREE.Vector3().setFromMatrixPosition(im);
            staticBoxes.push([round(wp.x - 0.24, 2), round(wp.x + 0.24, 2), 0.1, 4.5, round(wp.z - 0.24, 2), round(wp.z + 0.24, 2)]);
          } else {
            const wb = localBox.clone().applyMatrix4(im);
            // En las cerchas rojas del puente, omitir vigas altas horizontales sobre los carriles (minY > 2.4 m)
            if (isTruss && wb.min.y > 2.3) continue;
            if (wb.max.y - wb.min.y < 0.35) continue;
            staticBoxes.push([
              round(wb.min.x, 2),
              round(wb.max.x, 2),
              round(Math.max(0.1, wb.min.y), 2),
              round(Math.max(1.4, wb.max.y), 2),
              round(wb.min.z, 2),
              round(wb.max.z, 2)
            ]);
          }
        }
      }
    }

    // La glorieta del Sector Sur ahora es plana y pisable a nivel (bandera de Barranquilla): sin collider bloqueante central

    if (/Double yellow/i.test(name) && n.getMesh()) {
      const pts = [];
      collectMeshPoints(n, pm, pts);
      for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 60))) {
        const c = pts[i].clone().applyMatrix4(invCorridorMat);
        roadSamplesC.push(c);
      }
    }

    if (typeof ex.nightIntensity === 'number' && /light|uplight/i.test(name)) {
      const wp = new THREE.Vector3().setFromMatrixPosition(wm);
      nightLights.push({
        sector: sectorKey,
        name,
        pos: [round(wp.x, 2), round(wp.y, 2), round(wp.z, 2)],
        nightIntensity: ex.nightIntensity,
        color: /caiman/i.test(name) ? '#38bdf8' : /carousel/i.test(name) ? '#fbbf24' : '#f472b6'
      });
    }

    if (name === 'foliage_spawn_locators') {
      for (const child of n.listChildren()) {
        const cname = child.getName();
        const cex = child.getExtras() || {};
        const cwm = new THREE.Matrix4().multiplyMatrices(wm, nodeLocalMat(child));
        const wp = new THREE.Vector3().setFromMatrixPosition(cwm);
        const ws = new THREE.Vector3().setFromMatrixScale(cwm);
        const rawScale = typeof cex.instanceScale === 'number' ? cex.instanceScale : (ws.x + ws.y + ws.z) / 3 / tf.scale;
        const avgS = round(Math.max(0.65, Math.min(1.65, rawScale || 1)), 2);
        const spawnKind = cex.foliageSpawn || (/spawn_palm/i.test(cname) ? 'palm' : /spawn_mangrove/i.test(cname) ? 'mangrove' : '');
        if (spawnKind === 'palm') {
          palms.push([round(wp.x, 2), round(wp.y, 2), round(wp.z, 2), avgS]);
        } else if (spawnKind === 'mangrove') {
          mangroves.push([round(wp.x, 2), round(wp.y, 2), round(wp.z, 2), avgS]);
        }
      }
    }

    if (/Continuous concrete river retaining wall/i.test(name) && n.getMesh()) {
      const pts = [];
      collectMeshPoints(n, pm, pts);
      for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 80))) {
        const c = pts[i].clone().applyMatrix4(invCorridorMat);
        riverEdgeSamples.push([round(c.x, 1), round(c.z, 2)]);
      }
    }

    // Barandas del malecón con EXT_mesh_gpu_instancing: leer TODAS las instancias de postes
    if (/Dark-gray steel railing posts/i.test(name)) {
      const inst = n.getExtension('EXT_mesh_gpu_instancing');
      const tAcc = inst?.getAttribute('TRANSLATION');
      const count = tAcc ? tAcc.getCount() : 0;
      if (count >= 2) {
        const postPts = [];
        for (let i = 0; i < count; i++) {
          const p = new THREE.Vector3(...tAcc.getElement(i, [0, 0, 0])).applyMatrix4(wm);
          const cp = p.clone().applyMatrix4(invCorridorMat);
          // Ignorar postes que crucen la calzada de la avenida
          if (sectorKey !== 'south' && cp.z > 4 && cp.z < 26) continue;
          postPts.push({ w: p, c: cp });
          if (cp.z < -10) riverEdgeSamples.push([round(cp.x, 1), round(cp.z, 2)]);
        }
        postPts.sort((a, b) => a.c.x - b.c.x);
        const GROUP_SPAN = 4.2;
        let segStart = 0;
        for (let i = 1; i <= postPts.length; i++) {
          const endOfRun =
            i === postPts.length ||
            postPts[i].w.distanceTo(postPts[i - 1].w) > 8.5 ||
            postPts[i - 1].w.distanceTo(postPts[segStart].w) >= GROUP_SPAN;
          if (endOfRun) {
            const pA = postPts[segStart].w;
            const pB = postPts[i - 1].w;
            const baseY = Math.min(pA.y, pB.y);
            railingBoxes.push([
              round(Math.min(pA.x, pB.x) - 0.24, 2),
              round(Math.max(pA.x, pB.x) + 0.24, 2),
              round(Math.max(0.2, baseY - 0.45), 2),
              round(Math.max(1.22, baseY + 0.58), 2),
              round(Math.min(pA.z, pB.z) - 0.24, 2),
              round(Math.max(pA.z, pB.z) + 0.24, 2)
            ]);
            segStart = i;
          }
        }
      }
    }

    if (ex.destructible === true) {
      const pts = [];
      collectMeshPoints(n, pm, pts);
      const wBox = new THREE.Box3().setFromPoints(pts);
      const size = wBox.isEmpty() ? new THREE.Vector3(4, 3, 4) : wBox.getSize(new THREE.Vector3());
      const pivotW = new THREE.Vector3().setFromMatrixPosition(wm);
      const isFlatGroundFeature = /soccer_pitch|volleyball|playground|viewing_deck|plaza|roundabout|skatepark/i.test(name);
      const isAttraction = /ferris_wheel|venetian_carousel/i.test(name);
      const isOpenWalkable = /bridge_campina|pabellon_cristal|caiman_del_rio_pavilion/i.test(name);
      let boxes = [];
      if (!isFlatGroundFeature && !isAttraction && !isOpenWalkable) {
        boxes = buildTightWorldBoxes(pts, 4)
          .map((b) => [
            round(b[0] + 0.55, 2),
            round(b[1] - 0.55, 2),
            b[2],
            b[3],
            round(b[4] + 0.55, 2),
            round(b[5] - 0.55, 2)
          ])
          .filter((b) => b[1] > b[0] + 0.6 && b[5] > b[4] + 0.6);
      } else if (/roundabout/i.test(name)) {
        boxes = [[round(pivotW.x - 4.5, 2), round(pivotW.x + 4.5, 2), 0.2, 2.0, round(pivotW.z - 4.5, 2), round(pivotW.z + 4.5, 2)]];
      }
      destructibles.push({
        id: `${sectorKey}:${name}`,
        sector: sectorKey,
        name,
        structureType: ex.structureType || (isAttraction ? 'attraction' : isFlatGroundFeature ? 'plaza' : 'structure'),
        pivot: [round(pivotW.x, 2), round(pivotW.y, 2), round(pivotW.z, 2)],
        size: [round(size.x, 2), round(size.y, 2), round(size.z, 2)],
        hp: estimateDestructibleHp(name, ex.structureType, size),
        boxes
      });
    }

    if (name === 'ferris_wheel_rotating_assembly') {
      const pivotW = new THREE.Vector3().setFromMatrixPosition(wm);
      const cabins = [];
      for (const c of n.listChildren()) {
        if (/^ferris_cabin_\d+$/i.test(c.getName())) {
          const ct = c.getTranslation();
          const cex = c.getExtras() || {};
          cabins.push({
            name: c.getName(),
            index: cex.cabinIndex || cabins.length + 1,
            localX: round(ct[0], 3),
            localY: round(ct[1], 3),
            localZ: round(ct[2], 3),
            angle0: round(Math.atan2(ct[1], ct[0]), 5)
          });
        }
      }
      cabins.sort((a, b) => a.index - b.index);
      const radius = cabins.length ? round(Math.hypot(cabins[0].localX, cabins[0].localY), 3) : 12.8;
      ferris = {
        sector: sectorKey,
        parentDestructibleId: `${sectorKey}:destructible_luna_del_rio_ferris_wheel`,
        assemblyName: name,
        pivotWorld: [round(pivotW.x, 3), round(pivotW.y, 3), round(pivotW.z, 3)],
        corridorRotY: round(CORRIDOR_ROT_Y, 6),
        radius,
        angularSpeed: ex.angularSpeedRadPerSecond || 0.035,
        cabinFloorOffsetY: -2.44,
        cabinHeight: 2.2,
        cabinHalfWidth: 0.9,
        cabinHalfDepth: 0.72,
        doorOpenAngleDeg: 78,
        cabins
      };
    }

    if (name === 'carousel_rotating_assembly') {
      const centerW = new THREE.Vector3().setFromMatrixPosition(wm);
      const pts = [];
      collectMeshPoints(n, pm, pts);
      const b = new THREE.Box3().setFromPoints(pts);
      const radius = round(Math.max(b.max.x - centerW.x, centerW.x - b.min.x, b.max.z - centerW.z, centerW.z - b.min.z), 2);
      carousel = {
        sector: sectorKey,
        parentDestructibleId: `${sectorKey}:destructible_venetian_carousel`,
        assemblyName: name,
        centerWorld: [round(centerW.x, 3), round(centerW.y, 3), round(centerW.z, 3)],
        deckY: round(centerW.y + 0.56, 3),
        radius: Math.min(5.2, Math.max(3.8, radius * 0.92)),
        angularSpeed: ex.angularSpeedRadPerSecond || 0.18
      };
    }

    for (const c of n.listChildren()) visit(c, wm);
  };

  for (const c of scene.listChildren()) visit(c, sectorMat);

  // Submuestrear manglares determinísticamente (hasta 900 por sector = 1 draw call, 30+ FPS)
  const MAX_MANGROVES = 900;
  let sampledMangroves = mangroves;
  if (mangroves.length > MAX_MANGROVES) {
    sampledMangroves = [];
    const stride = mangroves.length / MAX_MANGROVES;
    for (let i = 0; i < MAX_MANGROVES; i++) {
      sampledMangroves.push(mangroves[Math.floor(i * stride)]);
    }
  }

  // Perfil exacto del eje central (doble línea amarilla) de la Avenida del Río cada 20 m
  const minCx = sectorKey === 'north' ? -175 : sectorKey === 'central' ? -230 : -280;
  const maxCx = sectorKey === 'north' ? 175 : sectorKey === 'central' ? 230 : 280;
  const roadProfile = [];
  for (let cx = minCx; cx <= maxCx; cx += 20) {
    const nearR = roadSamplesC.filter((p) => Math.abs(p.x - cx) <= 16);
    const czCenter = nearR.length
      ? nearR.reduce((a, p) => a + p.z, 0) / nearR.length
      : sectorKey === 'south'
        ? (cx / 280) * 11.8
        : 14.2;
    roadProfile.push([cx, round(czCenter, 2)]);
  }

  // Perfil del muro de contención / baranda del río propio de este sector
  const defaultEdgeCz = sectorKey === 'north' ? -32.0 : sectorKey === 'central' ? -26.0 : -15.2;
  const riverEdgeProfile = [];
  for (let i = 0; i < roadProfile.length; i++) {
    const [cx, roadCz] = roadProfile[i];
    if (sectorKey === 'south') {
      // En el Sector Sur, el borde exacto del malecón/baranda corre paralelo a 15.2 m al este del eje central de 4 carriles
      riverEdgeProfile.push([cx, round(roadCz - 15.2, 2)]);
    } else {
      const near = riverEdgeSamples.filter((s) => Math.abs(s[0] - cx) <= 18);
      const edgeCz = near.length ? near.reduce((a, s) => a + s[1], 0) / near.length : defaultEdgeCz;
      riverEdgeProfile.push([cx, round(edgeCz, 2)]);
    }
  }

  // En el Sector Sur, limpiar colisionadores viejos que invadieran la nueva cinta de paseo/ciclorruta,
  // generar baranda continua del río + colisión de la cerca oeste, y filtrar árboles fuera del pavimento y potrero
  const interpRoadCz = (cx) => {
    if (cx <= roadProfile[0][0]) return roadProfile[0][1];
    const last = roadProfile[roadProfile.length - 1];
    if (cx >= last[0]) return last[1];
    for (let i = 0; i < roadProfile.length - 1; i++) {
      const a = roadProfile[i];
      const b = roadProfile[i + 1];
      if (cx >= a[0] && cx <= b[0]) {
        const t = (cx - a[0]) / Math.max(1e-4, b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return 0;
  };

  if (sectorKey === 'south') {
    // Limpiar barandas/cerchas sueltas del GLB que caían dentro de la calzada, ciclorruta o paseo peatonal
    railingBoxes.length = 0;
    for (let i = staticBoxes.length - 1; i >= 0; i--) {
      const b = staticBoxes[i];
      const mx = (b[0] + b[1]) * 0.5;
      const mz = (b[4] + b[5]) * 0.5;
      const cx = (mx + mz) * SQRT1_2;
      const cz = (-mx + mz) * SQRT1_2;
      const rCz = interpRoadCz(cx);
      if (cz > rCz - 15.2 && cz < rCz + 9.5) {
        staticBoxes.splice(i, 1);
      }
    }

    // Colisionadores continuos de la baranda del río (-15.05 m) y cerca oeste (+10.3 m, interrumpida en boca Calle 72 cx ∈ [118..156])
    const CALLE72_MIN_CX = 118;
    const CALLE72_MAX_CX = 156;
    for (let i = 0; i < roadProfile.length - 1; i++) {
      const [cxA, rCzA] = roadProfile[i];
      const [cxB, rCzB] = roadProfile[i + 1];
      for (const [off, tagArr, topH, isWestFence] of [
        [-15.05, railingBoxes, 1.32, false],
        [10.3, staticBoxes, 2.05, true]
      ]) {
        const pA = new THREE.Vector3(cxA, 0.3, rCzA + off).applyMatrix4(fwdCorridorMat);
        const pB = new THREE.Vector3(cxB, 0.3, rCzB + off).applyMatrix4(fwdCorridorMat);
        const steps = 4;
        for (let s = 0; s < steps; s++) {
          const segCx = cxA + ((cxB - cxA) * (s + 0.5)) / steps;
          if (isWestFence && segCx >= CALLE72_MIN_CX && segCx <= CALLE72_MAX_CX) continue;
          const q0 = pA.clone().lerp(pB, s / steps);
          const q1 = pA.clone().lerp(pB, (s + 1) / steps);
          tagArr.push([
            round(Math.min(q0.x, q1.x) - 0.25, 2),
            round(Math.max(q0.x, q1.x) + 0.25, 2),
            0.24,
            topH,
            round(Math.min(q0.z, q1.z) - 0.25, 2),
            round(Math.max(q0.z, q1.z) + 0.25, 2)
          ]);
        }
      }
    }

    // Cercas laterales a ambos costados del nuevo ramal oeste de la Calle 72 (dejando la calzada central 100 % libre)
    const r72Cz = interpRoadCz(137);
    for (const sideCx of [125.5, 148.5]) {
      for (let cz = r72Cz + 17; cz < r72Cz + 105; cz += 6) {
        const q0 = new THREE.Vector3(sideCx, 0.3, cz).applyMatrix4(fwdCorridorMat);
        const q1 = new THREE.Vector3(sideCx, 0.3, cz + 6).applyMatrix4(fwdCorridorMat);
        staticBoxes.push([
          round(Math.min(q0.x, q1.x) - 0.25, 2),
          round(Math.max(q0.x, q1.x) + 0.25, 2),
          0.24,
          2.05,
          round(Math.min(q0.z, q1.z) - 0.25, 2),
          round(Math.max(q0.z, q1.z) + 0.25, 2)
        ]);
      }
    }

    // Filtrar mangles y palmeras para que NUNCA invadan calzada, ciclorruta, adoquines, potrero de vacas ni mitad del río
    const filterTreeList = (list, isPalm) => {
      const clean = [];
      for (const item of list) {
        const [wx, , wz, sc] = item;
        const cx = (wx + wz) * SQRT1_2;
        const cz = (-wx + wz) * SQRT1_2;
        const rCz = interpRoadCz(cx);
        // Excluir todo el corredor vial + ciclorruta + paseo + baranda + andén oeste + margen de cerca
        if (cz > rCz - 18.5 && cz < rCz + 13.5) continue;
        // Excluir el corredor completo del nuevo ramal oeste de la Calle 72 (cx ∈ [116..158], cz >= rCz + 8)
        if (cx >= 116 && cx <= 158 && cz >= rCz + 8) continue;
        // Excluir el potrero abierto de las vacas (cX ∈ [-210..+90], cz hasta rCz + 44)
        if (cx > -210 && cx < 90 && cz >= rCz + 13.5 && cz < rCz + 44) continue;
        // En el lado del río, mantener solo la franja de ribera cercana (no llenar todo el cauce del Magdalena)
        if (cz <= rCz - 18.5 && cz < rCz - 32) continue;
        const fixedY = cz <= rCz - 18.5 ? -1.32 : 0.08;
        clean.push([wx, fixedY, wz, isPalm ? sc : round(Math.max(0.9, sc), 2)]);
      }
      return clean;
    };
    const cleanPalms = filterTreeList(palms, true);
    palms.length = 0;
    palms.push(...cleanPalms);
    sampledMangroves = filterTreeList(sampledMangroves, false);

    // Rodal denso de mangles en la ribera del Caño La Campiña / puente (lado río, fuera de la baranda: offset -19 a -27 m)
    for (let cx = -145; cx <= 15; cx += 7.0) {
      const rCz = interpRoadCz(cx);
      for (const off of [-19.2, -23.0, -27.0]) {
        const w = new THREE.Vector3(cx, -1.32, rCz + off).applyMatrix4(fwdCorridorMat);
        sampledMangroves.push([round(w.x, 2), -1.32, round(w.z, 2), round(1.05 + ((Math.abs(cx) * 7) % 35) / 100, 2)]);
      }
    }

    // Bosque tropical de fondo detrás de los potreros oeste (dejando despejado el ramal oeste de la Calle 72 cx ∈ [116..158])
    for (let step = 0, cx = -240; cx <= 220; cx += 11, step++) {
      if (cx >= 116 && cx <= 158) continue;
      const rCz = interpRoadCz(cx);
      const offTree = 45 + ((step * 17) % 32);
      const wt = new THREE.Vector3(cx, 0.08, rCz + offTree).applyMatrix4(fwdCorridorMat);
      sampledMangroves.push([round(wt.x, 2), 0.08, round(wt.z, 2), round(1.15 + ((step * 11) % 45) / 100, 2)]);
      if (step % 2 === 0) {
        const wp = new THREE.Vector3(cx + 4, 0.08, rCz + 43 + ((step * 7) % 18)).applyMatrix4(fwdCorridorMat);
        palms.push([round(wp.x, 2), 0.08, round(wp.z, 2), round(1.0 + ((step * 5) % 32) / 100, 2)]);
      }
    }
  }

  // Spawns de los 8 vehículos civiles colombianos sobre la Avenida del Río propia de este sector
  roadSamplesC.sort((a, b) => a.x - b.x);
  const roadMinX = roadSamplesC.length ? roadSamplesC[0].x : minCx + 30;
  const roadMaxX = roadSamplesC.length ? roadSamplesC[roadSamplesC.length - 1].x : maxCx - 30;
  const vehicleSpawns = [];
  const spawnCount = 12; // 8 tipos civiles + 4 repetidos variados a lo largo de los dos carriles
  for (let i = 0; i < spawnCount; i++) {
    const frac = 0.14 + (i / (spawnCount - 1)) * 0.72;
    const targetCx = roadMinX + (roadMaxX - roadMinX) * frac;
    const nearRoad = roadSamplesC.filter((p) => Math.abs(p.x - targetCx) <= 18);
    const centerCz = nearRoad.length
      ? nearRoad.reduce((a, p) => a + p.z, 0) / nearRoad.length
      : sectorKey === 'south'
        ? 0
        : 14.2;
    const laneOffset = i % 2 === 0 ? -3.1 : 3.1;
    const cz = centerCz + laneOffset;
    const w = new THREE.Vector3(targetCx, 0.25, cz).applyMatrix4(fwdCorridorMat);
    const heading = i % 2 === 0 ? -Math.PI * 0.75 : Math.PI * 0.25;
    vehicleSpawns.push({
      type: CIVIL_TYPES[i % CIVIL_TYPES.length],
      x: round(w.x, 2),
      z: round(w.z, 2),
      heading: round(heading, 4)
    });
  }

  // Spawn seguro del jugador sobre el paseo peatonal propio del sector (Y = 0.5 m)
  const spawnCz = sectorKey === 'south' ? -14.0 : -8.0;
  const spawnW = new THREE.Vector3(0, 0.5, spawnCz).applyMatrix4(fwdCorridorMat);
  const playerSpawn = { x: round(spawnW.x, 2), y: 0.5, z: round(spawnW.z, 2) };

  // Landmarks propios del sector (en su propio espacio centrado en 0,0,0)
  const landmarks = destructibles
    .filter((d) => /pabellon|caiman_del_rio|ferris|carousel|roundabout|shakira|skatepark|bridge_campina/i.test(d.name))
    .map((d) => ({
      name: d.name
        .replace(/^destructible_/, '')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase()),
      x: d.pivot[0],
      z: d.pivot[2],
      radius: Math.max(22, Math.round(Math.max(d.size[0], d.size[2]) * 0.6))
    }));

  const flatPalms = [];
  for (const p of palms) flatPalms.push(p[0], p[1], p[2], p[3]);
  const flatMangroves = [];
  for (const m of sampledMangroves) flatMangroves.push(m[0], m[1], m[2], m[3]);

  sectorsOutput[sectorKey] = {
    sectorKey,
    mapId: cfg.mapId,
    name: cfg.name,
    worldHalf: cfg.worldHalf,
    corridorRotY: round(CORRIDOR_ROT_Y, 6),
    walkableY: 0.24,
    waterY: -1.38,
    riverFlowDir: [-round(SQRT1_2, 4), 0, -round(SQRT1_2, 4)],
    riverCurrentSpeed: 4.2,
    grassMeshName: GRASS_MESH_NAMES[sectorKey],
    transform: tf,
    playerSpawn,
    roadProfile,
    riverEdgeProfile,
    riverSurfaces,
    waterBoxes,
    staticBoxes,
    nightLights,
    ferris,
    carousel,
    railingBoxes,
    destructibles,
    landmarks,
    vehicleSpawns,
    palmsFlat: flatPalms,
    mangrovesFlat: flatMangroves
  };

  console.log(`\n[${cfg.mapId}] ${cfg.name}:`);
  console.log(`  - Archivo: ${tf.file} | pos=${JSON.stringify(tf.pos)} rotY=${tf.rotY} scale=${tf.scale}`);
  console.log(`  - Destructibles: ${destructibles.length} | Barandas: ${railingBoxes.length} | Vehículos: ${vehicleSpawns.length}`);
  console.log(`  - Palmeras: ${palms.length} | Manglares: ${sampledMangroves.length} (de ${mangroves.length}) | Luces noche: ${nightLights.length}`);
}

const data = {
  corridorRotY: round(CORRIDOR_ROT_Y, 6),
  walkableY: 0.24,
  waterY: -1.38,
  riverFlowDir: [-round(SQRT1_2, 4), 0, -round(SQRT1_2, 4)],
  riverCurrentSpeed: 4.2,
  sectors: sectorsOutput
};

const jsContent =
  '// @ts-check\n' +
  '// shared/map/maleconData.data.js\n' +
  '// Datos geométricos y físicos precalculados para los 3 mapas independientes del Gran Malecón del Río\n' +
  '// (Sector Sur, Sector Central y Sector Norte), generados por tools/import_malecon.mjs.\n\n' +
  `export const MALECON_DATA = Object.freeze(${JSON.stringify(data, null, 2)});\n`;

await fs.writeFile(OUT_DATA_FILE, jsContent, 'utf8');
console.log(`\n[generado] ${path.relative(ROOT, OUT_DATA_FILE)} (${(Buffer.byteLength(jsContent) / 1024).toFixed(1)} KB)`);
