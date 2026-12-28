// client/js/world/puebloTown.js
// Arma el dibujo del Pueblo atómico: suelo (puebloGround.js), casas del kit repintadas con texturas de los 50 y objetos
// (puebloModels.js), y la vegetación instanciada. Solo cambia lo que se ve: los choques salen de shared/map/scenarios/.
// Presupuesto: una malla por textura y cuarto del mapa (unas 30 llamadas de dibujo en total) y nada por fotograma.

import * as THREE from 'three';
import { PUEBLO_GROUND_Y } from '/shared/map/scenarios/puebloAtomico.js';
import { usesCheapMaterials } from '../core/textureBudget.js';
import { thinGeometry } from '../player/avatarLod.js';
import { farTree } from './treeCrown.js';
import { puebloTextures } from './puebloTextures.js';
import { groundGeometries, groundMarks, drawCurbs, drawRocks, zoneAt } from './puebloGround.js';
import { PUEBLO_KINDS, applyRealScenario, puebloLawnField } from './realScenarios.js';
import { Builder, drawProp, newSoups, repaintKitPiece } from './puebloModels.js';

/** Relieve de cada textura (bumpScale). */
const BUMP = Object.freeze({ sand: 2.2, street: 1.2, concrete: 1.4, grass: 2.4, siding: 3, shingle: 3, wood: 2 });
/** Altura (m) de los árboles: las de los conos del kit, que siguen dando el choque. */
const TREE_H = Object.freeze({ 'tree-large': 7.7, 'tree-small': 5.7 });

/**
 * Material de una textura. En media y alta, estándar con relieve y rugosidad; en baja, luz sencilla (Lambert) y relieve solo
 * en casas y objetos (en el suelo costaba 0,7 ms en una gráfica integrada); en el teléfono, solo color.
 */
