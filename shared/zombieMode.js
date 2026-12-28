// shared/zombieMode.js
// Modo Zombie: supervivencia cooperativa por rondas en un escenario pequeño. Aquí va TODO lo que se puede ajustar
// (costos, vida, tiempos, cantidades) y las reglas puras que comparten servidor (server/room/zombies.js), cliente y
// pruebas. Las barreras, las armas de pared, la caja de armas y los puestos de ventajas están en ZOMBIE_LAYOUT, y las
// ventajas en ZOMBIE_PERKS; la máquina de mejora y los potenciadores (ZOMBIE_POWERUPS), más abajo.

/** Escenarios en que se juega (cerrados, con paredes; shared/map/scenarios/). */
export const ZOMBIE_MAP_IDS = Object.freeze(['pueblo_atomico', 'carguero']);

/**
 * Distribución del modo en el Pueblo atómico (calles este-oeste en z = ±24, casas en columnas cada 24 m).
 *  - barriers: muros norte-sur en x = `x`, de lado a lado del pueblo, que lo parten en franjas. Se empieza en la del
 *    centro; comprar una barrera la quita entera. Al ser franjas, lo abierto siempre es un rectángulo y los zombis
 *    llegan en línea recta sin que la malla de navegación tenga que conocer los muros.
 *  - wallWeapons: puestos donde se compra un arma (`cost`) o, si ya se tiene, su munición (`ammoCost`).
 *  - mysteryBox: la caja de armas (un arma al azar de `boxWeapons` por `costs.mysteryBox`).
 *  - perkStations: puestos donde se compra una ventaja de ZOMBIE_PERKS.
 *  - upgradeStation: la máquina que mejora el arma que se lleva en la mano (`costs.upgrade`).
 *  - startSpots: donde empiezan los jugadores (franja del centro).
 *  - spawnZ / spawnX: los zombis nacen en los bordes norte y sur, solo en franjas abiertas.
 */
export const ZOMBIE_LAYOUT = Object.freeze({
  barriers: Object.freeze([
    Object.freeze({ id: 'este', name: 'Barrera del Este', x: 24, cost: 750 }),
    Object.freeze({ id: 'oeste', name: 'Barrera del Oeste', x: -24, cost: 1000 }),
    Object.freeze({ id: 'lejano_este', name: 'Barrera del Lejano Este', x: 48, cost: 1250 }),
    Object.freeze({ id: 'lejano_oeste', name: 'Barrera del Lejano Oeste', x: -48, cost: 1250 })
  ]),
  /** Muro de una barrera: alto y grueso (m). Más alto de lo que se trepa (shared/physics/vault.js). */
  barrierHeight: 4,
  barrierThickness: 0.5,
  /** Distancia (m) desde la que se compra una barrera o un arma. */
  buyRange: 3,
  wallWeapons: Object.freeze([
    Object.freeze({ id: 'w_revolver', weapon: 'revolver', x: 8, z: -17.6, cost: 500, ammoCost: 250 }),
    Object.freeze({ id: 'w_smg', weapon: 'smg', x: -8, z: 17.6, cost: 1000, ammoCost: 500 }),
    Object.freeze({ id: 'w_shotgun', weapon: 'shotgun', x: 36, z: 17.6, cost: 1200, ammoCost: 600 }),
    Object.freeze({ id: 'w_carbine', weapon: 'assault_rifle', x: -36, z: -17.6, cost: 1500, ammoCost: 750 }),
    Object.freeze({ id: 'w_rifle', weapon: 'rifle', x: 64, z: -17.6, cost: 1800, ammoCost: 900 }),
    Object.freeze({ id: 'w_lmg', weapon: 'lmg_m60', x: -64, z: 17.6, cost: 3000, ammoCost: 1500 })
  ]),
  mysteryBox: Object.freeze({ x: 10, z: 30.4 }),
  perkStations: Object.freeze([
    Object.freeze({ id: 'p_revive', perk: 'revive', x: -10, z: -30.4 }),
    Object.freeze({ id: 'p_health', perk: 'health', x: 40, z: -30.4 }),
    Object.freeze({ id: 'p_damage', perk: 'damage', x: -40, z: 30.4 })
  ]),
  upgradeStation: Object.freeze({ x: 64, z: 30.4 }),
  startSpots: Object.freeze([
    Object.freeze({ x: -3, z: -24 }),
    Object.freeze({ x: 3, z: -24 }),
    Object.freeze({ x: -3, z: 24 }),
    Object.freeze({ x: 3, z: 24 })
  ]),
  spawnZ: Object.freeze([-73, 73]),
  spawnX: Object.freeze([-66, -54, -42, -30, -18, -6, 6, 18, 30, 42, 54, 66])
});

