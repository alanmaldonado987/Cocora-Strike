// shared/grenade.js
// Granada de fragmentación: configuración, lanzamiento, física de vuelo y rebote, y daño de la explosión.
// Se usa igual en el servidor (autoritativo) y en el cliente (dibujo): con el mismo mapa, el mismo estado inicial y
// el mismo paso fijo, la trayectoria sale igual en los dos lados; el servidor manda además el punto de explosión.
// La física son consultas de rayo sobre el mundo Rapier del mapa (terreno, edificios GLB, cajas, puertas cerradas),
// sin cuerpos dinámicos: cada granada es independiente y se puede adelantar (alcanzar) al recibirla tarde.
// @ts-check

import { WORLD_HALF, WATER_LEVEL } from './config.js';
import { raycastVoxels, hasLineOfSight } from './physics/raycast.js';

export const GRENADE_CONFIG = Object.freeze({
  /** Granadas que se pueden llevar. */
  maxCarry: 3,
  /** Mecha desde que se quita el seguro (mantener G = cocinar). */
  fuseMs: 3500,
  /** Tiempo mínimo entre lanzamientos (ms). */
  throwCooldownMs: 900,
  /** Velocidad de salida (m/s) y elevación extra hacia arriba (fracción de la dirección). */
  throwSpeed: 16,
  lobUp: 0.14,
  /** Fracción de la velocidad del jugador que hereda la granada. */
  inheritVelocity: 0.5,
  /** Radio físico (m) de la granada. */
  radius: 0.07,
  gravity: 9.81,
  /** Rozamiento con el aire y dentro del agua (1/s). */
  airDrag: 0.06,
  waterDrag: 3.2,
  /** Rebote: conserva esta fracción de la velocidad normal y pierde esta de la tangencial. */
  restitution: 0.25,
  friction: 0.55,
  /** Rozamiento al rodar/deslizar apoyada (Coulomb): solo rueda sola en pendientes de más de ~42°. */
  groundFriction: 0.9,
  /** Resistencia al rodar/patinar sobre pasto y tierra, proporcional a la velocidad (1/s). */
  groundDrag: 3,
  /** Por debajo de esta rapidez (m/s) sobre un suelo, se queda quieta. */
  restSpeed: 0.55,
  /** Paso fijo de simulación (s): igual en servidor y cliente. */
  stepDt: 1 / 60,
  /** Daño máximo hasta innerRadius y cae linealmente a 0 en outerRadius (m). */
  maxDamage: 100,
  innerRadius: 1.6,
  outerRadius: 7,
  /** Si solo se ven los pies desde la explosión (cobertura parcial), el daño se multiplica por esto. */
  feetOnlyMult: 0.5,
  /** Botín: unidades por objeto recogido. */
  lootAmount: 1
});

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** Coseno mínimo del ángulo de incidencia en el barrido (más rasante lo atrapa el apoyo en el suelo). */
const MIN_SWEEP_COS = 0.2;

/** Daño (sin cobertura) a `distance` metros del centro de la explosión. */
export function grenadeDamageAt(distance) {
  const C = GRENADE_CONFIG;
  if (!(distance >= 0)) return 0;
  if (distance <= C.innerRadius) return C.maxDamage;
  if (distance >= C.outerRadius) return 0;
  return Math.round(C.maxDamage * (1 - (distance - C.innerRadius) / (C.outerRadius - C.innerRadius)));
}

/** Tiempo de mecha restante (ms) tras cocinarla `cookMs`. 0 = explota en la mano. */
export function fuseLeftAfterCook(cookMs) {
  const c = Number.isFinite(cookMs) ? clamp(cookMs, 0, GRENADE_CONFIG.fuseMs) : 0;
  return GRENADE_CONFIG.fuseMs - c;
}

/**
 * Estado inicial de una granada lanzada desde la mano.
 * @param {{x:number,y:number,z:number}} hand punto de salida
 * @param {{x:number,y:number,z:number}} dir dirección de la mirada (normalizada o no)
 * @param {{x:number,y:number,z:number}} [playerVel]
 */
export function launchGrenade(hand, dir, playerVel = { x: 0, y: 0, z: 0 }) {
  const C = GRENADE_CONFIG;
  let dx = dir.x;
  let dy = dir.y + C.lobUp;
  let dz = dir.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len;
  dy /= len;
  dz /= len;
  const iv = C.inheritVelocity;
  return {
    x: hand.x,
    y: hand.y,
    z: hand.z,
    vx: dx * C.throwSpeed + (playerVel.x || 0) * iv,
    vy: dy * C.throwSpeed + Math.max(0, playerVel.y || 0) * iv,
    vz: dz * C.throwSpeed + (playerVel.z || 0) * iv,
    resting: false
  };
}

/** Punto de salida: a la altura de los ojos, algo adelante y a la derecha de la mirada. */
export function grenadeHandPoint(eye, dir) {
  const hl = Math.hypot(dir.x, dir.z) || 1;
  // Derecha del jugador: con el frente en +Z su derecha es -X, es decir (-dz, 0, dx)
  const rx = -dir.z / hl;
  const rz = dir.x / hl;
  return {
    x: eye.x + dir.x * 0.45 + rx * 0.18,
    y: eye.y + dir.y * 0.45 - 0.12,
    z: eye.z + dir.z * 0.45 + rz * 0.18
  };
}

