// shared/map/buildings.js
// Estructuras del mapa: cuevas, puentes, edificios multinivel con puertas/ventanas/interiores, ruinas y POIs especiales.
// @ts-check

import {
  CELL_SIZE,
  GRID_SIZE,
  SURFACE,
  WATER_LEVEL,
  WORLD_HALF
} from '../config.js';
import {
  createRNG,
  getRiverCenterWorldX,
  smoothstep
} from '../math.js';
import { addOrientedBox } from './orientedBox.js';
import { placeEraStructures } from './eraStructures.js';
import { placeDestructibleHouses } from './destructibleHouses.js';
import {
  pickBuildingWindowStyles,
  pickBuildingDoorStyles,
  pickBuildingTypology
} from './openingStyles.js';

/**
 * Cuevas, puentes, arquitectura multinivel (pueblo de Salento, fincas, puestos), casas destruidas, ruinas,
 * monumento COCORA, helicóptero estrellado y cráter.
 * @param {object} ctx estado de buildTerrain
 * @returns {object} datos nuevos usados por las secciones siguientes
 */
/**
 * Igual que buildStructuresSteps pero de corrido (servidor y pruebas).
 * @param {any} ctx
 */
export function buildStructures(ctx) {
  const it = buildStructuresSteps(ctx);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * Estructuras como generador: cede (yield) entre secciones para que el navegador no quede congelado al armar el
 * mapa. Mismo orden de cálculo (y del generador aleatorio) que antes: resultado idéntico.
 * @param {any} ctx
 */
export function* buildStructuresSteps(ctx) {
  const {
    addLootSpawn,
    bodegaRio,
    bridges,
    bridgeZCoords,
    buildings,
    caserioEste,
    caves,
    colliders,
    doors,
    exclusion,
    fincaOcaso,
    fincaPalma,
    getTerrainHeightAt,
    heightGrid,
    interiorItems,
    levelRectPlatform,
    logPiles,
    lumberCamp,
    mirador,
    mountainRuins,
    puestoNorte,
    puestoSur,
    ruinedHouses,
    ruins,
    salento,
    seed,
    surfaceGrid,
    surfaceHeights,
    V,
    windows
  } = ctx;
  const openingRng = createRNG(((seed || 202699) ^ 0x51a7e170) >>> 0);

  yield;
  // ==================== 2. CUEVAS ROCOSAS EXPLORABLES EN LAS MONTAÑAS ====================
  const caveDefs = [
    { name: 'Cueva del Cóndor', cx: 210, cz: 190, yaw: -2.35, width: 8.6, length: 16.5, loot: ['sniper', 'medkit', 'ammo'] },
    { name: 'Gruta de Morrogacho', cx: -98, cz: -218, yaw: 0.0, width: 8.6, length: 16.0, loot: ['rifle', 'shotgun', 'medkit'] },
    { name: 'Túnel del Farallón', cx: -224, cz: 52, yaw: Math.PI / 2, width: 8.4, length: 16.0, loot: ['sniper', 'smg', 'bandage'] }
  ];

  for (const cd of caveDefs) {
    const sinY = Math.sin(cd.yaw);
    const cosY = Math.cos(cd.yaw);
    const entX = cd.cx + sinY * (cd.length * 0.5 + 2.0);
    const entZ = cd.cz + cosY * (cd.length * 0.5 + 2.0);
    const floorY = Math.max(WATER_LEVEL + 4.5, getTerrainHeightAt(entX, entZ));
    const halfW = cd.width * 0.5;
    const halfL = cd.length * 0.5;
    const clearanceH = 4.1; // 4.1m de altura interior libre (jugador = 1.80m -> jamás choca con el techo)

    // Nivelar el piso interior de la cueva y su explanada de entrada sobre heightGrid
    const rad = halfL + 9;
    const vx0 = Math.max(0, Math.floor((cd.cx - rad + WORLD_HALF) / CELL_SIZE));
    const vx1 = Math.min(GRID_SIZE, Math.ceil((cd.cx + rad + WORLD_HALF) / CELL_SIZE));
    const vz0 = Math.max(0, Math.floor((cd.cz - rad + WORLD_HALF) / CELL_SIZE));
    const vz1 = Math.min(GRID_SIZE, Math.ceil((cd.cz + rad + WORLD_HALF) / CELL_SIZE));

    for (let vz = vz0; vz <= vz1; vz++) {
      const wz = (vz - GRID_SIZE / 2) * CELL_SIZE;
      for (let vx = vx0; vx <= vx1; vx++) {
        const wx = (vx - GRID_SIZE / 2) * CELL_SIZE;
        const dx = wx - cd.cx;
        const dz = wz - cd.cz;
        // Coordenadas locales: lz apunta hacia la entrada (+halfL), lx transversal
        const lz = dx * sinY + dz * cosY;
        const lx = dx * cosY - dz * sinY;

        const overX = Math.max(0, Math.abs(lx) - (halfW + 0.8));
        const overZ = lz < -halfL - 0.8 ? (-halfL - 0.8 - lz) : lz > halfL + 4.5 ? (lz - (halfL + 4.5)) : 0;
        const distOut = Math.hypot(overX, overZ);

        if (distOut <= 0.001) {
          heightGrid[vz * V + vx] = floorY;
          surfaceGrid[vz * V + vx] = SURFACE.CAVE_ROCK;
        } else if (distOut < 5.5 && lz > 0) {
          // Suavizar únicamente hacia la entrada exterior; mantener la ladera alta alrededor del fondo
          const w = smoothstep(1 - distOut / 5.5);
          heightGrid[vz * V + vx] = heightGrid[vz * V + vx] * (1 - w) + floorY * w;
        }
      }
    }

    exclusion.register(cd.cx, cd.cz, halfL + 7.5);
    exclusion.register(entX, entZ, 6.5);

    // Muros laterales y fondo rocoso mediante cilindros superpuestos (permiten orientación libre en cualquier ángulo)
    for (let s = -halfL; s <= halfL - 0.5; s += 1.6) {
      for (const side of [-1, 1]) {
        const wx = cd.cx + sinY * s + cosY * (side * (halfW + 0.85));
        const wz = cd.cz + cosY * s - sinY * (side * (halfW + 0.85));
        colliders.addCylinder(wx, wz, 1.15, floorY - 1.0, floorY + 11.5, 'cave_wall');
      }
    }
    for (let lx = -halfW; lx <= halfW; lx += 1.5) {
      const bx = cd.cx - sinY * (halfL + 0.85) + cosY * lx;
      const bz = cd.cz - cosY * (halfL + 0.85) - sinY * lx;
      colliders.addCylinder(bx, bz, 1.2, floorY - 1.0, floorY + 11.5, 'cave_back');
    }

    // Bóveda superior de roca sobre la cueva (minY = floorY + 4.1m para nunca empujar al jugador al techo).
    // Mismo rectángulo orientado que el bloque visual (ancho + 3.4, largo + 2.4, desplazado -0.3 en z local): se
    // descompone en celdas de ~2.4 m rotadas con el yaw, cada una cubierta por su AABB (antes era un cuadrado fijo sin yaw).
    const roofTopY = floorY + 12.2;
    {
      const roofW = cd.width + 3.4;
      const roofL = cd.length + 2.4;
      const nx = Math.max(1, Math.ceil(roofW / 2.4));
      const nz = Math.max(1, Math.ceil(roofL / 2.4));
      const cw = roofW / nx;
      const cl = roofL / nz;
      const ext = 0.5 * (cw * Math.abs(cosY) + cl * Math.abs(sinY));
      const extZ = 0.5 * (cw * Math.abs(sinY) + cl * Math.abs(cosY));
      for (let iz = 0; iz < nz; iz++) {
        const lz = -0.3 - roofL * 0.5 + (iz + 0.5) * cl;
        for (let ix = 0; ix < nx; ix++) {
          const lx = -roofW * 0.5 + (ix + 0.5) * cw;
          const rx = cd.cx + sinY * lz + cosY * lx;
          const rz = cd.cz + cosY * lz - sinY * lx;
          colliders.addBox(rx - ext, rx + ext, floorY + clearanceH, roofTopY, rz - extZ, rz + extZ, true, 'cave_roof');
        }
      }
    }

    // Loot de alto nivel dentro de la cueva
    addLootSpawn(cd.cx - sinY * 3.2, floorY + 0.04, cd.cz - cosY * 3.2, cd.loot[0], true);
    addLootSpawn(cd.cx + cosY * 1.8, floorY + 0.04, cd.cz - sinY * 1.8, cd.loot[1], true);
    addLootSpawn(cd.cx - cosY * 1.8 + sinY * 2.0, floorY + 0.04, cd.cz + sinY * 1.8 + cosY * 2.0, cd.loot[2], true);

    caves.push({
      name: cd.name,
      x: cd.cx,
      z: cd.cz,
      floorY,
      roofTopY,
      clearanceH,
      yaw: cd.yaw,
      width: cd.width,
      length: cd.length
    });
  }

  yield;
  // ==================== 3. PUENTES ELEVADOS CON RAMPAS SUAVES SOBRE LAS ORILLAS REALES ====================
  for (const bz of bridgeZCoords) {
    const cx = getRiverCenterWorldX(bz);
    const spanFlatHalf = 17.5; // Tablero horizontal amplio sobre todo el cauce
    const rampLen = 7.5;       // Rampas suaves de 7.5m en cada extremo
    const totalHalf = spanFlatHalf + rampLen; // 25.0m (fuera del talud del río de 19.5m)
    const widthHalf = 3.1;

    // Medir altura real de ambas orillas y nivelar estribos de acceso para conexión 100% limpia sin escalones
    const rawLeft = Math.max(WATER_LEVEL + 1.2, getTerrainHeightAt(cx - totalHalf, bz));
    const rawRight = Math.max(WATER_LEVEL + 1.2, getTerrainHeightAt(cx + totalHalf, bz));
    levelRectPlatform(cx - totalHalf - 1.5, bz, 3.0, widthHalf + 1.2, rawLeft, 3.8, false, SURFACE.DIRT_TRAIL);
    levelRectPlatform(cx + totalHalf + 1.5, bz, 3.0, widthHalf + 1.2, rawRight, 3.8, false, SURFACE.DIRT_TRAIL);

    const leftGround = getTerrainHeightAt(cx - totalHalf, bz);
    const rightGround = getTerrainHeightAt(cx + totalHalf, bz);
    // Fórmula exacta: máximo entre ambas orillas + 1.2m (nunca debajo del terreno ni del agua)
    const deckY = Math.max(WATER_LEVEL + 2.4, Math.max(leftGround, rightGround) + 1.2);

    exclusion.register(cx, bz, totalHalf + 4.5);
    bridges.push({
      x: cx,
      z: bz,
      deckY,
      spanHalf: totalHalf,
      spanFlatHalf,
      rampLen,
      totalHalf,
      widthHalf,
      leftGround,
      rightGround
    });

    // Colisionadores alineados con el Puente de Piedra reparado: tablero, rampas finas, pretiles que siguen el modelo y pilares
    colliders.addBox(cx - spanFlatHalf, cx + spanFlatHalf, deckY - 0.36, deckY, bz - widthHalf, bz + widthHalf, true, 'bridge');
    // Rampas: la altura exacta la da evaluateBridgeHeight (pendiente continua, sin escalones). Las losas finas solo
    // aportan la etiqueta de material (pasos de madera) y su cara superior queda SIEMPRE por debajo de la rampa
    // (cota del borde bajo de cada tramo), de modo que nunca crean un peldaño ni frenan al jugador.
    const rampSlats = 12;
    const rampY = (ground, t) => ground + (deckY - ground) * t;
    for (let s = 0; s < rampSlats; s++) {
      const t0 = s / rampSlats;
      const t1 = (s + 1) / rampSlats;
      const lyTop = rampY(leftGround, t0);
      const ryTop = rampY(rightGround, t0);
      colliders.addBox(cx - totalHalf + rampLen * t0, cx - totalHalf + rampLen * t1, lyTop - 0.45, lyTop, bz - widthHalf, bz + widthHalf, true, 'bridge_ramp');
      colliders.addBox(cx + totalHalf - rampLen * t1, cx + totalHalf - rampLen * t0, ryTop - 0.45, ryTop, bz - widthHalf, bz + widthHalf, true, 'bridge_ramp');
    }
    // Pretiles de piedra: misma posición y grosor que el modelo (0.30 m a widthHalf - 0.16) y solo tan altos como la
    // parte visible sobre el tablero / la rampa (antes bajaban macizos hasta el lecho y eran muros invisibles).
    const railInner = widthHalf - 0.31;
    const railOuter = widthHalf - 0.01;
    const railSlices = 6;
    for (const side of [-1, 1]) {
      const zA = side < 0 ? bz - railOuter : bz + railInner;
      const zB = side < 0 ? bz - railInner : bz + railOuter;
      colliders.addBox(cx - spanFlatHalf, cx + spanFlatHalf, deckY - 0.1, deckY + 0.96, zA, zB, false, 'railing');
      for (let s = 0; s < railSlices; s++) {
        const t0 = s / railSlices;
        const t1 = (s + 1) / railSlices;
        // Rampa izquierda (t crece hacia el centro) y derecha (espejo)
        const lyA = rampY(leftGround, t0);
        const lyB = rampY(leftGround, t1);
        colliders.addBox(cx - totalHalf + rampLen * t0, cx - totalHalf + rampLen * t1, lyA - 0.1, lyB + 0.96, zA, zB, false, 'railing');
        const ryA = rampY(rightGround, t0);
        const ryB = rampY(rightGround, t1);
        colliders.addBox(cx + totalHalf - rampLen * t1, cx + totalHalf - rampLen * t0, ryA - 0.1, ryB + 0.96, zA, zB, false, 'railing');
      }
    }
    // Pilares y estribos macizos bajo los arcos del puente (evitan atravesar la mampostería desde el río)
    for (const pierOffX of [-16.8, -5.6, 5.6, 16.8]) {
      const bedH = getTerrainHeightAt(cx + pierOffX, bz) - 0.6;
      colliders.addBox(cx + pierOffX - 1.45, cx + pierOffX + 1.45, bedH, deckY - 0.34, bz - widthHalf, bz + widthHalf, false, 'bridge_pier');
    }

    addLootSpawn(cx, deckY + 0.02, bz, 'ammo', true);
    addLootSpawn(cx + 4.5, deckY + 0.02, bz - 1.0, 'bandage', true);
  }

  function evaluateBridgeHeight(wx, wz) {
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (Math.abs(wz - br.z) > br.widthHalf || Math.abs(wx - br.x) > br.totalHalf) continue;
      if (wx < br.x - br.spanFlatHalf) {
        const t = Math.max(0, Math.min(1, (wx - (br.x - br.totalHalf)) / br.rampLen));
        return br.leftGround + (br.deckY - br.leftGround) * t;
      }
      if (wx > br.x + br.spanFlatHalf) {
        const t = Math.max(0, Math.min(1, ((br.x + br.totalHalf) - wx) / br.rampLen));
        return br.rightGround + (br.deckY - br.rightGround) * t;
      }
      return br.deckY;
    }
    return null;
  }

  yield;
  // ==================== 4. ARQUITECTURA MULTINIVEL (1, 2 Y 3 PISOS) CON TERRAZAS Y CIMIENTOS ====================
  // Nivelar la Plaza Central de Salento tomando la cota alta natural de su explanada (cero hundimiento)
  let salentoPlazaH = WATER_LEVEL + 4.5;
  for (let dz = -12; dz <= 12; dz += 4) {
    for (let dx = -12; dx <= 12; dx += 4) {
      salentoPlazaH = Math.max(salentoPlazaH, getTerrainHeightAt(salento.x + dx, salento.z + dz));
    }
  }
  levelRectPlatform(salento.x, salento.z, 14, 14, salentoPlazaH, 8.0, false, SURFACE.TOWN_COBBLESTONE);
  exclusion.register(salento.x, salento.z, 13.5);
  colliders.addCylinder(salento.x, salento.z, 2.5, salentoPlazaH, salentoPlazaH + 1.9, 'fountain');
  addLootSpawn(salento.x - 5.2, salentoPlazaH + 0.02, salento.z - 5.0, 'smg', true);
  addLootSpawn(salento.x + 5.2, salentoPlazaH + 0.02, salento.z + 5.0, 'medkit', true);

  function addMultilevelBuilding(cfg) {
    const {
      x,
      z,
      w,
      d,
      floors = 1,
      hasAzotea = false,
      wallColor = '#f8f5ee',
      zocaloColor = '#2563eb',
      doorSide = 'south',
      hasBalcony = true,
      hasTower = false,
      kind = 'house',
      label = '',
      lootHint = null,
      typology: requestedTypology
    } = cfg;

    // 1. Muestrear altura máxima y mínima natural en el área de cimentación (footprint)
    let maxFootprintH = WATER_LEVEL + 1.5;
    let minNaturalH = Infinity;
    for (let sz = z - d * 0.5 - 2.0; sz <= z + d * 0.5 + 2.0; sz += 1.8) {
      for (let sx = x - w * 0.5 - 2.0; sx <= x + w * 0.5 + 2.0; sx += 1.8) {
        const th = getTerrainHeightAt(sx, sz);
        if (Math.abs(sx - x) <= w * 0.5 + 1.0 && Math.abs(sz - z) <= d * 0.5 + 1.0) {
          if (th > maxFootprintH) maxFootprintH = th;
        }
        if (th < minNaturalH) minNaturalH = th;
      }
    }

    // 2. Nivelar plataforma plana (terrace) a maxFootprintH para que las puertas queden a ras del suelo exterior y jamás en un hueco
    const surfType = kind === 'lumber' ? SURFACE.LUMBER_EARTH : SURFACE.TOWN_COBBLESTONE;
    levelRectPlatform(x, z, w * 0.5 + 2.0, d * 0.5 + 2.0, maxFootprintH, 5.2, false, surfType);

    // Re-muestrear borde exterior para garantizar que el cimiento sólido de piedra baje hasta la ladera más inclinada
    for (let sz = z - d * 0.5 - 3.5; sz <= z + d * 0.5 + 3.5; sz += 2.5) {
      for (let sx = x - w * 0.5 - 3.5; sx <= x + w * 0.5 + 3.5; sx += 2.5) {
        minNaturalH = Math.min(minNaturalH, getTerrainHeightAt(sx, sz));
      }
    }

    const floorY = Number((maxFootprintH + 0.04).toFixed(3)); // Puertas exactamente a ras de la terraza exterior (+4cm)
    const minGroundY = Math.min(minNaturalH, maxFootprintH) - 1.8;
    const floorH = 3.60; // 3.60m por nivel
    const wallThick = 0.28;
    const doorHalfW = 0.88; // 1.76m de ancho libre
    const doorH = 2.44;     // Puertas amplias de ~2.4m

    exclusion.register(x, z, Math.hypot(w, d) * 0.62 + 3.2);

    // Cimiento / Zócalo sólido de piedra hasta el terreno inclinado
    colliders.addBox(x - w * 0.5 - 0.35, x + w * 0.5 + 0.35, minGroundY, floorY, z - d * 0.5 - 0.35, z + d * 0.5 + 0.35, true, 'foundation');

    if (kind === 'mirador') {
      for (const [px, pz] of [[-4.2, -4.2], [4.2, -4.2], [-4.2, 4.2], [4.2, 4.2]]) {
        colliders.addCylinder(x + px, z + pz, 0.28, floorY, floorY + floorH, 'pillar');
      }
      colliders.addBox(x - 5.4, x + 5.4, floorY + floorH, floorY + floorH + 1.2, z - 5.4, z + 5.4, true, 'roof');
      addLootSpawn(x, floorY + 0.03, z, lootHint || 'sniper', true);
      addLootSpawn(x + 2.2, floorY + 0.03, z - 2.0, 'bandage', true);
      buildings.push({
        x, z, w, d, floors: 1, hasAzotea: false, floorY, minGroundY, wallH: floorH, floorH,
        wallColor, zocaloColor, kind: 'mirador', walkableSlabs: [{ minX: x - w * 0.5, maxX: x + w * 0.5, minZ: z - d * 0.5, maxZ: z + d * 0.5, y: floorY }],
        stairs: [], balconies: []
      });
      return;
    }

    const walkableSlabs = [
      { minX: x - w * 0.5 - 0.35, maxX: x + w * 0.5 + 0.35, minZ: z - d * 0.5 - 0.35, maxZ: z + d * 0.5 + 0.35, y: floorY }
    ];
    const stairs = [];
    const balconies = [];
    const porchSteps = [];
    const winStyles = pickBuildingWindowStyles(kind, openingRng);
    const doorStyles = pickBuildingDoorStyles(kind, openingRng);
    const typology = pickBuildingTypology(
      { kind, floors, hasBalcony, hasAzotea, hasTower, typology: requestedTypology },
      openingRng
    );
    const westBalcony = typology === 'esquinera_balcon_L' && floors === 2 && hasBalcony && !hasAzotea && !hasTower;
    const westGroundDoor = floors === 1 && (doorSide === 'west' || typology === 'fonda_esquina');
    let frontPorch = null;
    let bldWinSeq = 0;

    // Escalinata exterior de piedra cuando el terreno alrededor de una puerta baja respecto a floorY
    const addDoorwayPorchSteps = (axis, wallCoord, centerSpan, outSign) => {
      let minOutY = floorY;
      for (const dist of [1.6, 2.4, 3.3, 4.1]) {
        const sx = axis === 'z' ? centerSpan : wallCoord + outSign * dist;
        const sz = axis === 'z' ? wallCoord + outSign * dist : centerSpan;
        minOutY = Math.min(minOutY, getTerrainHeightAt(sx, sz));
      }
      const totalDrop = floorY - minOutY;
      if (totalDrop <= 0.24) return;
      const stepCount = Math.min(6, Math.max(1, Math.ceil(totalDrop / 0.26)));
      const treadDepth = 0.56;
      const halfStepW = 1.24;
      for (let s = 0; s < stepCount; s++) {
        const topY = Number((floorY - ((s + 1) / (stepCount + 1)) * totalDrop).toFixed(3));
        const d0 = 0.35 + s * treadDepth;
        const d1 = d0 + treadDepth + 0.04;
        let x0, x1, z0, z1;
        if (axis === 'z') {
          x0 = centerSpan - halfStepW;
          x1 = centerSpan + halfStepW;
          z0 = outSign > 0 ? wallCoord + d0 : wallCoord - d1;
          z1 = outSign > 0 ? wallCoord + d1 : wallCoord - d0;
        } else {
          z0 = centerSpan - halfStepW;
          z1 = centerSpan + halfStepW;
          x0 = outSign > 0 ? wallCoord + d0 : wallCoord - d1;
          x1 = outSign > 0 ? wallCoord + d1 : wallCoord - d0;
        }
        colliders.addBox(x0, x1, minGroundY, topY, z0, z1, true, 'porch_step');
        walkableSlabs.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, y: topY });
        porchSteps.push({ minX: x0, maxX: x1, minY: Math.min(minOutY - 0.35, topY - 0.45), maxY: topY, minZ: z0, maxZ: z1 });
      }
    };

    // Helper para muros perimetrales de cada piso (con puertas interactivas/destructibles y ventanas de cristal/GLB rompibles)
    const addLevelWall = (axis, fixedCoord, spanMin, spanMax, yBase, hasDoorOpening, isExteriorGround = false, isBalconyDoor = false) => {
      const mid = (spanMin + spanMax) * 0.5;
      if (!hasDoorOpening) {
        const winHalfW = Math.min(1.18, (spanMax - spanMin) * 0.22);
        const winOpenW = Number((winHalfW * 2).toFixed(3));
        const winH = 1.44;
        const winId = `win_${windows.length + 1}`;
        const isGroundLevel = Math.abs(yBase - floorY) < 0.08;
        // Combinar determinísticamente ventanas coloniales transparentes (en PB para ver el interior) con las 11 GLB
        const winRoll = openingRng();
        const style =
          isGroundLevel && winRoll < 0.42
            ? 'colonial_glass'
            : bldWinSeq++ % 3 === 2
              ? winStyles.secondary
              : winStyles.primary;
        let winCol = null;
        if (axis === 'z') {
          const rotY = fixedCoord > z ? 0 : Math.PI;
          colliders.addBox(spanMin, mid - winHalfW, yBase, yBase + floorH, fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, false, 'wall');
          colliders.addBox(mid + winHalfW, spanMax, yBase, yBase + floorH, fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, false, 'wall');
          colliders.addBox(mid - winHalfW, mid + winHalfW, yBase, yBase + 0.94, fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, false, 'sill', { windowId: winId });
          colliders.addBox(mid - winHalfW, mid + winHalfW, yBase + 2.38, yBase + floorH, fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, false, 'lintel');
          winCol = colliders.addBox(mid - winHalfW + 0.04, mid + winHalfW - 0.04, yBase + 0.94, yBase + 2.38, fixedCoord - 0.05, fixedCoord + 0.05, false, 'window', { windowId: winId });
          windows.push({
            id: winId,
            x: mid,
            y: yBase + 0.94,
            z: fixedCoord,
            axis: 'z',
            rotY,
            width: winOpenW,
            height: winH,
            depth: 0.22,
            style,
            broken: false,
            collider: winCol
          });
        } else {
          const rotY = fixedCoord > x ? Math.PI * 0.5 : -Math.PI * 0.5;
          colliders.addBox(fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, yBase, yBase + floorH, spanMin, mid - winHalfW, false, 'wall');
          colliders.addBox(fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, yBase, yBase + floorH, mid + winHalfW, spanMax, false, 'wall');
          colliders.addBox(fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, yBase, yBase + 0.94, mid - winHalfW, mid + winHalfW, false, 'sill', { windowId: winId });
          colliders.addBox(fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, yBase + 2.38, yBase + floorH, mid - winHalfW, mid + winHalfW, false, 'lintel');
          winCol = colliders.addBox(fixedCoord - 0.05, fixedCoord + 0.05, yBase + 0.94, yBase + 2.38, mid - winHalfW + 0.04, mid + winHalfW - 0.04, false, 'window', { windowId: winId });
          windows.push({
            id: winId,
            x: fixedCoord,
            y: yBase + 0.94,
            z: mid,
            axis: 'x',
            rotY,
            width: winOpenW,
            height: winH,
            depth: 0.22,
            style,
            broken: false,
            collider: winCol
          });
        }
        return;
      }

      const spawnDoor = isExteriorGround || isBalconyDoor;
      const chosenDoorStyle = isBalconyDoor ? doorStyles.balcony : doorStyles.ground;
      if (axis === 'z') {
        const outSign = fixedCoord > z ? 1 : -1;
        colliders.addBox(spanMin, mid - doorHalfW, yBase, yBase + floorH, fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, false, 'wall');
        colliders.addBox(mid + doorHalfW, spanMax, yBase, yBase + floorH, fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, false, 'wall');
        colliders.addBox(mid - doorHalfW, mid + doorHalfW, yBase + doorH, yBase + floorH, fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, false, 'lintel');
        if (spawnDoor) {
          const doorId = `door_${doors.length + 1}`;
          const doorCol = colliders.addBox(
            mid - doorHalfW + 0.04,
            mid + doorHalfW - 0.04,
            yBase,
            yBase + doorH - 0.04,
            fixedCoord - 0.09,
            fixedCoord + 0.09,
            false,
            'door',
            { doorId }
          );
          doors.push({
            id: doorId,
            x: mid,
            y: yBase,
            z: fixedCoord,
            axis: 'z',
            width: doorHalfW * 2 - 0.08,
            height: doorH - 0.04,
            depth: 0.13,
            outwardSign: outSign,
            // Puertas de balcón abren hacia adentro para no barrer al jugador fuera de la baranda
            swingSign: isBalconyDoor ? outSign : -outSign,
            style: chosenDoorStyle,
            isBalcony: isBalconyDoor,
            isOpen: false,
            hp: 90,
            maxHp: 90,
            destroyed: false,
            collider: doorCol
          });
          if (isExteriorGround) addDoorwayPorchSteps('z', fixedCoord, mid, outSign);
        }
      } else {
        const outSign = fixedCoord > x ? 1 : -1;
        colliders.addBox(fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, yBase, yBase + floorH, spanMin, mid - doorHalfW, false, 'wall');
        colliders.addBox(fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, yBase, yBase + floorH, mid + doorHalfW, spanMax, false, 'wall');
        colliders.addBox(fixedCoord - wallThick / 2, fixedCoord + wallThick / 2, yBase + doorH, yBase + floorH, mid - doorHalfW, mid + doorHalfW, false, 'lintel');
        if (spawnDoor) {
          const doorId = `door_${doors.length + 1}`;
          const doorCol = colliders.addBox(
            fixedCoord - 0.09,
            fixedCoord + 0.09,
            yBase,
            yBase + doorH - 0.04,
            mid - doorHalfW + 0.04,
            mid + doorHalfW - 0.04,
            false,
            'door',
            { doorId }
          );
          doors.push({
            id: doorId,
            x: fixedCoord,
            y: yBase,
            z: mid,
            axis: 'x',
            width: doorHalfW * 2 - 0.08,
            height: doorH - 0.04,
            depth: 0.13,
            outwardSign: outSign,
            swingSign: isBalconyDoor ? -outSign : outSign * -1,
            style: chosenDoorStyle,
            isBalcony: isBalconyDoor,
            isOpen: false,
            hp: 90,
            maxHp: 90,
            destroyed: false,
            collider: doorCol
          });
          if (isExteriorGround) addDoorwayPorchSteps('x', fixedCoord, mid, outSign);
        }
      }
    };

    // Helper para registrar una losa superior dividida alrededor del hueco de escalera (cero golpe de cabeza al subir)
    const addUpperSlabWithCutout = (slabY, hole) => {
      const slabThick = 0.22;
      const bx0 = x - w * 0.5;
      const bx1 = x + w * 0.5;
      const bz0 = z - d * 0.5;
      const bz1 = z + d * 0.5;

      const addSlabPiece = (x0, x1, z0, z1) => {
        if (x1 - x0 <= 0.08 || z1 - z0 <= 0.08) return;
        colliders.addBox(x0, x1, slabY - slabThick, slabY, z0, z1, true, 'upper_floor');
        walkableSlabs.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, y: slabY });
      };

      if (!hole) {
        addSlabPiece(bx0, bx1, bz0, bz1);
        return;
      }
      addSlabPiece(bx0, hole.minX, bz0, bz1);
      addSlabPiece(hole.maxX, bx1, bz0, bz1);
      addSlabPiece(hole.minX, hole.maxX, bz0, hole.minZ);
      addSlabPiece(hole.minX, hole.maxX, hole.maxZ, bz1);
    };

    const totalClimbLevels = floors - 1 + (hasAzotea ? 1 : 0);
    const stairRunHalf = Math.min(2.7, d * 0.5 - 2.05); // Deja >= 2.05m de descanso libre en ambos extremos
    const stairWidth = 1.86;

    // Construir escaleras interiores alternando Este / Oeste para edificios de 2 y 3 niveles + azoteas
    for (let lv = 0; lv < totalClimbLevels; lv++) {
      const y0 = Number((floorY + lv * floorH).toFixed(3));
      const y1 = Number((y0 + floorH).toFixed(3));
      const eastSide = lv % 2 === 0;
      const sMinX = eastSide ? x + w * 0.5 - 0.36 - stairWidth : x - w * 0.5 + 0.36;
      const sMaxX = sMinX + stairWidth;
      // Tramos pares suben de Norte (-Z) a Sur (+Z); impares suben de Sur (+Z) a Norte (-Z)
      const zStart = eastSide ? z - stairRunHalf : z + stairRunHalf;
      const zEnd = eastSide ? z + stairRunHalf : z - stairRunHalf;
      const holeMinZ = Math.min(zStart, zEnd) - 0.08;
      const holeMaxZ = Math.max(zStart, zEnd) + 0.08;

      const stairObj = {
        level: lv,
        eastSide,
        minX: sMinX,
        maxX: sMaxX,
        minZ: Math.min(zStart, zEnd),
        maxZ: Math.max(zStart, zEnd),
        zStart,
        zEnd,
        y0,
        y1,
        hole: { minX: sMinX - 0.05, maxX: sMaxX + 0.05, minZ: holeMinZ, maxZ: holeMaxZ }
      };
      stairs.push(stairObj);

      // Añadir losa del nivel superior con hueco limpio justo encima de esta escalera
      addUpperSlabWithCutout(y1, stairObj.hole);

      // Barandilla interior protectora junto al hueco de escalera en el piso superior y guía lateral al subir
      const railX = eastSide ? sMinX - 0.08 : sMaxX + 0.08;
      colliders.addBox(railX - 0.06, railX + 0.06, y1, y1 + 0.96, holeMinZ + 0.35, holeMaxZ - 0.35, false, 'stair_rail');
      colliders.addBox(railX - 0.05, railX + 0.05, y0 + 0.45, y1, holeMinZ + 0.75, holeMaxZ - 0.75, false, 'stair_guard');
    }

    // Construir muros y balcones por cada piso habitable (0 .. floors-1)
    const balconyFrontSouth = doorSide !== 'north';
    for (let f = 0; f < floors; f++) {
      const yBase = floorY + f * floorH;
      const isGround = f === 0;

      // En pisos superiores con balcón, abrir puerta hacia el balcón exterior estilo Salento (frontal y lateral en L)
      const southHasDoor = isGround
        ? doorSide === 'south' || doorSide === 'both'
        : hasBalcony && balconyFrontSouth;
      const northHasDoor = isGround
        ? doorSide === 'north' || doorSide === 'both'
        : hasBalcony && !balconyFrontSouth;
      const westHasDoor = isGround ? westGroundDoor : f === 1 && westBalcony;
      const eastHasDoor = isGround && floors === 1 && doorSide === 'east';

      // Porche cubierto de zócalo alto frente a la entrada principal (columnas despejan >= 2.9 m el vano central)
      if (isGround && typology === 'porche_zocalo_alto' && (southHasDoor || northHasDoor)) {
        const porchSouth = southHasDoor || doorSide !== 'north';
        const pDepth = 1.72;
        const pHalfW = Math.min(w * 0.42, 4.8);
        const pMinZ = porchSouth ? z + d * 0.5 : z - d * 0.5 - pDepth;
        const pMaxZ = porchSouth ? z + d * 0.5 + pDepth : z - d * 0.5;
        colliders.addBox(x - pHalfW, x + pHalfW, minGroundY, floorY, pMinZ, pMaxZ, true, 'porch');
        walkableSlabs.push({ minX: x - pHalfW, maxX: x + pHalfW, minZ: pMinZ, maxZ: pMaxZ, y: floorY });
        const outerColZ = porchSouth ? pMaxZ - 0.16 : pMinZ + 0.16;
        const colOffsets = [-pHalfW + 0.18, -1.48, 1.48, pHalfW - 0.18].filter(
          (v, idx, arr) => idx === 0 || Math.abs(v - arr[idx - 1]) > 0.45
        );
        for (const cxOff of colOffsets) {
          colliders.addCylinder(x + cxOff, outerColZ, 0.14, floorY, floorY + 2.82, 'pillar');
        }
        frontPorch = {
          minX: x - pHalfW,
          maxX: x + pHalfW,
          minZ: pMinZ,
          maxZ: pMaxZ,
          y: floorY,
          south: porchSouth,
          colOffsets
        };
        addDoorwayPorchSteps('z', porchSouth ? pMaxZ - 0.35 : pMinZ + 0.35, x, porchSouth ? 1 : -1);
      }

      addLevelWall('z', z + d * 0.5, x - w * 0.5, x + w * 0.5, yBase, southHasDoor, isGround && southHasDoor, !isGround && southHasDoor);
      addLevelWall('z', z - d * 0.5, x - w * 0.5, x + w * 0.5, yBase, northHasDoor, isGround && northHasDoor, !isGround && northHasDoor);
      addLevelWall('x', x - w * 0.5, z - d * 0.5, z + d * 0.5, yBase, westHasDoor, isGround && westHasDoor, !isGround && westHasDoor);
      addLevelWall('x', x + w * 0.5, z - d * 0.5, z + d * 0.5, yBase, eastHasDoor, isGround && eastHasDoor, !isGround && eastHasDoor);

      // Balcón transitable de madera en pisos superiores (f >= 1), con variante esquinera corrida en L
      if (f >= 1 && hasBalcony) {
        const bDepth = 1.65;
        const bHalfW = f === 1 && westBalcony ? w * 0.46 : w * 0.36;
        const bMinX = f === 1 && westBalcony ? x - w * 0.5 - bDepth : x - bHalfW;
        const bMaxX = x + bHalfW;
        const bMinZ = balconyFrontSouth ? z + d * 0.5 : z - d * 0.5 - bDepth;
        const bMaxZ = balconyFrontSouth ? z + d * 0.5 + bDepth : z - d * 0.5;
        colliders.addBox(bMinX, bMaxX, yBase - 0.18, yBase, bMinZ, bMaxZ, true, 'balcony');
        walkableSlabs.push({ minX: bMinX, maxX: bMaxX, minZ: bMinZ, maxZ: bMaxZ, y: yBase });

        const outerZ = balconyFrontSouth ? bMaxZ : bMinZ;
        colliders.addBox(bMinX, bMaxX, yBase, yBase + 0.98, outerZ - 0.08, outerZ + 0.08, false, 'balcony_rail');
        balconies.push({ minX: bMinX, maxX: bMaxX, minZ: bMinZ, maxZ: bMaxZ, y: yBase, south: balconyFrontSouth, axis: 'z', openWestEnd: f === 1 && westBalcony });

        if (f === 1 && westBalcony) {
          const wMinX = x - w * 0.5 - bDepth;
          const wMaxX = x - w * 0.5;
          const wMinZ = balconyFrontSouth ? z - d * 0.42 : bMaxZ;
          const wMaxZ = balconyFrontSouth ? bMinZ : z + d * 0.42;
          colliders.addBox(wMinX, wMaxX, yBase - 0.18, yBase, wMinZ, wMaxZ, true, 'balcony');
          walkableSlabs.push({ minX: wMinX, maxX: wMaxX, minZ: wMinZ, maxZ: wMaxZ, y: yBase });
          colliders.addBox(wMinX - 0.08, wMinX + 0.08, yBase, yBase + 0.98, wMinZ, wMaxZ, false, 'balcony_rail');
          balconies.push({ minX: wMinX, maxX: wMaxX, minZ: wMinZ, maxZ: wMaxZ, y: yBase, west: true, axis: 'x', south: balconyFrontSouth });
        }

        addLootSpawn(x + bHalfW * 0.45, yBase + 0.03, (bMinZ + bMaxZ) * 0.5, f >= 2 ? 'sniper' : 'rifle', true);
      }

      // Mobiliario interior estilo Valle de Cocora / Salento (mesas macizas, sillas rústicas, alacenas con vajilla,
      // mostradores, bancas, camas con ruana, tapetes tejidos, cuadros, canastos cafeteros y lámparas cálidas)
      // con validación estricta de paso libre en puertas, pasillos (>= 1.65 m) y escaleras.
      const inMinX = x - w * 0.5 + 0.34;
      const inMaxX = x + w * 0.5 - 0.34;
      const inMinZ = z - d * 0.5 + 0.34;
      const inMaxZ = z + d * 0.5 - 0.34;
      /** @type {Array<{ minX: number, maxX: number, minZ: number, maxZ: number }>} */
      const placedFloorBoxes = [];

      const overlaps2D = (ax0, ax1, az0, az1, bx0, bx1, bz0, bz1, pad = 0) =>
        ax0 < bx1 + pad && ax1 > bx0 - pad && az0 < bz1 + pad && az1 > bz0 - pad;

      const canPlaceInteriorBox = (bx0, bx1, bz0, bz1, padFurniture = 0.22) => {
        if (bx0 < inMinX || bx1 > inMaxX || bz0 < inMinZ || bz1 > inMaxZ) return false;
        // Zona despejada frente a puertas de planta baja y puertas de balcón (1.95 m de fondo x 2.30 m de ancho)
        if (southHasDoor && overlaps2D(bx0, bx1, bz0, bz1, x - 1.18, x + 1.18, z + d * 0.5 - 2.05, z + d * 0.5 + 0.2)) {
          return false;
        }
        if (northHasDoor && overlaps2D(bx0, bx1, bz0, bz1, x - 1.18, x + 1.18, z - d * 0.5 - 0.2, z - d * 0.5 + 2.05)) {
          return false;
        }
        if (westHasDoor && overlaps2D(bx0, bx1, bz0, bz1, x - w * 0.5 - 0.2, x - w * 0.5 + 2.05, z - 1.18, z + 1.18)) {
          return false;
        }
        if (eastHasDoor && overlaps2D(bx0, bx1, bz0, bz1, x + w * 0.5 - 2.05, x + w * 0.5 + 0.2, z - 1.18, z + 1.18)) {
          return false;
        }
        // Hueco completo de escaleras que salen o llegan a este piso + descansos amplios (2.15 m)
        for (const st of stairs) {
          if (st.level !== f && st.level !== f - 1) continue;
          if (
            overlaps2D(
              bx0,
              bx1,
              bz0,
              bz1,
              st.hole.minX - 0.45,
              st.hole.maxX + 0.45,
              st.hole.minZ - 2.05,
              st.hole.maxZ + 2.05
            )
          ) {
            return false;
          }
        }
        for (const prev of placedFloorBoxes) {
          if (overlaps2D(bx0, bx1, bz0, bz1, prev.minX, prev.maxX, prev.minZ, prev.maxZ, padFurniture)) {
            return false;
          }
        }
        return true;
      };

      const registerPiece = (list, px, pz, hx, hz, height, rotY, walkableTop = true, pad = 0.22) => {
        const bx0 = px - hx;
        const bx1 = px + hx;
        const bz0 = pz - hz;
        const bz1 = pz + hz;
        if (!canPlaceInteriorBox(bx0, bx1, bz0, bz1, pad)) return false;
        colliders.addBox(bx0, bx1, yBase, yBase + height, bz0, bz1, walkableTop, 'furniture');
        placedFloorBoxes.push({ minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1 });
        list.push({ x: px, y: yBase, z: pz, rotY, scale: 1.0 });
        return true;
      };

      if (kind === 'school') {
        // Escuela Rural: tablero verde al frente + filas de pupitres con pasillo central amplio + aula/biblioteca P2
        if (f === 0) {
          registerPiece(interiorItems.schoolChalkboards, x - 1.2, z - d * 0.5 + 0.82, 0.92, 0.34, 1.85, 0, false);
          for (const rowZ of [z - 1.25, z + 1.05]) {
            registerPiece(interiorItems.schoolDesks, x - 2.45, rowZ, 0.62, 0.44, 0.78, 0, true, 0.24);
            registerPiece(interiorItems.schoolDesks, x + 0.15, rowZ, 0.62, 0.44, 0.78, 0, true, 0.24);
          }
          registerPiece(interiorItems.shopShelves, x - w * 0.5 + 0.68, z + d * 0.24, 0.34, 0.78, 1.85, Math.PI * 0.5, false);
          interiorItems.paintings.push({ x: x - w * 0.5 + 0.18, y: yBase + 1.76, z: z - d * 0.2, rotY: Math.PI * 0.5, scale: 1.0 });
          interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: true });
          addLootSpawn(x - 2.45, yBase + 0.79, z - 1.25, lootHint || 'smg', true);
          addLootSpawn(x + 0.15, yBase + 0.03, z + 1.8, 'medkit', true);
        } else {
          interiorItems.rugs.push({ x: x - 1.2, y: yBase, z, rotY: 0, scale: 1.0 });
          registerPiece(interiorItems.schoolChalkboards, x - 1.2, z - d * 0.5 + 0.82, 0.92, 0.34, 1.85, 0, false);
          registerPiece(interiorItems.schoolDesks, x - 2.35, z - 0.6, 0.62, 0.44, 0.78, 0, true);
          registerPiece(interiorItems.schoolDesks, x - 2.35, z + 1.4, 0.62, 0.44, 0.78, 0, true);
          registerPiece(interiorItems.shopShelves, x - w * 0.5 + 0.68, z + 0.4, 0.34, 0.78, 1.85, Math.PI * 0.5, false);
          interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: false });
          addLootSpawn(x - 1.0, yBase + 0.03, z + 0.9, lootHint || 'rifle', true);
          addLootSpawn(x - 2.35, yBase + 0.79, z - 0.6, 'ammo', true);
        }
      } else if (kind === 'restaurant' || kind === 'cafe') {
        // Restaurante / Fonda Paisa / Café del Cocora: barra cafetera + mesas con vajilla + sofá colonial en salón
        if (f === 0) {
          interiorItems.rugs.push({ x: x - 1.4, y: yBase, z: z - 0.4, rotY: 0, scale: 1.05 });
          registerPiece(interiorItems.cafeBars, x - w * 0.5 + 0.85, z + d * 0.22, 0.44, 1.08, 1.08, Math.PI * 0.5, true);
          const rt1 = registerPiece(interiorItems.restaurantTables, x - 1.95, z - 1.45, 0.76, 0.50, 0.82, 0, true);
          if (rt1) {
            registerPiece(interiorItems.chairs, x - 2.95, z - 1.45, 0.24, 0.24, 0.50, Math.PI * 0.5, true, 0.06);
            registerPiece(interiorItems.chairs, x - 0.95, z - 1.45, 0.24, 0.24, 0.50, -Math.PI * 0.5, true, 0.06);
          }
          if (kind === 'cafe') {
            registerPiece(interiorItems.colonialSofas, x + 0.45, z - d * 0.5 + 1.05, 0.95, 0.46, 0.82, 0, true);
          } else {
            registerPiece(interiorItems.restaurantTables, x + 0.35, z - 1.45, 0.76, 0.50, 0.82, 0, true);
          }
          registerPiece(interiorItems.baskets, x - w * 0.5 + 0.78, z - d * 0.5 + 0.92, 0.36, 0.32, 0.52, 0.3, true);
          interiorItems.paintings.push({ x: x - w * 0.5 + 0.18, y: yBase + 1.74, z: z - d * 0.22, rotY: Math.PI * 0.5, scale: 1.0 });
          interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: true });
          addLootSpawn(x - 1.95, rt1 ? yBase + 0.83 : yBase + 0.03, z - 1.45, lootHint || 'shotgun', true);
          addLootSpawn(x + 0.6, yBase + 0.03, z + 0.9, 'medkit', true);
        } else {
          interiorItems.rugs.push({ x: x - 1.0, y: yBase, z: z - 0.2, rotY: 0, scale: 1.0 });
          registerPiece(interiorItems.restaurantTables, x - 1.85, z - 0.85, 0.76, 0.50, 0.82, 0, true);
          registerPiece(interiorItems.colonialSofas, x - w * 0.5 + 0.95, z + 1.35, 0.46, 0.95, 0.82, Math.PI * 0.5, true);
          interiorItems.paintings.push({ x: x - w * 0.5 + 0.18, y: yBase + 1.70, z: z - 1.2, rotY: Math.PI * 0.5, scale: 1.0 });
          interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: false });
          addLootSpawn(x - 1.0, yBase + 0.03, z + 0.9, lootHint || 'rifle', true);
          addLootSpawn(x - 1.85, yBase + 0.83, z - 0.85, 'ammo', true);
        }
      } else if (kind === 'shop') {
        // Tienda / Abarrotes Salento: estanterías con sacos/frascos + mostrador + canastos
        if (f === 0) {
          registerPiece(interiorItems.cafeBars, x - 1.85, z - 1.2, 1.08, 0.44, 1.08, 0, true);
          registerPiece(interiorItems.shopShelves, x - w * 0.5 + 0.68, z + d * 0.20, 0.34, 0.78, 1.85, Math.PI * 0.5, false);
          registerPiece(interiorItems.shopShelves, x - w * 0.5 + 0.68, z - d * 0.20, 0.34, 0.78, 1.85, Math.PI * 0.5, false);
          registerPiece(interiorItems.baskets, x + 1.2, z - d * 0.5 + 0.95, 0.36, 0.32, 0.52, 0.5, true);
          interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: true });
          addLootSpawn(x - 1.85, yBase + 1.09, z - 1.2, lootHint || 'shotgun', true);
          addLootSpawn(x + 0.9, yBase + 0.03, z + 0.9, 'ammo', true);
        } else {
          interiorItems.rugs.push({ x: x - 1.0, y: yBase, z: z + 0.2, rotY: 0, scale: 0.95 });
          registerPiece(interiorItems.beds, x - 1.9, z - d * 0.5 + 1.52, 0.68, 1.01, 0.62, 0, true);
          registerPiece(interiorItems.colonialSofas, x - w * 0.5 + 0.95, z + 1.4, 0.46, 0.95, 0.82, Math.PI * 0.5, true);
          interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: false });
          addLootSpawn(x, yBase + 0.03, z + 0.9, lootHint || 'smg', true);
        }
      } else if (kind === 'church') {
        // Iglesia Nuestra Señora del Carmen: nave central despejada + bancas laterales + altar + coro en piso 2
        if (f === 0) {
          interiorItems.rugs.push({ x, y: yBase, z: z - 0.4, rotY: Math.PI * 0.5, scale: 1.25 });
          for (const rowZ of [z - 1.6, z + 0.6, z + 2.8]) {
            registerPiece(interiorItems.benches, x - 2.55, rowZ, 0.96, 0.28, 0.54, 0, true, 0.25);
            registerPiece(interiorItems.benches, x + 2.55, rowZ, 0.96, 0.28, 0.54, 0, true, 0.25);
          }
          // Altar mayor sólido en cabecera Norte
          const altarZ = z - d * 0.5 + 1.55;
          if (canPlaceInteriorBox(x - 1.15, x + 1.15, altarZ - 0.5, altarZ + 0.5, 0.2)) {
            colliders.addBox(x - 1.15, x + 1.15, yBase, yBase + 1.08, altarZ - 0.5, altarZ + 0.5, true, 'furniture');
            placedFloorBoxes.push({ minX: x - 1.15, maxX: x + 1.15, minZ: altarZ - 0.5, maxZ: altarZ + 0.5 });
          }
          registerPiece(interiorItems.cabinets, x - w * 0.5 + 0.68, z - 3.6, 0.34, 0.74, 1.9, Math.PI * 0.5, false);
          interiorItems.paintings.push({ x: x - w * 0.5 + 0.18, y: yBase + 1.82, z: z - 1.2, rotY: Math.PI * 0.5, scale: 1.05 });
          interiorItems.paintings.push({ x: x - w * 0.5 + 0.18, y: yBase + 1.82, z: z + 2.0, rotY: Math.PI * 0.5, scale: 1.05 });
          interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z: z - 1.8, isBright: true });
          interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z: z + 2.2, isBright: false });
          addLootSpawn(x, yBase + 1.09, altarZ, lootHint || 'sniper', true);
          addLootSpawn(x - 1.2, yBase + 0.03, z + 1.2, 'medkit', true);
        } else {
          interiorItems.rugs.push({ x: x - 1.5, y: yBase, z: z + 0.4, rotY: 0, scale: 1.0 });
          registerPiece(interiorItems.benches, x - 1.8, z - 1.4, 0.96, 0.28, 0.54, 0, true);
          registerPiece(interiorItems.benches, x - 1.8, z + 1.6, 0.96, 0.28, 0.54, Math.PI, true);
          registerPiece(interiorItems.cabinets, x - w * 0.5 + 0.68, z, 0.34, 0.74, 1.9, Math.PI * 0.5, false);
          interiorItems.paintings.push({ x: x - w * 0.5 + 0.18, y: yBase + 1.72, z: z - 2.0, rotY: Math.PI * 0.5, scale: 1.0 });
          interiorItems.lamps.push({ x: x - 1.2, y: yBase + floorH - 0.22, z, isBright: false });
          addLootSpawn(x - 1.5, yBase + 0.03, z + 0.2, 'sniper', true);
          addLootSpawn(x - 2.4, yBase + 0.03, z - 2.4, 'ammo', true);
        }
      } else if (kind === 'mirador') {
        // Kiosco Mirador del Cocora: mesa rústica, sillas, banca panorámica y canasto cafetero
        interiorItems.rugs.push({ x, y: yBase, z, rotY: 0, scale: 0.95 });
        const hasMiradorTable = registerPiece(interiorItems.tables, x - 1.35, z - 0.85, 0.74, 0.47, 0.80, 0, true);
        if (hasMiradorTable) {
          registerPiece(interiorItems.chairs, x - 2.35, z - 0.85, 0.24, 0.24, 0.50, Math.PI * 0.5, true, 0.06);
          registerPiece(interiorItems.chairs, x - 0.35, z - 0.85, 0.24, 0.24, 0.50, -Math.PI * 0.5, true, 0.06);
        }
        registerPiece(interiorItems.benches, x + 1.85, z + 1.55, 0.96, 0.28, 0.54, Math.PI, true);
        registerPiece(interiorItems.baskets, x - 2.6, z + 2.1, 0.36, 0.32, 0.52, 0.4, true);
        interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: true });
        addLootSpawn(x - 1.35, yBase + 0.81, z - 0.85, lootHint || 'sniper', true);
        addLootSpawn(x + 1.2, yBase + 0.03, z - 1.1, 'ammo', true);
      } else if (f === 0) {
        // Planta Baja (1, 2 y 3 pisos): Sala-comedor cafetera, alacena con vajilla, mostrador/alcoba según tipología
        const tableX = x - Math.min(2.15, w * 0.21);
        const tableZ = z - Math.min(1.15, d * 0.12);
        const tableTopY = floorY + 0.80;
        interiorItems.rugs.push({ x: tableX, y: floorY, z: tableZ, rotY: 0, scale: 1.0 });

        const placedTable = registerPiece(interiorItems.tables, tableX, tableZ, 0.74, 0.47, 0.80, 0, true);
        if (placedTable) {
          registerPiece(interiorItems.chairs, tableX - 1.02, tableZ, 0.24, 0.24, 0.50, Math.PI * 0.5, true, 0.05);
          registerPiece(interiorItems.chairs, tableX + 1.02, tableZ, 0.24, 0.24, 0.50, -Math.PI * 0.5, true, 0.05);
          registerPiece(interiorItems.chairs, tableX, tableZ - 0.76, 0.24, 0.24, 0.50, 0, true, 0.05);
        }

        // Alacena cafetera con vajilla y frascos adosada al muro Oeste interior
        const cabX = x - w * 0.5 + 0.66;
        const cabZ = z + d * 0.23;
        registerPiece(interiorItems.cabinets, cabX, cabZ, 0.33, 0.74, 1.90, Math.PI * 0.5, false);

        if (floors === 1) {
          // En casas de 1 piso: rincón de alcoba tradicional en el costado Este (sin escalera) + canasto cafetero
          const bedX = x + w * 0.5 - 1.12;
          const bedZ = z - d * 0.5 + 1.52;
          registerPiece(interiorItems.beds, bedX, bedZ, 0.68, 1.01, 0.62, 0, true);
          registerPiece(interiorItems.benches, x + w * 0.5 - 0.72, z + d * 0.22, 0.28, 0.96, 0.54, -Math.PI * 0.5, true);
          registerPiece(interiorItems.baskets, x - w * 0.5 + 0.78, z - d * 0.5 + 0.88, 0.36, 0.32, 0.52, 0.5, true);
          interiorItems.paintings.push({ x: x + w * 0.5 - 0.18, y: floorY + 1.74, z: z + 0.2, rotY: -Math.PI * 0.5, scale: 1.0 });
        } else {
          // En casonas comerciales, fincas y Gran Hotel de 2-3 pisos: sofá colonial o mostrador cafetero + canasto
          if (kind === 'hotel') {
            registerPiece(interiorItems.cafeBars, x - Math.min(2.35, w * 0.22), z + d * 0.5 - 1.55, 1.08, 0.44, 1.08, Math.PI, true);
            registerPiece(interiorItems.colonialSofas, x + 0.65, z - d * 0.5 + 1.15, 0.95, 0.46, 0.82, 0, true);
          } else {
            const counterX = x - Math.min(2.35, w * 0.22);
            const counterZ = z + d * 0.5 - 1.55;
            if (!registerPiece(interiorItems.colonialSofas, counterX, counterZ, 0.95, 0.46, 0.82, Math.PI, true)) {
              registerPiece(interiorItems.counters, x - w * 0.5 + 0.72, z - d * 0.24, 0.34, 1.04, 1.02, Math.PI * 0.5, true);
            }
          }
          registerPiece(interiorItems.baskets, x - w * 0.5 + 0.78, z + d * 0.5 - 0.92, 0.36, 0.32, 0.52, 0.35, true);
        }

        // Cuadros del Valle de Cocora en muros interiores y lámpara colgante cálida
        interiorItems.paintings.push({ x: x - w * 0.5 + 0.18, y: floorY + 1.74, z: z - d * 0.22, rotY: Math.PI * 0.5, scale: 1.0 });
        if (!northHasDoor) {
          interiorItems.paintings.push({ x: x - 1.55, y: floorY + 1.74, z: z - d * 0.5 + 0.18, rotY: 0, scale: 0.95 });
        }
        interiorItems.lamps.push({ x, y: floorY + floorH - 0.22, z, isBright: buildings.length < 8 });

        addLootSpawn(placedTable ? tableX : x - 1.1, placedTable ? tableTopY : floorY + 0.03, placedTable ? tableZ : z - 0.8, lootHint, true);
        addLootSpawn(x + 0.85, floorY + 0.03, z + 0.95, null, true);
      } else if (floors === 3 && f === 1) {
        // Segundo piso de edificios de 3 niveles (Gran Hotel / Alcaldía / Puesto Norte): salón social central despejado
        interiorItems.rugs.push({ x, y: yBase, z: z - 0.2, rotY: Math.PI * 0.5, scale: 1.05 });
        const salonTable = registerPiece(interiorItems.tables, x, z - 0.55, 0.74, 0.47, 0.80, 0, true);
        if (salonTable) {
          registerPiece(interiorItems.chairs, x - 1.0, z - 0.55, 0.24, 0.24, 0.50, Math.PI * 0.5, true, 0.05);
          registerPiece(interiorItems.chairs, x + 1.0, z - 0.55, 0.24, 0.24, 0.50, -Math.PI * 0.5, true, 0.05);
        }
        registerPiece(interiorItems.benches, x, z + d * 0.5 - 1.15, 0.96, 0.28, 0.54, Math.PI, true);
        if (!northHasDoor) {
          interiorItems.paintings.push({ x, y: yBase + 1.72, z: z - d * 0.5 + 0.18, rotY: 0, scale: 1.05 });
        }
        interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: false });

        addLootSpawn(x, salonTable ? yBase + 0.81 : yBase + 0.03, z - 0.55, lootHint || 'rifle', true);
        addLootSpawn(x - 0.9, yBase + 0.03, z + 1.2, 'ammo', true);
      } else {
        // Pisos superiores de habitación cafetera (2do piso de casonas/fincas y 3er piso del Hotel):
        // se ubica automáticamente en el costado libre de escaleras dejando paso limpio al balcón
        const preferWest = f % 2 === 1 && totalClimbLevels === 1;
        const bedCandX = preferWest ? x - w * 0.5 + 1.25 : x;
        const bedZ = z - d * 0.5 + 1.52;
        if (!registerPiece(interiorItems.beds, bedCandX, bedZ, 0.68, 1.01, 0.62, 0, true)) {
          registerPiece(interiorItems.beds, x + 0.15, bedZ, 0.68, 1.01, 0.62, 0, true);
        }
        interiorItems.rugs.push({ x: preferWest ? bedCandX + 1.05 : x, y: yBase, z: z + 0.25, rotY: 0, scale: 0.92 });
        registerPiece(interiorItems.cabinets, x - w * 0.5 + 0.66, z + 0.95, 0.33, 0.74, 1.90, Math.PI * 0.5, false);
        registerPiece(interiorItems.chairs, x - 1.25, z + 1.35, 0.24, 0.24, 0.50, 0.45, true);
        registerPiece(interiorItems.baskets, x - w * 0.5 + 0.76, z - d * 0.5 + 0.88, 0.36, 0.32, 0.52, 0.2, true);

        if (!northHasDoor) {
          interiorItems.paintings.push({ x: x + 0.6, y: yBase + 1.68, z: z - d * 0.5 + 0.18, rotY: 0, scale: 1.0 });
        }
        interiorItems.paintings.push({ x: x - w * 0.5 + 0.18, y: yBase + 1.68, z: z - 0.6, rotY: Math.PI * 0.5, scale: 0.95 });
        interiorItems.lamps.push({ x, y: yBase + floorH - 0.22, z, isBright: false });

        const upperTier = f === 2 ? 'sniper' : lootHint || 'rifle';
        addLootSpawn(x, yBase + 0.03, z + 0.95, upperTier, true);
        addLootSpawn(x - 0.95, yBase + 0.03, z + 1.55, f === 2 ? 'medkit' : 'ammo', true);
      }
    }

    const topWallY = floorY + floors * floorH;
    if (hasAzotea) {
      // Azotea táctica explorable con parapetos bajos de cobertura (1.02m) y aberturas para disparar
      const pH = 1.02;
      colliders.addBox(x - w * 0.5, x - 1.1, topWallY, topWallY + pH, z + d * 0.5 - 0.2, z + d * 0.5 + 0.1, false, 'parapet');
      colliders.addBox(x + 1.1, x + w * 0.5, topWallY, topWallY + pH, z + d * 0.5 - 0.2, z + d * 0.5 + 0.1, false, 'parapet');
      colliders.addBox(x - w * 0.5, x - 1.1, topWallY, topWallY + pH, z - d * 0.5 - 0.1, z - d * 0.5 + 0.2, false, 'parapet');
      colliders.addBox(x + 1.1, x + w * 0.5, topWallY, topWallY + pH, z - d * 0.5 - 0.1, z - d * 0.5 + 0.2, false, 'parapet');
      colliders.addBox(x - w * 0.5 - 0.1, x - w * 0.5 + 0.2, topWallY, topWallY + pH, z - d * 0.5, z + d * 0.5, false, 'parapet');
      colliders.addBox(x + w * 0.5 - 0.2, x + w * 0.5 + 0.1, topWallY, topWallY + pH, z - d * 0.5, z + d * 0.5, false, 'parapet');

      addLootSpawn(x, topWallY + 0.03, z - 1.2, 'sniper', true);
      addLootSpawn(x - 1.5, topWallY + 0.03, z + 1.5, 'medkit', true);
    } else {
      // Techo tradicional inclinado a dos aguas con aleros
      colliders.addBox(x - w * 0.5 - 0.7, x + w * 0.5 + 0.7, topWallY, topWallY + 1.45, z - d * 0.5 - 0.7, z + d * 0.5 + 0.7, true, 'roof');
    }

    buildings.push({
      x,
      z,
      w,
      d,
      floors,
      hasAzotea,
      floorY,
      minGroundY,
      wallH: floorH * floors,
      floorH,
      doorH,
      wallColor,
      zocaloColor,
      doorSide,
      hasBalcony,
      hasTower,
      kind,
      label,
      furniture:
        kind === 'church' || kind === 'mirador'
          ? null
          : { tableX: x - 1.2, tableZ: z - 0.8, crateX: x - w * 0.5 + 0.9, crateZ: z - d * 0.5 + 0.9 },
      typology,
      westBalcony,
      westGroundDoor,
      frontPorch,
      windowStyle: winStyles.primary,
      doorStyle: doorStyles.ground,
      balconyDoorStyle: doorStyles.balcony,
      walkableSlabs,
      porchSteps,
      stairs,
      balconies
    });
  }

  yield;
  // --- PUEBLO CENTRAL AMPLIADO DE SALENTO (13 Edificios 100 % accesibles e identificados por rol) ---
  // Gran Hotel / Alcaldía Colonial de 3 Pisos frente a la plaza
  addMultilevelBuilding({ x: salento.x, z: salento.z - 25, w: 14.5, d: 11.5, floors: 3, wallColor: '#f8f5ee', zocaloColor: '#dc2626', doorSide: 'both', hasBalcony: true, kind: 'hotel', label: 'GRAN HOTEL', lootHint: 'rifle' });
  // Iglesia Nuestra Señora del Carmen (2 Niveles + Torre Campanario, acceso doble norte/sur)
  addMultilevelBuilding({ x: salento.x + 25, z: salento.z, w: 13.0, d: 15.0, floors: 2, wallColor: '#f8f5ee', zocaloColor: '#eab308', doorSide: 'both', hasBalcony: true, hasTower: true, kind: 'church', label: 'IGLESIA', lootHint: 'sniper' });
  // Fonda / Restaurante, Escuela Rural, Café del Cocora y Tienda alrededor de la plaza (acceso frontal y posterior)
  addMultilevelBuilding({ x: salento.x, z: salento.z + 25, w: 13.5, d: 11.0, floors: 2, wallColor: '#f8f5ee', zocaloColor: '#2563eb', doorSide: 'both', hasBalcony: true, kind: 'restaurant', label: 'RESTAURANTE', lootHint: 'shotgun' });
  addMultilevelBuilding({ x: salento.x - 19, z: salento.z - 23, w: 12.0, d: 10.5, floors: 2, wallColor: '#fefce8', zocaloColor: '#16a34a', doorSide: 'both', hasBalcony: true, kind: 'school', label: 'ESCUELA RURAL', lootHint: 'smg' });
  addMultilevelBuilding({ x: salento.x + 19, z: salento.z - 23, w: 12.0, d: 10.5, floors: 2, wallColor: '#f8f5ee', zocaloColor: '#9333ea', doorSide: 'both', hasBalcony: true, kind: 'cafe', label: 'CAFE COCORA', lootHint: 'pistol' });
  addMultilevelBuilding({ x: salento.x - 19, z: salento.z + 23, w: 12.0, d: 10.5, floors: 2, wallColor: '#f8f5ee', zocaloColor: '#f59e0b', doorSide: 'both', hasBalcony: true, kind: 'shop', label: 'TIENDA', lootHint: 'shotgun' });
  // Casas Coloniales y locales en las calles exteriores de Salento
  addMultilevelBuilding({ x: salento.x + 19, z: salento.z + 23, w: 10.5, d: 9.5, floors: 1, wallColor: '#f8f5ee', zocaloColor: '#dc2626', doorSide: 'north', hasBalcony: false, kind: 'cafe', label: 'FONDA PAISA', lootHint: 'smg' });
  addMultilevelBuilding({ x: salento.x - 25, z: salento.z, w: 11.5, d: 10.5, floors: 2, hasAzotea: true, wallColor: '#f1f5f9', zocaloColor: '#0284c7', doorSide: 'both', hasBalcony: true, kind: 'restaurant', label: 'RESTAURANTE', lootHint: 'rifle' });
  addMultilevelBuilding({ x: salento.x - 38, z: salento.z - 18, w: 10.0, d: 9.0, floors: 1, wallColor: '#fefce8', zocaloColor: '#16a34a', doorSide: 'south', hasBalcony: false, kind: 'house', label: 'CASA' });
  addMultilevelBuilding({ x: salento.x - 38, z: salento.z + 18, w: 10.0, d: 9.0, floors: 1, wallColor: '#f8f5ee', zocaloColor: '#ea580c', doorSide: 'north', hasBalcony: false, kind: 'shop', label: 'TIENDA' });
  addMultilevelBuilding({ x: salento.x + 42, z: salento.z - 18, w: 10.5, d: 9.2, floors: 1, wallColor: '#f8f5ee', zocaloColor: '#2563eb', doorSide: 'south', hasBalcony: false, kind: 'house', label: 'CASA' });
  addMultilevelBuilding({ x: salento.x + 42, z: salento.z + 18, w: 10.5, d: 9.2, floors: 1, wallColor: '#fefce8', zocaloColor: '#dc2626', doorSide: 'north', hasBalcony: false, kind: 'house', label: 'CASA' });
  addMultilevelBuilding({ x: salento.x, z: salento.z - 46, w: 12.0, d: 10.2, floors: 2, wallColor: '#f8f5ee', zocaloColor: '#059669', doorSide: 'both', hasBalcony: true, kind: 'house', label: 'POSADA', typology: 'esquinera_balcon_L', lootHint: 'smg' });
  // Nuevas casas tradicionales estilo Salento / Cocora (porche con columnas, altillo de dos aguas y fonda esquinera)
  addMultilevelBuilding({ x: salento.x - 22, z: salento.z + 45, w: 11.4, d: 9.8, floors: 2, wallColor: '#fefce8', zocaloColor: '#dc2626', doorSide: 'north', hasBalcony: true, kind: 'house', label: 'CASA BALCON', typology: 'esquinera_balcon_L', lootHint: 'rifle' });
  addMultilevelBuilding({ x: salento.x + 22, z: salento.z + 45, w: 11.0, d: 9.6, floors: 1, wallColor: '#f8f5ee', zocaloColor: '#16a34a', doorSide: 'north', hasBalcony: false, kind: 'house', label: 'CASA PORCHE', typology: 'porche_zocalo_alto', lootHint: 'shotgun' });

  yield;
  // --- FINCAS CAFETERAS MULTINIVEL + BENEFICIADEROS ---
  addMultilevelBuilding({ x: fincaOcaso.x, z: fincaOcaso.z, w: 13.5, d: 11.0, floors: 2, wallColor: '#fefce8', zocaloColor: '#dc2626', doorSide: 'both', hasBalcony: true, kind: 'finca', label: 'FINCA OCASO', lootHint: 'rifle' });
  addMultilevelBuilding({ x: fincaOcaso.x + 19, z: fincaOcaso.z - 6, w: 10.0, d: 8.8, floors: 1, wallColor: '#f8f5ee', zocaloColor: '#92400e', doorSide: 'south', hasBalcony: false, kind: 'shop', label: 'BENEFICIADERO', lootHint: 'shotgun' });

  addMultilevelBuilding({ x: fincaPalma.x, z: fincaPalma.z, w: 13.5, d: 11.0, floors: 2, wallColor: '#fefce8', zocaloColor: '#16a34a', doorSide: 'both', hasBalcony: true, kind: 'finca', label: 'FINCA PALMA', lootHint: 'shotgun' });
  addMultilevelBuilding({ x: fincaPalma.x - 19, z: fincaPalma.z + 6, w: 10.2, d: 9.0, floors: 1, wallColor: '#f8f5ee', zocaloColor: '#2563eb', doorSide: 'north', hasBalcony: false, kind: 'house', label: 'CASA FINCA', lootHint: 'smg' });

  yield;
  // --- BODEGA DEL RÍO (2 Niveles + Azotea transitable con cobertura) ---
  addMultilevelBuilding({ x: bodegaRio.x, z: bodegaRio.z, w: 14.5, d: 11.5, floors: 2, hasAzotea: true, wallColor: '#e2e8f0', zocaloColor: '#475569', doorSide: 'both', hasBalcony: false, kind: 'warehouse', label: 'BODEGA RIO', lootHint: 'shotgun' });
  addMultilevelBuilding({ x: bodegaRio.x - 18, z: bodegaRio.z - 10, w: 9.8, d: 8.6, floors: 1, wallColor: '#d6b38c', zocaloColor: '#784b26', doorSide: 'south', hasBalcony: false, kind: 'shop', label: 'DESPACHO', lootHint: 'pistol' });

  yield;
  // --- PUESTOS DE AVANZADA DE 2 Y 3 NIVELES CON AZOTEA (acceso norte y sur) ---
  addMultilevelBuilding({ x: puestoNorte.x, z: puestoNorte.z, w: 12.2, d: 11.0, floors: 3, hasAzotea: true, wallColor: '#cbd5e1', zocaloColor: '#334155', doorSide: 'both', hasBalcony: true, kind: 'outpost', label: 'PUESTO NORTE', lootHint: 'sniper' });
  addMultilevelBuilding({ x: puestoSur.x, z: puestoSur.z, w: 12.5, d: 11.0, floors: 2, hasAzotea: true, wallColor: '#cbd5e1', zocaloColor: '#475569', doorSide: 'both', hasBalcony: true, kind: 'outpost', label: 'FORTIN SUR', lootHint: 'rifle' });

  yield;
  // --- CASERÍO LA QUEBRADA (Este del mapa) ---
  addMultilevelBuilding({ x: caserioEste.x, z: caserioEste.z, w: 12.2, d: 10.5, floors: 2, wallColor: '#fefce8', zocaloColor: '#ea580c', doorSide: 'both', hasBalcony: true, kind: 'school', label: 'ESCUELA', lootHint: 'rifle' });
  addMultilevelBuilding({ x: caserioEste.x - 16, z: caserioEste.z - 15, w: 9.8, d: 8.8, floors: 1, wallColor: '#f8f5ee', zocaloColor: '#16a34a', doorSide: 'south', hasBalcony: false, kind: 'shop', label: 'TIENDA', lootHint: 'smg' });
  addMultilevelBuilding({ x: caserioEste.x + 15, z: caserioEste.z + 15, w: 9.8, d: 8.8, floors: 1, wallColor: '#f8f5ee', zocaloColor: '#2563eb', doorSide: 'north', hasBalcony: false, kind: 'restaurant', label: 'FONDA', typology: 'fonda_esquina', lootHint: 'pistol' });
  addMultilevelBuilding({ x: caserioEste.x + 16, z: caserioEste.z - 15, w: 10.4, d: 9.2, floors: 1, wallColor: '#fefce8', zocaloColor: '#d97706', doorSide: 'south', hasBalcony: false, kind: 'house', label: 'CASA ALTILLO', typology: 'altillo_dos_aguas', lootHint: 'medkit' });

  yield;
  // --- CAMPAMENTO MADERERO + MIRADOR ---
  addMultilevelBuilding({ x: lumberCamp.x, z: lumberCamp.z, w: 12.5, d: 10.5, floors: 2, wallColor: '#d6b38c', zocaloColor: '#784b26', doorSide: 'both', hasBalcony: true, kind: 'lumber', lootHint: 'shotgun' });
  for (const [ox, oz, rot] of [[-15, 9, 0.2], [15, -8, -0.4], [-11, -14, 0.9]]) {
    const lx = lumberCamp.x + ox;
    const lz = lumberCamp.z + oz;
    const ly = getTerrainHeightAt(lx, lz);
    levelRectPlatform(lx, lz, 2.8, 1.8, ly, 3.0, false, SURFACE.LUMBER_EARTH);
    const flatLy = getTerrainHeightAt(lx, lz);
    exclusion.register(lx, lz, 4.8);
    // Pila de troncos (4.1 m de largo x 3.1 m de ancho, ver foliage.js), girada con rot como se dibuja
    addOrientedBox(colliders, lx, lz, 2.05, 1.55, rot, flatLy - 0.8, flatLy + 1.55, true, 'logs');
    logPiles.push({ x: lx, y: flatLy, z: lz, rotY: rot });
    addLootSpawn(lx, flatLy + 1.56, lz, ox < 0 ? 'smg' : 'ammo', true);
  }

  addMultilevelBuilding({ x: mirador.x, z: mirador.z, w: 9.6, d: 9.6, floors: 1, wallColor: '#9c6639', zocaloColor: '#f59e0b', kind: 'mirador', lootHint: 'sniper' });

  yield;
  // ==================== 5. CASAS DESTRUIDAS Y RUINAS EN CAMPO ABIERTO ====================
  const ruinedSpecs = [
    { x: -12, z: -118, w: 10.2, d: 8.8, loot: 'shotgun' },
    { x: 124, z: -78, w: 9.8, d: 8.6, loot: 'rifle' },
    { x: -118, z: -22, w: 10.4, d: 9.0, loot: 'smg' },
    { x: -95, z: 125, w: 9.6, d: 8.4, loot: 'medkit' },
    { x: 138, z: 72, w: 10.2, d: 8.8, loot: 'shotgun' },
    { x: -15, z: 138, w: 10.0, d: 8.6, loot: 'rifle' }
  ];

  // Cada ruina es el modelo de CocoraStrikeUnity (structures/ruined_house.glb) con su colisión de cajas
  // (eraStructures.js, colocación fija); aquí se nivela la parcela, se pone el cimiento y el botín.
  ctx.fixedEraStructures = [];
  for (let ri = 0; ri < ruinedSpecs.length; ri++) {
    const rs = ruinedSpecs[ri];
    let maxH = WATER_LEVEL + 1.8;
    let minH = Infinity;
    for (let sz = rs.z - rs.d * 0.5 - 1.5; sz <= rs.z + rs.d * 0.5 + 1.5; sz += 2.0) {
      for (let sx = rs.x - rs.w * 0.5 - 1.5; sx <= rs.x + rs.w * 0.5 + 1.5; sx += 2.0) {
        const th = getTerrainHeightAt(sx, sz);
        maxH = Math.max(maxH, th);
        minH = Math.min(minH, th);
      }
    }
    levelRectPlatform(rs.x, rs.z, rs.w * 0.5 + 1.5, rs.d * 0.5 + 1.5, maxH, 4.5, false, SURFACE.RUINS_STONE);
    const floorY = maxH + 0.04;
    const minGroundY = Math.min(minH, maxH) - 1.6;
    exclusion.register(rs.x, rs.z, Math.hypot(rs.w, rs.d) * 0.65 + 2.5);

    colliders.addBox(rs.x - rs.w * 0.5 - 0.3, rs.x + rs.w * 0.5 + 0.3, minGroundY, floorY, rs.z - rs.d * 0.5 - 0.3, rs.z + rs.d * 0.5 + 0.3, true, 'ruin_floor');
    // Cuartos de vuelta distintos para que no se vean todas iguales
    ctx.fixedEraStructures.push({ key: 'ruined_house', x: rs.x, y: floorY, z: rs.z, rotY: (ri % 4) * (Math.PI / 2) });

    addLootSpawn(rs.x - 1.2, floorY + 0.03, rs.z + 0.5, rs.loot, true);
    addLootSpawn(rs.x + 1.6, floorY + 0.03, rs.z - 1.15, 'ammo', true);

    ruinedHouses.push({ x: rs.x, z: rs.z, w: rs.w, d: rs.d, floorY, minGroundY, glb: true });
  }

  // Ruinas Andinas Precolombinas niveladas sobre terraza de piedra
  {
    const rx = mountainRuins.x;
    const rz = mountainRuins.z;
    let rMaxH = WATER_LEVEL + 4;
    for (let dz = -10; dz <= 10; dz += 4) {
      for (let dx = -10; dx <= 10; dx += 4) {
        rMaxH = Math.max(rMaxH, getTerrainHeightAt(rx + dx, rz + dz));
      }
    }
    levelRectPlatform(rx, rz, 11.5, 11.5, rMaxH, 5.5, false, SURFACE.RUINS_STONE);
    const ry = rMaxH + 0.08;
    exclusion.register(rx, rz, 16);
    colliders.addBox(rx - 10.5, rx + 10.5, ry - 3.0, ry, rz - 10.5, rz + 10.5, true, 'ruins_floor');
    colliders.addBox(rx - 1.6, rx + 1.6, ry, ry + 1.15, rz - 1.1, rz + 1.1, true, 'altar');
    addLootSpawn(rx, ry + 1.16, rz, 'sniper', true);
    addLootSpawn(rx - 3.5, ry + 0.04, rz + 2.5, 'rifle', true);
    addLootSpawn(rx + 3.5, ry + 0.04, rz - 2.5, 'medkit', true);

    const pillars = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const px = rx + Math.cos(ang) * 8.2;
      const pz = rz + Math.sin(ang) * 8.2;
      const ph = i % 2 === 0 ? 4.2 : 2.3;
      colliders.addCylinder(px, pz, 0.55, ry, ry + ph, 'ruin_pillar');
      pillars.push({ x: px, y: ry, z: pz, h: ph });
    }
    ruins.push({ x: rx, y: ry, z: rz, pillars });
  }

  // ==================== 5B. MONUMENTO "COCORA" CON CÓNDOR EN LA COLINA, HELICÓPTERO ESTRELLADO Y CRÁTER ====================
  // 1. Monumento 3D "COCORA" sobre ladera prominente con sendero empedrado y Cóndor Andino posado en la letra "R"
  let cocoraPlazaH = WATER_LEVEL + 6.0;
  for (let dz = -5; dz <= 5; dz += 2.5) {
    for (let dx = -15; dx <= 15; dx += 3) {
      cocoraPlazaH = Math.max(cocoraPlazaH, getTerrainHeightAt(4 + dx, -88 + dz));
    }
  }
  levelRectPlatform(4, -88, 15.5, 5.2, cocoraPlazaH, 5.5, false, SURFACE.TOWN_COBBLESTONE);
  const cocoraMonument = {
    x: 4,
    y: Number((cocoraPlazaH + 0.04).toFixed(3)),
    z: -88,
    yaw: 0, // Mira hacia el Sur (+Z) dominando el valle, el helicóptero y Salento
    width: 26.0,
    letterHeight: 4.4
  };
  exclusion.register(cocoraMonument.x, cocoraMonument.z, 18.5);
  // Basamento escalonado de piedra transitable + colisionadores de letras monumentales C-O-C-O-R-A + cercha trasera
  colliders.addBox(cocoraMonument.x - 13.8, cocoraMonument.x + 13.8, cocoraMonument.y - 2.4, cocoraMonument.y + 0.68, cocoraMonument.z - 2.1, cocoraMonument.z + 2.1, true, 'monument_plinth');
  colliders.addBox(cocoraMonument.x - 11.6, cocoraMonument.x + 11.6, cocoraMonument.y + 0.68, cocoraMonument.y + 4.45, cocoraMonument.z - 0.88, cocoraMonument.z - 0.46, false, 'monument_truss');
  const letterCentersX = [-10.5, -6.3, -2.1, 2.1, 6.3, 10.5];
  for (let li = 0; li < letterCentersX.length; li++) {
    const lx = cocoraMonument.x + letterCentersX[li];
    const extraCondorH = li === 4 ? 2.6 : 0; // Letra "R" sostiene la escultura del Cóndor Andino
    colliders.addBox(lx - 1.55, lx + 1.55, cocoraMonument.y + 0.68, cocoraMonument.y + 0.68 + cocoraMonument.letterHeight + extraCondorH, cocoraMonument.z - 0.65, cocoraMonument.z + 0.65, true, 'monument_letter');
  }
  addLootSpawn(cocoraMonument.x, cocoraMonument.y + 0.70, cocoraMonument.z + 1.5, 'sniper', true);
  addLootSpawn(cocoraMonument.x - 5.2, cocoraMonument.y + 0.04, cocoraMonument.z + 3.4, 'medkit', true);
  addLootSpawn(cocoraMonument.x + 5.2, cocoraMonument.y + 0.04, cocoraMonument.z + 3.4, 'ammo', true);

  // 2. Helicóptero de Ataque AH-64D Apache Siniestrado en Llamas (fuselaje blindado + botalón partido + fragmentos)
  let heliGroundH = WATER_LEVEL + 2.5;
  for (let dz = -7; dz <= 7; dz += 3.5) {
    for (let dx = -10; dx <= 8; dx += 3.5) {
      heliGroundH = Math.max(heliGroundH, getTerrainHeightAt(5 + dx, -32 + dz));
    }
  }
  levelRectPlatform(5, -32, 11.5, 8.0, heliGroundH, 5.0, false, SURFACE.SCORCHED_EARTH);
  const helicopterWreck = {
    modelId: 'ah64d',
    x: 8.2,
    y: Number(heliGroundH.toFixed(3)),
    z: -33.5,
    yaw: 0.52,
    tailX: -1.4,
    tailY: Number(heliGroundH.toFixed(3)),
    tailZ: -29.2,
    tailYaw: 1.18,
    atmosphereRadius: 45.0
  };
  exclusion.register(helicopterWreck.x, helicopterWreck.z, 9.5);
  exclusion.register(helicopterWreck.tailX, helicopterWreck.tailZ, 6.5);
  // Colliders físicos suaves alineados con el AH-64D Apache (escala 2.15x): cobertura sólida en fuselaje, EFABs,
  // morro con M230/TADS, ala izquierda con Hydra/Hellfire, botalón de cola y resto de ala derecha sin atrapar al jugador
  const hSin = Math.sin(helicopterWreck.yaw);
  const hCos = Math.cos(helicopterWreck.yaw);
  const hRightX = hCos;
  const hRightZ = -hSin;
  for (const [lzOff, rad, topH] of [
    [5.10, 0.92, 1.75],
    [3.55, 1.24, 2.25],
    [1.80, 1.48, 2.75],
    [0.10, 1.56, 3.05],
    [-1.65, 1.32, 2.55]
  ]) {
    colliders.addCylinder(
      helicopterWreck.x + hSin * lzOff,
      helicopterWreck.z + hCos * lzOff,
      rad,
      helicopterWreck.y - 0.5,
      helicopterWreck.y + topH,
      'heli_hull'
    );
  }
  // Ala embrionaria izquierda (+X local) con lanzacohetes Hydra-70
  for (const [latOff, wRad, wTop] of [
    [1.85, 0.88, 1.95],
    [3.05, 0.82, 1.75]
  ]) {
    colliders.addCylinder(
      helicopterWreck.x + hRightX * latOff + hSin * 0.3,
      helicopterWreck.z + hRightZ * latOff + hCos * 0.3,
      wRad,
      helicopterWreck.y - 0.4,
      helicopterWreck.y + wTop,
      'heli_wing'
    );
  }
  // Botalón de cola partido + estabilizador vertical + fragmentos mayores en el borde del cráter
  const tSin = Math.sin(helicopterWreck.tailYaw);
  const tCos = Math.cos(helicopterWreck.tailYaw);
  for (const [tlOff, tRad, tTop] of [
    [-2.10, 0.78, 2.25],
    [-0.70, 0.72, 1.65],
    [0.75, 0.76, 1.55],
    [2.05, 0.82, 1.50]
  ]) {
    colliders.addCylinder(
      helicopterWreck.tailX + tSin * tlOff,
      helicopterWreck.tailZ + tCos * tlOff,
      tRad,
      helicopterWreck.tailY - 0.4,
      helicopterWreck.tailY + tTop,
      'heli_tail'
    );
  }
  // Fragmento de ala derecha arrancada (+4.35, +1.95) y capó de turbina (-3.55, -2.65) como cobertura baja
  colliders.addCylinder(
    helicopterWreck.x + 4.35,
    helicopterWreck.z + 1.95,
    1.15,
    helicopterWreck.y - 0.3,
    helicopterWreck.y + 1.15,
    'heli_debris'
  );
  colliders.addCylinder(
    helicopterWreck.x - 3.55,
    helicopterWreck.z - 2.65,
    0.95,
    helicopterWreck.y - 0.3,
    helicopterWreck.y + 0.95,
    'heli_debris'
  );
  addLootSpawn(helicopterWreck.x + 0.6, helicopterWreck.y + 0.05, helicopterWreck.z + 2.4, 'rifle', true);
  addLootSpawn(helicopterWreck.x - 2.4, helicopterWreck.y + 0.05, helicopterWreck.z - 2.2, 'medkit', true);
  addLootSpawn(helicopterWreck.tailX + 1.2, helicopterWreck.tailY + 0.05, helicopterWreck.tailZ + 1.5, 'ammo', true);

  // 3. Cráter Profundo de Explosión frente al pueblo de Salento (trinchera natural con borde quemado y rocas)
  const craterX = 2.0;
  const craterZ = 2.0;
  const craterBaseRimY = Math.max(WATER_LEVEL + 3.6, getTerrainHeightAt(craterX, craterZ));
  const craterOuterR = 11.2;
  const craterInnerR = 7.4;
  const craterDepth = 2.65;
  {
    const vx0 = Math.max(0, Math.floor((craterX - craterOuterR - 3 + WORLD_HALF) / CELL_SIZE));
    const vx1 = Math.min(GRID_SIZE, Math.ceil((craterX + craterOuterR + 3 + WORLD_HALF) / CELL_SIZE));
    const vz0 = Math.max(0, Math.floor((craterZ - craterOuterR - 3 + WORLD_HALF) / CELL_SIZE));
    const vz1 = Math.min(GRID_SIZE, Math.ceil((craterZ + craterOuterR + 3 + WORLD_HALF) / CELL_SIZE));
    for (let vz = vz0; vz <= vz1; vz++) {
      const wz = (vz - GRID_SIZE / 2) * CELL_SIZE;
      for (let vx = vx0; vx <= vx1; vx++) {
        const wx = (vx - GRID_SIZE / 2) * CELL_SIZE;
        const dc = Math.hypot(wx - craterX, wz - craterZ);
        if (dc > craterOuterR + 2.5) continue;
        const idx = vz * V + vx;
        if (dc <= craterInnerR) {
          const bowl = Math.cos((dc / craterInnerR) * Math.PI * 0.5);
          heightGrid[idx] = Math.max(WATER_LEVEL + 0.55, craterBaseRimY - bowl * craterDepth);
          surfaceGrid[idx] = SURFACE.SCORCHED_EARTH;
        } else if (dc <= craterOuterR) {
          const rimT = (dc - craterInnerR) / (craterOuterR - craterInnerR);
          const berm = Math.sin(rimT * Math.PI) * 0.92;
          heightGrid[idx] = craterBaseRimY * 0.65 + heightGrid[idx] * 0.35 + berm;
          surfaceGrid[idx] = SURFACE.SCORCHED_EARTH;
        }
      }
    }
  }
  exclusion.register(craterX, craterZ, craterOuterR + 2.0);
  const craterBottomY = getTerrainHeightAt(craterX, craterZ);
  const blastCrater = {
    x: craterX,
    y: Number(craterBottomY.toFixed(3)),
    rimY: Number(craterBaseRimY.toFixed(3)),
    z: craterZ,
    radius: craterOuterR
  };
  addLootSpawn(craterX - 0.8, craterBottomY + 0.05, craterZ + 0.6, 'shotgun', false);
  addLootSpawn(craterX + 1.2, craterBottomY + 0.05, craterZ - 0.8, 'bandage', false);

  // Edificaciones de época (GLB del repo CocoraStrike) alrededor de los POIs, con colisión de caja
  const eraStructures = placeEraStructures(ctx);
  // Casas de Salento destructibles por fragmentos (destructibleHouses.js), con puerta y ventanas Meshy
  const destructibleHouses = placeDestructibleHouses(ctx);

  // Actualizar acantilados rocosos por pendiente tras todas las nivelaciones de terrazas y cuevas
  for (let gz = 0; gz < GRID_SIZE; gz++) {
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const h00 = heightGrid[gz * V + gx];
      const h10 = heightGrid[gz * V + (gx + 1)];
      const h01 = heightGrid[(gz + 1) * V + gx];
      const slope = Math.hypot(h10 - h00, h01 - h00) / CELL_SIZE;

      if (slope > 0.68 && h00 > WATER_LEVEL + 1.0 && surfaceGrid[gz * V + gx] !== SURFACE.CAVE_ROCK) {
        surfaceGrid[gz * V + gx] = SURFACE.ROCK_CLIFF;
      }
      surfaceHeights[gz * GRID_SIZE + gx] = Math.max(1, Math.min(255, Math.round(h00)));
    }
  }


  return {
    eraStructures,
    destructibleHouses,
    evaluateBridgeHeight,
    cocoraMonument,
    helicopterWreck,
    craterX,
    craterZ,
    craterInnerR,
    blastCrater
  };
}
