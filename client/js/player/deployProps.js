// client/js/player/deployProps.js
// Piezas del mortero y del tatuco emplazados: el arma plantada en el suelo delante del artillero, la granada que se
// carga por la boca del tubo y la coreografía de las manos (sacar la granada, llevarla a la boca, soltarla y apartarse).
// Lo usa soldierAvatar.js; las funciones de coreografía son puras (sin THREE.Object3D) para poder probarlas.

import * as THREE from 'three';
import { markSharedCocoraResource, createCocoraModel } from '../world/cocoraAssets.js';
import { AMMO_POUCH } from './deployHands.js';
import { createMuzzleFlash, muzzleFlashScale } from './muzzleFlash.js';

/**
 * Armas emplazadas, construidas en código: el tubo se inclina con el mismo ángulo con el que el servidor lanza la
 * granada (EXPLOSIVES[...].launchAngleDeg), así lo que se ve coincide con la parábola. (Los GLB del arsenal sirven
 * para llevarlas en la mano, pero el del mortero tiene el tubo casi horizontal y el del tatuco va sobre un caballete
 * bajo.) `baseAt`: dónde se apoya la base del tubo (metros, +Z al frente, -X derecha del artillero): a su derecha y
 * con la boca al alcance de la mano arrodillado.
 */
export const DEPLOY_PROPS = Object.freeze({
  mortar_60mm: { kind: 'mortar', baseAt: { x: -0.3, z: 0.08 }, round: 'mortar' },
  tatuco: { kind: 'tatuco', baseAt: { x: -0.34, z: 0.0 }, round: 'tatuco' },
  // M2 .50: el GLB ya trae su trípode; se apoya en el suelo delante del artillero y gira con su mirada
  hmg_m2: {
    kind: 'tripod',
    model: 'm2_50cal',
    levelDeg: 26,
    gripHeight: 1.0,
    gripAt: { x: 0.12, z: 0.72 },
    headAt: { x: 0, y: -0.08, z: 0.4 },
    leftHand: { x: 0.03, y: -0.04, z: -0.28 },
    legs: { legTopY: -0.16, legZ: [0.25, 0.62], spread: 0.42, forward: 0.22 }
  }
});

/** Medidas (m) de cada arma emplazada. */
const BUILD = Object.freeze({
  mortar: { tubeLen: 0.74, tubeR: 0.031, legAt: 0.58, legSpread: 0.2, legForward: 0.42 },
  tatuco: { tubeLen: 0.86, tubeR: 0.085, legAt: 0.55, legSpread: 0.26, legForward: 0.4 }
});

const _mats = new Map();
function mat(key, color, roughness = 0.65, metalness = 0.3) {
  if (!_mats.has(key)) _mats.set(key, markSharedCocoraResource(new THREE.MeshStandardMaterial({ color, roughness, metalness })));
  return _mats.get(key);
}
const _geos = new Map();
function geo(key, make) {
  if (!_geos.has(key)) _geos.set(key, markSharedCocoraResource(make()));
  return _geos.get(key);
}

/** Pata recta de `a` a `b` (cilindro orientado). */
function leg(a, b, r, material, key) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(geo(`${key}:${len.toFixed(3)}`, () => new THREE.CylinderGeometry(r, r * 0.9, len, 6)), material);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

/**
 * Arma emplazada lista para colgar de la raíz del avatar: base apoyada en y = 0, tubo hacia +Z inclinado
 * `elevationDeg`. `userData.mouth` (boca) y `userData.axis` (dirección del tubo) en el espacio del grupo.
 * @param {string} weaponId
 * @param {number} elevationDeg
 */
