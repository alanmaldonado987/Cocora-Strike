// shared/zombieMode.js
// Modo Zombie: supervivencia cooperativa por rondas en cualquiera de los cinco mapas. Aquí va TODO lo que se puede ajustar
// (costos, vida, tiempos, cantidades) y las reglas puras que comparten servidor (server/room/zombies.js), cliente y
// pruebas. Las barreras, las armas de pared, la caja de armas y los puestos de ventajas de cada mapa están en ZOMBIE_LAYOUTS, y las
// ventajas en ZOMBIE_PERKS; la máquina de mejora y los potenciadores (ZOMBIE_POWERUPS), más abajo.

import { dpow } from './detMath.js';

/** Mapas en que se juega: los cinco de la sala. Cada uno tiene su distribución en ZOMBIE_LAYOUTS. */
export const ZOMBIE_MAP_IDS = Object.freeze(['pueblo_atomico', 'carguero', 'castillo_san_felipe', 'cocora', 'malecon_rio']);

/**
 * Muros del modo: alto y grueso (m) de las barreras y de la cerca. Más alto de lo que se trepa (shared/physics/vault.js).
 * Cada muro va por tramos de `segment` m, cada uno a la altura del suelo que tiene debajo: así siguen el terreno del
 * Cocora y del Castillo, y en el barco bajan hasta el casco para cerrar también los pisos de abajo. `buyRange` es la
 * distancia (m) desde la que se compra una barrera o un arma. Sobre la parte que se ve, cada muro sigue `blockHeight` m
 * más como pared invisible: desde un techo o un edificio nadie lo salta sin comprarlo (la caja de choque mide
 * `barrierHeight + blockHeight`; el cliente dibuja solo `barrierHeight`).
 */
export const ZOMBIE_WALL = Object.freeze({ barrierHeight: 4, barrierThickness: 0.5, segment: 6, buyRange: 3, blockHeight: 60 });

/**
 * Distribución del modo en cada mapa (mapId -> distribución).
 *  - area: el rectángulo donde se juega. Los escenarios usan su propio `map.playBounds` (sin `area`); en los mapas
 *    grandes (Cocora, Malecón) es un pedazo del mapa y `fence` lo rodea con una cerca de tablas que no se compra.
 *  - home: el punto de la franja del centro desde donde se mira si se llega a un sitio (zombieReachable).
 *  - barriers: muros de lado a lado del área, en `at` sobre el eje `axis` ('x': muro norte-sur en x = at; 'z': muro
 *    este-oeste en z = at), que parten el área en franjas. Se empieza en la de `home`; comprar una barrera la quita
 *    entera. Como son cortes rectos, lo abierto siempre es un rectángulo y los zombis llegan en línea recta sin que la
 *    malla de navegación tenga que conocer los muros.
 *  - wallWeapons: puestos donde se compra un arma (`cost`) o, si ya se tiene, su munición (`ammoCost`).
 *  - mysteryBox: la caja de armas (un arma al azar de `boxWeapons` por `costs.mysteryBox`).
 *  - perkStations: puestos donde se compra una ventaja de ZOMBIE_PERKS.
 *  - upgradeStation: la máquina que mejora el arma que se lleva en la mano (`costs.upgrade`).
 *  - grenadeStation: donde se compran las granadas (`costs.grenades`).
 *  - reviveStation: el cartel donde se paga (`costs.revive`) para que los aliados caídos vuelvan en la siguiente oleada.
 *  - startSpots: donde empiezan los jugadores (franja de `home`).
 * Los zombis nacen en manada en cualquier sitio libre y en tierra de las franjas abiertas (el servidor lo sortea); si
 * no encuentra ninguno, en los bordes del área (zombieSpawnSpots). Cada sitio de aquí debe quedar libre y en llano:
 * test/zombieLayouts.test.js lo comprueba en los cinco mapas.
 */
