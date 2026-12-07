// client/js/world/explosiveModels.js
// Modelos por código de los explosivos colocados (tarea 17):
//  - Claymore M18A1: cuerpo curvo verde oliva (convexo hacia delante, +Z) con «FRONT TOWARD ENEMY», mira de ranura,
//    dos pozos de espoleta y el sensor arriba, y dos pares de patas de tijera que se pliegan bajo el cuerpo (en la mano)
//    y se abren hacia delante y atrás para clavarla (setClaymoreLegs). Medidas reales (216 × 83 × 35 mm). El GLB del
//    arsenal CC0 traía las patas fundidas con el cuerpo (no se podían abrir).
//  - Detonador del C4 (en la mano): cuerpo oliva con antena, palanca con bisagra atrás y el seguro (arco de alambre que
//    la bloquea) que el pulgar abate antes de apretar (setDetonatorState).
// Plantilla creada una vez (geometrías y materiales compartidos: markSharedCocoraResource) y clonada por copia; las
// piezas que se mueven se buscan por nombre y se guardan por copia la primera vez (sin asignaciones por fotograma).

import * as THREE from 'three';
import { toToonMaterial, markSharedCocoraResource } from './cocoraAssets.js';

/** Medidas de la Claymore (m): cuerpo y patas. La mina queda con el origen en el suelo, delante = +Z. */
export const CLAYMORE_DIMS = Object.freeze({ width: 0.216, height: 0.083, depth: 0.035, bulge: 0.016, legLen: 0.095, legsAt: 0.075 });
/** Altura (m) del emisor del sensor sobre el suelo (shared/config.js EXPLOSIVES['glb:landmine'].sensorHeight). */
export const CLAYMORE_EMITTER_Y = CLAYMORE_DIMS.legsAt + CLAYMORE_DIMS.height + 0.012;

const shared = (x) => markSharedCocoraResource(x);
const toon = (color, extra = {}) => shared(toToonMaterial(new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra })));

let _claymoreTpl = null;
let _detonatorTpl = null;

/** Texto estampado de la cara delantera (lienzo una vez). */
function claymoreFaceTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 80;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = '#e3dcae';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 30px Arial, sans-serif';
  g.fillText('FRONT TOWARD', 128, 24);
  g.fillText('ENEMY', 128, 58);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return shared(t);
}

/** Curva el cuerpo (y su cara) hacia +Z: el centro sobresale `bulge` respecto a los bordes. */
function bend(geo, halfW, bulge) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / halfW;
    pos.setZ(i, pos.getZ(i) + bulge * (1 - u * u));
  }
  geo.computeVertexNormals();
  return geo;
}

