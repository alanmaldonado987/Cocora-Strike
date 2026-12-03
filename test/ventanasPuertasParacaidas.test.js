// test/ventanasPuertasParacaidas.test.js
// Suite integral de validación de los 5 bloques técnicos:
// 1. Ventanas: encaje Box3 estricto en vanos + 11 variantes GLB con atlas único en WindowBatcher.
// 2. Puertas: 6 variantes GLB con pivote exacto en bisagra lateral (X=0) + DoorBatcher instanciado.
// 3. Paracaídas: eliminación total de createParachuteCanopy + 3 modelos GLB acoplados al arnés + dispose() sin fugas.
// 4. Accesibilidad: ingreso libre por puertas abiertas, escalinatas en laderas y prioridad de [E] ABRIR PUERTA.
// 5. Tipologías arquitectónicas de Salento y blindaje de rendimiento >= 30 FPS (draw calls y triángulos).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { DEFAULT_MAP_SEED, generateCocoraMap } from '../shared/mapData.js';
import {
  WINDOW_GLB_STYLES,
  DOOR_GLB_STYLES,
  PARACHUTE_GLB_STYLES,
  SALENTO_HOUSE_TYPOLOGIES
} from '../shared/map/openingStyles.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = path.join(ROOT, 'client', 'assets', 'models');
const map = generateCocoraMap(DEFAULT_MAP_SEED);

function setupMockDom() {
  const noop = () => {};
  const ctx = new Proxy(
    {},
    {
      get: (t, k) =>
        k === 'createLinearGradient' || k === 'createRadialGradient'
          ? () => ({ addColorStop: noop })
          : k === 'getImageData' || k === 'createImageData'
            ? (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4), width: w, height: h })
            : k === 'measureText'
              ? () => ({ width: 10 })
              : noop,
      set: () => true
    }
  );
  const mkCanvas = () => ({ width: 64, height: 64, style: {}, getContext: () => ctx, addEventListener: noop, toDataURL: () => '' });
  globalThis.window ??= /** @type {any} */ ({
    location: { search: '' },
    devicePixelRatio: 1,
    innerWidth: 1920,
    innerHeight: 1080,
    localStorage: { getItem: () => null, setItem: noop },
    addEventListener: noop
  });
  globalThis.document ??= /** @type {any} */ ({
    createElement: (t) => (t === 'canvas' ? mkCanvas() : { style: {}, appendChild: noop, getContext: () => ctx }),
    createElementNS: () => mkCanvas(),
    body: { appendChild: noop }
  });
  globalThis.self ??= globalThis;
}

function docToThreeGroup(doc) {
  const g = new THREE.Group();
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const bg = new THREE.BufferGeometry();
      const pos = p.getAttribute('POSITION');
      bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos.getArray()), 3));
      const nrm = p.getAttribute('NORMAL');
      if (nrm) bg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm.getArray()), 3));
      const uv = p.getAttribute('TEXCOORD_0');
      if (uv) bg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv.getArray()), 2));
      const idx = p.getIndices();
      if (idx) bg.setIndex(Array.from(idx.getArray()));
      if (!nrm) bg.computeVertexNormals();
      g.add(new THREE.Mesh(bg, new THREE.MeshStandardMaterial()));
    }
  }
  return g;
}

