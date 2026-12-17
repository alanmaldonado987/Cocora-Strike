// @ts-check
// shared/map/maleconMovingColliders.js
// Colisiones que se mueven con el reloj de atracciones del Gran Malecón (el mismo cálculo en el servidor y en el cliente):
//   - Zona Sur: carros chocones, sillas voladoras y barco del parque de diversiones, y el tablero del puente levadizo
//     cuando se levanta (cajas que siguen el ángulo desde la bisagra).
//   - Norte: cabinas de la rueda de la fortuna (Luna del Río) y caballos con su barra del Carrusel Veneciano.
//
// Las cajas de colisión no giran: cada pieza es un cilindro o una caja chica que se corre cada tick. El índice espacial
// solo sabe de celdas fijas, así que cada pieza se registra con la envolvente de todo su recorrido (meta.moving.env) y
// luego se pone en su lugar; el mapa unido la vuelve a registrar con esa envolvente (resetMovingEnvelope) y le pasa
// cómo llevarla del marco del sector al mundo (setPlacement). Rapier no las carga (son estáticas allá): las balas no
// las tocan.

import {
  SOUTH_BANDS,
  SOUTH_BRIDGE,
  SOUTH_CANALS,
  SOUTH_CITY,
  BASCULE_CYCLE,
  corridorToWorldXZ,
  sampleRoadProfileCz
} from './maleconSouthLayout.js';

const TAU = Math.PI * 2;
const ROT = -Math.PI / 4;

/** Movimiento de las atracciones del parque de la Zona Sur (lo usan la colisión y el dibujo: maleconSouthCity.js). */
export const SOUTH_PARK_MOTION = Object.freeze({
  bumperCars: 6,
  /** Carro chocón: cilindro que envuelve el carrito y su llanta de caucho */
  bumperCarRadius: 0.95,
  bumperCarTop: 1.2,
  swingSeats: 14,
  swingSpeed: 1.1,
  swingArm: 3.6,
  swingChain: 5.6,
  swingTilt: 0.55,
  shipFreq: 0.85,
  shipAmp: 0.95
});

/**
 * Tablero levantado: paso (m) de las cajas a lo largo (step) y a lo ancho (stepOff), su medio lado y el alto de la losa.
 * Las cajas van a 45° del puente (no giran): de medio lado 1 m cada 1 m a lo ancho, la pared queda de ~1.8 m de grueso
 * aun entre dos filas (más delgada, el jugador se colaba entre ellas con el tablero parado).
 */
const LEAF = Object.freeze({ step: 1.25, stepOff: 1.0, half: 1.0, slab: 0.5, hingeY: 0.3, walkableMax: 0.45 });

/**
 * Carro chocón k (0..5) en el reloj t (s): posición en el marco del sector, rumbo del cuerpo (rotation.y) y ángulo.
 * @param {number[][]} profile roadProfile del sur
 * @param {number} k
 * @param {number} t
 */
export function southBumperCarPose(profile, k, t) {
  const b = SOUTH_CITY.park.bumper;
  const ccx = (b.cx0 + b.cx1) / 2;
  const coff = (b.off0 + b.off1) / 2;
  const r = 3 + (k % 3) * 1.8;
  const w = 0.5 + (k % 2) * 0.25;
  const a = (k / SOUTH_PARK_MOTION.bumperCars) * TAU + t * w;
  const lx = Math.cos(a) * r * 1.6;
  const lz = Math.sin(a * 1.3) * r;
  const [x, z] = corridorToWorldXZ(ccx + lx, sampleRoadProfileCz(profile, ccx) + coff + lz);
  return { x, y: 0.25, z, rotY: ROT - a };
}

/**
 * Silla voladora i (0..13) en el reloj t: centro del asiento en el marco del sector.
 * @param {number[][]} profile
 * @param {number} i
 * @param {number} t
 */
export function southSwingSeatPose(profile, i, t) {
  const sw = SOUTH_CITY.park.swings;
  const M = SOUTH_PARK_MOTION;
  const [hx, hz] = corridorToWorldXZ(sw.cx, sampleRoadProfileCz(profile, sw.cx) + sw.off);
  const th = (i / M.swingSeats) * TAU + t * M.swingSpeed;
  const R = M.swingArm + M.swingChain * Math.sin(M.swingTilt);
  return { x: hx + R * Math.cos(th), y: sw.top - M.swingChain * Math.cos(M.swingTilt), z: hz - R * Math.sin(th) };
}

