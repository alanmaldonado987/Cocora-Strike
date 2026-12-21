// client/js/world/hangarPaint.js
// Pintura del suelo del hangar de vehículos (piso 7 de la Torre de pruebas, shared/map/flatMap.js HANGAR): circuito
// ovalado de asfalto con bordes blancos, línea central discontinua, pianos rojos y blancos en las curvas y línea de
// salida a cuadros; plazas de los vehículos, zona terrestre y helipuerto con sus H. Solo se ve: sin colisión.

import * as THREE from 'three';
import { FLAT_GROUND_Y, HANGAR, VEHICLE_ROW } from '/shared/map/flatMap.js';
import { VEHICLE_TYPES } from '/shared/vehicles.js';

const G = FLAT_GROUND_Y;

/**
 * Puntos de la línea central del circuito (lazo cerrado), con la normal hacia fuera: recta sur (+z) de oeste a
 * este, curva este, recta norte de este a oeste y curva oeste.
 * @returns {{ x: number, z: number, nx: number, nz: number, arc: boolean }[]}
 */
export function trackSamples() {
  const { cx, cz, half, r } = HANGAR.track;
  const pts = [];
  const STRAIGHT = 40;
  const ARC = 48;
  for (let i = 0; i < STRAIGHT; i++) pts.push({ x: cx - half + (2 * half * i) / STRAIGHT, z: cz + r, nx: 0, nz: 1, arc: false });
  for (let i = 0; i < ARC; i++) {
    const t = (Math.PI * i) / ARC;
    pts.push({ x: cx + half + r * Math.sin(t), z: cz + r * Math.cos(t), nx: Math.sin(t), nz: Math.cos(t), arc: true });
  }
  for (let i = 0; i < STRAIGHT; i++) pts.push({ x: cx + half - (2 * half * i) / STRAIGHT, z: cz - r, nx: 0, nz: -1, arc: false });
  for (let i = 0; i < ARC; i++) {
    const t = Math.PI + (Math.PI * i) / ARC;
    pts.push({ x: cx - half + r * Math.sin(t), z: cz + r * Math.cos(t), nx: Math.sin(t), nz: Math.cos(t), arc: true });
  }
  return pts;
}

/** Quads planos agrupados por color: una malla por color. */
function createQuadBatch() {
  /** @type {Map<string, number[]>} */
  const byColor = new Map();
  return {
    /** Cuadrilátero a, b, c, d (en orden alrededor) a la altura y. */
    quad(color, a, b, c, d, y) {
      if (!byColor.has(color)) byColor.set(color, []);
      const v = byColor.get(color);
      // Dos triángulos con la cara hacia arriba (orden según el sentido de a→b→c)
      const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
      const tri = cross < 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
      for (const p of tri) v.push(p.x, y, p.z);
    },
    /** Rectángulo alineado con los ejes. */
    rect(color, x0, x1, z0, z1, y) {
      this.quad(color, { x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }, y);
    },
    build(root, offset) {
      for (const [color, v] of byColor) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshLambertMaterial({ color, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset })
        );
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.name = `HangarPaint_${color}`;
        root.add(mesh);
      }
    }
  };
}

/** Franja del circuito entre dos distancias a la línea central (o0 < o1), en los tramos que acepta `keep`. */
function ribbon(batch, pts, color, o0, o1, y, keep = () => true) {
  for (let i = 0; i < pts.length; i++) {
    if (!keep(i, pts[i])) continue;
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    batch.quad(
      color,
      { x: p.x + p.nx * o0, z: p.z + p.nz * o0 },
      { x: p.x + p.nx * o1, z: p.z + p.nz * o1 },
      { x: q.x + q.nx * o1, z: q.z + q.nz * o1 },
      { x: q.x + q.nx * o0, z: q.z + q.nz * o0 },
      y
    );
  }
}

/** Contorno de un rectángulo (líneas de `t` m de ancho); `open` deja sin el lado de -z. */
function outline(batch, color, x0, x1, z0, z1, t, y, open = false) {
  batch.rect(color, x0, x0 + t, z0, z1, y);
  batch.rect(color, x1 - t, x1, z0, z1, y);
  batch.rect(color, x0, x1, z1 - t, z1, y);
  if (!open) batch.rect(color, x0, x1, z0, z0 + t, y);
}

function canvasPlane(draw, w, d, px = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = Math.round((px * d) / w);
  draw(canvas.getContext('2d'), canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 })
  );
  mesh.receiveShadow = true;
  return mesh;
}