function material(world, name, { ao = false, real = PUEBLO_KINDS[name] } = {}) { // ao: lo que se levanta del suelo; real: su parche realista
  const { map, data } = puebloTextures()[name];
  const phone = usesCheapMaterials();
  const low = world.qualityPreset?.lowDetail || phone;
  const bump = data && !phone && !(low && !ao);
  const base = { map, vertexColors: true, ...(bump ? { bumpMap: data, bumpScale: BUMP[name] ?? 1 } : {}) };
  const mat = low
    ? new THREE.MeshLambertMaterial(base)
    : new THREE.MeshStandardMaterial({ ...base, metalness: 0, roughness: data ? 1 : 0.6, roughnessMap: data ?? null });
  mat.name = `pueblo_${name}`;
  mat.color.setScalar(1 / (map.userData.mean || 1)); // la textura no apaga el tono de los vértices
  if (ao) {
    // Oclusión en la base: todo se oscurece un poco en el último metro sobre el suelo
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vOverGround;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvOverGround = position.y - ${PUEBLO_GROUND_Y.toFixed(1)};`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vOverGround;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.58, 1.0, smoothstep(0.0, 1.3, vOverGround));');
    };
    mat.customProgramCacheKey = () => 'pueblo-ao';
  }
  return low ? mat : applyRealScenario(mat, real);
}

function still(mesh, { cast = false, receive = true, noCamera = false } = {}) {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.matrixAutoUpdate = false;
  if (noCamera) mesh.userData.noCameraBlock = true;
  return mesh;
}

/** Suelo del pueblo (o null si el mapa no lo usa). @returns {THREE.Group | null} */
export function buildPuebloGround(world, map) {
  if (map.groundStyle !== 'pueblo') return null;
  const group = new THREE.Group();
  group.name = 'puebloSuelo';
  for (const [zone, geo] of Object.entries(groundGeometries())) {
    const mesh = still(new THREE.Mesh(geo, material(world, zone)));
    mesh.name = `suelo_${zone}`;
    group.add(mesh);
  }
  const marksMat = new THREE.MeshLambertMaterial({
    map: puebloTextures().marks.map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4
  });
  const marks = still(new THREE.Mesh(groundMarks(map), marksMat), { noCamera: true });
  marks.name = 'suelo_marcas';
  marks.renderOrder = -3; // antes que la sangre, las huellas y los demás efectos
  group.add(marks);
  // Pasto con volumen en los jardines: solo se siembra con los materiales realistas
  world.groundCover?.useLawn(map, map.seed, puebloLawnField(map, zoneAt));
  return group;
}

/** Malla instanciada con sitio, giro y escala de cada una. */
function instanced(name, geo, mat, list, cast = false) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  mesh.name = name;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  list.forEach((p, i) => {
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw);
    mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.sx, p.sy, p.sx)));
  });
  mesh.computeBoundingSphere();
  return still(mesh, { cast, receive: false, noCamera: true });
}

/** Dos planos cruzados de 1 × 1 m con la base en y = 0. */
function crossedPlanes() {
  const g = new THREE.BufferGeometry();
  const pos = [];
  const uv = [];
  const nor = [];
  for (const [x, z] of [[0.5, 0], [0, 0.5]]) {
    for (const [s, v] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
      pos.push(s * x, v, s * z);
      uv.push((s + 1) / 2, v);
      nor.push(0, 1, 0);
    }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** Árboles, matas y flores. */
function addPlants(group, world, map, leaves) {
  const proto = world.getUnityFoliage?.() ?? {};
  const bush = proto.stealthBushes;
  const tree = proto.cloudTrees;
  const size = (geo) => {
    if (!geo.boundingBox) geo.computeBoundingBox();
    return geo.boundingBox.getSize(new THREE.Vector3());
  };
  let seed = 5;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const trees = (model) => map.scenarioPieces.filter((p) => p.model === model);
  if (tree) {
    const k = TREE_H['tree-large'] / size(tree.geo).y;
    const list = trees('tree-large').map((p) => ({ x: p.x, y: PUEBLO_GROUND_Y, z: p.z, yaw: rnd() * 6, sx: k * 0.58, sy: k }));
    group.add(instanced('arbolesGrandes', farTree(tree.geo, { wood: 0.6, every: 2, error: 0.06 }) ?? tree.geo, tree.mat, list, true));
  }
  if (bush) {
    const s = size(bush.geo);
    const wide = Math.max(s.x, s.z);
    const thin = thinGeometry(bush.geo, 0.45, 'uv', 0.08) ?? bush.geo;
    // Los pequeños son cipreses: cuatro matas encajadas, cada vez más angostas, del suelo a la punta y del ancho de su choque
    const H = TREE_H['tree-small'];
    const small = trees('tree-small').flatMap((p) =>
      [[0.12, 2.5, 2.4], [1.4, 2.3, 2.2], [2.7, 1.8, 1.9], [3.9, 1.15, H - 3.9]].map(([y, w, h]) => ({ x: p.x, y: PUEBLO_GROUND_Y + y, z: p.z, yaw: rnd() * 6, sx: w / wide, sy: h / s.y }))
    );
    group.add(instanced('cipreses', thin, bush.mat, small, true));
    const list = leaves.map((l) => ({ x: l.x, y: l.y - 0.08, z: l.z, yaw: rnd() * 6, sx: (l.w * (1.15 + rnd() * 0.2)) / wide, sy: (l.h * (1 + rnd() * 0.25)) / s.y }));
    group.add(instanced('matas', thin, bush.mat, list));
  }
  // Flores: en las 13 materas, entre las matas, y sueltas a los lados de los caminos de las casas
  const flowers = [];
  const add = (x, z, y, h) => flowers.push({ x, y, z, yaw: rnd() * 3, sx: h * 1.15, sy: h });
  for (const p of map.scenarioPieces) {
    const turned = Math.abs(Math.sin(p.yaw)) > 0.5;
    if (p.model === 'planter') {
      for (let i = 0; i < 9; i++) {
        // Por la orilla, donde las matas no las tapan
        const side = i % 2 ? 1 : -1;
        const a = i < 6 ? (rnd() - 0.5) * 3.3 : side * 1.7;
        const b = i < 6 ? side * 1.2 : (rnd() - 0.5) * 2.2;
        add(p.x + (turned ? b : a), p.z + (turned ? a : b), PUEBLO_GROUND_Y + 0.3, 0.75 + rnd() * 0.5);
      }
    } else if (p.model === 'path-long') {
      for (const s of [-1, 1]) for (let i = 0; i < 2; i++) add(p.x + s * (1.25 + rnd() * 0.5), p.z + (rnd() - 0.5) * 3, PUEBLO_GROUND_Y, 0.4 + rnd() * 0.25);
    }
  }
  const mat = new THREE.MeshLambertMaterial({ map: puebloTextures().flower.map, alphaTest: 0.5, side: THREE.DoubleSide });
  group.add(instanced('flores', crossedPlanes(), mat, flowers));
}

/** Los postes de luz de noche: el bombillo encendido y su ancla para las luces del mundo (lights.js). Los prende applyTimeOfDay. */
function addLampLights(group, world, map) {
  const lights = new THREE.Group();
  lights.name = 'postesEncendidos';
  const lamps = map.scenarioProps.filter((p) => p.kind === 'lamp');
  const glow = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 10, 6), new THREE.MeshBasicMaterial({ color: '#fff0c4' }), lamps.length);
  const m = new THREE.Matrix4();
  lamps.forEach((p, i) => {
    const [x, y, z] = [p.x + Math.sin(p.yaw) * 1.45, PUEBLO_GROUND_Y + 5.02, p.z + Math.cos(p.yaw) * 1.45];
    glow.setMatrixAt(i, m.makeTranslation(x, y, z));
    world.addLightAnchor?.(lights, '#ffcf87', 26, 17, 1.5, x, y - 0.3, z);
  });
  glow.computeBoundingSphere();
  lights.add(still(glow, { receive: false, noCamera: true }));
  lights.visible = world.timeOfDay === 'night';
  world.puebloLights = lights;
  group.add(lights);
}

/**
 * Casas, cercas, objetos y vegetación. Generador: cede cada pocas casas y entre cuartos del mapa.
 * @param {any} world VoxelWorld
 * @param {THREE.Group} group
 * @param {any} map
 * @param {Map<string, { geometry: THREE.BufferGeometry, matrix: THREE.Matrix4 }[]>} meshes modelos del kit (scenarioPieces.js)
 */
export function* buildPuebloTownSteps(world, group, map, meshes) {
  const quarters = new Map();
  const soupsAt = (x, z) => {
    const k = `${x < 0 ? 0 : 1}${z < 0 ? 0 : 1}`;
    if (!quarters.has(k)) quarters.set(k, newSoups());
    return quarters.get(k);
  };
  const leaves = [];
  const place = new THREE.Matrix4();
  let house = 0;
  for (const p of map.scenarioPieces) {
    if (TREE_H[p.model]) continue;
    const isHouse = p.model.startsWith('building-type-');
    place.makeRotationY(p.yaw).setPosition(p.x, PUEBLO_GROUND_Y, p.z);
    leaves.push(...repaintKitPiece(soupsAt(p.x, p.z), p.model, meshes.get(p.model) ?? [], place, PUEBLO_GROUND_Y, isHouse ? house++ : 0));
    if (isHouse && house % 4 === 0) yield;
  }
  for (const p of map.scenarioProps) drawProp(new Builder(soupsAt(p.x, p.z)), p, PUEBLO_GROUND_Y);
  yield;
  // Lo que rodea el mapa entero
  const around = newSoups();
  drawCurbs(new Builder(around));
  drawRocks(around.paint);
  quarters.set('todo', around);
  yield;
  const mats = Object.fromEntries(Object.keys(around).map((k) => [k, material(world, k, { ao: true })]));
  const rocks = material(world, 'paint', { ao: true, real: PUEBLO_KINDS.rock });
  for (const [q, soups] of quarters) {
    for (const [name, soup] of Object.entries(soups)) {
      if (!soup.pos.length) continue;
      const mesh = still(new THREE.Mesh(soup.build(), q === 'todo' && name === 'paint' ? rocks : mats[name]), { cast: q !== 'todo', noCamera: q === 'todo' });
      mesh.name = `pueblo_${name}_${q}`;
      group.add(mesh);
    }
    yield;
  }
  addPlants(group, world, map, leaves);
  addLampLights(group, world, map);
}
