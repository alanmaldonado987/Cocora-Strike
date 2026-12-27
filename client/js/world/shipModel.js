// client/js/world/shipModel.js
// Barco del Carguero (map.ship): el modelo horneado (scenarios/carguero/barco.glb, npm run barco), sus puertas y sus vidrios.
// El barco no se mueve nunca. Que navega lo dicen el mar y la espuma que pasan (seaPlane.js), y aquí el radar que gira y el
// humo de la chimenea, que el viento de la marcha lleva hacia popa.
// Los pisos bajo cubierta van en su propio grupo y solo se dibujan cuando se pueden ver.

import * as THREE from 'three';
import { SHIP_DOOR_STYLES } from '/shared/map/scenarios/ship.js';
import { SHIP_DECK, SHIP_HATCHES, SHIP_PROFILE } from '/shared/map/scenarios/barco.data.js';
import { loadCocoraGltf } from './cocoraAssets.js';
import { DoorBatcher } from './doorBatch.js';
import { applyRealScenario, shipMaterialKind } from './realScenarios.js';

/** Desde más lejos que esto (m) de una escotilla no se distingue lo que hay abajo. */
const HATCH_SEE_M = 26;
/** Desde más lejos que esto (m), abajo, por la escotilla ya no se ve lo de afuera: la losa la tapa. */
const HATCH_OUT_M = 14;
/** Vueltas del radar (rad/s). */
const RADAR_SPEED = 0.9;
const SMOKE_EVERY_S = 0.16;
/** Brillo propio de los cuartos bajo cubierta. */
const INDOOR_GLOW = 0.22;
/** Pintura pegada a otra superficie: se adelanta un poco para que no parpadee. */
const DECAL = /hazard|bay_decal|engine_floor|wet_anti_slip|deck_markings|locker|chart|stove|shelves|porthole/;

/** ¿Se puede ver la cubierta y el mar desde aquí? Abajo no hay más huecos que las escotillas (los ojos de buey son pintados). */
export const outsideVisible = (ship, eye) => eye.y > ship.deckY - 0.1 || hatchDistance(eye) < HATCH_OUT_M;

/** ¿Se puede ver bajo la cubierta desde aquí? */
export function holdVisible(ship, eye) {
  if (eye.y < ship.deckY + 0.2) return true;
  return hatchDistance(eye) < HATCH_SEE_M;
}

/** Escotilla más cercana (m en el plano). */
function hatchDistance(eye) {
  let best = Infinity;
  for (const [x0, z0, x1, z1] of SHIP_HATCHES) {
    best = Math.min(best, Math.hypot(Math.max(x0 - eye.x, 0, eye.x - x1), Math.max(z0 - eye.z, 0, eye.z - z1)));
  }
  return best;
}

/** Geometría de una hoja llevada a la unidad que espera DoorBatcher: x de la bisagra al borde, y de abajo arriba. */
function leafPrototype(node, d) {
  let proto = null;
  node.updateWorldMatrix(true, true);
  node.traverse((o) => {
    if (!o.isMesh || proto) return;
    // Los atributos vienen cuantizados (meshopt): se pasan a Float32 antes de escalar
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      const a = o.geometry.getAttribute(name);
      if (!a) continue;
      const arr = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k);
      geo.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
    }
    if (o.geometry.index) geo.setIndex(o.geometry.index.clone());
    geo.applyMatrix4(o.matrixWorld);
    geo.scale(1 / d.width, 1 / d.height, 1 / d.depth);
    proto = { geo, mat: o.material };
  });
  return proto;
}

/** Material del GLB en versión barata; los que comparten material lo siguen compartiendo. */
const cheapOf = new WeakMap();
function cheap(src) {
  let m = cheapOf.get(src);
  if (!m) {
    m = new THREE.MeshLambertMaterial({
      color: src.color, map: src.map, vertexColors: src.vertexColors, side: src.side, transparent: src.transparent, opacity: src.opacity, alphaTest: src.alphaTest
    });
    if (/luces/.test(src.name)) m.emissive.set('#ffe9c4');
    m.name = src.name;
    cheapOf.set(src, m);
  }
  return m;
}

/**
 * Tapa que solo da sombra, justo debajo de la cubierta y con los huecos de las escotillas: bajo cubierta no entra el sol.
 * (Si la diera la propia cubierta, se mancharía a sí misma.)
 */
function deckShade() {
  const shape = new THREE.Shape([
    ...SHIP_PROFILE.map(([z, w]) => new THREE.Vector2(w, -z)),
    ...[...SHIP_PROFILE].reverse().map(([z, w]) => new THREE.Vector2(-w, -z))
  ]);
  for (const [x0, z0, x1, z1] of SHIP_HATCHES) {
    shape.holes.push(new THREE.Path([new THREE.Vector2(x0, -z0), new THREE.Vector2(x0, -z1), new THREE.Vector2(x1, -z1), new THREE.Vector2(x1, -z0)]));
  }
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, SHIP_DECK - 0.12, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
  mesh.name = 'barcoTapaSombra';
  mesh.castShadow = true;
  mesh.userData.noCameraBlock = true;
  return mesh;
}

