// client/js/world/cocoraInteriors.js
// Arquitectura interior y prototipos de mobiliario estilo Salento / Valle de Cocora (Eje Cafetero):
// - Zócalos interiores de madera pintada en colores tradicionales, muros encalados mate, vigas vistas y barandas torneadas
// - Todos los acabados estructurales usan materiales PBR consolidables (0 draw calls extra tras mergeStaticStructures)
// - Mobiliario detallado mid-poly (comedores, sillas, alacenas con vajilla/frascos, mostradores, bancas, tapetes,
//   cuadros del Cocora, canastos cafeteros y lámparas cálidas) unificado en geometrías para InstancedMesh.

import * as THREE from 'three';
import {
  MODEL_TEX,
  applyArchitecturalBoxUVs,
  buildColonialRailingGeo
} from '/Modelos%203D/cocoraModels.js';
import { mergeOrganicParts, perturbGeometry } from './materials.js';

let _interiorPlasterMat = null;
const _accentZocaloCache = new Map();
const _signMatCache = new Map();

/** Crea (y cachea) un letrero colonial de madera pintada para identificar Escuela, Restaurante, Café, Tienda, Hotel, etc. */
function getFacadeSignMaterial(label, zocaloColor) {
  const key = `${label}|${zocaloColor}`;
  let mat = _signMatCache.get(key);
  if (mat) return mat;
  let tex = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#3b2314';
      ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = zocaloColor || '#d97706';
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, 496, 112);
      ctx.fillStyle = '#fef3c7';
      ctx.font = 'bold 46px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 256, 66);
    }
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  mat = new THREE.MeshStandardMaterial({
    map: tex,
    color: tex ? '#ffffff' : '#4a2c18',
    roughness: 0.72,
    metalness: 0.04
  });
  _signMatCache.set(key, mat);
  return mat;
}

/** Material compartido de pared interior blanca encalada (bahareque con textura y relieve sutil de llana). */
function getInteriorPlasterMaterial() {
  if (!_interiorPlasterMat) {
    _interiorPlasterMat = new THREE.MeshStandardMaterial({
      map: MODEL_TEX.baharequePlaster([1, 1]),
      bumpMap: MODEL_TEX.baharequeBump([1, 1]),
      bumpScale: 0.055,
      color: '#f7f3ea',
      roughness: 0.89,
      metalness: 0.02
    });
  }
  return _interiorPlasterMat;
}

/** Obtiene un material PBR consolidable con relieve de zócalo tallado de Salento en paleta tradicional cafetera. */
function getInteriorAccentMaterial(hex, roughness = 0.72) {
  const key = `${hex}|${roughness}`;
  let m = _accentZocaloCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      map: MODEL_TEX.salentoZocalo([1, 1]),
      bumpMap: MODEL_TEX.salentoZocaloBump([1, 1]),
      bumpScale: 0.085,
      color: hex,
      roughness,
      metalness: 0.04
    });
    _accentZocaloCache.set(key, m);
  }
  return m;
}

/** Elige un color tradicional complementario de Salento para el filete superior del zócalo interior. */
function pickSalentoTrimHex(zocaloColor = '') {
  const c = zocaloColor.toLowerCase();
  if (c.includes('16a34a') || c.includes('059669')) return '#b91c1c'; // Verde bosque -> filete rojo terracota
  if (c.includes('2563eb') || c.includes('0284c7')) return '#d97706'; // Azul añil -> filete ocre dorado
  if (c.includes('dc2626') || c.includes('ea580c')) return '#166534'; // Rojo/terracota -> filete verde cafetero
  return '#9a3412';
}

/**
 * Construye los acabados interiores de una edificación habitable (1, 2 o 3 pisos):
 * zócalos pintados respetando puertas, molduras guardapolvo, marcos interiores, vigas de madera vista en techos
 * (recortadas fuera del hueco de escalera) y barandas interiores torneadas.
 *
 * Todas las piezas usan castShadow=false y receiveShadow=true con materiales consolidables para fundirse en
 * una sola malla por celda de 128 m durante mergeStaticStructures().
 */
