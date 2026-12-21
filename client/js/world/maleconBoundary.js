// client/js/world/maleconBoundary.js
// Borde del Gran Malecón unido: el mapa no crece más. Del lado ciudad y en los dos extremos del malecón hay monte tupido
// (árboles y arbustos) justo afuera de la pared invisible, campo que sigue hasta perderse en la neblina, una ciudad baja
// de casas y edificios a lo lejos (no se llega: no es parte del mapa) y choques de vehículos donde las vías se cortan.
// Las paredes y las colisiones de los choques están en shared/map/maleconUnified.js (unifiedBounds, roadblockLayout).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MALECON_DATA } from '/shared/map/maleconData.data.js';
import { roadblockLayout, segmentGlobalWindow, segmentToLocalCx, UNIFIED_SEGMENTS } from '/shared/map/maleconUnified.js';
import { sampleRoadProfileCz, southCanalInland, SOUTH_CANAL_WEST_END } from '/shared/map/maleconSouthLayout.js';
import { createVehicleModel, preloadCivilVehicleModels } from './vehicleModels.js';
import { applyCameraFade } from './foliageFade.js';
import { TreeLodSet, treeMatrices } from './treeLod.js';
import { mergeByMaterial } from './modelMerge.js';
import { freezeMatrices } from '../core/matrixPolicy.js';

const S = Math.SQRT1_2;
/** Corredor → mundo. */
const c2w = (cx, cz) => [(cx - cz) * S, (cx + cz) * S];
/** rotation.y de un objeto con su frente en +Z, para un rumbo del corredor (0 = +cx). */
const yawOf = (a) => {
  const fx = Math.cos(a) * S - Math.sin(a) * S;
  const fz = Math.cos(a) * S + Math.sin(a) * S;
  return Math.atan2(fx, fz);
};

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * @param {THREE.Object3D} root raíz del mapa unido
 * @param {{ cx0: number, cx1: number, czCity: number, riverCz: number[], innerTrees?: Array<{ x: number, z: number, scale: number, kind: number }> }} B
 * @param {{ panorama?: boolean, lods?: TreeLodSet[], groundMat?: THREE.Material | null, meshyTrees?: Array<{ geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[] } | null>, shrubTree?: { geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[] } | null }} opts
 */