/** Giro (rad) del barco que se mece en el reloj t. */
export function southShipAngle(t) {
  return Math.sin(t * SOUTH_PARK_MOTION.shipFreq) * SOUTH_PARK_MOTION.shipAmp;
}

/**
 * Lista de piezas móviles de un sector, sobre su índice de colisiones.
 * @param {import('../spatial.js').SpatialCollisionIndex} colliders
 */
export function createMovingColliders(colliders) {
  /** @type {Array<{ col: any, pose: (t: number, col: any) => void }>} */
  const every = [];
  /** @type {Array<{ col: any, pose: (angle: number, col: any) => void }>} */
  const leaf = [];
  /** @type {((col: any) => void) | null} */
  let place = null;
  let leafAngle = NaN;

  const meta = (env, extra) => ({ moving: { env }, ...(extra || {}) });
  return {
    every,
    leaf,
    /**
     * Cilindro que se mueve: envolvente (ex, ez, er) en el marco del sector; pose(t, col) pone x, z, r, minY, maxY.
     */
    addCylinder(ex, ez, er, tag, pose, extra) {
      const col = colliders.addCylinder(ex, ez, er, 0, 1, tag, meta({ x: ex, z: ez, r: er }, extra));
      every.push({ col, pose });
      return col;
    },
    /** Caja del tablero levantado: envolvente {minX, maxX, minZ, maxZ}; pose(ángulo, col) pone sus límites. */
    addLeafBox(env, pose) {
      const col = colliders.addBox(env.minX, env.maxX, 0, 1, env.minZ, env.maxZ, true, 'bascule_leaf', meta(env));
      col.enabled = false;
      leaf.push({ col, pose });
      return col;
    },
    /** Del marco del sector al mundo (mapa unido). Sin ella, el marco del sector es el mundo. */
    setPlacement(fn) {
      place = fn;
      leafAngle = NaN;
    },
    /**
     * Pone todo en el reloj t; el tablero solo cuando cambia su ángulo (rad).
     * @param {number} t
     * @param {number} angle
     */
    update(t, angle) {
      for (let i = 0; i < every.length; i++) {
        const m = every[i];
        if (m.col.meta.dead) continue;
        m.pose(t, m.col);
        if (place) place(m.col);
      }
      // (leafAngle NaN = sin colocar: la comparación con NaN da falso, de ahí el !(… <= …))
      if (leaf.length && !(Math.abs(angle - leafAngle) <= 1e-5)) {
        leafAngle = angle;
        const raised = angle >= 0.02;
        for (let i = 0; i < leaf.length; i++) {
          const m = leaf[i];
          if (m.col.meta.dead) continue;
          m.col.enabled = raised;
          m.pose(angle, m.col);
          if (place) place(m.col);
        }
      }
    }
  };
}

/** Deja una pieza móvil en su envolvente (marco del sector), para registrarla en otro índice. */
export function resetMovingEnvelope(col) {
  const env = col?.meta?.moving?.env;
  if (!env) return;
  if (col.type === 'cylinder') {
    col.x = env.x;
    col.z = env.z;
    col.r = env.r;
  } else {
    col.minX = env.minX;
    col.maxX = env.maxX;
    col.minZ = env.minZ;
    col.maxZ = env.maxZ;
  }
}

/**
 * Carros chocones, sillas voladoras y barco del parque de diversiones de la Zona Sur.
 * @param {ReturnType<typeof createMovingColliders>} movers
 * @param {number[][]} profile
 */
