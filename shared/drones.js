// shared/drones.js
// Drones del evento de Navidad (modelos de "Modelos 3D/Elementos 3D/Evento Navidad/Dron UV", npm run drones):
// - Atlas X1: cuadricóptero de reconocimiento. Se lanza, se vuela a distancia (el personaje queda quieto y expuesto)
//   y se ve por su cámara; marca en el minimapa a los enemigos que ve. Se usa hasta que lo derriben. Si choca rápido
//   contra una casa o un personaje, explota (daña la casa o al personaje) y se pierde.
// - Halcón MQ-X: avión no tripulado que da vueltas sobre donde se activó. Quien lo activa entra y sale de su cámara
//   cuando quiera, apunta con el láser y lanza sus misiles y bombas (las que trae el modelo: 4 + 2 + 2) o dispara su
//   torreta .50 (500 balas). Se va cuando lo gasta todo o cuando lo derriban.
// Se consiguen en los regalos del árbol de Navidad (la copa y la mitad de la escalera); en los mapas sin árbol (Gran
// Malecón, Pueblo atómico, Carguero) los mismos tres regalos van en puntos de botín (rust/cocora-sala/src/botin.rs
// spawnDroneGifts). El Halcón también llega como bono por cada baja (modo TEST). Se usan en todos los modos. Uno de
// cada tipo a la vez por persona; para otro hay que volver a encontrarlo.
// Cliente y servidor usan estas reglas (la física del Atlas corre en el servidor; el cliente solo interpola).
// @ts-check

import { datan2, dcos, dsin } from './detMath.js';

/** Modo TEST: cada baja da el Halcón (si no se tiene ya uno guardado ni en el aire). */
export const DRONE_KILL_BONUS_TEST = true;

export const DRONE_TYPES = Object.freeze({
  atlas: Object.freeze({
    id: 'atlas',
    name: 'Atlas X1',
    model: 'dron_atlas',
    /** Lado mayor del modelo (m): de punta a punta de las hélices. */
    size: 1.3,
    hp: 90,
    /** Radio de choque (m). */
    radius: 0.6,
    maxSpeed: 16,
    accel: 24,
    climb: 7,
    /** Alto máximo sobre el terreno y distancia máxima a quien lo maneja (m). */
    maxAltitude: 70,
    maxRange: 260,
    /** Choques a más de esta velocidad (m/s) lo destruyen: explota contra casas y personajes. */
    crashSpeed: 6,
    crashPlayerDamage: 60,
    crashBlast: Object.freeze({ radius: 3.2, damage: 70 }),
    /** Distancia (m) a la que marca enemigos en el minimapa. */
    spotRange: 75
  }),
  halcon: Object.freeze({
    id: 'halcon',
    name: 'Halcón MQ-X',
    model: 'dron_halcon',
    /** Envergadura real (m). */
    size: 20.2,
    hp: 900,
    radius: 6,
    orbitRadius: 70,
    /** Alto sobre el terreno más alto bajo la órbita (m). */
    altitude: 90,
    speed: 30,
    /** Alcance del láser (m). */
    laserRange: 420,
    /** Segundos que tarda en irse cuando ya no le quedan armas. */
    leaveSec: 6
  })
});

/**
 * Armas del Halcón (las que trae el modelo): cuántas hay, el proyectil (shared/config.js EXPLOSIVES), la espera entre
 * disparos, la pieza del modelo que se esconde al dispararla (en orden) y desde dónde sale.
 */
export const HALCON_WEAPONS = Object.freeze({
  missile: Object.freeze({ label: 'Misil guiado', count: 4, projectile: 'uav_missile', cooldownMs: 1100, parts: ['misil_1', 'misil_4', 'misil_2', 'misil_3'] }),
  gbu: Object.freeze({ label: 'Bomba GBU-12', count: 2, projectile: 'uav_gbu12', cooldownMs: 2500, parts: ['bomba_gbu12_izq', 'bomba_gbu12_der'] }),
  bt500: Object.freeze({ label: 'BT-500 «Trueno»', count: 2, projectile: 'uav_bt500', cooldownMs: 6000, parts: ['bomba_bt500_1', 'bomba_bt500_2'] }),
  // La torreta no suelta proyectiles: dispara balas mientras se tiene el clic (HALCON_GUN)
  gun: Object.freeze({ label: 'Torreta .50', count: 500, gun: true })
});
export const HALCON_WEAPON_IDS = Object.freeze(['missile', 'gbu', 'bt500', 'gun']);

/**
 * Torreta .50 del Halcón, como arma de las balas con vuelo (rust/cocora-sala/src/balas.rs). `id` es la M2: con ella cuentan el
 * blindaje, el escudo, el sonido y el aviso de la baja. Sin caída (bulletGravity 0): la bala va a donde marca la mira.
 * throughBounds: atraviesa el techo y las paredes invisibles de los escenarios, como el resto de armas del Halcón.
 */
