// server/room/bots.js
// IA de bots: navegación, visión y toma de decisiones.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { DOWNED_CRAWL_SPEED } from '../../shared/downed.js';
import {
  SWIM_CONFIG,
  PLAYER_RADIUS,
  PLAYER_EYE_HEIGHT,
  WEAPONS,
  FIREARM_SLOTS,
  HEAVY_WEAPON_IDS,
  THROWABLE_WEAPON_ID,
  EXPLOSIVES,
  BOT_DIFFICULTIES,
  BOT_AI_CONFIG,
  PARACHUTE_CONFIG,
  HEAL_CONFIG,
  healDurationMs,
  DEPLOY_CONFIG,
  computeFallDamage,
  FALL_DAMAGE_CONFIG,
  computeTargetDescentSpeed,
  getRiverCenterWorldX,
  getWaterDepthAt,
  getSwimFloatY,
  isSwimmingAt,
  applyEntitySeparation,
  stepCharacterPhysics,
  senseObstacleAhead,
  hasLineOfSight,
  hasCapsuleClearance,
  isMaleconMapId,
  PLAYER_HEIGHT,
  MOVE_MODE,
  PLAYER_STATE
} from '../../shared/mapData.js';
import { normalizeAngle } from './constants.js';
import { isAlly } from '../../shared/teamMode.js';
import { bodyPoint } from '../../shared/hitbox.js';
import { bulletDropAt, bulletTimeOfFlight } from '../../shared/ballistics.js';
import { shieldRaisedWith, SHIELD_FRONT_SPEED } from '../../shared/shield.js';
import { riverLedgeExit } from '../../shared/map/maleconRiverWall.js';
import { nextNavWaypoint, isFinalNavLeg, NAV_PATHS_PER_TICK, NAV_CORNER_SLOW_M, NAV_CORNER_SPEED } from './botNav.js';
import { botCanCarryGun, hasGivenUp, noteChase, CHASE_PATIENCE_SEC, CHASE_PATIENCE_NAV_SEC } from './botLoot.js';
import { BotCrowd } from '../nav/botCrowd.js';

// Armas que un bot empuña y dispara: las de fuego y las pesadas (los lanzables se lanzan aparte)
const BOT_GUN_TYPES = new Set([...FIREARM_SLOTS, ...HEAVY_WEAPON_IDS]);
const BOT_THROW_COOLDOWN_MS = 7000;
const _botEyeVec = { x: 0, y: 0, z: 0 };
const _botTargetProbe = { x: 0, y: 0, z: 0 };
const _botShotOrigin = { x: 0, y: 0, z: 0 };
const _botShotDir = { x: 0, y: 0, z: 0 };
/** Distancias (m) a las que un bot considera lanzar una granada. */
const BOT_GRENADE_MIN_M = 9;
const BOT_GRENADE_MAX_M = 26;
/** Tras perder de vista a un enemigo, durante este tiempo (ms) puede lanzar a su última posición. */
const BOT_GRENADE_LOST_MS = 3000;
const _botAim = { x: 0, y: 0, z: 0 };
/**
 * Dispersión de la puntería de los bots (fracción de la distancia, por la de su dificultad). Con las cápsulas pegadas al
 * cuerpo aciertan lo mismo que antes contra el cilindro ancho (era 0.055).
 */
const BOT_AIM_JITTER = 0.028;
const _steerOut = { yaw: 0, shouldJump: false };
/** Caída que un bot nunca da a propósito (m): casi letal. Las moderadas (un techo de 3 pisos) sí, con su daño. */
const BOT_MAX_VOLUNTARY_DROP_M = FALL_DAMAGE_CONFIG.severeFallHeight * 0.9;
const BOT_LEDGE_PROBE_M = 0.8;
const BOT_LEDGE_PROBE_STEPS = 4;
/** Aterrizaje: intentos para encontrar suelo y altura máxima (m) de lo que haya encima del terreno (techo bajo sí). */
const BOT_LANDING_TRIES = 8;
const BOT_LANDING_MAX_RISE_M = 8;
/** Un punto está encerrado si andando no se aleja esto (m); el mayor recinto cerrado del Malecón mide unos 25 m. */
const ENCLOSED_REACH_M = 30;
/** Esa búsqueda: velocidad (m/s), casilla (m), ticks de cada paso, rumbos y tope de casillas (en campo abierto sale con unas 30). */
const ENCLOSED_SPEED = 6;
const ENCLOSED_CELL_M = 1.2;
const ENCLOSED_STEP_TICKS = 5;
const ENCLOSED_DIRS = 8;
const ENCLOSED_MAX_CELLS = 150;

// ==================== GRAN MALECÓN: EL RÍO ====================
// El río Magdalena y los caños hacen daño a quien nada (server/room/swimming.js): los bots no se tiran al agua salvo
// persiguiendo a alguien que nada, sus destinos en el agua se corren a tierra firme y, si caen, nadan a la orilla
// trepable más cercana y salen trepando como el jugador (hasta SWIM_CLIMB_MAX sobre el agua, por encima de barandas
// bajas).
const SWIM_CLIMB_MAX = 2.4;
const SWIM_CLIMB_REACH = Object.freeze([0.8, 1.3, 1.9, 2.5]);
const SWIM_CLIMB_OVER_MAX = 1.35;
/** Destino en el agua corrido a tierra: se recalcula como mucho cada este tiempo (ms). */
const DRY_GOAL_CACHE_MS = 1500;
/** Salida del agua: se busca en anillos hasta este radio (m) y se recalcula cada este tiempo (ms). */
const WATER_EXIT_MAX_R = 40;
const WATER_EXIT_CACHE_MS = 700;
const RING_DIRS = 16;
/**
 * Borde de un puente, por fuera de la baranda: pasos (m) que se prueban para volver al tablero por encima de ella, y
 * hasta dónde (m) se busca el agua del otro lado.
 */
const BRIDGE_RIM_REACH = Object.freeze([1.6, 2, 2.4, 2.8]);
const BRIDGE_RIM_WATER_M = 1.2;
/** Persigue a quien nada (y se mete al agua) solo con al menos esta vida. */
const CHASE_SWIMMER_MIN_HP = 60;

/**
 * ¿Agua donde se nada en (x, z)? (sin tablero de puente u otra superficie pisable por encima del agua)
 * @param {any} map
 */
export function isWetSpot(map, x, z) {
  if (getWaterDepthAt(map, x, z) <= SWIM_CONFIG.swimDepth) return false;
  return map.getTopSolidY(x, z) <= (map.waterLevel ?? 0) + 0.3;
}

/**
 * Punto en tierra firme cerca de (x, z): el más cercano en anillos de 4 m hasta 60 m o, si no hay, el primero seco en
 * la recta hacia (fromX, fromZ) (el bot, que suele estar en tierra). null si todo está en el agua.
 */
export function nearestDrySpot(map, x, z, fromX, fromZ) {
  for (let r = 4; r <= 60; r += 4) {
    for (let k = 0; k < RING_DIRS; k++) {
      const a = (k / RING_DIRS) * Math.PI * 2;
      const px = x + Math.sin(a) * r;
      const pz = z + Math.cos(a) * r;
      if (!isWetSpot(map, px, pz)) return { x: px, z: pz };
    }
  }
  const len = Math.hypot(fromX - x, fromZ - z);
  for (let d = 3; d < len; d += 3) {
    const px = x + ((fromX - x) / len) * d;
    const pz = z + ((fromZ - z) / len) * d;
    if (!isWetSpot(map, px, pz)) return { x: px, z: pz };
  }
  return null;
}

/** Techo de lo sólido (no pisable) entre (x0, z0) y (x1, z1) entre minY y maxY (lo que hay que pasar trepando). */
function climbObstacleTop(map, x0, z0, x1, z1, minY, maxY) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.ceil(len / 0.2));
  const near = map.colliders.queryNear((x0 + x1) / 2, (z0 + z1) / 2, len / 2 + PLAYER_RADIUS + 0.5);
  const r = PLAYER_RADIUS * 0.6;
  let top = -Infinity;
  for (let i = 1; i <= n; i++) {
    const px = x0 + ((x1 - x0) * i) / n;
    const pz = z0 + ((z1 - z0) * i) / n;
    for (const c of near) {
      if (c.enabled === false || c.walkableTop || c.maxY <= minY || c.minY >= maxY) continue;
      const hit = c.type === 'cylinder' ? Math.hypot(px - c.x, pz - c.z) <= c.r + r : px >= c.minX - r && px <= c.maxX + r && pz >= c.minZ - r && pz <= c.maxZ + r;
      if (hit && c.maxY > top) top = c.maxY;
    }
  }
  return top;
}

