// client/js/world/maleconBasculeGlb.js
// Puente levadizo de la Zona Sur con el modelo puente-levadizo.glb (pórtico rojo, tablero que se levanta, cilindros
// hidráulicos, contrapesos y caseta de control). El modelo trae un tablero de 30 m y el caño mide 50.8 m: se estira a lo
// largo solo el vano (de pila a pila, con el tablero); pórtico, caseta, muñones y contrapesos guardan su forma y se
// corren con la bisagra. El ancho se ajusta al del puente del juego. Lo mueve el mismo reloj que la física
// (southBasculeState): el tablero gira sobre su bisagra y los cilindros apuntan a sus orejas en el tablero.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SOUTH_BANDS, SOUTH_CANALS, corridorToWorldXZ, sampleRoadProfileCz, basculeCabin } from '/shared/map/maleconSouthLayout.js';

const GLB_URL = '/assets/models/maps/malecon/puente-levadizo.glb';
/** En el modelo: bisagra (x, y), medio vano entre pilas, medio ancho del tablero y alto de la calzada. */
const M = Object.freeze({ hingeX: 15, hingeY: 6.2, halfSpan: 15, deckHalfZ: 11, roadY: 6.2 });
/** Alto de la calzada del juego sobre el puente. */
const ROAD_Y = 0.29;
/** Partes fijas del modelo que siguen la vía más allá de los estribos: se cortan en el borde del caño (sigue la avenida). */
const CLAMP_PARTS = /abutments|approach_girders|access_ramps|traffic_signals|approach_lighting/;
/** Partes que no se usan: el juego tiene sus propias plumas animadas. */
const SKIP_PARTS = /lowered_safety_barriers/;
/** Partes rígidas junto a la bisagra (se corren con ella sin estirarse). */
const RIGID_PARTS = /trunnion_bearings|operator_booth/;

function inPart(o, re) {
  for (let p = o; p; p = p.parent) if (re.test(p.name || '')) return true;
  return false;
}

/**
 * Geometría de `mesh` en el marco `frameInv` con cada vértice pasado por `mapX(x) → x'` (y normales corregidas). Con
 * `limit`, los triángulos cuyo centro queda más allá de |x'| > limit se quitan y el resto se recorta a ese borde.
 */
function bakeGeometry(mesh, frameInv, mapX, stretchAt, limit = Infinity) {
  const g = mesh.geometry.clone();
  g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(frameInv, mesh.matrixWorld));
  if (Number.isFinite(limit)) {
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    const p0 = g.attributes.position;
    const src = g.index.array;
    const keep = [];
    for (let t = 0; t < src.length; t += 3) {
      const cx = (mapX(p0.getX(src[t])) + mapX(p0.getX(src[t + 1])) + mapX(p0.getX(src[t + 2]))) / 3;
      if (Math.abs(cx) <= limit) keep.push(src[t], src[t + 1], src[t + 2]);
    }
    g.setIndex(keep);
    const inner = mapX;
    mapX = (x) => Math.max(-limit, Math.min(limit, inner(x)));
  }
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setX(i, mapX(x));
    if (nor) {
      const s = stretchAt(x);
      if (s !== 1) {
        const nx = nor.getX(i) / s;
        const ny = nor.getY(i);
        const nz = nor.getZ(i);
        const l = Math.hypot(nx, ny, nz) || 1;
        nor.setXYZ(i, nx / l, ny / l, nz / l);
      }
    }
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * Carga el modelo y lo pone sobre el caño del batiente, en `parent` (el mismo marco que el puente hecho con código).
 * Si carga, esconde las piezas hechas con código (bascule.codeParts) y deja en bascule.glb lo que se anima.
 * @param {THREE.Object3D} parent
 * @param {any} data maleconData del sector sur
 * @param {any} bascule lo que devuelve buildBascule (plumas, luces, piezas de código)
 */