export function createDeployProp(weaponId, elevationDeg = 60) {
  const spec = DEPLOY_PROPS[weaponId];
  if (!spec) return null;
  if (spec.kind === 'tripod') return createTripodProp(weaponId, spec);
  const b = BUILD[spec.kind];
  const el = (elevationDeg * Math.PI) / 180;
  const axis = new THREE.Vector3(0, Math.sin(el), Math.cos(el));
  const group = new THREE.Group();
  group.name = `deployed_${weaponId}`;
  const tatuco = spec.kind === 'tatuco';
  const tubeMat = tatuco ? mat('tatucoTube', 0x8a3a22, 0.8, 0.35) : mat('mortarTube', 0x4b5320, 0.6, 0.4);
  const darkMat = tatuco ? mat('tatucoWood', 0x7a5230, 0.9, 0.0) : mat('mortarSteel', 0x2f3329, 0.55, 0.6);
  const baseY = tatuco ? 0.05 : 0.04;
  const pivot = new THREE.Vector3(0, baseY, 0);

  // Base: placa de acero (mortero) o taco de madera (tatuco)
  const base = new THREE.Mesh(
    tatuco ? geo('tatucoBase', () => new THREE.BoxGeometry(0.3, 0.1, 0.26)) : geo('mortarBase', () => new THREE.CylinderGeometry(0.19, 0.21, 0.035, 18)),
    darkMat
  );
  base.position.set(0, tatuco ? 0.05 : 0.018, 0);
  group.add(base);

  // Tubo inclinado desde la base
  const tube = new THREE.Mesh(geo(`${spec.kind}Tube`, () => new THREE.CylinderGeometry(b.tubeR, b.tubeR * 1.05, b.tubeLen, 16, 1, true).translate(0, b.tubeLen / 2, 0)), tubeMat);
  tube.material.side = THREE.DoubleSide;
  tube.position.copy(pivot);
  tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  group.add(tube);
  // Refuerzos: brocal en la boca y culata (mortero) o anillos y válvula soldada (pipeta de gas del tatuco)
  const ring = (t, r, h, key, m) => {
    const g = new THREE.Mesh(geo(key, () => new THREE.CylinderGeometry(r, r, h, 16)), m);
    g.position.copy(pivot).addScaledVector(axis, t);
    g.quaternion.copy(tube.quaternion);
    group.add(g);
  };
  if (tatuco) {
    ring(0.2, b.tubeR * 1.08, 0.035, 'tatucoRing', mat('tatucoRust', 0xb4642c, 0.85, 0.3));
    ring(b.tubeLen - 0.05, b.tubeR * 1.08, 0.035, 'tatucoRing', mat('tatucoRust', 0xb4642c, 0.85, 0.3));
    ring(0.02, b.tubeR * 1.02, 0.05, 'tatucoCap', tubeMat);
  } else {
    ring(b.tubeLen - 0.015, b.tubeR * 1.35, 0.03, 'mortarMuzzle', darkMat);
    ring(0.03, b.tubeR * 1.5, 0.07, 'mortarBreech', darkMat);
  }

  // Bípode (mortero) o caballete de madera (tatuco): dos patas desde un collar del tubo hasta el suelo, delante
  const collar = pivot.clone().addScaledVector(axis, b.tubeLen * b.legAt);
  const footZ = collar.z + b.legForward * 0.35;
  const legR = tatuco ? 0.022 : 0.012;
  for (const sx of [-1, 1]) group.add(leg(collar, new THREE.Vector3(sx * b.legSpread, 0.01, footZ), legR, darkMat, `${spec.kind}Leg`));
  ring(b.tubeLen * b.legAt, b.tubeR * 1.4, 0.06, `${spec.kind}Collar`, darkMat);
  if (tatuco) {
    // Travesaño del caballete
    const y = collar.y * 0.45;
    const cross = new THREE.Mesh(geo('tatucoCross', () => new THREE.BoxGeometry(b.legSpread * 1.5, 0.035, 0.035)), darkMat);
    cross.position.set(0, y, (collar.z + footZ) / 2);
    group.add(cross);
  } else {
    // Mira del mortero al lado del tubo
    const sight = new THREE.Mesh(geo('mortarSight', () => new THREE.BoxGeometry(0.05, 0.06, 0.08)), darkMat);
    sight.position.copy(collar).add(new THREE.Vector3(-0.07, 0.02, 0));
    group.add(sight);
  }

  // Caja de granadas en el suelo, donde la mano va a buscar la siguiente
  const crate = new THREE.Mesh(geo('ammoCrate', () => new THREE.BoxGeometry(0.2, 0.14, 0.3)), tatuco ? mat('tatucoWood', 0x7a5230, 0.9, 0.0) : mat('ammoCrate', 0x3f4a2a, 0.8, 0.1));
  crate.position.set(AMMO_POUCH.x - spec.baseAt.x, 0.07, AMMO_POUCH.z - spec.baseAt.z);
  group.add(crate);

  group.position.set(spec.baseAt.x, 0, spec.baseAt.z);
  group.userData.mouth = pivot.clone().addScaledVector(axis, b.tubeLen);
  group.userData.axis = axis;
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false;
    }
  });
  return group;
}

