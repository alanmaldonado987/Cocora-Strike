// client/js/world/maleconSouthEnv.js
// Diseño ambiental, cintas viales continuas, texturas PBR procedurales y props de la Zona Sur del Gran Malecón del Río
// (Caño La Campiña / Avenida del Río) siguiendo fielmente la referencia visual the_following_file_6b645b_copy.jpg (30+ FPS):
// 1. Calzada de 4 carriles (doble línea amarilla reflectiva, discontinuas blancas, bordes blancos) + señales colombianas
//    ("30 km/h", preventiva amarilla de paso peatonal, azul de ciclorruta) y postes de alumbrado público curvos.
// 2. Ciclorruta roja terracota CONTINUA de extremo a extremo en costado río (línea amarilla discontinua, bordes blancos
//    y pictogramas blancos de bicicleta) + bordillo/separador continuo de concreto blanco-grisáceo.
// 3. Andén peatonal continuo de adoquines bicolor (#d8c39e arena + #55585c grafito) en ambos costados (oeste sin ciclorruta),
//    baranda metálica continua de barrotes grises junto al río y zócalo de viga roja en el Puente sobre el Caño La Campiña.
// 4. Potreros planos cercados con malla eslabonada y alambre de púas + 5 vacas costeñas pastando, monte denso oeste,
//    skyline lejano de Barranquilla, bancos extensos de taruya sobre el Magdalena turbio y cúmulos caribeños bajos.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCalle72Intersection } from './calle72Roundabout.js';
import {
  ALETA,
  SOUTH_LAWN_CURB,
  SOUTH_ROAD_JOINT,
  corridorToWorldXZ,
  sampleRoadProfileCz,
  southPromenadeSpans,
  CALLE72_CENTER_CX,
  CALLE72_ARM,
  aletaDistance,
  SOUTH_BRIDGE,
  SOUTH_CANALS,
  SOUTH_PROMENADE_END,
  SOUTH_SHORE,
  southCanalAt,
  southCanalCutSpan,
  southCanalInland,
  southRiverRailAt,
  southIndustrialBlocked,
  southPromenadeBands,
  southPromenadeFurniture,
  southWestFenceSegments,
  southWestLamps
} from '/shared/map/maleconSouthLayout.js';
import { aletaSpan, basculeLeafSpan, buildBandRibbon, buildSouthFeatures, cxSpansWithout } from './maleconSouthFeatures.js';
import { has3dEnvironmentClouds } from './skyBodies.js';

const SQRT1_2 = Math.SQRT1_2;

/** Convierte coordenadas locales del corredor (cx, cz) a coordenadas mundiales (wx, wz) con rotY = -45°. */
function corridorToWorld(cx, cz) {
  return [(cx - cz) * SQRT1_2, (cx + cz) * SQRT1_2];
}