function buildClaymore() {
  const D = CLAYMORE_DIMS;
  const hw = D.width / 2;
  const root = new THREE.Group();
  root.name = 'claymore';
  const olive = toon('#4f5532');
  const dark = toon('#2a2c22');
  const face = shared(
    toToonMaterial(new THREE.MeshStandardMaterial({ color: '#ffffff', map: claymoreFaceTexture(), transparent: true, alphaTest: 0.3 }))
  );
  const bodyGeo = shared(bend(new THREE.BoxGeometry(D.width, D.height, D.depth, 14, 1, 1), hw, D.bulge));
  const body = new THREE.Mesh(bodyGeo, olive);
  body.name = 'clay_body';
  body.position.y = D.legsAt + D.height / 2;
  root.add(body);
  // Letras en la cara convexa (un pelo por delante de ella)
  const faceGeo = shared(bend(new THREE.PlaneGeometry(D.width * 0.8, D.height * 0.62, 12, 1), hw, D.bulge));
  const text = new THREE.Mesh(faceGeo, face);
  text.name = 'clay_face';
  text.position.set(0, D.legsAt + D.height * 0.48, D.depth / 2 + 0.0012);
  root.add(text);
  // Arriba: mira de ranura en el centro, dos pozos de espoleta y el emisor del sensor (lente roja hacia delante)
  const top = D.legsAt + D.height;
  const sightGeo = shared(new THREE.BoxGeometry(0.014, 0.014, 0.022));
  const sight = new THREE.Mesh(sightGeo, dark);
  sight.position.set(0, top + 0.007, 0.004);
  root.add(sight);
  const wellGeo = shared(new THREE.CylinderGeometry(0.008, 0.009, 0.012, 10));
  for (const x of [-0.05, 0.05]) {
    const w = new THREE.Mesh(wellGeo, dark);
    w.position.set(x, top + 0.006, 0.006);
    root.add(w);
  }
  const lensGeo = shared(new THREE.CylinderGeometry(0.004, 0.004, 0.004, 8).rotateX(Math.PI / 2));
  const lens = new THREE.Mesh(lensGeo, shared(new THREE.MeshBasicMaterial({ color: '#ff3b2f' })));
  lens.name = 'clay_lens';
  lens.position.set(0, top + 0.007, 0.02);
  root.add(lens);
  // Patas de tijera: un par a cada lado, una hacia delante y otra hacia atrás (pivote bajo el cuerpo)
  const legGeo = shared(new THREE.BoxGeometry(0.006, D.legLen, 0.007).translate(0, -D.legLen / 2, 0));
  const open = 0.42;
  for (const side of [-1, 1]) {
    for (const fb of [1, -1]) {
      const leg = new THREE.Mesh(legGeo, dark);
      leg.name = `clay_leg_${side > 0 ? 'r' : 'l'}${fb > 0 ? 'f' : 'b'}`;
      leg.position.set(side * (hw - 0.025), D.legsAt + 0.004, fb * 0.006);
      // Abierta: hacia delante (+Z) o atrás y abajo; plegada: tumbada bajo el cuerpo hacia el centro
      const qOpen = new THREE.Quaternion().setFromEuler(new THREE.Euler(-fb * open, 0, side * 0.12));
      const qFold = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -side * (Math.PI / 2 - 0.04)));
      leg.userData.qOpen = qOpen.toArray();
      leg.userData.qFold = qFold.toArray();
      leg.quaternion.copy(qOpen);
      root.add(leg);
    }
  }
  return root;
}

/**
 * Claymore nueva (copia de la plantilla), con las patas abiertas.
 * @returns {THREE.Group}
 */
export function createClaymoreModel() {
  _claymoreTpl ??= buildClaymore();
  const m = _claymoreTpl.clone(true);
  m.userData.isClaymore = true;
  return m;
}

const _legs = new WeakMap();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
/**
 * Abre (1) o pliega (0) las patas de una Claymore (también la de la mano).
 * @param {THREE.Object3D} model
 * @param {number} open 0..1
 */
export function setClaymoreLegs(model, open) {
  let legs = _legs.get(model);
  if (!legs) {
    legs = [];
    model.traverse((o) => {
      if (o.name.startsWith('clay_leg_')) legs.push(o);
    });
    _legs.set(model, legs);
  }
  const k = open < 0 ? 0 : open > 1 ? 1 : open;
  const s = k * k * (3 - 2 * k);
  for (const leg of legs) {
    _qa.fromArray(leg.userData.qFold);
    _qb.fromArray(leg.userData.qOpen);
    leg.quaternion.copy(_qa).slerp(_qb, s);
  }
}

