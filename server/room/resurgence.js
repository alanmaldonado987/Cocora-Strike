// server/room/resurgence.js
// Modo Resurgimiento (docs/superpowers/specs/2026-12-15-resurgimiento-design.md): dos escuadras en un escenario
// pequeño, se reaparece a los RESPAWN_DELAY_MS de morir y, al acabar el tiempo, gana la escuadra con más bajas.
// Reglas puras en shared/resurgenceMode.js.
//
// El estado vive en this.teamMatch con kind: 'resurgence' y la forma del modo Equipos (bandos, config con
// friendlyFire/revive/startHp/weapons, bases, roundState FIGHTING): así lo que ya mira this.teamMatch sigue sirviendo
// (aliados, daño entre compañeros, metas de los bots hacia el enemigo, vehículos, salir a la sala, resetForTeamRound).
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { GAME_PHASE, STORM_STATE, createRNG, hasLineOfSight } from '../../shared/mapData.js';
import { TEAMS, TEAM_ROUND_STATE, DEFAULT_TEAM_CONFIG, isAlly, isTeamId } from '../../shared/teamMode.js';
import {
  DEFAULT_RESURGENCE_CONFIG,
  RESPAWN_DELAY_MS,
  sanitizeResurgenceConfig,
  resurgenceWinner,
  pickRespawnPoint
} from '../../shared/resurgenceMode.js';
import { buildDeathCrateContents } from '../../shared/crate.js';
import { S2C, quantize } from '../../shared/protocol.js';

/** Tope de bots (como en Equipos). */
const MAX_RESURGENCE_BOTS = 14;
/** Radio de la «tormenta» del modo: tan grande que nunca alcanza a nadie (el escenario tiene paredes). */
const NO_STORM_RADIUS = 5000;
const EYE = 1.5;
/** Cajas de caídos que quedan en el suelo a la vez: al pasar, se quita la más vieja (no se acumulan en 15 min). */
export const MAX_RESURGENCE_DEATH_CRATES = 20;