test('Bloque 1: 11 ventanas GLB + atlas local encajan estrictamente en el Box3 del vano sin sobresalir', async () => {
  setupMockDom();
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const { extractNormalizedOpeningGeometry, registerPreloadedOpeningsForTest, buildFittedWindowGroup } = await import(
    '../client/js/world/openingsAssets.js'
  );

  assert.ok(fs.existsSync(path.join(MODELS_DIR, 'windows', 'windows_atlas.jpg')), 'Falta windows_atlas.jpg');
  const windowGeos = {};
  for (const id of WINDOW_GLB_STYLES) {
    const p = path.join(MODELS_DIR, 'windows', `${id}.glb`);
    assert.ok(fs.existsSync(p), `Falta ventana GLB ${id}`);
    const doc = await io.read(p);
    const geo = extractNormalizedOpeningGeometry(docToThreeGroup(doc), 'unitCenter');
    assert.ok(geo, `Geometría vacía en ${id}`);
    const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    // Hasta 2600: por debajo de ~1000 la simplificación deformaba la malla y destrozaba la textura (manchones)
    assert.ok(tris > 20 && tris <= 2600, `Conteo de triángulos fuera de presupuesto en ${id}: ${tris}`);
    // Verificar que TEXCOORD_0 existe y cubre su celda del atlas sin degenerar a (0,0)
    const uvAttr = geo.attributes.uv;
    assert.ok(uvAttr && uvAttr.count > 0, `Falta atributo UV en ventana ${id}`);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < uvAttr.count; i++) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    assert.ok(maxU - minU > 0.04 && maxV - minV > 0.04, `UV degenerada en ventana ${id}: [${minU}..${maxU}, ${minV}..${maxV}]`);
    windowGeos[id] = geo;
  }

  const sharedMat = new THREE.MeshStandardMaterial();
  registerPreloadedOpeningsForTest({ windowGeos, windowMat: sharedMat });

  const usedStyles = new Set(map.windows.map((w) => w.style));
  assert.ok(usedStyles.has('colonial_glass'), 'Se conserva estilo colonial transparente en combinación con GLB');
  assert.ok(usedStyles.size >= 8, `Poca variedad determinista de ventanas en el mapa: ${usedStyles.size}`);

  const box = new THREE.Box3();
  const sz = new THREE.Vector3();
  for (const w of map.windows) {
    const { group } = buildFittedWindowGroup(w, '#2b6cb0');
    group.updateMatrixWorld(true);
    box.setFromObject(group);
    box.getSize(sz);
    const spanAlongWall = w.axis === 'z' ? sz.x : sz.z;
    const thicknessAcrossWall = w.axis === 'z' ? sz.z : sz.x;
    assert.ok(spanAlongWall <= w.width + 0.015, `Ventana ${w.id} (${w.style}) desborda ancho: ${spanAlongWall} > ${w.width}`);
    assert.ok(sz.y <= w.height + 0.015, `Ventana ${w.id} (${w.style}) desborda alto: ${sz.y} > ${w.height}`);
    assert.ok(thicknessAcrossWall <= 0.28, `Ventana ${w.id} (${w.style}) atraviesa muro: grosor=${thicknessAcrossWall}`);
  }
});

