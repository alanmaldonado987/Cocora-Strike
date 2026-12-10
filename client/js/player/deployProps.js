// client/js/player/deployProps.js
// Piezas del mortero y del tatuco emplazados: el arma plantada en el suelo delante del artillero, la granada que se
// carga por la boca del tubo y la coreografía de las manos (sacar la granada, llevarla a la boca, soltarla y apartarse).
// Lo usa soldierAvatar.js; las funciones de coreografía son puras (sin THREE.Object3D) para poder probarlas.

import * as THREE from 'three';
import { markSharedCocoraResource, createCocoraModel } from '../world/cocoraAssets.js';
import { AMMO_POUCH } from './deployHands.js';
import { createMuzzleFlash, muzzleFlashScale } from './muzzleFlash.js';
import { sharpenTexture, FP_TEXTURE_ANISOTROPY } from '../core/textureSharpness.js';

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
    legs: { legTopY: -0.16, legZ: [0.25, 0.62], spread: 0.42, forward: 0.22 },
    // Tarea 18 (M2 en primera persona), en el espacio de la cuna (+Z cañón, +X izquierda del tirador): el GLB trae
    // culata de fusil y no las empuñaduras de pala de la M2 de verdad; la culata se recorta en una placa trasera en
    // stockCutZ y detrás van las dos empuñaduras de pala con el gatillo de mariposa entre ellas. sightEye: el ojo
    // del artillero detrás del alza (la línea de mira va del alza, encima del cajón, al guion de la boca)
    stockCutZ: -0.5,
    widen: 1.8,
    spades: { x: 0.075, y: 0.0, z: -0.575, len: 0.105 },
    sights: { lineY: 0.2, rearZ: -0.47, rearBaseY: 0.12, frontZ: 0.725, frontBaseY: 0.07 },
    sightEye: { x: 0, y: 0.2, z: -1.05 }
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

const _Y = new THREE.Vector3(0, 1, 0);
const _legDir = new THREE.Vector3();
const _collar = new THREE.Vector3();

/** Pata recta de `a` a `b`: cilindro de alto 1 (compartido) escalado a su largo y orientado. */
function placeLeg(m, a, b) {
  _legDir.subVectors(b, a);
  const len = _legDir.length();
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_Y, _legDir.multiplyScalar(1 / len));
  m.scale.set(1, len, 1);
}

/**
 * Arma emplazada lista para colgar de la raíz del avatar: base apoyada en y = 0, tubo hacia +Z inclinado
 * `elevationDeg` (se cambia con setDeployElevation: la tabla de tiro de shared/heavyFlight.js). `userData.mouth` (boca)
 * y `userData.axis` (dirección del tubo) en el espacio del grupo; se actualizan al cambiar la elevación.
 * @param {string} weaponId
 * @param {number} elevationDeg
 */