let _roundGeo = null;
/** Granada de mortero (cuerpo, ojiva y aletas) o la pipeta del tatuco; el eje va a lo largo de +Y, aletas abajo. */
export function createMortarRound(kind = 'mortar') {
  _roundGeo ??= {
    body: new THREE.CylinderGeometry(0.03, 0.026, 0.16, 12).translate(0, 0.12, 0),
    nose: new THREE.ConeGeometry(0.03, 0.08, 12).translate(0, 0.24, 0),
    tail: new THREE.CylinderGeometry(0.012, 0.012, 0.08, 8).translate(0, 0.0, 0),
    fin: new THREE.BoxGeometry(0.05, 0.05, 0.004).translate(0, 0.0, 0),
    tank: new THREE.CylinderGeometry(0.055, 0.055, 0.26, 14).translate(0, 0.13, 0),
    cap: new THREE.SphereGeometry(0.055, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.26, 0)
  };
  // Compartidas entre avatares: que el dispose de un avatar no las libere
  for (const geo of Object.values(_roundGeo)) markSharedCocoraResource(geo);
  const g = _roundGeo;
  const group = new THREE.Group();
  group.name = 'mortarRound';
  if (kind === 'tatuco') {
    // Pipeta de gas recortada y rellena: cuerpo gris claro y tapa roja (se distingue del tubo óxido)
    const body = new THREE.MeshStandardMaterial({ color: 0xc9ccc4, roughness: 0.55, metalness: 0.45 });
    const cap = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.6, metalness: 0.3 });
    group.add(new THREE.Mesh(g.tank, body), new THREE.Mesh(g.cap, cap));
  } else {
    const olive = new THREE.MeshStandardMaterial({ color: 0x4b5320, roughness: 0.6, metalness: 0.35 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.45, metalness: 0.7 });
    group.add(new THREE.Mesh(g.body, olive), new THREE.Mesh(g.nose, olive), new THREE.Mesh(g.tail, steel));
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(g.fin, steel);
      fin.rotation.y = (i * Math.PI) / 2;
      fin.position.y = -0.01;
      group.add(fin);
    }
  }
  group.traverse((o) => {
    if (o.isMesh) o.frustumCulled = false;
  });
  group.visible = false;
  return group;
}

/**
 * Ametralladora emplazada a partir del GLB del arsenal: el modelo trae un bípode corto y descansa con la culata en
 * el suelo (cañón ~26° arriba). Para el emplazamiento se nivela el arma (`levelDeg`) y se alargan las patas hasta
 * el suelo, abiertas y algo adelantadas, de modo que la empuñadura queda a `gripHeight` del suelo y la culata al
 * hombro del artillero arrodillado. La geometría deformada se calcula una vez por arma y se comparte.
 */
const _tripodGeoCache = new Map();
const _tv = new THREE.Vector3();
const _levelQ = new THREE.Quaternion();

function levelTripodModel(spec) {
  const model = createCocoraModel(spec.model);
  if (!model) return null;
  model.updateMatrixWorld(true);
  const level = new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(spec.levelDeg));
  const meshes = [];
  model.traverse((o) => {
    if (o.isMesh) meshes.push(o);
  });
  let cached = _tripodGeoCache.get(spec.model);
  if (!cached) {
    cached = meshes.map((mesh) => deformTripodGeometry(mesh, level, spec));
    _tripodGeoCache.set(spec.model, cached);
  }
  meshes.forEach((mesh, i) => {
    if (cached[i]) mesh.geometry = cached[i];
  });
  const tip = model.userData.muzzleTip;
  if (tip) tip.position.applyMatrix4(level);
  const bore = model.userData.boreTip;
  if (bore) {
    // Boca real (cocoraAssets `bore`), nivelada igual: posición y dirección del cañón
    bore.position.applyMatrix4(level);
    bore.quaternion.premultiply(_levelQ.setFromRotationMatrix(level));
  }
  return model;
}