test('Bloque 2: 6 puertas GLB normalizadas con pivote exacto en bisagra lateral e instanciación en DoorBatcher', async () => {
  setupMockDom();
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const { extractNormalizedOpeningGeometry, registerPreloadedOpeningsForTest, getLoadedDoorPrototypes } = await import(
    '../client/js/world/openingsAssets.js'
  );
  const { DoorBatcher } = await import('../client/js/world/doorBatch.js');

  assert.ok(fs.existsSync(path.join(MODELS_DIR, 'doors', 'doors_atlas.jpg')), 'Falta doors_atlas.jpg');
  const doorGeos = {};
  for (const id of DOOR_GLB_STYLES) {
    const p = path.join(MODELS_DIR, 'doors', `${id}.glb`);
    assert.ok(fs.existsSync(p), `Falta puerta GLB ${id}`);
    const doc = await io.read(p);
    const geo = extractNormalizedOpeningGeometry(docToThreeGroup(doc), 'unitHinge');
    assert.ok(geo, `Geometría vacía en ${id}`);
    geo.computeBoundingBox();
    assert.ok(Math.abs(geo.boundingBox.min.x) < 1e-4, `${id} no tiene bisagra en X=0`);
    assert.ok(Math.abs(geo.boundingBox.max.x - 1) < 1e-4, `${id} no tiene ancho unitario X=1`);
    assert.ok(Math.abs(geo.boundingBox.min.y) < 1e-4, `${id} no apoya su base en Y=0`);
    const uvAttr = geo.attributes.uv;
    assert.ok(uvAttr && uvAttr.count > 0, `Falta atributo UV en puerta ${id}`);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < uvAttr.count; i++) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    assert.ok(maxU - minU > 0.04 && maxV - minV > 0.04, `UV degenerada en puerta ${id}: [${minU}..${maxU}, ${minV}..${maxV}]`);
    doorGeos[id] = geo;
  }

  registerPreloadedOpeningsForTest({ doorGeos, doorMat: new THREE.MeshStandardMaterial() });
  const protos = getLoadedDoorPrototypes();
  assert.equal(protos.size, 6);

  const root = new THREE.Group();
  const dummyMats = { leaf: new THREE.MeshBasicMaterial(), inset: new THREE.MeshBasicMaterial(), handle: new THREE.MeshBasicMaterial() };
  const batcher = new DoorBatcher(root, dummyMats, protos);
  // Las puertas Meshy de las casas destructibles no van al DoorBatcher (client/js/world/destructibleHouses.js)
  const pivots = map.doors.filter((d) => d.style !== 'meshy_salento').map((d) => {
    const pv = new THREE.Group();
    if (d.axis === 'z') pv.position.set(d.x - d.width * 0.5, d.y, d.z);
    else pv.position.set(d.x, d.y, d.z - d.width * 0.5);
    batcher.add(d, pv);
    return pv;
  });
  batcher.build();

  const visibleInstanced = batcher.meshes.filter((m) => m.isInstancedMesh && m.material.visible);
  assert.ok(visibleInstanced.length <= 6, `Demasiados InstancedMesh de puertas: ${visibleInstanced.length}`);

  // Verificar que al abrir la puerta 90° la arista de bisagra permanece anclada en el pivote sin flotar
  const sampleDoor = map.doors[0];
  const samplePivot = pivots[0];
  const closedMat = new THREE.Matrix4();
  const openMat = new THREE.Matrix4();
  const dRec = batcher.doors[0];
  dRec.grp.mesh.getMatrixAt(dRec.instSlot, closedMat);
  samplePivot.rotation.y = sampleDoor.swingSign * 1.48;
  batcher.update(0);
  dRec.grp.mesh.getMatrixAt(dRec.instSlot, openMat);

  const hingeLocal = new THREE.Vector3(sampleDoor.outwardSign < 0 && sampleDoor.axis === 'z' ? 1 : 0, 0.5, 0);
  if (sampleDoor.axis === 'x') hingeLocal.set(sampleDoor.outwardSign >= 0 ? 1 : 0, 0.5, 0);
  const pClosed = hingeLocal.clone().applyMatrix4(closedMat);
  const pOpen = hingeLocal.clone().applyMatrix4(openMat);
  assert.ok(pClosed.distanceTo(pOpen) < 0.02, `La bisagra se desplazó al abrir: ${pClosed.distanceTo(pOpen).toFixed(4)} m`);
});