/**
 * Ventajas: se compran una vez y se pierden al caer.
 *  - health: más vida máxima (`maxHp`).
 *  - damage: las balas y el machete hacen más daño a los zombis (`damageMult`).
 *  - revive: al quedar sin vida te levanta una vez con la vida llena (`shieldMs` sin recibir daño). Jugando solo cuesta
 *    `soloCost`.
 */
export const ZOMBIE_PERKS = Object.freeze({
  health: Object.freeze({ name: 'Caldo de Costilla', desc: 'Vida 250', cost: 2500, maxHp: 250 }),
  damage: Object.freeze({ name: 'Aguardiente Bravo', desc: 'Daño +50 %', cost: 2000, damageMult: 1.5 }),
  revive: Object.freeze({ name: 'Segundo Aire', desc: 'Te levanta una vez', cost: 1500, soloCost: 500, shieldMs: 2500 })
});

/**
 * Potenciadores: a veces un zombi deja uno al morir; lo recoge quien pase por encima y vale para todos.
 *  - maxAmmo: cargadores llenos y munición de reserva para todos.
 *  - instaKill: durante `ms`, cualquier bala o machetazo mata.
 *  - doublePoints: durante `ms`, todos los puntos valen el doble.
 *  - nuke: mueren todos los zombis vivos y cada jugador recibe `points`.
 */
export const ZOMBIE_POWERUPS = Object.freeze({
  maxAmmo: Object.freeze({ name: 'Munición Llena', color: '#22c55e', reserve: 150 }),
  instaKill: Object.freeze({ name: 'Tiro Mortal', color: '#ef4444', ms: 30000 }),
  doublePoints: Object.freeze({ name: 'Puntos Dobles', color: '#facc15', ms: 30000 }),
  nuke: Object.freeze({ name: 'Dinamita', color: '#f97316', points: 400 })
});

/**
 * Lo que cuesta una ventaja según cuántos jugadores hay.
 * @param {string} perk
 * @param {number} [players]
 */
export function zombiePerkCost(perk, players = 1) {
  const def = ZOMBIE_PERKS[perk];
  if (!def) return Infinity;
  return players <= 1 && def.soloCost ? def.soloCost : def.cost;
}