export const ZOMBIE_LAYOUTS = Object.freeze({
  // Calles este-oeste en z = ±24, casas en columnas cada 24 m
  pueblo_atomico: Object.freeze({
    mapId: 'pueblo_atomico',
    home: Object.freeze({ x: 0, z: 0 }),
    fence: false,
    barriers: Object.freeze([
      Object.freeze({ id: 'este', name: 'Barrera del Este', axis: 'x', at: 24, cost: 750 }),
      Object.freeze({ id: 'oeste', name: 'Barrera del Oeste', axis: 'x', at: -24, cost: 1000 }),
      Object.freeze({ id: 'lejano_este', name: 'Barrera del Lejano Este', axis: 'x', at: 48, cost: 1250 }),
      Object.freeze({ id: 'lejano_oeste', name: 'Barrera del Lejano Oeste', axis: 'x', at: -48, cost: 1250 })
    ]),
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
    grenadeStation: Object.freeze({ x: -10, z: 30.4 }),
    reviveStation: Object.freeze({ x: 11, z: -30.5 }),
    startSpots: Object.freeze([
      Object.freeze({ x: -3, z: -24 }),
      Object.freeze({ x: 3, z: -24 }),
      Object.freeze({ x: -3, z: 24 }),
      Object.freeze({ x: 3, z: 24 })
    ])
  }),
  // La cubierta va a lo largo de z (proa en −70, popa en 70): las barreras cortan de banda a banda y bajan hasta el casco
  carguero: Object.freeze({
    mapId: 'carguero',
    home: Object.freeze({ x: 0, z: 4 }),
    fence: false,
    barriers: Object.freeze([
      Object.freeze({ id: 'proa', name: 'Barrera de Proa', axis: 'z', at: -22, cost: 750 }),
      Object.freeze({ id: 'popa', name: 'Barrera de Popa', axis: 'z', at: 22, cost: 1000 }),
      Object.freeze({ id: 'castillo_proa', name: 'Barrera del Castillo de Proa', axis: 'z', at: -42, cost: 1250 }),
      Object.freeze({ id: 'torre', name: 'Barrera de la Torre', axis: 'z', at: 46, cost: 1250 })
    ]),
    wallWeapons: Object.freeze([
      Object.freeze({ id: 'w_revolver', weapon: 'revolver', x: -12, z: -10, cost: 500, ammoCost: 250 }),
      Object.freeze({ id: 'w_smg', weapon: 'smg', x: 13, z: -12, cost: 1000, ammoCost: 500 }),
      Object.freeze({ id: 'w_shotgun', weapon: 'shotgun', x: -14, z: 30, cost: 1200, ammoCost: 600 }),
      Object.freeze({ id: 'w_carbine', weapon: 'assault_rifle', x: 14, z: 30, cost: 1500, ammoCost: 750 }),
      Object.freeze({ id: 'w_rifle', weapon: 'rifle', x: -14, z: -30, cost: 1800, ammoCost: 900 }),
      Object.freeze({ id: 'w_lmg', weapon: 'lmg_m60', x: 14, z: -30, cost: 3000, ammoCost: 1500 })
    ]),
    mysteryBox: Object.freeze({ x: -12, z: 6 }),
    perkStations: Object.freeze([
      Object.freeze({ id: 'p_revive', perk: 'revive', x: -6, z: -56 }),
      Object.freeze({ id: 'p_health', perk: 'health', x: 6, z: -56 }),
      Object.freeze({ id: 'p_damage', perk: 'damage', x: 0, z: 55 })
    ]),
    upgradeStation: Object.freeze({ x: -8, z: -48 }),
    grenadeStation: Object.freeze({ x: 12, z: 6 }),
    reviveStation: Object.freeze({ x: 4, z: -20 }),
    startSpots: Object.freeze([
      Object.freeze({ x: -8, z: 6 }),
      Object.freeze({ x: 8, z: 6 }),
      Object.freeze({ x: -3, z: 6 }),
      Object.freeze({ x: 3, z: 6 })
    ])
  }),
  // La fortaleza va a lo largo de z: se empieza en la plataforma del medio y las barreras cortan de lado a lado
  castillo_san_felipe: Object.freeze({
    mapId: 'castillo_san_felipe',
    home: Object.freeze({ x: -18, z: -24 }),
    fence: false,
    barriers: Object.freeze([
      Object.freeze({ id: 'norte', name: 'Barrera del Norte', axis: 'z', at: -60, cost: 750 }),
      Object.freeze({ id: 'sur', name: 'Barrera del Sur', axis: 'z', at: 60, cost: 1000 }),
      Object.freeze({ id: 'lejano_norte', name: 'Barrera del Lejano Norte', axis: 'z', at: -120, cost: 1250 }),
      Object.freeze({ id: 'lejano_sur', name: 'Barrera del Lejano Sur', axis: 'z', at: 120, cost: 1250 })
    ]),
    wallWeapons: Object.freeze([
      Object.freeze({ id: 'w_revolver', weapon: 'revolver', x: -27, z: -36, cost: 500, ammoCost: 250 }),
      Object.freeze({ id: 'w_smg', weapon: 'smg', x: -9, z: -12, cost: 1000, ammoCost: 500 }),
      Object.freeze({ id: 'w_shotgun', weapon: 'shotgun', x: 0, z: -78, cost: 1200, ammoCost: 600 }),
      Object.freeze({ id: 'w_carbine', weapon: 'assault_rifle', x: 6, z: -108, cost: 1500, ammoCost: 750 }),
      Object.freeze({ id: 'w_rifle', weapon: 'rifle', x: 60, z: 42, cost: 1800, ammoCost: 900 }),
      Object.freeze({ id: 'w_lmg', weapon: 'lmg_m60', x: 0, z: 66, cost: 3000, ammoCost: 1500 })
    ]),
    mysteryBox: Object.freeze({ x: -12, z: -54 }),
    perkStations: Object.freeze([
      Object.freeze({ id: 'p_revive', perk: 'revive', x: -27, z: -18 }),
      Object.freeze({ id: 'p_health', perk: 'health', x: -39, z: 72 }),
      Object.freeze({ id: 'p_damage', perk: 'damage', x: 6, z: 126 })
    ]),
    upgradeStation: Object.freeze({ x: 18, z: -126 }),
    grenadeStation: Object.freeze({ x: 0, z: -54 }),
    reviveStation: Object.freeze({ x: -21, z: -42 }),
    startSpots: Object.freeze([
      Object.freeze({ x: -24, z: -27 }),
      Object.freeze({ x: -12, z: -27 }),
      Object.freeze({ x: -24, z: -21 }),
      Object.freeze({ x: -12, z: -21 })
    ])
  }),
  // Salento: la calle del pueblo (z = 12, casas a los dos lados entre x = 100 y 180) y la plaza del árbol al oeste
  cocora: Object.freeze({
    mapId: 'cocora',
    area: Object.freeze({ minX: 20, maxX: 200, minZ: -60, maxZ: 84 }),
    home: Object.freeze({ x: 124, z: 12 }),
    fence: true,
    barriers: Object.freeze([
      Object.freeze({ id: 'oeste', name: 'Barrera del Oeste', axis: 'x', at: 96, cost: 750 }),
      Object.freeze({ id: 'este', name: 'Barrera del Este', axis: 'x', at: 152, cost: 1000 }),
      Object.freeze({ id: 'plaza', name: 'Barrera de la Plaza', axis: 'x', at: 48, cost: 1250 })
    ]),
    wallWeapons: Object.freeze([
      Object.freeze({ id: 'w_revolver', weapon: 'revolver', x: 106.5, z: 10, cost: 500, ammoCost: 250 }),
      Object.freeze({ id: 'w_smg', weapon: 'smg', x: 136, z: 15, cost: 1000, ammoCost: 500 }),
      Object.freeze({ id: 'w_shotgun', weapon: 'shotgun', x: 160, z: 9, cost: 1200, ammoCost: 600 }),
      Object.freeze({ id: 'w_carbine', weapon: 'assault_rifle', x: 172, z: 15, cost: 1500, ammoCost: 750 }),
      Object.freeze({ id: 'w_rifle', weapon: 'rifle', x: 88, z: 9, cost: 1800, ammoCost: 900 }),
      Object.freeze({ id: 'w_lmg', weapon: 'lmg_m60', x: 77, z: 15, cost: 3000, ammoCost: 1500 })
    ]),
    mysteryBox: Object.freeze({ x: 144, z: 15 }),
    perkStations: Object.freeze([
      Object.freeze({ id: 'p_revive', perk: 'revive', x: 100, z: 15 }),
      Object.freeze({ id: 'p_health', perk: 'health', x: 184, z: 12 }),
      Object.freeze({ id: 'p_damage', perk: 'damage', x: 70, z: -30 })
    ]),
    upgradeStation: Object.freeze({ x: 30, z: 40 }),
    grenadeStation: Object.freeze({ x: 110, z: 15 }),
    reviveStation: Object.freeze({ x: 130, z: 9 }),
    startSpots: Object.freeze([
      Object.freeze({ x: 118, z: 11 }),
      Object.freeze({ x: 124, z: 11 }),
      Object.freeze({ x: 118, z: 13 }),
      Object.freeze({ x: 124, z: 13 })
    ])
  }),
  // Manzanas de la ciudad, del lado de tierra del río: calles en diagonal (el mapa va girado 45°) entre edificios
  malecon_rio: Object.freeze({
    mapId: 'malecon_rio',
    area: Object.freeze({ minX: -190, maxX: -30, minZ: 250, maxZ: 410 }),
    home: Object.freeze({ x: -110, z: 330 }),
    fence: true,
    barriers: Object.freeze([
      Object.freeze({ id: 'oeste', name: 'Barrera del Oeste', axis: 'x', at: -140, cost: 750 }),
      Object.freeze({ id: 'este', name: 'Barrera del Este', axis: 'x', at: -80, cost: 1000 }),
      Object.freeze({ id: 'norte', name: 'Barrera del Norte', axis: 'z', at: 290, cost: 1250 }),
      Object.freeze({ id: 'sur', name: 'Barrera del Sur', axis: 'z', at: 370, cost: 1250 })
    ]),
    wallWeapons: Object.freeze([
      Object.freeze({ id: 'w_revolver', weapon: 'revolver', x: -130, z: 310, cost: 500, ammoCost: 250 }),
      Object.freeze({ id: 'w_smg', weapon: 'smg', x: -90, z: 350, cost: 1000, ammoCost: 500 }),
      Object.freeze({ id: 'w_shotgun', weapon: 'shotgun', x: -59.5, z: 331, cost: 1200, ammoCost: 600 }),
      Object.freeze({ id: 'w_carbine', weapon: 'assault_rifle', x: -160, z: 330, cost: 1500, ammoCost: 750 }),
      Object.freeze({ id: 'w_rifle', weapon: 'rifle', x: -110, z: 270, cost: 1800, ammoCost: 900 }),
      Object.freeze({ id: 'w_lmg', weapon: 'lmg_m60', x: -110, z: 390, cost: 3000, ammoCost: 1500 })
    ]),
    mysteryBox: Object.freeze({ x: -100, z: 321 }),
    perkStations: Object.freeze([
      Object.freeze({ id: 'p_revive', perk: 'revive', x: -125.5, z: 337.5 }),
      Object.freeze({ id: 'p_health', perk: 'health', x: -50, z: 360 }),
      Object.freeze({ id: 'p_damage', perk: 'damage', x: -170, z: 300 })
    ]),
    upgradeStation: Object.freeze({ x: -60, z: 270 }),
    grenadeStation: Object.freeze({ x: -120, z: 320 }),
    reviveStation: Object.freeze({ x: -100, z: 340 }),
    startSpots: Object.freeze([
      Object.freeze({ x: -113, z: 327 }),
      Object.freeze({ x: -107, z: 327 }),
      Object.freeze({ x: -113, z: 333 }),
      Object.freeze({ x: -107, z: 333 })
    ])
  })
});