export async function buildMaleconBoundary(root, B, opts = {}) {
  const group = new THREE.Group();
  group.name = 'MaleconBoundary';
  root.add(group);
  const rnd = rng(0x626f7264);
  const dummy = new THREE.Object3D();
  // Árboles con nivel de detalle (completo cerca del jugador, liviano lejos): los reparte el cargador en cada cuadro
  const lodSet = (model, items, name) => {
    if (!model?.geo || !items.length) return;
    const set = new TreeLodSet(group, { geo: model.geo, mat: cloneMats(model.mat), rootR: model.rootR }, model.lo ? { geo: model.lo.geo, mat: cloneMats(model.lo.mat) } : null, treeMatrices(items), name);
    opts.lods?.push(set);
  };

  // 1. Campo afuera del mapa, a ras del suelo (lado ciudad y más allá de los dos extremos, desde la orilla del río)
  const gm = opts.groundMat ? opts.groundMat.clone() : new THREE.MeshStandardMaterial({ color: '#5f7d3c', roughness: 0.95 });
  gm.clippingPlanes = null;
  const rect = (cxa, cxb, cza, czb, y) => {
    const g = new THREE.PlaneGeometry(cxb - cxa, czb - cza);
    g.rotateX(-Math.PI / 2);
    g.rotateY(-Math.PI / 4);
    const [x, z] = c2w((cxa + cxb) / 2, (cza + czb) / 2);
    g.translate(x, y, z);
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 6, pos.getZ(i) / 6);
    const m = new THREE.Mesh(g, gm);
    m.name = 'MaleconOutsideField';
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
  };
  // Frente a la Zona Sur el suelo del sector sigue ~60 m más allá del límite, con los caños abiertos hasta perderse en el
  // monte: ahí este campo empieza después
  const south = UNIFIED_SEGMENTS.find((s) => s.key === 'south');
  const profile = MALECON_DATA.sectors.south.roadProfile;
  const [sa, sb] = segmentGlobalWindow(south);
  const canalsEnd = SOUTH_CANAL_WEST_END + south.shift[1] + Math.min(...profile.map((p) => p[1])) - 1;
  const inCanal = (cx, cz, margin) => {
    if (cx < sa || cx > sb || cz > canalsEnd + margin) return false;
    const lcx = segmentToLocalCx(south, cx);
    return Boolean(southCanalInland(lcx, cz - south.shift[1] - sampleRoadProfileCz(profile, lcx), margin));
  };
  rect(B.cx0 - 2600, sa, B.czCity, B.czCity + 2400, 0.04);
  rect(sa, sb, canalsEnd, B.czCity + 2400, 0.04);
  rect(sb, B.cx1 + 2600, B.czCity, B.czCity + 2400, 0.04);
  rect(B.cx0 - 2600, B.cx0, B.riverCz[0] + 1, B.czCity, 0.04);
  rect(B.cx1, B.cx1 + 2600, B.riverCz[1] + 1, B.czCity, 0.04);

  // 2. Monte: zonas afuera del borde. Cerca, dos filas de los árboles de Meshy; detrás copas sencillas y arbustos
  const near = []; // árboles de Meshy
  const crowns = []; // copas sencillas
  const shrubs = [];
  const zones = [
    // lado ciudad (a todo lo largo, y un poco más allá de los extremos)
    { cxa: B.cx0 - 200, cxb: B.cx1 + 200, cza: B.czCity, czb: B.czCity + 170, along: 'cx' },
    // extremo del Central y extremo Sur, desde la orilla del río hasta el lado ciudad
    { cxa: B.cx0 - 200, cxb: B.cx0, cza: B.riverCz[0] + 3, czb: B.czCity, along: 'cz', edge: B.cx0, dir: -1 },
    { cxa: B.cx1, cxb: B.cx1 + 200, cza: B.riverCz[1] + 3, czb: B.czCity, along: 'cz', edge: B.cx1, dir: 1 }
  ];
  // (con el horizonte en imagen, maleconPanorama.js, no hay monte 3D afuera: solo los árboles de dentro del límite)
  for (const zn of opts.panorama ? [] : zones) {
    // distancia hacia afuera desde el borde
    const depth = (cx, cz) => (zn.along === 'cx' ? cz - B.czCity : (cx - zn.edge) * zn.dir);
    // Tresbolillo (cada columna corrida media celda) con desorden: ni cuadrícula ni filas rectas
    let col = 0;
    for (let cx = zn.cxa; cx <= zn.cxb; cx += 5, col++) {
      for (let cz = zn.cza + (col % 2) * 2.5; cz <= zn.czb; cz += 5) {
        const jx = cx + (rnd() - 0.5) * 4.6;
        const jz = cz + (rnd() - 0.5) * 4.6;
        const d = depth(jx, jz);
        if (d < 1.2) continue;
        if (zn.along === 'cx' && (jx < B.cx0 - 2 || jx > B.cx1 + 2) && jz < B.czCity + 2) continue;
        // Más ralo hacia afuera (con claros), tupido junto al borde
        const keep = d < 30 ? 0.95 : d < 80 ? 0.7 : 0.45;
        if (rnd() > keep) continue;
        if (zn.along === 'cx' && inCanal(jx, jz, 2.5)) continue;
        const [x, z] = c2w(jx, jz);
        // En los extremos el modelo de la ciudad pasa del borde: nada sobre sus vías, patios ni techos
        // (solo cerca del borde: más afuera el modelo ya no llega, y miles de rayos demoraban la carga)
        if (d < 40 && (jx < B.cx0 + 30 || jx > B.cx1 - 30) && opts.hardGroundAt?.(x, z)) continue;
        if (d < 11) near.push({ x, z, s: 3.1 + rnd() * 1.1, k: Math.floor(rnd() * 3) });
        else crowns.push({ x, z, s: 3.2 + rnd() * 2.6, c: rnd() });
        if (d < 60 && rnd() < 0.8) {
          const [sx, sz] = c2w(jx + (rnd() - 0.5) * 3, jz + (rnd() - 0.5) * 3);
          shrubs.push({ x: sx, z: sz, s: 0.9 + rnd() * 0.9, c: rnd() });
        }
      }
    }
  }
  // Monte por dentro del límite (Sur): las mismas posiciones que sus colisiones en el servidor
  // (arbustos: el arbusto ornamental; los demás, los 3 árboles nuevos)
  const innerShrubs = [];
  (B.innerTrees || []).forEach((t, i) => {
    if (t.kind === 3) (opts.shrubTree?.geo ? innerShrubs : shrubs).push({ x: t.x, z: t.z, s: t.scale, c: rnd() });
    else near.push({ x: t.x, z: t.z, s: t.scale, k: t.kind === 4 ? i % 3 : t.kind });
  });
  if (innerShrubs.length && opts.shrubTree?.geo) {
    lodSet(opts.shrubTree, innerShrubs.map((t) => ({ x: t.x, z: t.z, rot: t.c * 6.28, s: t.s * 0.75 })), 'MaleconInnerShrubs');
  }
  for (let v = 0; v < 3; v++) {
    const meshy = opts.meshyTrees?.[v];
    const items = near.filter((t) => t.k === v);
    if (!meshy?.geo || !meshy?.mat || !items.length) {
      for (const t of items) crowns.push({ x: t.x, z: t.z, s: t.s, c: rnd() });
      continue;
    }
    lodSet(meshy, items.map((t, i) => ({ x: t.x, z: t.z, rot: (i * 2.41) % (Math.PI * 2), s: t.s, sy: t.s * (0.9 + (i % 4) * 0.06) })), `MaleconBoundaryTrees_${v}`);
  }
  // Copas sencillas: tronco y una copa redondeada (dos tonos de verde)
  {
    const trunkGeo = new THREE.CylinderGeometry(0.12, 0.18, 1.6, 5);
    trunkGeo.translate(0, 0.8, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1, 1);
    crownGeo.scale(0.95, 0.85, 0.95);
    crownGeo.translate(0, 2.3, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, applyCameraFade(new THREE.MeshLambertMaterial({ color: '#5a4430' })), crowns.length);
    const tops = new THREE.InstancedMesh(crownGeo, applyCameraFade(new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true })), crowns.length);
    const col = new THREE.Color();
    crowns.forEach((t, i) => {
      dummy.position.set(t.x, 0.04, t.z);
      dummy.rotation.set(0, t.c * 6.28, 0);
      dummy.scale.set(t.s * 0.55, t.s * 0.62, t.s * 0.55);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      tops.setMatrixAt(i, dummy.matrix);
      tops.setColorAt(i, col.setHSL(0.27 + t.c * 0.07, 0.42 + t.c * 0.12, 0.2 + t.c * 0.1));
    });
    finishInstanced(trunks, 'MaleconBoundaryTrunks');
    finishInstanced(tops, 'MaleconBoundaryCrowns');
    group.add(trunks, tops);
  }
  // Arbustos bajos que tapan entre los troncos
  {
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.scale(1.3, 0.75, 1.3);
    g.translate(0, 0.55, 0);
    const inst = new THREE.InstancedMesh(g, applyCameraFade(new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true })), shrubs.length);
    const col = new THREE.Color();
    shrubs.forEach((t, i) => {
      dummy.position.set(t.x, 0.04, t.z);
      dummy.rotation.set(0, t.c * 6.28, 0);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, col.setHSL(0.25 + t.c * 0.08, 0.45, 0.22 + t.c * 0.08));
    });
    finishInstanced(inst, 'MaleconBoundaryShrubs');
    group.add(inst);
  }

  // 3. Ciudad baja a lo lejos (casas y edificios de pocos pisos), del lado ciudad, más allá del monte (sin el horizonte en
  //    imagen: con él la ciudad está pintada)
  if (!opts.panorama) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const roof = new THREE.BoxGeometry(1.06, 0.12, 1.06);
    roof.translate(0, 1.06, 0);
    const items = [];
    for (let cx = B.cx0 - 900; cx <= B.cx1 + 900; cx += 9) {
      for (const row of [0, 1, 2, 3]) {
        if (rnd() < 0.3) continue;
        const cz = B.czCity + 230 + row * 26 + (rnd() - 0.5) * 12;
        const w = 7 + rnd() * 9;
        const d = 7 + rnd() * 8;
        const tall = rnd() < 0.08;
        const h = tall ? 16 + rnd() * 22 : 4 + rnd() * 6 + row * 1.5;
        const [x, z] = c2w(cx + (rnd() - 0.5) * 4, cz);
        items.push({ x, z, w, d, h, c: rnd(), tall });
      }
    }
    const palette = ['#eae6dc', '#d9cdb4', '#f1efe8', '#c9b79a', '#e3d6c6', '#cfc8bd', '#b7a58a', '#d8c3a5'];
    const walls = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: '#ffffff' }), items.length);
    const roofs = new THREE.InstancedMesh(roof, new THREE.MeshLambertMaterial({ color: '#ffffff' }), items.length);
    const col = new THREE.Color();
    items.forEach((b, i) => {
      dummy.position.set(b.x, 0.04, b.z);
      dummy.rotation.set(0, -Math.PI / 4 + (b.c - 0.5) * 0.3, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      walls.setMatrixAt(i, dummy.matrix);
      roofs.setMatrixAt(i, dummy.matrix);
      walls.setColorAt(i, col.set(b.tall ? '#9fb2c4' : palette[Math.floor(b.c * palette.length) % palette.length]));
      roofs.setColorAt(i, col.set(b.c < 0.45 ? '#a5583c' : '#8d9196'));
    });
    finishInstanced(walls, 'MaleconFarCityWalls');
    finishInstanced(roofs, 'MaleconFarCityRoofs');
    walls.castShadow = false;
    group.add(walls, roofs);
  }

  // 4. Choques que tapan las vías en los extremos (carros del juego y el avión de carga)
  await buildRoadblocks(group);
  group.updateMatrixWorld(true);
  return group;
}

