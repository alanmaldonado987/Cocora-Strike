// client/js/world/maleconSouthCity.js
// Lado ciudad de la Zona Sur entre la Calle 69 y la Calle 72 (como el plano): la Calle 69 y las calles de acceso, la
// zona de construcción (cerca de láminas de zinc en palos, algunas oxidadas y otras levantadas por el viento; arena
// removida, bultos, letrinas y 2 volquetas), el muro, el patio de contenedores (tierra seca, camino de las mulas y
// portón grande) y el parque de diversiones (2 montañas rusas, sillas voladoras, barco, carros chocones, taquilla y
// puestos de comida). Medidas y colisiones en shared/map/maleconSouthLayout.js (SOUTH_CITY). Las bodegas y oficinas
// las dibuja maleconSouthIndustry.js (son del mismo sistema de bodegas enterables).
//
// El sector sur va reflejado en el mapa unido: los letreros con texto llevan userData.mirrorText.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  SOUTH_CITY,
  corridorToWorldXZ,
  sampleRoadProfileCz,
  southCoasterPath,
  southCoasterSupports,
  southContainerSlots
} from '/shared/map/maleconSouthLayout.js';
// Movimiento de chocones, sillas y barco: el mismo que mueve su colisión en el servidor (maleconMovingColliders.js)
import { SOUTH_PARK_MOTION, southBumperCarPose, southShipAngle } from '/shared/map/maleconMovingColliders.js';
import { canvasTexture, corrugatedTexture, grainTexture } from './maleconSouthIndustry.js';
import { loadCocoraGltf } from './cocoraAssets.js';

const ROT = -Math.PI / 4;

function signTexture(text, bg, fg = '#ffffff') {
  return canvasTexture(512, 112, (g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = fg;
    g.font = 'bold 54px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 3);
  });
}

/**
 * @param {THREE.Group} parent grupo del sector sur
 * @param {number[][]} profile roadProfile del sur
 * @returns {{ update: (t: number) => void }} animación de las atracciones (reloj de atracciones en s)
 */