/** La distribución del Pueblo atómico: la de siempre, y la que se usa cuando el mapa elegido no tiene la suya. */
export const ZOMBIE_LAYOUT = ZOMBIE_LAYOUTS.pueblo_atomico;

/**
 * La distribución del mapa, o la del Pueblo atómico si ese mapa no se juega en este modo (el servidor hace lo mismo y
 * entonces juega en el Pueblo).
 * @param {unknown} mapId
 * @returns {typeof ZOMBIE_LAYOUT}
 */
export function zombieLayoutFor(mapId) {
  const layouts = /** @type {Record<string, typeof ZOMBIE_LAYOUT>} */ (/** @type {unknown} */ (ZOMBIE_LAYOUTS));
  return (typeof mapId === 'string' && layouts[mapId]) || ZOMBIE_LAYOUT;
}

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
 * Jefes: al limpiar la ronda sale uno, por turnos (ronda 1 el primero…) y cada vuelta más duro. Todos corren, saltan
 * cercas y tumban las casas que tocan; `ability` es lo propio de cada uno (ZOMBIE_CONFIG.boss):
 *  - slam: pisotón que hiere a todos los que tiene cerca.   - leap: embiste de un salto desde lejos.
 *  - summon: llama manadas de zombis.                        - regen: se cura si lo dejan de herir.
 * `character` es su cuerpo (dibujado `scale` veces más grande) y `hp`, `speed` (m/s) y `hit`, lo de la ronda 1.
 */
