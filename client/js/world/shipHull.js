// client/js/world/shipHull.js
// Casco, cubierta y puente de mando del barco de un escenario (map.ship, shared/map/scenarios/carguero.js): el
// costado sigue el contorno de la cubierta desde bajo la línea de flotación (rojo de la obra viva) hasta la cubierta
// (azul oscuro); la cubierta es ese contorno relleno a deckY; el puente, bloques blancos con una franja de ventanas y
// una chimenea. Solo decorado: el suelo de la cubierta es el terreno del mapa y la colisión del puente, sus cajas.
// Tres mallas (casco, cubierta, puente). Módulo hoja (solo THREE): se prueba en Node.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Calado bajo el nivel del mar (m) y altura de la obra viva (roja) sobre él. */
const DRAFT = 5;
const BOOT_TOP = 0.5;
const C_BOTTOM = new THREE.Color('#8a2e2a');
const C_TOPSIDE = new THREE.Color('#25364a');
const C_DECK = '#5f6c64';
const C_WHITE = new THREE.Color('#ebe8e0');
const C_WINDOWS = new THREE.Color('#22303a');
const C_FUNNEL = new THREE.Color('#b8342c');
const C_FUNNEL_TOP = new THREE.Color('#1d1d1f');

/** Geometría con un color por vértice (para juntar piezas de colores distintos en una malla). */
function painted(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

/** Costado del casco: por cada lado del contorno, la obra viva (roja) y el costado (azul) hasta la cubierta. */
function hullSides(outline, keelY, waterY, deckY) {
  const pos = [];
  const col = [];
  const quad = (x0, z0, x1, z1, y0, y1, c) => {
    pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z0);
    for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b);
  };
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i];
    const [x1, z1] = outline[(i + 1) % outline.length];
    quad(x0, z0, x1, z1, keelY, waterY, C_BOTTOM);
    quad(x0, z0, x1, z1, waterY, deckY, C_TOPSIDE);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Cubierta: el contorno relleno, a deckY, mirando hacia arriba. */
function deckSurface(outline, deckY) {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, deckY, 0);
  return g;
}

/** Puente de mando: cada bloque blanco con su franja de ventanas arriba, y la chimenea detrás del primero. */
function superstructure(blocks, deckY) {
  const parts = [];
  blocks.forEach((s, i) => {
    const w = s.maxX - s.minX;
    const d = s.maxZ - s.minZ;
    const cx = (s.minX + s.maxX) / 2;
    const cz = (s.minZ + s.maxZ) / 2;
    const body = new THREE.BoxGeometry(w, s.height, d);
    body.translate(cx, deckY + s.height / 2, cz);
    parts.push(painted(body, C_WHITE));
    // Franja de ventanas del puente (un poco por fuera del bloque) y cubiertas intermedias marcadas
    const band = new THREE.BoxGeometry(w + 0.12, 1.4, d + 0.12);
    band.translate(cx, deckY + s.height - 2.2, cz);
    parts.push(painted(band, C_WINDOWS));
    for (let level = 3.2; level < s.height - 3; level += 3.2) {
      const win = new THREE.BoxGeometry(w + 0.08, 0.7, d + 0.08);
      win.translate(cx, deckY + level + 1.2, cz);
      parts.push(painted(win, C_WINDOWS));
    }
    if (i === 0) {
      const funnel = new THREE.CylinderGeometry(2.1, 2.4, 7, 10);
      funnel.translate(cx, deckY + s.height + 3.5, s.maxZ - 3.5);
      parts.push(painted(funnel, C_FUNNEL));
      const top = new THREE.CylinderGeometry(2.12, 2.12, 1.2, 10);
      top.translate(cx, deckY + s.height + 6.6, s.maxZ - 3.5);
      parts.push(painted(top, C_FUNNEL_TOP));
    }
  });
  return parts.length ? mergeGeometries(parts, false) : null;
}

/**
 * Casco, cubierta y puente del barco del mapa, o null si el mapa no tiene barco.
 * @param {{ ship?: { outline: number[][], deckY: number, seaY: number, superstructure?: any[] } }} map
 * @returns {THREE.Group | null}
 */
export function buildShipHull(map) {
  const s = map.ship;
  if (!s) return null;
  const group = new THREE.Group();
  group.name = 'barco';
  const flat = (opts) => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.15, flatShading: true, ...opts });
  const hull = new THREE.Mesh(hullSides(s.outline, s.seaY - DRAFT, s.seaY + BOOT_TOP, s.deckY), flat({ vertexColors: true, side: THREE.DoubleSide }));
  const deck = new THREE.Mesh(deckSurface(s.outline, s.deckY), flat({ color: C_DECK, roughness: 0.9 }));
  deck.receiveShadow = true;
  hull.receiveShadow = true;
  const meshes = [hull, deck];
  const sup = superstructure(s.superstructure || [], s.deckY);
  if (sup) {
    const m = new THREE.Mesh(sup, flat({ vertexColors: true }));
    m.castShadow = true;
    m.receiveShadow = true;
    meshes.push(m);
  }
  for (const m of meshes) {
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
  }
  return group;
}