/** Vidrios: uno por ventana en una sola malla instanciada; `glassMesh.visible` esconde solo el suyo (structures.js). */
function buildGlass(world, group, windows) {
  const mat = new THREE.MeshStandardMaterial({ color: '#9fd3e6', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.3, depthWrite: false });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, windows.length);
  mesh.name = 'barcoVidrios';
  mesh.renderOrder = 2;
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  windows.forEach((w, i) => {
    const at = new THREE.Matrix4()
      .makeScale(w.axis === 'z' ? w.width : 0.03, w.height, w.axis === 'z' ? 0.03 : w.width)
      .setPosition(w.x, w.y + w.height / 2, w.z);
    mesh.setMatrixAt(i, w.broken ? hidden : at);
    world.windowVisuals.set(w.id, {
      data: w,
      glassMesh: {
        get visible() { return !w.broken; },
        set visible(v) {
          mesh.setMatrixAt(i, v ? at : hidden);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    });
  });
  mesh.computeBoundingSphere();
  group.add(mesh);
}

/** Puertas: las mismas del valle (DoorBatcher, E para abrir), con la hoja de acero del modelo. */
function buildDoors(world, group, doors, scene) {
  const protos = new Map();
  for (const [type, style] of Object.entries(SHIP_DOOR_STYLES)) {
    const d = doors.find((k) => k.style === style);
    const node = scene.getObjectByName(`hoja_${type}`);
    const proto = d && node && leafPrototype(node, d);
    if (proto) protos.set(style, proto);
  }
  const steel = new THREE.MeshStandardMaterial({ color: '#8b979e', roughness: 0.6, metalness: 0.2 });
  world.doorBatcher = new DoorBatcher(group, { leaf: steel, inset: steel, handle: steel }, protos);
  for (const d of doors) {
    const pivot = new THREE.Group();
    const half = (d.width / 2) * (d.hingeMax ? -1 : 1);
    pivot.position.set(d.axis === 'z' ? d.x - half : d.x, d.y, d.axis === 'z' ? d.z : d.z - half);
    const angle = d.isOpen ? d.swingSign * 1.48 : 0;
    pivot.rotation.y = angle;
    world.doorVisuals.set(d.id, { data: d, pivot, batchIndex: world.doorBatcher.add(d, pivot), curAngle: angle, targetAngle: angle });
  }
  world.doorBatcher.build();
}

/**
 * Carga el barco y lo agrega al grupo del escenario.
 * @param {any} world VoxelWorld
 * @param {THREE.Group} group
 * @param {any} map
 * @param {() => boolean} isCurrent ¿sigue siendo este el mapa que se arma?
 */
export async function buildShipModel(world, group, map, isCurrent) {
  if (!map.ship) return null;
  const gltf = await loadCocoraGltf('scenarios/carguero/barco.glb');
  if (!isCurrent()) return null;
  const scene = gltf.scene;
  const part = (name) => scene.getObjectByName(name);
  const root = new THREE.Group();
  root.name = 'barco';
  root.position.y = map.ship.seaY;
  const view = { root, hold: part('interior'), radar: part('radar'), outside: [part('casco'), part('torre'), part('radar')].filter(Boolean), smokeAt: 0 };
  for (const name of ['casco', 'torre', 'interior', 'radar']) {
    const node = part(name);
    if (!node) continue;
    node.traverse((o) => {
      if (!o.isMesh) return;
      // Luz sencilla (Lambert): el barco llena la pantalla y con el material de las casas costaba ~8 ms en una gráfica integrada
      let mat = cheap(o.material);
      // El radar gira: con el óxido en medidas del mundo se vería correr por él
      if (name === 'radar') mat = mat.clone();
      else applyRealScenario(mat, shipMaterialKind(mat.name, name === 'interior'));
      o.material = mat;
      // El casco y la cubierta no dan sombra a nadie que se vea; la torre, las grúas y las máquinas de cubierta, sí
      o.castShadow = name !== 'interior' && !mat.transparent && !/hull_|deck_|hazard/.test(o.name);
      o.receiveShadow = !mat.transparent;
      o.renderOrder = -1; // después de los contenedores (más cerca) y antes que el mar: se pinta menos dos veces
      if (DECAL.test(mat.name || '')) {
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -2;
        mat.polygonOffsetUnits = -4;
      }
      if (mat.transparent) mat.depthWrite = false;
      // Las lámparas no son luces de verdad (costarían caro): los cuartos llevan un poco de brillo propio
      if (name === 'interior' && mat.map) {
        mat.emissive = new THREE.Color('#ffffff');
        mat.emissiveMap = mat.map;
        mat.emissiveIntensity = INDOOR_GLOW;
      }
    });
    root.add(node);
  }
  root.add(deckShade());
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o !== view.radar && o.parent !== view.radar) o.matrixAutoUpdate = false;
  });
  group.add(root);
  buildGlass(world, group, map.windows);
  buildDoors(world, group, map.doors, scene);
  return view;
}

export const shipMethods = {
  /** Cada fotograma: el radar, el humo y si se dibuja lo de bajo cubierta. */
  updateShip(dt, viewer) {
    const view = this.shipView;
    const ship = this.mapData?.ship;
    if (!view || !ship) return;
    if (view.radar) view.radar.rotation.y += RADAR_SPEED * dt;
    if (viewer) {
      if (view.hold) view.hold.visible = holdVisible(ship, viewer);
      const out = outsideVisible(ship, viewer);
      if (out !== view.outVisible) {
        view.outVisible = out;
        for (const o of view.outside) o.visible = out;
        if (this.sea) this.sea.visible = out;
        for (const m of this.containersView?.meshes || []) m.visible = out;
      }
    }
    view.smokeAt -= dt;
    if (view.smokeAt > 0) return;
    view.smokeAt = SMOKE_EVERY_S;
    const [x, y, z] = ship.funnel;
    const j = () => Math.random() - 0.5;
    this._acquireParticle(x + j() * 1.2, ship.seaY + y, z + j() * 0.8, j() * 0.5, 1.1 + Math.random() * 0.5, 4.2 + Math.random(), this.poolMats.darkSmoke, 4.2, -0.12, 3.2, 2.4);
  }
};