export const ZOMBIE_BOSSES = Object.freeze([
  Object.freeze({ id: 'mohan', name: 'El Mohán', character: 'zombi5', scale: 1.7, hp: 2400, speed: 7.4, hit: 70, ability: 'slam' }),
  Object.freeze({ id: 'patasola', name: 'La Patasola', character: 'zombi2', scale: 1.45, hp: 1800, speed: 9, hit: 60, ability: 'leap' }),
  Object.freeze({ id: 'sombreron', name: 'El Sombrerón', character: 'zombi3', scale: 1.55, hp: 2200, speed: 7.8, hit: 65, ability: 'summon' }),
  Object.freeze({ id: 'madremonte', name: 'La Madremonte', character: 'zombi4', scale: 1.6, hp: 2600, speed: 7.6, hit: 70, ability: 'regen' }),
  Object.freeze({ id: 'silbon', name: 'El Silbón', character: 'zombi6', scale: 1.9, hp: 2000, speed: 9.4, hit: 75, ability: 'leap' }),
  Object.freeze({ id: 'descabezado', name: 'El Descabezado', character: 'zombi7', scale: 1.8, hp: 3000, speed: 8, hit: 85, ability: 'slam' })
]);

/** Final del id del jefe de una ronda (`zombie_<ronda>_jefe`): así lo reconoce el cliente. */
export const ZOMBIE_BOSS_SUFFIX = '_jefe';

/**
 * ¿Es el id de un zombi? El servidor los nombra `zombie_…`; el cliente los reconoce así.
 * @param {unknown} id
 */
/**
 * Zombis de cuatro patas (perros y criaturas): modelo con esqueleto de cuadrúpedo y sus propios clips
 * (client/assets/models/zombies/<id>_rig.glb, client/js/player/zombieBeast.js), no el cuerpo del soldado. El servidor
 * los trata como un zombi corriente con estas diferencias, por su id en `ZOMBIE_CONFIG.characters`:
 *  - `hitScale`: el cuerpo que reciben los tiros es el de una persona a esa escala (el alto del modelo), como el jefe;
 *  - `speed`, `hp` y `hit`: por cuánto se multiplica lo de la ronda;
 *  - no pierden extremidades (no tienen los huesos del soldado).
 * Su tamaño al dibujarlos es el `size` de su modelo en `COCORA_MODELS` (client/js/world/cocoraAssets.js).
 */
export const ZOMBIE_BEASTS = Object.freeze({
  zombi_grimfang: Object.freeze({ hitScale: 0.8, speed: 1.35, hp: 0.6, hit: 0.75 }), // perro
  zombi_acechador: Object.freeze({ hitScale: 0.9, speed: 1.25, hp: 0.8, hit: 0.9 }), // acechador a cuatro patas
  zombi_criatura: Object.freeze({ hitScale: 0.9, speed: 1.2, hp: 0.9, hit: 1.0 }) // criatura encorvada
});

/** ¿Ese cuerpo de zombi es una bestia de cuatro patas? */
export const isZombieBeast = (character) => Object.hasOwn(ZOMBIE_BEASTS, String(character));

export const isZombieId = (id) => String(id).startsWith('zombie_');