export const HALCON_GUN = Object.freeze({
  id: 'hmg_m2',
  fireRateMs: 100,
  damage: 40,
  headshotMult: 1.5,
  /** Dispersión (rad): a 130 m, unos 50 cm alrededor de la mira. */
  spread: 0.004,
  range: 500,
  muzzleVelocity: 900,
  bulletGravity: 0,
  zeroRange: 0,
  penPower: 5,
  houseChunkDamage: 14,
  throughBounds: true
});

/** Munición inicial del Halcón. */
export function halconAmmo() {
  return { missile: HALCON_WEAPONS.missile.count, gbu: HALCON_WEAPONS.gbu.count, bt500: HALCON_WEAPONS.bt500.count, gun: HALCON_WEAPONS.gun.count };
}

/** Tipo de botín de cada dron (lo que sale del regalo y se recoge). */
export const DRONE_LOOT_TYPES = Object.freeze({ drone_atlas: 'atlas', drone_halcon: 'halcon' });

/**
 * Un paso de vuelo del Atlas (sin choques): acelera hacia la velocidad que pide el mando, sube o baja y gira.
 * input: mx, mz (adelante/lado, -1..1, relativos al rumbo), up (-1..1), yaw (rad), pitch (rad, cámara).
 * @param {{ x: number, y: number, z: number, vx: number, vy: number, vz: number, yaw: number, pitch: number }} d
 * @param {{ mx: number, mz: number, up: number, yaw: number, pitch: number } | null} input
 * @param {number} dt
 */
export function stepAtlasFlight(d, input, dt) {
  const spec = DRONE_TYPES.atlas;
  const mx = input ? Math.max(-1, Math.min(1, input.mx)) : 0;
  const mz = input ? Math.max(-1, Math.min(1, input.mz)) : 0;
  const up = input ? Math.max(-1, Math.min(1, input.up)) : 0;
  if (input) {
    d.yaw = input.yaw;
    d.pitch = Math.max(-1.4, Math.min(0.6, input.pitch));
  }
  // Adelante = (sin yaw, cos yaw); derecha = (-cos yaw, sin yaw) (misma convención que el jugador)
  const fx = dsin(d.yaw);
  const fz = dcos(d.yaw);
  let wx = fx * mz - dcos(d.yaw) * mx;
  let wz = fz * mz + dsin(d.yaw) * mx;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) {
    wx /= wl;
    wz /= wl;
  }
  const tvx = wx * spec.maxSpeed;
  const tvz = wz * spec.maxSpeed;
  const tvy = up * spec.climb;
  const k = Math.min(1, (spec.accel / spec.maxSpeed) * dt * 2.2);
  d.vx += (tvx - d.vx) * k;
  d.vz += (tvz - d.vz) * k;
  d.vy += (tvy - d.vy) * Math.min(1, 4 * dt);
  d.x += d.vx * dt;
  d.y += d.vy * dt;
  d.z += d.vz * dt;
}

/**
 * Las armas del Halcón vienen de arriba: atraviesan el techo y las paredes invisibles de los escenarios pequeños
 * (Pueblo atómico y Carguero, tag 'bounds' en shared/map/scenarios/scenarioBase.js), que solo deben frenar lo que se
 * lanza desde dentro. Filtro para raycastVoxels(..., skip): el láser y el vuelo del misil o la bomba.
 * @param {any} c colisionador del mapa
 */
export function skipScenarioBounds(c) {
  return c.tag === 'bounds';
}

/**
 * ¿La esfera (x, y, z, r) toca algo sólido del mapa? Devuelve el colisionador (o 'terrain') o null.
 * @param {any} map
 */
export function droneSphereHit(map, x, y, z, r) {
  const ground = map.getTerrainHeightAt(x, z);
  if (y - r < ground) return { kind: 'terrain', collider: null, ground };
  for (const c of map.colliders.queryNear(x, z, r + 1)) {
    if (c.enabled === false) continue;
    if (c.type === 'box') {
      const cx = Math.max(c.minX, Math.min(x, c.maxX));
      const cy = Math.max(c.minY, Math.min(y, c.maxY));
      const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
      if ((cx - x) * (cx - x) + (cy - y) * (cy - y) + (cz - z) * (cz - z) < r * r) return { kind: 'collider', collider: c, ground };
    } else if (c.type === 'cylinder') {
      if (y + r < c.minY || y - r > c.maxY) continue;
      if (Math.hypot(x - c.x, z - c.z) < c.r + r) return { kind: 'collider', collider: c, ground };
    }
  }
  return null;
}

/**
 * Posición del Halcón en su órbita: círculo de orbitRadius alrededor de (cx, cz), a `altY`, en el ángulo `ang`
 * (sentido antihorario visto desde arriba). Rumbo = tangente de la órbita.
 */
export function halconOrbitPose(cx, cz, altY, ang, out = { x: 0, y: 0, z: 0, yaw: 0 }) {
  const r = DRONE_TYPES.halcon.orbitRadius;
  out.x = cx + dcos(ang) * r;
  out.z = cz + dsin(ang) * r;
  out.y = altY;
  // Derivada de (cos, sin) -> (-sin, cos): rumbo = atan2(dx, dz)
  out.yaw = datan2(-dsin(ang), dcos(ang));
  return out;
}
