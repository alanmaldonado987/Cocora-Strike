// client/js/world/maleconSouthIndustry.js
// Zona industrial de la Zona Sur, entre el Caño La Campiña y el del batiente (como la foto satelital): bodegas largas de
// techo metálico a las que se puede entrar (portón enrollable al frente y puerta de servicio), con estanterías y carga
// adentro; vías internas de asfalto; un patio de tierra con contenedores; la planta con sus tanques; y el patio de arena
// con sus montañas. Medidas y colisiones en shared/map/maleconSouthLayout.js (SOUTH_INDUSTRIAL).
// Todo lo estático se hornea en pocas mallas (una por material).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  SOUTH_END_ROADS,
  SOUTH_INDUSTRIAL,
  SOUTH_PLAZA,
  SOUTH_SHORE,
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
  const asphalt = new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#3f4247', ['#2f3236', '#55595f'], 21), roughness: 0.92 });
  const yellow = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.5 });
  const white = new THREE.MeshStandardMaterial({ color: '#f4f6f9', roughness: 0.55 });
  const soilMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: grainTexture('#3d2b1d', ['#2b1e13', '#4b3625', '#4f7a2e', '#3f6a25', '#5c8a34'], 22),
    roughness: 1
  });
  /** @type {Record<string, THREE.BufferGeometry[]>} */
  const buckets = { asphalt: [], yellow: [], white: [], bank: [], soil: [] };
  const W = (cx, off) => corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);

  /** Cinta plana a lo largo de una polilínea del corredor [[cx, off, ancho]] (ancho variable), a la altura y(i). */
  const strip = (key, pts, halfOf, yOf, latOf = () => 0) => {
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
      const y = yOf(i);
      const latOff = latOf(p, i);
      if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      for (const side of [-1, 1]) {
        const [x, z] = W(p[0] + nx * (latOff + side * h), p[1] + ny * (latOff + side * h));
        pos.push(x, y, z);
        uv.push((side * h) / 4, along / 4);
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
  /** Remuestrea una polilínea cada ~2 m (curvas suaves en las cintas). */
  const dense = (pts) => {
    const out = [];
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      for (let t = 0; t < n; t++) out.push(a.map((v, j) => v + ((b[j] ?? v) - v) * (t / n)));
    }
    out.push(pts[pts.length - 1]);
    return out;
  };
  /** Vía: asfalto, línea amarilla discontinua al centro y bordes blancos. */
  const road = (pts, yOf) => {
    const d = dense(pts);
    strip('asphalt', d, (p) => p[2] / 2, yOf);
    // Bordes blancos a 35 cm de cada orilla
    for (const side of [-1, 1]) strip('white', d, () => 0.06, (i) => yOf(i) + 0.012, (p) => side * (p[2] / 2 - 0.35));
    // Línea amarilla discontinua al centro: tramos de 3 m cada 6 m
    let acc = 0;
    let run = [];
    for (let i = 0; i < d.length; i++) {
      if (i > 0) acc += Math.hypot(d[i][0] - d[i - 1][0], d[i][1] - d[i - 1][1]);
      const on = acc % 6 < 3;
      if (on) run.push(d[i]);
      if ((!on || i === d.length - 1) && run.length > 1) {
        const base = i - run.length;
        strip('yellow', run, () => 0.08, (k) => yOf(Math.max(0, base + k)) + 0.014);
        run = [];
      } else if (!on) run = [];
    }
  };
  // Vía al parqueadero (boca abierta hacia la rotonda) y vía del lado río (rampa suave al llegar a la avenida)
  const pr = E.parkingRoad;
  road(pr, (i) => Math.max(0.12, 0.3 - i * 0.04));
  // Las dos salidas de la rotonda hacia la ciudad (boca abierta, rampa desde el anillo)
  for (const exit of E.cityExits) road(exit, (i) => Math.max(0.12, 0.3 - i * 0.04));
  const rr = E.riverRoad;
  const rrDense = dense(rr).length;
  road(rr, (i) => (i >= rrDense - 6 ? 0.12 + ((i - (rrDense - 6)) / 5) * 0.15 : 0.12));

  // Parqueadero: losa, 12 puestos por lado con sus líneas y el pasillo al medio
  {
    const P = E.parking;
    const L = P.cx1 - P.cx0;
    const D = P.off1 - P.off0;
    const [x, z] = southRectPoint(profile, P, L / 2, D / 2);
    const F = new THREE.Matrix4().makeRotationY(ROT).setPosition(x, 0, z);
    const add = (key, g, lx, y, lz) => {
      g.rotateX(-Math.PI / 2);
      g.applyMatrix4(new THREE.Matrix4().makeTranslation(lx, y, lz));
      g.applyMatrix4(F);
      buckets[key].push(g.toNonIndexed());
    };
    const slab = new THREE.PlaneGeometry(L, D);
    const uv = slab.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (L / 4), uv.getY(i) * (D / 4));
    add('asphalt', slab, 0, 0.12, 0);
    for (const side of [-1, 1]) {
      const z0 = side * (D / 2 - P.stallDepth / 2);
      for (let k = 0; k <= P.stalls; k++) add('white', new THREE.PlaneGeometry(0.12, P.stallDepth), -L / 2 + 3 + k * P.stallW, 0.135, z0);
      add('white', new THREE.PlaneGeometry(P.stalls * P.stallW, 0.12), -L / 2 + 3 + (P.stalls * P.stallW) / 2, 0.135, side * (D / 2 - P.stallDepth));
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
  const matOf = { asphalt, yellow, white, bank: mats.bankMat, soil: soilMat };
  for (const [key, geos] of Object.entries(buckets)) {
    if (!geos.length) continue;
    for (const g of geos) {
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    const mesh = new THREE.Mesh(merged, matOf[key]);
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