export function buildHouseInteriorArchitecture(b, g, CM, sharedMaterials) {
  const plasterMat = getInteriorPlasterMaterial();
  const zocaloIntMat = getInteriorAccentMaterial(b.zocaloColor || '#166534', 0.74);
  const trimAccentMat = getInteriorAccentMaterial(pickSalentoTrimHex(b.zocaloColor), 0.68);
  if (sharedMaterials) {
    sharedMaterials.add(plasterMat);
    sharedMaterials.add(zocaloIntMat);
    sharedMaterials.add(trimAccentMat);
  }

  const wt = 0.26;
  const doorW = 1.76;
  const doorH = 2.44;
  const floorH = b.floorH || 3.6;
  const floors = b.floors || 1;
  const inHalfW = b.w * 0.5 - wt * 0.5;
  const inHalfD = b.d * 0.5 - wt * 0.5;
  const balconyFrontSouth = b.doorSide !== 'north';

  const addStaticBox = (sx, sy, sz, px, py, pz, mat, rotX = 0, rotY = 0, yAnchor = null) => {
    if (sx <= 0.03 || sy <= 0.02 || sz <= 0.03) return null;
    const isZoc = mat === zocaloIntMat || mat === trimAccentMat;
    const geo = applyArchitecturalBoxUVs(
      new THREE.BoxGeometry(sx, sy, sz),
      px,
      py,
      pz,
      isZoc ? 1.6 : 2.2,
      isZoc ? Math.max(0.2, sy) : 2.2,
      isZoc ? (yAnchor ?? py - sy * 0.5) : null
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    if (rotX !== 0 || rotY !== 0) mesh.rotation.set(rotX, rotY, 0);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  // Tramo de zócalo interior pintado + listón guardapolvo + friso encalado sobre un muro interior
  // (altura 0.84 + 0.05 = 0.89 m < 0.94 m para quedar 100 % debajo del vano libre de las ventanas)
  const addInteriorWallTrim = (axis, innerCoord, spanLen, fullWallSpan, yBase, hasDoor) => {
    const zocH = 0.84;
    const railH = 0.05;
    const thick = 0.034;
    const center = axis === 'z' ? b.x : b.z;
    const halfL = spanLen * 0.5;

    const placeRun = (runCenter, runLen) => {
      if (runLen <= 0.08) return;
      if (axis === 'z') {
        addStaticBox(runLen, zocH, thick, runCenter, yBase + zocH * 0.5, innerCoord, zocaloIntMat);
        addStaticBox(runLen, railH, thick + 0.016, runCenter, yBase + zocH + railH * 0.5, innerCoord, trimAccentMat);
        // Solera/cornisa superior de madera en la unión con el techo
        addStaticBox(runLen, 0.11, 0.09, runCenter, yBase + floorH - 0.24, innerCoord, CM.woodBeam);
      } else {
        addStaticBox(thick, zocH, runLen, innerCoord, yBase + zocH * 0.5, runCenter, zocaloIntMat);
        addStaticBox(thick + 0.016, railH, runLen, innerCoord, yBase + zocH + railH * 0.5, runCenter, trimAccentMat);
        addStaticBox(0.09, 0.11, runLen, innerCoord, yBase + floorH - 0.24, runCenter, CM.woodBeam);
      }
    };

    if (!hasDoor) {
      placeRun(center, spanLen);
      // Repisa y jambas interiores de madera enmarcando el vano de ventana sin invadir [0.94..2.38]
      const winW = Math.min(2.36, fullWallSpan * 0.44);
      if (axis === 'z') {
        addStaticBox(winW + 0.18, 0.045, 0.11, center, yBase + 0.915, innerCoord, CM.woodDeck);
        addStaticBox(0.07, 1.46, 0.06, center - winW * 0.5 - 0.035, yBase + 1.66, innerCoord, CM.woodBeam);
        addStaticBox(0.07, 1.46, 0.06, center + winW * 0.5 + 0.035, yBase + 1.66, innerCoord, CM.woodBeam);
      } else {
        addStaticBox(0.11, 0.045, winW + 0.18, innerCoord, yBase + 0.915, center, CM.woodDeck);
        addStaticBox(0.06, 1.46, 0.07, innerCoord, yBase + 1.66, center - winW * 0.5 - 0.035, CM.woodBeam);
        addStaticBox(0.06, 1.46, 0.07, innerCoord, yBase + 1.66, center + winW * 0.5 + 0.035, CM.woodBeam);
      }
    } else {
      const clearHalf = doorW * 0.5 + 0.05;
      const sideLen = halfL - clearHalf;
      if (sideLen > 0.08) {
        placeRun(center - clearHalf - sideLen * 0.5, sideLen);
        placeRun(center + clearHalf + sideLen * 0.5, sideLen);
      }
      // Marco interior de cedro alrededor del vano de puerta + solera corrida superior
      if (axis === 'z') {
        addStaticBox(0.09, doorH, 0.07, center - clearHalf + 0.03, yBase + doorH * 0.5, innerCoord, CM.woodBeam);
        addStaticBox(0.09, doorH, 0.07, center + clearHalf - 0.03, yBase + doorH * 0.5, innerCoord, CM.woodBeam);
        addStaticBox(doorW + 0.28, 0.11, 0.09, center, yBase + doorH + 0.05, innerCoord, CM.woodBeam);
        addStaticBox(doorW + 0.14, 0.11, 0.09, center, yBase + floorH - 0.24, innerCoord, CM.woodBeam);
      } else {
        addStaticBox(0.07, doorH, 0.09, innerCoord, yBase + doorH * 0.5, center - clearHalf + 0.03, CM.woodBeam);
        addStaticBox(0.07, doorH, 0.09, innerCoord, yBase + doorH * 0.5, center + clearHalf - 0.03, CM.woodBeam);
        addStaticBox(0.09, 0.11, doorW + 0.28, innerCoord, yBase + doorH + 0.05, center, CM.woodBeam);
        addStaticBox(0.09, 0.11, doorW + 0.14, innerCoord, yBase + floorH - 0.24, center, CM.woodBeam);
      }
    }
  };

  for (let f = 0; f < floors; f++) {
    const yBase = b.floorY + f * floorH;
    const isGround = f === 0;
    const southDoor = isGround ? b.doorSide === 'south' || b.doorSide === 'both' : b.hasBalcony && balconyFrontSouth;
    const northDoor = isGround ? b.doorSide === 'north' || b.doorSide === 'both' : b.hasBalcony && !balconyFrontSouth;
    const westDoor = isGround
      ? Boolean(b.westGroundDoor || (floors === 1 && b.doorSide === 'west'))
      : Boolean(f === 1 && b.westBalcony);
    const eastDoor = isGround && floors === 1 && b.doorSide === 'east';

    const innerSpanX = b.w - wt - 0.04;
    const innerSpanZ = b.d - wt - 0.04;

    addInteriorWallTrim('z', b.z + inHalfD - 0.018, innerSpanX, b.w, yBase, southDoor);
    addInteriorWallTrim('z', b.z - inHalfD + 0.018, innerSpanX, b.w, yBase, northDoor);
    addInteriorWallTrim('x', b.x - inHalfW + 0.018, innerSpanZ, b.d, yBase, westDoor);
    addInteriorWallTrim('x', b.x + inHalfW - 0.018, innerSpanZ, b.d, yBase, eastDoor);

    // Pilastras esquineras interiores de madera vista
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addStaticBox(
          0.12,
          floorH - 0.24,
          0.12,
          b.x + sx * (inHalfW - 0.05),
          yBase + (floorH - 0.24) * 0.5,
          b.z + sz * (inHalfD - 0.05),
          CM.woodBeam
        );
      }
    }

    // Vigas transversales de madera vista bajo el techo de cada nivel, respetando el hueco de escalera superior
    const stairAbove = (b.stairs || []).find((st) => Math.abs(st.y1 - (yBase + floorH)) < 0.15);
    const hole = stairAbove ? stairAbove.hole : null;
    const beamY = yBase + floorH - 0.27;
    const beamCount = Math.max(3, Math.round((b.d - 1.6) / 2.25));
    for (let bi = 0; bi < beamCount; bi++) {
      const tz = (bi + 0.5) / beamCount;
      const bz = b.z - inHalfD + 0.55 + tz * (innerSpanZ - 1.1);
      const x0 = b.x - inHalfW + 0.04;
      const x1 = b.x + inHalfW - 0.04;

      if (hole && bz >= hole.minZ - 0.16 && bz <= hole.maxZ + 0.16) {
        // Recortar la viga alrededor del hueco de la escalera para no obstruir cabeza ni vista
        const leftLen = hole.minX - 0.06 - x0;
        const rightLen = x1 - (hole.maxX + 0.06);
        if (leftLen > 0.25) addStaticBox(leftLen, 0.14, 0.13, x0 + leftLen * 0.5, beamY, bz, CM.woodBeam);
        if (rightLen > 0.25) addStaticBox(rightLen, 0.14, 0.13, hole.maxX + 0.06 + rightLen * 0.5, beamY, bz, CM.woodBeam);
      } else {
        addStaticBox(x1 - x0, 0.14, 0.13, b.x, beamY, bz, CM.woodBeam);
      }
    }

    // En el último nivel con techo inclinado: viga cumbrera y pendolón de cercha cafetera
    if (f === floors - 1 && !b.hasAzotea) {
      const topY = b.floorY + floors * floorH;
      addStaticBox(innerSpanX, 0.16, 0.14, b.x, topY + 1.48, b.z, CM.woodBeam);
      for (const sx of [-0.28, 0.28]) {
        addStaticBox(0.11, 1.45, 0.11, b.x + sx * innerSpanX, topY + 0.72, b.z, CM.woodBeam);
      }
    }
  }

  // Barandas interiores de balaustres torneados protegiendo el hueco de cada escalera en el piso superior
  for (const st of b.stairs || []) {
    const railX = st.eastSide ? st.minX - 0.08 : st.maxX + 0.08;
    const railLen = Math.max(0.8, Math.abs(st.zEnd - st.zStart) - 0.55);
    const railGeo = buildColonialRailingGeo(railLen);
    const railMesh = new THREE.Mesh(railGeo, zocaloIntMat);
    railMesh.position.set(railX, st.y1, (st.zStart + st.zEnd) * 0.5);
    railMesh.rotation.y = Math.PI * 0.5;
    railMesh.castShadow = false;
    railMesh.receiveShadow = true;
    g.add(railMesh);
  }

  // Detalle interior especial para la Iglesia Nuestra Señora del Carmen (tarima de altar y retablo colonial)
  if (b.kind === 'church') {
    const altarZ = b.z - inHalfD + 1.45;
    addStaticBox(4.4, 0.26, 2.1, b.x, b.floorY + 0.13, altarZ, CM.woodDeck);
    addStaticBox(2.2, 1.02, 0.88, b.x, b.floorY + 0.77, altarZ - 0.15, plasterMat);
    addStaticBox(2.36, 0.09, 1.02, b.x, b.floorY + 1.30, altarZ - 0.15, trimAccentMat);
    // Retablo de madera y dorado en el muro testero Norte
    addStaticBox(3.4, 2.85, 0.14, b.x, b.floorY + 1.85, b.z - inHalfD + 0.12, CM.woodBeam);
    addStaticBox(1.8, 1.95, 0.18, b.x, b.floorY + 1.95, b.z - inHalfD + 0.16, trimAccentMat);
  }

  // Letrero colonial exterior sobre la puerta principal para identificar Escuela, Restaurante, Café, Tienda, Hotel, etc.
  if (b.label) {
    const signMat = getFacadeSignMaterial(b.label, b.zocaloColor);
    if (sharedMaterials) sharedMaterials.add(signMat);
    const faceNorth = b.doorSide === 'north';
    const signZ = faceNorth ? b.z - b.d * 0.5 - 0.18 : b.z + b.d * 0.5 + 0.18;
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.58, 0.07), signMat);
    signBoard.position.set(b.x, b.floorY + 2.84, signZ);
    if (faceNorth) signBoard.rotation.y = Math.PI;
    signBoard.castShadow = false;
    signBoard.receiveShadow = true;
    signBoard.userData.keepSeparate = true;
    g.add(signBoard);
  }
}