const _hit = { t: 0, nx: 0, ny: 1, nz: 0 };

/** Normal del terreno por diferencias finitas. */
function terrainNormal(map, x, z, out) {
  const e = 0.25;
  const hx = map.getTerrainHeightAt(x + e, z) - map.getTerrainHeightAt(x - e, z);
  const hz = map.getTerrainHeightAt(x, z + e) - map.getTerrainHeightAt(x, z - e);
  const nx = -hx / (2 * e);
  const nz = -hz / (2 * e);
  const l = Math.hypot(nx, 1, nz);
  out.nx = nx / l;
  out.ny = 1 / l;
  out.nz = nz / l;
}

/**
 * Primer impacto del rayo con su normal. Usa el mundo Rapier si existe; si no, el raycast de respaldo con una
 * normal aproximada (cara más cercana de la caja, o pendiente del terreno).
 * @returns {{t:number,nx:number,ny:number,nz:number}|null} objeto reutilizado
 */
export function castGrenadeRay(map, ox, oy, oz, dx, dy, dz, maxDist) {
  const physics = map.physics;
  if (physics && physics.world && physics.raycastNormal) {
    const h = physics.raycastNormal(ox, oy, oz, dx, dy, dz, maxDist);
    if (!h) return null;
    _hit.t = h.t;
    _hit.nx = h.nx;
    _hit.ny = h.ny;
    _hit.nz = h.nz;
    return _hit;
  }
  const r = raycastVoxels(map, { x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }, maxDist);
  if (!r.hit || r.dist > maxDist) return null;
  _hit.t = r.dist;
  const px = ox + dx * r.dist;
  const py = oy + dy * r.dist;
  const pz = oz + dz * r.dist;
  const c = r.collider;
  if (c && c.type === 'box') {
    const faces = [
      [Math.abs(px - c.minX), -1, 0, 0], [Math.abs(c.maxX - px), 1, 0, 0],
      [Math.abs(py - c.minY), 0, -1, 0], [Math.abs(c.maxY - py), 0, 1, 0],
      [Math.abs(pz - c.minZ), 0, 0, -1], [Math.abs(c.maxZ - pz), 0, 0, 1]
    ];
    faces.sort((a, b) => a[0] - b[0]);
    _hit.nx = faces[0][1];
    _hit.ny = faces[0][2];
    _hit.nz = faces[0][3];
  } else if (c && c.r > 0) {
    if (Math.abs(py - c.maxY) < 0.05) {
      _hit.nx = 0;
      _hit.ny = 1;
      _hit.nz = 0;
    } else {
      const l = Math.hypot(px - c.x, pz - c.z) || 1;
      _hit.nx = (px - c.x) / l;
      _hit.ny = 0;
      _hit.nz = (pz - c.z) / l;
    }
  } else {
    terrainNormal(map, px, pz, _hit);
  }
  return _hit;
}

/**
 * Avanza la granada un paso fijo (GRENADE_CONFIG.stepDt). Modifica g.
 * @param {any} map
 * @param {{x:number,y:number,z:number,vx:number,vy:number,vz:number,resting:boolean}} g
 */