/**
 * Punto de llegada si un bot que nada hacia `yaw` puede salir trepando (orilla o muro hasta SWIM_CLIMB_MAX sobre el
 * agua, baranda baja por encima), o null.
 * @returns {{ x: number, y: number, z: number } | null}
 */
export function findSwimClimbOut(map, x, z, yaw) {
  const waterTop = map.waterLevel ?? 0;
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  for (const reach of SWIM_CLIMB_REACH) {
    const ax = x + dx * reach;
    const az = z + dz * reach;
    const topY = map.getGroundHeightAt(ax, az, waterTop + SWIM_CLIMB_MAX + 0.2);
    const rise = topY - waterTop;
    if (rise < 0.25 || rise > SWIM_CLIMB_MAX || isSwimmingAt(map, ax, topY, az)) continue;
    if (!hasCapsuleClearance(map, ax, topY, az, PLAYER_RADIUS, PLAYER_HEIGHT)) continue;
    if (climbObstacleTop(map, x, z, ax, az, waterTop, topY + 2.2) - topY > SWIM_CLIMB_OVER_MAX) continue;
    return { x: ax, y: topY, z: az };
  }
  return null;
}

/**
 * Orilla por donde salir del agua: el punto seco y trepable más cercano (anillos de 2 m hasta WATER_EXIT_MAX_R), o null.
 */
export function findWaterExit(map, x, z) {
  const waterTop = map.waterLevel ?? 0;
  for (let r = 2; r <= WATER_EXIT_MAX_R; r += 2) {
    let best = null;
    for (let k = 0; k < RING_DIRS; k++) {
      const a = (k / RING_DIRS) * Math.PI * 2;
      const px = x + Math.sin(a) * r;
      const pz = z + Math.cos(a) * r;
      if (isWetSpot(map, px, pz)) continue;
      const top = map.getGroundHeightAt(px, pz, waterTop + SWIM_CLIMB_MAX + 0.2);
      if (top - waterTop > SWIM_CLIMB_MAX) continue;
      best = { x: px, z: pz };
      break;
    }
    if (best) return best;
  }
  return null;
}

/**
 * ¿El punto está en un recinto cerrado? Explora andando, con la misma física de los bots. El suelo de esos sitios está
 * despejado por arriba y un paracaídas sí cae dentro. Con el tope de casillas también da cerrado un sitio del que cuesta
 * salir (el pabellón de cristal, con una sola puerta): solo cuesta elegir otro punto.
 */
export function isEnclosed(map, x, z) {
  const cellOf = (p) => `${Math.round(p.x / ENCLOSED_CELL_M)},${Math.round(p.z / ENCLOSED_CELL_M)}`;
  const first = { x, y: map.getFloorBelowY(x, map.getTerrainHeightAt(x, z) + 1, z), z, vx: 0, vy: 0, vz: 0, onGround: true };
  // Metido en un muro: el choque lo puede sacar hacia el lado cerrado
  if (!hasCapsuleClearance(map, x, first.y, z, PLAYER_RADIUS, PLAYER_HEIGHT)) return true;
  const seen = new Set([cellOf(first)]);
  const pending = [first];
  // En profundidad: en campo abierto sale en unos pocos pasos
  while (pending.length && seen.size < ENCLOSED_MAX_CELLS) {
    const from = pending.pop();
    for (let k = 0; k < ENCLOSED_DIRS; k++) {
      const yaw = (k / ENCLOSED_DIRS) * Math.PI * 2;
      const p = { ...from };
      for (let i = 0; i < ENCLOSED_STEP_TICKS; i++) {
        stepCharacterPhysics(map, p, Math.sin(yaw) * ENCLOSED_SPEED, Math.cos(yaw) * ENCLOSED_SPEED, 0.05, 22);
      }
      if (Math.hypot(p.x - x, p.z - z) > ENCLOSED_REACH_M) return false;
      const cell = cellOf(p);
      if (seen.has(cell)) continue;
      seen.add(cell);
      pending.push(p);
    }
  }
  return true;
}

/**
 * Punto del tablero al que pasa un bot parado en el borde de un puente, entre el agua y la baranda (cayó ahí o salió
 * nadando), o null si no está en esa situación. Como riverLedgeExit en el muro del río: los bots no saltan barandas y al
 * agua no se tiran, así que se quedaban ahí toda la partida.
 * @returns {{ x: number, z: number } | null}
 */
export function bridgeRimExit(map, x, y, z) {
  if (getWaterDepthAt(map, x, z) <= SWIM_CONFIG.swimDepth) return null; // en tierra: no es un puente
  for (const reach of BRIDGE_RIM_REACH) {
    for (let k = 0; k < RING_DIRS; k++) {
      const a = (k / RING_DIRS) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      if (!isWetSpot(map, x - dx * BRIDGE_RIM_WATER_M, z - dz * BRIDGE_RIM_WATER_M)) continue;
      const px = x + dx * reach;
      const pz = z + dz * reach;
      const floorY = map.getFloorBelowY(px, y + 1, pz);
      if (Math.abs(floorY - y) > 0.6 || isWetSpot(map, px, pz)) continue;
      const railTop = climbObstacleTop(map, x, z, px, pz, y + 0.4, y + 2.2) - y;
      if (!(railTop > 0 && railTop <= SWIM_CLIMB_OVER_MAX)) continue; // sin baranda baja en medio se llega andando
      if (hasCapsuleClearance(map, px, floorY, pz, PLAYER_RADIUS, PLAYER_HEIGHT)) return { x: px, z: pz };
    }
  }
  return null;
}

/** Un abatido a la vista cuenta como si estuviera esta distancia más lejos (m). */
const DOWNED_TARGET_PENALTY_M = 1000;

/** La esquiva local mantiene el lado elegido este tiempo (ms) mientras ese lado siga libre. */
export const WHISKER_KEEP_MS = 600;
const _whiskerOut = { yaw: 0 };
/** Tras desistir de algo a lo que no llega, se aleja este tiempo (ms) sin buscar otro botín ni carro. */
const WALK_AWAY_MS = 4500;

/**
 * Dirección de la esquiva local según las tres sondas (enfrente bloqueada). Sin `memo`, como siempre: el lado libre
 * (o el más despejado). Con `memo` (estado del bot) mantiene el lado elegido WHISKER_KEEP_MS mientras siga libre:
 * contra una esquina las distancias de los dos lados se alternan y sin memoria el bot cambiaba de lado en cada tick.
 * @param {number} desiredYaw
 * @param {{ blocked: boolean, dist: number }} front
 * @param {{ blocked: boolean, dist: number }} left sonda a desiredYaw + 0,7
 * @param {{ blocked: boolean, dist: number }} right sonda a desiredYaw − 0,7
 * @param {{ whiskerSide?: number, whiskerUntil?: number } | null} memo
 * @param {number} now
 */
export function chooseWhiskerYaw(desiredYaw, front, left, right, memo, now) {
  let side;
  const kept = memo && memo.whiskerSide && now < (memo.whiskerUntil || 0) ? memo.whiskerSide : 0;
  if (kept && !(kept > 0 ? left : right).blocked) side = kept;
  else if (!left.blocked && right.blocked) side = 1;
  else if (!right.blocked && left.blocked) side = -1;
  else side = left.dist >= right.dist ? 1 : -1;
  const bothBlocked = left.blocked && right.blocked;
  if (memo && (side !== kept || !kept)) {
    memo.whiskerSide = side;
    memo.whiskerUntil = now + WHISKER_KEEP_MS;
  }
  _whiskerOut.yaw = desiredYaw + side * (bothBlocked ? 1.45 : 0.7);
  return _whiskerOut;
}