/**
 * El jefe de una ronda, ya con lo que le suma la ronda y la cantidad de jugadores.
 * @param {number} round
 * @param {number} [players]
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function zombieBossForRound(round, players = 1, cfg = ZOMBIE_CONFIG) {
  const r = Math.max(1, Math.floor(round));
  const def = ZOMBIE_BOSSES[(r - 1) % ZOMBIE_BOSSES.length];
  const extra = Math.max(0, Math.floor(players) - 1);
  const b = cfg.boss;
  return {
    ...def,
    hp: Math.round(def.hp * (1 + b.hpPerRound * (r - 1)) * (1 + extra * cfg.perPlayer.bossHp)),
    hit: def.hit * (1 + b.hitPerRound * (r - 1)),
    speed: Math.min(b.speedMax, def.speed * (1 + b.speedPerRound * (r - 1)))
  };
}

/**
 * Cuántos zombis trae una manada. `roll` (0..1) la sortea entre el mínimo y el máximo.
 * @param {number} round
 * @param {number} [roll]
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function zombiePackSize(round, roll = 0, cfg = ZOMBIE_CONFIG) {
  const k = cfg.pack;
  const r = Math.max(1, Math.floor(round));
  return Math.min(k.maxSize, Math.floor(k.min + (k.max - k.min + 1) * roll + (r - 1) * k.perRound));
}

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
  /** Hora de la partida: de noche, con la niebla y la luz tenue del modo. */
  timeOfDay: 'night',

  // ---- Rondas y oleadas ----
  /** Cada ronda llega en `wavesPerRound` oleadas; tras la última sale el jefe. Entre oleadas hay `waveBreakMs` para
   *  comprar y, tras el jefe, `roundBreakMs` (ms). Quien cae solo vuelve si un aliado paga el cartel de revivir. */
  wavesPerRound: 3,
  waveBreakMs: 12000,
  roundBreakMs: 25000,
  /** Espera al empezar la partida antes de la ronda 1 (ms). */
  firstRoundDelayMs: 10000,
  /** Zombis vivos a la vez; el resto de la ronda espera en cola. */
  maxAlive: 36,
  /** Tiempo entre una manada y la siguiente (ms): baja con la ronda hasta el mínimo. */
  spawnIntervalMs: 3600,
  spawnIntervalDecay: 0.92,
  spawnIntervalMinMs: 1000,
  /** Una manada nace entre estas distancias del jugador más cercano (m): ni encima ni a un minuto de camino. */
  spawnMinDist: 15,
  spawnMaxDist: 46,
  /** Manadas: salen juntos de `min` a `max` zombis (más `perRound` por ronda, hasta `maxSize`) en un sitio al azar, a
   *  menos de `radius` m de su centro. */
  pack: Object.freeze({ min: 4, max: 7, perRound: 0.5, maxSize: 14, radius: 3.5 }),

  // ---- Zombis ----
  /** Vida: baseHp en la ronda 1, +hpPerRound por ronda hasta hpLinearUntil; después ×hpGrowth por ronda. */
  baseHp: 160,
  hpPerRound: 125,
  hpLinearUntil: 9,
  hpGrowth: 1.12,
  /** Velocidad (m/s): caminan, trotan (desde jogFromRound) y corren (desde sprintFromRound). Corriendo ganan
   *  sprintSpeedPerRound por ronda hasta sprintSpeedMax. */
  walkSpeed: 3.6,
  jogSpeed: 5.6,
  sprintSpeed: 7.4,
  jogFromRound: 2,
  sprintFromRound: 5,
  sprintSpeedPerRound: 0.1,
  sprintSpeedMax: 8.4,
  /** Golpe: hitDamageStart en la ronda 1 y hitDamagePerRound más por ronda, hasta hitDamage. Alcance (m) y tiempo
   *  entre golpes (ms). Con 100 de vida, al principio aguantas cinco golpes; desde la ronda 6, dos. */
  hitDamageStart: 20,
  hitDamagePerRound: 6,
  hitDamage: 50,
  hitRange: 1.3,
  hitCooldownMs: 650,
  /** Respiro de quien recibe un golpe (ms): rodeado por la manada, no le pegan todos a la vez (al jefe no lo frena). */
  hitGraceMs: 400,
  /** Trepan: si su presa está a más de climbMinHeight m por encima, suben por lo que tengan delante (un árbol, una
   *  jardinera, el muro de una casa) a climbSpeed m/s. Pegados a ella, a menos de climbReach m; hasta climbFar m, cuando lo
   *  que les cierra el paso remata a la altura de la presa o más abajo (el techo donde está subida). */
  climbMinHeight: 1.3,
  climbReach: 3,
  climbFar: 12,
  climbSpeed: 4.2,
  /**
   * Cuerpos con que se dibujan los zombis, repartidos al azar: los de dos piernas van en `ZOMBIE_BODY_VARIANTS`
   * (client/js/player/characterModels.js) y andan con los clips del soldado; los de cuatro patas, en `ZOMBIE_BEASTS`.
   */
  characters: Object.freeze([
    'zombi1', 'zombi2', 'zombi3', 'zombi4', 'zombi5', 'zombi6', 'zombi7',
    // Modelos de la comunidad de Meshy (tools/build_meshy_character.mjs --sin-dedos)
    'zombi_ejecutivo', 'zombi_terror', 'zombi_enfermera', 'zombi_errante', 'zombi_fauces', 'zombi_espectro', 'zombi_segador',
    'zombi_doctor', 'zombi_caminante', 'zombi_desposada', 'zombi_policia', 'zombi_hongo', 'zombi_primero',
    // De cuatro patas (tools/build_zombie_beasts.mjs)
    'zombi_grimfang', 'zombi_acechador', 'zombi_criatura'
  ]),

  // ---- Jugadores ----
  startPoints: 500,
  startWeapon: 'pistol',
  /** Balas de reserva de la pistola inicial. Se empieza solo con la pistola (y el machete): sin granadas. */
  startReserveAmmo: 32,
  startGrenades: 0,
  /** Granadas: se compran en su puesto (`layout.grenadeStation`, `costs.grenades`), de a `grenadePack` y hasta `grenadeMax`. */
  startGrenadeType: 'v2:granada-fragmentacion',
  grenadePack: 2,
  grenadeMax: 4,
  playerHp: 100,
  /** La vida vuelve sola tras este tiempo sin recibir golpes (ms), a este ritmo (vida por segundo). */
  regenDelayMs: 6500,
  regenPerSec: 30,

  // ---- Puntos ----
  points: Object.freeze({
    hit: 10,
    killBody: 60,
    killHead: 100,
    killMelee: 130,
    repairBoard: 10
  }),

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
    /** Vida del jefe de la ronda: esta parte más por jugador extra. */
    bossHp: 0.6,
    /** Vida y golpe de cada zombi: esta parte más por jugador extra. */
    hp: 0.25,
    hitDamage: 0.1,
    /** Velocidad: esta parte más por jugador extra, hasta `speedMax` veces la de la ronda. */
    speed: 0.05,
    speedMax: 1.25,
    /** El paso (trote, carrera) llega estas rondas antes por jugador extra. */
    paceRounds: 1,
    /** Zombis vivos a la vez: estos más por jugador extra, hasta `maxAliveCap`. */
    maxAlive: 10,
    maxAliveCap: 72,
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

  // ---- Jefe: al caer el último zombi de la ronda sale uno de ZOMBIE_BOSSES ----
  boss: Object.freeze({
    /** Espera entre el último zombi y la llegada del jefe (ms). */
    delayMs: 3500,
    /** Por cada ronda: esta parte más de vida y de golpe, y esta de velocidad (hasta `speedMax` m/s). */
    hpPerRound: 0.4,
    hitPerRound: 0.08,
    speedPerRound: 0.025,
    speedMax: 10.4,
    hitRange: 2.1,
    hitCooldownMs: 850,
    /** Salta con esta velocidad (m/s): pasa cercas y sube a los techos bajos. */
    jumpVelocity: 13,
    /** Tumba la casa que tenga a esta distancia (m): la deja en escombros y se puede pasar por encima. */
    breakRadius: 1.6,
    /** Un tiro a la cabeza le hace este múltiplo de daño (no lo mata), y el Tiro Mortal, este. La Dinamita le quita
     *  esta parte de su vida. */
    headshotMult: 2,
    instaKillMult: 3,
    nukeFraction: 0.2,
    /** Puntos para cada jugador en pie cuando cae. */
    points: 1000,
    /** Pisotón: cada `slamEveryMs`, daño `slamDamage` a quien esté a menos de `slamRadius` m (cae con la distancia), y
     *  caen las casas de ese círculo. */
    slamEveryMs: 6500,
    slamRadius: 6.5,
    slamDamage: 45,
    /** Embestida: cada `leapEveryMs`, si su presa está entre `leapMin` y `leapMax` m, salta hacia ella a `leapSpeed` m/s. */
    leapEveryMs: 4200,
    leapMin: 6,
    leapMax: 18,
    leapSpeed: 15,
    leapMs: 900,
    /** Llamado: cada `summonEveryMs` trae una manada de `summonCount` zombis. */
    summonEveryMs: 9000,
    summonCount: 4,
    /** Se cura esta parte de su vida por segundo si lleva `regenDelayMs` sin recibir daño. */
    regenPerSec: 0.03,
    regenDelayMs: 3000,
    /** Lanzamiento (todos los jefes, además de lo suyo): cada `throwEveryMs`, si su presa está entre `throwMin` y
     *  `throwMax` m, se para, levanta una piedra, un terrón o un trozo de casa caída (`throwWindupMs`) y lo arroja en
     *  arco con gravedad `throwGravity`. Vuela `throwFlightBaseS` más `throwFlightPerM` por metro (hasta
     *  `throwFlightMaxS`). Hace `throwDamage` a quien toque (a menos de `throwHitRadius` m) y, al caer, hasta
     *  `throwSplashDamage` a quien esté a menos de `throwSplashRadius` m. Apunta a donde va a estar su presa. */
    throwEveryMs: 3600,
    throwMin: 7,
    throwMax: 40,
    throwWindupMs: 750,
    throwGravity: 18,
    throwFlightBaseS: 0.55,
    throwFlightPerM: 0.03,
    throwFlightMaxS: 1.6,
    throwDamage: 42,
    throwHitRadius: 1.1,
    throwSplashRadius: 3,
    throwSplashDamage: 18,
    /** Arroja un trozo de casa si hay una casa caída a menos de esto (m) de él. */
    throwDebrisNear: 25
  }),

  // ---- Costos: la caja de armas y la máquina de mejora ----
  costs: Object.freeze({
    mysteryBox: 950,
    upgrade: 5000,
    grenades: 400,
    /** Revivir a todos los aliados caídos (vuelven al empezar la siguiente oleada). */
    revive: 2500
  })
});