export function createDeployProp(weaponId, elevationDeg = 60) {
  const spec = DEPLOY_PROPS[weaponId];
  if (!spec) return null;
  if (spec.kind === 'tripod') return createTripodProp(weaponId, spec);
  const b = BUILD[spec.kind];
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

  // Tubo: gira sobre la rótula de la base (su +Y local a lo largo del tubo, de la culata a la boca)
  const barrel = new THREE.Group();
  barrel.position.copy(pivot);
  group.add(barrel);
  const tube = new THREE.Mesh(geo(`${spec.kind}Tube`, () => new THREE.CylinderGeometry(b.tubeR, b.tubeR * 1.05, b.tubeLen, 16, 1, true).translate(0, b.tubeLen / 2, 0)), tubeMat);
  tube.material.side = THREE.DoubleSide;
  barrel.add(tube);
  // Refuerzos: brocal en la boca y culata (mortero) o anillos y válvula soldada (pipeta de gas del tatuco)
  const ring = (t, r, h, key, m) => {
    const g = new THREE.Mesh(geo(key, () => new THREE.CylinderGeometry(r, r, h, 16)), m);
    g.position.set(0, t, 0);
    barrel.add(g);
    return g;
  };
  if (tatuco) {
    ring(0.2, b.tubeR * 1.08, 0.035, 'tatucoRing', mat('tatucoRust', 0xb4642c, 0.85, 0.3));
    ring(b.tubeLen - 0.05, b.tubeR * 1.08, 0.035, 'tatucoRing', mat('tatucoRust', 0xb4642c, 0.85, 0.3));
    ring(0.02, b.tubeR * 1.02, 0.05, 'tatucoCap', tubeMat);
  } else {
    ring(b.tubeLen - 0.015, b.tubeR * 1.35, 0.03, 'mortarMuzzle', darkMat);
    ring(0.03, b.tubeR * 1.5, 0.07, 'mortarBreech', darkMat);
  }
  ring(b.tubeLen * b.legAt, b.tubeR * 1.4, 0.06, `${spec.kind}Collar`, darkMat);
  if (!tatuco) {
    // Mira del mortero al lado del tubo, en el collar del bípode
    const sight = new THREE.Mesh(geo('mortarSight', () => new THREE.BoxGeometry(0.05, 0.06, 0.08)), darkMat);
    sight.position.set(-0.07, b.tubeLen * b.legAt + 0.02, 0);
    barrel.add(sight);
  }

  // Bípode (mortero) o caballete de madera (tatuco): dos patas del collar del tubo al suelo, delante. Los pies quedan
  // clavados donde caen con la elevación media de la tabla; al subir o bajar el tubo las patas se alargan (el
  // mecanismo de elevación) y se inclinan
  const legR = tatuco ? 0.022 : 0.012;
  const legGeo = geo(`${spec.kind}LegU`, () => new THREE.CylinderGeometry(legR, legR * 0.9, 1, 6));
  const midEl = THREE.MathUtils.degToRad(tatuco ? 58 : 64);
  const footZ = pivot.z + Math.cos(midEl) * b.tubeLen * b.legAt + b.legForward * 0.35;
  const legs = [-1, 1].map((sx) => {
    const m = new THREE.Mesh(legGeo, darkMat);
    group.add(m);
    return { mesh: m, foot: new THREE.Vector3(sx * b.legSpread, 0.01, footZ) };
  });
  let cross = null;
  if (tatuco) {
    // Travesaño del caballete
    cross = new THREE.Mesh(geo('tatucoCross', () => new THREE.BoxGeometry(b.legSpread * 1.5, 0.035, 0.035)), darkMat);
    group.add(cross);
  }

  // Caja de granadas en el suelo, donde la mano va a buscar la siguiente
  const crate = new THREE.Mesh(geo('ammoCrate', () => new THREE.BoxGeometry(0.2, 0.14, 0.3)), tatuco ? mat('tatucoWood', 0x7a5230, 0.9, 0.0) : mat('ammoCrate', 0x3f4a2a, 0.8, 0.1));
  crate.position.set(AMMO_POUCH.x - spec.baseAt.x, 0.07, AMMO_POUCH.z - spec.baseAt.z);
  group.add(crate);

  group.position.set(spec.baseAt.x, 0, spec.baseAt.z);
  Object.assign(group.userData, {
    barrel,
    legs,
    cross,
    pivot,
    build: b,
    elevDeg: NaN,
    kick: 0,
    mouth: new THREE.Vector3(),
    axis: new THREE.Vector3()
  });
  setDeployElevation(group, elevationDeg);
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false;
    }
  });
  return group;
}

/** Golpe del tubo al salir la granada: baja hacia la base y vuelve (s). */
export const DEPLOY_KICK_SEC = 0.22;
/** Lo que baja el tubo en el golpe (m). */
const KICK_M = 0.035;

/**
 * Eleva el tubo del mortero o del tatuco emplazado (grados sobre el horizonte): tubo, collar y patas; la boca y el eje
 * de userData se actualizan (los usan las manos del artillero y el origen del disparo). Sin asignaciones; no hace nada
 * si no cambió.
 * @param {THREE.Object3D} group de createDeployProp
 * @param {number} elevationDeg
 */
export function setDeployElevation(group, elevationDeg) {
  const u = group?.userData;
  if (!u?.barrel || Math.abs(elevationDeg - u.elevDeg) < 0.01) return;
  u.elevDeg = elevationDeg;
  const el = THREE.MathUtils.degToRad(elevationDeg);
  u.axis.set(0, Math.sin(el), Math.cos(el));
  u.barrel.quaternion.setFromUnitVectors(_Y, u.axis);
  _collar.copy(u.pivot).addScaledVector(u.axis, u.build.tubeLen * u.build.legAt);
  for (const leg of u.legs) placeLeg(leg.mesh, _collar, leg.foot);
  // Travesaño a media pata (al 45 % de la altura del collar)
  if (u.cross) u.cross.position.set(0, _collar.y * 0.45, _collar.z + (u.legs[0].foot.z - _collar.z) * 0.55);
  u.mouth.copy(u.pivot).addScaledVector(u.axis, u.build.tubeLen);
}

/** Sale la granada: el tubo da un golpe hacia la base (stepDeployProp lo anima). */
export function kickDeployProp(group) {
  if (group?.userData?.barrel) group.userData.kick = DEPLOY_KICK_SEC;
}

/**
 * Anima el golpe del tubo (baja rápido y vuelve despacio). Sin asignaciones.
 * @param {THREE.Object3D} group
 * @param {number} dt
 */