export function addSouthParkMovers(movers, profile) {
  const pk = SOUTH_CITY.park;
  const M = SOUTH_PARK_MOTION;
  // Carros chocones: dentro de la pista (su envolvente es la pista entera)
  {
    const b = pk.bumper;
    const ccx = (b.cx0 + b.cx1) / 2;
    const coff = (b.off0 + b.off1) / 2;
    const [ex, ez] = corridorToWorldXZ(ccx, sampleRoadProfileCz(profile, ccx) + coff);
    for (let k = 0; k < M.bumperCars; k++) {
      const r = 3 + (k % 3) * 1.8;
      movers.addCylinder(ex, ez, Math.hypot(r * 1.6, r) + M.bumperCarRadius + 0.2, 'malecon_moving', (t, col) => {
        const p = southBumperCarPose(profile, k, t);
        col.x = p.x;
        col.z = p.z;
        col.r = M.bumperCarRadius;
        col.minY = p.y - 0.05;
        col.maxY = p.y + M.bumperCarTop;
      }, { ride: 'bumper_car', index: k });
    }
  }
  // Sillas voladoras: asiento (y la persona sentada) colgando de la corona que gira
  {
    const sw = pk.swings;
    const [ex, ez] = corridorToWorldXZ(sw.cx, sampleRoadProfileCz(profile, sw.cx) + sw.off);
    const R = M.swingArm + M.swingChain * Math.sin(M.swingTilt);
    for (let i = 0; i < M.swingSeats; i++) {
      movers.addCylinder(ex, ez, R + 0.7, 'malecon_moving', (t, col) => {
        const p = southSwingSeatPose(profile, i, t);
        col.x = p.x;
        col.z = p.z;
        col.r = 0.45;
        col.minY = p.y - 0.75;
        col.maxY = p.y + 0.35;
      }, { ride: 'swing_seat', index: i });
    }
  }
  // Barco que se mece: el casco en cilindros a lo largo (a ambos lados), girado con el péndulo desde el eje de arriba
  {
    const sh = pk.ship;
    const rCz = sampleRoadProfileCz(profile, sh.cx);
    const [ex, ez] = corridorToWorldXZ(sh.cx, rCz + sh.off);
    const L2 = sh.len / 2;
    const v = -sh.top + 3.5; // centro del casco bajo el eje
    let n = 0;
    for (let u = -L2; u <= L2 + 1e-6; u += sh.len / 6) {
      for (const w of [-sh.w / 4, sh.w / 4]) {
        movers.addCylinder(ex, ez, Math.hypot(Math.abs(u), v) + 1.6, 'malecon_moving', (t, col) => {
          const phi = southShipAngle(t);
          const c = Math.cos(phi);
          const s = Math.sin(phi);
          const X = u * c - v * s;
          const Y = sh.top + u * s + v * c;
          const [x, z] = corridorToWorldXZ(sh.cx + X, rCz + sh.off + w);
          col.x = x;
          col.z = z;
          col.r = 1.4;
          col.minY = Y - 1.5;
          col.maxY = Y + 1.5;
        }, { ride: 'ship', index: n++ });
      }
    }
  }
}

/**
 * Tablero del puente levadizo levantado: cajas a lo largo (desde la bisagra) y a lo ancho del tablero que suben con el
 * ángulo. Con el puente abajo están apagadas (el tablero abajo son las losas 'bridge_deck' de maleconMap.js); de
 * subida, hasta walkableMax se camina encima (rampa) y más empinado es una pared.
 * @param {ReturnType<typeof createMovingColliders>} movers
 * @param {number[][]} profile
 */
export function addBasculeLeafMovers(movers, profile) {
  const c = SOUTH_CANALS.find((k) => k.bascule);
  if (!c) return;
  const leafHalf = c.deckHalf - c.frame;
  // La bisagra va al norte (+cx) y el extremo libre (al sur) sube: el mismo giro que dibuja el cliente
  const hingeCx = c.cx + leafHalf;
  const len = 2 * leafHalf;
  const maxA = BASCULE_CYCLE.maxAngle;
  const H = LEAF.half;
  const st = LEAF.step;
  for (let d = st / 2; d <= len; d += st) {
    const cx0 = hingeCx - d;
    const rCz = sampleRoadProfileCz(profile, cx0);
    for (let off = SOUTH_BRIDGE.parapetOuter + LEAF.stepOff / 2; off <= SOUTH_BANDS.westWalkOuter; off += LEAF.stepOff) {
      const cz = rCz + off;
      // Envolvente: de abajo (cx0) hasta arriba del todo (bisagra - d·cos máx)
      const [ax, az] = corridorToWorldXZ(cx0, cz);
      const [bx, bz] = corridorToWorldXZ(hingeCx - d * Math.cos(maxA), cz);
      const env = { minX: Math.min(ax, bx) - H, maxX: Math.max(ax, bx) + H, minZ: Math.min(az, bz) - H, maxZ: Math.max(az, bz) + H };
      movers.addLeafBox(env, (angle, col) => {
        const sin = Math.sin(angle);
        const [x, z] = corridorToWorldXZ(hingeCx - d * Math.cos(angle), cz);
        const top = LEAF.hingeY + d * sin;
        col.minX = x - H;
        col.maxX = x + H;
        col.minZ = z - H;
        col.maxZ = z + H;
        // De una caja a la siguiente sube st·sen: la losa las une sin rendijas
        col.minY = top - LEAF.slab - st * sin;
        col.maxY = top + 0.05;
        col.walkableTop = angle < LEAF.walkableMax;
      });
    }
  }
}