/**
 * Zombis de una ronda: doce en la primera y muchas manadas desde la 10. Crece con el cuadrado de la ronda y
 * con los jugadores.
 * @param {number} round
 * @param {number} [players]
 */
export function zombiesForRound(round, players = 1) {
  const r = Math.max(1, Math.floor(round));
  const base = 8 + r * 3.5 + 0.4 * r * r;
  return Math.round(base * zombieCrowdScale(players).count);
}

/**
 * Zombis de la oleada `wave` (1..waves) de una ronda de `total`: cada oleada trae algo más que la anterior (pesos
 * waves + 1, waves + 2…) y entre todas suman `total`.
 * @param {number} total
 * @param {number} wave
 * @param {number} [waves]
 */
export function zombiesForWave(total, wave, waves = ZOMBIE_CONFIG.wavesPerRound) {
  const w = Math.max(1, Math.min(waves, Math.floor(wave)));
  const sum = waves * waves + (waves * (waves + 1)) / 2;
  const upTo = (k) => k * waves + (k * (k + 1)) / 2;
  return Math.round((total * upTo(w)) / sum) - Math.round((total * upTo(w - 1)) / sum);
}

/**
 * Vida de un zombi en la ronda.
 * @param {number} round
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function zombieHpForRound(round, cfg = ZOMBIE_CONFIG) {
  const r = Math.max(1, Math.floor(round));
  const linear = cfg.baseHp + cfg.hpPerRound * (Math.min(r, cfg.hpLinearUntil) - 1);
  return r <= cfg.hpLinearUntil ? linear : Math.round(linear * dpow(cfg.hpGrowth, r - cfg.hpLinearUntil));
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
  if (first && roll < 0.34) return cfg.jogSpeed;
  return Math.min(cfg.sprintSpeedMax, cfg.sprintSpeed + cfg.sprintSpeedPerRound * (Math.floor(round) - cfg.sprintFromRound));
}

/**
 * Daño del golpe de un zombi en la ronda: flojo al principio, completo desde la ronda 6.
 * @param {number} round
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function zombieHitForRound(round, cfg = ZOMBIE_CONFIG) {
  const r = Math.max(1, Math.floor(round));
  return Math.min(cfg.hitDamage, cfg.hitDamageStart + cfg.hitDamagePerRound * (r - 1));
}

/**
 * Tiempo entre zombis en la ronda (ms).
 * @param {number} round
 * @param {typeof ZOMBIE_CONFIG} [cfg]
 */