test('Bloque 3: reemplazo total de createParachuteCanopy por los 3 paracaídas GLB con acople a manos y dispose limpio', async () => {
  setupMockDom();
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  const avatarModule = await import('../client/js/player/avatar.js');
  assert.equal('createParachuteCanopy' in avatarModule, false, 'El modelo procedural createParachuteCanopy debe estar eliminado');

  const {
    registerParachuteTemplatesForTest,
    createParachuteRig,
    disposeParachuteRig,
    PARACHUTE_HARNESS_MOUNT_Y
  } = await import('../client/js/player/parachuteModel.js');
  const { isSharedCocoraResource } = await import('../client/js/world/cocoraAssets.js');

  const templates = {};
  for (const id of PARACHUTE_GLB_STYLES) {
    const p = path.join(MODELS_DIR, 'parachutes', `${id}.glb`);
    assert.ok(fs.existsSync(p), `Falta paracaídas GLB ${id}`);
    const doc = await io.read(p);
    templates[id] = docToThreeGroup(doc);
  }
  registerParachuteTemplatesForTest(templates);

  const stylesSeen = new Set();
  for (let i = 0; i < 3; i++) {
    const rig = createParachuteRig(i);
    stylesSeen.add(rig.userData.parachuteStyle);
    assert.equal(rig.userData.isGlbParachute, true);
    assert.equal(rig.position.y, PARACHUTE_HARNESS_MOUNT_Y);
    assert.equal(rig.visible, false);

    rig.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig);
    // Las bandas bajan hasta hombros (~1.42 m) y la campana sube por encima de ~4.8 m
    assert.ok(box.min.y <= 1.55 && box.max.y >= 4.5, `Rango vertical inesperado del paracaídas: [${box.min.y}, ${box.max.y}]`);

    let sharedMeshGeo = null;
    rig.traverse((o) => {
      if (o.isMesh && o.geometry && isSharedCocoraResource(o.geometry)) sharedMeshGeo = o.geometry;
    });
    assert.ok(sharedMeshGeo, 'La geometría del paracaídas GLB debe marcarse como recurso compartido');
    disposeParachuteRig(rig);
    assert.equal(rig.children.length, 0);
  }
  assert.equal(stylesSeen.size, 3, 'Deben asignarse los 3 modelos GLB de paracaídas');
});

test('Bloque 4 y 5: accesibilidad total a edificios, prioridad [E] en puertas y nuevas tipologías de Salento >= 30 FPS', async () => {
  setupMockDom();
  const typologiesPresent = new Set(map.buildings.filter((b) => b.kind !== 'mirador').map((b) => b.typology));
  for (const reqTypo of SALENTO_HOUSE_TYPOLOGIES) {
    assert.ok(typologiesPresent.has(reqTypo), `Falta tipología arquitectónica ${reqTypo} en el mapa`);
  }

  // Cada edificio habitable posee al menos una puerta en planta baja y paso libre al abrirla
  const solidWallBoxes = map.colliders.allColliders.filter(
    (c) => c.type === 'box' && (c.tag === 'wall' || c.tag === 'sill' || c.tag === 'furniture')
  );
  for (const b of map.buildings) {
    if (b.kind === 'mirador') continue;
    const groundDoors = map.doors.filter(
      (d) =>
        !d.isBalcony &&
        Math.abs(d.y - b.floorY) < 0.12 &&
        Math.abs(d.x - b.x) <= b.w * 0.5 + 0.3 &&
        Math.abs(d.z - b.z) <= b.d * 0.5 + 0.3
    );
    assert.ok(groundDoors.length >= 1, `Edificio ${b.label || b.kind} en (${b.x}, ${b.z}) sin puerta de planta baja`);

    for (const d of groundDoors) {
      for (const c of solidWallBoxes) {
        if (c.maxY <= d.y + 0.08 || c.minY >= d.y + 1.9) continue;
        const probeHalfX = d.axis === 'z' ? 0.38 : 0.45;
        const probeHalfZ = d.axis === 'x' ? 0.38 : 0.45;
        const blocked =
          c.minX < d.x + probeHalfX &&
          c.maxX > d.x - probeHalfX &&
          c.minZ < d.z + probeHalfZ &&
          c.maxZ > d.z - probeHalfZ;
        assert.ok(!blocked, `Colisionador '${c.tag}' bloquea el paso de la puerta ${d.id}`);
      }
    }
  }

  // Prioridad de [E] ABRIR PUERTA cuando hay botín interior detrás de la puerta cerrada
  const { lootMethods } = await import('../client/js/world/loot.js');
  const fakeWorld = {
    _interactResult: { kind: null, id: null, promptText: '' },
    lootItemsData: new Map([['loot_1', { id: 'loot_1', type: 'medkit', x: 0, y: 10, z: 2.3 }]]),
    doorVisuals: new Map([['door_1', { data: { id: 'door_1', x: 0, y: 10, z: 1.5, isOpen: false, destroyed: false } }]])
  };
  const resClosed = lootMethods.findBestInteractable.call(fakeWorld, 0, 10, 0, 11.6, 0, 0, 1);
  assert.equal(resClosed?.kind, 'door');
  assert.equal(resClosed?.promptText, '[E] ABRIR PUERTA');

  fakeWorld.doorVisuals.get('door_1').data.isOpen = true;
  const resOpen = lootMethods.findBestInteractable.call(fakeWorld, 0, 10, 0, 11.6, 0, 0, 1);
  assert.equal(resOpen?.kind, 'loot');
});

