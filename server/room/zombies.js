// server/room/zombies.js
// Modo Zombie: supervivencia cooperativa por rondas (reglas y ajustes en shared/zombieMode.js).
//
// Tres piezas, todas sobre this.zombieMatch:
//   - Rondas: startZombieRound / updateZombieMode (cola de aparición, tope de vivos, pausa entre rondas).
//   - Zombis: participantes con `isZombie` (como los bots: salen en la instantánea, reciben balas y explosiones con
//     las zonas del cuerpo de siempre). Su IA es updateZombie: ir al humano más cercano y golpear.
//   - Puntos: awardZombiePoints, desde el daño y las bajas (damagePlayer y eliminatePlayer en combat.js).
//   - Compras: handleZombieBuy (barreras que abren más pueblo y armas de pared; sitios en ZOMBIE_LAYOUT).
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import {
  GAME_PHASE,
  STORM_STATE,
  PLAYER_STATE,
  MOVE_MODE,
  PLAYER_RADIUS,
  WEAPONS,
  createRNG,
  stepCharacterPhysics,
  applyEntitySeparation,
  senseObstacleAhead
} from '../../shared/mapData.js';
import {
  ZOMBIE_CONFIG,
  zombiesForRound,
  zombieHpForRound,
  zombieSpeedForRound,
  spawnIntervalForRound,
  killPoints,
  ZOMBIE_PERKS,
  ZOMBIE_POWERUPS,
  zombiePerkCost,
  zombieReachable,
  zombieCrowdScale,
  ZOMBIE_LIMBS,
  zombieLimbHit,
  zombieLegsLost,
  zombieArmsLost,
  zombieSpawnSpots,
  addZombieBarriers
} from '../../shared/zombieMode.js';
import { S2C, quantize } from '../../shared/protocol.js';
import { weaponHeldInGroup } from '../../shared/weaponGroups.js';
import { nextNavWaypoint } from './botNav.js';

/** Radio de la «tormenta» del modo: tan grande que nunca alcanza a nadie (el escenario tiene paredes). */
const NO_STORM_RADIUS = 5000;
/** El cuerpo de un zombi queda en el suelo este tiempo antes de quitarse (ms). */
const ZOMBIE_CORPSE_MS = 2600;
/** Diferencia de altura (m) con la que un zombi aún alcanza a golpear. */
const ZOMBIE_HIT_HEIGHT = 1.7;
/** Fuentes de daño que cuentan como cuerpo a cuerpo (el machete es el arma `fists`). */
const MELEE_SOURCES = new Set(['fists', 'melee']);