export function spawnIntervalForRound(round, cfg = ZOMBIE_CONFIG) {
  return Math.max(cfg.spawnIntervalMinMs, Math.round(cfg.spawnIntervalMs * dpow(cfg.spawnIntervalDecay, Math.max(1, round) - 1)));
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
 * El rectángulo donde se juega: el `area` de la distribución o, en un escenario, su `playBounds`.
 * @param {any} map
 * @param {typeof ZOMBIE_LAYOUT} [layout]
 * @returns {{ minX: number, maxX: number, minZ: number, maxZ: number } | null}
 */
export function zombieArea(map, layout = zombieLayoutFor(map?.mapId)) {
  const a = /** @type {any} */ (layout).area ?? map?.playBounds;
  return a ? { minX: a.minX, maxX: a.maxX, minZ: a.minZ, maxZ: a.maxZ } : null;
}

/**
 * ¿Se llega a (x, z) desde la franja de `home`? Sí, si están abiertas todas las barreras que hay en medio: cada barrera
 * cerrada tapa el lado del área que queda del otro lado de su muro.
 * @param {number} x
 * @param {number} z
 * @param {{ has(id: string): boolean }} opened ids de las barreras compradas
 * @param {typeof ZOMBIE_LAYOUT} [layout]
 */
export function zombieReachable(x, z, opened, layout = ZOMBIE_LAYOUT) {
  for (const b of layout.barriers) {
    if (opened.has(b.id)) continue;
    const c = b.axis === 'x' ? x : z;
    const h = b.axis === 'x' ? layout.home.x : layout.home.z;
    if ((b.at > h && c >= b.at) || (b.at < h && c <= b.at)) return false;
  }
  return true;
}

/** Cada cuántos metros va un sitio de aparición de reserva por el borde del área, y a cuánto del borde. */
const SPAWN_SPOT_STEP = 12;
const SPAWN_SPOT_INSET = 2;

/**
 * Sitios de reserva donde puede nacer un zombi, por los cuatro bordes del área: { x, z }[]. Solo se usan si el sorteo
 * no encuentra un sitio libre en las franjas abiertas.
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} area
 */
export function zombieSpawnSpots(area) {
  const out = [];
  const [x0, x1, z0, z1] = [area.minX + SPAWN_SPOT_INSET, area.maxX - SPAWN_SPOT_INSET, area.minZ + SPAWN_SPOT_INSET, area.maxZ - SPAWN_SPOT_INSET];
  for (let x = x0; x <= x1; x += SPAWN_SPOT_STEP) out.push({ x, z: z0 }, { x, z: z1 });
  for (let z = z0 + SPAWN_SPOT_STEP; z <= z1 - SPAWN_SPOT_STEP; z += SPAWN_SPOT_STEP) out.push({ x: x0, z }, { x: x1, z });
  return out;
}

/**
 * Los tramos de un muro recto (una barrera o un lado de la cerca) de `from` a `to` sobre el eje `axis` en `at`: cajas
 * `[minX, maxX, minY, maxY, minZ, maxZ]` de `ZOMBIE_WALL.segment` m, cada una desde un metro bajo el terreno más bajo de
 * su tramo hasta `barrierHeight + blockHeight` m sobre el suelo más alto (lo que se ve y la pared invisible de encima).
 * Servidor y cliente hacen la misma cuenta.
 * @param {any} map mapa con getTerrainHeightAt y, si tiene pisos, getGroundHeightAt
 * @param {'x' | 'z'} axis
 * @param {number} at
 * @param {number} from
 * @param {number} to
 * @returns {number[][]}
 */
export function zombieWallBoxes(map, axis, at, from, to) {
  const ground = typeof map.getGroundHeightAt === 'function' ? (/** @type {number} */ x, /** @type {number} */ z) => map.getGroundHeightAt(x, z) : (/** @type {number} */ x, /** @type {number} */ z) => map.getTerrainHeightAt(x, z);
  const half = ZOMBIE_WALL.barrierThickness / 2;
  const count = Math.max(1, Math.ceil((to - from) / ZOMBIE_WALL.segment));
  const step = (to - from) / count;
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = from + step * i;
    const b = i === count - 1 ? to : from + step * (i + 1);
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of [a, (a + b) / 2, b]) {
      const [x, z] = axis === 'x' ? [at, c] : [c, at];
      lo = Math.min(lo, map.getTerrainHeightAt(x, z));
      hi = Math.max(hi, ground(x, z));
    }
    const minY = lo - 1;
    const maxY = hi + ZOMBIE_WALL.barrierHeight + ZOMBIE_WALL.blockHeight;
    out.push(axis === 'x' ? [at - half, at + half, minY, maxY, a, b] : [a, b, minY, maxY, at - half, at + half]);
  }
  return out;
}