/** Copias sin planos de recorte y con el desvanecido cerca de la cámara (la copia no lo hereda). */
function cloneMats(mat) {
  const one = (m) => {
    const c = m.clone();
    c.clippingPlanes = null;
    return applyCameraFade(c);
  };
  return Array.isArray(mat) ? mat.map(one) : one(mat);
}

function finishInstanced(inst, name) {
  inst.name = name;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  inst.frustumCulled = false;
  inst.matrixAutoUpdate = false;
  inst.castShadow = false;
  inst.receiveShadow = true;
}

async function buildRoadblocks(group) {
  try {
    await preloadCivilVehicleModels();
  } catch {
    /* sin los GLB civiles se usan los modelos por código */
  }
  let plane = null;
  try {
    if (MeshoptDecoder?.ready) await MeshoptDecoder.ready;
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/assets/models/vehicles/ac130_transport.glb');
    plane = gltf.scene;
  } catch {
    plane = null;
  }
  const burnt = new THREE.MeshLambertMaterial({ color: '#2b2a28' });
  for (const p of roadblockLayout()) {
    let obj = null;
    if (p.model === 'ac130') {
      if (!plane) continue;
      obj = plane.clone(true);
      // a escala: ~30 m de largo
      const box = new THREE.Box3().setFromObject(obj);
      const size = new THREE.Vector3();
      box.getSize(size);
      const s = p.len / Math.max(size.x, size.z, 1);
      obj.scale.setScalar(s);
      // Apoyado en el suelo (el GLB tiene el origen a media altura), la panza apenas enterrada
      obj.position.y = -box.min.y * s - 0.5;
      const holder = new THREE.Group();
      // Frente del GLB: el lado más largo hacia +Z
      if (size.x > size.z) obj.rotation.y = Math.PI / 2;
      holder.add(obj);
      obj = holder;
    } else {
      try {
        obj = createVehicleModel(p.model);
      } catch {
        obj = null;
      }
      if (!obj) continue;
      // Carro quemado (uno de cada tres) para que se lea como accidente
      if ((Math.abs(p.cz * 7.3) | 0) % 3 === 0) {
        obj.traverse((o) => {
          if (o.isMesh) o.material = burnt;
        });
      }
    }
    const [x, z] = [(p.cx - p.cz) * S, (p.cx + p.cz) * S];
    obj.position.set(x, p.roll > 1 ? 0.95 : 0.05, z);
    obj.rotation.set(p.pitch || 0, yawOf(p.yaw), p.roll || 0, 'YXZ');
    obj.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    obj.name = `MaleconWreck_${p.model}`;
    // Estático: una malla por material (el Hummer eran 42 llamadas de dibujo). Lo transparente queda aparte (su orden
    // de dibujo entre piezas no cambia)
    mergeByMaterial(obj, { keep: (o) => Boolean(/** @type {any} */ (o).isMesh && /** @type {any} */ (o).material?.transparent) });
    group.add(obj);
  }
  // Nada del borde se mueve: sus matrices no se recalculan en cada fotograma (~600 objetos)
  freezeMatrices(group, { subtree: true });
}