/** Interpola el cz central de la Avenida del Río en cualquier coordenada cx usando data.roadProfile. */
function sampleRoadCz(profile, cx) {
  if (!profile?.length) return (cx / 280) * 11.8;
  if (cx <= profile[0][0]) return profile[0][1];
  const last = profile[profile.length - 1];
  if (cx >= last[0]) return last[1];
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if (cx >= a[0] && cx <= b[0]) {
      const t = (cx - a[0]) / Math.max(1e-4, b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return 0;
}


/** Añade una malla estática (sin sombras propias, recibe sombra). */
function addStatic(parentGroup, geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  parentGroup.add(m);
  return m;
}

/**
 * Ciclorruta de la Zona Sur como en la foto del Malecón: carril de asfalto gris oscuro con bordes blancos continuos,
 * línea central amarilla discontinua y pictogramas blancos de bicicleta (sin pintura roja).
 */
export function buildGrayCycleTrackMaterial() {
  let map = null;
  if (typeof document !== 'undefined') {
    const w = 256;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (g) {
      g.fillStyle = '#3b3e43';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
        g.fillRect((i * 59) % w, (i * 113) % h, 3, 3);
      }
      g.fillStyle = '#f1f5f9';
      g.fillRect(8, 0, 9, h);
      g.fillRect(w - 17, 0, 9, h);
      g.fillStyle = '#facc15';
      for (let y = 14; y < h; y += 64) g.fillRect(w * 0.5 - 4, y, 8, 36);
      const drawBike = (cx, cy, flip) => {
        g.save();
        g.translate(cx, cy);
        if (flip) g.scale(1, -1);
        g.strokeStyle = 'rgba(248,250,252,0.9)';
        g.lineWidth = 4.5;
        g.beginPath();
        g.arc(-18, 12, 11, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.arc(18, 12, 11, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(-18, 12);
        g.lineTo(-3, -7);
        g.lineTo(15, -7);
        g.lineTo(18, 12);
        g.moveTo(-3, -7);
        g.lineTo(2, 12);
        g.lineTo(15, -7);
        g.moveTo(11, -15);
        g.lineTo(19, -15);
        g.stroke();
        g.restore();
      };
      drawBike(w * 0.27, h * 0.28, false);
      drawBike(w * 0.73, h * 0.72, true);
      map = new THREE.CanvasTexture(c);
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.colorSpace = THREE.SRGBColorSpace;
    }
  }
  return new THREE.MeshStandardMaterial({ color: '#ffffff', map, roughness: 0.9, metalness: 0.03, side: THREE.DoubleSide });
}

/** Césped corto de la franja verde del malecón (textura suave para que no se vea plano). */
function buildPromenadeLawnMaterial() {
  let map = null;
  if (typeof document !== 'undefined') {
    const s = 128;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const g = c.getContext('2d');
    if (g) {
      g.fillStyle = '#4f8a35';
      g.fillRect(0, 0, s, s);
      for (let i = 0; i < 700; i++) {
        g.fillStyle = i % 3 === 0 ? 'rgba(120,170,70,0.35)' : 'rgba(40,80,30,0.3)';
        g.fillRect((i * 37) % s, (i * 71) % s, 2, 3);
      }
      map = new THREE.CanvasTexture(c);
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.colorSpace = THREE.SRGBColorSpace;
    }
  }
  return new THREE.MeshStandardMaterial({ color: '#ffffff', map, roughness: 0.95, metalness: 0 });
}

/** Pendón vertical de Barranquilla: franjas roja, amarilla y verde con la estrella blanca de 8 puntas. */
function makeBarranquillaBannerTexture() {
  if (typeof document === 'undefined') return null;
  const w = 64;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#d6382e';
  g.fillRect(0, 0, w, h * 0.34);
  g.fillStyle = '#f5c223';
  g.fillRect(0, h * 0.34, w, h * 0.33);
  g.fillStyle = '#2fa866';
  g.fillRect(0, h * 0.67, w, h * 0.33);
  g.fillStyle = '#ffffff';
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 === 0 ? 11 : 4.5;
    const a = (i / 16) * Math.PI * 2 - Math.PI * 0.5;
    const px = w * 0.5 + Math.cos(a) * r;
    const py = h * 0.835 + Math.sin(a) * r;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Textura PBR procedural de adoquines rectangulares bicolor intercalados:
 * arena/beige claro (#d8c39e) y gris oscuro grafito (#55585c) como en la imagen de referencia.
 */
export function buildBicolorAdoquinMaterial() {
  let map = null;
  let bumpMap = null;
  if (typeof document !== 'undefined') {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const cb = document.createElement('canvas');
    cb.width = size;
    cb.height = size;
    const gb = cb.getContext('2d');
    if (g && gb) {
      g.fillStyle = '#8e8270'; // juntas de arena
      g.fillRect(0, 0, size, size);
      gb.fillStyle = '#282828';
      gb.fillRect(0, 0, size, size);

      // (512 px: los mismos adoquines por tesela, el doble de detalle)
      const cols = 6;
      const rows = 12;
      const bw = size / cols;
      const bh = size / rows;
      for (let r = 0; r < rows; r++) {
        const offsetX = (r % 2) * (bw * 0.5);
        for (let col = -1; col <= cols; col++) {
          const x = col * bw + offsetX;
          const y = r * bh;
          const hash = Math.abs(Math.sin(r * 12.9898 + col * 78.233) * 43758.5453) % 1;
          const isBeige = ((r + col) & 1) === 0 ? hash < 0.8 : hash < 0.28;
          const jitter = (((r * 31 + col * 17) & 7) - 3) * 3;
          g.fillStyle = isBeige
            ? `rgb(${216 + jitter}, ${195 + jitter}, ${158 + jitter})`
            : `rgb(${168 + jitter}, ${92 + jitter}, ${62 + jitter})`; // terracota (antes gris oscuro)
          g.fillRect(x + 2.8, y + 2.8, bw - 5.6, bh - 5.6);
          // Desgaste: el centro algo más claro y alguna mancha
          g.fillStyle = 'rgba(255, 250, 235, 0.08)';
          g.fillRect(x + bw * 0.2, y + bh * 0.25, bw * 0.6, bh * 0.4);
          gb.fillStyle = '#dcdcdc';
          gb.fillRect(x + 3.2, y + 3.2, bw - 6.4, bh - 6.4);
        }
      }
      map = new THREE.CanvasTexture(c);
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.colorSpace = THREE.SRGBColorSpace;

      bumpMap = new THREE.CanvasTexture(cb);
      bumpMap.wrapS = THREE.RepeatWrapping;
      bumpMap.wrapT = THREE.RepeatWrapping;
    }
  }
  return new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map,
    bumpMap,
    bumpScale: 0.05,
    roughness: 0.86,
    metalness: 0.04,
    side: THREE.DoubleSide
  });
}

/**
 * Textura PBR procedural de la ciclorruta roja terracota continua con:
 * pavimento terracota (#a84b3e), línea amarilla discontinua central, bordes blancos y pictogramas blancos de bicicleta.
 */
export function buildTerracottaCycleTrackMaterial() {
  let map = null;
  if (typeof document !== 'undefined') {
    const w = 256;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (g) {
      g.fillStyle = '#a84b3e';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 600; i++) {
        g.fillStyle = i % 2 === 0 ? 'rgba(255,230,220,0.05)' : 'rgba(40,12,8,0.06)';
        g.fillRect((i * 59) % w, (i * 113) % h, 3, 3);
      }
      // Líneas blancas continuas en los bordes
      g.fillStyle = '#f1f5f9';
      g.fillRect(8, 0, 9, h);
      g.fillRect(w - 17, 0, 9, h);
      // Línea amarilla discontinua central
      g.fillStyle = '#facc15';
      for (let y = 14; y < h; y += 64) {
        g.fillRect(w * 0.5 - 4, y, 8, 36);
      }
      // Pictogramas blancos de bicicleta en ambos sentidos
      const drawBike = (cx, cy, flip) => {
        g.save();
        g.translate(cx, cy);
        if (flip) g.scale(1, -1);
        g.strokeStyle = '#f8fafc';
        g.lineWidth = 4.5;
        g.beginPath();
        g.arc(-18, 12, 11, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.arc(18, 12, 11, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(-18, 12);
        g.lineTo(-3, -7);
        g.lineTo(15, -7);
        g.lineTo(18, 12);
        g.moveTo(-3, -7);
        g.lineTo(2, 12);
        g.lineTo(15, -7);
        g.moveTo(11, -15);
        g.lineTo(19, -15);
        g.stroke();
        g.restore();
      };
      drawBike(w * 0.27, h * 0.28, false);
      drawBike(w * 0.73, h * 0.72, true);

      map = new THREE.CanvasTexture(c);
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.colorSpace = THREE.SRGBColorSpace;
    }
  }
  return new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map,
    roughness: 0.85,
    metalness: 0.04,
    side: THREE.DoubleSide
  });
}

/** Textura procedural Canvas 64x64 de malla eslabonada (rombos de alambre con alphaTest limpio, 0 artefactos de niebla). */
function makeChainLinkTexture() {
  if (typeof document === 'undefined') return null;
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, s, s);
  g.strokeStyle = '#aeb6bf';
  g.lineWidth = 3.2;
  g.beginPath();
  g.moveTo(0, s * 0.5);
  g.lineTo(s * 0.5, 0);
  g.lineTo(s, s * 0.5);
  g.lineTo(s * 0.5, s);
  g.closePath();
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Textura sutil de fachada de edificio lejano para el skyline de Barranquilla. */
function makeSkylineFacadeTexture() {
  if (typeof document === 'undefined') return null;
  const w = 64;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#c8d6e2';
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(120, 145, 168, 0.35)';
  for (let y = 6; y < h; y += 8) {
    for (let x = 6; x < w - 6; x += 10) {
      g.fillRect(x, y, 6, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crea textura Canvas 2D para señal de tránsito colombiana ('speed30' | 'pedestrian' | 'bike'). */
function makeSignTexture(kind) {
  if (typeof document === 'undefined') return null;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;

  if (kind === 'speed30') {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(64, 64, 60, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#dc2626';
    g.lineWidth = 13;
    g.stroke();
    g.fillStyle = '#111827';
    g.font = 'bold 54px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('30', 64, 68);
  } else if (kind === 'pedestrian') {
    g.fillStyle = '#facc15';
    g.fillRect(4, 4, 120, 120);
    g.strokeStyle = '#111827';
    g.lineWidth = 7;
    g.strokeRect(10, 10, 108, 108);
    g.fillStyle = '#111827';
    g.beginPath();
    g.arc(64, 34, 9, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#111827';
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(64, 45);
    g.lineTo(64, 76);
    g.moveTo(64, 54);
    g.lineTo(48, 68);
    g.moveTo(64, 54);
    g.lineTo(80, 68);
    g.moveTo(64, 76);
    g.lineTo(50, 102);
    g.moveTo(64, 76);
    g.lineTo(78, 102);
    g.stroke();
  } else {
    g.fillStyle = '#1d4ed8';
    g.beginPath();
    g.arc(64, 64, 60, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    g.stroke();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(42, 76, 14, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(86, 76, 14, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(42, 76);
    g.lineTo(60, 52);
    g.lineTo(82, 52);
    g.lineTo(86, 76);
    g.moveTo(60, 52);
    g.lineTo(64, 76);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Construye el horizonte costero caribeño completo:
 * - Bancos extensos de taruya/gramalote verde flotando sobre el Río Magdalena (lado Este)
 * - Nubes cúmulos bajas y alargadas sobre la línea del horizonte
 * - Masa densa de monte bajo detrás de los potreros oeste
 * - Siluetas lejanas low-poly de edificios/torres de Barranquilla en el horizonte Oeste
 */
/**
 * @param {THREE.Object3D} parentGroup
 * @param {any} data (corridorRotY, waterY, roadProfile)
 * @param {{ taruyaSpan?: number[], towerSpan?: number[], towerCz?: number, cloudRadius?: number }} [opts] tramos en cx del corredor del grupo
 *   (el mapa unido lo arma a lo largo de todo el malecón)
 */
export function buildBarranquillaBackdrop(parentGroup, data, opts = {}) {
  const taruyaSpan = opts.taruyaSpan || [-360, 360];
  const towerSpan = opts.towerSpan || [-520, 520];
  const towerCz = opts.towerCz ?? 540;
  const dummy = new THREE.Object3D();
  const rotY = data.corridorRotY || -Math.PI / 4;
  const waterY = data.waterY ?? -1.38;

  // 1. Bancos orgánicos de taruya/gramalote verde flotando ESTRICTAMENTE en el cauce del Río Magdalena (nunca en adoquines)
  const taruyaClumps = [];
  for (const [ox, oz, rx, rz] of [
    [0, 0, 2.4, 0.9],
    [1.8, 0.3, 1.7, 0.75],
    [-1.9, -0.25, 1.8, 0.7],
    [0.4, 0.7, 1.4, 0.6]
  ]) {
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.scale(rx, 0.16, rz);
    g.translate(ox, 0.06, oz);
    taruyaClumps.push(g);
  }
  const taruyaGeo = mergeGeometries(taruyaClumps, false);
  for (const g of taruyaClumps) g.dispose();
  const taruyaMat = new THREE.MeshStandardMaterial({ color: '#467d36', roughness: 0.92, metalness: 0.0 });
  const TARUYA_COUNT = 48;
  const taruyaInst = new THREE.InstancedMesh(taruyaGeo, taruyaMat, TARUYA_COUNT);
  taruyaInst.castShadow = false;
  taruyaInst.receiveShadow = true;
  for (let i = 0; i < TARUYA_COUNT; i++) {
    const cx = taruyaSpan[0] + (i / (TARUYA_COUNT - 1)) * (taruyaSpan[1] - taruyaSpan[0]) + Math.sin(i * 3.1) * 14;
    const rCz = sampleRoadCz(data.roadProfile, cx);
    // Garantizar al menos 12 m mar adentro respecto a la baranda del río (rCz - 15.1)
    const cz = rCz - 27 - ((i * 43) % 165);
    const [wx, wz] = corridorToWorld(cx, cz);
    const sx = 1.0 + ((i * 19) % 12) * 0.16;
    const sz = 0.85 + ((i * 11) % 9) * 0.12;
    dummy.position.set(wx, waterY + 0.04, wz);
    dummy.rotation.set(0, rotY + Math.sin(i * 1.7) * 0.25, 0);
    dummy.scale.set(sx, 1, sz);
    dummy.updateMatrix();
    taruyaInst.setMatrixAt(i, dummy.matrix);
  }
  taruyaInst.instanceMatrix.needsUpdate = true;
  taruyaInst.computeBoundingSphere();
  taruyaInst.frustumCulled = false;
  taruyaInst.matrixAutoUpdate = false;
  parentGroup.add(taruyaInst);

  // 2. Nubes cúmulos bajas sobre el horizonte caribeño (solo como respaldo si nube_niebla_3d.glb aún no está activa)
  if (!has3dEnvironmentClouds()) {
    const cloudPuffs = [];
    const puffSpecs = [
      [0, 0, 0, 28, 7.2, 11],
      [-19, -1.2, 1, 19, 5.8, 9.5],
      [20, -1.0, -1, 20, 6.0, 9.5],
      [4, 4.0, 0, 14, 5.2, 8.5]
    ];
    for (const [x, y, z, sx, sy, sz] of puffSpecs) {
      const g = new THREE.IcosahedronGeometry(1, 1);
      g.scale(sx, sy, sz);
      g.translate(x, y, z);
      cloudPuffs.push(g);
    }
    const cloudGeo = mergeGeometries(cloudPuffs, false);
    for (const g of cloudPuffs) g.dispose();
    const cloudMat = new THREE.MeshLambertMaterial({
      color: '#ffffff',
      emissive: '#e2eff8',
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    });
    const CLOUD_COUNT = 26;
    const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUD_COUNT);
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const ang = (i / CLOUD_COUNT) * Math.PI * 2;
      const rad = (opts.cloudRadius ?? 640) + (i % 4) * 110;
      const h = 42 + (i % 5) * 11;
      dummy.position.set(Math.cos(ang) * rad, h, Math.sin(ang) * rad);
      dummy.rotation.set(0, -ang + Math.PI * 0.5, 0);
      const s = 0.85 + (i % 3) * 0.38;
      dummy.scale.set(s * 1.5, s * 0.78, s);
      dummy.updateMatrix();
      cloudInst.setMatrixAt(i, dummy.matrix);
    }
    cloudInst.instanceMatrix.needsUpdate = true;
    cloudInst.computeBoundingSphere();
    cloudInst.frustumCulled = false;
    cloudInst.matrixAutoUpdate = false;
    parentGroup.add(cloudInst);
  }

  // 3. Skyline urbano muy distante de Barranquilla en el horizonte Oeste (con bruma costera suave, 1 InstancedMesh). En el
  //    Gran Malecón unido lo pinta el horizonte en imagen (maleconPanorama.js)
  if (opts.skipTowers) return;
  const towerGeo = new THREE.BoxGeometry(1, 1, 1);
  towerGeo.translate(0, 0.5, 0);
  const towerMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: makeSkylineFacadeTexture(),
    roughness: 0.85,
    metalness: 0.06
  });
  const TOWER_COUNT = Math.max(44, Math.round((towerSpan[1] - towerSpan[0]) / 30));
  const towerInst = new THREE.InstancedMesh(towerGeo, towerMat, TOWER_COUNT);
  const towerColors = [
    new THREE.Color('#c8d8e4'),
    new THREE.Color('#b9ccdc'),
    new THREE.Color('#d4e1eb'),
    new THREE.Color('#aec2d4')
  ];
  for (let i = 0; i < TOWER_COUNT; i++) {
    const cx = towerSpan[0] + (i / (TOWER_COUNT - 1)) * (towerSpan[1] - towerSpan[0]) + Math.sin(i * 5.3) * 16;
    const cz = towerCz + ((i * 47) % 180);
    const [wx, wz] = corridorToWorld(cx, cz);
    // Edificios lejanos de tamaño creíble (antes se veían enormes): 6–14 m de planta, 8–42 m de alto
    const w = 6 + ((i * 7) % 9);
    const d = 6 + ((i * 11) % 8);
    const h = 8 + ((i * 19) % 22) + (i % 6 === 0 ? 12 : 0);
    dummy.position.set(wx, 0, wz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    towerInst.setMatrixAt(i, dummy.matrix);
    towerInst.setColorAt(i, towerColors[i % towerColors.length]);
  }
  towerInst.instanceMatrix.needsUpdate = true;
  if (towerInst.instanceColor) towerInst.instanceColor.needsUpdate = true;
  towerInst.computeBoundingSphere();
  towerInst.frustumCulled = false;
  towerInst.matrixAutoUpdate = false;
  parentGroup.add(towerInst);
}

/** Bancas, árboles bajos, farolas y pendones del malecón ensanchado (InstancedMesh: pocas llamadas de dibujo). */
function buildSouthPromenadeFurniture(parentGroup, profile, rotY) {
  const { benches, trees, lamps, banners } = southPromenadeFurniture(profile);
  const dummy = new THREE.Object3D();
  const addInst = (geo, mat, items, place) => {
    if (!items.length) return null;
    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    for (let i = 0; i < items.length; i++) {
      dummy.position.set(0, 0, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      place(items[i], dummy, i);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.frustumCulled = false;
    inst.matrixAutoUpdate = false;
    inst.castShadow = false;
    inst.receiveShadow = true;
    parentGroup.add(inst);
    return inst;
  };

  // Bancas rectangulares de concreto (asiento sobre dos apoyos), a lo largo del paseo
  const benchParts = [
    (() => {
      const g = new THREE.BoxGeometry(0.52, 0.12, 1.9);
      g.translate(0, 0.42, 0);
      return g;
    })(),
    ...[-0.72, 0.72].map((z) => {
      const g = new THREE.BoxGeometry(0.42, 0.38, 0.2);
      g.translate(0, 0.19, z);
      return g;
    })
  ];
  const benchGeo = mergeGeometries(benchParts, false);
  for (const g of benchParts) g.dispose();
  const concreteMat = new THREE.MeshStandardMaterial({ color: '#c9c6bf', roughness: 0.92, metalness: 0.02 });
  addInst(benchGeo, concreteMat, benches, (b, d) => {
    d.position.set(b.x, 0.32, b.z);
    d.rotation.y = b.yaw;
  });

  // Árboles bajos espaciados (tronco corto + copa redondeada)
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.18, 1.7, 7);
  trunkGeo.translate(0, 0.85, 0);
  const canopyParts = [
    [0, 2.35, 0, 1.45, 1.05, 1.45],
    [0.55, 2.0, 0.3, 0.95, 0.75, 0.95],
    [-0.5, 2.05, -0.35, 1.0, 0.75, 1.0]
  ].map(([x, y, z, sx, sy, sz]) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  });
  const canopyGeo = mergeGeometries(canopyParts, false);
  for (const g of canopyParts) g.dispose();
  const placeTree = (t, d, i) => {
    d.position.set(t.x, 0.33, t.z);
    d.rotation.y = i * 1.7;
    d.scale.setScalar(t.scale);
  };
  const trunks = addInst(trunkGeo, new THREE.MeshStandardMaterial({ color: '#6b4f35', roughness: 0.92 }), trees, placeTree);
  const canopy = addInst(canopyGeo, new THREE.MeshStandardMaterial({ color: '#3f8a3a', roughness: 0.82, flatShading: true }), trees, placeTree);
  if (canopy) canopy.castShadow = true;
  // (el cargador los cambia por el modelo de «arboles 3d» cuando carga: maleconLoader.js, replaceCodeTrees)
  if (trunks) trunks.name = 'CodeTreeTrunks_promenade';
  if (canopy) canopy.name = 'CodeTreeCanopy_promenade';

  // Farolas del andén de la Franja 1 (brazo hacia la calzada)
  const lampParts = [
    (() => {
      const g = new THREE.CylinderGeometry(0.075, 0.12, 6.2, 7);
      g.translate(0, 3.1, 0);
      return g;
    })(),
    (() => {
      const g = new THREE.CylinderGeometry(0.048, 0.07, 1.9, 6);
      g.rotateZ(1.12);
      g.translate(-0.82, 6.55, 0);
      return g;
    })(),
    (() => {
      const g = new THREE.BoxGeometry(0.65, 0.1, 0.24);
      g.translate(-1.72, 6.92, 0);
      return g;
    })()
  ];
  const lampGeo = mergeGeometries(lampParts, false);
  for (const g of lampParts) g.dispose();
  addInst(lampGeo, new THREE.MeshStandardMaterial({ color: '#707780', roughness: 0.45, metalness: 0.7 }), lamps, (l, d) => {
    d.position.set(l.x, 0.3, l.z);
    d.rotation.y = rotY - Math.PI * 0.5;
  });

  // Pendones de Barranquilla sobre postes bajos en la baranda del río
  const poleGeo = new THREE.CylinderGeometry(0.03, 0.035, 2.3, 6);
  poleGeo.translate(0, 1.15, 0);
  addInst(poleGeo, new THREE.MeshStandardMaterial({ color: '#4b5158', roughness: 0.4, metalness: 0.75 }), banners, (b, d) => {
    d.position.set(b.x, 0.34, b.z);
  });
  const flagGeo = new THREE.PlaneGeometry(0.44, 0.88);
  flagGeo.translate(0.25, 1.78, 0);
  const flagMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: makeBarranquillaBannerTexture(),
    roughness: 0.75,
    side: THREE.DoubleSide
  });
  addInst(flagGeo, flagMat, banners, (b, d) => {
    d.position.set(b.x, 0.34, b.z);
    d.rotation.y = b.yaw - Math.PI * 0.5;
  });
}

/**
 * Construye todo el corredor continuo de la Zona Sur siguiendo exactamente roadProfile de extremo a extremo:
 * - Separador bajo de concreto continuo entre la calzada de 4 carriles y la ciclorruta
 * - Ciclorruta gris de asfalto continua de punta a punta (bordes blancos, línea amarilla discontinua y pictogramas)
 * - Paseo peatonal continuo de adoquines bicolor junto al río + baranda metálica continua + zócalo rojo en puente
 * - Andén peatonal oeste continuo de adoquines bicolor (sin ciclorruta) + cerca de alambre de púas + postes curvos
 * - Señales de tránsito colombianas ("30 km/h", paso peatonal amarillo, ciclorruta azul) y 5 vacas costeñas pastando
 */
export function buildSouthSectorDetails(parentGroup, data, cowScene = null, adoquinMat = null, waterMat = null) {
  const dummy = new THREE.Object3D();
  const profile = data.roadProfile;
  const rotY = data.corridorRotY || -Math.PI / 4;
  const paverMat = adoquinMat || buildBicolorAdoquinMaterial();
  const cycleMat = buildGrayCycleTrackMaterial();
  const curbMat = new THREE.MeshStandardMaterial({ color: '#cfd3d7', roughness: 0.86, metalness: 0.04 });
  // El tablero del batiente lleva sus propias franjas (se levanta); la rotonda de la Aleta tapa el separador
  const leaf = basculeLeafSpan();
  const leafCut = leaf ? [leaf] : [];
  const ribbon = (band, topY, thick, repeat, uPerM, mat, cuts = leafCut) => {
    for (const [a, b] of cxSpansWithout(cuts)) addStatic(parentGroup, buildBandRibbon(profile, band, topY, thick, repeat, uPerM, a, b), mat);
  };

  // El malecón recto del lado río se corta visualmente justo en la orilla sur del caño del Puente Levadizo (-170.4),
  // porque al sur del puente comienza inmediatamente la plazoleta curva orgánica de la boca del caño (Foto 3)
  const batCanal = SOUTH_CANALS.find((c) => c.bascule);
  const visualSouthCut = batCanal ? batCanal.cx - batCanal.halfWater : SOUTH_PROMENADE_END;
  const southEnd = [-400, visualSouthCut];
  const promenadeCuts = [...SOUTH_CANALS.map((c) => southCanalCutSpan(c)), southEnd];
  // Al sur del estribo del Puente Levadizo la avenida y su andén oeste se bifurcan en curva hacia la rotonda de la Aleta
  const pastAleta = southEnd;

  // 1. Separador continuo de concreto blanco-grisáceo entre la calzada de 4 carriles y la ciclorruta
  // (en el angostamiento de la unión con el Norte lo reemplaza el que sigue el borde de la calzada: maleconSouthFeatures.js)
  const roadJointCut = [SOUTH_ROAD_JOINT.from, 600];
  ribbon((cx) => southPromenadeBands(cx).separator, 0.39, 0.22, 8, 1, curbMat, [...leafCut, aletaSpan(), southEnd, roadJointCut]);

  // 2-3. Corredor ribereño por franjas (shared/map/maleconSouthLayout.js). Antes del puente: separador, ciclorruta,
  // paseo y baranda como siempre. Después del puente el malecón se ensancha hacia el río:
  //   Franja 1 andén de adoquín con farolas | Franja 2 ciclorruta gris (se abre hacia el río en la glorieta de la
  //   Calle 72) | Franja 3 paseo de adoquín + césped con bancas y árboles bajos | Franja 4 sendero junto a la baranda
  const bandsAt = (cx) => southPromenadeBands(cx);
  const lawnMat = buildPromenadeLawnMaterial();
  ribbon((cx) => bandsAt(cx).walk, 0.32, 0.22, 3.2, 0.34, paverMat, promenadeCuts);
  ribbon((cx) => bandsAt(cx).curb1, 0.35, 0.18, 8, 1, curbMat, promenadeCuts);
  ribbon((cx) => bandsAt(cx).cycle, 0.33, 0.16, 13.5, 1 / 3.4, cycleMat, promenadeCuts);
  ribbon((cx) => bandsAt(cx).curb2, 0.35, 0.18, 8, 1, curbMat, promenadeCuts);
  ribbon((cx) => bandsAt(cx).paver, 0.32, 0.22, 3.2, 0.34, paverMat, promenadeCuts);
  ribbon((cx) => bandsAt(cx).green, 0.335, 0.22, 6, 0.2, lawnMat, promenadeCuts);
  ribbon((cx) => bandsAt(cx).trail, 0.32, 0.22, 3.2, 0.34, paverMat, promenadeCuts);
  // Bordillo bajo alrededor del césped (no pasa de golpe del pasto al adoquín); se pisa: el servidor le pone suelo en los
  // mismos puntos (southLawnCurbPoints)
  {
    const LC = SOUTH_LAWN_CURB;
    const curbThick = LC.top - 0.1;
    for (const [a, b] of southPromenadeSpans()) {
      if (b <= visualSouthCut + 0.5) continue;
      for (const k of [0, 1]) {
        addStatic(parentGroup, buildBandRibbon(profile, (cx) => [bandsAt(cx).green[k] + LC.half, bandsAt(cx).green[k] - LC.half], LC.top, curbThick, 8, 1, a, b, 1), curbMat);
      }
      // Cabeceras: cierran el césped en los extremos del tramo
      for (const cx of [a + LC.half, b - LC.half]) {
        const g = bandsAt(cx).green;
        const rCz = sampleRoadProfileCz(profile, cx);
        const [x0, z0] = corridorToWorldXZ(cx, rCz + g[0]);
        const [x1, z1] = corridorToWorldXZ(cx, rCz + g[1]);
        const box = new THREE.BoxGeometry(LC.half * 2, curbThick, Math.hypot(x1 - x0, z1 - z0) + LC.half * 2);
        box.rotateY(Math.atan2(x1 - x0, z1 - z0));
        box.translate((x0 + x1) / 2, LC.top - curbThick / 2, (z0 + z1) / 2);
        addStatic(parentGroup, box, curbMat);
      }
    }
  }

  // Muro del borde del río (no en las bocas de los caños ni en la tierra nueva al sur de la Aleta)
  const wallMat = new THREE.MeshStandardMaterial({ color: '#8d9298', roughness: 0.9, metalness: 0.05 });
  const railSpans = [];
  for (let cx = -280; cx <= 580; cx += 0.5) {
    if (!southRiverRailAt(cx)) continue;
    const last = railSpans[railSpans.length - 1];
    if (last && cx - last[1] <= 0.51) last[1] = cx;
    else railSpans.push([cx, cx]);
  }
  for (const [a, b] of railSpans) {
    if (b - a > 1) addStatic(parentGroup, buildBandRibbon(profile, (cx) => bandsAt(cx).rail, 0.32, 1.95, 8, 1, a, b), wallMat);
  }

  // Baranda metálica continua de barrotes de acero gris a lo largo de TODO el borde del río (1 InstancedMesh)
  const railSpan = 2.5;
  const railSegs = [];
  for (let cx = -278; cx < 578; cx += railSpan) {
    // Solo junto al río: no en las bocas de los caños ni en la tierra nueva
    if (!southRiverRailAt(cx, 0.2) || !southRiverRailAt(cx + railSpan, 0.2)) continue;
    const cz0 = sampleRoadCz(profile, cx) + southPromenadeBands(cx).railCenter;
    const cz1 = sampleRoadCz(profile, cx + railSpan) + southPromenadeBands(cx + railSpan).railCenter;
    const [x0, z0] = corridorToWorld(cx, cz0);
    const [x1, z1] = corridorToWorld(cx + railSpan, cz1);
    railSegs.push({
      wx: (x0 + x1) * 0.5,
      wz: (z0 + z1) * 0.5,
      yaw: Math.atan2(x1 - x0, z1 - z0) + Math.PI * 0.5
    });
  }
  // Baranda en la orilla nueva de la plaza (la misma que choca en el servidor)
  {
    const pz = SOUTH_SHORE.plaza;
    for (let k = 0; k < pz.length - 1; k++) {
      const [a0, b0] = pz[k];
      const [a1, b1] = pz[k + 1];
      if (b0 > -12 && b1 > -12) continue;
      if (a0 < SOUTH_SHORE.forestTo && a1 < SOUTH_SHORE.forestTo) continue; // el bosque llega al agua sin baranda (ni colisión)
      const n = Math.max(1, Math.round(Math.hypot(a1 - a0, b1 - b0) / railSpan));
      for (let i = 0; i < n; i++) {
        const p0 = [a0 + ((a1 - a0) * i) / n, b0 + ((b1 - b0) * i) / n + 1.2];
        const p1 = [a0 + ((a1 - a0) * (i + 1)) / n, b0 + ((b1 - b0) * (i + 1)) / n + 1.2];
        const [x0, z0] = corridorToWorld(p0[0], sampleRoadCz(profile, p0[0]) + p0[1]);
        const [x1, z1] = corridorToWorld(p1[0], sampleRoadCz(profile, p1[0]) + p1[1]);
        railSegs.push({ wx: (x0 + x1) * 0.5, wz: (z0 + z1) * 0.5, yaw: Math.atan2(x1 - x0, z1 - z0) + Math.PI * 0.5, y: 0.08 });
      }
    }
  }
  // Baranda de cierre del malecón en cada orilla de la boca de los caños (de los pretiles del puente al río)
  for (const c of SOUTH_CANALS) {
    for (const edgeCx of southCanalCutSpan(c)) {
      const cx = edgeCx + (edgeCx < c.cx ? -0.15 : 0.15);
      const rCz = sampleRoadCz(profile, cx);
      const rail = southPromenadeBands(cx).railCenter;
      for (let off = SOUTH_BRIDGE.parapetOuter; off - railSpan >= rail - 0.01; off -= railSpan) {
        const [x0, z0] = corridorToWorld(cx, rCz + off);
        const [x1, z1] = corridorToWorld(cx, rCz + off - railSpan);
        railSegs.push({ wx: (x0 + x1) * 0.5, wz: (z0 + z1) * 0.5, yaw: Math.atan2(x1 - x0, z1 - z0) + Math.PI * 0.5 });
      }
    }
  }
  const railParts = [
    // Pasamanos superior e inferior
    (() => {
      const g = new THREE.BoxGeometry(railSpan + 0.04, 0.07, 0.08);
      g.translate(0, 1.06, 0);
      return g;
    })(),
    (() => {
      const g = new THREE.BoxGeometry(railSpan + 0.04, 0.05, 0.06);
      g.translate(0, 0.22, 0);
      return g;
    })(),
    // Poste principal + 7 barrotes verticales de acero gris
    ...Array.from({ length: 8 }, (_, k) => {
      const x = -railSpan * 0.5 + (k / 8) * railSpan;
      const isPost = k === 0;
      const g = new THREE.BoxGeometry(isPost ? 0.07 : 0.028, isPost ? 1.08 : 0.84, isPost ? 0.07 : 0.028);
      g.translate(x, isPost ? 0.54 : 0.64, 0);
      return g;
    })
  ];
  const railGeo = mergeGeometries(railParts, false);
  for (const g of railParts) g.dispose();
  const railMat = new THREE.MeshStandardMaterial({ color: '#5f666e', roughness: 0.45, metalness: 0.72 });
  const railInst = new THREE.InstancedMesh(railGeo, railMat, railSegs.length);
  for (let i = 0; i < railSegs.length; i++) {
    const s = railSegs[i];
    dummy.position.set(s.wx, s.y ?? 0.34, s.wz);
    dummy.rotation.set(0, s.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    railInst.setMatrixAt(i, dummy.matrix);
  }
  railInst.instanceMatrix.needsUpdate = true;
  railInst.computeBoundingSphere();
  railInst.frustumCulled = false;
  railInst.matrixAutoUpdate = false;
  parentGroup.add(railInst);

  // 3b. Mobiliario del malecón ensanchado: bancas de concreto y árboles bajos en la franja verde, farolas en la Franja 1
  // y pendones de Barranquilla sobre la baranda (posiciones compartidas con las colisiones del servidor)
  buildSouthPromenadeFurniture(parentGroup, profile, rotY);

  // 4. Andén peatonal oeste de adoquines bicolor directo junto a la calzada (abierto en la boca de la Calle 72, sin pasar
  // por el tablero del batiente ni por la rotonda de la Aleta)
  const c72Half = CALLE72_ARM.roadHalf + 0.05;
  const westCuts = [...leafCut, aletaSpan(), pastAleta, [CALLE72_CENTER_CX - c72Half - 9.5, CALLE72_CENTER_CX + c72Half + 9.5]];
  ribbon(() => [7.33, 6.97], 0.36, 0.2, 8, 1, curbMat, [...westCuts, roadJointCut]);
  ribbon(() => [10.3, 7.33], 0.31, 0.22, 3.2, 0.34, paverMat, westCuts);

  // 5. Postes curvos de alumbrado público a lo largo del andén oeste (posiciones compartidas con sus colisiones)
  const lampPositions = southWestLamps(profile).map((l) => [l.x, l.z]);
  const lampParts = [
    (() => {
      const g = new THREE.CylinderGeometry(0.075, 0.12, 6.2, 7);
      g.translate(0, 3.1, 0);
      return g;
    })(),
    // Brazo curvo inclinado hacia la calzada + cabezal LED
    (() => {
      const g = new THREE.CylinderGeometry(0.048, 0.07, 1.9, 6);
      g.rotateZ(1.12);
      g.translate(-0.82, 6.55, 0);
      return g;
    })(),
    (() => {
      const g = new THREE.BoxGeometry(0.65, 0.1, 0.24);
      g.translate(-1.72, 6.92, 0);
      return g;
    })()
  ];
  const lampGeo = mergeGeometries(lampParts, false);
  for (const g of lampParts) g.dispose();
  const lampMat = new THREE.MeshStandardMaterial({ color: '#707780', roughness: 0.45, metalness: 0.7 });
  const lampInst = new THREE.InstancedMesh(lampGeo, lampMat, lampPositions.length);
  for (let i = 0; i < lampPositions.length; i++) {
    dummy.position.set(lampPositions[i][0], 0.3, lampPositions[i][1]);
    dummy.rotation.set(0, rotY + Math.PI * 0.5, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    lampInst.setMatrixAt(i, dummy.matrix);
  }
  lampInst.instanceMatrix.needsUpdate = true;
  lampInst.computeBoundingSphere();
  lampInst.frustumCulled = false;
  lampInst.matrixAutoUpdate = false;
  parentGroup.add(lampInst);

  // 6. Señales de tránsito colombianas ("30 km/h", preventiva amarilla de paso peatonal y azul de ciclorruta)
  const poleMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.5, metalness: 0.65 });
  const poleGeo = new THREE.CylinderGeometry(0.038, 0.042, 2.35, 6);
  poleGeo.translate(0, 1.175, 0);
  const speedMat = new THREE.MeshStandardMaterial({ map: makeSignTexture('speed30'), roughness: 0.4, side: THREE.DoubleSide });
  const pedMat = new THREE.MeshStandardMaterial({ map: makeSignTexture('pedestrian'), roughness: 0.4, side: THREE.DoubleSide });
  const bikeMat = new THREE.MeshStandardMaterial({ map: makeSignTexture('bike'), roughness: 0.4, side: THREE.DoubleSide });
  const circlePlateGeo = new THREE.CircleGeometry(0.38, 16);
  const diamondPlateGeo = new THREE.PlaneGeometry(0.64, 0.64);
  diamondPlateGeo.rotateZ(Math.PI / 4);

  const signSpecs = [
    { cx: -210, off: 7.4, kind: 'speed30' },
    { cx: -185, off: 7.4, kind: 'bike' },
    { cx: -175, off: -7.2, kind: 'pedestrian' },
    { cx: -130, off: -7.2, kind: 'pedestrian' },
    { cx: -110, off: -7.2, kind: 'speed30' },
    { cx: -55, off: 7.4, kind: 'speed30' },
    { cx: -25, off: -7.2, kind: 'pedestrian' },
    { cx: 35, off: 7.4, kind: 'bike' },
    { cx: 85, off: -7.2, kind: 'speed30' },
    { cx: 172, off: 7.4, kind: 'speed30' }
  ];
  for (const s of signSpecs) {
    // Ninguna señal sobre los puentes, la rotonda de la Aleta o la boca de la Calle 72
    if (southCanalAt(s.cx, 4) || Math.abs(s.cx - ALETA.cx) < ALETA.walkOuterR + 6 || Math.abs(s.cx - CALLE72_CENTER_CX) < 26) continue;
    const rCz = sampleRoadCz(profile, s.cx);
    const [sx, sz] = corridorToWorld(s.cx, rCz + s.off);
    const g = new THREE.Group();
    g.position.set(sx, 0.34, sz);
    g.rotation.y = rotY + Math.PI * 0.5;
    g.add(new THREE.Mesh(poleGeo, poleMat));
    const plate = new THREE.Mesh(
      s.kind === 'pedestrian' ? diamondPlateGeo : circlePlateGeo,
      s.kind === 'speed30' ? speedMat : s.kind === 'pedestrian' ? pedMat : bikeMat
    );
    plate.position.set(0, 2.25, 0.05);
    // Con texto («30»): en el mapa unido el Sur va reflejado y el cargador lo vuelve a reflejar (maleconLoader.js)
    if (s.kind === 'speed30') plate.userData.mirrorText = true;
    g.add(plate);
    g.matrixAutoUpdate = false;
    g.updateMatrix();
    parentGroup.add(g);
  }

  // 7. Cerca perimetral instanciada (postes + malla eslabonada + alambre de púas) bordeando el andén oeste, abierta en la boca de la Calle 72
  const fenceSpan = 3.2;
  // Tramos compartidos con las colisiones del servidor (abiertos en la Calle 72, los caños y la Aleta)
  const fenceSegments = southWestFenceSegments(profile);
  const postParts = [
    (() => {
      const g = new THREE.CylinderGeometry(0.045, 0.05, 1.95, 6);
      g.translate(-fenceSpan * 0.5, 0.975, 0);
      return g;
    })(),
    (() => {
      const g = new THREE.BoxGeometry(0.05, 0.38, 0.05);
      g.rotateX(0.45);
      g.translate(-fenceSpan * 0.5, 2.08, 0.08);
      return g;
    })(),
    ...([0.55, 1.15, 1.75, 2.12].map((y) => {
      const g = new THREE.BoxGeometry(fenceSpan, 0.025, 0.025);
      g.translate(0, y, y > 2 ? 0.14 : 0);
      return g;
    }))
  ];
  const postGeo = mergeGeometries(postParts, false);
  for (const g of postParts) g.dispose();
  const fenceMat = new THREE.MeshStandardMaterial({ color: '#6b7280', roughness: 0.55, metalness: 0.65 });
  const fenceInst = new THREE.InstancedMesh(postGeo, fenceMat, fenceSegments.length);

  const meshGeo = new THREE.PlaneGeometry(fenceSpan, 1.75);
  meshGeo.translate(0, 0.95, 0);
  const chainTex = makeChainLinkTexture();
  const meshMat = new THREE.MeshStandardMaterial({
    color: '#d4dce3',
    map: chainTex,
    alphaTest: 0.25,
    transparent: false,
    roughness: 0.55,
    metalness: 0.6,
    side: THREE.DoubleSide
  });
  const wireInst = new THREE.InstancedMesh(meshGeo, meshMat, fenceSegments.length);

  for (let i = 0; i < fenceSegments.length; i++) {
    const seg = fenceSegments[i];
    dummy.position.set(seg.wx, 0.25, seg.wz);
    dummy.rotation.set(0, seg.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    fenceInst.setMatrixAt(i, dummy.matrix);
    wireInst.setMatrixAt(i, dummy.matrix);
  }
  fenceInst.instanceMatrix.needsUpdate = true;
  wireInst.instanceMatrix.needsUpdate = true;
  fenceInst.computeBoundingSphere();
  wireInst.computeBoundingSphere();
  fenceInst.frustumCulled = false;
  wireInst.frustumCulled = false;
  fenceInst.matrixAutoUpdate = false;
  wireInst.matrixAutoUpdate = false;
  parentGroup.add(fenceInst, wireInst);
  // Muro bajo de concreto bajo la cerca: separa el andén de adoquín del potrero (antes pasaba de golpe del piso al pasto).
  // Va dentro de los postes de colisión de la cerca (maleconMap.js, medio ancho 0.26), que ya lo cubren
  {
    const plinthTop = 0.48;
    const pieces = fenceSegments.map((seg) => {
      const g = new THREE.BoxGeometry(0.24, plinthTop, Math.hypot(seg.x1 - seg.x0, seg.z1 - seg.z0) + 0.02);
      g.rotateY(Math.atan2(seg.x1 - seg.x0, seg.z1 - seg.z0));
      g.translate(seg.wx, plinthTop / 2, seg.wz);
      return g;
    });
    if (pieces.length) {
      addStatic(parentGroup, mergeGeometries(pieces, false), curbMat);
      for (const g of pieces) g.dispose();
    }
  }

  // 8. Grupo ambiental de 8 vacas costeñas pastando visibles a lo largo de los potreros planos detrás de la cerca oeste
  const cowSpecs = [
    { cx: -165, off: 22, yaw: 0.6, phase: 0.0, scale: 1.02 },
    { cx: -125, off: 18, yaw: -1.1, phase: 1.1, scale: 0.98 },
    { cx: -85, off: 28, yaw: 2.2, phase: 2.3, scale: 1.05 },
    { cx: -45, off: 17, yaw: -0.5, phase: 3.4, scale: 0.96 },
    { cx: -268, off: 75, yaw: 1.4, phase: 4.2, scale: 1.02 },
    { cx: 118, off: 46, yaw: -1.8, phase: 5.0, scale: 0.99 },
    { cx: 128, off: 85, yaw: 0.9, phase: 5.8, scale: 1.04 },
    { cx: 92, off: 21, yaw: -0.3, phase: 6.5, scale: 0.97 }
  ];
  const grazingCows = [];
  for (let i = 0; i < cowSpecs.length; i++) {
    const spec = cowSpecs[i];
    // Ninguna vaca dentro de un caño ni en la rotonda de la Aleta: se corre a la orilla
    const canal = southCanalAt(spec.cx, 0);
    if (canal && Math.abs(spec.cx - canal.cx) <= canal.halfWater + 4) spec.cx = canal.cx + canal.halfWater + 8;
    if (southCanalInland(spec.cx, spec.off, 4) || southIndustrialBlocked(profile, spec.cx, spec.off, 3)) spec.off += 40;
    if (aletaDistance(profile, spec.cx, sampleRoadCz(profile, spec.cx) + spec.off) <= ALETA.walkOuterR + 4) spec.off += 30;
    const rCz = sampleRoadCz(profile, spec.cx);
    const [wx, wz] = corridorToWorld(spec.cx, rCz + spec.off);
    const holder = new THREE.Group();
    holder.position.set(wx, 0.08, wz);
    holder.rotation.y = spec.yaw;

    let headPivot = null;
    if (cowScene) {
      const clone = cowScene.clone(true);
      const box = new THREE.Box3().setFromObject(clone);
      if (!box.isEmpty()) {
        const h = Math.max(0.1, box.max.y - box.min.y);
        const s = (1.42 / h) * spec.scale;
        clone.scale.setScalar(s);
        clone.position.set(-((box.min.x + box.max.x) * 0.5) * s, -box.min.y * s, -((box.min.z + box.max.z) * 0.5) * s);
      }
      holder.add(clone);
    } else {
      const white = new THREE.MeshStandardMaterial({ color: '#f3f1ec', roughness: 0.85 });
      const spot = new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? '#1f1e1c' : '#5c3a21', roughness: 0.88 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.72, 1.55), white);
      body.position.set(0, 0.98, 0);
      holder.add(body);
      const patch = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.42, 0.56), spot);
      patch.position.set(0, 1.05, 0.12);
      holder.add(patch);
      for (const [lx, lz] of [[-0.24, 0.54], [0.24, 0.54], [-0.24, -0.54], [0.24, -0.54]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.68, 6), white);
        leg.position.set(lx, 0.34, lz);
        holder.add(leg);
      }
      headPivot = new THREE.Group();
      headPivot.position.set(0, 1.12, 0.82);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.48), spot);
      head.position.set(0, -0.06, 0.22);
      headPivot.add(head);
      holder.add(headPivot);
    }

    parentGroup.add(holder);
    grazingCows.push({ holder, headPivot, phase: spec.phase, baseYaw: spec.yaw });
  }

  // 9. Intersección quirúrgica de la Calle 72 con Avenida del Río (glorieta plana Bandera de Barranquilla, isletas verde/amarilla/roja y ramal oeste abierto)
  buildCalle72Intersection(parentGroup, data, paverMat, curbMat, postGeo, fenceMat, meshGeo, meshMat);

  // 10. Avenida propia, caños con sus puentes de marco rojo (Campiña fijo, batiente que se levanta) y la rotonda de la
  // Aleta del Tiburón. Lo que se anima queda en parentGroup.userData.southFeatures
  parentGroup.userData.southFeatures = buildSouthFeatures(parentGroup, data, {
    waterMat: waterMat || new THREE.MeshStandardMaterial({ color: '#5c5b43', roughness: 0.3 }),
    paverMat,
    curbMat,
    cycleMat,
    lawnMat
  });

  return grazingCows;
}