export const botsMethods = {
  /**
   * Multitud de Detour (server/nav/botCrowd.js) para la malla de esta partida: una por semilla; al cambiar de malla
   * se destruye la anterior.
   */
  botCrowdFor(nav) {
    if (this._botCrowd && this._botCrowd.nav !== nav) {
      this._botCrowd.destroy();
      this._botCrowd = null;
    }
    if (!this._botCrowd) this._botCrowd = new BotCrowd(nav);
    return this._botCrowd;
  },

  /** Cada tick, tras mover a los jugadores: la multitud avanza y quita los agentes que no se usaron. */
  updateBotCrowd(dt, now = this.now()) {
    const nav = this.botNavMesh();
    if (!nav) return;
    this.botCrowdFor(nav).update(dt, now);
  },

  /** Malla de navegación del mapa que se juega (semilla + mapa), o null mientras se construye. */
  botNavMesh() {
    return this.navService?.getNav(this.seed, this.map?.mapId ?? this.mapId) ?? null;
  },

  /**
   * Gran Malecón: el destino de un bot corrido a tierra firme si cae en el agua (un rumbo hacia el río, botín o un
   * enemigo en la orilla de un caño). Se guarda un rato para no buscar en cada tick.
   */
  maleconDryGoal(bot, goal, now) {
    if (!isWetSpot(this.map, goal.x, goal.z)) return goal;
    const ai = bot.ai;
    const c = ai.dryGoal;
    if (c && now < c.until && Math.hypot(c.fromX - goal.x, c.fromZ - goal.z) < 6) return c.pt;
    const pt = nearestDrySpot(this.map, goal.x, goal.z, bot.x, bot.z) || { x: bot.x, z: bot.z };
    ai.dryGoal = { fromX: goal.x, fromZ: goal.z, pt, until: now + DRY_GOAL_CACHE_MS };
    return pt;
  },

  /** Gran Malecón: orilla trepable más cercana para un bot en el agua (guardada WATER_EXIT_CACHE_MS). */
  maleconWaterExit(bot, now) {
    const ai = bot.ai;
    if (ai.waterExit && now < ai.waterExitUntil) return ai.waterExit;
    ai.waterExit = findWaterExit(this.map, bot.x, bot.z);
    ai.waterExitUntil = now + WATER_EXIT_CACHE_MS;
    return ai.waterExit;
  },

  /** Sale del agua trepando hacia `yaw` si se puede (como el jugador). @returns {boolean} */
  tryBotClimbOut(bot, yaw) {
    const out = findSwimClimbOut(this.map, bot.x, bot.z, yaw);
    if (!out) return false;
    bot.x = out.x;
    bot.y = out.y;
    bot.z = out.z;
    bot.vx = 0;
    bot.vy = 0;
    bot.vz = 0;
    bot.isSwimming = false;
    bot.onGround = true;
    bot.fallPeakY = out.y;
    bot.ai.waterExit = null;
    return true;
  },

  /**
   * Altura del piso de un destino en un mapa de varios pisos (el barco): la de quien o lo que está ahí; si no hay nada, la
   * del piso por el que ya va el bot.
   */
  botGoalFloorY(bot, goal) {
    const at = (o) => Math.abs(o.x - goal.x) < 0.6 && Math.abs(o.z - goal.z) < 0.6;
    for (const p of this.players.values()) if (p !== bot && p.alive && at(p)) return p.y;
    for (const item of this.loot.values()) if (at(item)) return item.y;
    return this.map.getFloorBelowY(goal.x, bot.y, goal.z);
  },

  /**
   * Esquiva local con tres sondas (enfrente, ±0,7 rad). `memo` (el `ai` del bot): recuerda el lado elegido
   * WHISKER_KEEP_MS para no cambiar de lado en cada tick contra una esquina (chooseWhiskerYaw).
   */
  steerWithWhiskers(entity, desiredYaw, lookDist = 3.4, radius = PLAYER_RADIUS, memo = null, now = this.now()) {
    const front = senseObstacleAhead(this.map, entity.x, entity.y, entity.z, desiredYaw, lookDist, radius);
    if (!front.blocked) {
      _steerOut.yaw = desiredYaw;
      _steerOut.shouldJump = false;
      return _steerOut;
    }
    const left = senseObstacleAhead(this.map, entity.x, entity.y, entity.z, desiredYaw + 0.7, lookDist, radius);
    const right = senseObstacleAhead(this.map, entity.x, entity.y, entity.z, desiredYaw - 0.7, lookDist, radius);
    _steerOut.yaw = chooseWhiskerYaw(desiredYaw, front, left, right, memo, now).yaw;
    _steerOut.shouldJump = front.reason === 'steep' && front.dist < 1.8;
    return _steerOut;
  },

  resolveRiverCrossingWaypoint(x, z, goalX, goalZ) {
    const curRiverX = getRiverCenterWorldX(z);
    const goalRiverX = getRiverCenterWorldX(goalZ);
    const botSide = x - curRiverX;
    const goalSide = goalX - goalRiverX;

    for (const c of this.map.riverCrossings) {
      if (Math.hypot(x - c.x, z - c.z) < 27 && Math.abs(z - c.z) < 4.5) {
        return { x: goalX, z: goalZ };
      }
    }

    if (botSide * goalSide < 0 && Math.abs(botSide) > 6) {
      let bestCross = null;
      let bestScore = Infinity;
      for (const c of this.map.riverCrossings) {
        const score = Math.hypot(c.x - x, c.z - z) + Math.hypot(goalX - c.x, goalZ - c.z) * 0.6;
        if (score < bestScore) {
          bestScore = score;
          bestCross = c;
        }
      }
      if (bestCross) {
        const targetSideOffset = botSide < 0 ? 26 : -26;
        return { x: bestCross.x + targetSideOffset, z: bestCross.z };
      }
    }
    return { x: goalX, z: goalZ };
  },

  /** Presupuesto de rutas de Recast del tick actual (compartido por todos los bots). */
  navBudget() {
    const tick = this.tickCount || 0;
    if (this._navBudgetTick !== tick) {
      this._navBudgetTick = tick;
      this._navBudgetLeft = NAV_PATHS_PER_TICK;
    }
    this._navBudgetObj ??= { spend: () => (this._navBudgetLeft > 0 ? (this._navBudgetLeft--, true) : false) };
    return this._navBudgetObj;
  },

  /**
   * Explosivo de bot contra quien se cubre: a un enemigo a 9-26 m que solo deja ver la cabeza (a cubierto) o, con
   * poca probabilidad, a la vista; o a la última posición de uno que acaba de esconderse. Usa el lanzable que lleve
   * en mano (tiro parabólico de throwExplosive). Los bots fáciles no lo hacen; el lanzamiento a un enemigo a la
   * vista sigue en updateBots.
   */
  maybeThrowBotGrenade(bot, enemy, enemyDist, diffCfg, now, inWater) {
    const ai = bot.ai;
    const cooldown = diffCfg.grenadeCooldownMs || 0;
    // La Claymore no se le tira a nadie (se planta): los bots no la usan (botCanThrow)
    if (cooldown <= 0 || !this.botCanThrow(bot) || inWater || !bot.onGround || bot.healingUntil > now) return;
    if (now < (ai.nextGrenadeAt || 0) || now < (ai.nextThrowAt || 0)) return;
    let target = null;
    if (enemy && enemyDist >= BOT_GRENADE_MIN_M && enemyDist <= BOT_GRENADE_MAX_M) {
      _botShotOrigin.x = bot.x;
      _botShotOrigin.y = bot.y + PLAYER_EYE_HEIGHT;
      _botShotOrigin.z = bot.z;
      _botTargetProbe.x = enemy.x;
      _botTargetProbe.y = enemy.y + this.getParticipantHeight(enemy) * 0.55;
      _botTargetProbe.z = enemy.z;
      const chestVisible = hasLineOfSight(this.map, _botShotOrigin, _botTargetProbe, 0.1);
      if (!chestVisible || this.random() < 0.004) target = enemy;
    } else if (!enemy && ai.lastSeen && now - ai.lastSeen.at < BOT_GRENADE_LOST_MS) {
      const d = Math.hypot(ai.lastSeen.x - bot.x, ai.lastSeen.z - bot.z);
      if (d >= BOT_GRENADE_MIN_M && d <= BOT_GRENADE_MAX_M && this.random() < 0.05) target = ai.lastSeen;
    }
    if (!target) return;
    const eye = { x: bot.x, y: bot.y + PLAYER_EYE_HEIGHT, z: bot.z };
    const feet = { x: target.x, y: target.y, z: target.z };
    if (this.throwExplosive(bot, eye, { x: 0, y: 1, z: 0 }, now, feet)) {
      ai.nextGrenadeAt = now + cooldown * (0.7 + this.random() * 0.6);
      ai.nextThrowAt = now + BOT_THROW_COOLDOWN_MS;
      if (ai.lastSeen) ai.lastSeen.at = 0;
    }
  },

  canBotSeeTarget(bot, other, maxRange, now) {
    const dx = other.x - bot.x;
    const dz = other.z - bot.z;
    const horizDist = Math.hypot(dx, dz);

    let effectiveRange = maxRange;
    if ((other.isCrouching || other.isSliding || other.isProne) && this.map.isConcealedInBush(other.x, other.z)) {
      effectiveRange = Math.min(maxRange, 14);
    }
    if (horizDist > effectiveRange) return false;

    const isAlertedByTarget = bot.lastAlertedById === other.id && now < bot.alertedUntil;
    if (!isAlertedByTarget && horizDist > 6.5) {
      const fwdX = Math.sin(bot.yaw);
      const fwdZ = Math.cos(bot.yaw);
      const cosAng = (dx * fwdX + dz * fwdZ) / (horizDist || 1);
      if (cosAng < -0.3) return false;
    }

    _botEyeVec.x = bot.x;
    _botEyeVec.y = bot.y + PLAYER_EYE_HEIGHT;
    _botEyeVec.z = bot.z;
    const otherHeight = this.getParticipantHeight(other);
    _botTargetProbe.x = other.x;
    _botTargetProbe.y = other.y + otherHeight * 0.62;
    _botTargetProbe.z = other.z;
    // El humo de una granada tapa la visión
    if (this.isLineBlockedBySmoke?.(_botEyeVec, _botTargetProbe)) return false;
    if (hasLineOfSight(this.map, _botEyeVec, _botTargetProbe, 0.1)) {
      return true;
    }
    _botTargetProbe.y = other.y + otherHeight * 0.88;
    return hasLineOfSight(this.map, _botEyeVec, _botTargetProbe, 0.1);
  },

  /**
   * Anota que el bot persigue `target`; true si desiste ya por no acercarse. Entonces se aleja un rato, en vez de probar
   * lo de al lado, que suele estar igual de lejos de alcanzar.
   */
  botGivesUpOn(bot, targetId, target, now) {
    const ai = bot.ai;
    const dist = Math.hypot(target.x - bot.x, target.z - bot.z);
    if (!noteChase(ai, targetId, dist, now, this.botNavMesh() ? CHASE_PATIENCE_NAV_SEC : CHASE_PATIENCE_SEC)) return false;
    ai.wanderAngle = Math.atan2(bot.x - target.x, bot.z - target.z);
    ai.awayUntil = now + WALK_AWAY_MS;
    ai.nextDecisionAt = ai.awayUntil;
    return true;
  },

  /**
   * Punto de aterrizaje de un bot: cerca de un lugar de interés y en suelo firme, no sobre una estructura alta (la copa
   * del árbol de Navidad de la plaza, un techo alto): de ahí solo bajaba tirándose al vacío y moría de la caída. Tampoco
   * en el agua ni en un puente sobre ella: empezaba nadando, o parado por fuera de la baranda.
   */
  pickBotLandingPoint(bot = null) {
    // Modo Equipos: en la base de su bando (dentro de la zona), no en cualquier pueblo del valle
    const tm = this.teamMatch;
    const base = tm?.bases[bot?.team];
    if (base) {
      const spread = Math.min(12, tm.zone.radius * 0.25);
      for (let i = 0; i < BOT_LANDING_TRIES; i++) {
        const pt = { x: base.x + (this.random() - 0.5) * 2 * spread, z: base.z + (this.random() - 0.5) * 2 * spread };
        const ground = this.map.getTerrainHeightAt(pt.x, pt.z);
        if (this.map.getTopSolidY(pt.x, pt.z) - ground <= BOT_LANDING_MAX_RISE_M && getWaterDepthAt(this.map, pt.x, pt.z) < 0.3) return pt;
      }
      return { x: base.x, z: base.z };
    }
    const marks = this.map.landmarks;
    let pt = null;
    for (let i = 0; i < BOT_LANDING_TRIES; i++) {
      const poi = marks[Math.floor(this.random() * marks.length)];
      pt = { x: poi.x + (this.random() - 0.5) * 60, z: poi.z + (this.random() - 0.5) * 60 };
      if (this.map.getTopSolidY(pt.x, pt.z) - this.map.getTerrainHeightAt(pt.x, pt.z) > BOT_LANDING_MAX_RISE_M || getWaterDepthAt(this.map, pt.x, pt.z) >= 0.3) continue;
      if (!isMaleconMapId(this.map.mapId) || !isEnclosed(this.map, pt.x, pt.z)) return pt;
    }
    return pt;
  },

  /** Bot abatido: se arrastra hacia el compañero en pie más cercano para que lo levante. */
  updateDownedBot(bot, dt, allParticipants) {
    let ally = null;
    let dist = Infinity;
    for (const p of allParticipants) {
      if (p === bot || !p.alive || p.downed || p.spectating || !isAlly(bot, p)) continue;
      const d = Math.hypot(p.x - bot.x, p.z - bot.z);
      if (d < dist) {
        ally = p;
        dist = d;
      }
    }
    const beingRevived = allParticipants.some((p) => p.reviving?.targetId === bot.id);
    const speed = ally && dist > 1.4 && !beingRevived ? DOWNED_CRAWL_SPEED : 0;
    if (speed > 0) bot.yaw = Math.atan2(ally.x - bot.x, ally.z - bot.z);
    const prevX = bot.x;
    const prevZ = bot.z;
    stepCharacterPhysics(this.map, bot, Math.sin(bot.yaw) * speed, Math.cos(bot.yaw) * speed, dt, 22, PLAYER_RADIUS, this.getParticipantHeight(bot));
    bot.isSwimming = isSwimmingAt(this.map, bot.x, bot.y, bot.z);
    bot.adsHeld = false;
    const moved = Math.hypot(bot.x - prevX, bot.z - prevZ) > 0.005;
    if (moved) bot.animWalk += dt * 6;
    bot.moveMode = moved ? MOVE_MODE.PRONE_CRAWL : MOVE_MODE.PRONE_IDLE;
  },

  updateBot(bot, dt, now, allParticipants) {
    const ai = bot.ai;
    if (!ai) return;
    const diffCfg = BOT_DIFFICULTIES[this.botDifficulty] || BOT_DIFFICULTIES.easy;

    if (bot.state === PLAYER_STATE.PLANE) {
      if (this.plane && this.plane.elapsed >= ai.jumpDelay) {
        this.handlePlayerJump(bot.id);
        ai.targetPoint = this.pickBotLandingPoint(bot);
      }
      return;
    }

    if (bot.state === PLAYER_STATE.SKYDIVING || bot.state === PLAYER_STATE.PARACHUTING) {
      // Sin destino (expulsado al final de la ruta): uno nuevo; antes iba al centro, la copa del árbol de Navidad
      ai.targetPoint ??= this.pickBotLandingPoint(bot);
      const tx = ai.targetPoint.x;
      const tz = ai.targetPoint.z;
      const dx = tx - bot.x;
      const dz = tz - bot.z;
      const d = Math.hypot(dx, dz) || 1;
      const hSpeed =
        bot.state === PLAYER_STATE.SKYDIVING
          ? PARACHUTE_CONFIG.freefallHorizontalSpeed * 0.85
          : PARACHUTE_CONFIG.canopyHorizontalSpeed * 0.85;

      bot.yaw = Math.atan2(dx, dz);
      stepCharacterPhysics(this.map, bot, (dx / d) * hSpeed, (dz / d) * hSpeed, dt, 0);

      const targetDescent = computeTargetDescentSpeed(bot.jumpAltitude || PARACHUTE_CONFIG.planeHeightAboveValley, bot.state, 0);
      const currentDesc = Math.max(0, -bot.vy);
      const accel =
        bot.state === PLAYER_STATE.PARACHUTING
          ? PARACHUTE_CONFIG.canopyOpenDecel
          : PARACHUTE_CONFIG.freefallGravityAccel;
      const nextDesc =
        currentDesc < targetDescent
          ? Math.min(targetDescent, currentDesc + accel * dt)
          : Math.max(targetDescent, currentDesc - accel * dt);

      bot.vy = -nextDesc;
      bot.y += bot.vy * dt;
      bot.moveMode = MOVE_MODE.FALL;

      const supportY = this.map.getFloorBelowY(bot.x, bot.y + 1.2, bot.z);
      if (bot.state === PLAYER_STATE.SKYDIVING && bot.y - supportY <= PARACHUTE_CONFIG.autoDeployHeight) {
        bot.state = PLAYER_STATE.PARACHUTING;
        bot.fallPeakY = bot.y;
      }
      if (bot.y <= supportY + 0.16) {
        bot.y = supportY;
        bot.vy = 0;
        bot.onGround = true;
        bot.state = PLAYER_STATE.GROUND;
        bot.fallPeakY = supportY;
        bot.moveMode = MOVE_MODE.IDLE;
        ai.stuckRefX = bot.x;
        ai.stuckRefZ = bot.z;
        ai.stuckTimer = 0;
      }
      return;
    }

    if (bot.downed) {
      this.updateDownedBot(bot, dt, allParticipants);
      return;
    }

    // Conduciendo (o de pasajero): botTactics.js
    if (bot.state === PLAYER_STATE.VEHICLE) {
      this.updateBotDriving(bot, dt, now, allParticipants);
      return;
    }

    if (bot.healingUntil <= 0 && bot.onGround) {
      // Consultar puertas cercanas mediante la grilla espacial (tag === 'door') en vez de iterar doorsById completo
      this.openNearbyClosedDoorsForEntity(bot);
      const wantsHeal = (bot.hp < 60 && bot.medkits > 0) || (bot.hp < 75 && bot.bandages > 0);
      // Con un enemigo visto hace poco, primero a cubierto (botTactics.js: ai.coverGoal); mientras, no se cura
      const readyToHeal = wantsHeal && this.botReadyToHeal(bot, now);
      if (!readyToHeal) {
        if (!wantsHeal) {
          ai.coverGoal = null;
          ai.coverUntil = 0;
        }
      } else if (bot.hp < 60 && bot.medkits > 0) {
        bot.healingItem = 'medkit';
        bot.healingUntil = now + healDurationMs('medkit');
      } else if (bot.hp < 75 && bot.bandages > 0) {
        bot.healingItem = 'bandage';
        bot.healingUntil = now + healDurationMs('bandage');
      }
    }

    // Selección de objetivo y raycasts LOS escalonados por bot a 8 Hz (BOT_AI_CONFIG.visionIntervalMs)
    let nearestEnemy = null;
    let nearestEnemyDist = diffCfg.visionRange;
    if (now >= (ai.nextVisionCheckAt || 0)) {
      ai.nextVisionCheckAt = now + BOT_AI_CONFIG.visionIntervalMs;
      let bestScore = Infinity;
      for (let i = 0; i < allParticipants.length; i++) {
        const other = allParticipants[i];
        if (other.id === bot.id || !other.alive || other.state === PLAYER_STATE.PLANE || other.spectating) continue;
        if (isAlly(bot, other)) continue; // modo Equipos: a los compañeros no se les dispara
        const d = Math.hypot(other.x - bot.x, other.z - bot.z);
        // Primero los que están en pie; a un abatido se le remata cuando no hay otro a la vista
        const score = other.downed ? d + DOWNED_TARGET_PENALTY_M : d;
        if (score < bestScore && d < diffCfg.visionRange && this.canBotSeeTarget(bot, other, diffCfg.visionRange, now)) {
          nearestEnemy = other;
          nearestEnemyDist = d;
          bestScore = score;
        }
      }
      ai.cachedTargetId = nearestEnemy ? nearestEnemy.id : null;
    } else if (ai.cachedTargetId) {
      const cached = this.players.get(ai.cachedTargetId);
      if (cached && cached.alive && cached.state !== PLAYER_STATE.PLANE && !cached.spectating) {
        const d = Math.hypot(cached.x - bot.x, cached.z - bot.z);
        if (d <= diffCfg.visionRange) {
          nearestEnemy = cached;
          nearestEnemyDist = d;
        } else {
          ai.cachedTargetId = null;
        }
      } else {
        ai.cachedTargetId = null;
      }
    }

    if (nearestEnemy) {
      // Última posición vista (para lanzar una granada si se esconde)
      ai.lastSeen ??= { x: 0, y: 0, z: 0, at: 0 };
      ai.lastSeen.x = nearestEnemy.x;
      ai.lastSeen.y = nearestEnemy.y;
      ai.lastSeen.z = nearestEnemy.z;
      ai.lastSeen.at = now;
      if (ai.spottedTargetId !== nearestEnemy.id) {
        ai.spottedTargetId = nearestEnemy.id;
        ai.spottedSince = now;
      }
    } else {
      ai.spottedTargetId = null;
    }

    bot.adsHeld = Boolean(nearestEnemy) && bot.equipped !== 'fists'; // se le ve apuntando, no en guardia baja

    // Una granada cerca: a correr (botTactics.js)
    this.botDodgeExplosives(bot, now);
    if (ai.coverGoal && bot.healingUntil > now) {
      ai.coverGoal = null;
      ai.coverUntil = 0;
    }
    if (nearestEnemy && ai.vehicleTrip && !ai.vehicleTrip.drivingSince) ai.vehicleTrip = null;

    const distToStormCenter = Math.hypot(bot.x - this.storm.centerX, bot.z - this.storm.centerZ);
    const outsideSafe = distToStormCenter > Math.max(14, this.storm.radius * 0.84);

    let desiredGoal = null;
    let moveSpeed = 5.6;

    if (now < ai.evadeUntil) {
      desiredGoal = {
        x: bot.x + Math.sin(ai.evadeYaw) * 12,
        z: bot.z + Math.cos(ai.evadeYaw) * 12
      };
      moveSpeed = 7.8;
    } else if (ai.coverGoal) {
      // Herido: corre a donde el enemigo no lo ve para curarse
      desiredGoal = ai.coverGoal;
      moveSpeed = 7.6;
    } else if (outsideSafe) {
      desiredGoal = this.resolveRiverCrossingWaypoint(bot.x, bot.z, this.storm.centerX, this.storm.centerZ);
      moveSpeed = 8.0;
    } else if (now < (ai.awayUntil || 0) && !nearestEnemy) {
      // Desistió de algo a lo que no llega: sigue alejándose (abajo, el rumbo del paseo)
    } else if (bot.equipped === 'fists' || bot.hp < 55 || bot.reserveAmmo < 12) {
      let bestLoot = null;
      let bestDist = 85;
      for (const item of this.loot.values()) {
        if (Math.abs(item.y - bot.y) > 4.0) continue; // Priorizar suministros accesibles en su nivel actual
        if (item.type === 'gift' && item.opened) continue; // regalo ya abierto: solo decorado
        // La distancia antes que el contenido: casi todo lo del mapa está más lejos que lo mejor encontrado
        const d = Math.hypot(item.x - bot.x, item.z - bot.z);
        if (d >= bestDist || hasGivenUp(ai, item.id, now)) continue;
        if (BOT_GUN_TYPES.has(item.type) && !botCanCarryGun(bot, item.type)) continue;
        // Caja militar o regalo: cuenta lo que lleva dentro (y solo se va a por ella si le sirve, para no quedarse
        // rondando una caja con lo que ya no puede cargar)
        const isCrate = item.type === 'crate' || item.type === 'gift';
        const has = (pred) =>
          item.type === 'crate'
            ? item.contents.some(pred)
            : item.type === 'gift'
            ? item.contents.some((e) => pred({ kind: e.type, type: e.type }))
            : pred({ kind: item.type, type: item.type });
        const isGun = has((e) => BOT_GUN_TYPES.has(e.type) && botCanCarryGun(bot, e.type));
        const wantsWeapon = bot.equipped === 'fists' && isGun;
        const wantsHeal =
          bot.hp < 65 &&
          ((has((e) => e.kind === 'medkit') && bot.medkits < 3) || (has((e) => e.kind === 'bandage') && bot.bandages < 5));
        const wantsAmmo = bot.reserveAmmo < 15 && has((e) => e.kind === 'ammo');
        if (!wantsWeapon && !wantsHeal && !wantsAmmo && (nearestEnemy || isCrate)) continue;
        bestDist = d;
        bestLoot = item;
      }
      if (bestLoot && !this.botGivesUpOn(bot, bestLoot.id, bestLoot, now)) {
        desiredGoal = this.resolveRiverCrossingWaypoint(bot.x, bot.z, bestLoot.x, bestLoot.z);
        moveSpeed = 7.4;
      }
    } else if (!nearestEnemy) {
      // Sin enemigos a la vista: explosivos (si no lleva) y armas pesadas que no tenga, si están cerca
      const hasThrowables = Object.values(bot.throwables || {}).some((n) => n > 0);
      let bestLoot = null;
      let bestDist = 45;
      for (const item of this.loot.values()) {
        if (Math.abs(item.y - bot.y) > 4.0) continue;
        if (item.type === 'gift' && item.opened) continue;
        const d = Math.hypot(item.x - bot.x, item.z - bot.z);
        if (d >= bestDist || hasGivenUp(ai, item.id, now)) continue;
        // En un regalo cuenta lo que trae dentro
        const types = item.type === 'gift' ? item.contents.map((e) => e.type) : [item.type];
        const wants = types.some(
          (t) => (t === THROWABLE_WEAPON_ID && !hasThrowables) || (HEAVY_WEAPON_IDS.includes(t) && !bot.weapons[t]?.unlocked && botCanCarryGun(bot, t))
        );
        if (!wants) continue;
        bestDist = d;
        bestLoot = item;
      }
      if (bestLoot && !this.botGivesUpOn(bot, bestLoot.id, bestLoot, now)) {
        desiredGoal = this.resolveRiverCrossingWaypoint(bot.x, bot.z, bestLoot.x, bestLoot.z);
        moveSpeed = 7.0;
      }
    }

    if (!desiredGoal && nearestEnemy) {
      const desiredRange =
        bot.equipped === 'fists'
          ? 1.8
          : bot.equipped === 'shotgun'
          ? 11
          : bot.equipped === 'revolver'
          ? 18
          : bot.equipped === 'assault_rifle'
          ? 28
          : bot.equipped === 'sniper'
          ? 48
          : bot.equipped === 'hmg_m2'
          ? 36
          : bot.equipped === 'javelin'
          ? 50
          : bot.equipped === 'rocket_launcher' || bot.equipped === 'lmg_m60'
          ? 30
          : 24;
      if (nearestEnemyDist > desiredRange + 5) {
        desiredGoal = this.resolveRiverCrossingWaypoint(bot.x, bot.z, nearestEnemy.x, nearestEnemy.z);
        moveSpeed = 7.2;
      } else {
        if (now > ai.nextDecisionAt) {
          ai.strafeDir = this.random() < 0.5 ? -1 : 1;
          ai.nextDecisionAt = now + 950 + this.random() * 900;
        }
        const dx = nearestEnemy.x - bot.x;
        const dz = nearestEnemy.z - bot.z;
        const len = Math.hypot(dx, dz) || 1;
        desiredGoal = {
          x: bot.x + (-dz / len) * ai.strafeDir * 8,
          z: bot.z + (dx / len) * ai.strafeDir * 8
        };
        moveSpeed = 5.2;
      }
    }

    // Modo Equipos sin enemigos a la vista: revivir a un compañero caído (antes que buscar botín) o, si no tiene
    // otra cosa que hacer, ir a buscar al otro bando
    let reviveArrive = null;
    if (!nearestEnemy && this.teamMatch && !outsideSafe) {
      const teamGoal = this.botTeamGoal(bot);
      if (teamGoal && (teamGoal.kind === 'revive' || !desiredGoal)) {
        desiredGoal = teamGoal.goal;
        moveSpeed = teamGoal.speed;
        reviveArrive = teamGoal.arrive || null;
      }
    } else if (nearestEnemy) {
      if (bot.reviving) this.cancelRevive(bot);
      // Un enemigo interrumpe el acercamiento: al volver, la espera de "atascado junto al cuerpo" empieza de cero
      if (ai.reviveNearId) {
        ai.reviveNearId = null;
        ai.reviveNearSince = 0;
      }
    }

    // Viaje largo sin enemigos a la vista: a por un vehículo libre cercano y subirse (botTactics.js)
    if (!nearestEnemy && now >= ai.evadeUntil && !ai.coverGoal && !reviveArrive && !bot.reviving) {
      if (!ai.vehicleTrip && now >= (ai.awayUntil || 0) && (outsideSafe || !desiredGoal)) this.botPlanVehicleTrip(bot, now, outsideSafe);
      const vehGoal = this.botSeekVehicle(bot, now, nearestEnemy);
      if (bot.state === PLAYER_STATE.VEHICLE) return; // se acaba de subir
      if (vehGoal) {
        desiredGoal = vehGoal;
        moveSpeed = 7.4;
      }
    }

    if (!desiredGoal) {
      if (now > ai.nextDecisionAt) {
        const toCenter = Math.atan2(this.storm.centerX - bot.x, this.storm.centerZ - bot.z);
        ai.wanderAngle = toCenter + (this.random() - 0.5) * 1.9;
        ai.nextDecisionAt = now + 2200 + this.random() * 2000;
      }
      desiredGoal = this.resolveRiverCrossingWaypoint(
        bot.x,
        bot.z,
        bot.x + Math.sin(ai.wanderAngle) * 24,
        bot.z + Math.cos(ai.wanderAngle) * 24
      );
      moveSpeed = 5.4;
    }

    // M2 con un enemigo a tiro: se queda quieto y emplazado (como el jugador) y no dispara hasta montarlo
    const deploySpec = WEAPONS[bot.equipped]?.deploy ? WEAPONS[bot.equipped] : null;
    const botDeploy = Boolean(
      deploySpec && nearestEnemy && bot.onGround && !bot.isSwimming && !outsideSafe && now >= ai.evadeUntil &&
        nearestEnemyDist >= (deploySpec.minRange || 0) && nearestEnemyDist <= deploySpec.range * 0.9
    );
    ai.deployT = botDeploy ? (ai.deployT || 0) + dt : 0;
    if (botDeploy) {
      desiredGoal = { x: bot.x, z: bot.z };
      moveSpeed = 0;
    }

    // Gran Malecón: al río (o a un caño) solo persiguiendo a quien nada; un destino en el agua se corre a tierra firme
    const malecon = isMaleconMapId(this.map?.mapId);
    const chaseSwimmer = malecon && Boolean(nearestEnemy?.isSwimming) && bot.hp > CHASE_SWIMMER_MIN_HP;
    if (malecon && !chaseSwimmer && moveSpeed > 0) desiredGoal = this.maleconDryGoal(bot, desiredGoal, now);

    // Con malla y en tierra firme: Detour Crowd (server/nav/botCrowd.js) da la dirección y la velocidad, rodeando paredes
    // y a los demás bots sin los bandazos de los bigotes. Sin malla (o en el agua): ruta a esquinas + bigotes
    const nav = this.botNavMesh();
    let botInSwimWater = isSwimmingAt(this.map, bot.x, bot.y, bot.z);
    // Gran Malecón en el agua: nada a la orilla trepable más cercana y, al tocarla, sale trepando (como el jugador)
    let waterExit = null;
    if (botInSwimWater && malecon && !chaseSwimmer) {
      waterExit = this.maleconWaterExit(bot, now);
      const exitYaw = waterExit
        ? Math.atan2(waterExit.x - bot.x, waterExit.z - bot.z)
        : Math.atan2(desiredGoal.x - bot.x, desiredGoal.z - bot.z);
      if (this.tryBotClimbOut(bot, exitYaw)) {
        botInSwimWater = false;
        waterExit = null;
      }
    } else if (malecon && !botInSwimWater && bot.onGround) {
      // En el andén entre el muro de la orilla y la baranda (salió del río o cayó ahí) no hay salida para quien no salta
      // barandas, como los bots: pasa al paseo
      const inside = riverLedgeExit(this.map, bot.x, bot.z);
      if (inside) Object.assign(bot, inside);
    }
    const goalY = this.map.multiLevel ? this.botGoalFloorY(bot, desiredGoal) : this.map.getTerrainHeightAt(desiredGoal.x, desiredGoal.z);
    const crowd = nav && !botInSwimWater && moveSpeed > 0 ? this.botCrowdFor(nav) : null;
    if (crowd && reviveArrive && reviveArrive.dist <= reviveArrive.within) moveSpeed = Math.min(moveSpeed, reviveArrive.speed);
    const crowdSteer = crowd ? crowd.steer(bot, { x: desiredGoal.x, y: goalY, z: desiredGoal.z }, moveSpeed, now) : null;
    const waypoint = nav && !crowdSteer ? nextNavWaypoint(ai, bot, desiredGoal, now, nav, goalY, this.navBudget(), () => this.random()) : null;
    const steerGoal = waypoint || desiredGoal;
    // Revivir: frena al llegar al cuerpo solo en el último tramo de la ruta (no por la distancia en línea recta a través
    // de una pared)
    if (!crowdSteer && reviveArrive && isFinalNavLeg(ai, waypoint, desiredGoal) && reviveArrive.dist <= reviveArrive.within) {
      moveSpeed = Math.min(moveSpeed, reviveArrive.speed);
    }
    // Frena al llegar a una esquina de la ruta (giro) para no pasarse ni cortar por el borde de una escalera
    if (waypoint && waypoint !== desiredGoal && Math.hypot(waypoint.x - bot.x, waypoint.z - bot.z) < NAV_CORNER_SLOW_M) {
      moveSpeed = Math.min(moveSpeed, NAV_CORNER_SPEED);
    }
    const desiredYaw = crowdSteer ? crowdSteer.yaw : Math.atan2(steerGoal.x - bot.x, steerGoal.z - bot.z);
    if (crowdSteer) moveSpeed = crowdSteer.speed;
    // Si el bot tiene poco aliento en la laguna o el río, prioriza salir suavemente hacia la orilla más cercana
    let targetYaw = desiredYaw;
    if (waterExit) {
      targetYaw = Math.atan2(waterExit.x - bot.x, waterExit.z - bot.z);
    } else if (botInSwimWater && !malecon && (bot.breath ?? 100) < 55) {
      const riverCenter = getRiverCenterWorldX(bot.z);
      const escapeSide = bot.x >= riverCenter ? 1 : -1;
      targetYaw = Math.atan2(escapeSide * 48, 0);
    }
    // Con ruta de la malla los obstáculos ya están rodeados: los bigotes solo miran hasta la próxima esquina (con 3.4 m
    // detectaban paredes de más allá y desviaban al bot en pisos y pasillos estrechos)
    const lookDist = waypoint ? Math.max(0.8, Math.min(1.6, Math.hypot(waypoint.x - bot.x, waypoint.z - bot.z))) : 3.4;
    let moveYaw = targetYaw;
    let shouldJump = false;
    if (crowdSteer?.blocked) {
      // Algo que no está en la malla lo frena (valla, puerta, otro jugador): esquiva local hacia donde va la multitud
      const steered = this.steerWithWhiskers(bot, crowdSteer.yaw, 1.6, PLAYER_RADIUS, ai, now);
      moveYaw = steered.yaw;
      shouldJump = steered.shouldJump;
    } else if (crowdSteer) {
      // La multitud ya rodea los obstáculos: solo se mira enfrente para saltar un escalón alto (Detour no salta)
      const front = moveSpeed > 0.5 ? senseObstacleAhead(this.map, bot.x, bot.y, bot.z, moveYaw, 1.8, PLAYER_RADIUS) : null;
      if (front?.reason === 'drop') {
        // Fuera de la malla (aterrizó en un techo o en el árbol de Navidad): no se tira al vacío
        const steered = this.steerWithWhiskers(bot, crowdSteer.yaw, 1.8, PLAYER_RADIUS, ai, now);
        moveYaw = steered.yaw;
      } else {
        shouldJump = Boolean(front?.blocked && front.reason === 'steep' && front.dist < 1.8);
      }
    } else if (waterExit) {
      // Nadando a la orilla: recto contra el muro (la esquiva lo apartaba de él y nunca llegaba a trepar)
      moveYaw = targetYaw;
    } else {
      const steered = this.steerWithWhiskers(bot, targetYaw, lookDist, PLAYER_RADIUS, ai, now);
      moveYaw = steered.yaw;
      shouldJump = steered.shouldJump;
    }


    if (shouldJump && bot.onGround && !botInSwimWater) {
      bot.vy = 7.6;
      bot.onGround = false;
      bot.fallPeakY = bot.y;
    }

    if (
      this.botDifficulty === 'hard' &&
      bot.onGround &&
      !botInSwimWater &&
      moveSpeed > 7.0 &&
      now > ai.nextSlideAllowedAt &&
      nearestEnemy &&
      this.random() < 0.02
    ) {
      ai.slideUntil = now + 850;
      ai.nextSlideAllowedAt = now + 4500;
    }
    bot.isSliding = !botInSwimWater && bot.healingUntil <= now && now < ai.slideUntil && bot.onGround;
    if (botInSwimWater) {
      moveSpeed = moveSpeed > 6.5 ? SWIM_CONFIG.swimSprintSpeed : SWIM_CONFIG.swimSpeed;
    } else if (bot.isSliding) {
      moveSpeed = 10.5;
    }
    if (bot.healingUntil > now) moveSpeed *= HEAL_CONFIG.moveSpeedMult || 0.45;
    else if (bot.shield > 0 && !bot.isProne && shieldRaisedWith(bot.equipped)) moveSpeed *= SHIELD_FRONT_SPEED;

    // Borde de un precipicio (la copa del árbol de Navidad, un barranco): ni la esquiva ni el salto de «atascado» lo
    // llevan al vacío; antes, rodeado de bordes, saltaba hacia uno y se mataba
    if (!botInSwimWater && moveSpeed > 0) {
      const ref = bot.onGround ? bot.y : Math.max(bot.y, bot.fallPeakY ?? bot.y);
      // Varios puntos del paso: las gradas y la escalera del árbol tienen huecos entre un tramo y otro
      for (let s = 1; s <= BOT_LEDGE_PROBE_STEPS; s++) {
        const d = (s / BOT_LEDGE_PROBE_STEPS) * BOT_LEDGE_PROBE_M;
        const px = bot.x + Math.sin(moveYaw) * d;
        const pz = bot.z + Math.cos(moveYaw) * d;
        const below = this.map.getFloorBelowY(px, bot.y + 1.0, pz);
        if (ref - below > BOT_MAX_VOLUNTARY_DROP_M && getWaterDepthAt(this.map, px, pz) <= SWIM_CONFIG.swimDepth) {
          moveSpeed = 0;
          break;
        }
        if (malecon && !chaseSwimmer && isWetSpot(this.map, px, pz)) {
          // Orilla del río o de un caño: no se tira; elige otro rumbo de paseo
          moveSpeed = 0;
          ai.nextDecisionAt = 0;
          if (bot.onGround) Object.assign(bot, bridgeRimExit(this.map, bot.x, bot.y, bot.z));
          break;
        }
      }
    }

    const prevX = bot.x;
    const prevZ = bot.z;
    const wasOnGround = bot.onGround;
    const effH = this.getParticipantHeight(bot);

    stepCharacterPhysics(
      this.map,
      bot,
      Math.sin(moveYaw) * moveSpeed,
      Math.cos(moveYaw) * moveSpeed,
      dt,
      botInSwimWater ? 0 : 22,
      PLAYER_RADIUS,
      effH
    );
    applyEntitySeparation(bot, allParticipants, PLAYER_RADIUS, dt, this.map);
    if (botInSwimWater) {
      bot.y = getSwimFloatY(this.map, bot.x, bot.z);
      bot.vy = 0;
      bot.onGround = true;
    }

    if (!bot.onGround) {
      bot.fallPeakY = wasOnGround ? bot.y : Math.max(bot.fallPeakY, bot.y);
    } else if (!wasOnGround) {
      const waterDepth = getWaterDepthAt(this.map, bot.x, bot.z);
      const fallDmg = waterDepth > SWIM_CONFIG.swimDepth ? 0 : computeFallDamage(bot.fallPeakY - bot.y);
      bot.fallPeakY = bot.y;
      if (fallDmg > 0) this.damagePlayer(bot, fallDmg, null, 'fall', false);
    } else {
      bot.fallPeakY = bot.y;
    }

    // Lanzador sin munición propia: cambia a la mejor arma que tenga
    const eqSpec = WEAPONS[bot.equipped];
    const eqState = bot.weapons?.[bot.equipped];
    if (eqSpec?.ownReserve && eqState && eqState.mag <= 0 && (eqState.reserve || 0) <= 0 && bot.reloadingUntil <= now) {
      let best = 'fists';
      for (const id of BOT_GUN_TYPES) {
        const ws = bot.weapons?.[id];
        if (!ws?.unlocked || id === bot.equipped) continue;
        if (WEAPONS[id].ownReserve && ws.mag + (ws.reserve || 0) <= 0) continue;
        if (best === 'fists' || WEAPONS[id].damage > WEAPONS[best].damage) best = id;
      }
      bot.equipped = best;
    }
    // Con escudo y un enemigo cerca: saca la pistola para llevarlo levantado (botTactics.js)
    this.botShieldWeapon(bot, nearestEnemy, nearestEnemyDist, now);
    this.maybeThrowBotGrenade(bot, nearestEnemy, nearestEnemyDist, diffCfg, now, botInSwimWater);

    if (nearestEnemy && bot.alive && !botInSwimWater && !bot.isSwimming && bot.healingUntil <= now) {
      bot.yaw = Math.atan2(nearestEnemy.x - bot.x, nearestEnemy.z - bot.z);
      const reacted = now - ai.spottedSince >= diffCfg.reactionMs;
      const pauseOver = now >= ai.nextBurstAllowedAt;

      if (reacted && pauseOver && this.random() < diffCfg.fireChance) {
        const wSpec = WEAPONS[bot.equipped];
        // Al pecho de verdad, en la postura que tenga (shared/hitbox.js)
        bodyPoint(nearestEnemy, 'chest', _botAim);
        const aimTargetY = _botAim.y;
        _botShotOrigin.x = bot.x;
        _botShotOrigin.y = bot.y + PLAYER_EYE_HEIGHT;
        _botShotOrigin.z = bot.z;
        _botTargetProbe.x = _botAim.x;
        _botTargetProbe.y = aimTargetY;
        _botTargetProbe.z = _botAim.z;
        const clearShot = hasLineOfSight(this.map, _botShotOrigin, _botTargetProbe, 0.1);
        const enemyFeet = { x: nearestEnemy.x, y: nearestEnemy.y, z: nearestEnemy.z };
        const canThrow =
          this.botCanThrow(bot) &&
          nearestEnemyDist > 9 &&
          nearestEnemyDist < 30 &&
          now >= (ai.nextThrowAt || 0) &&
          this.random() < 0.2;

        if (canThrow) {
          // Granada o explosivo con tiro parabólico hacia los pies del enemigo
          ai.nextThrowAt = now + BOT_THROW_COOLDOWN_MS;
          this.throwExplosive(bot, _botShotOrigin, { x: 0, y: 1, z: 0 }, now, enemyFeet);
        } else if (
          wSpec && wSpec.projectile && nearestEnemyDist <= wSpec.range * 0.9 && clearShot &&
          (!wSpec.deploy || (ai.deployT || 0) >= DEPLOY_CONFIG.setupSec)
        ) {
          // Lanzacohetes y Javelin
          _botShotDir.x = nearestEnemy.x - _botShotOrigin.x;
          _botShotDir.y = aimTargetY - _botShotOrigin.y;
          _botShotDir.z = nearestEnemy.z - _botShotOrigin.z;
          this.executeAuthoritativeShot(bot, _botShotOrigin, _botShotDir, bot.equipped, diffCfg.damageMult, null, enemyFeet);
          ai.nextBurstAllowedAt = now + diffCfg.burstPauseMs * 2;
        } else if (wSpec && clearShot && nearestEnemyDist <= wSpec.range * 0.85 && (!wSpec.deploy || (ai.deployT || 0) >= DEPLOY_CONFIG.setupSec)) {
          const baseJitter = BOT_AIM_JITTER * diffCfg.spreadMult;
          // La bala vuela y cae (server/room/bullets.js): sube la mira lo que cae a esa distancia y se adelanta a donde
          // estará el enemigo al llegar; los dos con un error que crece con la dificultad (fácil ±85 %, difícil ±23 %)
          const guess = 1 + (this.random() - 0.5) * 0.5 * diffCfg.spreadMult;
          const flight = bulletTimeOfFlight(wSpec, nearestEnemyDist) * guess;
          _botShotDir.x = _botAim.x + (nearestEnemy.vx || 0) * flight - _botShotOrigin.x + (this.random() - 0.5) * baseJitter * nearestEnemyDist;
          _botShotDir.y = aimTargetY - bulletDropAt(wSpec, nearestEnemyDist) * guess - _botShotOrigin.y + (this.random() - 0.5) * baseJitter * nearestEnemyDist;
          _botShotDir.z = _botAim.z + (nearestEnemy.vz || 0) * flight - _botShotOrigin.z + (this.random() - 0.5) * baseJitter * nearestEnemyDist;
          this.executeAuthoritativeShot(bot, _botShotOrigin, _botShotDir, bot.equipped, diffCfg.damageMult);

          if (this.random() < 0.35) {
            ai.nextBurstAllowedAt = now + diffCfg.burstPauseMs;
          }
        }
      }
    } else {
      bot.yaw = normalizeAngle(bot.yaw + normalizeAngle(moveYaw - bot.yaw) * Math.min(1, dt * 10));
    }

    // Emplazado no está atascado: quieto a propósito
    if (botDeploy) {
      ai.stuckTimer = 0;
      ai.stuckRefX = bot.x;
      ai.stuckRefZ = bot.z;
    }
    ai.stuckTimer += dt;
    if (ai.stuckTimer >= 1.2) {
      const netAdvance = Math.hypot(bot.x - ai.stuckRefX, bot.z - ai.stuckRefZ);
      if (netAdvance < 0.45) {
        if (bot.onGround) {
          bot.vy = 7.8;
          bot.onGround = false;
          bot.fallPeakY = bot.y;
        }
        const sign = this.random() < 0.5 ? 1 : -1;
        ai.evadeYaw = normalizeAngle(moveYaw + (0.5 + this.random() * 0.25) * Math.PI * sign);
        ai.evadeUntil = now + 1200;
        ai.wanderAngle = ai.evadeYaw;
      }
      ai.stuckRefX = bot.x;
      ai.stuckRefZ = bot.z;
      ai.stuckTimer = 0;
      if (netAdvance < 0.45) ai.navRepathAt = 0; // atascado: ruta nueva en el próximo tick
    }

    const movedStep = Math.hypot(bot.x - prevX, bot.z - prevZ);
    bot.animWalk = movedStep > 0.01 ? bot.animWalk + dt * (moveSpeed > 6.5 ? 12 : 8.5) : bot.animWalk;
    bot.moveMode = botDeploy && bot.onGround
      ? MOVE_MODE.DEPLOYED
      : bot.isSliding
      ? MOVE_MODE.SLIDE
      : !bot.onGround
      ? bot.vy > 0.6
        ? MOVE_MODE.JUMP
        : MOVE_MODE.FALL
      : movedStep > 0.01
      ? moveSpeed > 6.5
        ? MOVE_MODE.SPRINT
        : MOVE_MODE.WALK
      : MOVE_MODE.IDLE;
  }
};