export function buildSouthCity(parent, profile) {
  const C = SOUTH_CITY;
  const W = (cx, off) => corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
  /** Marco en (cx, off): x local a lo largo de cx, z local a lo largo de off */
  const frameAt = (cx, off, y = 0) => {
    const [x, z] = W(cx, off);
    return new THREE.Matrix4().makeRotationY(ROT).setPosition(x, y, z);
  };
  const mats = {
    asphalt: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#3f4247', ['#2f3236', '#55595f'], 41), roughness: 0.92 }),
    yellow: new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.5 }),
    dirt: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#9a7f5a', ['#86704f', '#b0946b', '#776044'], 42), roughness: 1 }),
    sand: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#c9ab72', ['#b5975f', '#dcc189', '#a88a55'], 43), roughness: 1 }),
    dryDirt: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#a58b62', ['#8f7652', '#b89c70', '#7d6548'], 44), roughness: 1 }),
    track: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#6b5a45', ['#4f4233', '#7c6a52'], 45), roughness: 1 }),
    zinc: new THREE.MeshStandardMaterial({ color: '#ffffff', map: corrugatedTexture('#a9b0b7', '#8a9198'), roughness: 0.55, metalness: 0.45, side: THREE.DoubleSide }),
    rust: new THREE.MeshStandardMaterial({ color: '#ffffff', map: corrugatedTexture('#9a5a35', '#7a4123'), roughness: 0.8, metalness: 0.25, side: THREE.DoubleSide }),
    wood: new THREE.MeshStandardMaterial({ color: '#7a5a3a', roughness: 0.95 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#b9b6ae', roughness: 0.92 }),
    truckBody: new THREE.MeshStandardMaterial({ color: '#f2a516', roughness: 0.6, metalness: 0.2 }),
    truckBed: new THREE.MeshStandardMaterial({ color: '#c2410c', roughness: 0.7, metalness: 0.3 }),
    tire: new THREE.MeshStandardMaterial({ color: '#1f2226', roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: '#1f2b38', roughness: 0.15, metalness: 0.6 }),
    toilet: new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.6 }),
    bags: new THREE.MeshStandardMaterial({ color: '#d8cfb4', roughness: 0.95 }),
    fence: new THREE.MeshStandardMaterial({ color: '#4b5158', roughness: 0.45, metalness: 0.6 }),
    mesh: new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.6, metalness: 0.5, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    pave: new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#d9cdb4', ['#c9bda4', '#e6dbc4', '#d0a96b'], 46), roughness: 0.85 }),
    red: new THREE.MeshStandardMaterial({ color: '#d62839', roughness: 0.5, metalness: 0.2 }),
    blue: new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.5, metalness: 0.2 }),
    white: new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.5, metalness: 0.2 }),
    gold: new THREE.MeshStandardMaterial({ color: '#f2b705', roughness: 0.4, metalness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.4, metalness: 0.7 }),
    canopy: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: canvasTexture(64, 64, (g, w, h) => {
        for (let x = 0; x < w; x += 8) {
          g.fillStyle = (x / 8) % 2 === 0 ? '#e11d48' : '#fde047';
          g.fillRect(x, 0, 8, h);
        }
      }),
      roughness: 0.7,
      side: THREE.DoubleSide
    }),
    floor: new THREE.MeshStandardMaterial({ color: '#30343a', roughness: 0.6, metalness: 0.2 })
  };
  /** @type {Record<string, THREE.BufferGeometry[]>} */
  const buckets = {};
  /** Contenedores del patio: centro y giro de cada uno (para el modelo real) */
  const yardSlots = [];
  const bake = (key, geo, matrix) => {
    geo.applyMatrix4(matrix);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    (buckets[key] ||= []).push(geo.index ? geo.toNonIndexed() : geo);
  };
  const local = (F, x, y, z, ry = 0, rx = 0, rz = 0) =>
    F.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z));
  /** Losa plana de un rectángulo del corredor (UV en metros / 4) */
  const slab = (key, cx0, cx1, off0, off1, y) => {
    const L = cx1 - cx0;
    const D = off1 - off0;
    const g = new THREE.PlaneGeometry(L, D);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (L / 4), uv.getY(i) * (D / 4));
    bake(key, g, frameAt((cx0 + cx1) / 2, (off0 + off1) / 2, y));
  };
  /** Polígono plano (cx, off) del corredor */
  const polySlab = (key, pts, y) => {
    const shape = new THREE.Shape();
    pts.forEach(([cx, off], i) => {
      const [x, z] = W(cx, off);
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) / 4;
      uv[i * 2 + 1] = pos.getZ(i) / 4;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    bake(key, g, new THREE.Matrix4().makeTranslation(0, y, 0));
  };
  /** Muro/panel recto entre dos puntos del corredor */
  const segBox = (key, a, b, h, t, y0 = 0) => {
    const [x0, z0] = W(a[0], a[1]);
    const [x1, z1] = W(b[0], b[1]);
    const len = Math.hypot(x1 - x0, z1 - z0);
    const g = new THREE.BoxGeometry(len, h, t);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (len / 2), uv.getY(i));
    bake(key, g, new THREE.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0)).setPosition((x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2));
  };
  const signs = [];

  // 1. Calle 69 (un carril de subida y uno de bajada) y calles de acceso
  {
    const c = C.calle69;
    slab('asphalt', c.cx - c.half, c.cx + c.half, c.off0, c.off1, 0.11);
    for (let off = c.off0 + 2; off < c.off1 - 3; off += 6) slab('yellow', c.cx - 0.07, c.cx + 0.07, off, off + 3, 0.125);
    for (const r of C.access) slab('asphalt', r.cx0, r.cx1, r.off0, r.off1, 0.1);
  }

  // 1b. Resto del brazo de la Calle 72 (4 carriles) siguiendo la forma del plano: sube un poco y ondula
  {
    const pts = [];
    const src = C.calle72Road;
    for (let k = 0; k < src.length - 1; k++) {
      const [a0, b0, w0] = src[k];
      const [a1, b1] = src[k + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, b1 - b0) / 2));
      for (let t = 0; t < n; t++) pts.push([a0 + ((a1 - a0) * t) / n, b0 + ((b1 - b0) * t) / n, w0]);
    }
    pts.push(src[src.length - 1]);
    // Cinta a lo largo de la polilínea con desplazamiento lateral (lat) y medio ancho (h)
    const band = (key, lat, h, y, dash = 0) => {
      const pos = [];
      const idx = [];
      let acc = 0;
      pts.forEach((p, i) => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = -(b[1] - a[1]) / tl;
        const ny = (b[0] - a[0]) / tl;
        if (i > 0) acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
        for (const sd of [-1, 1]) {
          const [x, z] = W(p[0] + nx * (lat + sd * h), p[1] + ny * (lat + sd * h));
          pos.push(x, y, z);
        }
        const on = !dash || acc % 6 < 3;
        if (i > 0 && on) {
          const k2 = (i - 1) * 2;
          idx.push(k2, k2 + 1, k2 + 2, k2 + 1, k2 + 3, k2 + 2);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const uv = new Float32Array((pos.length / 3) * 2);
      for (let i = 0; i < pos.length / 3; i++) {
        uv[i * 2] = pos[i * 3] / 4;
        uv[i * 2 + 1] = pos[i * 3 + 2] / 4;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      if (g.attributes.normal.getY(0) < 0 || (idx.length && g.attributes.normal.getY(idx[0]) < 0)) {
        for (let k2 = 0; k2 < idx.length; k2 += 3) [idx[k2 + 1], idx[k2 + 2]] = [idx[k2 + 2], idx[k2 + 1]];
        g.setIndex(idx);
        g.computeVertexNormals();
      }
      bake(key, g, new THREE.Matrix4());
    };
    band('asphalt', 0, 8.2, 0.12);
    for (const lat of [-0.18, 0.18]) band('yellow', lat, 0.07, 0.135);
    for (const lat of [-4.1, 4.1]) band('white', lat, 0.07, 0.135, 1);
  }

  // 2. Zona de construcción
  {
    const K = C.construction;
    slab('dirt', K.cx0, K.cx1, K.off0, K.off1, 0.085);
    slab('sand', K.sand.cx0, K.sand.cx1, K.sand.off0, K.sand.off1, 0.095);
    // Cerca de láminas de zinc en palos (algunas oxidadas, unas pocas levantadas por el viento)
    const sides = [
      [[K.cx0, K.off0], [K.cx1, K.off0]],
      [[K.cx1, K.off0], [K.cx1, K.off1]],
      [[K.cx1, K.off1], [K.cx0, K.off1]],
      [[K.cx0, K.off1], [K.cx0, K.gate.off1]],
      [[K.cx0, K.gate.off0], [K.cx0, K.off0]]
    ];
    let p = 0;
    for (const [a, b] of sides) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(len / 1.2));
      for (let i = 0; i < n; i++) {
        p++;
        const t0 = i / n;
        const t1 = (i + 1) / n;
        const pa = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
        const pb = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
        const key = p % 9 === 4 || p % 13 === 7 ? 'rust' : 'zinc';
        if (p % 23 === 11) {
          // Lámina levantada por el viento: inclinada hacia afuera, colgando de un solo clavo
          const [x0, z0] = W(...pa);
          const [x1, z1] = W(...pb);
          const g = new THREE.BoxGeometry(Math.hypot(x1 - x0, z1 - z0), 2.4, 0.03);
          bake(key, g, new THREE.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0)).multiply(new THREE.Matrix4().makeRotationX(-0.55)).multiply(new THREE.Matrix4().makeRotationZ(0.25)).premultiply(new THREE.Matrix4().makeTranslation((x0 + x1) / 2, 1.55, (z0 + z1) / 2)));
        } else {
          segBox(key, pa, pb, 2.4, 0.03, 0.05 + ((p * 7) % 3) * 0.03);
        }
        if (i % 2 === 0) {
          const [x, z] = W(...pa);
          bake('wood', new THREE.CylinderGeometry(0.06, 0.07, 2.7, 6), new THREE.Matrix4().makeTranslation(x, 1.35, z));
        }
      }
    }
    // Montañas de arena y bultos de arena
    for (const [cx, off, r, h] of K.piles) {
      const [x, z] = W(cx, off);
      bake('sand', new THREE.ConeGeometry(r, h, 14, 1), new THREE.Matrix4().makeTranslation(x, 0.09 + h / 2, z));
    }
    for (const [cx, off] of K.bags) {
      const F = frameAt(cx, off);
      for (let row = 0; row < 3; row++) {
        for (let i = 0; i < 4 - row; i++) bake('bags', new THREE.BoxGeometry(0.55, 0.22, 0.38), local(F, -0.85 + i * 0.58 + row * 0.29, 0.2 + row * 0.22, 0));
      }
    }
    // Letrinas portátiles
    for (const [cx, off] of K.toilets) {
      const F = frameAt(cx, off);
      bake('toilet', new THREE.BoxGeometry(1.15, 2.2, 1.15), local(F, 0, 1.18, 0));
      bake('white', new THREE.BoxGeometry(1.2, 0.08, 1.2), local(F, 0, 2.32, 0));
      bake('white', new THREE.BoxGeometry(0.7, 1.7, 0.03), local(F, 0, 1.05, -0.59));
    }
    // 2 volquetas, una en cada extremo (alineadas con el corredor, la cabina hacia la avenida)
    K.trucks.forEach(([cx, off], k) => {
      const F = frameAt(cx, off);
      const dir = k === 0 ? 1 : -1;
      bake('truckBody', new THREE.BoxGeometry(2.4, 2.4, 2.4), local(F, dir * 2.4, 1.75, 0));
      bake('glass', new THREE.BoxGeometry(0.05, 0.9, 2.0), local(F, dir * 3.62, 2.25, 0));
      const bed = new THREE.BoxGeometry(4.6, 1.5, 2.5);
      bake('truckBed', bed, local(F, -dir * 0.9, 2.05 + (k === 1 ? 0.4 : 0), 0, 0, 0, k === 1 ? dir * 0.18 : 0));
      bake('truckBody', new THREE.BoxGeometry(7.2, 0.4, 2.2), local(F, 0, 0.95, 0));
      for (const wx of [-2.4, -1.2, 2.6]) {
        for (const wz of [-1.05, 1.05]) {
          const w = new THREE.CylinderGeometry(0.55, 0.55, 0.4, 14);
          w.rotateX(Math.PI / 2);
          bake('tire', w, local(F, dir * wx, 0.6, wz));
        }
      }
    });
  }

  // 3. Muro de concreto entre las oficinas y el patio de contenedores
  segBox('concrete', [C.wall.cx0, C.wall.off], [C.wall.cx1, C.wall.off], C.wall.h, 0.3, 0.06);

  // 4. Patio de contenedores: tierra seca, camino de las mulas, malla perimetral y portón grande hacia la Calle 69
  {
    const Y = C.containers;
    slab('dryDirt', Y.cx0, Y.cx1, Y.off0, Y.off1, 0.085);
    slab('track', Y.cx0, Y.cx1, Y.path.off0, Y.path.off1, 0.125); // 4 cm sobre el patio: a 5 mm parpadeaban
    const fenceLine = (a, b) => {
      segBox('mesh', a, b, 2.4, 0.02, 0.1);
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
      for (let i = 0; i <= n; i++) {
        const [x, z] = W(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
        bake('fence', new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), new THREE.Matrix4().makeTranslation(x, 1.3, z));
      }
    };
    fenceLine([Y.cx0, Y.off1], [Y.cx1, Y.off1]);
    fenceLine([Y.cx1, Y.off0], [Y.cx1, Y.off1]);
    fenceLine([Y.cx0, Y.off0], [Y.cx0, Y.gate.off0]);
    fenceLine([Y.cx0, Y.gate.off1], [Y.cx0, Y.off1]);
    // Portón grande: dos hojas corredizas abiertas a los lados
    fenceLine([Y.cx0 - 0.5, Y.gate.off0 - 8], [Y.cx0 - 0.5, Y.gate.off0]);
    fenceLine([Y.cx0 - 0.5, Y.gate.off1], [Y.cx0 - 0.5, Y.gate.off1 + 8]);
    for (const off of [Y.gate.off0, Y.gate.off1]) {
      const [x, z] = W(Y.cx0, off);
      bake('fence', new THREE.BoxGeometry(0.35, 3.4, 0.35), new THREE.Matrix4().makeTranslation(x, 1.7, z));
    }
    // Contenedores apilados (12.2 m, alineados con el corredor). Mientras carga el modelo real (useYardContainers), cajas
    const contMats = {};
    for (const c of southContainerSlots()) {
      const key = `cont_${c.color}`;
      if (!contMats[key]) mats[key] = new THREE.MeshStandardMaterial({ color: '#ffffff', map: corrugatedTexture(c.color, '#00000055'), roughness: 0.7, metalness: 0.3 });
      contMats[key] = true;
      const F = frameAt(c.cx, c.off);
      for (let l = 0; l < c.levels; l++) {
        const g = new THREE.BoxGeometry(12.2, 2.59, 2.44);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i));
        const m = local(F, ((l * 3) % 2) * 0.3, 0.1 + 1.295 + l * 2.6, 0);
        yardSlots.push({ m: m.clone(), k: yardSlots.length });
        bake(key, g, m);
      }
    }
  }

  // 5. Parque de diversiones
  const park = C.park;
  polySlab('pave', park.poly, 0.09);
  {
    // Cerca de barrotes alrededor (abierta en la entrada por la avenida) y arco de entrada con letrero
    for (let k = 0; k < park.poly.length; k++) {
      const a = park.poly[k];
      const b = park.poly[(k + 1) % park.poly.length];
      const pieces = a[1] < 15 && b[1] < 15 ? [[[park.entrance.cx1, a[1]], a], [b, [park.entrance.cx0, b[1]]]] : [[a, b]];
      for (const [p0, p1] of pieces) {
        segBox('fence', p0, p1, 0.08, 0.08, 1.72);
        segBox('fence', p0, p1, 0.08, 0.08, 0.08);
        // Malla de reja entre los parales: la cerca se ve de lejos (sus colisiones son continuas)
        segBox('mesh', p0, p1, 1.62, 0.03, 0.12);
        const n = Math.max(1, Math.round(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2.5));
        for (let i = 0; i <= n; i++) {
          const [x, z] = W(p0[0] + ((p1[0] - p0[0]) * i) / n, p0[1] + ((p1[1] - p0[1]) * i) / n);
          bake('fence', new THREE.BoxGeometry(0.11, 1.85, 0.11), new THREE.Matrix4().makeTranslation(x, 0.92, z));
        }
      }
    }
    const e = park.entrance;
    for (const cx of [e.cx0, e.cx1]) {
      const [x, z] = W(cx, 14);
      bake('red', new THREE.CylinderGeometry(0.45, 0.5, 6, 12), new THREE.Matrix4().makeTranslation(x, 3, z));
      bake('gold', new THREE.SphereGeometry(0.6, 12, 8), new THREE.Matrix4().makeTranslation(x, 6.3, z));
    }
    segBox('blue', [e.cx0, 14], [e.cx1, 14], 1.2, 0.5, 5.2);
    const [mx, mz] = W((e.cx0 + e.cx1) / 2, 14);
    signs.push({ M: new THREE.Matrix4().makeRotationY(ROT + Math.PI).setPosition(mx, 5.8, mz), w: 12, h: 1.1, text: 'PARQUE DE DIVERSIONES', bg: '#1d4ed8' });
  }

  // Montañas rusas: vía de dos rieles con soportes, estación y un tren que da la vuelta
  const coasters = [];
  for (const [c, color, cars, speed] of [
    [park.coasterMed, 'red', 5, 11],
    [park.coasterSmall, 'blue', 3, 7]
  ]) {
    const pts = southCoasterPath(c, 96).map(([cx, off, y]) => {
      const [x, z] = W(cx, off);
      return new THREE.Vector3(x, y, z);
    });
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const N = 240;
    const railPts = [[], []];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const p = curve.getPointAt(u % 1);
      const tg = curve.getTangentAt(u % 1);
      const side = new THREE.Vector3(-tg.z, 0, tg.x).normalize();
      railPts[0].push(p.clone().addScaledVector(side, 0.55));
      railPts[1].push(p.clone().addScaledVector(side, -0.55));
      if (i % 4 === 0) {
        const tie = new THREE.BoxGeometry(1.3, 0.08, 0.2);
        const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), tg, new THREE.Vector3(0, 1, 0));
        m.setPosition(p.x, p.y - 0.12, p.z);
        bake('steel', tie, m);
      }
    }
    for (const [cx, off, y] of southCoasterSupports(c)) {
      const [x, z] = W(cx, off);
      bake('steel', new THREE.CylinderGeometry(0.16, 0.22, y, 8), new THREE.Matrix4().makeTranslation(x, y / 2, z));
    }
    for (const rp of railPts) {
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rp, true), N, 0.09, 6, true);
      bake(color, tube, new THREE.Matrix4());
    }
    // Estación de abordaje (plataforma y techo)
    const S = frameAt(c.cx + c.hx, c.off);
    bake('white', new THREE.BoxGeometry(3.2, 0.9, 10), local(S, 0, 0.45, 0));
    bake('canopy', new THREE.BoxGeometry(4, 0.15, 11), local(S, 0, 3.6, 0));
    for (const [sx, sz] of [[-1.6, -5], [1.6, -5], [-1.6, 5], [1.6, 5]]) bake('steel', new THREE.CylinderGeometry(0.1, 0.1, 3.2, 6), local(S, sx, 2, sz));
    // Tren
    const train = new THREE.Group();
    const carMeshes = [];
    const carMat = mats[color];
    for (let k = 0; k < cars; k++) {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.7, 1.8), carMat);
      body.position.y = 0.45;
      car.add(body);
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.6, 0.15), mats.gold);
      seatBack.position.set(0, 0.95, -0.8);
      car.add(seatBack);
      car.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      train.add(car);
      carMeshes.push(car);
    }
    parent.add(train);
    coasters.push({ curve, cars: carMeshes, speed, length: curve.getLength() });
  }

  // Sillas voladoras: torre, corona que gira y sillas colgando de cadenas
  const sw = park.swings;
  const swingHub = new THREE.Group();
  {
    const [x, z] = W(sw.cx, sw.off);
    bake('white', new THREE.CylinderGeometry(0.7, 1.1, sw.top, 14), new THREE.Matrix4().makeTranslation(x, sw.top / 2, z));
    bake('red', new THREE.CylinderGeometry(3.2, 3.2, 0.5, 18), new THREE.Matrix4().makeTranslation(x, 0.35, z));
    swingHub.position.set(x, sw.top, z);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(4.2, 1.6, 16, 1, true), mats.canopy);
    crown.position.y = 0.6;
    swingHub.add(crown);
    const PM = SOUTH_PARK_MOTION;
    for (let i = 0; i < PM.swingSeats; i++) {
      const arm = new THREE.Group();
      arm.rotation.y = (i / PM.swingSeats) * Math.PI * 2;
      const hang = new THREE.Group();
      hang.position.set(PM.swingArm, 0, 0);
      hang.rotation.z = PM.swingTilt; // las sillas se abren hacia afuera al girar
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, PM.swingChain, 4), mats.steel);
      chain.position.y = -PM.swingChain / 2;
      hang.add(chain);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.6), i % 2 ? mats.blue : mats.gold);
      seat.position.y = -PM.swingChain;
      hang.add(seat);
      arm.add(hang);
      swingHub.add(arm);
    }
    parent.add(swingHub);
  }

  // Barco que se mece (tema de rayos rojo y dorado)
  const sh = park.ship;
  const shipPivot = new THREE.Group();
  {
    const F = frameAt(sh.cx, sh.off);
    for (const d of [-1, 1]) {
      for (const lean of [-0.42, 0.42]) {
        bake('steel', new THREE.CylinderGeometry(0.22, 0.28, sh.top / Math.cos(lean), 8), local(F, Math.sin(lean) * (sh.top / 2), sh.top / 2, d * (sh.w / 2 + 0.8), 0, 0, -lean));
      }
    }
    bake('steel', new THREE.BoxGeometry(0.4, 0.4, sh.w + 2), local(F, 0, sh.top, 0));
    shipPivot.applyMatrix4(local(F, 0, sh.top, 0));
    const boltTex = canvasTexture(256, 64, (g, w, h) => {
      g.fillStyle = '#b91c1c';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#fbbf24';
      for (let x = 20; x < w; x += 70) {
        g.beginPath();
        g.moveTo(x + 14, 6);
        g.lineTo(x + 2, 34);
        g.lineTo(x + 12, 34);
        g.lineTo(x + 4, 58);
        g.lineTo(x + 24, 26);
        g.lineTo(x + 14, 26);
        g.lineTo(x + 22, 6);
        g.closePath();
        g.fill();
      }
      g.fillRect(0, 0, w, 4);
      g.fillRect(0, h - 4, w, 4);
    });
    const hullMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: boltTex, roughness: 0.5 });
    const swing = new THREE.Group();
    // Casco con silueta de barco (proa y popa levantadas), extruido a lo ancho
    const L2 = sh.len / 2;
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-L2 - 2.2, 2.6);
    hullShape.quadraticCurveTo(-L2 - 0.6, 0.4, -L2 + 1.2, -1.1);
    hullShape.lineTo(L2 - 1.2, -1.1);
    hullShape.quadraticCurveTo(L2 + 0.6, 0.4, L2 + 2.2, 2.6);
    hullShape.lineTo(L2 + 0.8, 1.1);
    hullShape.lineTo(-L2 - 0.8, 1.1);
    hullShape.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: sh.w, bevelEnabled: false });
    hullGeo.translate(0, 0, -sh.w / 2);
    // UV a lo largo del casco para la franja de rayos
    const hp = hullGeo.attributes.position;
    const huv = hullGeo.attributes.uv;
    for (let i = 0; i < hp.count; i++) huv.setXY(i, (hp.getX(i) + L2 + 2.2) / (sh.len + 4.4) * 2, (hp.getY(i) + 1.1) / 3.7);
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.position.y = -sh.top + 3.2;
    swing.add(hull);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(sh.len + 1.4, 0.15, sh.w - 0.3), mats.wood);
    deck.position.y = -sh.top + 3.2 + 0.6;
    swing.add(deck);
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.25, sh.top - 3, 0.25), mats.gold);
      arm.position.set(s * 2.2, -(sh.top - 3) / 2, 0);
      arm.rotation.z = s * 0.28;
      swing.add(arm);
    }
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 5, 6), mats.gold);
    mast.position.set(0, -sh.top + 6.5, 0);
    swing.add(mast);
    swing.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    shipPivot.add(swing);
    parent.add(shipPivot);
  }

  // Carros chocones: pista con techo de lona y carritos dando vueltas; taquilla al lado
  const bp = park.bumper;
  const bumperCars = [];
  {
    slab('floor', bp.cx0, bp.cx1, bp.off0, bp.off1, 0.25);
    const F = frameAt((bp.cx0 + bp.cx1) / 2, (bp.off0 + bp.off1) / 2);
    const L = bp.cx1 - bp.cx0;
    const D = bp.off1 - bp.off0;
    bake('canopy', new THREE.BoxGeometry(L + 1, 0.2, D + 1), local(F, 0, 4.3, 0));
    for (const [x, z] of [[-L / 2, -D / 2], [L / 2, -D / 2], [-L / 2, D / 2], [L / 2, D / 2]]) bake('steel', new THREE.CylinderGeometry(0.15, 0.15, 4.2, 8), local(F, x, 2.1, z));
    for (const [a, b] of [[[bp.cx0, bp.off0], [bp.cx1, bp.off0]], [[bp.cx1, bp.off0], [bp.cx1, bp.off1]], [[bp.cx1, bp.off1], [bp.cx0, bp.off1]], [[bp.cx0, bp.off1], [bp.cx0, bp.off0]]]) segBox('gold', a, b, 0.35, 0.25, 0.25);
    const colors = [mats.red, mats.blue, mats.gold, mats.white, mats.red, mats.blue];
    for (let k = 0; k < SOUTH_PARK_MOTION.bumperCars; k++) {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 1.2), colors[k]);
      body.position.y = 0.55;
      car.add(body);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.12, 6, 14), mats.tire);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.4;
      car.add(ring);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 4), mats.steel);
      pole.position.set(-0.5, 2.1, 0);
      car.add(pole);
      parent.add(car);
      bumperCars.push({ car, k });
    }
    const [bx, bz] = W(park.booth.cx, park.booth.off);
    const B = new THREE.Matrix4().makeRotationY(ROT).setPosition(bx, 0, bz);
    bake('white', new THREE.BoxGeometry(2.4, 2.4, 2.4), local(B, 0, 1.2, 0));
    bake('red', new THREE.BoxGeometry(2.8, 0.25, 2.8), local(B, 0, 2.55, 0));
    bake('glass', new THREE.BoxGeometry(0.05, 0.9, 1.4), local(B, 1.23, 1.5, 0));
    signs.push({ M: local(B, 1.3, 2.9, 0, Math.PI / 2), w: 2.8, h: 0.6, text: 'TAQUILLA', bg: '#d62839' });
  }

  // Puestos de comida junto a la entrada
  const foodNames = ['COMIDAS RÁPIDAS', 'HELADOS', 'CRISPETAS'];
  park.food.forEach(([cx, off], k) => {
    const F = frameAt(cx, off);
    bake('white', new THREE.BoxGeometry(3.4, 2.4, 3), local(F, 0, 1.2, 0));
    const aw = new THREE.BoxGeometry(4, 0.06, 1.8);
    aw.rotateZ(0.25);
    bake('canopy', aw, local(F, -2.3, 2.5, 0));
    bake('red', new THREE.BoxGeometry(3.6, 0.3, 3.2), local(F, 0, 2.55, 0));
    signs.push({ M: local(F, -1.75, 3.1, 0, -Math.PI / 2), w: 3.2, h: 0.6, text: foodNames[k % foodNames.length], bg: '#f2b705' });
  });

  // Mallas horneadas
  const group = new THREE.Group();
  group.name = 'SouthCityZone';
  for (const [key, geos] of Object.entries(buckets)) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.name = `MaleconSouthCity_${key}`;
    const flat = ['asphalt', 'yellow', 'dirt', 'sand', 'dryDirt', 'track', 'pave', 'floor', 'mesh'].includes(key);
    mesh.castShadow = !flat;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  }
  // Contenedores del patio con el modelo corrugado real (el del Carguero: CBFU y las demás marcas), una InstancedMesh por
  // marca: las cajas de arriba se quitan cuando llega. Mismas medidas y sitios: sus choques no cambian
  useYardContainers(group, yardSlots);
  for (const s of signs) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshStandardMaterial({ color: '#ffffff', map: signTexture(s.text, s.bg), roughness: 0.5, side: THREE.DoubleSide }));
    s.M.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.userData.mirrorText = true;
    group.add(mesh);
  }
  parent.add(group);

  // Animación de las atracciones con el reloj de atracciones (el mismo para todos)
  const tmp = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const rot = new THREE.Matrix4();
  return {
    update(t) {
      for (const c of coasters) {
        const u0 = ((t * c.speed) / c.length) % 1;
        c.cars.forEach((car, k) => {
          const u = (u0 - (k * 2.1) / c.length + 1) % 1;
          const p = c.curve.getPointAt(u);
          const tg = c.curve.getTangentAt(u);
          car.position.copy(p);
          // Orientación en el marco del sector (el grupo va reflejado: no sirve lookAt, que trabaja en mundo)
          rot.lookAt(tmp.copy(p).add(tg), p, up);
          car.quaternion.setFromRotationMatrix(rot);
        });
      }
      swingHub.rotation.y = t * SOUTH_PARK_MOTION.swingSpeed;
      shipPivot.children[0].rotation.z = southShipAngle(t);
      for (const b of bumperCars) {
        const p = southBumperCarPose(profile, b.k, t);
        b.car.position.set(p.x, p.y, p.z);
        b.car.rotation.y = p.rotY;
      }
    }
  };
}