function buildDetonator() {
  const root = new THREE.Group();
  root.name = 'detonator';
  const olive = toon('#4a5130');
  const dark = toon('#1f211b');
  const steel = toon('#9aa0a2', { metalness: 0.7, roughness: 0.35 });
  // Cuerpo: 3.6 × 3 × 10 cm, delante (+Z) hacia donde apunta el pulgar
  const body = new THREE.Mesh(shared(new THREE.BoxGeometry(0.036, 0.03, 0.1)), olive);
  body.name = 'det_body';
  root.add(body);
  // Antena de radio atrás
  const ant = new THREE.Mesh(shared(new THREE.CylinderGeometry(0.0022, 0.0028, 0.07, 6).translate(0, 0.035, 0)), dark);
  ant.position.set(0.011, 0.015, -0.042);
  ant.rotation.x = -0.25;
  root.add(ant);
  // Palanca: bisagra atrás arriba, se aprieta contra el cuerpo
  const lever = new THREE.Group();
  lever.name = 'det_lever';
  lever.position.set(0, 0.016, -0.046);
  const lv = new THREE.Mesh(shared(new THREE.BoxGeometry(0.03, 0.007, 0.088).translate(0, 0.0035, 0.044)), dark);
  lever.add(lv);
  root.add(lever);
  // Seguro: arco de alambre con bisagra delante; arriba (de pie) bloquea la palanca, abatido queda tumbado delante
  const bail = new THREE.Group();
  bail.name = 'det_bail';
  bail.position.set(0, 0.016, 0.046);
  const wireV = shared(new THREE.CylinderGeometry(0.0016, 0.0016, 0.03, 5).translate(0, 0.015, 0));
  const wireH = shared(new THREE.CylinderGeometry(0.0016, 0.0016, 0.034, 5).rotateZ(Math.PI / 2).translate(0, 0.03, 0));
  for (const x of [-0.016, 0.016]) {
    const w = new THREE.Mesh(wireV, steel);
    w.position.x = x;
    bail.add(w);
  }
  bail.add(new THREE.Mesh(wireH, steel));
  root.add(bail);
  // Testigo: rojo al quitar el seguro
  const led = new THREE.Mesh(
    shared(new THREE.SphereGeometry(0.0035, 8, 6)),
    new THREE.MeshBasicMaterial({ color: '#3a1512' })
  );
  led.name = 'det_led';
  led.position.set(-0.0185, 0.006, 0.03);
  root.add(led);
  return root;
}

/**
 * Detonador nuevo (copia de la plantilla). El testigo tiene material propio (cambia de color).
 * @returns {THREE.Group}
 */
export function createDetonatorModel() {
  _detonatorTpl ??= buildDetonator();
  const m = _detonatorTpl.clone(true);
  const led = m.getObjectByName('det_led');
  if (led) led.material = led.material.clone();
  m.userData.isDetonator = true;
  return m;
}

const _detParts = new WeakMap();
const _ledOff = new THREE.Color('#3a1512');
const _ledOn = new THREE.Color('#ff3020');
/**
 * Seguro abatido (0 = puesto, 1 = quitado) y palanca apretada (0..1).
 * @param {THREE.Object3D} model
 * @param {number} safety
 * @param {number} press
 */
export function setDetonatorState(model, safety, press) {
  let parts = _detParts.get(model);
  if (!parts) {
    parts = { lever: model.getObjectByName('det_lever'), bail: model.getObjectByName('det_bail'), led: model.getObjectByName('det_led') };
    _detParts.set(model, parts);
  }
  const s = safety < 0 ? 0 : safety > 1 ? 1 : safety;
  const p = press < 0 ? 0 : press > 1 ? 1 : press;
  // Palanca levantada 0.3 rad en reposo, contra el cuerpo al apretar
  if (parts.lever) parts.lever.rotation.x = -(0.3 * (1 - p) + 0.015 * p);
  // El seguro gira hacia delante y queda tumbado (~2 rad)
  if (parts.bail) parts.bail.rotation.x = 2.05 * s * s * (3 - 2 * s);
  if (parts.led) parts.led.material.color.copy(s > 0.6 ? _ledOn : _ledOff);
}

/** Libera lo propio de una copia (el testigo del detonador); lo compartido queda. */
export function disposeExplosiveModel(model) {
  model.removeFromParent();
  const led = model.getObjectByName?.('det_led');
  if (led?.material) led.material.dispose();
}