/**
 * Los muros del modo en el mapa: las cajas de cada barrera (de lado a lado del área) y, si la distribución lleva cerca,
 * las de sus cuatro lados (id 'cerca').
 * @param {any} map
 * @param {typeof ZOMBIE_LAYOUT} layout
 * @returns {{ id: string, boxes: number[][] }[]}
 */
export function zombieWalls(map, layout = zombieLayoutFor(map?.mapId)) {
  const area = zombieArea(map, layout);
  if (!area) return [];
  const out = [];
  for (const b of layout.barriers) {
    const [from, to] = b.axis === 'x' ? [area.minZ, area.maxZ] : [area.minX, area.maxX];
    out.push({ id: b.id, boxes: zombieWallBoxes(map, b.axis, b.at, from, to) });
  }
  if (layout.fence) {
    const t = ZOMBIE_WALL.barrierThickness / 2;
    out.push({
      id: 'cerca',
      boxes: [
        ...zombieWallBoxes(map, 'x', area.minX - t, area.minZ - 2 * t, area.maxZ + 2 * t),
        ...zombieWallBoxes(map, 'x', area.maxX + t, area.minZ - 2 * t, area.maxZ + 2 * t),
        ...zombieWallBoxes(map, 'z', area.minZ - t, area.minX, area.maxX),
        ...zombieWallBoxes(map, 'z', area.maxZ + t, area.minX, area.maxX)
      ]
    });
  }
  return out;
}

/**
 * Pone en el mapa los muros del modo (barreras y cerca). Lo llaman el servidor y el cliente con el mismo mapa: el
 * choque es idéntico en los dos. Abrir una barrera es `collider.enabled = false` en cada una de sus cajas.
 * @param {any} map mapa (colliders, getTerrainHeightAt)
 * @param {typeof ZOMBIE_LAYOUT} [layout]
 * @returns {Map<string, any[]>} id de la barrera (o 'cerca') -> sus cajas de colisión
 */
export function addZombieBarriers(map, layout = zombieLayoutFor(map?.mapId)) {
  const out = new Map();
  if (!map.colliders?.addBox) return out;
  for (const wall of zombieWalls(map, layout)) {
    const meta = wall.id === 'cerca' ? { zombieFence: true } : { zombieBarrier: wall.id };
    const cols = wall.boxes.map(([x0, x1, y0, y1, z0, z1]) => map.colliders.addBox(x0, x1, y0, y1, z0, z1, false, 'wall', meta));
    out.set(wall.id, cols);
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