export const ZOMBIE_CONFIG = Object.freeze({
  mapId: 'pueblo_atomico',
  /** Hora de la partida: de noche, con la niebla y la luz tenue del modo. */
  timeOfDay: 'night',

  // ---- Rondas ----
  /** Pausa entre el último zombi de una ronda y el comienzo de la siguiente (ms). */
  roundBreakMs: 5000,
  /** Espera al empezar la partida antes de la ronda 1 (ms). */
  firstRoundDelayMs: 6000,
  /** Zombis vivos a la vez; el resto de la ronda espera en cola. */
  maxAlive: 24,
  /** Tiempo entre un zombi y el siguiente (ms): baja con la ronda hasta el mínimo. */
  spawnIntervalMs: 2000,
  spawnIntervalDecay: 0.95,
  spawnIntervalMinMs: 250,
  /** Un zombi nace entre estas distancias del jugador más cercano (m): ni encima ni a un minuto de camino. */
  spawnMinDist: 22,
  spawnMaxDist: 60,

  // ---- Zombis ----
  /** Vida: baseHp en la ronda 1, +hpPerRound por ronda hasta hpLinearUntil; después ×hpGrowth por ronda. */
  baseHp: 150,
  hpPerRound: 100,
  hpLinearUntil: 9,
  hpGrowth: 1.1,
  /** Velocidad (m/s): caminan, trotan (desde jogFromRound) y corren (desde sprintFromRound). */
  walkSpeed: 2.6,
  jogSpeed: 4.2,
  sprintSpeed: 6.4,
  jogFromRound: 1,
  sprintFromRound: 3,
  /** Golpe: daño, alcance (m) y tiempo entre golpes (ms). Con 100 de vida, dos golpes tumban. */
  hitDamage: 50,
  hitRange: 1.25,
  hitCooldownMs: 800,
  /** Personajes con que se dibujan los zombis (shared/loadout.js). */
  characters: Object.freeze(['zombi1', 'zombi2', 'zombi3', 'zombi4', 'zombi5', 'zombi6', 'zombi7']),

  // ---- Jugadores ----
  startPoints: 500,
  startWeapon: 'pistol',
  /** Balas de reserva de la pistola inicial y granadas. */
  startReserveAmmo: 32,
  startGrenades: 2,
  startGrenadeType: 'v2:granada-fragmentacion',
  playerHp: 100,
  /** La vida vuelve sola tras este tiempo sin recibir golpes (ms), a este ritmo (vida por segundo). */
  regenDelayMs: 5000,
  regenPerSec: 40,

  // ---- Puntos ----
  points: Object.freeze({
    hit: 10,
    killBody: 60,
    killHead: 100,
    killMelee: 130,
    repairBoard: 10
  }),

  /** Barreras, armas de pared y sitios de aparición (del mapa de `mapId`). */
  layout: ZOMBIE_LAYOUT,

  /** Armas que pueden salir de la caja (nunca una que ya se tiene). */
  boxWeapons: Object.freeze(['revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'rocket_launcher']),

  // ---- Potenciadores ----
  /** Probabilidad de que un zombi deje uno al morir, cuántos como mucho por ronda, cuánto dura en el suelo y a qué
   *  distancia se recoge. */
  powerupChance: 0.04,
  powerupsPerRound: 4,
  powerupLifeMs: 30000,
  powerupPickupDist: 1.5,

  // ---- Máquina de mejora ----
  /** El arma mejorada hace este múltiplo de daño a los zombis y recibe esta munición de reserva. */
  upgradeDamageMult: 2,
  upgradeReserveAmmo: 120,

  // ---- Dificultad por jugadores: cada jugador real de más (no hay bots en este modo) endurece la ronda ----
  perPlayer: Object.freeze({
    /** Zombis de la ronda: esta parte más por jugador extra. */
    count: 0.75,
    /** Vida y golpe de cada zombi: esta parte más por jugador extra. */
    hp: 0.25,
    hitDamage: 0.1,
    /** Velocidad: esta parte más por jugador extra, hasta `speedMax` veces la de la ronda. */
    speed: 0.05,
    speedMax: 1.25,
    /** El paso (trote, carrera) llega estas rondas antes por jugador extra. */
    paceRounds: 1,
    /** Zombis vivos a la vez: estos más por jugador extra, hasta `maxAliveCap`. */
    maxAlive: 8,
    maxAliveCap: 64,
    /** Aparecen esta parte más rápido por jugador extra. */
    spawnRate: 0.4
  }),

  // ---- Extremidades: un zombi pierde la pierna o el brazo al que se le dispara lo bastante ----
  limbs: Object.freeze({
    /** Daño acumulado en una extremidad para arrancarla: esta parte de su vida máxima, y como mínimo `minDamage`. */
    hpFraction: 0.3,
    minDamage: 30,
    /** Con una pierna va a esta parte de su paso; sin las dos se arrastra a `crawlSpeed` m/s. */
    oneLegSpeed: 0.6,
    crawlSpeed: 0.9,
    /** Su golpe con un brazo y sin ninguno (a mordiscos), como parte de `hitDamage`. */
    oneArmDamage: 0.7,
    noArmsDamage: 0.4,
    /** Una bala o un machetazo en la cabeza lo mata. */
    headshotKills: true
  }),

  // ---- Costos: la caja de armas y la máquina de mejora ----
  costs: Object.freeze({
    mysteryBox: 950,
    upgrade: 5000
  })
});

/**
 * Zombis de una ronda. Rondas 1 a 5 lentas, y de la 10 en adelante muchas: crece con el cuadrado de la ronda y con
 * los jugadores.
 * @param {number} round
 * @param {number} [players]
 */
export function zombiesForRound(round, players = 1) {
  const r = Math.max(1, Math.floor(round));
  const base = 4 + r * 2 + 0.15 * r * r;
  return Math.round(base * zombieCrowdScale(players).count);
}

/**
 * Vida de un zombi en la ronda.
 * @param {number} round
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function zombieHpForRound(round, cfg = ZOMBIE_CONFIG) {
  const r = Math.max(1, Math.floor(round));
  const linear = cfg.baseHp + cfg.hpPerRound * (Math.min(r, cfg.hpLinearUntil) - 1);
  return r <= cfg.hpLinearUntil ? linear : Math.round(linear * cfg.hpGrowth ** (r - cfg.hpLinearUntil));
}

/**
 * Paso del zombi en la ronda: 'walk', 'jog' o 'sprint'.
 * @param {number} round
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function zombiePaceForRound(round, cfg = ZOMBIE_CONFIG) {
  if (round >= cfg.sprintFromRound) return 'sprint';
  return round >= cfg.jogFromRound ? 'jog' : 'walk';
}

/**
 * Velocidad (m/s) de un zombi. `roll` (0..1) reparte la horda: en las rondas de cambio no todos van al paso nuevo.
 * @param {number} round
 * @param {number} [roll]
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function zombieSpeedForRound(round, roll = 0, cfg = ZOMBIE_CONFIG) {
  const pace = zombiePaceForRound(round, cfg);
  if (pace === 'walk') return cfg.walkSpeed;
  // La primera ronda de cada paso mezcla: un tercio sigue al paso anterior
  const first = round === cfg.jogFromRound || round === cfg.sprintFromRound;
  if (pace === 'jog') return first && roll < 0.34 ? cfg.walkSpeed : cfg.jogSpeed;
  return first && roll < 0.34 ? cfg.jogSpeed : cfg.sprintSpeed;
}

/**
 * Tiempo entre zombis en la ronda (ms).
 * @param {number} round
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function spawnIntervalForRound(round, cfg = ZOMBIE_CONFIG) {
  return Math.max(cfg.spawnIntervalMinMs, Math.round(cfg.spawnIntervalMs * cfg.spawnIntervalDecay ** (Math.max(1, round) - 1)));
}

/**
 * Puntos por una baja según cómo fue.
 * @param {{ melee?: boolean, headshot?: boolean }} how
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function killPoints({ melee = false, headshot = false } = {}, cfg = ZOMBIE_CONFIG) {
  if (melee) return cfg.points.killMelee;
  return headshot ? cfg.points.killHead : cfg.points.killBody;
}

/** Ronda en números romanos (el marcador del modo). */
export function romanNumeral(n) {
  let v = Math.max(1, Math.floor(n));
  if (v > 3999) return String(v);
  const table = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [value, sym] of /** @type {[number, string][]} */ (table)) {
    while (v >= value) {
      out += sym;
      v -= value;
    }
  }
  return out;
}

/**
 * ¿Se llega a la coordenada x desde la franja del centro? Sí, si están abiertas todas las barreras que hay en medio.
 * @param {number} x
 * @param {{ has(id: string): boolean }} opened ids de las barreras compradas
 * @param {typeof ZOMBIE_LAYOUT} [layout]
 */
export function zombieReachable(x, opened, layout = ZOMBIE_LAYOUT) {
  for (const b of layout.barriers) {
    if (opened.has(b.id)) continue;
    if ((b.x > 0 && x >= b.x) || (b.x < 0 && x <= b.x)) return false;
  }
  return true;
}

/** Sitios donde puede nacer un zombi (bordes norte y sur): { x, z }[]. */
export function zombieSpawnSpots(layout = ZOMBIE_LAYOUT) {
  const out = [];
  for (const z of layout.spawnZ) for (const x of layout.spawnX) out.push({ x, z });
  return out;
}

/**
 * Pone en el mapa el muro de cada barrera (una caja de lado a lado del área jugable). Lo llaman el servidor y el
 * cliente con el mismo mapa: el choque es idéntico en los dos. Abrir una barrera es `collider.enabled = false`.
 * @param {any} map mapa del escenario (playBounds, colliders, getTerrainHeightAt)
 * @param {typeof ZOMBIE_LAYOUT} [layout]
 * @returns {Map<string, any>} id de la barrera -> su caja de colisión
 */
export function addZombieBarriers(map, layout = ZOMBIE_LAYOUT) {
  const out = new Map();
  const b = map.playBounds;
  if (!b || !map.colliders?.addBox) return out;
  const half = layout.barrierThickness / 2;
  for (const def of layout.barriers) {
    const y = map.getTerrainHeightAt(def.x, 0);
    const col = map.colliders.addBox(def.x - half, def.x + half, y - 1, y + layout.barrierHeight, b.minZ, b.maxZ, false, 'wall', { zombieBarrier: def.id });
    out.set(def.id, col);
  }
  return out;
}

/** Extremidades de un zombi, como bits de su máscara (`zLimbs` en el servidor, ZOMBIE_LIMB al cliente). */
export const ZOMBIE_LIMBS = Object.freeze({ armL: 1, armR: 2, legL: 4, legR: 8 });

/**
 * Extremidad que recibe un impacto: la del lado del golpe o, si esa ya no está, la otra. null si no es brazo ni pierna
 * o ya faltan las dos.
 * @param {string | null} zone zona de shared/hitbox.js
 * @param {number} localX lado del impacto en el marco del cuerpo (+ = su izquierda)
 * @param {number} lost máscara de las que ya perdió
 * @returns {keyof typeof ZOMBIE_LIMBS | null}
 */
export function zombieLimbHit(zone, localX, lost = 0) {
  if (zone !== 'arm' && zone !== 'leg') return null;
  const sides = localX >= 0 ? ['L', 'R'] : ['R', 'L'];
  for (const s of sides) {
    const key = /** @type {keyof typeof ZOMBIE_LIMBS} */ (zone + s);
    if (!(lost & ZOMBIE_LIMBS[key])) return key;
  }
  return null;
}

/** Piernas que le faltan (0–2). */
export const zombieLegsLost = (mask) => (mask & ZOMBIE_LIMBS.legL ? 1 : 0) + (mask & ZOMBIE_LIMBS.legR ? 1 : 0);
/** Brazos que le faltan (0–2). */
export const zombieArmsLost = (mask) => (mask & ZOMBIE_LIMBS.armL ? 1 : 0) + (mask & ZOMBIE_LIMBS.armR ? 1 : 0);

/**
 * Cuánto endurece la partida la cantidad de jugadores reales: con uno, todo vale 1 (y 0 rondas de adelanto).
 * @param {number} players jugadores humanos en la partida
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 * @returns {{ count: number, hp: number, hitDamage: number, speed: number, paceRounds: number, maxAlive: number, spawnRate: number }}
 */
export function zombieCrowdScale(players = 1, cfg = ZOMBIE_CONFIG) {
  const extra = Math.max(0, Math.floor(players) - 1);
  const pp = cfg.perPlayer;
  return {
    count: 1 + extra * pp.count,
    hp: 1 + extra * pp.hp,
    hitDamage: 1 + extra * pp.hitDamage,
    speed: Math.min(pp.speedMax, 1 + extra * pp.speed),
    paceRounds: extra * pp.paceRounds,
    maxAlive: Math.min(pp.maxAliveCap, cfg.maxAlive + extra * pp.maxAlive),
    spawnRate: 1 + extra * pp.spawnRate
  };
}