export async function loadBasculeGlb(parent, data, bascule) {
  const c = SOUTH_CANALS.find((k) => k.bascule);
  if (!c || !bascule) return null;
  const gltf = await new GLTFLoader().loadAsync(GLB_URL);
  const scene = gltf.scene;
  // three r187 convierte extras.pivot en Object3D.pivot y deja la posición en 0: la bisagra es la traslación del nodo
  scene.traverse((o) => {
    if (o.pivot) o.pivot = null;
  });
  const deckNode = scene.getObjectByName('bridge_bascule_deck');
  deckNode.position.set(M.hingeX, M.hingeY, 0);
  scene.updateMatrixWorld(true);

  const halfWater = c.deckHalf - c.frame;
  const sx = halfWater / M.halfSpan;
  const shift = M.halfSpan * (sx - 1);
  const sz = SOUTH_BANDS.westWalkOuter / M.deckHalfZ;
  // Vano estirado; afuera de las pilas, igual que el modelo (corrido con la pila)
  const mapX = (x) => (Math.abs(x) <= M.halfSpan ? x * sx : Math.sign(x) * (Math.abs(x) + shift));
  const stretchAt = (x) => (Math.abs(x) <= M.halfSpan ? sx : 1);
  const rigidX = (x) => x + shift;

  const root = new THREE.Group();
  root.name = 'PuenteLevadizoGLB';
  const profile = data.roadProfile;
  const cz0 = sampleRoadProfileCz(profile, c.cx);
  const [wx, wz] = corridorToWorldXZ(c.cx, cz0);
  const [x0, z0] = corridorToWorldXZ(c.cx - 1, sampleRoadProfileCz(profile, c.cx - 1));
  const [x1, z1] = corridorToWorldXZ(c.cx + 1, sampleRoadProfileCz(profile, c.cx + 1));
  root.position.set(wx, ROAD_Y - M.roadY, wz);
  // x del modelo → +cx (bisagra al norte, como el tablero de código); z del modelo → -cz (espejo: la caseta queda del
  // lado ciudad y la ciclorruta del lado río)
  root.rotation.y = Math.atan2(-(z1 - z0), x1 - x0);
  root.scale.set(1, 1, -sz);
  parent.add(root);

  const fixed = new THREE.Group();
  fixed.name = 'PuenteLevadizo_fijo';
  root.add(fixed);
  const identity = new THREE.Matrix4();
  const deckInv = deckNode.matrixWorld.clone().invert();
  const mechanisms = scene.getObjectByName('hydraulic_pistons_and_links');
  const leafMeshes = [];
  const staticMeshes = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (inPart(o, /hydraulic_pistons_and_links/)) return;
    if (inPart(o, SKIP_PARTS)) return;
    if (inPart(o, /bridge_bascule_deck/)) leafMeshes.push(o);
    else staticMeshes.push(o);
  });
  // Caseta: a un lado de la cerca del andén (la del modelo queda encima) y con el piso a ras del andén
  const cab = basculeCabin(profile);
  const boothDz = cab ? -(cab.off - 12.35 * sz) / sz : 0;
  for (const o of staticMeshes) {
    const rigid = inPart(o, RIGID_PARTS);
    const geo = bakeGeometry(o, identity, rigid ? rigidX : mapX, rigid ? () => 1 : stretchAt, inPart(o, CLAMP_PARTS) ? halfWater + 0.2 : Infinity);
    if (inPart(o, /operator_booth/)) geo.translate(0, 0.3, boothDz);
    const m = new THREE.Mesh(geo, o.material);
    m.name = o.name;
    m.castShadow = true;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    fixed.add(m);
  }
  // Tablero: en el marco de la bisagra, estirado a lo largo
  const leaf = new THREE.Group();
  leaf.name = 'PuenteLevadizo_tablero';
  leaf.position.set(M.hingeX * sx, M.hingeY, 0);
  root.add(leaf);
  for (const o of leafMeshes) {
    const geo = bakeGeometry(o, deckInv, (x) => x * sx, () => sx);
    // Las orejas de los cilindros vienen con la altura del modelo (no la del tablero): bajan a donde llega el vástago
    if (inPart(o, /deck_clevises/)) geo.translate(0, -M.hingeY, 0);
    const m = new THREE.Mesh(geo, o.material);
    m.name = o.name;
    m.castShadow = true;
    m.receiveShadow = true;
    leaf.add(m);
  }
  // Mecanismos (cilindros, manivelas y contrapesos): con su forma, corridos con la bisagra; los cilindros cuelgan del
  // pórtico (su pasador va con el vano estirado)
  if (mechanisms) {
    mechanisms.removeFromParent();
    root.add(mechanisms);
    for (const n of ['heel_cranks', 'counterweight_links']) {
      const o = mechanisms.getObjectByName(n);
      if (o) o.position.x = rigidX(o.position.x);
    }
    mechanisms.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }
  const pistons = [];
  for (const side of ['north', 'south']) {
    const barrel = mechanisms?.getObjectByName(`${side}_hydraulic_barrel`);
    const stage = mechanisms?.getObjectByName(`${side}_telescoping_stage`);
    const rod = mechanisms?.getObjectByName(`${side}_piston_rod`);
    if (!barrel || !stage || !rod) continue;
    // Oreja en el tablero: donde termina el vástago con el puente abajo, en el marco de la bisagra (estirada)
    const tipModel = new THREE.Vector3().setFromMatrixPosition(rod.matrixWorld);
    const clevis = new THREE.Vector3((tipModel.x - M.hingeX) * sx, tipModel.y - M.hingeY, tipModel.z);
    barrel.position.x = mapX(barrel.position.x);
    pistons.push({ barrel, stage, rod, clevis, stage0: -stage.position.y, rod0: -rod.position.y });
  }
  const parts = {
    cranks: mechanisms?.getObjectByName('heel_cranks') || null,
    links: mechanisms?.getObjectByName('counterweight_links') || null,
    weights: mechanisms?.getObjectByName('counterweights') || null
  };

  for (const p of bascule.codeParts || []) p.visible = false;
  bascule.glb = { root, leaf, pistons, parts, curAngle: -1 };
  poseBasculeGlb(bascule.glb, bascule.curAngle || 0);
  return bascule.glb;
}