// Patas: vértices bajo la unión del bípode y en su franja de profundidad (espacio del modelo, antes de nivelar)
function deformTripodGeometry(mesh, level, spec) {
  const src = mesh.geometry;
  const pos = src.attributes.position;
  const toModel = mesh.matrixWorld.clone();
  const toMesh = toModel.clone().invert();
  const pts = [];
  for (let i = 0; i < pos.count; i++) pts.push(_tv.fromBufferAttribute(pos, i).applyMatrix4(toModel).clone());
  const { legTopY, legZ } = spec.legs;
  const isLeg = (p) => p.y < legTopY && p.z > legZ[0] && p.z < legZ[1];
  const feet = {};
  for (const p of pts) {
    if (!isLeg(p) || Math.abs(p.x) < 0.04) continue;
    const k = p.x > 0 ? 1 : -1;
    if (!feet[k] || p.y < feet[k].y) feet[k] = p;
  }
  if (!feet[1] || !feet[-1]) return null;
  const groundY = -spec.gripHeight;
  const legs = {};
  for (const k of [1, -1]) {
    const top = new THREE.Vector3(0, legTopY, feet[k].z).applyMatrix4(level);
    const foot = feet[k].clone().applyMatrix4(level);
    const seg = foot.clone().sub(top);
    const len2 = seg.lengthSq() || 1;
    // Nuevo pie: en el suelo, abierto a los lados y adelantado (cizalla: conserva el grosor de la pata)
    const target = new THREE.Vector3(k * spec.legs.spread, groundY, top.z + spec.legs.forward);
    legs[k] = { top, seg, len2, shift: target.sub(foot) };
  }
  // El GLB viene cuantizado (enteros normalizados): las posiciones nuevas salen de ese rango, van en Float32
  const geo = src.clone();
  const out = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  geo.setAttribute('position', out);
  geo.deleteAttribute('normal');
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const leg = isLeg(p) ? legs[p.x >= 0 ? 1 : -1] : null;
    p.applyMatrix4(level);
    if (leg) {
      const t = Math.max(0, Math.min(1, _tv.copy(p).sub(leg.top).dot(leg.seg) / leg.len2));
      p.addScaledVector(leg.shift, t);
    }
    p.applyMatrix4(toMesh);
    out.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  markSharedCocoraResource(geo);
  return geo;
}

/**
 * `userData.cradle`: grupo que se inclina con la mirada (gira en la cabeza del trípode); `userData.muzzleTip`: boca
 * del cañón; `userData.grips`: mano derecha (empuñadura) e izquierda (bajo la culata), en el espacio de la cuna.
 */
function createTripodProp(weaponId, spec) {
  const model = levelTripodModel(spec);
  if (!model) return null;
  const head = new THREE.Vector3(spec.headAt.x, spec.headAt.y, spec.headAt.z);
  const cradle = new THREE.Group();
  cradle.add(model);
  model.position.copy(head).negate();
  cradle.position.set(head.x, head.y + spec.gripHeight, head.z);
  const group = new THREE.Group();
  group.name = `deployed_${weaponId}`;
  group.add(cradle);
  group.position.set(spec.gripAt.x, 0, spec.gripAt.z);
  group.userData.cradle = cradle;
  group.userData.muzzleTip = model.userData.muzzleTip || null;
  // Boca real del cañón (si no coincide con muzzleTip, que sigue siendo el origen del disparo) y su fogonazo: el arma de
  // la mano se oculta al emplazarla, así que el trípode lleva el suyo (soldierAvatar.triggerFireEffect)
  group.userData.boreTip = model.userData.boreTip || null;
  const flashAt = group.userData.boreTip || group.userData.muzzleTip;
  if (flashAt) {
    const flash = createMuzzleFlash(muzzleFlashScale(weaponId));
    flashAt.add(flash);
    group.userData.muzzleFlash = flash;
  }
  const gripR = model.position.clone();
  group.userData.grips = [gripR, gripR.clone().add(new THREE.Vector3(spec.leftHand.x, spec.leftHand.y, spec.leftHand.z))];
  group.userData.mouth = new THREE.Vector3();
  group.userData.axis = new THREE.Vector3(0, 0, 1);
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false;
    }
  });
  return group;
}
