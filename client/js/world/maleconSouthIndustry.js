// client/js/world/maleconSouthIndustry.js
// Zona industrial de la Zona Sur, entre el Caño La Campiña y el del batiente (como la foto satelital): bodegas largas de
// techo metálico a las que se puede entrar (portón enrollable al frente y puerta de servicio), con estanterías y carga
// adentro; vías internas de asfalto; un patio de tierra con contenedores; la planta con sus tanques; y el patio de arena
// con sus montañas. Medidas y colisiones en shared/map/maleconSouthLayout.js (SOUTH_INDUSTRIAL).
// Todo lo estático se hornea en pocas mallas (una por material).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  ALETA,
  SOUTH_CANO_PLAZA,
  SOUTH_END_ROADS,
  SOUTH_INDUSTRIAL,
  SOUTH_PLAZA,
  SOUTH_SHORE,
  aletaDistance,
  corridorToWorldXZ,
  sampleRoadProfileCz,
  southPromenadeBands,
  southRectPoint,
  warehouseCrates,
  warehouseRacks,
  warehouseWallPieces
} from '/shared/map/maleconSouthLayout.js';

/** Giro del corredor en mundo: el eje local x va a lo largo de cx y el z a lo largo de cz. */
const ROT = -Math.PI / 4;

export function canvasTexture(w, h, draw, repeat = null) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  return t;
}

/** Lámina metálica ondulada (techo y portones). */
export function corrugatedTexture(base, dark) {
  return canvasTexture(64, 64, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) {
      g.fillStyle = dark;
      g.fillRect(x, 0, 3, h);
    }
  });
}

/** Suelo con grano (tierra, arena, asfalto, concreto): UV en metros. */
export function grainTexture(base, specks, seed) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = specks[Math.floor(rnd() * specks.length)];
      g.globalAlpha = 0.35 + rnd() * 0.4;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
    }
    g.globalAlpha = 1;
  });
}

function signTexture(text) {
  return canvasTexture(512, 112, (g, w, h) => {
    g.fillStyle = '#1e3a8a';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#f8fafc';
    g.lineWidth = 6;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#f8fafc';
    g.font = 'bold 64px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 3);
  });
}

/**
 * @param {THREE.Group} parent grupo del sector sur (marco del sector)
 * @param {number[][]} profile roadProfile del sector sur
 */