/** Dibuja la pintura del hangar dentro de `root`. */
export function buildHangarPaint(root) {
  const group = new THREE.Group();
  group.name = 'HangarPaint';
  const { w } = HANGAR.track;
  const pts = trackSamples();

  // Asfalto y zonas de hormigón (zona terrestre y helipuerto)
  const base = createQuadBatch();
  ribbon(base, pts, '#2f3237', -w / 2, w / 2, G + 0.04);
  const gp = HANGAR.ground;
  base.rect('#5b616b', gp.x - gp.w / 2, gp.x + gp.w / 2, gp.z - gp.d / 2, gp.z + gp.d / 2, G + 0.04);
  base.build(group, -6);

  // Líneas: bordes blancos, central discontinua, pianos en las curvas, plazas y contorno de la zona terrestre
  const lines = createQuadBatch();
  const y = G + 0.05;
  ribbon(lines, pts, '#f4f4f5', w / 2 - 0.6, w / 2 - 0.2, y);
  ribbon(lines, pts, '#f4f4f5', -w / 2 + 0.2, -w / 2 + 0.6, y);
  ribbon(lines, pts, '#facc15', -0.15, 0.15, y, (i) => i % 2 === 0);
  ribbon(lines, pts, '#dc2626', w / 2, w / 2 + 1.2, y, (i, p) => p.arc && i % 2 === 0);
  ribbon(lines, pts, '#f4f4f5', w / 2, w / 2 + 1.2, y, (i, p) => p.arc && i % 2 === 1);
  ribbon(lines, pts, '#dc2626', -w / 2 - 1.2, -w / 2, y, (i, p) => p.arc && i % 2 === 0);
  ribbon(lines, pts, '#f4f4f5', -w / 2 - 1.2, -w / 2, y, (i, p) => p.arc && i % 2 === 1);
  const bay = HANGAR.bay;
  Object.keys(VEHICLE_TYPES).forEach((_type, i) => {
    const x = VEHICLE_ROW.x0 + i * VEHICLE_ROW.step;
    outline(lines, '#f4f4f5', x - bay.w / 2, x + bay.w / 2, VEHICLE_ROW.z - bay.d / 2, VEHICLE_ROW.z + bay.d / 2, 0.25, y, true);
  });
  outline(lines, '#facc15', gp.x - gp.w / 2, gp.x + gp.w / 2, gp.z - gp.d / 2, gp.z + gp.d / 2, 0.5, y);
  for (let k = 1; k < 3; k++) {
    const x = gp.x - gp.w / 2 + (gp.w * k) / 3;
    lines.rect('#facc15', x - 0.15, x + 0.15, gp.z - gp.d / 2, gp.z + gp.d / 2, y); // tres plazas
  }
  lines.build(group, -8);

  // Línea de salida y meta a cuadros, en la recta sur
  const start = canvasPlane(
    (g, cw, ch) => {
      const cols = 4;
      const rows = 14;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          g.fillStyle = (r + c) % 2 ? '#111827' : '#f9fafb';
          g.fillRect((c * cw) / cols, (r * ch) / rows, cw / cols + 1, ch / rows + 1);
        }
      }
    },
    3,
    w - 1.2,
    64
  );
  start.position.set(HANGAR.track.cx, G + 0.06, HANGAR.track.cz + HANGAR.track.r);
  group.add(start);

  // Helipuerto: círculo amarillo con la H
  const R = HANGAR.helipadR;
  for (const pad of HANGAR.helipads) {
    const h = canvasPlane((g, cw) => {
      const c = cw / 2;
      g.fillStyle = '#4b5563';
      g.beginPath();
      g.arc(c, c, c - 2, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#facc15';
      g.lineWidth = cw * 0.05;
      g.beginPath();
      g.arc(c, c, c * 0.86, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#f9fafb';
      const hw = cw * 0.09;
      g.fillRect(c - cw * 0.2, c - cw * 0.25, hw, cw * 0.5);
      g.fillRect(c + cw * 0.2 - hw, c - cw * 0.25, hw, cw * 0.5);
      g.fillRect(c - cw * 0.2, c - hw / 2, cw * 0.4, hw);
    }, R * 2, R * 2);
    h.position.set(pad.x, G + 0.045, pad.z);
    group.add(h);
  }

  for (const o of group.children) {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  }
  root.add(group);
  return group;
}