/** Marcas de contenedor horneadas en el modelo del Carguero (tools/bake_contenedores.mjs), la primera la CBFU_448759-2. */
const YARD_BRANDS = Object.freeze(['cbfu', 'hymu', 'tclu', 'glfu', 'ndsu', 'atsu', 'boru']);

/**
 * Cambia las cajas de los contenedores del patio por el modelo real (carguero.glb), escalado a 12,2 × 2,59 × 2,44 m. Si no
 * carga, quedan las cajas.
 * @param {THREE.Group} group grupo de la ciudad sur
 * @param {{ m: THREE.Matrix4, k: number }[]} slots
 */
async function useYardContainers(group, slots) {
  if (!slots.length) return;
  let gltf;
  try {
    gltf = await loadCocoraGltf('scenarios/carguero/carguero.glb');
  } catch (err) {
    console.warn('[malecon] contenedores del patio con cajas:', err?.message || err);
    return;
  }
  if (!group.parent) return; // ya se cambió de mapa
  const parts = YARD_BRANDS.map((b) => gltf.scene.getObjectByName(`cont_${b}`)).filter((o) => o?.isMesh || o?.children?.[0]?.isMesh);
  if (!parts.length) return;
  const fit = new THREE.Matrix4();
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  const tmp = new THREE.Matrix4();
  parts.forEach((node, b) => {
    const mesh = node.isMesh ? node : node.children[0];
    const mine = slots.filter((s) => s.k % parts.length === b);
    if (!mine.length) return;
    const geo = mesh.geometry;
    geo.computeBoundingBox();
    box.copy(geo.boundingBox);
    box.getSize(size);
    box.getCenter(center);
    // Lado largo del modelo a lo largo del eje x de la caja (12,2 m), centrado como ella
    const long = size.z > size.x ? 'z' : 'x';
    fit.makeTranslation(-center.x, -center.y, -center.z);
    if (long === 'z') fit.premultiply(tmp.makeRotationY(Math.PI / 2));
    fit.premultiply(tmp.makeScale(12.2 / Math.max(size.x, size.z), 2.59 / size.y, 2.44 / Math.min(size.x, size.z)));
    const inst = new THREE.InstancedMesh(geo, mesh.material, mine.length);
    inst.name = `MaleconYardContainers_${YARD_BRANDS[b]}`;
    mine.forEach((s, i) => inst.setMatrixAt(i, tmp.multiplyMatrices(s.m, fit)));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.matrixAutoUpdate = false;
    group.add(inst);
  });
  for (const o of [...group.children]) if (/^MaleconSouthCity_cont_/.test(o.name)) {
    o.removeFromParent();
    o.geometry.dispose();
  }
}