export function buildSouthIndustry(parent, profile, I = SOUTH_INDUSTRIAL) {
  const mats = {
    road: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#3f4247', ['#2f3236', '#55595f'], 11), roughness: 0.92 }),
    dirt: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#8a7356', ['#6f5b41', '#a08866', '#5d4c36'], 12), roughness: 1 }),
    sand: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#c8a96c', ['#b39257', '#dcc08a'], 13), roughness: 1 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#a4a5a2', ['#8f908d', '#b5b6b3'], 14), roughness: 0.95 }),
    floor: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#9c9e9c', ['#8a8c8a', '#b0b2b0'], 15), roughness: 0.9 }),
    wall: new THREE.MeshStandardMaterial({ color: '#d8d4cb', roughness: 0.85, side: THREE.DoubleSide }),
    wallBase: new THREE.MeshStandardMaterial({ color: '#7f8388', roughness: 0.8 }),
    roof: new THREE.MeshStandardMaterial({ color: '#ffffff', map: corrugatedTexture('#c9cdd3', '#a7acb3'), roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide }),
    shutter: new THREE.MeshStandardMaterial({ color: '#ffffff', map: corrugatedTexture('#8b939c', '#6b737c'), roughness: 0.6, metalness: 0.4 }),
    trim: new THREE.MeshStandardMaterial({ color: '#f2b705', roughness: 0.6 }),
    rackPost: new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.5, metalness: 0.4 }),
    rackBeam: new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.5, metalness: 0.3 }),
    shelf: new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.7, metalness: 0.3 }),
    cardboard: new THREE.MeshStandardMaterial({ color: '#c08a4b', roughness: 0.9 }),
    pallet: new THREE.MeshStandardMaterial({ color: '#a77b45', roughness: 0.95 }),
    crate: new THREE.MeshStandardMaterial({ color: '#8b5e34', roughness: 0.9 }),
    tank: new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.4, metalness: 0.45 }),
    band: new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.5, metalness: 0.3 }),
    pipe: new THREE.MeshStandardMaterial({ color: '#6b7280', roughness: 0.4, metalness: 0.7 }),
    plant: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.8 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff7d6', emissive: '#fff1b8', emissiveIntensity: 0.9, roughness: 0.3 })
  };
  /** @type {Record<string, THREE.BufferGeometry[]>} */
  const buckets = {};
  const castKeys = new Set(['wall', 'wallBase', 'shutter', 'rackPost', 'cardboard', 'crate', 'tank', 'plant', 'pipe', 'band']);
  const bake = (key, geo, matrix) => {
    geo.applyMatrix4(matrix);
    // Sin atributos distintos entre piezas: todas las geometrías con uv
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    (buckets[key] ||= []).push(geo.index ? geo.toNonIndexed() : geo);
  };

  /** Matriz del marco de un rectángulo (origen en su centro, x a lo largo de cx, z a lo largo de off). */
  const rectFrame = (r) => {
    const L = r.cx1 - r.cx0;
    const D = r.off1 - r.off0;
    const [x, z] = southRectPoint(profile, r, L / 2, D / 2);
    return new THREE.Matrix4().makeRotationY(ROT).setPosition(x, 0, z);
  };
  const local = (frame, x, y, z, ry = 0, rx = 0) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')),
      new THREE.Vector3(1, 1, 1)
    );
    return frame.clone().multiply(m);
  };
  /** Losa plana del tamaño del rectángulo (UV en metros / 4). */
  const slab = (key, r, y) => {
    const L = r.cx1 - r.cx0;
    const D = r.off1 - r.off0;
    const g = new THREE.PlaneGeometry(L, D);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (L / 4), uv.getY(i) * (D / 4));
    bake(key, g, local(rectFrame(r), 0, y, 0));
  };
  const box = (key, frame, w, h, d, x, y, z, ry = 0) => bake(key, new THREE.BoxGeometry(w, h, d), local(frame, x, y, z, ry));

  // 1. Vías internas y patios
  for (const r of I.roads) slab('road', r, 0.1);
  for (const y of I.yards) slab(y.kind, y, 0.09);

  // 2. Bodegas
  const signs = [];
  for (const w of I.warehouses) {
    const L = w.cx1 - w.cx0;
    const D = w.off1 - w.off0;
    const F = rectFrame(w);
    const toX = (u) => u - L / 2;
    const toZ = (v) => v - D / 2;
    slab('floor', w, 0.12);
    // Paredes (con las puertas abiertas) y zócalo gris
    for (const p of warehouseWallPieces(w)) {
      const len = Math.hypot(p.u1 - p.u0, p.v1 - p.v0);
      const alongU = Math.abs(p.v1 - p.v0) < 1e-6;
      const mx = toX((p.u0 + p.u1) / 2);
      const mz = toZ((p.v0 + p.v1) / 2);
      const ry = alongU ? 0 : Math.PI / 2;
      box('wall', F, len, w.h, 0.3, mx, w.h / 2, mz, ry);
      box('wallBase', F, len, 1.1, 0.36, mx, 0.55, mz, ry);
    }
    // Dinteles sobre las puertas, portón enrollable a medio subir y marco amarillo
    for (const d of w.doors) {
      const along = d.side === 'off0' || d.side === 'off1';
      const sideLen = along ? L : D;
      const c = d.at * sideLen;
      const mx = along ? toX(c) : toX(d.side === 'cx0' ? 0 : L);
      const mz = along ? toZ(d.side === 'off0' ? 0 : D) : toZ(c);
      const ry = along ? 0 : Math.PI / 2;
      box('wall', F, d.w, w.h - d.h, 0.3, mx, d.h + (w.h - d.h) / 2, mz, ry);
      if (d.w >= 4 && !d.passage) {
        box('shutter', F, d.w, 1.2, 0.12, mx, d.h - 0.6, mz, ry);
        for (const s of [-1, 1]) {
          const ox = along ? (s * (d.w / 2 + 0.12)) : 0;
          const oz = along ? 0 : (s * (d.w / 2 + 0.12));
          box('trim', F, along ? 0.24 : 0.4, d.h, along ? 0.4 : 0.24, mx + ox, d.h / 2, mz + oz);
        }
      }
      // Letrero sobre el portón (por fuera)
      if (d.w >= 4 && !d.passage && w.label) {
        const out = { off0: [0, -1], off1: [0, 1], cx0: [-1, 0], cx1: [1, 0] }[d.side];
        const sx = mx + out[0] * 0.22;
        const sz = mz + out[1] * 0.22;
        const face = { off0: Math.PI, off1: 0, cx0: -Math.PI / 2, cx1: Math.PI / 2 }[d.side];
        signs.push({ frame: F, x: sx, y: Math.min(w.h - 0.6, d.h + 0.75), z: sz, ry: face, text: w.label });
      }
    }
    // Techo a dos aguas (cumbrera a lo largo de la bodega) y culatas triangulares
    const rise = D * 0.12;
    const slopeLen = Math.hypot(D / 2, rise) + 0.5;
    const tilt = Math.atan2(rise, D / 2);
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(L + 0.8, 0.1, slopeLen);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (L / 2), uv.getY(i) * 2);
      bake('roof', g, local(F, 0, w.h + rise / 2, s * (D / 4), 0, s * tilt));
    }
    for (const s of [-1, 1]) {
      const tri = new THREE.Shape();
      tri.moveTo(-D / 2, 0);
      tri.lineTo(D / 2, 0);
      tri.lineTo(0, rise);
      tri.closePath();
      bake('wall', new THREE.ShapeGeometry(tri), local(F, s * (L / 2), w.h, 0, Math.PI / 2));
    }
    // Lámparas colgantes
    for (let u = 4; u < L - 2; u += 7) {
      for (const v of [D * 0.3, D * 0.7]) box('lamp', F, 1.2, 0.08, 0.3, toX(u), w.h - 0.4, toZ(v));
    }
    // Estanterías: postes azules, largueros naranjas, entrepaños y carga
    for (const r of warehouseRacks(w)) {
      const len = r.u1 - r.u0;
      const n = Math.max(1, Math.round(len / 2.7));
      for (let i = 0; i <= n; i++) {
        const u = r.u0 + (len * i) / n;
        for (const dz of [-0.5, 0.5]) box('rackPost', F, 0.09, 3.4, 0.09, toX(u), 1.7, toZ(r.v) + dz);
      }
      for (const y of [0.25, 1.35, 2.45]) {
        for (const dz of [-0.5, 0.5]) box('rackBeam', F, len, 0.1, 0.08, toX((r.u0 + r.u1) / 2), y, toZ(r.v) + dz);
        box('shelf', F, len, 0.04, 1.0, toX((r.u0 + r.u1) / 2), y + 0.07, toZ(r.v));
        // Cajas de cartón sobre pallets, con huecos
        for (let i = 0; i < n; i++) {
          if ((i * 7 + Math.round(y * 10)) % 4 === 3) continue;
          const u = r.u0 + (len * (i + 0.5)) / n;
          box('pallet', F, 1.1, 0.13, 0.9, toX(u), y + 0.16, toZ(r.v));
          const bh = 0.5 + ((i + Math.round(y)) % 3) * 0.15;
          box('cardboard', F, 1.0, bh, 0.8, toX(u), y + 0.23 + bh / 2, toZ(r.v));
        }
      }
    }
    // Cajas de carga apiladas (giro 0 en mundo: así son sus colisiones)
    for (const c of warehouseCrates(w)) {
      const [x, z] = southRectPoint(profile, w, c.u, c.v);
      for (let k = 0; k < c.levels; k++) {
        const g = new THREE.BoxGeometry(c.s, c.s, c.s);
        bake('crate', g, new THREE.Matrix4().makeTranslation(x, 0.1 + c.s * (k + 0.5), z));
      }
    }
  }

  // 3. Planta química: edificio cerrado, tanques con franja y tubería
  if (I.plant) {
    const b = I.plant.building;
    const L = b.cx1 - b.cx0;
    const D = b.off1 - b.off0;
    const F = rectFrame(b);
    box('plant', F, L, b.h, D, 0, b.h / 2, 0);
    box('wallBase', F, L + 0.1, 1.0, D + 0.1, 0, 0.5, 0);
    box('roof', F, L + 0.6, 0.15, D + 0.6, 0, b.h + 0.07, 0);
    const chim = new THREE.CylinderGeometry(0.45, 0.55, 6, 12);
    bake('pipe', chim, local(F, L / 2 - 2, b.h + 3, D / 2 - 2));
    signs.push({ frame: F, x: 0, y: b.h - 1, z: -D / 2 - 0.05, ry: Math.PI, text: 'PLANTA' });
  }
  const yardPoint = (cx, off) => {
    const y = I.yards.find((r) => cx >= r.cx0 && cx <= r.cx1 && off >= r.off0 && off <= r.off1) || I.yards[0];
    return southRectPoint(profile, y, cx - y.cx0, off - y.off0);
  };
  const tankPts = [];
  for (const t of I.plant?.tanks || []) {
    const [x, z] = yardPoint(t.cx, t.off);
    tankPts.push([x, z, t]);
    bake('tank', new THREE.CylinderGeometry(t.r, t.r, t.h, 24), new THREE.Matrix4().makeTranslation(x, 0.09 + t.h / 2, z));
    bake('tank', new THREE.SphereGeometry(t.r, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.25, 1), new THREE.Matrix4().makeTranslation(x, 0.09 + t.h, z));
    bake('band', new THREE.CylinderGeometry(t.r + 0.03, t.r + 0.03, 0.6, 24, 1, true), new THREE.Matrix4().makeTranslation(x, t.h * 0.62, z));
  }
  // Tubería elevada entre los tanques y la planta
  if (I.plant) {
    const b = I.plant.building;
    const [px, pz] = southRectPoint(profile, b, (b.cx1 - b.cx0) / 2, 0);
    for (const [x, z] of tankPts) {
      const a = new THREE.Vector3(x, 3.2, z);
      const c = new THREE.Vector3(px, 3.2, pz);
      const len = a.distanceTo(c);
      const g = new THREE.CylinderGeometry(0.18, 0.18, len, 8);
      g.rotateZ(Math.PI / 2);
      const m = new THREE.Matrix4().makeRotationY(-Math.atan2(c.z - a.z, c.x - a.x)).setPosition((a.x + c.x) / 2, 3.2, (a.z + c.z) / 2);
      bake('pipe', g, m);
    }
  }

  // 4. Montañas de arena y contenedores
  for (const p of I.piles) {
    const [x, z] = yardPoint(p.cx, p.off);
    bake('sand', new THREE.ConeGeometry(p.r, p.h, 18, 1), new THREE.Matrix4().makeTranslation(x, 0.09 + p.h / 2, z));
  }
  for (const c of I.containers) {
    const [x, z] = yardPoint(c.cx, c.off);
    const key = `container_${c.color}`;
    if (!mats[key]) {
      mats[key] = new THREE.MeshStandardMaterial({ color: '#ffffff', map: corrugatedTexture(c.color, '#00000055'), roughness: 0.7, metalness: 0.3 });
      castKeys.add(key);
    }
    const g = new THREE.BoxGeometry(c.len, 2.59, c.wid);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i));
    bake(key, g, new THREE.Matrix4().makeTranslation(x, 0.1 + 1.295, z));
  }

  // 5. Mallas horneadas (una por material)
  const group = new THREE.Group();
  group.name = 'SouthIndustrialZone';
  for (const [key, geos] of Object.entries(buckets)) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.name = `SouthIndustry_${key}`;
    mesh.receiveShadow = true;
    mesh.castShadow = castKeys.has(key);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  }
  // Letreros (con texto: en el mapa unido el Sur va reflejado y el cargador los vuelve a reflejar)
  for (const s of signs) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 0.92),
      new THREE.MeshStandardMaterial({ color: '#ffffff', map: signTexture(s.text), roughness: 0.5 })
    );
    const m = local(s.frame, s.x, s.y, s.z, s.ry);
    m.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.userData.mirrorText = true;
    group.add(mesh);
  }
  parent.add(group);
  return group;
}