export function stepDeployProp(group, dt) {
  const u = group?.userData;
  if (!u?.barrel) return;
  if (u.kick <= 0) {
    if (u.kickShown) {
      u.kickShown = false;
      u.barrel.position.copy(u.pivot);
    }
    return;
  }
  u.kick = Math.max(0, u.kick - dt);
  const k = 1 - u.kick / DEPLOY_KICK_SEC; // 0 → 1
  const d = k < 0.15 ? k / 0.15 : (1 - k) / 0.85;
  u.barrel.position.copy(u.pivot).addScaledVector(u.axis, -KICK_M * d * d);
  u.kickShown = true;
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
const _spadeBasis = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0));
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
    cached = deformTripodGeometries(meshes, level, spec);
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

// Patas: vértices bajo la unión del bípode y en su franja de profundidad (espacio del modelo, antes de nivelar). Mira
// todas las mallas del modelo a la vez: el GLB trae el cuerpo y cada pata del bípode por separado (para plegarlas en
// la mano: m2Legs.js), y los pies se buscan entre todas. Una geometría por malla (null si no hay patas)
function deformTripodGeometries(meshes, level, spec) {
  const sets = meshes.map((mesh) => {
    const pos = mesh.geometry.attributes.position;
    const toModel = mesh.matrixWorld.clone();
    const pts = [];
    for (let i = 0; i < pos.count; i++) pts.push(_tv.fromBufferAttribute(pos, i).applyMatrix4(toModel).clone());
    return { mesh, pts, toMesh: toModel.clone().invert() };
  });
  const { legTopY, legZ } = spec.legs;
  const isLeg = (p) => p.y < legTopY && p.z > legZ[0] && p.z < legZ[1];
  const feet = {};
  for (const { pts } of sets) {
    for (const p of pts) {
      if (!isLeg(p) || Math.abs(p.x) < 0.04) continue;
      const k = p.x > 0 ? 1 : -1;
      if (!feet[k] || p.y < feet[k].y) feet[k] = p;
    }
  }
  if (!feet[1] || !feet[-1]) return meshes.map(() => null);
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
  return sets.map(({ mesh, pts, toMesh }) => deformTripodMesh(mesh.geometry, pts, toMesh, legs, isLeg, level, spec));
}