/**
 * Crea los prototipos geométricos mid-poly para el mobiliario e interiorismo del Valle de Cocora / Salento.
 * Todos apoyan su base exactamente en Y = 0 (salvo cuadros en pared y lámparas de techo) y se dibujan con InstancedMesh.
 */
export function createCocoraFurniturePrototypes() {
  // 1. Cama tradicional cafetera con postes torneados, almohadas y ruana/cobija tejida a franjas
  const bedParts = [
    // Largueros y tendido de madera maciza
    { geo: new THREE.BoxGeometry(1.32, 0.22, 1.98), x: 0, y: 0.28, z: 0, color: '#6b4226' },
    // 4 patas/postes torneados con remate esférico
    { geo: new THREE.CylinderGeometry(0.05, 0.055, 1.06, 8), x: -0.63, y: 0.53, z: -0.96, color: '#4a2c18' },
    { geo: new THREE.CylinderGeometry(0.05, 0.055, 1.06, 8), x: 0.63, y: 0.53, z: -0.96, color: '#4a2c18' },
    { geo: new THREE.SphereGeometry(0.065, 8, 6), x: -0.63, y: 1.09, z: -0.96, color: '#b45309' },
    { geo: new THREE.SphereGeometry(0.065, 8, 6), x: 0.63, y: 1.09, z: -0.96, color: '#b45309' },
    { geo: new THREE.CylinderGeometry(0.048, 0.052, 0.68, 8), x: -0.63, y: 0.34, z: 0.96, color: '#4a2c18' },
    { geo: new THREE.CylinderGeometry(0.048, 0.052, 0.68, 8), x: 0.63, y: 0.34, z: 0.96, color: '#4a2c18' },
    // Cabecero y piecero tallados
    { geo: new THREE.BoxGeometry(1.26, 0.54, 0.08), x: 0, y: 0.72, z: -0.96, color: '#5c381b' },
    { geo: new THREE.BoxGeometry(1.08, 0.30, 0.10), x: 0, y: 0.74, z: -0.96, color: '#166534' },
    { geo: new THREE.BoxGeometry(1.24, 0.28, 0.07), x: 0, y: 0.44, z: 0.96, color: '#5c381b' },
    // Colchón, almohadas y cobija/ruana quindiana multicolor
    { geo: new THREE.BoxGeometry(1.24, 0.20, 1.86), x: 0, y: 0.46, z: 0, color: '#f8f5ee' },
    { geo: new THREE.BoxGeometry(0.50, 0.11, 0.34), x: -0.29, y: 0.60, z: -0.66, color: '#fef3c7' },
    { geo: new THREE.BoxGeometry(0.50, 0.11, 0.34), x: 0.29, y: 0.60, z: -0.66, color: '#fef3c7' },
    { geo: new THREE.BoxGeometry(1.26, 0.15, 1.24), x: 0, y: 0.51, z: 0.28, color: '#b91c1c' },
    { geo: new THREE.BoxGeometry(1.27, 0.155, 0.22), x: 0, y: 0.512, z: -0.12, color: '#f59e0b' },
    { geo: new THREE.BoxGeometry(1.27, 0.155, 0.18), x: 0, y: 0.512, z: 0.58, color: '#1e40af' }
  ];

  // 2. Comedor de madera maciza con camino de mesa artesanal, olleta de peltre y pocillos cafeteros
  const tableParts = [
    { geo: new THREE.BoxGeometry(1.48, 0.08, 0.94), x: 0, y: 0.76, z: 0, color: '#8a562d' },
    { geo: new THREE.BoxGeometry(1.32, 0.09, 0.78), x: 0, y: 0.68, z: 0, color: '#5c381b' },
    // Patas torneadas + travesaño en H
    { geo: new THREE.CylinderGeometry(0.052, 0.042, 0.74, 8), x: -0.61, y: 0.37, z: -0.37, color: '#4d301b' },
    { geo: new THREE.CylinderGeometry(0.052, 0.042, 0.74, 8), x: 0.61, y: 0.37, z: -0.37, color: '#4d301b' },
    { geo: new THREE.CylinderGeometry(0.052, 0.042, 0.74, 8), x: -0.61, y: 0.37, z: 0.37, color: '#4d301b' },
    { geo: new THREE.CylinderGeometry(0.052, 0.042, 0.74, 8), x: 0.61, y: 0.37, z: 0.37, color: '#4d301b' },
    { geo: new THREE.BoxGeometry(1.22, 0.05, 0.06), x: 0, y: 0.18, z: 0, color: '#4d301b' },
    { geo: new THREE.BoxGeometry(0.06, 0.05, 0.72), x: -0.61, y: 0.18, z: 0, color: '#4d301b' },
    { geo: new THREE.BoxGeometry(0.06, 0.05, 0.72), x: 0.61, y: 0.18, z: 0, color: '#4d301b' },
    // Camino de mesa tejido + olleta azul de café y dos tazas de loza
    { geo: new THREE.BoxGeometry(1.16, 0.014, 0.28), x: 0, y: 0.805, z: 0, color: '#dc2626' },
    { geo: new THREE.BoxGeometry(1.18, 0.016, 0.08), x: 0, y: 0.806, z: 0, color: '#facc15' },
    { geo: new THREE.CylinderGeometry(0.075, 0.09, 0.17, 9), x: -0.08, y: 0.89, z: 0, color: '#1d4ed8' },
    { geo: new THREE.CylinderGeometry(0.042, 0.036, 0.07, 8), x: 0.16, y: 0.84, z: 0.08, color: '#f8fafc' },
    { geo: new THREE.CylinderGeometry(0.042, 0.036, 0.07, 8), x: 0.14, y: 0.84, z: -0.10, color: '#fde68a' }
  ];

  // 3. Silla rústica salentina con espaldar colonial pintado
  const chairParts = [
    { geo: new THREE.BoxGeometry(0.47, 0.055, 0.46), x: 0, y: 0.45, z: 0, color: '#9c6639' },
    { geo: new THREE.BoxGeometry(0.05, 0.44, 0.05), x: -0.19, y: 0.22, z: 0.19, color: '#54351e' },
    { geo: new THREE.BoxGeometry(0.05, 0.44, 0.05), x: 0.19, y: 0.22, z: 0.19, color: '#54351e' },
    { geo: new THREE.BoxGeometry(0.05, 0.90, 0.05), x: -0.19, y: 0.45, z: -0.19, color: '#54351e' },
    { geo: new THREE.BoxGeometry(0.05, 0.90, 0.05), x: 0.19, y: 0.45, z: -0.19, color: '#54351e' },
    { geo: new THREE.BoxGeometry(0.38, 0.04, 0.04), x: 0, y: 0.20, z: 0.19, color: '#54351e' },
    { geo: new THREE.BoxGeometry(0.42, 0.11, 0.045), x: 0, y: 0.84, z: -0.19, color: '#166534' },
    { geo: new THREE.BoxGeometry(0.40, 0.09, 0.04), x: 0, y: 0.66, z: -0.19, color: '#b91c1c' }
  ];

  // 4. Alacena / Aparador cafetero con vajilla pintada y frascos de café/panela
  const cabinetParts = [
    // Mueble bajo con puertas enmarcadas
    { geo: new THREE.BoxGeometry(1.44, 0.88, 0.58), x: 0, y: 0.44, z: 0, color: '#6b4226' },
    { geo: new THREE.BoxGeometry(1.50, 0.06, 0.64), x: 0, y: 0.90, z: 0.01, color: '#4a2c18' },
    { geo: new THREE.BoxGeometry(0.60, 0.68, 0.04), x: -0.34, y: 0.45, z: 0.30, color: '#166534' },
    { geo: new THREE.BoxGeometry(0.60, 0.68, 0.04), x: 0.34, y: 0.45, z: 0.30, color: '#166534' },
    { geo: new THREE.SphereGeometry(0.028, 6, 6), x: -0.08, y: 0.48, z: 0.33, color: '#f59e0b' },
    { geo: new THREE.SphereGeometry(0.028, 6, 6), x: 0.08, y: 0.48, z: 0.33, color: '#f59e0b' },
    // Cuerpo superior abierto de alacena (respaldo, costados, 2 repisas y cornisa)
    { geo: new THREE.BoxGeometry(1.38, 0.96, 0.06), x: 0, y: 1.40, z: -0.24, color: '#784b26' },
    { geo: new THREE.BoxGeometry(0.07, 0.96, 0.38), x: -0.66, y: 1.40, z: -0.08, color: '#5c381b' },
    { geo: new THREE.BoxGeometry(0.07, 0.96, 0.38), x: 0.66, y: 1.40, z: -0.08, color: '#5c381b' },
    { geo: new THREE.BoxGeometry(1.30, 0.045, 0.36), x: 0, y: 1.34, z: -0.08, color: '#8a562d' },
    { geo: new THREE.BoxGeometry(1.48, 0.09, 0.46), x: 0, y: 1.90, z: -0.05, color: '#4a2c18' },
    // Platos verticales de cerámica y frascos en repisas
    { geo: new THREE.CylinderGeometry(0.13, 0.13, 0.03, 10), x: -0.38, y: 1.50, z: -0.15, rx: Math.PI * 0.46, color: '#f8fafc' },
    { geo: new THREE.CylinderGeometry(0.08, 0.08, 0.034, 10), x: -0.38, y: 1.50, z: -0.145, rx: Math.PI * 0.46, color: '#2563eb' },
    { geo: new THREE.CylinderGeometry(0.13, 0.13, 0.03, 10), x: -0.05, y: 1.50, z: -0.15, rx: Math.PI * 0.46, color: '#fef3c7' },
    { geo: new THREE.CylinderGeometry(0.08, 0.08, 0.034, 10), x: -0.05, y: 1.50, z: -0.145, rx: Math.PI * 0.46, color: '#dc2626' },
    { geo: new THREE.CylinderGeometry(0.075, 0.075, 0.18, 8), x: 0.32, y: 1.46, z: -0.06, color: '#451a03' }, // Frasco de café
    { geo: new THREE.CylinderGeometry(0.08, 0.08, 0.04, 8), x: 0.32, y: 1.56, z: -0.06, color: '#b91c1c' },
    { geo: new THREE.CylinderGeometry(0.068, 0.068, 0.16, 8), x: 0.50, y: 1.45, z: -0.06, color: '#d97706' }, // Frasco de panela
    { geo: new THREE.CylinderGeometry(0.09, 0.11, 0.20, 9), x: -0.32, y: 1.03, z: -0.04, color: '#0284c7' }, // Cafetera peltre
    { geo: new THREE.BoxGeometry(0.28, 0.14, 0.20), x: 0.26, y: 1.00, z: 0.02, color: '#92400e' }
  ];

  // 5. Mostrador de tienda cafetera / fonda / recepción colonial
  const counterParts = [
    { geo: new THREE.BoxGeometry(2.04, 0.96, 0.62), x: 0, y: 0.48, z: 0, color: '#6b4226' },
    { geo: new THREE.BoxGeometry(2.14, 0.08, 0.70), x: 0, y: 1.00, z: 0.02, color: '#4a2c18' },
    // Tableros frontales policromados estilo Salento
    { geo: new THREE.BoxGeometry(0.56, 0.68, 0.04), x: -0.64, y: 0.48, z: 0.31, color: '#1e40af' },
    { geo: new THREE.BoxGeometry(0.56, 0.68, 0.04), x: 0.0, y: 0.48, z: 0.31, color: '#166534' },
    { geo: new THREE.BoxGeometry(0.56, 0.68, 0.04), x: 0.64, y: 0.48, z: 0.31, color: '#b91c1c' },
    // Molino tradicional de café + vitrina panera + tarros sobre el mostrador
    { geo: new THREE.BoxGeometry(0.22, 0.18, 0.22), x: -0.62, y: 1.13, z: 0, color: '#78350f' },
    { geo: new THREE.ConeGeometry(0.13, 0.14, 8), x: -0.62, y: 1.28, z: 0, rx: Math.PI, color: '#dc2626' },
    { geo: new THREE.BoxGeometry(0.58, 0.28, 0.36), x: 0.18, y: 1.18, z: 0.02, color: '#fde68a' },
    { geo: new THREE.BoxGeometry(0.62, 0.05, 0.40), x: 0.18, y: 1.33, z: 0.02, color: '#5c381b' },
    { geo: new THREE.CylinderGeometry(0.08, 0.08, 0.20, 8), x: 0.72, y: 1.14, z: -0.04, color: '#15803d' }
  ];

  // 6. Banca colonial de madera labrada (Iglesia, corredores y recepciones)
  const benchParts = [
    { geo: new THREE.BoxGeometry(1.90, 0.07, 0.48), x: 0, y: 0.45, z: 0.02, color: '#784b26' },
    { geo: new THREE.BoxGeometry(1.90, 0.44, 0.06), x: 0, y: 0.68, z: -0.20, rx: -0.08, color: '#5c381b' },
    { geo: new THREE.BoxGeometry(1.94, 0.07, 0.08), x: 0, y: 0.91, z: -0.22, color: '#452815' },
    { geo: new THREE.BoxGeometry(0.09, 0.64, 0.50), x: -0.90, y: 0.32, z: 0, color: '#452815' },
    { geo: new THREE.BoxGeometry(0.09, 0.64, 0.50), x: 0.90, y: 0.32, z: 0, color: '#452815' },
    { geo: new THREE.BoxGeometry(1.74, 0.06, 0.08), x: 0, y: 0.20, z: -0.04, color: '#452815' }
  ];

  // 7. Tapete / Alfombra tejida artesanal (a ras de suelo, cero colisión)
  const rugParts = [
    { geo: new THREE.BoxGeometry(2.24, 0.016, 1.52), x: 0, y: 0.008, z: 0, color: '#efe6d5' },
    { geo: new THREE.BoxGeometry(2.04, 0.018, 1.38), x: 0, y: 0.010, z: 0, color: '#991b1b' },
    { geo: new THREE.BoxGeometry(1.68, 0.020, 1.04), x: 0, y: 0.011, z: 0, color: '#d97706' },
    { geo: new THREE.BoxGeometry(1.24, 0.022, 0.66), x: 0, y: 0.012, z: 0, color: '#1e3a8a' },
    { geo: new THREE.BoxGeometry(0.46, 0.024, 0.46), x: 0, y: 0.013, z: 0, ry: Math.PI * 0.25, color: '#fef3c7' }
  ];

  // 8. Cuadros enmarcados en cedro con paisaje del Valle de Cocora (palmas de cera + montaña + casita)
  const paintingParts = [
    { geo: new THREE.BoxGeometry(1.16, 0.82, 0.06), x: 0, y: 0, z: 0, color: '#452815' },
    { geo: new THREE.BoxGeometry(1.04, 0.70, 0.066), x: 0, y: 0, z: 0.006, color: '#f5f0e1' },
    { geo: new THREE.BoxGeometry(0.94, 0.60, 0.072), x: 0, y: 0, z: 0.012, color: '#7dd3fc' },
    { geo: new THREE.ConeGeometry(0.28, 0.34, 4), x: -0.18, y: -0.02, z: 0.022, sx: 1.3, sz: 0.18, color: '#166534' },
    { geo: new THREE.ConeGeometry(0.24, 0.28, 4), x: 0.16, y: -0.05, z: 0.020, sx: 1.3, sz: 0.18, color: '#15803d' },
    { geo: new THREE.BoxGeometry(0.94, 0.22, 0.076), x: 0, y: -0.19, z: 0.016, color: '#4ade80' },
    // Dos palmas de cera y casita blanca en el cuadro
    { geo: new THREE.CylinderGeometry(0.012, 0.016, 0.36, 5), x: -0.28, y: 0.04, z: 0.048, color: '#e5e7eb' },
    { geo: new THREE.SphereGeometry(0.055, 6, 5), x: -0.28, y: 0.22, z: 0.050, sy: 0.55, sz: 0.3, color: '#15803d' },
    { geo: new THREE.BoxGeometry(0.14, 0.10, 0.02), x: 0.20, y: -0.16, z: 0.048, color: '#ffffff' },
    { geo: new THREE.ConeGeometry(0.11, 0.07, 4), x: 0.20, y: -0.08, z: 0.048, ry: Math.PI * 0.25, sz: 0.3, color: '#dc2626' },
    { geo: new THREE.SphereGeometry(0.075, 8, 8), x: 0.30, y: 0.18, z: 0.046, sz: 0.22, color: '#facc15' }
  ];

  // 9. Canasto cafetero artesanal con cerezas rojas de café + costalito de fique
  const basketParts = [
    { geo: new THREE.CylinderGeometry(0.28, 0.21, 0.44, 10), x: -0.16, y: 0.22, z: 0.04, color: '#a16207' },
    { geo: new THREE.CylinderGeometry(0.295, 0.295, 0.05, 10), x: -0.16, y: 0.42, z: 0.04, color: '#713f12' },
    { geo: perturbGeometry(new THREE.SphereGeometry(0.24, 8, 6), 0.12, 9), x: -0.16, y: 0.42, z: 0.04, sy: 0.48, color: '#b91c1c' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.27, 1), 0.09, 21), x: 0.22, y: 0.25, z: -0.04, sx: 0.92, sy: 1.15, sz: 0.86, color: '#c89f6c' },
    { geo: new THREE.CylinderGeometry(0.09, 0.13, 0.10, 7), x: 0.22, y: 0.52, z: -0.04, color: '#a37b4c' }
  ];

  // 10. Lámpara colgante cálida de hierro forjado y pantalla esmaltada verde cafetera
  const lampParts = [
    { geo: new THREE.CylinderGeometry(0.09, 0.11, 0.05, 8), x: 0, y: 0.20, z: 0, color: '#27272a' },
    { geo: new THREE.CylinderGeometry(0.022, 0.022, 0.26, 6), x: 0, y: 0.07, z: 0, color: '#27272a' },
    { geo: new THREE.ConeGeometry(0.28, 0.18, 12), x: 0, y: -0.04, z: 0, color: '#166534' },
    { geo: new THREE.CylinderGeometry(0.24, 0.26, 0.025, 12), x: 0, y: -0.12, z: 0, color: '#fef3c7' },
    { geo: new THREE.SphereGeometry(0.105, 8, 8), x: 0, y: -0.14, z: 0, color: '#fde047' }
  ];

  return {
    interiorBed: mergeOrganicParts(bedParts),
    interiorTable: mergeOrganicParts(tableParts),
    interiorChair: mergeOrganicParts(chairParts),
    interiorCabinet: mergeOrganicParts(cabinetParts),
    interiorCounter: mergeOrganicParts(counterParts),
    interiorBench: mergeOrganicParts(benchParts),
    interiorRug: mergeOrganicParts(rugParts),
    interiorPainting: mergeOrganicParts(paintingParts),
    interiorBasket: mergeOrganicParts(basketParts),
    interiorLamp: mergeOrganicParts(lampParts)
  };
}