/**
 * Cabinas de la rueda de la fortuna (Norte): un cilindro por cabina que gira con la rueda. Quien va adentro se pone en
 * la cabina cada fotograma (getFerrisCabinPose), así que no lo saca.
 * @param {ReturnType<typeof createMovingColliders>} movers
 * @param {any} ferris sectorData.ferris
 * @param {(ferris: any, index: number, t: number) => { x: number, z: number, floorY: number }} cabinPose
 */
export function addFerrisCabinMovers(movers, ferris, cabinPose) {
  if (!ferris?.cabins?.length) return;
  const r = Math.min(ferris.cabinHalfWidth ?? 0.9, ferris.cabinHalfDepth ?? 0.72) + 0.1;
  const env = ferris.radius + r + 0.2;
  for (let i = 1; i <= ferris.cabins.length; i++) {
    movers.addCylinder(ferris.pivotWorld[0], ferris.pivotWorld[2], env, 'malecon_moving', (t, col) => {
      const p = cabinPose(ferris, i, t);
      col.x = p.x;
      col.z = p.z;
      col.r = r;
      col.minY = p.floorY;
      col.maxY = p.floorY + (ferris.cabinHeight ?? 2.2);
    }, { ride: 'ferris_cabin', index: i });
  }
}

/** Caballos del Carrusel Veneciano (instancias del GLB): 8 barras a 2.85 m del eje, cada 45°. */
export const CAROUSEL_HORSES = Object.freeze({ count: 8, ringR: 2.85, horseR: 0.5, horseY0: 0.95, horseY1: 2.25, poleR: 0.1, poleTop: 3.85 });

/**
 * Caballos y barras del Carrusel Veneciano: giran con la plataforma (assembly.rotation.y = reloj · angularSpeed, el
 * mismo giro que stepCarouselRider).
 * @param {ReturnType<typeof createMovingColliders>} movers
 * @param {any} carousel sectorData.carousel
 */
export function addCarouselMovers(movers, carousel) {
  if (!carousel) return;
  const H = CAROUSEL_HORSES;
  const [cx, , cz] = carousel.centerWorld;
  const deckY = carousel.deckY ?? 0.56;
  for (let k = 0; k < H.count; k++) {
    const a0 = (k / H.count) * TAU;
    const lx = Math.cos(a0) * H.ringR;
    const lz = Math.sin(a0) * H.ringR;
    const at = (t) => {
      const th = t * carousel.angularSpeed;
      const c = Math.cos(th);
      const s = Math.sin(th);
      // rotation.y de three: (x, z) → (x·cos + z·sen, −x·sen + z·cos)
      return [cx + lx * c + lz * s, cz - lx * s + lz * c];
    };
    movers.addCylinder(cx, cz, H.ringR + H.horseR + 0.1, 'malecon_moving', (t, col) => {
      const [x, z] = at(t);
      col.x = x;
      col.z = z;
      col.r = H.horseR;
      col.minY = H.horseY0;
      col.maxY = H.horseY1;
    }, { ride: 'carousel_horse', index: k });
    movers.addCylinder(cx, cz, H.ringR + H.poleR + 0.1, 'malecon_moving', (t, col) => {
      const [x, z] = at(t);
      col.x = x;
      col.z = z;
      col.r = H.poleR;
      col.minY = deckY;
      col.maxY = H.poleTop;
    }, { ride: 'carousel_pole', index: k });
  }
}

/**
 * Plataforma redonda del carrusel en franjas (las cajas no giran: una sola caja del ancho del disco dejaba sus esquinas
 * como piso en el aire fuera del círculo). [minX, maxX, minZ, maxZ][] en el marco del sector.
 * @param {any} carousel
 */
export function carouselDeckStrips(carousel, step = 0.5) {
  const [cx, , cz] = carousel.centerWorld;
  const R = carousel.radius;
  const out = [];
  for (let z0 = -R; z0 < R - 1e-6; z0 += step) {
    const z1 = Math.min(R, z0 + step);
    // Media cuerda a la mitad de la franja
    const zm = (z0 + z1) / 2;
    const half = Math.sqrt(Math.max(0, R * R - zm * zm));
    if (half < 0.2) continue;
    out.push([cx - half, cx + half, cz + z0, cz + z1]);
  }
  return out;
}