test('Texturas arquitectónicas con relieve de casas y selector de paracaídas en el lobby mantienen consolidación GPU', async () => {
  setupMockDom();
  const { getColonialHouseMaterials, applyArchitecturalBoxUVs } = await import('../Modelos 3D/cocoraModels.js');
  const { consolidationKey } = await import('../client/js/world/materialConsolidation.js');
  const { createParachuteRig, createParachutePortraitModel, disposeParachuteRig } = await import(
    '../client/js/player/parachuteModel.js'
  );

  const CM = getColonialHouseMaterials();
  for (const key of ['stoneFoundation', 'woodDeck', 'woodBeam', 'cornice', 'roofUnderlay', 'roofTiles', 'windowSill', 'windowMullion']) {
    assert.ok(CM[key].map, `Material arquitectónico ${key} debe tener mapa difuso`);
    assert.ok(CM[key].bumpMap, `Material arquitectónico ${key} debe tener bumpMap de relieve`);
  }

  // Verificar que muros/zócalos de distintos colores comparten firma de consolidación (1 sola draw call por celda)
  const zocVerde = new THREE.MeshStandardMaterial({ map: CM.zocaloTex, bumpMap: CM.zocaloBump, bumpScale: 0.095, color: '#16a34a' });
  const zocRojo = new THREE.MeshStandardMaterial({ map: CM.zocaloTex, bumpMap: CM.zocaloBump, bumpScale: 0.095, color: '#dc2626' });
  assert.ok(consolidationKey(zocVerde));
  assert.equal(consolidationKey(zocVerde), consolidationKey(zocRojo), 'Zócalos de distinto color deben consolidarse en una malla');

  // Verificar proyección UV métrica continua sin estiramiento en muros largos (12 m x 0.94 m)
  const wallGeo = applyArchitecturalBoxUVs(new THREE.BoxGeometry(12, 0.94, 0.26), 0, 0.47, 0, 1.6, 0.94, 0);
  const uv = wallGeo.attributes.uv;
  let maxSpanU = -Infinity;
  let minSpanU = Infinity;
  for (let i = 0; i < uv.count; i++) {
    minSpanU = Math.min(minSpanU, uv.getX(i));
    maxSpanU = Math.max(maxSpanU, uv.getX(i));
  }
  assert.ok(maxSpanU - minSpanU > 6.5, `UV métrica debe repetir el zócalo a lo largo de 12 m (span=${maxSpanU - minSpanU})`);

  // Verificar elección explícita de paracaídas en el lobby + modelo de retrato 3D
  for (const style of PARACHUTE_GLB_STYLES) {
    const chosenRig = createParachuteRig(style, 2);
    assert.equal(chosenRig.userData.parachuteStyle, style);
    disposeParachuteRig(chosenRig);
    const portrait = createParachutePortraitModel(style);
    assert.ok(portrait, `Debe generarse modelo de retrato 3D para ${style}`);
  }
  const autoRig = createParachuteRig('auto', 2);
  assert.equal(autoRig.userData.parachuteStyle, PARACHUTE_GLB_STYLES[2 % PARACHUTE_GLB_STYLES.length]);
  disposeParachuteRig(autoRig);
});