export function stepGrenade(map, g) {
  const C = GRENADE_CONFIG;
  if (g.resting) return g;
  const dt = C.stepDt;
  const R = C.radius;
  const ground0 = map.getTerrainHeightAt(g.x, g.z);
  const inWater = g.y < WATER_LEVEL && ground0 < WATER_LEVEL;
  g.vy -= C.gravity * (inWater ? 0.35 : 1) * dt;
  const k = Math.exp(-(inWater ? C.waterDrag : C.airDrag) * dt);
  g.vx *= k;
  g.vy *= k;
  g.vz *= k;

  // Apoyada en el suelo: sin velocidad hacia dentro de la superficie y con rozamiento (si no, se desliza sin fin:
  // al moverse casi en horizontal el rayo de avance no toca el suelo y el rebote no frena nada)
  const down = castGrenadeRay(map, g.x, g.y, g.z, 0, -1, 0, R + 0.03);
  if (down && down.ny > 0.5) {
    const nx = down.nx;
    const ny = down.ny;
    const nz = down.nz;
    const vn = g.vx * nx + g.vy * ny + g.vz * nz;
    if (vn < 0) {
      g.vx -= vn * nx;
      g.vy -= vn * ny;
      g.vz -= vn * nz;
    }
    const kd = Math.exp(-C.groundDrag * dt);
    g.vx *= kd;
    g.vy *= kd;
    g.vz *= kd;
    const s = Math.hypot(g.vx, g.vy, g.vz);
    const dec = C.groundFriction * C.gravity * ny * dt;
    if (s <= dec || s < C.restSpeed * 0.5) {
      g.vx = 0;
      g.vy = 0;
      g.vz = 0;
      g.resting = true;
      return g;
    }
    const f = (s - dec) / s;
    g.vx *= f;
    g.vy *= f;
    g.vz *= f;
  }

  let rem = dt;
  for (let iter = 0; iter < 3 && rem > 1e-6; iter++) {
    const speed = Math.hypot(g.vx, g.vy, g.vz);
    if (speed < 1e-6) break;
    const dx = g.vx / speed;
    const dy = g.vy / speed;
    const dz = g.vz / speed;
    const len = speed * rem;
    // Barrido de la esfera con el rayo del centro: en ángulo rasante toca la superficie antes que el rayo, cuando la
    // distancia perpendicular al plano llega a R (recorrido = t - R / cos); el coseno se acota para no alargar el rayo
    const hit = castGrenadeRay(map, g.x, g.y, g.z, dx, dy, dz, len + R / MIN_SWEEP_COS);
    if (!hit) {
      g.x += dx * len;
      g.y += dy * len;
      g.z += dz * len;
      break;
    }
    let nx = hit.nx;
    let ny = hit.ny;
    let nz = hit.nz;
    if (nx * dx + ny * dy + nz * dz > 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const cosA = -(nx * dx + ny * dy + nz * dz);
    const contact = hit.t - R / Math.max(cosA, MIN_SWEEP_COS);
    if (contact > len) {
      g.x += dx * len;
      g.y += dy * len;
      g.z += dz * len;
      break;
    }
    const travel = Math.max(0, contact);
    g.x += dx * travel;
    g.y += dy * travel;
    g.z += dz * travel;
    rem -= travel / speed;
    const vn = g.vx * nx + g.vy * ny + g.vz * nz;
    const tx = g.vx - vn * nx;
    const ty = g.vy - vn * ny;
    const tz = g.vz - vn * nz;
    const keepT = 1 - C.friction;
    g.vx = tx * keepT - vn * nx * C.restitution;
    g.vy = ty * keepT - vn * ny * C.restitution;
    g.vz = tz * keepT - vn * nz * C.restitution;
    g.x += nx * 0.002;
    g.y += ny * 0.002;
    g.z += nz * 0.002;
    if (ny > 0.65 && Math.hypot(g.vx, g.vy, g.vz) < C.restSpeed) {
      g.vx = 0;
      g.vy = 0;
      g.vz = 0;
      g.resting = true;
      break;
    }
  }

  // Seguridad: nunca bajo el terreno ni fuera del mundo
  const ground = map.getTerrainHeightAt(g.x, g.z);
  if (g.y < ground + R) {
    // El terreno analítico puede quedar unos cm sobre la malla de Rapier: aquí también hay contacto y rozamiento
    g.y = ground + R;
    if (g.vy < -1) {
      // Impacto real que no atrapó el barrido: mismo rozamiento de choque
      g.vx *= 1 - C.friction;
      g.vz *= 1 - C.friction;
    }
    if (g.vy < 0) g.vy = -g.vy * C.restitution;
    const vh = Math.hypot(g.vx, g.vz);
    const dec = C.groundFriction * C.gravity * dt;
    const f = vh > dec ? (vh - dec) / vh : 0;
    g.vx *= f;
    g.vz *= f;
    if (Math.hypot(g.vx, g.vy, g.vz) < C.restSpeed) {
      g.vx = 0;
      g.vy = 0;
      g.vz = 0;
      g.resting = true;
    }
  }
  const lim = WORLD_HALF - 0.5;
  if (Math.abs(g.x) > lim) {
    g.x = clamp(g.x, -lim, lim);
    g.vx = -g.vx * C.restitution;
  }
  if (Math.abs(g.z) > lim) {
    g.z = clamp(g.z, -lim, lim);
    g.vz = -g.vz * C.restitution;
  }
  return g;
}

/** Avanza n pasos fijos (para alcanzar una granada recibida con retraso). */
export function stepGrenadeN(map, g, n) {
  for (let i = 0; i < n && !g.resting; i++) stepGrenade(map, g);
  return g;
}

/**
 * Daño de una explosión en (cx, cy, cz) a un participante de pie en (x, y, z) con altura `height`.
 * Distancia al punto más cercano de su cuerpo; cobertura por línea de visión a pecho y cabeza (daño completo) o
 * solo a los pies (feetOnlyMult). Sin línea de visión no hay daño.
 */
export function grenadeDamageTo(map, cx, cy, cz, x, y, z, height) {
  const closestY = clamp(cy, y, y + height);
  const d = Math.hypot(x - cx, closestY - cy, z - cz);
  const base = grenadeDamageAt(d);
  if (base <= 0) return 0;
  const from = { x: cx, y: cy + 0.2, z: cz };
  const chest = { x, y: y + height * 0.55, z };
  const head = { x, y: y + height * 0.9, z };
  if (hasLineOfSight(map, from, chest, 0.3) || hasLineOfSight(map, from, head, 0.3)) return base;
  const feet = { x, y: y + 0.25, z };
  if (hasLineOfSight(map, from, feet, 0.3)) return Math.round(base * GRENADE_CONFIG.feetOnlyMult);
  return 0;
}