export const resurgenceMethods = {
  /** Opciones elegidas en la sala (las manda el anfitrión, ya saneadas). */
  setResurgenceConfig(raw) {
    if (this.phase === GAME_PHASE.PLAYING) return;
    this.resurgenceConfig = sanitizeResurgenceConfig(raw, this.resurgenceConfig || DEFAULT_RESURGENCE_CONFIG);
    if (this.phase === GAME_PHASE.LOBBY) this.broadcastLobbyState?.();
  },

  /** Empieza la partida: escuadras (rellenas con bots), el escenario, el arma inicial y el reloj. */
  startResurgence() {
    if (this.phase === GAME_PHASE.PLAYING) return;
    const cfg = (this.resurgenceConfig = sanitizeResurgenceConfig(this.resurgenceConfig || DEFAULT_RESURGENCE_CONFIG));
    this.prepareTeamRoster(cfg, MAX_RESURGENCE_BOTS);

    this.setNextMapId(cfg.mapId);
    this.beginMatchMap();
    this.plane = null;
    const bases = this.map.teamBases;
    const now = this.now();
    this.teamMatch = {
      kind: 'resurgence',
      // Lo que leen las partes compartidas con Equipos (resetForTeamRound, applyTeamLoadout, daño entre aliados, bots)
      config: {
        ...DEFAULT_TEAM_CONFIG,
        ...cfg,
        planeDrop: false,
        roundsToWin: 1,
        roundTimeSec: cfg.durationSec,
        friendlyFire: false,
        revive: false,
        loot: true,
        startHp: 100,
        wildlife: false
      },
      bases: { A: bases.A, B: bases.B, center: { x: (bases.A.x + bases.B.x) / 2, z: (bases.A.z + bases.B.z) / 2 } },
      zone: null,
      round: 1,
      score: { A: 0, B: 0 },
      deaths: { A: 0, B: 0 },
      roundState: TEAM_ROUND_STATE.FIGHTING,
      roundEndsAt: now + cfg.durationSec * 1000,
      intermissionUntil: 0,
      lastRoundWinner: null,
      roundRng: createRNG(this.seed + 7),
      respawnAt: new Map(),
      deathCrates: [],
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
    this.vehicles = new Map(); // sin vehículos: el escenario es para ir a pie
    this.loot.clear();
    this.wildlife.clear();
    this.spawnInitialLoot();
    this.filterTeamLoot();

    this.placeTeamsAtBases(bases, (p) => {
      p.kills = 0;
    });
    this.emitTeamGameStarted();
  },

  /**
   * Una muerte: baja para la escuadra del atacante (si es un enemigo), muerte para la de la víctima, su botín al
   * suelo y la reaparición en RESPAWN_DELAY_MS. Tras el fin no cuenta nada.
   */
  onResurgenceDeath(victim, attacker, sourceName) {
    const tm = this.teamMatch;
    if (!tm || tm.ended || this.phase !== GAME_PHASE.PLAYING) return;
    if (isTeamId(victim.team)) tm.deaths[victim.team] += 1;
    if (attacker && attacker.id !== victim.id && this.players.has(attacker.id) && isTeamId(attacker.team) && !isAlly(attacker, victim)) {
      tm.score[attacker.team] += 1;
    }
    victim.deathPos = { x: victim.x, y: victim.y, z: victim.z };
    if (sourceName !== 'quit') {
      const crate = this.spawnCrate(buildDeathCrateContents(victim), victim.x, victim.y, victim.z, { ownerName: victim.name });
      if (crate) this.trackResurgenceCrate(crate.id);
      if (!victim.leftMatch) tm.respawnAt.set(victim.id, this.now() + RESPAWN_DELAY_MS);
    }
    this.emitResurgenceState();
  },

  /** Anota una caja de caído y quita las más viejas por encima del tope (el cliente la borra con contenido vacío). */
  trackResurgenceCrate(lootId) {
    const list = this.teamMatch.deathCrates;
    list.push(lootId);
    while (list.length > MAX_RESURGENCE_DEATH_CRATES) {
      const old = list.shift();
      if (!this.loot.delete(old)) continue;
      this.io.emit(S2C.CRATE_TAKEN, { lootId: old, contents: [] });
    }
  },

  /** Vuelve a la partida en un punto de reaparición, con vida completa y el arma inicial (las bajas se conservan). */
  respawnParticipant(p) {
    const tm = this.teamMatch;
    tm.respawnAt.delete(p.id);
    const enemies = [];
    const allies = [];
    for (const o of this.players.values()) {
      if (!o.alive || o.spectating || o.isDummy || o.id === p.id) continue;
      (isAlly(o, p) ? allies : enemies).push(o);
    }
    const map = this.map;
    const sees = (pt, e) =>
      hasLineOfSight(map, { x: e.x, y: e.y + EYE, z: e.z }, { x: pt.x, y: map.getGroundHeightAt(pt.x, pt.z) + EYE, z: pt.z });
    const point = pickRespawnPoint(map.spawnPoints, enemies, allies, sees);
    const kills = p.kills || 0;
    this.resetForTeamRound(p, point);
    p.kills = kills;
    if (p.isBot && p.ai) {
      p.ai.navPath = null;
      p.ai.navGoal = null;
      p.ai.navIdx = 0;
      p.ai.navRepathAt = 0;
    }
    this._botCrowd?.remove?.(p.id);
    this.io.emit(S2C.RESURGENCE_RESPAWN, {
      playerId: p.id,
      playerName: p.name,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      hp: p.hp,
      maxHp: p.maxHp,
      loadout: p.isBot
        ? undefined
        : { weapons: p.weapons, reserveAmmo: p.reserveAmmo, equipped: p.equipped, bandages: p.bandages, medkits: p.medkits }
    });
    // (Carrera de armas también reaparece por aquí: server/room/gunGame.js)
    if (tm.kind === 'gungame') this.emitGunGameState();
    else this.emitResurgenceState();
  },

  /** Cada tick: reloj, reapariciones pendientes y fin por tiempo. */
  updateResurgence(dt, now) {
    const tm = this.teamMatch;
    if (!tm || tm.ended) return;
    this.storm.timer = Math.max(0, (tm.roundEndsAt - now) / 1000);
    if (now >= tm.roundEndsAt) {
      this.finishResurgence();
      return;
    }
    for (const [id, at] of tm.respawnAt) {
      if (now < at) continue;
      const p = this.players.get(id);
      if (!p || p.leftMatch || p.alive) {
        tm.respawnAt.delete(id);
        continue;
      }
      this.respawnParticipant(p);
    }
  },

  /** Fin por tiempo: pantalla final con la escuadra ganadora (o empate), bajas y muertes. */
  finishResurgence() {
    const tm = this.teamMatch;
    if (!tm || tm.ended) return;
    tm.ended = true;
    tm.respawnAt.clear();
    const winner = resurgenceWinner(tm.score, tm.deaths);
    const ranking = this.teamRanking(winner);
    const best = ranking.slice().sort((a, b) => b.kills - a.kills)[0] || null;
    this.announceGameOver({
      winnerId: best ? best.id : null,
      winnerName: winner ? `Escuadra ${TEAMS[winner].label}` : 'Empate',
      winnerKills: winner ? tm.score[winner] : tm.score.A,
      ranking,
      teams: {
        kind: 'resurgence',
        winner,
        score: { ...tm.score },
        deaths: { ...tm.deaths },
        labels: { A: TEAMS.A.label, B: TEAMS.B.label },
        bestId: best ? best.id : null
      }
    });
  },

  /** Resumen del modo para el cliente (marcador, muertes, reloj y reapariciones pendientes). */
  serializeResurgence() {
    const tm = this.teamMatch;
    const now = this.now();
    const respawnAt = {};
    for (const [id, at] of tm.respawnAt) respawnAt[id] = Math.max(0, at - now);
    return {
      kind: 'resurgence',
      round: 1,
      score: { ...tm.score },
      deaths: { ...tm.deaths },
      config: { ...tm.config },
      roundTimeLeftMs: Math.max(0, tm.roundEndsAt - now),
      respawnAt,
      bases: {
        A: { x: quantize(tm.bases.A.x, 1), z: quantize(tm.bases.A.z, 1) },
        B: { x: quantize(tm.bases.B.x, 1), z: quantize(tm.bases.B.z, 1) }
      }
    };
  },

  emitResurgenceState() {
    this.io.emit(S2C.RESURGENCE_STATE, this.serializeResurgence());
  }
};

