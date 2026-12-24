// client/js/world/testField.js
// Dibujo del campo de pruebas (mapa plano, semilla FLAT_TEST_MAP_SEED): la Torre de pruebas (plaza, recepción y un piso
// por zona), rejilla de metros, las cajas y postes de cada piso (los mismos de shared/map/flatMap.js, que ya tienen
// colisión), los adornos sin colisión (puertas del ascensor, luces, pantallas), los suelos de color y los letreros.
// Deja en `world.testFieldTerminals` las consolas que se usan con [E] (loot.js findBestInteractable).
// Las edificaciones de época y las casas destructibles del campo las dibuja el código normal de estructuras.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLAT_GROUND_Y, TEST_FIELD_TERMINALS, TEST_FIELD_ZONES, testFieldLayout } from '/shared/map/flatMap.js';
import { WORLD_SIZE } from '/shared/config.js';
import { createCelToonMaterial } from './materials.js';
import { buildHangarPaint } from './hangarPaint.js';

const KIND_COLORS = {
  bench: '#8b6a44',
  backstop: '#5b6470',
  vault: '#e0a03a',
  wall: '#9aa3ad',
  wall_low: '#b9c0c8',
  stair: '#c98a4b',
  platform: '#6f8fb3',
  tunnel: '#7d6b9a',
  pedestal: '#d9d4c7',
  post: '#f4f4f4',
  cone: '#f97316',
  // Torre y pisos
  plaza_wall: '#8a8f99',
  tower_wall: '#d6d3cb',
  tower: '#c9ced6',
  tower_glass: '#33506e',
  canopy: '#3b4452',
  desk: '#6b4a32',
  sofa: '#7c3f3a',
  plant: '#3f7d3a',
  hall_wall: '#c4c0b6',
  ceiling: '#e4e2dc',
  elevator_frame: '#4b5563',
  elevator_door: '#b8c0cc',
  terminal: '#2b3340',
  terminal_elevator: '#2b3340'
};
/** Sin luz propia (se ven igual de día y de noche). */
const GLOW_COLORS = { light: '#fff7e0', screen_console: '#38bdf8', screen_elevator: '#fbbf24', screen_garage: '#4ade80' };
/** Suelo de cada piso (por debajo, la rejilla de metros se sigue viendo). */
const FLOOR_COLORS = {
  entrada: '#a8a29e',
  camino: '#78716c',
  recepcion: '#e7e5e4',
  tiro: '#6b705c',
  obstaculos: '#5f7a8a',
  arena: '#8b7355',
  barrio: '#6f8a5a',
  estructuras: '#7a7468',
  vitrinas: '#cfc8bb',
  pista: '#4b5058'
};
/** Grandes: no proyectan sombra (taparían la luz de toda la sala). */
const NO_SHADOW = new Set(['plaza_wall', 'tower_wall', 'tower', 'hall_wall', 'ceiling', 'canopy']);

/** Textura de rejilla: línea fina cada metro y gruesa cada 10 m (la textura cubre 10 m). */
function createGridTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, size, size);
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 1;
  for (let i = 1; i < 10; i++) {
    const p = Math.round((i / 10) * size) + 0.5;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
  }
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Sprite de texto (letreros de zona y marcas de distancia). */
export function createTextSprite(text, size = 2, color = '#ffffff', background = 'rgba(15,23,42,0.72)') {
  const fontPx = 64;
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  g.font = `bold ${fontPx}px system-ui, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + 48;
  canvas.width = w;
  canvas.height = fontPx + 36;
  g.font = `bold ${fontPx}px system-ui, sans-serif`;
  g.fillStyle = background;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(size * (canvas.width / canvas.height), size, 1);
  return sprite;
}

export const testFieldWorldMethods = {
  /** Construye el campo de pruebas dentro de structuresGroup (se limpia con el mapa). */
  buildTestFieldVisuals(map) {
    this.testFieldTerminals = null;
    if (map?.kind !== 'flat') return;
    const layout = testFieldLayout();
    const root = new THREE.Group();
    root.name = 'TestField';

    // Rejilla de metros, apenas por encima del suelo
    const gridTex = createGridTexture();
    gridTex.repeat.set(WORLD_SIZE / 10, WORLD_SIZE / 10);
    const grid = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: gridTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    );
    grid.position.y = FLAT_GROUND_Y + 0.02;
    grid.renderOrder = 1;
    grid.matrixAutoUpdate = false;
    grid.updateMatrix();
    root.add(grid);

    // Suelo de color de cada piso, de la plaza y del camino a la entrada
    for (const f of layout.floors) {
      // La plaza queda debajo de lo que pisa encima (recepción y camino): menos desplazamiento de profundidad
      const offset = f.key === 'entrada' ? -1 : -3;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(f.maxX - f.minX, f.maxZ - f.minZ).rotateX(-Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: FLOOR_COLORS[f.key] || '#9ca3af', polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset })
      );
      plane.position.set((f.minX + f.maxX) / 2, f.y, (f.minZ + f.maxZ) / 2);
      plane.receiveShadow = true;
      plane.matrixAutoUpdate = false;
      plane.updateMatrix();
      root.add(plane);
    }

    // Hangar de vehículos: circuito, plazas, zona terrestre y helipuerto pintados en el suelo
    buildHangarPaint(root);

    // Cajas y cilindros: una malla fusionada por tipo (pocas llamadas de dibujo)
    const byKind = new Map();
    const push = (kind, geo) => {
      if (!byKind.has(kind)) byKind.set(kind, []);
      byKind.get(kind).push(geo);
    };
    for (const b of [...layout.boxes, ...layout.decor]) {
      const geo = new THREE.BoxGeometry(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
      geo.translate((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
      push(b.kind, geo);
    }
    for (const c of layout.cylinders) {
      const geo = c.kind === 'cone'
        ? new THREE.ConeGeometry(c.r, c.maxY - c.minY, 12)
        : new THREE.CylinderGeometry(c.r, c.r, c.maxY - c.minY, 10);
      geo.translate(c.x, (c.minY + c.maxY) / 2, c.z);
      push(c.kind, geo);
    }
    for (const [kind, geos] of byKind) {
      const merged = mergeGeometries(geos.map((g) => g.toNonIndexed()), false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.computeVertexNormals();
      const glow = GLOW_COLORS[kind];
      const mesh = new THREE.Mesh(merged, glow ? new THREE.MeshBasicMaterial({ color: glow }) : createCelToonMaterial({ color: KIND_COLORS[kind] || '#cbd5e1' }, 0.3));
      mesh.castShadow = !glow && !NO_SHADOW.has(kind);
      mesh.receiveShadow = !glow;
      mesh.matrixAutoUpdate = false;
      mesh.name = `TestField_${kind}`;
      root.add(mesh);
    }

    // Letreros: pisos (sobre el ascensor), consolas, distancias del polígono, alturas de los obstáculos, vitrinas y
    // nombres de las estructuras
    for (const l of layout.labels) {
      const s = createTextSprite(l.text, l.size || 1.2, l.sign ? '#fde68a' : '#ffffff');
      s.position.set(l.x, l.y, l.z);
      root.add(s);
    }

    this.structuresGroup.add(root);
    this.testFieldRoot = root;
    this.testFieldTerminals = TEST_FIELD_TERMINALS.map((t) => ({ ...t, y: FLAT_GROUND_Y, zoneName: TEST_FIELD_ZONES[t.zone].name }));
  }
};
