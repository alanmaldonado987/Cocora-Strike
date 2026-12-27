// server/room/gunGame.js
// Modo Carrera de armas (shared/gunGameMode.js): todos contra todos en un escenario de Resurgimiento. Cada baja sube
// a quien la hace al arma siguiente de una lista barajada al empezar; el último nivel es el machete y una baja con él
// gana la partida. Si se acaba el tiempo, gana quien vaya más adelante (nivel, bajas, menos muertes).
//
// El estado vive en this.teamMatch con kind 'gungame' y la forma del de Resurgimiento: así sirven su reaparición
// (respawnParticipant, RESURGENCE_RESPAWN), resetForTeamRound, el daño de combate y las metas de los bots. Nadie tiene
// bando (team null): isAlly es siempre falso y todos son rivales. Sin botín en el suelo ni cajas de caídos: las armas
// solo llegan subiendo de nivel. Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { GAME_PHASE, STORM_STATE, WEAPONS, createRNG } from '../../shared/mapData.js';
import { TEAM_ROUND_STATE, DEFAULT_TEAM_CONFIG } from '../../shared/teamMode.js';
import { RESPAWN_DELAY_MS, pickRespawnPoint } from '../../shared/resurgenceMode.js';
import {
  DEFAULT_GUN_GAME_CONFIG,
  sanitizeGunGameConfig,
  buildGunGameOrder,
  gunGameWeaponAt,
  isGunGameWinningKill,
  gunGameStandings
} from '../../shared/gunGameMode.js';
import { S2C } from '../../shared/protocol.js';

/** Tope de bots de relleno. */
const MAX_GUN_GAME_BOTS = 11;
/** Radio de la «tormenta» del modo: tan grande que nunca alcanza a nadie (el escenario tiene paredes). */
const NO_STORM_RADIUS = 5000;

