// client/js/world/perimeterFence.js
// Borde de un escenario del modo Resurgimiento, siguiendo map.boundaryOutline (un polígono) o, si no hay, el
// rectángulo de map.playBounds, donde están las paredes invisibles del borde (shared/map/scenarios/). Solo decorado:
// la colisión ya la ponen esas paredes. Dos estilos (map.fenceStyle):
// - 'chainlink' (por defecto): reja de malla metálica (eslabones en rombo, textura hecha en código) sobre postes, con
//   travesaños; dos mallas: el metal y la malla calada.
// - 'rail': baranda de barco, postes y tres pasamanos a la altura de la cintura; una malla.
// Módulo hoja (solo THREE): se prueba en Node.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Alto de la reja (m). */
export const FENCE_HEIGHT = 3.2;
/** Baranda de barco: alto (m), separación entre postes (m) y alturas de los pasamanos. */
const RAIL_HEIGHT = 1.15;
const RAIL_POST_SPACING = 2;
const RAIL_LEVELS = Object.freeze([0.38, 0.76, 1.12]);
/** Distancia entre postes (m). */
const POST_SPACING = 3.2;
const POST_W = 0.12;
const RAIL_H = 0.08;
/** Metros de malla que cubre una repetición de la textura (cada rombo mide la mitad). */
const MESH_TILE = 0.6;
/** Lado de la textura (texeles) y grosor del alambre (texeles). */
const TEX = 32;
const WIRE = 2.2;

let _meshTexture = null;

/** Textura de la malla: alambres en diagonal que forman rombos; lo demás, transparente. */
function chainLinkTexture() {
  if (_meshTexture) return _meshTexture;
  const data = new Uint8Array(TEX * TEX * 4);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      // Distancia (en texeles, con repetición) a las dos familias de diagonales
      const d1 = Math.abs(((x + y) % (TEX / 2)) - TEX / 4);
      const d2 = Math.abs((((x - y) % (TEX / 2)) + TEX / 2) % (TEX / 2) - TEX / 4);
      const wire = Math.max(0, 1 - Math.min(TEX / 4 - d1, TEX / 4 - d2) / WIRE);
      const i = (y * TEX + x) * 4;
      const shade = 200 + Math.round(wire * 40);
      data[i] = shade;
      data[i + 1] = shade;
      data[i + 2] = shade;
      data[i + 3] = Math.round(wire * 255);
    }
  }
  const tex = new THREE.DataTexture(data, TEX, TEX, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _meshTexture = tex;
  return tex;
}

/** Lados del borde, de (x0, z0) a (x1, z1): los del polígono map.boundaryOutline o los del rectángulo de playBounds. */
function sides(map) {
  const b = map.playBounds;
  const pts = map.boundaryOutline || [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]];
  return pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return [p[0], p[1], q[0], q[1]];
  });
}

/** Caja larga de (x0, z0) a (x1, z1) a la altura y (centro), de grueso `w`. */
function railBox(x0, z0, x1, z1, y, w) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const g = new THREE.BoxGeometry(w, w, len + w);
  g.rotateY(Math.atan2(x1 - x0, z1 - z0));
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return g;
}

/** Baranda de barco: postes y pasamanos (una malla blanca). */
function buildRail(map, y0) {
  const parts = [];
  for (const [x0, z0, x1, z1] of sides(map)) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / RAIL_POST_SPACING));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const post = new THREE.BoxGeometry(0.07, RAIL_HEIGHT, 0.07);
      post.translate(x0 + (x1 - x0) * t, y0 + RAIL_HEIGHT / 2, z0 + (z1 - z0) * t);
      parts.push(post);
    }
    for (const h of RAIL_LEVELS) parts.push(railBox(x0, z0, x1, z1, y0 + h, h === RAIL_LEVELS[RAIL_LEVELS.length - 1] ? 0.07 : 0.04));
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts, false), new THREE.MeshStandardMaterial({ color: '#e9ece8', metalness: 0.3, roughness: 0.5 }));
  for (const g of parts) g.dispose();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return [mesh];
}

/**
 * Reja (o baranda) alrededor del área de juego del mapa, o null si el mapa no tiene (el valle).
 * @param {{ playBounds?: { minX: number, maxX: number, minZ: number, maxZ: number }, boundaryOutline?: number[][],
 *   fenceStyle?: 'chainlink' | 'rail' | 'none', getTerrainHeightAt: (x: number, z: number) => number }} map
 * @returns {THREE.Group | null}
 */
export function buildPerimeterFence(map) {
  if ((!map.playBounds && !map.boundaryOutline) || map.fenceStyle === 'none') return null;
  // Al pie del borde, del lado de dentro (en un barco, el terreno de fuera es el fondo del mar)
  const y0 = map.getTerrainHeightAt(0, 0);
  const group = new THREE.Group();
  group.name = 'rejaBorde';
  const meshes = map.fenceStyle === 'rail' ? buildRail(map, y0) : buildChainLink(map, y0);
  for (const m of meshes) {
    m.userData.noCameraBlock = true; // deja ver a través: la cámara en 3.ª persona no se acerca por ella
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
  }
  return group;
}

/** Reja de malla metálica: el metal (postes y travesaños) y la malla calada. */
function buildChainLink(map, y0) {
  const metal = [];
  const panels = [];
  for (const [x0, z0, x1, z1] of sides(map)) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / len;
    const dz = (z1 - z0) / len;
    const yaw = Math.atan2(dx, dz);
    // Postes (el de la esquina final lo pone el lado siguiente)
    const n = Math.max(1, Math.round(len / POST_SPACING));
    for (let i = 0; i < n; i++) {
      const t = (i / n) * len;
      const post = new THREE.BoxGeometry(POST_W, FENCE_HEIGHT, POST_W);
      post.translate(x0 + dx * t, y0 + FENCE_HEIGHT / 2, z0 + dz * t);
      metal.push(post);
    }
    // Travesaños arriba y abajo
    for (const ry of [FENCE_HEIGHT - RAIL_H / 2, 0.25]) {
      const rail = new THREE.BoxGeometry(RAIL_H, RAIL_H, len);
      rail.rotateY(yaw);
      rail.translate((x0 + x1) / 2, y0 + ry, (z0 + z1) / 2);
      metal.push(rail);
    }
    // Malla: un plano a lo largo del lado, con la textura repetida cada MESH_TILE m
    const panelH = FENCE_HEIGHT - RAIL_H;
    const panel = new THREE.PlaneGeometry(len, panelH);
    const uv = panel.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / MESH_TILE, (uv.getY(i) * panelH) / MESH_TILE);
    panel.rotateY(yaw + Math.PI / 2);
    panel.translate((x0 + x1) / 2, y0 + panelH / 2, (z0 + z1) / 2);
    panels.push(panel);
  }

  const metalMesh = new THREE.Mesh(
    mergeGeometries(metal, false),
    new THREE.MeshStandardMaterial({ color: '#8f969c', metalness: 0.55, roughness: 0.45 })
  );
  metalMesh.castShadow = true;
  metalMesh.receiveShadow = true;
  const meshMat = new THREE.MeshStandardMaterial({
    color: '#b7bcc0',
    map: chainLinkTexture(),
    metalness: 0.5,
    roughness: 0.5,
    alphaTest: 0.45,
    side: THREE.DoubleSide
  });
  const panelMesh = new THREE.Mesh(mergeGeometries(panels, false), meshMat);
  panelMesh.receiveShadow = true;
  for (const g of [...metal, ...panels]) g.dispose();
  return [metalMesh, panelMesh];
}