const _q = new THREE.Quaternion();
const _z = new THREE.Vector3(0, 0, 1);
const _c = new THREE.Vector3();

/** Pone el tablero, las manivelas, los contrapesos y los cilindros del modelo en el ángulo `angle` (rad). */
export function poseBasculeGlb(glb, angle) {
  if (!glb || Math.abs(angle - glb.curAngle) < 1e-4) return;
  glb.curAngle = angle;
  // El extremo libre (hacia -x del modelo) sube
  _q.setFromAxisAngle(_z, -angle);
  glb.leaf.quaternion.copy(_q);
  if (glb.parts.cranks) glb.parts.cranks.quaternion.copy(_q);
  if (glb.parts.links) glb.parts.links.quaternion.copy(_q);
  if (glb.parts.weights) glb.parts.weights.quaternion.setFromAxisAngle(_z, angle);
  const hx = glb.leaf.position.x;
  const hy = glb.leaf.position.y;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  for (const p of glb.pistons) {
    // Oreja girada con el tablero (marco del modelo) y el cilindro apuntando a ella desde su pasador en el pórtico
    _c.set(hx + p.clevis.x * cos - p.clevis.y * sin, hy + p.clevis.x * sin + p.clevis.y * cos, p.clevis.z);
    const dx = _c.x - p.barrel.position.x;
    const dy = _c.y - p.barrel.position.y;
    const d = Math.hypot(dx, dy);
    p.barrel.rotation.set(0, 0, Math.atan2(dx, -dy));
    p.rod.position.y = -d;
    p.stage.position.y = -(p.stage0 + (d - p.rod0) * 0.5);
  }
}