export const zombiesMethods = {
  /** Empieza la partida: todos los humanos juntos en el escenario, con la pistola, las granadas y los puntos iniciales. */
  startZombies() {
    if (this.phase === GAME_PHASE.PLAYING) return;
    const cfg = ZOMBIE_CONFIG;
    this.clearTeamMatch?.();
    this.practice = false;
    this.removePracticeDummies?.();
    // Solo humanos: los bots de la sala no juegan este modo
    for (const [id, p] of this.players.entries()) if (p.isBot) this.players.delete(id);

    const prevTimeOfDay = this.timeOfDay;
    this.timeOfDay = cfg.timeOfDay;
    this.setNextMapId(cfg.mapId);
    this.beginMatchMap();
    this.plane = null;
    const now = Date.now();
    this.zombieMatch = {
      config: cfg,
      prevTimeOfDay, // la hora elegida en la sala vuelve al terminar (clearZombieMatch)
      round: 0,
      state: 'break',
      nextRoundAt: now + cfg.firstRoundDelayMs,
      toSpawn: 0,
      roundTotal: 0,
      nextSpawnAt: 0,
      kills: 0,
      seq: 0,
      rng: createRNG(this.seed + 31),
      ended: false,
      // Muros de las barreras (shared/zombieMode.js) y cuáles se han comprado
      barriers: addZombieBarriers(this.map, cfg.layout),
      opened: new Set(),
      spawnSpots: zombieSpawnSpots(cfg.layout),
      buySeq: 0,
      // Potenciadores en el suelo (id -> { id, type, x, y, z, expiresAt }), cuántos van en la ronda y los que duran
      powerups: new Map(),
      powerupSeq: 0,
      powerupsThisRound: 0,
      instaKillUntil: 0,
      doublePointsUntil: 0
    };
    this.map.physics?.refresh?.();
    this.storm = {
      centerX: 0,
      centerZ: 0,
      radius: NO_STORM_RADIUS,
      startRadius: NO_STORM_RADIUS,
      targetRadius: NO_STORM_RADIUS,
      phaseIndex: 0,
      state: STORM_STATE.WAITING,
      timer: 0,
      dps: 0
    };
    this.stormDamageAccum = 0;
    this.resetExplosives();
    this.resetDrones();
    this.resetBridges();
    this.resetAirdrops?.();
    this.vehicles = new Map(); // a pie
    this.loot.clear(); // sin botín en el suelo: las armas se compran con puntos
    this.wildlife.clear();

    const spots = this.zombieStartSpots();
    let i = 0;
    for (const p of this.players.values()) {
      this.placeOnGround(p, spots[i++ % spots.length]);
      this.resetForMatch(p);
      this.applyZombieLoadout(p);
      p.zPoints = cfg.startPoints;
      p.zLastHurtAt = 0;
      p.zPerks = new Set();
      p.zUpgraded = new Set();
      p.zShieldUntil = 0;
    }

    this.tickEncoder?.reset();
    this.sendSelfStates({ force: true });
    this.io.emit(S2C.GAME_STARTED, {
      matchId: this.nextMatchId(),
      seed: this.seed,
      mapId: this.mapId,
      timeOfDay: this.timeOfDay,
      cloudiness: this.cloudiness || 'auto',
      plane: null,
      storm: this.storm,
      ...this.serializeWorldState(),
      players: this.serializePlayers(),
      botDifficulty: this.botDifficulty,
      practice: false,
      // Como en la práctica: el inventario completo de cada humano (la instantánea solo trae qué armas tiene)
      practiceLoadouts: this.practiceLoadouts(),
      zombies: this.serializeZombieMatch()
    });
  },

  /** Puntos de salida de los jugadores: los de la distribución (franja del centro) o, si no hay, los más cercanos al centro. */
  zombieStartSpots() {
    const fixed = this.zombieMatch?.config.layout.startSpots;
    if (fixed?.length) return fixed.map((s) => ({ x: s.x, z: s.z, yaw: Math.atan2(-s.x, -s.z) }));
    const b = this.map.playBounds;
    const cx = b ? (b.minX + b.maxX) / 2 : 0;
    const cz = b ? (b.minZ + b.maxZ) / 2 : 0;
    const pts = (this.map.spawnPoints || []).slice().sort((p, q) => Math.hypot(p.x - cx, p.z - cz) - Math.hypot(q.x - cx, q.z - cz));
    return pts.length ? pts.slice(0, Math.max(4, Math.ceil(pts.length / 4))) : [{ x: cx, z: cz }];
  },

  /** Equipo inicial: pistola con poca munición, el machete y las granadas (shared/zombieMode.js). */
  applyZombieLoadout(p) {
    const cfg = this.zombieMatch.config;
    p.hp = cfg.playerHp;
    p.maxHp = cfg.playerHp;
    p.weapons = this.createFreshWeaponsMap();
    p.attachments = {};
    p.medkits = 0;
    p.bandages = 0;
    p.armor = 0;
    p.equipped = 'fists';
    const slot = p.weapons[cfg.startWeapon];
    if (slot) {
      slot.unlocked = true;
      slot.mag = WEAPONS[cfg.startWeapon]?.magSize || 0;
      p.equipped = cfg.startWeapon;
    }
    p.reserveAmmo = cfg.startReserveAmmo;
    p.throwables = cfg.startGrenades > 0 ? { [cfg.startGrenadeType]: cfg.startGrenades } : {};
  },

  // ---------------------------------------------------------------- Rondas

  /** Empieza la ronda `round`: cuántos zombis trae y a quién hay que devolver a la partida. */
  startZombieRound(round, now) {
    const zm = this.zombieMatch;
    zm.round = round;
    zm.state = 'fighting';
    const humans = this.matchHumans().filter((p) => !p.leftMatch);
    // Más jugadores reales: más zombis, más vida, más rápidos y más seguidos (perPlayer de ZOMBIE_CONFIG)
    zm.scale = zombieCrowdScale(humans.length, zm.config);
    zm.roundTotal = zombiesForRound(round, humans.length);
    zm.toSpawn = zm.roundTotal;
    zm.nextSpawnAt = now;
    zm.powerupsThisRound = 0;
    // Quien cayó en la ronda anterior vuelve con el equipo inicial (conserva sus puntos)
    for (const p of humans) if (!p.alive) this.respawnZombiePlayer(p);
    this.io.emit(S2C.ZOMBIE_ROUND, { round, total: zm.roundTotal });
    this.emitZombieState();
  },

  /** Cada tick: comienzo de ronda, aparición por la cola, fin de ronda, cuerpos y vida que vuelve sola. */
  updateZombieMode(dt, now) {
    const zm = this.zombieMatch;
    if (!zm || zm.ended) return;
    const cfg = zm.config;

    let aliveZombies = 0;
    for (const [id, z] of this.players.entries()) {
      if (!z.isZombie) continue;
      if (z.alive) aliveZombies++;
      else if (now >= (z.zRemoveAt || 0)) {
        this.players.delete(id);
        this._botCrowd?.remove?.(id);
      }
    }

    if (zm.state === 'break') {
      if (now >= zm.nextRoundAt) this.startZombieRound(zm.round + 1, now);
    } else {
      const scale = zm.scale || zombieCrowdScale(1, cfg);
      if (zm.toSpawn > 0 && aliveZombies < scale.maxAlive && now >= zm.nextSpawnAt && this.spawnZombie(now)) {
        zm.toSpawn -= 1;
        zm.nextSpawnAt = now + Math.max(cfg.spawnIntervalMinMs, spawnIntervalForRound(zm.round, cfg) / scale.spawnRate);
        aliveZombies++;
      }
      if (zm.toSpawn <= 0 && aliveZombies === 0) {
        zm.state = 'break';
        zm.nextRoundAt = now + cfg.roundBreakMs;
        this.io.emit(S2C.ZOMBIE_ROUND, { round: zm.round, cleared: true, nextInMs: cfg.roundBreakMs });
        this.emitZombieState();
      }
    }

    // Potenciadores: los recoge quien pase por encima; si nadie lo hace, se van
    for (const pu of zm.powerups.values()) {
      if (now >= pu.expiresAt) {
        zm.powerups.delete(pu.id);
        this.io.emit(S2C.ZOMBIE_POWERUP, { action: 'expire', id: pu.id });
        continue;
      }
      for (const p of this.players.values()) {
        if (p.isZombie || !p.alive || Math.hypot(p.x - pu.x, p.z - pu.z) > cfg.powerupPickupDist) continue;
        this.takeZombiePowerup(pu, p, now);
        break;
      }
    }

    // La vida vuelve sola si llevan un rato sin recibir golpes
    for (const p of this.players.values()) {
      if (p.isZombie || !p.alive || p.hp >= p.maxHp) continue;
      if (now - (p.zLastHurtAt || 0) < cfg.regenDelayMs) continue;
      p.hp = Math.min(p.maxHp, p.hp + cfg.regenPerSec * dt);
    }
  },

  /**
   * Sitio donde nace un zombi: un punto de salida entre spawnMinDist y spawnMaxDist del jugador más cercano; si no
   * hay, uno más lejano, y si tampoco, el más lejano de todos.
   */
  pickZombieSpawn() {
    const zm = this.zombieMatch;
    const humans = [];
    for (const p of this.players.values()) if (!p.isZombie && p.alive) humans.push(p);
    // Solo en las franjas a las que ya se llega (barreras compradas)
    const pts = zm.spawnSpots.filter((pt) => zombieReachable(pt.x, zm.opened, zm.config.layout));
    let far = null;
    let farDist = -1;
    const ok = [];
    const farOk = [];
    for (const pt of pts) {
      let near = Infinity;
      for (const h of humans) near = Math.min(near, Math.hypot(h.x - pt.x, h.z - pt.z));
      if (near >= zm.config.spawnMinDist) (near <= zm.config.spawnMaxDist ? ok : farOk).push(pt);
      if (near > farDist) {
        farDist = near;
        far = pt;
      }
    }
    const pool = ok.length ? ok : farOk;
    return pool.length ? pool[Math.floor(zm.rng() * pool.length)] : far;
  },

  /** Crea un zombi de la ronda actual. @returns {object|null} */
  spawnZombie(now = Date.now()) {
    const zm = this.zombieMatch;
    const cfg = zm.config;
    const spot = this.pickZombieSpawn();
    if (!spot) return null;
    const id = `zombie_${zm.round}_${++zm.seq}`;
    const z = this.createFreshParticipant(id, 'Zombi', true);
    z.isZombie = true;
    z.ai = { navPath: null, navGoal: null, navIdx: 0, navRepathAt: 0, nextHitAt: 0 };
    z.loadout = { ...z.loadout, character: cfg.characters[Math.floor(zm.rng() * cfg.characters.length)], weapon: 'fists' };
    z.equipped = 'fists';
    this.players.set(id, z);
    // Un poco corrido del punto para que no nazcan uno encima de otro
    const a = zm.rng() * Math.PI * 2;
    this.placeOnGround(z, { x: spot.x + Math.cos(a) * 0.8, z: spot.z + Math.sin(a) * 0.8 });
    this.resetForMatch(z);
    const scale = zm.scale || zombieCrowdScale(1, cfg);
    z.hp = z.maxHp = Math.round(zombieHpForRound(zm.round, cfg) * scale.hp);
    z.zSpeed = zombieSpeedForRound(zm.round + scale.paceRounds, zm.rng(), cfg) * scale.speed;
    z.zHit = cfg.hitDamage * scale.hitDamage;
    z.zSpawnedAt = now;
    z.zLimbs = 0; // extremidades que perdió (máscara de ZOMBIE_LIMBS)
    z.zLimbDmg = {};
    return z;
  },

  /** Un jugador caído vuelve al empezar la ronda, cerca de un compañero en pie. */
  respawnZombiePlayer(p) {
    const mate = [...this.players.values()].find((o) => !o.isZombie && o.alive && o.id !== p.id);
    const spots = this.zombieStartSpots();
    const spot = mate ? { x: mate.x + 1.2, z: mate.z + 0.6 } : spots[Math.floor(this.zombieMatch.rng() * spots.length)];
    const kills = p.kills || 0;
    this.placeOnGround(p, spot);
    this.resetForMatch(p);
    this.applyZombieLoadout(p);
    p.kills = kills;
    p.zLastHurtAt = 0;
    p.zPerks = new Set(); // las ventajas y las mejoras se pierden al caer
    p.zUpgraded = new Set();
    p.zShieldUntil = 0;
    this.io.emit(S2C.ZOMBIE_RESPAWN, {
      playerId: p.id,
      playerName: p.name,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      hp: p.hp,
      maxHp: p.maxHp,
      loadout: { weapons: p.weapons, reserveAmmo: p.reserveAmmo, equipped: p.equipped, bandages: p.bandages, medkits: p.medkits }
    });
  },

  // ---------------------------------------------------------------- Zombis

  /** IA de un zombi: va por la malla hacia el humano más cercano y, al alcanzarlo, lo golpea cada hitCooldownMs. */
  updateZombie(z, dt, now, allParticipants) {
    const cfg = this.zombieMatch?.config;
    if (!cfg) return;
    let target = null;
    let best = Infinity;
    for (const p of allParticipants) {
      if (p.isZombie || !p.alive || p.spectating || p.state !== PLAYER_STATE.GROUND) continue;
      const d = Math.hypot(p.x - z.x, p.z - z.z);
      if (d < best) {
        best = d;
        target = p;
      }
    }

    // Extremidades: sin piernas se arrastra, con una va más lento; sin brazos pega menos
    const legs = zombieLegsLost(z.zLimbs);
    const arms = zombieArmsLost(z.zLimbs);
    const crawling = legs >= 2;
    z.isProne = crawling;
    let moveSpeed = 0;
    let moveYaw = z.yaw;
    if (target) {
      const reach = best <= cfg.hitRange && Math.abs(target.y - z.y) < ZOMBIE_HIT_HEIGHT;
      moveYaw = Math.atan2(target.x - z.x, target.z - z.z);
      if (reach) {
        if (now >= z.ai.nextHitAt) {
          z.ai.nextHitAt = now + cfg.hitCooldownMs;
          this.io.emit(S2C.ZOMBIE_ATTACK, { zombieId: z.id, targetId: target.id });
          const hit = (z.zHit || cfg.hitDamage) * (arms >= 2 ? cfg.limbs.noArmsDamage : arms === 1 ? cfg.limbs.oneArmDamage : 1);
          this.damagePlayer(target, hit, z, 'zombie', false, null, z);
        }
      } else {
        moveSpeed = crawling ? Math.min(z.zSpeed, cfg.limbs.crawlSpeed) : legs === 1 ? z.zSpeed * cfg.limbs.oneLegSpeed : z.zSpeed;
        const steer = this.steerZombie(z, target, moveSpeed, now);
        moveYaw = steer.yaw;
        moveSpeed = steer.speed;
        if (steer.jump && z.onGround && !crawling) {
          z.vy = 7.6;
          z.onGround = false;
        }
      }
    }
    z.yaw = moveYaw;

    const prevX = z.x;
    const prevZ = z.z;
    stepCharacterPhysics(this.map, z, Math.sin(moveYaw) * moveSpeed, Math.cos(moveYaw) * moveSpeed, dt, 22, PLAYER_RADIUS, this.getParticipantHeight(z));
    applyEntitySeparation(z, allParticipants, PLAYER_RADIUS, dt, this.map);
    z.fallPeakY = z.y; // no se hacen daño al caer
    const moved = Math.hypot(z.x - prevX, z.z - prevZ) > 0.01;
    z.moveMode = crawling
      ? (moved ? MOVE_MODE.PRONE_CRAWL : MOVE_MODE.PRONE_IDLE)
      : !z.onGround ? MOVE_MODE.FALL : moved ? (moveSpeed > 5 ? MOVE_MODE.SPRINT : MOVE_MODE.WALK) : MOVE_MODE.IDLE;
  },

  /**
   * Rumbo de un zombi hacia su presa: la multitud de Detour si hay malla (rodea paredes y a los demás), si no la ruta
   * a esquinas, y sin malla en línea recta con la esquiva de los bots.
   * @returns {{ yaw: number, speed: number, jump: boolean }}
   */
  steerZombie(z, target, speed, now) {
    const nav = this.botNavMesh();
    const goal = { x: target.x, y: target.y, z: target.z };
    const crowdSteer = nav ? this.botCrowdFor(nav).steer(z, goal, speed, now) : null;
    if (crowdSteer && !crowdSteer.blocked) {
      const front = crowdSteer.speed > 0.5 ? senseObstacleAhead(this.map, z.x, z.y, z.z, crowdSteer.yaw, 1.8, PLAYER_RADIUS) : null;
      return { yaw: crowdSteer.yaw, speed: crowdSteer.speed, jump: Boolean(front?.blocked && front.reason === 'steep' && front.dist < 1.8) };
    }
    const waypoint = nav && !crowdSteer ? nextNavWaypoint(z.ai, z, goal, now, nav, goal.y, this.navBudget()) : null;
    const aim = waypoint || goal;
    const wanted = crowdSteer ? crowdSteer.yaw : Math.atan2(aim.x - z.x, aim.z - z.z);
    const steered = this.steerWithWhiskers(z, wanted, 1.6, PLAYER_RADIUS, z.ai, now);
    return { yaw: steered.yaw, speed, jump: Boolean(steered.shouldJump) };
  },

  // ---------------------------------------------------------------- Daño y puntos

  /** ¿Puede `attacker` dañar a `victim`? Los jugadores no se hieren entre sí ni los zombis entre ellos. */
  zombieDamageAllowed(victim, attacker, sourceName) {
    if (sourceName === 'quit') return true;
    // Recién levantado por «Segundo Aire»: un momento sin recibir daño
    if (!victim.isZombie && Date.now() < (victim.zShieldUntil || 0)) return false;
    if (!attacker || attacker.id === victim.id) return true;
    return Boolean(attacker.isZombie) !== Boolean(victim.isZombie);
  },

  /** Daño de un jugador a un zombi: la ventaja de daño lo multiplica (balas y machete, no las explosiones). */
  zombieDamageScale(victim, attacker, amount, sourceName, zone = null, hitPoint = null, isHeadshot = false) {
    if (!victim.isZombie || !attacker || attacker.isZombie) return amount;
    const zm = this.zombieMatch;
    // Tiro Mortal: cualquier bala o machetazo mata
    if (Date.now() < zm.instaKillUntil && sourceName !== 'explosion') return Math.max(amount, victim.hp + 1);
    // En la cabeza muere
    if (zm.config.limbs.headshotKills && isHeadshot && sourceName !== 'explosion') return Math.max(amount, victim.hp + 1);
    if (attacker.zPerks?.has('damage')) amount *= ZOMBIE_PERKS.damage.damageMult;
    if (attacker.zUpgraded?.has(sourceName)) amount *= zm.config.upgradeDamageMult;
    this.hitZombieLimb(victim, zone, hitPoint, amount);
    return amount;
  },

  /**
   * Un impacto en un brazo o una pierna de un zombi: el daño se acumula en esa extremidad y, al pasar del umbral
   * (`limbs` de ZOMBIE_CONFIG), la pierde. El lado sale de dónde dio la bala respecto a su cuerpo.
   * @returns {string | null} la extremidad que acaba de perder
   */
  hitZombieLimb(z, zone, hitPoint, amount) {
    if (zone !== 'arm' && zone !== 'leg') return null;
    const cfg = this.zombieMatch.config.limbs;
    // +X del cuerpo (su izquierda) con el avatar mirando a (sin yaw, cos yaw), como en shared/hitbox.js
    const localX = hitPoint ? (hitPoint.x - z.x) * Math.cos(z.yaw || 0) - (hitPoint.z - z.z) * Math.sin(z.yaw || 0) : Math.random() - 0.5;
    const key = zombieLimbHit(zone, localX, z.zLimbs);
    if (!key) return null;
    z.zLimbDmg[key] = (z.zLimbDmg[key] || 0) + amount;
    if (z.zLimbDmg[key] < Math.max(cfg.minDamage, z.maxHp * cfg.hpFraction)) return null;
    z.zLimbs |= ZOMBIE_LIMBS[key];
    this.io.emit(S2C.ZOMBIE_LIMB, { id: z.id, limbs: z.zLimbs });
    return key;
  },

  /** Un zombi deja a veces un potenciador al morir (con tope por ronda). @returns {object|null} */
  maybeDropZombiePowerup(z, now = Date.now()) {
    const zm = this.zombieMatch;
    const cfg = zm.config;
    if (zm.powerupsThisRound >= cfg.powerupsPerRound || zm.rng() >= cfg.powerupChance) return null;
    const types = Object.keys(ZOMBIE_POWERUPS);
    return this.spawnZombiePowerup(types[Math.floor(zm.rng() * types.length)], z.x, z.y, z.z, now);
  },

  /** Pone un potenciador en el suelo. */
  spawnZombiePowerup(type, x, y, z, now = Date.now()) {
    const zm = this.zombieMatch;
    const pu = { id: `zpu_${++zm.powerupSeq}`, type, x: quantize(x, 1), y: quantize(y, 1), z: quantize(z, 1), expiresAt: now + zm.config.powerupLifeMs };
    zm.powerups.set(pu.id, pu);
    zm.powerupsThisRound += 1;
    this.io.emit(S2C.ZOMBIE_POWERUP, { action: 'spawn', id: pu.id, type, x: pu.x, y: pu.y, z: pu.z });
    return pu;
  },

  /** Un jugador recoge un potenciador: vale para todos. */
  takeZombiePowerup(pu, by, now = Date.now()) {
    const zm = this.zombieMatch;
    const def = ZOMBIE_POWERUPS[pu.type];
    zm.powerups.delete(pu.id);
    const humans = [...this.players.values()].filter((p) => !p.isZombie && p.alive);
    if (pu.type === 'maxAmmo') {
      for (const p of humans) {
        for (const [id, slot] of Object.entries(p.weapons)) {
          const spec = WEAPONS[id];
          if (!slot.unlocked || !spec?.magSize) continue;
          slot.mag = spec.magSize;
          if (spec.ownReserve) slot.reserve = Math.max(slot.reserve || 0, spec.startAmmo || 2);
        }
        p.reserveAmmo = Math.max(p.reserveAmmo || 0, def.reserve);
        this.sendZombieInventory(p);
      }
    } else if (pu.type === 'instaKill') zm.instaKillUntil = now + def.ms;
    else if (pu.type === 'doublePoints') zm.doublePointsUntil = now + def.ms;
    else if (pu.type === 'nuke') {
      for (const z of [...this.players.values()]) if (z.isZombie && z.alive) this.eliminatePlayer(z, null, 'explosion');
      for (const p of humans) this.awardZombiePoints(p, def.points, 'nuke');
      this.checkWinCondition?.();
    }
    this.io.emit(S2C.ZOMBIE_POWERUP, { action: 'take', id: pu.id, type: pu.type, by: by.id, name: by.name, ms: def.ms || 0 });
  },

  /** Manda a un jugador su inventario (munición cambiada sin recoger nada): el mismo mensaje del botín, solo a él. */
  sendZombieInventory(p) {
    this.io.to(p.id).emit(S2C.LOOT_PICKED, {
      lootId: null,
      type: 'ammo',
      silent: true, // sin el aviso de «recogido»
      playerId: p.id,
      attachments: p.attachments,
      hp: p.hp,
      armor: p.armor || 0,
      shield: p.shield || 0,
      medkits: p.medkits,
      bandages: p.bandages,
      equipped: p.equipped,
      weapons: p.weapons,
      reserveAmmo: p.reserveAmmo,
      throwables: p.throwables,
      weaponSkins: p.weaponSkins
    });
  },

  /** Avisa a un jugador de sus ventajas, con su vida y su vida máxima. */
  emitZombiePerks(p, extra = {}) {
    this.io.to(p.id).emit(S2C.ZOMBIE_PERKS, { perks: [...(p.zPerks || [])], upgraded: [...(p.zUpgraded || [])], hp: p.hp, maxHp: p.maxHp, ...extra });
  },

  /** El arma comprada (pared o caja) reemplaza a la del mismo grupo; carga llena y munición. @returns {boolean} */
  grantZombieWeapon(p, weapon) {
    const zm = this.zombieMatch;
    // No cae al suelo: aquí las armas se compran
    const held = weaponHeldInGroup(p, weapon);
    if (held && held !== weapon) {
      p.weapons[held].unlocked = false;
      p.weapons[held].mag = 0;
      if (p.zUpgraded?.delete(held)) this.emitZombiePerks(p); // la mejora se va con el arma
    }
    if (!p.weapons[weapon]?.unlocked) p.equipped = weapon; // el arma nueva sale a la mano
    // Lo demás, como recoger el arma con E: el inventario le llega solo a él
    return Boolean(this.applyLootToPlayer(p, { id: `zbuy_${++zm.buySeq}`, type: weapon, x: p.x, y: p.y, z: p.z }, true));
  },

  /** Devuelve los puntos de una compra que no se pudo entregar. */
  refundZombiePoints(p, cost) {
    p.zPoints += cost;
    this.io.to(p.id).emit(S2C.ZOMBIE_POINTS, { points: p.zPoints, gain: cost, reason: 'refund' });
  },

  /** Tras un golpe (damagePlayer): +puntos por impacto a un zombi que sigue vivo, y la marca para la vida que vuelve. */
  onZombieModeDamage(victim, attacker, sourceName, isHeadshot) {
    if (!victim.isZombie) {
      const now = Date.now();
      victim.zLastHurtAt = now;
      // «Segundo Aire»: en vez de caer, se levanta una vez con la vida llena y un momento a salvo
      if (victim.hp <= 0 && victim.zPerks?.has('revive')) {
        victim.zPerks.delete('revive');
        victim.hp = victim.maxHp;
        victim.zShieldUntil = now + ZOMBIE_PERKS.revive.shieldMs;
        this.emitZombiePerks(victim, { revived: true });
      }
      return;
    }
    victim.zLastHit = { head: Boolean(isHeadshot), source: sourceName };
    if (victim.hp > 0 && attacker && !attacker.isZombie) this.awardZombiePoints(attacker, this.zombieMatch.config.points.hit, 'hit', victim);
  },

  /** Una muerte (eliminatePlayer): la de un zombi da puntos y cuenta; la de un jugador puede acabar la partida. */
  onZombieModeDeath(victim, attacker) {
    const zm = this.zombieMatch;
    if (!zm || zm.ended) return;
    if (!victim.isZombie) {
      // Al caer se pierden las ventajas; el fin lo decide checkZombieDefeat (checkWinCondition)
      victim.zPerks = new Set();
      victim.maxHp = zm.config.playerHp;
      this.emitZombiePerks(victim);
      return;
    }
    victim.zRemoveAt = Date.now() + ZOMBIE_CORPSE_MS;
    this._botCrowd?.remove?.(victim.id);
    zm.kills += 1;
    this.maybeDropZombiePowerup(victim);
    if (attacker && !attacker.isZombie && this.players.has(attacker.id)) {
      const hit = victim.zLastHit || {};
      const melee = MELEE_SOURCES.has(hit.source);
      this.awardZombiePoints(attacker, killPoints({ melee, headshot: hit.head }, zm.config), melee ? 'melee' : hit.head ? 'head' : 'kill', victim);
    }
    this.emitZombieState();
  },

  /** Suma puntos a un jugador y se lo avisa (con el sitio del zombi, para el número flotante). */
  awardZombiePoints(p, amount, reason, at = null) {
    if (!p || p.isZombie || !(amount > 0)) return;
    if (Date.now() < (this.zombieMatch?.doublePointsUntil || 0)) amount *= 2; // Puntos Dobles
    p.zPoints = (p.zPoints || 0) + amount;
    p.zEarned = (p.zEarned || 0) + amount;
    this.io.to(p.id).emit(S2C.ZOMBIE_POINTS, {
      points: p.zPoints,
      gain: amount,
      reason,
      at: at ? { x: quantize(at.x, 1), y: quantize(at.y + 1.6, 1), z: quantize(at.z, 1) } : undefined
    });
  },

  /** Gasta puntos (compras de la fase siguiente). @returns {boolean} si alcanzaba */
  spendZombiePoints(p, cost) {
    if (!p || !(cost >= 0) || (p.zPoints || 0) < cost) return false;
    p.zPoints -= cost;
    this.io.to(p.id).emit(S2C.ZOMBIE_POINTS, { points: p.zPoints, gain: -cost, reason: 'buy' });
    return true;
  },

  /**
   * Compra con puntos, de pie junto al sitio: una barrera (se quita el muro y los zombis empiezan a nacer también en
   * esa franja), un arma de pared (si ya la tiene, su munición a mitad de precio), la caja de armas (una al azar que no
   * tenga) o una ventaja (una vez cada una; se pierden al caer).
   * @param {string} socketId
   * @param {'barrier' | 'weapon' | 'box' | 'perk'} kind
   * @param {string} id
   */
  handleZombieBuy(socketId, kind, id) {
    const zm = this.zombieMatch;
    const p = this.players.get(socketId);
    if (!zm || zm.ended || this.phase !== GAME_PHASE.PLAYING || !p || p.isZombie || !p.alive) return false;
    const layout = zm.config.layout;
    if (kind === 'barrier') {
      const def = layout.barriers.find((b) => b.id === id);
      if (!def || zm.opened.has(id) || Math.abs(p.x - def.x) > layout.buyRange) return false;
      if (!this.spendZombiePoints(p, def.cost)) return false;
      zm.opened.add(id);
      const col = zm.barriers.get(id);
      if (col) col.enabled = false;
      this.map.physics?.refresh?.();
      this.io.emit(S2C.ZOMBIE_BARRIER, { id, by: p.id, name: p.name });
      return true;
    }
    if (kind === 'weapon') {
      const def = layout.wallWeapons.find((w) => w.id === id);
      if (!def || !WEAPONS[def.weapon] || Math.hypot(p.x - def.x, p.z - def.z) > layout.buyRange) return false;
      const cost = p.weapons[def.weapon]?.unlocked ? def.ammoCost : def.cost;
      if (!this.spendZombiePoints(p, cost)) return false;
      if (!this.grantZombieWeapon(p, def.weapon)) {
        this.refundZombiePoints(p, cost);
        return false;
      }
      return true;
    }
    const near = (s) => Math.hypot(p.x - s.x, p.z - s.z) <= layout.buyRange;
    if (kind === 'box') {
      if (!layout.mysteryBox || !near(layout.mysteryBox)) return false;
      const pool = zm.config.boxWeapons.filter((w) => WEAPONS[w] && !p.weapons[w]?.unlocked);
      if (!pool.length) return false;
      const cost = zm.config.costs.mysteryBox;
      if (!this.spendZombiePoints(p, cost)) return false;
      const weapon = pool[Math.floor(zm.rng() * pool.length)];
      if (!this.grantZombieWeapon(p, weapon)) {
        this.refundZombiePoints(p, cost);
        return false;
      }
      return true;
    }
    if (kind === 'upgrade') {
      const st = layout.upgradeStation;
      const weapon = p.equipped;
      const spec = WEAPONS[weapon];
      if (!st || !near(st) || !spec?.magSize || weapon === 'fists' || !p.weapons[weapon]?.unlocked || p.zUpgraded?.has(weapon)) return false;
      if (!this.spendZombiePoints(p, zm.config.costs.upgrade)) return false;
      (p.zUpgraded ??= new Set()).add(weapon);
      p.weapons[weapon].mag = spec.magSize;
      if (spec.ownReserve) p.weapons[weapon].reserve = Math.max(p.weapons[weapon].reserve || 0, (spec.startAmmo || 2) * 2);
      else p.reserveAmmo = Math.max(p.reserveAmmo || 0, zm.config.upgradeReserveAmmo);
      this.sendZombieInventory(p);
      this.emitZombiePerks(p, { upgradedNow: weapon });
      return true;
    }
    if (kind === 'perk') {
      const st = layout.perkStations.find((s) => s.id === id);
      const def = st && ZOMBIE_PERKS[st.perk];
      if (!def || !near(st) || p.zPerks?.has(st.perk)) return false;
      if (!this.spendZombiePoints(p, zombiePerkCost(st.perk, this.matchHumans().length))) return false;
      (p.zPerks ??= new Set()).add(st.perk);
      if (def.maxHp) {
        p.maxHp = def.maxHp;
        p.hp = def.maxHp;
      }
      this.emitZombiePerks(p, { bought: st.perk });
      return true;
    }
    return false;
  },

  /** Derrota: no queda ningún jugador en pie (o todos salieron a la sala). */
  checkZombieDefeat() {
    const zm = this.zombieMatch;
    if (!zm || zm.ended || this.phase !== GAME_PHASE.PLAYING) return;
    const humans = this.matchHumans().filter((p) => !p.leftMatch);
    if (humans.some((p) => p.alive)) return;
    this.finishZombies();
  },

  /** Fin de la partida: ronda alcanzada, bajas totales y puntos de cada jugador. */
  finishZombies() {
    const zm = this.zombieMatch;
    if (!zm || zm.ended) return;
    zm.ended = true;
    const ranking = this.matchHumans()
      .map((p) => ({ id: p.id, name: p.name, isBot: false, kills: p.kills || 0, points: p.zEarned || 0, placement: 1 }))
      .sort((a, b) => b.points - a.points || b.kills - a.kills);
    this.announceGameOver({
      winnerId: null, // nadie gana: se mide hasta dónde llegaron
      winnerName: `Ronda ${Math.max(1, zm.round)}`,
      winnerKills: zm.kills,
      ranking,
      zombies: { round: Math.max(1, zm.round), kills: zm.kills, points: ranking.reduce((n, r) => n + r.points, 0) }
    });
  },

  /** Quita el modo (al volver a la sala o empezar otro). */
  clearZombieMatch() {
    if (!this.zombieMatch) return;
    this.timeOfDay = this.zombieMatch.prevTimeOfDay || this.timeOfDay;
    // El mapa puede servir para otra partida: sus muros quedan apagados
    for (const col of this.zombieMatch.barriers.values()) col.enabled = false;
    this.zombieMatch = null;
    for (const [id, p] of this.players.entries()) if (p.isZombie) this.players.delete(id);
  },

  /** Resumen del modo para el cliente. */
  serializeZombieMatch() {
    const zm = this.zombieMatch;
    if (!zm) return null;
    const now = Date.now();
    let alive = 0;
    const points = {};
    const limbs = {}; // zombis vivos a los que les falta algo (para quien llega tarde)
    for (const p of this.players.values()) {
      if (p.isZombie) {
        if (p.alive) alive++;
        if (p.alive && p.zLimbs) limbs[p.id] = p.zLimbs;
      } else points[p.id] = p.zPoints || 0;
    }
    return {
      round: zm.round,
      state: zm.state,
      nextInMs: zm.state === 'break' ? Math.max(0, zm.nextRoundAt - now) : 0,
      remaining: zm.toSpawn + alive,
      total: zm.roundTotal,
      kills: zm.kills,
      opened: [...zm.opened],
      powerups: [...zm.powerups.values()].map((pu) => ({ id: pu.id, type: pu.type, x: pu.x, y: pu.y, z: pu.z })),
      effects: { instaKill: Math.max(0, zm.instaKillUntil - now), doublePoints: Math.max(0, zm.doublePointsUntil - now) },
      points,
      limbs
    };
  },

  emitZombieState() {
    this.io.emit(S2C.ZOMBIE_STATE, this.serializeZombieMatch());
  }
};