export const gunGameMethods = {
  /** Opciones elegidas en la sala (las manda el anfitrión, ya saneadas). */
  setGunGameConfig(raw) {
    if (this.phase === GAME_PHASE.PLAYING) return;
    this.gunGameConfig = sanitizeGunGameConfig(raw, this.gunGameConfig || DEFAULT_GUN_GAME_CONFIG);
    if (this.phase === GAME_PHASE.LOBBY) this.broadcastLobbyState?.();
  },

  /**
   * Participantes: fuera los bots anteriores, los humanos sin bando y bots (sin bando) hasta cfg.players si se pidió.
   * Sin rivales no hay partida: con un solo humano entra al menos un bot.
   */
  prepareGunGameRoster(cfg) {
    this.practice = false;
    this.removePracticeDummies?.();
    this.botDifficulty = cfg.botDifficulty;
    for (const [id, p] of this.players.entries()) if (p.isBot) this.players.delete(id);
    const humans = this.teamHumans();
    for (const p of humans) {
      p.spectating = false;
      p.team = null;
    }
    const addBot = () => {
      const bot = this._spawnOneBot({ ignoreCap: true });
      if (!bot) return false;
      bot.team = null;
      bot.teamBot = true; // clearTeamMatch los quita al volver a la sala
      return true;
    };
    if (cfg.fillBots) {
      for (let n = humans.length; n < cfg.players; n++) {
        if (this.countBots() >= MAX_GUN_GAME_BOTS || !addBot()) break;
      }
    }
    if (humans.length + this.countBots() < 2) addBot();
  },

  /** Empieza la partida: participantes, el escenario, el orden de las armas, cada uno en un punto y el reloj. */
  startGunGame() {
    if (this.phase === GAME_PHASE.PLAYING) return;
    const cfg = (this.gunGameConfig = sanitizeGunGameConfig(this.gunGameConfig || DEFAULT_GUN_GAME_CONFIG));
    this.prepareGunGameRoster(cfg);

    this.setNextMapId(cfg.mapId);
    this.beginMatchMap();
    this.plane = null;
    const bases = this.map.teamBases;
    const now = Date.now();
    const order = buildGunGameOrder(createRNG((this.seed * 7919 + now) >>> 0));
    this.teamMatch = {
      kind: 'gungame',
      // Lo que leen las partes compartidas con Equipos y Resurgimiento (resetForTeamRound, daño, bots)
      config: {
        ...DEFAULT_TEAM_CONFIG,
        ...cfg,
        planeDrop: false,
        roundsToWin: 1,
        roundTimeSec: cfg.durationSec,
        friendlyFire: false,
        revive: false,
        loot: false,
        startHp: 100,
        wildlife: false,
        weapons: 'gungame'
      },
      bases: { A: bases.A, B: bases.B, center: { x: (bases.A.x + bases.B.x) / 2, z: (bases.A.z + bases.B.z) / 2 } },
      zone: null,
      round: 1,
      score: { A: 0, B: 0 },
      order,
      /** id -> nivel (índice en order) */
      levels: new Map(),
      /** id -> muertes */
      deaths: new Map(),
      roundState: TEAM_ROUND_STATE.FIGHTING,
      roundEndsAt: now + cfg.durationSec * 1000,
      intermissionUntil: 0,
      lastRoundWinner: null,
      roundRng: createRNG(this.seed + 7),
      respawnAt: new Map(),
      winnerId: null,
      ended: false
    };
    this.storm = {
      centerX: 0,
      centerZ: 0,
      radius: NO_STORM_RADIUS,
      startRadius: NO_STORM_RADIUS,
      targetRadius: NO_STORM_RADIUS,
      phaseIndex: 0,
      state: STORM_STATE.WAITING,
      timer: cfg.durationSec,
      dps: 0
    };
    this.stormDamageAccum = 0;
    this.resetExplosives();
    this.resetDrones();
    this.resetBridges();
    this.resetAirdrops?.();
    this.vehicles = new Map(); // a pie, como Resurgimiento
    this.loot.clear(); // sin botín: las armas llegan subiendo de nivel
    this.wildlife.clear();

    // Cada uno en un punto de reaparición, lo más lejos posible de los ya puestos
    const placed = [];
    for (const p of this.players.values()) {
      if (p.isDummy || p.leftMatch) continue;
      const point = pickRespawnPoint(this.map.spawnPoints, placed, []);
      this.resetForTeamRound(p, point);
      p.kills = 0;
      placed.push({ x: p.x, z: p.z });
    }
    this.emitTeamGameStarted();
  },

  /** Nivel de un participante (0 = primera arma). */
  gunGameLevel(p) {
    return this.teamMatch?.levels.get(p.id) || 0;
  },

  /** Armamento del nivel: solo esa arma (con munición de sobra) y el machete. Lo llama applyTeamLoadout. */
  applyGunGameLoadout(p) {
    const tm = this.teamMatch;
    const id = gunGameWeaponAt(tm.order, this.gunGameLevel(p));
    p.weapons = this.createFreshWeaponsMap();
    p.throwables = {};
    p.equipped = 'fists';
    p.reserveAmmo = 0;
    p.medkits = 0;
    p.bandages = 2;
    p.drinks = [];
    this.clearDrinkEffect(p, true);
    p.armor = 0;
    p.shield = 0;
    p.attachments = {};
    p.fullArsenal = false;
    p.reloadingUntil = 0;
    p.reloadWeapon = null;
    const spec = WEAPONS[id];
    const slot = p.weapons[id];
    if (id === 'fists' || !spec || !slot) return;
    slot.unlocked = true;
    slot.mag = spec.magSize || 0;
    if (spec.ownReserve) slot.reserve = Math.max(8, (spec.magSize || 1) * 4);
    p.reserveAmmo = Math.max(120, (spec.magSize || 10) * 6);
    p.equipped = id;
  },

  /** Sube de nivel a quien está vivo: cambia su arma ya y avisa (a él, con el inventario nuevo). */
  gunGameLevelUp(p) {
    const tm = this.teamMatch;
    const level = this.gunGameLevel(p);
    if (p.alive) {
      if (p.healingUntil > 0) this.cancelHealForPlayer?.(p);
      this.applyGunGameLoadout(p);
    }
    this.io.emit(S2C.GUN_GAME_LEVEL, {
      playerId: p.id,
      playerName: p.name,
      level,
      weapon: gunGameWeaponAt(tm.order, level),
      total: tm.order.length,
      loadout:
        p.isBot || !p.alive
          ? undefined
          : { weapons: p.weapons, reserveAmmo: p.reserveAmmo, equipped: p.equipped, bandages: p.bandages, medkits: p.medkits }
    });
  },

  /**
   * Una muerte: sube de nivel a quien la hizo (o, si estaba en el último y fue con el machete, gana), cuenta la muerte
   * de la víctima y programa su reaparición. Sin caja de caído: sus armas no se recogen.
   */
  onGunGameDeath(victim, attacker, sourceName) {
    const tm = this.teamMatch;
    if (!tm || tm.ended || this.phase !== GAME_PHASE.PLAYING) return;
    tm.deaths.set(victim.id, (tm.deaths.get(victim.id) || 0) + 1);
    victim.deathPos = { x: victim.x, y: victim.y, z: victim.z };
    if (attacker && attacker.id !== victim.id && this.players.has(attacker.id) && !tm.winnerId) {
      const level = this.gunGameLevel(attacker);
      if (isGunGameWinningKill(tm.order, level, sourceName)) {
        // Termina en el tick siguiente (después del aviso de esta baja)
        tm.winnerId = attacker.id;
      } else if (level < tm.order.length - 1) {
        tm.levels.set(attacker.id, level + 1);
        this.gunGameLevelUp(attacker);
      }
    }
    if (sourceName !== 'quit' && !victim.leftMatch) tm.respawnAt.set(victim.id, Date.now() + RESPAWN_DELAY_MS);
    this.emitGunGameState();
  },

  /** Cada tick: ganador pendiente, reloj, reapariciones y fin por tiempo. */
  updateGunGame(dt, now) {
    const tm = this.teamMatch;
    if (!tm || tm.ended) return;
    if (tm.winnerId) {
      this.finishGunGame(this.players.get(tm.winnerId) || null);
      return;
    }
    this.storm.timer = Math.max(0, (tm.roundEndsAt - now) / 1000);
    if (now >= tm.roundEndsAt) {
      this.finishGunGame(null);
      return;
    }
    for (const [id, at] of tm.respawnAt) {
      if (now < at) continue;
      const p = this.players.get(id);
      if (!p || p.leftMatch || p.alive) {
        tm.respawnAt.delete(id);
        continue;
      }
      this.respawnParticipant(p); // resurgence.js: punto lejos de los rivales y el arma de su nivel
    }
  },

  /** Clasificación de la partida (participantes con su nivel, bajas y muertes). */
  gunGameStandings() {
    const tm = this.teamMatch;
    const rows = [];
    for (const p of this.players.values()) {
      if (p.isDummy || p.spectating) continue;
      rows.push({ id: p.id, name: p.name, isBot: p.isBot, kills: p.kills || 0, level: this.gunGameLevel(p), deaths: tm.deaths.get(p.id) || 0 });
    }
    return gunGameStandings(rows);
  },

  /**
   * Fin de la partida: con `winner`, quien hizo la baja con el machete; sin él (tiempo o sin humanos), el que va
   * primero en la clasificación.
   */
  finishGunGame(winner) {
    const tm = this.teamMatch;
    if (!tm || tm.ended) return;
    tm.ended = true;
    tm.respawnAt.clear();
    const standings = this.gunGameStandings();
    if (winner) {
      const i = standings.findIndex((r) => r.id === winner.id);
      if (i > 0) standings.unshift(standings.splice(i, 1)[0]);
    }
    const first = standings[0] || null;
    const ranking = standings.map((r, i) => ({ id: r.id, name: r.name, isBot: r.isBot, kills: r.kills, placement: i + 1 }));
    this.announceGameOver({
      winnerId: first ? first.id : null,
      winnerName: first ? first.name : 'Nadie',
      winnerKills: first ? first.kills : 0,
      ranking,
      teams: {
        kind: 'gungame',
        winner: null,
        winnerId: first ? first.id : null,
        reason: winner ? 'knife' : 'time',
        total: tm.order.length,
        standings: standings.map((r) => ({ id: r.id, name: r.name, level: r.level, kills: r.kills, deaths: r.deaths }))
      }
    });
  },

  /** Resumen del modo para el cliente: orden de las armas, niveles, muertes, reloj y reapariciones pendientes. */
  serializeGunGame() {
    const tm = this.teamMatch;
    const now = Date.now();
    const respawnAt = {};
    for (const [id, at] of tm.respawnAt) respawnAt[id] = Math.max(0, at - now);
    return {
      kind: 'gungame',
      round: 1,
      score: { A: 0, B: 0 },
      config: { ...tm.config },
      roundTimeLeftMs: Math.max(0, tm.roundEndsAt - now),
      respawnAt,
      order: tm.order.slice(),
      levels: Object.fromEntries(tm.levels),
      deaths: Object.fromEntries(tm.deaths)
    };
  },

  emitGunGameState() {
    this.io.emit(S2C.GUN_GAME_STATE, this.serializeGunGame());
  }
};