/** Tramo [desde, hasta] (índices de sus puntos) de la primera salida a la ciudad que se dibuja en línea recta. */
const CITY_EXIT_STRAIGHT = Object.freeze([4, 68]);
let _drawnExits = null;
/** Las salidas de la rotonda tal como se dibujan (la primera, recta en su tramo libre): lo demás del cliente las esquiva. */
export function drawnCityExits() {
  _drawnExits ??= SOUTH_END_ROADS.cityExits.map((exit, i) => (i === 0 ? straightenPath(exit, CITY_EXIT_STRAIGHT[0], CITY_EXIT_STRAIGHT[1]) : exit));
  return _drawnExits;
}

/**
 * La polilínea [cx, off, ancho] con el tramo entre los puntos i0 e i1 en línea recta (mismo paso, el ancho interpolado).
 * @param {ReadonlyArray<ReadonlyArray<number>>} pts
 */
export function straightenPath(pts, i0, i1) {
  if (!(i1 > i0 + 1) || i1 >= pts.length) return pts;
  const a = pts[i0];
  const b = pts[i1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(2, Math.ceil(len / 1.6));
  const mid = [];
  for (let k = 1; k < n; k++) {
    const t = k / n;
    mid.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  }
  return [...pts.slice(0, i0 + 1), ...mid, ...pts.slice(i1)];
}

/**
 * Al sur de la Aleta y del lado río (shared/map/maleconSouthLayout.js, SOUTH_END_ROADS y SOUTH_SHORE): la vía que sale
 * de la rotonda en curva al parqueadero (12 puestos por lado), el parqueadero, la vía del lado río que entra en curva
 * a la avenida (un carril de ida y uno de venida, línea amarilla al centro), los muros de las orillas reales del río y
 * la franja de tierra oscura y fértil junto al malecón.
 * @param {THREE.Group} parent
 * @param {number[][]} profile
 * @param {{ bankMat: THREE.Material }} mats
 */
export function buildSouthEnd(parent, profile, mats) {
  const E = SOUTH_END_ROADS;
  const S = SOUTH_SHORE;
  const CP = SOUTH_CANO_PLAZA;
  const asphalt = new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#43474d', ['#35393e', '#55595f'], 21), roughness: 0.9 });
  asphalt.userData.asphalt = true;
  const bayConcrete = new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#d5cfc4', ['#c7c0b4', '#e2ddd3'], 27), roughness: 0.88 });
  const yellow = new THREE.MeshStandardMaterial({ color: '#f5c518', roughness: 0.48 });
  const white = new THREE.MeshStandardMaterial({ color: '#f4f6f9', roughness: 0.52 });
  const paver = mats.paverMat || new THREE.MeshStandardMaterial({ color: '#d8c39e', roughness: 0.88 });
  const curb = mats.curbMat || new THREE.MeshStandardMaterial({ color: '#cfd3d7', roughness: 0.86 });
  const lawn = mats.lawnMat || new THREE.MeshStandardMaterial({ color: '#5c9442', roughness: 0.92 });
  const pergolaRoofMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: canvasTexture(128, 128, (g, w, h) => {
      g.fillStyle = '#738aa1';
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 16) {
        g.fillStyle = y % 32 === 0 ? '#dce6f0' : '#5c7288';
        g.fillRect(0, y, w, 3);
      }
    }),
    roughness: 0.48,
    metalness: 0.28,
    side: THREE.DoubleSide
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#3f464e', roughness: 0.45, metalness: 0.65 });
  const boothWallMat = new THREE.MeshStandardMaterial({ color: '#f5f5f2', roughness: 0.78 });
  const boothGlassMat = new THREE.MeshStandardMaterial({ color: '#22303f', roughness: 0.2, metalness: 0.55 });
  const soilMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: grainTexture('#3d2b1d', ['#2b1e13', '#4b3625', '#4f7a2e', '#3f6a25', '#5c8a34'], 22),
    roughness: 1
  });
  /** @type {Record<string, THREE.BufferGeometry[]>} */
  const buckets = {
    asphalt: [],
    bayConcrete: [],
    yellow: [],
    white: [],
    paver: [],
    curb: [],
    lawn: [],
    pergolaRoof: [],
    steel: [],
    boothWall: [],
    boothGlass: [],
    bank: [],
    soil: []
  };
  const W = (cx, off) => corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
  const distToAleta = (cx, off) => aletaDistance(profile, cx, sampleRoadProfileCz(profile, cx) + off);

  /** Agrega una geometría ya en espacio mundial al bucket indicado (asegurando UV y no-indexado para mergeGeometries). */
  const pushGeo = (key, g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    if (!ng.attributes.uv) {
      const p = ng.attributes.position;
      const uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        uv[i * 2] = p.getX(i) * 0.25;
        uv[i * 2 + 1] = p.getZ(i) * 0.25;
      }
      ng.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    ng.computeVertexNormals();
    buckets[key].push(ng);
  };

  /** Convierte un polígono 2D del corredor [[cx, off], ...] en una losa horizontal extruida o plana en mundo. */
  const addCorridorPolygon = (key, poly, topY, thickness = 0, uvScale = [0.34, 1 / 3.2]) => {
    if (poly.length < 3) return;
    const shape = new THREE.Shape();
    poly.forEach(([cx, off], i) => {
      const [x, z] = W(cx, off);
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    const g = thickness > 0
      ? new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false })
      : new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    g.translate(0, thickness > 0 ? topY - thickness : topY, 0);
    const p = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * uvScale[0], p.getZ(i) * uvScale[1]);
    uv.needsUpdate = true;
    pushGeo(key, g);
  };

  /** Cinta plana a lo largo de una polilínea del corredor [[cx, off, ancho]] (ancho variable), a la altura y(i). */
  const strip = (key, pts, halfOf, yOf, latOf = () => 0, uvPerM = 0.25) => {
    if (!pts || pts.length < 2) return;
    const pos = [];
    const uv = [];
    const idx = [];
    let along = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      let tx = b[0] - a[0];
      let ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      const nx = -ty;
      const ny = tx;
      const h = halfOf(p, i);
      const y = yOf(i, p);
      const latOff = latOf(p, i);
      if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      for (const side of [-1, 1]) {
        const [x, z] = W(p[0] + nx * (latOff + side * h), p[1] + ny * (latOff + side * h));
        pos.push(x, y, z);
        uv.push((side * h) * uvPerM, along * uvPerM);
      }
      if (i > 0) {
        const k = (i - 1) * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) {
      for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
      g.setIndex(idx);
      g.computeVertexNormals();
    }
    buckets[key].push(g.toNonIndexed());
  };

  /** Remuestrea una polilínea cada ~1.2 m para curvas completamente continuas. */
  const dense = (pts) => {
    const out = [];
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.2));
      for (let t = 0; t < n; t++) out.push(a.map((v, j) => v + ((b[j] ?? v) - v) * (t / n)));
    }
    out.push(pts[pts.length - 1]);
    return out;
  };

  /**
   * Construye una vía curva a nivel del anillo de la Aleta, extendiendo suavemente una garganta abocinada de asfalto hasta
   * dentro del anillo (`r ≈ 28 m`) para que no quede ninguna franja de pasto en la boca, pero recortando limpiamente sus
   * líneas blancas/amarillas justo en `ALETA.ringOuterR` para que NUNCA atraviesen ni se coman las líneas de la rotonda.
   */
  const road = (pts, yOf, { centerColor = 'yellow', innerEdgeMinCx = Infinity } = {}) => {
    const d = dense(pts);
    const asphaltPts = [...d];
    let throatDir = null;
    if (asphaltPts.length > 1 && distToAleta(asphaltPts[0][0], asphaltPts[0][1]) < ALETA.walkOuterR + 2.5) {
      const p0 = asphaltPts[0];
      const p1 = asphaltPts[1];
      const dx = p0[0] - p1[0];
      const dy = p0[1] - p1[1];
      const dl = Math.hypot(dx, dy) || 1;
      const ux = dx / dl;
      const uy = dy / dl;
      throatDir = [ux, uy, p0];
      asphaltPts.unshift(
        [p0[0] + ux * 4.8, p0[1] + uy * 4.8, p0[2] + 4.4],
        [p0[0] + ux * 2.4, p0[1] + uy * 2.4, p0[2] + 2.2]
      );
    }
    strip('asphalt', asphaltPts, (p) => p[2] / 2, yOf);
    // Retornos laterales de sardinel en la boca de la rotonda para empalmar con los arcos de andén
    if (throatDir) {
      const [ux, uy, p0] = throatDir;
      const throatSeg = [
        [p0[0] + ux * 2.8, p0[1] + uy * 2.8, p0[2] + 2.4],
        [p0[0], p0[1], p0[2]],
        [d[Math.min(3, d.length - 1)][0], d[Math.min(3, d.length - 1)][1], d[Math.min(3, d.length - 1)][2]]
      ];
      for (const side of [-1, 1]) {
        strip('curb', dense(throatSeg), () => 0.18, (_i, p) => yOf(0, p) + 0.058, (p) => side * (p[2] / 2 + 0.16), 1);
      }
    }
    // Filtrar los puntos fuera del anillo exterior de la rotonda para que la demarcación empalme tangencialmente
    const outsideRing = d.filter((p) => distToAleta(p[0], p[1]) >= ALETA.ringOuterR - 0.15);
    if (outsideRing.length > 1) {
      for (const side of [-1, 1]) {
        // En la bifurcación norte (northIn / northOut), la línea interior junto al eje central solo nace al abrirse la isleta
        const edgePts =
          innerEdgeMinCx < Infinity && ((pts === E.northIn && side === 1) || (pts === E.northOut && side === 1))
            ? outsideRing.filter((p) => p[0] <= innerEdgeMinCx)
            : outsideRing;
        if (edgePts.length > 1) {
          strip('white', edgePts, () => 0.065, (_i, p) => yOf(0, p) + 0.007, (p) => side * (p[2] / 2 - 0.32));
        }
      }
      let acc = 0;
      let run = [];
      for (let i = 0; i < outsideRing.length; i++) {
        if (i > 0) acc += Math.hypot(outsideRing[i][0] - outsideRing[i - 1][0], outsideRing[i][1] - outsideRing[i - 1][1]);
        const jump = i > 0 && Math.hypot(outsideRing[i][0] - outsideRing[i - 1][0], outsideRing[i][1] - outsideRing[i - 1][1]) > 3.5;
        const on = !jump && acc % 6 < 2.8;
        if (on) run.push(outsideRing[i]);
        if ((!on || i === outsideRing.length - 1) && run.length > 1) {
          strip(centerColor, run, () => 0.07, (_k, p) => yOf(0, p) + 0.008);
          run = [];
        } else if (!on) run = [];
      }
    }
  };

  // 1. Bifurcación curva desde el Puente Levadizo hacia la rotonda + Isleta triangular de achurado amarillo (Fotos 1 y 3)
  const yNorth = (_i, p) => {
    const t = Math.max(0, Math.min(1, (-171.0 - p[0]) / 10.5));
    return 0.272 + (ALETA.ringTop - 0.002 - 0.272) * (t * t * (3 - 2 * t));
  };
  road(E.northIn, yNorth, { centerColor: 'white', innerEdgeMinCx: -182.2 });
  road(E.northOut, yNorth, { centerColor: 'white', innerEdgeMinCx: -182.2 });
  // Doble línea amarilla central continua entre el estribo del puente (-170.5) y la punta de la isleta triangular (-182.5)
  {
    const approachAxis = dense([[-170.6, 0.0, 0.4], [-176.5, 0.04, 0.4], [-182.5, 0.15, 0.4]]);
    for (const lat of [-0.14, 0.14]) {
      strip('yellow', approachAxis, () => 0.055, (_i, p) => yNorth(0, p) + 0.008, () => lat);
    }
  }
  // Delantal de asfalto bajo la isleta canalizadora + achurado diagonal amarillo reflectivo (Fotos 1 y 3)
  addCorridorPolygon('asphalt', E.northSplitter, ALETA.ringTop - 0.001, 0.24, [0.25, 0.25]);
  {
    const sp = E.northSplitter;
    // Borde perimetral amarillo continuo de la isleta triangular
    const spClosed = [...sp, sp[0]];
    strip('yellow', dense(spClosed.map(([cx, off]) => [cx, off, 0.24])), () => 0.09, () => ALETA.ringTop + 0.007);
    // Barras diagonales amarillas internas (achurado en espiga dentro del triángulo)
    const inSplitter = (cx, off) => {
      let ins = false;
      for (let i = 0, j = sp.length - 1; i < sp.length; j = i++) {
        const [xi, yi] = sp[i];
        const [xj, yj] = sp[j];
        if (yi > off !== yj > off && cx < ((xj - xi) * (off - yi)) / (yj - yi) + xi) ins = !ins;
      }
      return ins;
    };
    for (let c0 = -202.5; c0 <= -183.0; c0 += 2.6) {
      const seg = [];
      for (let s = -4; s <= 12; s += 0.35) {
        const cx = c0 + s * 0.42;
        const off = s;
        if (inSplitter(cx, off)) seg.push([cx, off, 0.45]);
      }
      if (seg.length > 1) strip('yellow', [seg[0], seg[seg.length - 1]], () => 0.22, () => ALETA.ringTop + 0.007);
    }
  }
  // Andén curvo oeste acompañando suavemente el borde exterior (+off, lado ciudad) de northIn desde el puente hasta la rotonda
  {
    const westIn = dense(E.northIn).filter((p) => distToAleta(p[0], p[1]) >= ALETA.ringOuterR - 0.2);
    strip('curb', westIn, () => 0.18, (_i, p) => yNorth(0, p) + 0.06, (p) => -(p[2] / 2 + 0.18), 1);
    strip('paver', westIn, () => 1.55, (_i, p) => yNorth(0, p) + 0.045, (p) => -(p[2] / 2 + 1.88), 0.34);
  }

  // 2. Vía sureste del parqueadero (a nivel exacto del anillo Y = 0.298 m) + Cebra + Bahía en espina de pescado (Fotos 1 y 2)
  const yFlat = () => ALETA.ringTop - 0.002;
  road(E.parkingRoad, yFlat, { centerColor: 'yellow' });
  // Cebra peatonal blanca en la garganta de salida de parkingRoad (Foto 1 y Foto 2)
  {
    const p0 = E.parkingRoad[1];
    const p1 = E.parkingRoad[2];
    const tx = p1[0] - p0[0];
    const ty = p1[1] - p0[1];
    const tl = Math.hypot(tx, ty) || 1;
    const ux = tx / tl;
    const uy = ty / tl;
    const nx = -uy;
    const ny = ux;
    for (let k = -3; k <= 3; k++) {
      const lat = k * 1.05;
      const a = [p0[0] - ux * 1.6 + nx * lat, p0[1] - uy * 1.6 + ny * lat, 0.46];
      const b = [p0[0] + ux * 1.6 + nx * lat, p0[1] + uy * 1.6 + ny * lat, 0.46];
      strip('white', [a, b], () => 0.23, () => ALETA.ringTop + 0.008);
    }
  }
  // Bahía de parqueadero en concreto claro adosada al costado río de parkingRoad con chaflanes a 45° y líneas en espina de pescado
  {
    const P = E.parking;
    const dx = P.endCx - P.startCx;
    const dy = P.endOff - P.startOff;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy; // normal hacia el río (-off)
    const ny = ux;
    const pt = (s, d) => [P.startCx + ux * s + nx * d, P.startOff + uy * s + ny * d];
    const rEdge = P.roadHalf - 0.2;
    const bOut = P.roadHalf + P.bayWidth;
    const bayPoly = [
      pt(-5.0, rEdge),
      pt(5.5, bOut),
      pt(len - 5.5, bOut),
      pt(len + 5.0, rEdge)
    ];
    addCorridorPolygon('bayConcrete', bayPoly, ALETA.ringTop - 0.003, 0.24, [0.25, 0.25]);
    // Bordillo perimetral exterior de la bahía
    strip('curb', dense([pt(-4.8, rEdge + 0.2), pt(5.5, bOut + 0.22), pt(len - 5.5, bOut + 0.22), pt(len + 4.8, rEdge + 0.2)].map((q) => [...q, 0.38])), () => 0.19, () => ALETA.ringTop + 0.055);
    // Líneas blancas diagonales de los puestos en espina de pescado (~45°, como en Foto 1 y Foto 2)
    const ca = Math.cos(P.angleRad);
    const sa = Math.sin(P.angleRad);
    const stallLen = 6.2;
    for (let k = 0; k <= P.stalls + 2; k++) {
      const s0 = 6.5 + k * 3.75;
      if (s0 + ca * stallLen > len - 3.0) break;
      const a = pt(s0, bOut - 0.45);
      const b = pt(s0 + ca * stallLen, bOut - 0.45 - sa * stallLen);
      strip('white', [[...a, 0.14], [...b, 0.14]], () => 0.07, () => ALETA.ringTop + 0.006);
    }
    // Línea blanca longitudinal trasera de tope de los puestos
    strip('white', [[...pt(6.2, bOut - 0.45), 0.14], [...pt(len - 6.0, bOut - 0.45), 0.14]], () => 0.07, () => ALETA.ringTop + 0.006);
  }

  // 3. Las dos salidas curvas de la rotonda hacia Isla La Loma a cota unificada (Foto 1 abajo-izquierda)
  // La primera (hacia el norte) se dibuja recta entre su salida de la rotonda y su tramo final: el trazado del servidor
  // hace una curva para esquivar 3 árboles que la recta no pisa desde el punto 4 (medido con los choques del mapa)
  for (const exit of drawnCityExits()) road(exit, yFlat, { centerColor: 'yellow' });

  // 4. Sendero diagonal continuo de adoquines bicolor/tricolor entre el talud abierto y el bosque de ribera (Foto 2 arriba-derecha)
  {
    const rr = dense(E.riverRoad);
    strip('paver', rr, (p) => p[2] / 2, () => 0.305, () => 0, 0.34);
    const rrOutsidePlaza = rr.filter((p) => p[0] < -223.5);
    if (rrOutsidePlaza.length > 1) {
      for (const side of [-1, 1]) {
        strip('curb', rrOutsidePlaza, () => 0.16, () => 0.33, (p) => side * (p[2] / 2 + 0.15), 1);
      }
    }
  }

  // 5. Plazoleta curva de la boca del caño: piso de adoquines, mirador curvo, 2 pérgolas gris-azuladas en V, 4 jardineras y caseta blanca (Foto 3)
  {
    addCorridorPolygon('paver', CP.outline, 0.322, 0.24, [0.34, 1 / 3.2]);
    strip('curb', dense(CP.outline.map(([cx, off]) => [cx, off, 0.34])), () => 0.17, () => 0.342);

    // Brazo adoquinado curvo hacia el mirador sobre la desembocadura del caño
    const lw = dense(CP.lookoutWalk);
    strip('paver', lw, (p) => p[2] / 2, () => 0.314, () => 0, 0.34);
    for (const side of [-1, 1]) strip('curb', lw, () => 0.16, () => 0.338, (p) => side * (p[2] / 2 + 0.15), 1);
    const dk = CP.lookoutDeck;
    const deckPoly = Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2;
      return [dk.cx + Math.cos(a) * dk.r, dk.off + Math.sin(a) * dk.r];
    });
    addCorridorPolygon('paver', deckPoly, 0.316, 0.25, [0.34, 1 / 3.2]);
    strip('curb', [...deckPoly, deckPoly[0]].map(([cx, off]) => [cx, off, 0.34]), () => 0.17, () => 0.342);

    // 4 jardineras verdes redondeadas partidas por senderos peatonales en cruz en el corazón de la plazoleta (Foto 3)
    const gc = CP.gardenCenter;
    for (const [qx, qo] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const wedge = [];
      const steps = 16;
      const c0 = gc.cx + qx * gc.pathHalf;
      const o0 = gc.off + qo * gc.pathHalf;
      wedge.push([c0, o0]);
      const rx = gc.rx - gc.pathHalf;
      const ro = gc.ro - gc.pathHalf;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * (Math.PI * 0.5);
        wedge.push([c0 + qx * Math.cos(a) * rx, o0 + qo * Math.sin(a) * ro]);
      }
      addCorridorPolygon('curb', wedge, 0.38, 0.12, [0.5, 0.5]);
      // Interior de césped ligeramente remetido
      const inner = [[c0 + qx * 0.22, o0 + qo * 0.22]];
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * (Math.PI * 0.5);
        inner.push([c0 + qx * 0.22 + qx * Math.cos(a) * (rx - 0.35), o0 + qo * 0.22 + qo * Math.sin(a) * (ro - 0.35)]);
      }
      addCorridorPolygon('lawn', inner, 0.39, 0.08, [0.2, 0.2]);
    }

    // Isleta jardín ovalada al suroeste de la salida del parqueadero (Fotos 1 y 2)
    {
      const tg = CP.throatGarden;
      const ca = Math.cos(tg.yaw);
      const sa = Math.sin(tg.yaw);
      const oval = (r1, r2) =>
        Array.from({ length: 28 }, (_, i) => {
          const a = (i / 28) * Math.PI * 2;
          const lx = Math.cos(a) * r1;
          const lo = Math.sin(a) * r2;
          return [tg.cx + lx * ca - lo * sa, tg.off + lx * sa + lo * ca];
        });
      addCorridorPolygon('curb', oval(tg.rx, tg.ro), 0.365, 0.12, [0.5, 0.5]);
      addCorridorPolygon('lawn', oval(tg.rx - 0.32, tg.ro - 0.32), 0.375, 0.08, [0.2, 0.2]);
    }

    // 2 Pérgolas/pabellones alargados en V abierta con cubierta acanalada gris-azulada (Foto 3)
    for (const pg of CP.pergolas) {
      const [px, pz] = W(pg.cx, pg.off);
      // En mundo: eje u del corredor gira ROT (-π/4), más yaw propio de la pérgola
      const worldYaw = ROT - pg.yaw;
      const M = new THREE.Matrix4().makeRotationY(worldYaw).setPosition(px, 0, pz);
      const place = (key, geo, lx, ly, lz) => {
        geo.applyMatrix4(new THREE.Matrix4().makeTranslation(lx, ly, lz));
        geo.applyMatrix4(M);
        pushGeo(key, geo);
      };
      // Piso bajo elevado, 6 columnas de acero, vigas perimetrales y techo gris-azulado con nervios
      place('bayConcrete', new THREE.BoxGeometry(pg.len, 0.1, pg.wid), 0, 0.33, 0);
      const hl = pg.len * 0.5 - 0.5;
      const hw = pg.wid * 0.5 - 0.35;
      for (const u of [-hl, 0, hl]) {
        for (const v of [-hw, hw]) {
          place('steel', new THREE.BoxGeometry(0.22, pg.h - 0.33, 0.22), u, 0.33 + (pg.h - 0.33) * 0.5, v);
        }
      }
      place('steel', new THREE.BoxGeometry(pg.len + 0.3, 0.18, 0.16), 0, pg.h - 0.08, -hw);
      place('steel', new THREE.BoxGeometry(pg.len + 0.3, 0.18, 0.16), 0, pg.h - 0.08, hw);
      const roof = new THREE.BoxGeometry(pg.len + 0.9, 0.14, pg.wid + 0.8);
      const ruv = roof.attributes.uv;
      for (let i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) * 2.5, ruv.getY(i) * 1.5);
      place('pergolaRoof', roof, 0, pg.h + 0.06, 0);
    }

    // Caseta blanca cuadrada entre la rotonda y el inicio de la bahía de parqueadero (Fotos 1 y 2)
    {
      const gb = CP.guardBooth;
      const [bx, bz] = W(gb.cx, gb.off);
      const M = new THREE.Matrix4().makeRotationY(ROT).setPosition(bx, 0, bz);
      const place = (key, geo, lx, ly, lz) => {
        geo.applyMatrix4(new THREE.Matrix4().makeTranslation(lx, ly, lz));
        geo.applyMatrix4(M);
        pushGeo(key, geo);
      };
      place('boothWall', new THREE.BoxGeometry(gb.hx * 2, gb.h, gb.hz * 2), 0, gb.h * 0.5 + 0.1, 0);
      place('boothWall', new THREE.BoxGeometry(gb.hx * 2 + 0.8, 0.18, gb.hz * 2 + 0.8), 0, gb.h + 0.18, 0);
      place('boothGlass', new THREE.BoxGeometry(gb.hx * 2 + 0.06, 0.95, gb.hz * 1.3), 0, 1.75, 0);
    }
  }

  // Muros de las orillas reales (bajo el borde de la tierra, frente al agua)
  const wall = (a, b) => {
    const [x0, z0] = W(a[0], a[1]);
    const [x1, z1] = W(b[0], b[1]);
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) return;
    const g = new THREE.BoxGeometry(len + 0.3, 3.1, 0.6);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0)).setPosition((x0 + x1) / 2, 0.1 - 1.55, (z0 + z1) / 2));
    buckets.bank.push(g.toNonIndexed());
  };
  const ring = (pts, closed) => {
    for (let k = 0; k < pts.length - (closed ? 0 : 1); k++) {
      const a = pts[k];
      const b = pts[(k + 1) % pts.length];
      // el lado de la tierra que queda bajo el malecón no lleva muro
      if (a[1] > -12 && b[1] > -12) continue;
      wall(a, b);
    }
  };
  ring(S.mid, true);
  ring([[S.south[0][0], -6], ...S.south], false);
  ring(S.patch, true);
  ring(S.plaza, true);

  // Franja de tierra oscura y fértil (con brotes de pasto) junto al malecón, en el césped entre los puentes
  {
    const pts = [];
    for (let cx = S.soil.cx1; cx >= S.soil.cx0; cx -= 2) pts.push([cx, southPromenadeBands(cx).railCenter - 0.4 - S.soil.width / 2, 0]);
    strip('soil', pts, () => S.soil.width / 2, () => 0.075);
  }

  // Brotes de pasto sueltos sobre la tierra fértil (matitas bajas, pocas)
  const tufts = [];
  {
    let seed = 0x736f696c;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 520; i++) {
      const cx = S.soil.cx0 + rnd() * (S.soil.cx1 - S.soil.cx0);
      const off = southPromenadeBands(cx).railCenter - 0.8 - rnd() * (S.soil.width - 1.2);
      const [x, z] = W(cx, off);
      tufts.push([x, z, 0.6 + rnd() * 0.8, rnd() * Math.PI]);
    }
  }
  const tuftParts = [0, 1.1, 2.2].map((r) => {
    const g = new THREE.ConeGeometry(0.05, 0.32, 3, 1);
    g.translate(0, 0.16, 0);
    g.rotateZ(0.35);
    g.rotateY(r);
    return g;
  });
  const tuftGeo = mergeGeometries(tuftParts, false);
  for (const g of tuftParts) g.dispose();
  const tuftInst = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ color: '#5f8f33', roughness: 0.9 }), tufts.length);
  const dummy = new THREE.Object3D();
  tufts.forEach(([x, z, sc, yaw], k) => {
    dummy.position.set(x, 0.075, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    tuftInst.setMatrixAt(k, dummy.matrix);
  });
  tuftInst.instanceMatrix.needsUpdate = true;
  tuftInst.computeBoundingSphere();
  tuftInst.frustumCulled = false;
  tuftInst.matrixAutoUpdate = false;

  const group = new THREE.Group();
  group.name = 'SouthEndRoads';
  group.add(tuftInst);
  const matOf = {
    asphalt,
    bayConcrete,
    yellow,
    white,
    paver,
    curb,
    lawn,
    pergolaRoof: pergolaRoofMat,
    steel: steelMat,
    boothWall: boothWallMat,
    boothGlass: boothGlassMat,
    bank: mats.bankMat,
    soil: soilMat
  };
  for (const [key, geos] of Object.entries(buckets)) {
    if (!geos.length) continue;
    for (const g of geos) {
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    const mesh = new THREE.Mesh(merged, matOf[key]);
    mesh.castShadow = key === 'pergolaRoof' || key === 'steel' || key === 'boothWall';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  }
  parent.add(group);
  return group;
}

/**
 * Los 4 locales de la plaza (SOUTH_PLAZA.kiosks): kioscos pequeños y sencillos a los que se entra por un lado del
 * mostrador, con techo liviano, toldo de color y letrero; afuera, mesas redondas con sillas y sombrilla.
 * @param {THREE.Group} parent
 * @param {number[][]} profile
 */
export function buildSouthPlaza(parent, profile) {
  const P = SOUTH_PLAZA;
  const [o0, o1] = P.kioskOff;
  const H = P.kioskH;
  const mats = {
    wall: new THREE.MeshStandardMaterial({ color: '#f1ebdd', roughness: 0.85, side: THREE.DoubleSide }),
    floor: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#b9a48a', ['#a8937a', '#c9b59b'], 31), roughness: 0.9 }),
    counter: new THREE.MeshStandardMaterial({ color: '#8b5e34', roughness: 0.8 }),
    roof: new THREE.MeshStandardMaterial({ color: '#ffffff', map: corrugatedTexture('#d5d8dc', '#b3b8be'), roughness: 0.55, metalness: 0.3, side: THREE.DoubleSide }),
    metal: new THREE.MeshStandardMaterial({ color: '#4b5158', roughness: 0.45, metalness: 0.6 }),
    table: new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 }),
    chair: new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.6 })
  };
  /** @type {Record<string, THREE.BufferGeometry[]>} */
  const buckets = {};
  const bake = (key, geo, matrix) => {
    geo.applyMatrix4(matrix);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    (buckets[key] ||= []).push(geo.index ? geo.toNonIndexed() : geo);
  };
  const frameOf = (r) => {
    const [x, z] = southRectPoint(profile, r, (r.cx1 - r.cx0) / 2, (r.off1 - r.off0) / 2);
    return new THREE.Matrix4().makeRotationY(ROT).setPosition(x, 0, z);
  };
  const at = (F, x, y, z, ry = 0) => F.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
  const signs = [];
  for (const k of P.kiosks) {
    const r = { cx0: k.cx0, cx1: k.cx1, off0: o0, off1: o1 };
    const L = k.cx1 - k.cx0;
    const D = o1 - o0;
    const F = frameOf(r);
    const awningKey = `awning_${k.color}`;
    if (!mats[awningKey]) {
      mats[awningKey] = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: canvasTexture(32, 32, (g, w, h) => {
          for (let x = 0; x < w; x += 8) {
            g.fillStyle = (x / 8) % 2 === 0 ? k.color : '#f8fafc';
            g.fillRect(x, 0, 8, h);
          }
        }),
        roughness: 0.7,
        side: THREE.DoubleSide
      });
    }
    // Piso, pared del fondo (lado río) y de los lados
    const floor = new THREE.PlaneGeometry(L, D);
    floor.rotateX(-Math.PI / 2);
    bake('floor', floor, at(F, 0, 0.12, 0));
    bake('wall', new THREE.BoxGeometry(L, H, 0.2), at(F, 0, H / 2, -D / 2));
    for (const s of [-1, 1]) bake('wall', new THREE.BoxGeometry(0.2, H, D), at(F, (s * L) / 2, H / 2, 0));
    // Mostrador al frente (el extremo de 1.6 m queda libre: por ahí se entra) y repisa
    const cl = L - 1.6;
    bake('counter', new THREE.BoxGeometry(cl, 1.1, 0.45), at(F, -L / 2 + cl / 2, 0.55, D / 2 - 0.22));
    bake('table', new THREE.BoxGeometry(cl + 0.1, 0.06, 0.6), at(F, -L / 2 + cl / 2, 1.13, D / 2 - 0.2));
    bake('counter', new THREE.BoxGeometry(L - 0.6, 0.9, 0.5), at(F, 0, 0.45, -D / 2 + 0.4));
    // Techo liviano y toldo de rayas que sale sobre las mesas
    bake('roof', new THREE.BoxGeometry(L + 0.6, 0.1, D + 0.4), at(F, 0, H + 0.05, 0));
    const aw = new THREE.BoxGeometry(L + 0.4, 0.05, 2.2);
    aw.rotateX(-0.28);
    bake(awningKey, aw, at(F, 0, H - 0.25, D / 2 + 1.0));
    signs.push({ F, x: 0, y: H + 0.55, z: D / 2 + 0.06, text: k.label, color: k.color });
  }
  // Cabaña de madera en el bosque (puerta del lado de la avenida) y su caminito de tierra hasta la avenida
  {
    const c = P.cabin;
    const r = { cx0: c.cx0, cx1: c.cx1, off0: c.off0, off1: c.off1 };
    const L = c.cx1 - c.cx0;
    const D = c.off1 - c.off0;
    const F = frameOf(r);
    mats.wood ||= new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: canvasTexture(64, 64, (g, w, h) => {
        for (let y = 0; y < h; y += 8) {
          g.fillStyle = (y / 8) % 2 === 0 ? '#8a5a35' : '#7a4e2d';
          g.fillRect(0, y, w, 8);
          g.fillStyle = '#5c3a21';
          g.fillRect(0, y + 7, w, 1);
        }
      }),
      roughness: 0.9,
      side: THREE.DoubleSide
    });
    mats.thatch ||= new THREE.MeshStandardMaterial({ color: '#6b4f2a', roughness: 1, side: THREE.DoubleSide });
    const floor = new THREE.PlaneGeometry(L, D);
    floor.rotateX(-Math.PI / 2);
    bake('wood', floor, at(F, 0, 0.14, 0));
    bake('wood', new THREE.BoxGeometry(L, c.h, 0.18), at(F, 0, c.h / 2, -D / 2));
    for (const sd of [-1, 1]) bake('wood', new THREE.BoxGeometry(0.18, c.h, D), at(F, (sd * L) / 2, c.h / 2, 0));
    const side = (L - c.door) / 2;
    for (const sd of [-1, 1]) bake('wood', new THREE.BoxGeometry(side, c.h, 0.18), at(F, sd * (c.door / 2 + side / 2), c.h / 2, D / 2));
    bake('wood', new THREE.BoxGeometry(c.door, c.h - 2.2, 0.18), at(F, 0, 2.2 + (c.h - 2.2) / 2, D / 2));
    // Techo a dos aguas de palma seca
    const rise = 1.4;
    const tilt = Math.atan2(rise, D / 2);
    for (const sd of [-1, 1]) {
      const g = new THREE.BoxGeometry(L + 0.8, 0.14, Math.hypot(D / 2, rise) + 0.5);
      g.applyMatrix4(new THREE.Matrix4().makeRotationX(sd * tilt));
      bake('thatch', g, at(F, 0, c.h + rise / 2, (sd * D) / 4));
    }
    for (const sd of [-1, 1]) {
      const tri = new THREE.Shape();
      tri.moveTo(-D / 2, 0);
      tri.lineTo(D / 2, 0);
      tri.lineTo(0, rise);
      tri.closePath();
      const g = new THREE.ShapeGeometry(tri);
      g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
      bake('wood', g, at(F, (sd * L) / 2, c.h, 0));
    }
    // Caminito de tierra (sobre el malecón y el bosque)
    mats.path ||= new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#7a5f43', ['#6a5139', '#8c7052', '#5e8c35'], 33), roughness: 1 });
    const pts = P.cabinPath;
    const pos = [];
    const uv = [];
    const idx = [];
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / tl;
      const ny = (b[0] - a[0]) / tl;
      for (const sd of [-1, 1]) {
        const [x, z] = corridorToWorldXZ(p[0] + (nx * sd * p[2]) / 2, sampleRoadProfileCz(profile, p[0]) + p[1] + (ny * sd * p[2]) / 2);
        // sobre el malecón a su altura; en el bosque, a ras del suelo
        pos.push(x, p[1] >= -31 ? 0.36 : 0.08, z);
        uv.push(sd * 0.5, i * 2);
      }
      if (i > 0) {
        const k = (i - 1) * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) {
      for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
      g.setIndex(idx);
      g.computeVertexNormals();
    }
    bake('path', g, new THREE.Matrix4());
  }

  // Mesas redondas con 4 sillas y sombrilla
  for (const [cx, off] of P.tables) {
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    const T = new THREE.Matrix4().makeTranslation(x, 0, z);
    bake('table', new THREE.CylinderGeometry(0.45, 0.45, 0.05, 16), T.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.76, 0)));
    bake('metal', new THREE.CylinderGeometry(0.04, 0.06, 0.74, 8), T.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.4, 0)));
    for (let a = 0; a < 4; a++) {
      const ang = (a / 4) * Math.PI * 2 + Math.PI / 4;
      const C = T.clone().multiply(new THREE.Matrix4().makeRotationY(ang).setPosition(Math.cos(ang) * 0.85, 0, Math.sin(ang) * 0.85));
      bake('chair', new THREE.BoxGeometry(0.42, 0.05, 0.42), C.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.46, 0)));
      bake('chair', new THREE.BoxGeometry(0.42, 0.45, 0.05), C.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.7, 0.2)));
      bake('metal', new THREE.CylinderGeometry(0.025, 0.025, 0.44, 6), C.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.23, 0)));
    }
    bake('metal', new THREE.CylinderGeometry(0.03, 0.03, 2.4, 6), T.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.2, 0)));
    const kc = P.kiosks.reduce((best, k) => (Math.abs((k.cx0 + k.cx1) / 2 - cx) < Math.abs((best.cx0 + best.cx1) / 2 - cx) ? k : best), P.kiosks[0]);
    bake(`awning_${kc.color}`, new THREE.ConeGeometry(1.4, 0.55, 12, 1, true), T.clone().multiply(new THREE.Matrix4().makeTranslation(0, 2.45, 0)));
  }

  const group = new THREE.Group();
  group.name = 'SouthPlazaKiosks';
  for (const [key, geos] of Object.entries(buckets)) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.castShadow = key !== 'floor';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  }
  // Letreros (con texto: el Sur va reflejado y el cargador los vuelve a reflejar)
  for (const s of signs) {
    const tex = canvasTexture(512, 112, (g, w, h) => {
      g.fillStyle = s.color;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffffff';
      g.font = 'bold 58px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(s.text, w / 2, h / 2 + 3);
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.0), new THREE.MeshStandardMaterial({ color: '#ffffff', map: tex, roughness: 0.5 }));
    at(s.F, s.x, s.y, s.z).decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.userData.mirrorText = true;
    group.add(mesh);
  }
  parent.add(group);
  return group;
}