/** Geometría deformada de una malla del modelo (pts: sus vértices en el espacio del modelo; legs: de todas). */
function deformTripodMesh(src, pts, toMesh, legs, isLeg, level, spec) {
  const pos = src.attributes.position;
  // El GLB viene cuantizado (enteros normalizados): las posiciones nuevas salen de ese rango, van en Float32
  const geo = src.clone();
  const out = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  geo.setAttribute('position', out);
  geo.deleteAttribute('normal');
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const leg = isLeg(p) ? legs[p.x >= 0 ? 1 : -1] : null;
    p.applyMatrix4(level);
    // Culata recortada en una placa trasera (detrás van las empuñaduras de pala)
    if (!leg && spec.stockCutZ !== undefined && p.z < spec.stockCutZ - spec.headAt.z) p.z = spec.stockCutZ - spec.headAt.z;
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
  // El GLB es estrecho como un fusil (cajón de 6 cm): ensanchado al grosor de una M2 (cajón ~11 cm, camisa del cañón ~5 cm)
  if (spec.widen) model.scale.x *= spec.widen;
  cradle.position.set(head.x, head.y + spec.gripHeight, head.z);
  const group = new THREE.Group();
  group.name = `deployed_${weaponId}`;
  group.add(cradle);
  group.position.set(spec.gripAt.x, 0, spec.gripAt.z);
  group.userData.cradle = cradle;
  // Cinta nueva de la recarga (tarea 18): tira de cartuchos que cuelga de la mano izquierda (deployHands.sampleTripodReload)
  const belt = new THREE.Mesh(geo('m2Belt', () => new THREE.BoxGeometry(0.05, 0.3, 0.018).translate(0, -0.13, 0)), mat('m2Belt', 0xb08d3c, 0.45, 0.7));
  belt.name = 'm2_reload_belt';
  belt.visible = false;
  cradle.add(belt);
  group.userData.belt = belt;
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
  // Empuñaduras de pala y gatillo de mariposa (tarea 18): las manos de las dos vistas van a ellas. hands.right/left son
  // los agarres (marco como en los vehículos: +Z, el eje del puño, hacia arriba por el pulgar sobre la mariposa; +Y, los
  // nudillos, hacia delante); la recarga los mueve (soldierAvatar). sightEye: el ojo del artillero tras el alza
  const sp = spec.spades;
  // Mismo tono que el cajón (acero pavonado verdoso) y empuñaduras de polímero oscuro con los extremos redondeados
  const steel = mat('m2Steel', 0x6e7166, 0.5, 0.35);
  const polymer = mat('m2Polymer', 0x2f2a25, 0.85, 0.05);
  const plateZ = spec.stockCutZ - 0.004;
  // Placa trasera fina sobre el corte de la culata
  const plate = new THREE.Mesh(geo('m2BackPlate', () => new THREE.BoxGeometry(sp.x * 2 + 0.03, 0.12, 0.008)), steel);
  plate.position.set(0, sp.y + 0.01, plateZ);
  cradle.add(plate);
  const handleGeo = geo('m2SpadeHandle', () => new THREE.CapsuleGeometry(0.0155, sp.len - 0.031, 4, 12));
  const rodGeo = geo('m2SpadeRod', () => new THREE.CylinderGeometry(0.0055, 0.0055, 1, 8).rotateX(Math.PI / 2));
  const grips = [];
  const hands = {};
  const rodLen = plateZ - sp.z;
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(handleGeo, polymer);
    h.position.set(sx * sp.x, sp.y, sp.z);
    cradle.add(h);
    // Dos varillas finas de la placa a cada empuñadura (arriba y abajo)
    for (const dy of [-1, 1]) {
      const r = new THREE.Mesh(rodGeo, steel);
      r.scale.set(1, 1, rodLen);
      r.position.set(sx * sp.x, sp.y + dy * (sp.len * 0.5 - 0.006), sp.z + rodLen / 2);
      cradle.add(r);
    }
    grips.push(new THREE.Vector3(sx * sp.x, sp.y, sp.z));
    const anchor = new THREE.Object3D();
    anchor.name = sx < 0 ? 'm2_grip_R' : 'm2_grip_L';
    anchor.position.set(sx * sp.x, sp.y, sp.z);
    // Marco del agarre: y = nudillos (+Z de la cuna), z = pulgar (+Y), x = y × z = (-1, 0, 0)
    anchor.quaternion.setFromRotationMatrix(_spadeBasis);
    cradle.add(anchor);
    hands[sx < 0 ? 'right' : 'left'] = anchor;
  }
  // Gatillo de mariposa: dos aletas en V entre las empuñaduras, al alcance de los pulgares, sobre su eje
  const wingGeo = geo('m2ButterflyWing', () => new THREE.BoxGeometry(0.034, 0.018, 0.004));
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(wingGeo, steel);
    w.position.set(sx * 0.017, sp.y + sp.len * 0.32, sp.z + 0.012);
    w.rotation.y = sx * 0.35;
    cradle.add(w);
  }
  const pivot = new THREE.Mesh(geo('m2ButterflyPivot', () => new THREE.CylinderGeometry(0.006, 0.006, 0.03, 8)), steel);
  pivot.position.set(0, sp.y + sp.len * 0.32, sp.z + 0.016);
  cradle.add(pivot);
  // Alza de hoja (con su muesca) sobre la parte trasera del cajón y guion alto en la boca: la línea de mira va a
  // sightLineY y el ojo del artillero (sightEye) está en ella, así muesca y guion quedan en el centro de la mira
  const sl = spec.sights;
  const bladeGeo = geo('m2SightBlade', () => new THREE.BoxGeometry(0.0045, 1, 0.004));
  for (const sx of [-1, 1]) {
    const blade = new THREE.Mesh(bladeGeo, steel);
    const h = sl.lineY + 0.012 - sl.rearBaseY;
    blade.scale.y = h;
    blade.position.set(sx * 0.0095, sl.rearBaseY + h / 2, sl.rearZ);
    cradle.add(blade);
  }
  const leafBase = new THREE.Mesh(geo('m2SightLeaf', () => new THREE.BoxGeometry(0.025, 1, 0.004)), steel);
  leafBase.scale.y = sl.lineY - 0.004 - sl.rearBaseY;
  leafBase.position.set(0, sl.rearBaseY + leafBase.scale.y / 2, sl.rearZ);
  cradle.add(leafBase);
  const post = new THREE.Mesh(geo('m2FrontPost', () => new THREE.BoxGeometry(0.005, 1, 0.006)), steel);
  post.scale.y = sl.lineY - sl.frontBaseY;
  post.position.set(0, sl.frontBaseY + post.scale.y / 2, sl.frontZ);
  cradle.add(post);
  // Texturas del arma nítidas de cerca (se mira por encima del cajón: caras muy de canto)
  model.traverse((o) => {
    const m = o.material;
    if (!o.isMesh || !m?.map || m.map.anisotropy >= FP_TEXTURE_ANISOTROPY) return;
    sharpenTexture(m.map);
    m.map.needsUpdate = true;
  });
  group.userData.grips = grips;
  group.userData.hands = hands;
  group.userData.sightEye = new THREE.Vector3(spec.sightEye.x, spec.sightEye.y, spec.sightEye.z);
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
