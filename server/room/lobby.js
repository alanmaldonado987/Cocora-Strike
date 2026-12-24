// server/room/lobby.js
// Lobby: entrada/salida de jugadores, bots de sala, inicio y reinicio de partida.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import {
  DEFAULT_MAP_SEED,
  BOT_DIFFICULTIES,
  TRANSPORT_AIRCRAFT_TYPES,
  PARACHUTE_CONFIG,
  SWIM_CONFIG,
  generateMap,
  generateMapSteps,
  isScenarioMapId,
  isMaleconMapId,
  sanitizeMapId,
  sanitizeTimeOfDay,
  sanitizeCloudiness,
  createRNG,
  GAME_PHASE,
  MOVE_MODE,
  PLAYER_STATE,
  attachPhysicsWorld,
  attachPhysicsWorldSteps,
  disposePhysicsWorld
} from '../../shared/mapData.js';
import { BOT_NAMES } from './constants.js';
import { createBasculeControl } from '../../shared/map/maleconSouthLayout.js';
import { S2C, quantize } from '../../shared/protocol.js';
import { isAlly } from '../../shared/teamMode.js';
import { dsin, dcos, datan2 } from '../../shared/detMath.js';

/** Mensajes del chat de la sala que se guardan para quien entra después. */
const LOBBY_CHAT_KEEP = 40;
/** Mapa siguiente en la sala (prepareNextMap): espera antes de empezar, trabajo seguido y descanso entre tramos (ms). */
const MAP_AHEAD_DELAY_MS = 300;
const MAP_STEP_BUDGET_MS = 8;
const MAP_STEP_PAUSE_MS = 8;

/** Copia barajada con el generador de la partida. */
function shuffled(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const lobbyMethods = {
  /**
   * Entra un humano (o uno que ya está cambia de apodo).
   * @param {{ emit: Function, id: string }} socket
   * @param {string} nickname
   * @param {{ playerId?: string, resumeToken?: string }} [opts] resumeToken: ficha para volver tras un corte (connections.js)
   */
  addHumanPlayer(socket, nickname, { playerId = socket.id, resumeToken } = {}) {
    // JOIN_LOBBY repetido desde el mismo socket (doble clic, reintento): antes reemplazaba al jugador por uno
    // nuevo y, en plena partida, lo dejaba muerto/espectador. Ahora se reconfirma el id y la sala y, si trae otro
    // apodo (el jugador lo cambió en la sala), se actualiza para todos sin tener que recargar la página.
    if (this.players.has(playerId)) {
      const current = this.players.get(playerId);
      const name = String(nickname || '').trim().slice(0, 16);
      if (name && current.name !== name) current.name = name;
      socket.emit(S2C.LOBBY_JOINED, { selfId: playerId, phase: this.phase });
      this.broadcastLobbyState?.();
      return;
    }
    const p = this.createFreshParticipant(playerId, nickname, false);
    if (!this.hostId || !this.players.has(this.hostId)) this.hostId = playerId;
    if (this.phase === GAME_PHASE.PLAYING) {
      p.alive = false;
      p.spectating = true;
      p.state = PLAYER_STATE.SPECTATING;
      p.x = 56;
      p.y = 58;
      p.z = 4;
      this.players.set(playerId, p);
      this.requestKeyframe(p.id); // solo para él: reiniciar el códec reenviaba todo a todos
      socket.emit(S2C.JOINED_MIDGAME, {
        selfId: playerId,
        matchId: this.matchId,
        seed: this.seed,
        mapId: this.mapId,
        timeOfDay: this.timeOfDay,
        cloudiness: this.cloudiness || 'auto',
        ...this.serializeWorldState(),
        storm: this.storm,
        plane: this.plane,
        botDifficulty: this.botDifficulty,
        teams: this.serializeTeamMatch?.() || null
      });
    } else {
      this.players.set(playerId, p);
      this.coverAwayHost();
      this.syncLobbyBotsCount(this.desiredBotCount);
      this.checkAutoLobbyStart();
    }
    // Primero el id propio y después el estado de la sala: si llegaba al revés, el cliente pintaba la sala sin
    // saber que era el anfitrión y dejaba los botones de inicio bloqueados hasta que entrara otro jugador.
    socket.emit(S2C.LOBBY_JOINED, { selfId: playerId, phase: this.phase, resumeToken });
    if (this.lobbyChat?.length) socket.emit(S2C.LOBBY_CHAT_HISTORY, { messages: this.lobbyChat });
    this.broadcastLobbyState();
    return p;
  },

  /**
   * Un jugador que había perdido la conexión vuelve con otro socket (server/connections.js): sigue siendo el mismo, con su
   * cuerpo, su inventario y su sitio. Recibe el mundo como está ahora (pudo perderse botín recogido, puertas, daños...).
   */
  resumeHumanPlayer(socket, playerId, { resumeToken } = {}) {
    const p = this.players.get(playerId);
    this.setPlayerAway(playerId, false);
    socket.emit(S2C.LOBBY_JOINED, { selfId: playerId, phase: this.phase, resumeToken, resumed: true });
    if (this.phase === GAME_PHASE.PLAYING) {
      p.selfSig = null; // lo privado, otra vez
      // La página pudo recargarse: sus pasos de entrada empiezan a contar desde uno
      p.inputQueue = [];
      p.lastProcessedSeq = 0;
      this.resetSilence(p, 0);
      this.requestKeyframe(playerId);
      const playing = p.alive && !p.spectating;
      if (playing) this.sendSelfStates();
      socket.emit(S2C.RESUMED, {
        selfId: playerId,
        matchId: this.matchId,
        alive: playing,
        seed: this.seed,
        mapId: this.mapId,
        timeOfDay: this.timeOfDay,
        cloudiness: this.cloudiness || 'auto',
        ...this.serializeWorldState(),
        players: this.serializePlayers(),
        storm: this.storm,
        plane: this.plane,
        botDifficulty: this.botDifficulty,
        practice: Boolean(this.practice),
        practiceLoadouts: playing ? { [playerId]: { weapons: p.weapons, reserveAmmo: p.reserveAmmo } } : undefined,
        teams: this.serializeTeamMatch?.() || null
      });
      this.sendDroneItems?.(p);
    } else if (this.phase === GAME_PHASE.ENDED && this.lastGameOver) {
      socket.emit(S2C.GAME_OVER, this.lastGameOver);
    }
    if (this.lobbyChat?.length) socket.emit(S2C.LOBBY_CHAT_HISTORY, { messages: this.lobbyChat });
    this.broadcastLobbyState();
    return p;
  },

  /**
   * Un jugador perdió la red (se le espera) o volvió. En la sala no puede quedarse el mando en manos de quien no está: pasa
   * a otro humano conectado, y al volver lo recupera (resumeHumanPlayer avisa a todos).
   */
  setPlayerAway(playerId, isAway) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.away = isAway;
    p.inputQueue = []; // desde aquí lo mueven los pasos neutros (runAwaySteps), o las entradas nuevas si volvió
    if (!isAway && this.awayHostId === playerId) {
      this.hostId = playerId;
      this.awayHostId = null;
    } else if (this.phase !== GAME_PHASE.PLAYING && this.coverAwayHost() && isAway) this.broadcastLobbyState();
  },

  /**
   * Fuera de la partida, si el anfitrión es alguien a quien se espera, manda otro conectado mientras tanto (si lo hay).
   * awayHostId recuerda a quien lo tenía.
   * @returns {boolean} si cambió
   */
  coverAwayHost() {
    if (!this.players.get(this.hostId)?.away) return false;
    const present = Array.from(this.players.values()).find((p) => !p.isBot && !p.away);
    if (!present) return false;
    this.awayHostId ??= this.hostId;
    this.hostId = present.id;
    return true;
  },

  /**
   * Chat de la sala: lo escribe un jugador real y le llega a todos (con su nombre y su bando, si tiene).
   * Se guardan los últimos LOBBY_CHAT_KEEP mensajes para quien entre después. En una partida de Equipos, lo de quien la
   * juega (el chat rápido del móvil) es solo para su bando, como las marcas (pings.js), y no queda en la sala.
   * @returns {object|null} el mensaje difundido
   */
  handleLobbyChat(socketId, text) {
    const p = this.players.get(socketId);
    if (!p || p.isBot || typeof text !== 'string' || !text) return null;
    const msg = { id: `m${(this.nextChatId = (this.nextChatId || 0) + 1)}`, from: p.id, name: p.name, team: p.team || null, text, t: this.now() };
    if (this.phase === GAME_PHASE.PLAYING && this.teamMatch && p.team && !p.spectating && !p.leftMatch) {
      const teamMsg = { ...msg, scope: 'team' };
      for (const other of this.players.values()) {
        if (!other.isBot && (other.id === p.id || isAlly(p, other))) this.io.to(other.id).emit(S2C.LOBBY_CHAT_MESSAGE, teamMsg);
      }
      return teamMsg;
    }
    this.lobbyChat.push(msg);
    if (this.lobbyChat.length > LOBBY_CHAT_KEEP) this.lobbyChat.splice(0, this.lobbyChat.length - LOBBY_CHAT_KEEP);
    this.io.emit(S2C.LOBBY_CHAT_MESSAGE, msg);
    return msg;
  },

  removePlayer(socketId) {
    const p = this.players.get(socketId);
    if (!p) return;
    const wasPlayingAlive = this.phase === GAME_PHASE.PLAYING && p.alive && !p.spectating;
    if (p.state === PLAYER_STATE.VEHICLE) this.exitVehicle(p, { forced: true });
    this.players.delete(socketId);
    this.sendGate?.forget(socketId);
    if (this.awayHostId === socketId) this.awayHostId = null;
    if (this.hostId === socketId) this.reassignHost();

    if (wasPlayingAlive) {
      this.io.emit(S2C.PLAYER_ELIMINATED, {
        victimId: p.id,
        victimName: p.name,
        killerName: 'Desconexión',
        reason: 'disconnect'
      });
      this.checkWinCondition();
    }

    const humansLeft = Array.from(this.players.values()).filter((pl) => !pl.isBot).length;
    // Quedan humanos, pero quizá ninguno en la partida (los demás ya cayeron o salieron a la sala)
    if (humansLeft > 0) {
      this.endMatchIfNoHumans();
      this.returnToLobbyIfUnwatched();
    }
    if (humansLeft === 0) {
      this.resetToLobby(true);
    } else {
      // (si se fue el último que jugaba o miraba, endMatchIfNoHumans y returnToLobbyIfUnwatched ya cerraron la partida)
      this.checkAutoLobbyStart();
      this.broadcastLobbyState();
    }
  },

  configureBots({ botDifficulty, botCount, aircraftType, mapId, timeOfDay, cloudiness } = {}) {
    if (this.phase !== GAME_PHASE.LOBBY) return;
    if (botDifficulty && BOT_DIFFICULTIES[botDifficulty]) {
      this.botDifficulty = botDifficulty;
    }
    if (typeof botCount === 'number' && Number.isFinite(botCount)) {
      this.desiredBotCount = Math.max(0, Math.min(8, Math.round(botCount)));
      this.syncLobbyBotsCount(this.desiredBotCount);
    }
    if (aircraftType && TRANSPORT_AIRCRAFT_TYPES.includes(aircraftType)) {
      this.aircraftPreference = aircraftType;
    }
    if (mapId) {
      const next = sanitizeMapId(mapId);
      this.lobbyMapId = next;
      // Un escenario elegido en la sala es también el de Resurgimiento
      if (isScenarioMapId(next)) {
        this.resurgenceConfig = { ...this.resurgenceConfig, mapId: next };
        this.gunGameConfig = { ...this.gunGameConfig, mapId: next };
      }
      // Otro mapa: el que se preparaba por adelantado ya no sirve
      if (next !== this.nextMapId) {
        this.nextMapId = next;
        if (this.mapAhead && this.phase !== GAME_PHASE.PLAYING) this.prepareNextMap();
      }
    }
    if (timeOfDay) {
      this.timeOfDay = sanitizeTimeOfDay(timeOfDay);
    }
    if (cloudiness) {
      this.cloudiness = sanitizeCloudiness(cloudiness);
    }
    this.broadcastLobbyState();
  },

  syncLobbyBotsCount(targetBots) {
    if (this.phase !== GAME_PHASE.LOBBY) return;
    const clamped = Math.max(0, Math.min(8, targetBots));
    const currentBots = Array.from(this.players.values()).filter((p) => p.isBot);

    if (currentBots.length < clamped) {
      const toAdd = clamped - currentBots.length;
      for (let i = 0; i < toAdd; i++) this._spawnOneBot();
    } else if (currentBots.length > clamped) {
      const toRemove = currentBots.length - clamped;
      for (let i = 0; i < toRemove; i++) {
        this.players.delete(currentBots[currentBots.length - 1 - i].id);
      }
    }
  },

  /** Crea un bot en la sala (máximo 8; el modo Equipos puede pasar el tope para rellenar los bandos). */
  _spawnOneBot({ ignoreCap = false } = {}) {
    const currentBots = Array.from(this.players.values()).filter((p) => p.isBot);
    if (currentBots.length >= 8 && !ignoreCap) return null;

    const usedNames = new Set(Array.from(this.players.values()).map((p) => p.name));
    const available = BOT_NAMES.filter((n) => !usedNames.has(n));
    const botName =
      available.length > 0
        ? available[Math.floor(this.random() * available.length)]
        : `Bot_${Math.floor(10 + this.random() * 89)}`;

    const botId = `bot_${this.now()}_${this.random().toString(36).slice(2, 7)}`;
    const bot = this.createFreshParticipant(botId, botName, true);
    this.players.set(botId, bot);
    return bot;
  },

  addBot() {
    if (this.phase !== GAME_PHASE.LOBBY) return;
    this._spawnOneBot();
    this.desiredBotCount = Array.from(this.players.values()).filter((p) => p.isBot).length;
    this.broadcastLobbyState();
  },

  clearBots() {
    if (this.phase !== GAME_PHASE.LOBBY) return;
    for (const [id, p] of this.players.entries()) {
      if (p.isBot) this.players.delete(id);
    }
    this.desiredBotCount = 0;
    this.broadcastLobbyState();
  },

  // Antes, con 2+ humanos arrancaba una cuenta atrás de 10 s que iniciaba la partida SIN el anfitrión. Ahora solo
  // el anfitrión inicia: el método se conserva (lo llaman entradas y salidas de la sala) y solo cancela cualquier
  // cuenta atrás pendiente.
  checkAutoLobbyStart() {
    this.lobbyCountdown = null;
  },

  /** ¿Puede este socket iniciar y configurar la partida? */
  isHost(socketId) {
    return Boolean(socketId) && socketId === this.hostId;
  },

  /** El anfitrión se fue: pasa al humano que lleva más tiempo en la sala (orden de entrada). */
  reassignHost() {
    const humans = Array.from(this.players.values()).filter((p) => !p.isBot);
    // Antes uno conectado que uno al que se espera por un corte de red
    this.hostId = (humans.find((p) => !p.away) ?? humans[0])?.id ?? null;
  },

  /**
   * El anfitrión cede el mando a otro humano de la sala. Devuelve true si cambió.
   * @param {string} byId quien lo pide (debe ser el anfitrión)
   * @param {string} targetId nuevo anfitrión
   */
  transferHost(byId, targetId) {
    const target = this.players.get(targetId);
    if (!this.isHost(byId) || !target || target.isBot || target.away || targetId === byId) return false;
    this.hostId = targetId;
    this.awayHostId = null; // a propósito: quien lo tenía antes ya no lo recupera
    this.broadcastLobbyState();
    return true;
  },

  /**
   * ¿Puede el anfitrión expulsar a este jugador? (otro humano que siga conectado). La desconexión del socket la
   * hace server/index.js; al cerrarse, removePlayer lo quita de la sala o de la partida.
   */
  canKick(byId, targetId) {
    const target = this.players.get(targetId);
    return this.isHost(byId) && Boolean(target) && !target.isBot && targetId !== byId;
  },

  /** Apariencia de armas elegida por un jugador (ya validada contra el catálogo). */
  setWeaponSkins(socketId, skins) {
    const p = this.players.get(socketId);
    if (!p || p.isBot) return;
    // La elección de la armería se recuerda: en partida, recoger otra variante cambia la apariencia solo hasta
    // la siguiente ronda
    // (en la práctica se cambian modelos para probarlos: eso no cambia la elección guardada de la armería)
    if (!(this.practice && this.phase === GAME_PHASE.PLAYING)) p.preferredSkins = skins;
    p.weaponSkins = skins;
    // En la sala los demás ven su personaje con la apariencia elegida
    if (this.phase === GAME_PHASE.LOBBY) this.broadcastLobbyState();
  },

  /** Personaje y arma inicial elegidos en la sala (ya validados con shared/loadout.js). */
  setLoadout(socketId, loadout, level) {
    const p = this.players.get(socketId);
    if (!p || p.isBot || !loadout) return;
    p.loadout = { ...loadout };
    if (Number.isFinite(level)) p.level = level;
    if (this.phase === GAME_PHASE.LOBBY) this.broadcastLobbyState();
  },

  /**
   * Pantalla final (Battle Royale y Equipos). Se guarda para quien vuelva de un corte (resumeHumanPlayer): matchId y endedAt
   * le dicen a su cliente si ya la había recibido.
   */
  announceGameOver(result) {
    this.phase = GAME_PHASE.ENDED;
    this.gameOverAt = this.now();
    this.lastGameOver = { matchId: this.matchId, endedAt: this.gameOverAt, ...result };
    if (this.coverAwayHost()) this.broadcastLobbyState(); // alguien que esté tiene que poder pedir otra partida
    this.io.emit(S2C.GAME_OVER, this.lastGameOver);
  },

  /** Número de la partida (o ronda) que empieza: quien vuelve de un corte sabe si sigue siendo la suya. */
  nextMatchId() {
    this.lastGameOver = null;
    this.matchId = (this.matchId || 0) + 1;
    return this.matchId;
  },

  /** Elige la semilla del mapa de la próxima partida (la sala la anuncia antes de iniciar). */
  pickNextSeed() {
    this.nextSeed = DEFAULT_MAP_SEED + Math.floor(this.random() * 900);
    // La malla de navegación de los bots (la del mapa elegido: semilla + mapa) se construye en otro hilo mientras la
    // sala espera
    this.navService?.request(this.nextSeed, sanitizeMapId(this.nextMapId));
    if (this.mapAhead) this.prepareNextMap();
  },

  /** El mapa elegido en la sala para Battle Royale, Equipos y Práctica (Resurgimiento puede haber cambiado nextMapId). */
  lobbyChosenMapId() {
    return isScenarioMapId(this.nextMapId) ? sanitizeMapId(this.lobbyMapId) : sanitizeMapId(this.nextMapId);
  },

  /**
   * Cambia el mapa de la próxima partida (el valle, el Gran Malecón o un escenario): pide su malla de navegación, lo arma por adelantado
   * si la sala lo hace y lo anuncia. Un id desconocido es el valle.
   * @param {string} mapId
   */
  setNextMapId(mapId) {
    const id = sanitizeMapId(mapId);
    if (id === this.nextMapId) return;
    // El escenario de Resurgimiento no borra lo que se eligió en la sala para los demás modos (lobbyChosenMapId)
    if (isScenarioMapId(id) && !isScenarioMapId(this.nextMapId)) this.lobbyMapId = this.nextMapId;
    this.nextMapId = id;
    this.navService?.request(this.nextSeed, id);
    if (this.mapAhead && this.phase !== GAME_PHASE.PLAYING) this.prepareNextMap();
    if (this.phase === GAME_PHASE.LOBBY) this.broadcastLobbyState?.();
  },

  /**
   * El mapa de nextSeed y su mundo de colisión, en la sala: cede el hilo entre pasos (MAP_STEP_BUDGET_MS) para que el chat,
   * los cambios de personaje y los latidos sigan. Al terminar, takeNextMap lo entrega; si la partida empieza antes, lo
   * que falte se hace ahí.
   */
  prepareNextMap() {
    const seed = this.nextSeed;
    const mapId = sanitizeMapId(this.nextMapId);
    this.discardMapJob(this.nextMap);
    // El mundo de colisión de la partida que acabó se suelta antes de armar el otro: nunca hay dos a la vez (la memoria de
    // Rapier crece y no vuelve). En la sala nadie hace consultas; el mapa en sí se conserva hasta empezar
    if (this.phase !== GAME_PHASE.PLAYING) disposePhysicsWorld(this.map);
    const job = (this.nextMap = { seed, mapId, map: null, done: false, steps: null });
    job.steps = (function* () {
      const map = yield* generateMapSteps(seed, mapId);
      job.map = map;
      yield* attachPhysicsWorldSteps(map);
      job.done = true;
    })();
    const run = () => {
      if (this.nextMap !== job || job.done) return;
      const until = performance.now() + MAP_STEP_BUDGET_MS;
      try {
        while (!job.steps.next().done && performance.now() < until);
      } catch (err) {
        console.error('[sala] no se pudo armar el próximo mapa por adelantado (se arma al empezar):', err);
        if (this.nextMap === job) this.nextMap = null;
        return;
      }
      if (!job.done) setTimeout(run, MAP_STEP_PAUSE_MS);
    };
    setTimeout(run, MAP_AHEAD_DELAY_MS);
  },

  /** Un mapa preparado que no se va a usar: suelta su mundo de colisión, entero o a medias. */
  discardMapJob(job) {
    job?.steps.return();
    disposePhysicsWorld(job?.map);
  },

  /** Mapa con física de esa semilla y ese mapa: el preparado en la sala (acabando lo que falte) o uno nuevo. */
  takeNextMap(seed, mapId = 'cocora') {
    const job = this.nextMap;
    this.nextMap = null;
    if (job?.seed === seed && job.mapId === mapId) {
      while (!job.done) if (job.steps.next().done) break;
      if (job.done) return job.map;
    }
    this.discardMapJob(job);
    const map = generateMap(seed, mapId);
    attachPhysicsWorld(map);
    return map;
  },

  broadcastLobbyState() {
    this.io.emit(S2C.LOBBY_STATE, this.lobbyState());
  },

  /** Estado de la sala (S2C.LOBBY_STATE). */
  lobbyState() {
    const list = Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      colorIdx: p.colorIdx,
      character: p.loadout?.character || 'auto',
      parachute: p.loadout?.parachute || 'auto',
      spectating: p.spectating,
      team: p.teamPref || null, // bando elegido para el modo Equipos
      // Para verse en la sala: arma inicial, apariencia de armas y nivel (los bots no se muestran)
      // Gesto (baile) en la sala: "id#n" o '' (shared/emotes.js)
      ...(p.isBot ? {} : { weaponSkins: p.preferredSkins || null, level: p.level || 1, emote: p.emote || '' })
    }));
    const botCount = list.filter((p) => p.isBot).length;
    return {
      phase: this.phase,
      players: list,
      botCount,
      botDifficulty: this.botDifficulty,
      aircraftType: this.aircraftPreference || 'auto',
      mapId: this.lobbyChosenMapId(),
      timeOfDay: this.timeOfDay || 'day',
      cloudiness: this.cloudiness || 'auto',
      hostId: this.hostId,
      nextSeed: this.nextSeed,
      nextMapId: this.nextMapId,
      resurgenceConfig: this.resurgenceConfig,
      gunGameConfig: this.gunGameConfig,
      teamConfig: this.teamConfig,
      countdown: this.lobbyCountdown !== null ? Math.ceil(this.lobbyCountdown) : null
    };
  },

  /**
   * Arranque común de la partida (Battle Royale y Equipos): fase, relojes y el mapa nuevo de la semilla elegida en la
   * sala (nextSeed), con su mundo de colisión, la malla de navegación pedida y el índice de puertas y ventanas.
   */
  beginMatchMap({ mapId, timeOfDay, cloudiness } = {}) {
    this.phase = GAME_PHASE.PLAYING;
    this.lobbyCountdown = null;
    this.matchStartTime = this.now();
    this.stormDamageAccum = 0;
    this.seed = this.nextSeed ?? DEFAULT_MAP_SEED + Math.floor(this.random() * 900);
    // Mapa elegido en la sala (Cocora o el Gran Malecón), hora del día y nubosidad; los bots navegan con la malla de ese mapa
    // (si el mapa cambió después de pickNextSeed se pide aquí; mientras se construye usan su esquiva local)
    this.mapId = sanitizeMapId(mapId ?? this.nextMapId);
    this.timeOfDay = sanitizeTimeOfDay(timeOfDay ?? this.timeOfDay);
    this.cloudiness = sanitizeCloudiness(cloudiness ?? this.cloudiness);
    this.attractionClockSec = 0;
    this.navService?.request(this.seed, this.mapId);
    disposePhysicsWorld(this.map);
    this.map = this.takeNextMap(this.seed, this.mapId);
    // Puente levadizo abajo al empezar (el mapa pudo quedar armado de antes)
    if (this.map?.southContext) this.map.southContext.bascule = createBasculeControl();
    this.syncMapInteractiveIndex();
    this.resetMatchInteractState();
    // Quien juega arma el mapa al empezar (cliente): todo espera a que avise (server/room/mapLoad.js)
    this.beginMapLoadWait();
  },

  /**
   * Estado del mundo que necesita un cliente al empezar (o al entrar a mitad): botín, puertas, ventanas rotas, daño de
   * casas y puentes, y fauna. Un solo lugar para los tres mensajes (antes la ronda de Equipos no mandaba el daño).
   */
  serializeWorldState() {
    return {
      loot: Array.from(this.loot.values()),
      doors: this.serializeDoors(),
      brokenWindows: this.serializeBrokenWindows(),
      houseDamage: this.serializeHouseDamage(),
      bridgeDamage: this.serializeBridgeDamage(),
      containers: this.serializeContainers(),
      // Gran Malecón: estructuras derribadas y estado de las atracciones
      maleconDestroyed: this.serializeMaleconDestroyed(),
      attractionState: this.serializeAttractionState(),
      maleconFruits: this.serializeMaleconFruits(),
      wildlife: this.serializeWildlife()
    };
  },

  startGame({ autoFillBots = false, botCount, botDifficulty, aircraftType, practice = false, mapId, timeOfDay, cloudiness, teams = false, resurgence = false, gunGame = false, testField = false } = {}) {
    if (this.phase === GAME_PHASE.PLAYING) return;
    if (timeOfDay) this.timeOfDay = sanitizeTimeOfDay(timeOfDay);
    if (cloudiness) this.cloudiness = sanitizeCloudiness(cloudiness);
    // Campo de pruebas (server/room/testField.js): mapa plano, solo con el anfitrión a solas
    if (testField) {
      this.startTestField();
      return;
    }
    // Los bailes de la sala no siguen en la partida
    for (const p of this.players.values()) {
      p.emote = '';
      p.emotePending = null;
      p.emoteUntil = 0;
    }
    // Modo Equipos: rondas en tierra, sin avión ni tormenta (server/room/teams.js)
    // Modo Resurgimiento: escuadras en un escenario pequeño (server/room/resurgence.js; elige su propio mapa)
    if (resurgence) {
      this.clearTeamMatch?.();
      this.startResurgence();
      return;
    }
    // Modo Carrera de armas: todos contra todos en un escenario de Resurgimiento (server/room/gunGame.js)
    if (gunGame) {
      this.clearTeamMatch?.();
      this.startGunGame();
      return;
    }
    // Battle Royale, Práctica y Equipos se juegan en el mapa elegido en la sala
    if (mapId) this.lobbyMapId = sanitizeMapId(mapId);
    this.setNextMapId(mapId || this.lobbyChosenMapId());
    if (teams) {
      this.startTeamMatch();
      return;
    }
    this.clearTeamMatch?.();

    // Partida libre (práctica): sin bots, sin daño de tormenta y sin fin mientras quede un humano vivo
    this.practice = Boolean(practice);
    this.removePracticeDummies?.();
    if (this.practice) {
      botCount = 0;
      autoFillBots = false;
    }

    if (botDifficulty && BOT_DIFFICULTIES[botDifficulty]) {
      this.botDifficulty = botDifficulty;
    }
    if (aircraftType && TRANSPORT_AIRCRAFT_TYPES.includes(aircraftType)) {
      this.aircraftPreference = aircraftType;
    }
    if (typeof botCount === 'number' && Number.isFinite(botCount)) {
      this.desiredBotCount = Math.max(0, Math.min(8, Math.round(botCount)));
      this.syncLobbyBotsCount(this.desiredBotCount);
    } else if (autoFillBots) {
      const targetBots = Math.max(1, this.desiredBotCount || 6);
      this.syncLobbyBotsCount(targetBots);
    }

    if (this.players.size < 2 && !this.practice) {
      this._spawnOneBot();
    }

    this.beginMatchMap({ mapId, timeOfDay, cloudiness });
    const rng = createRNG(this.seed + 77);
    // Escenario pequeño: con techo invisible y sin sitio para el avión, se empieza en tierra (spawnPoints del mapa)
    const groundSpots = isScenarioMapId(this.mapId) ? shuffled(this.map.spawnPoints, rng) : null;
    this.plane = groundSpots ? null : this.createMatchPlane(rng);

    this.storm = this.createInitialStorm(rng);
    this.resetExplosives();
    this.resetDrones();
    this.resetBridges();
    this.resetAirdrops();
    this.resetVehicles();
    this.spawnInitialLoot(); // botín al azar en cada partida (no sale de la semilla del mapa)
    this.spawnInitialWildlife(rng);

    let seatCounter = 0;
    for (const p of this.players.values()) {
      if (groundSpots) this.placeOnGround(p, groundSpots[seatCounter++ % groundSpots.length]);
      else this.boardPlane(p, seatCounter++);
      this.resetForMatch(p);
      if (p.isBot && p.ai) {
        p.ai.jumpDelay = this.plane ? 1.6 + rng() * (this.plane.maxDuration * 0.75) : 0;
        p.ai.targetPoint = null;
        p.ai.spottedTargetId = null;
        p.ai.spottedSince = 0;
        p.ai.stuckTimer = 0;
        p.ai.evadeUntil = 0;
        p.ai.slideUntil = 0;
      }
    }

    this.tickEncoder?.reset();
    this.sendSelfStates({ force: true });
    this.io.emit(S2C.GAME_STARTED, {
      matchId: this.nextMatchId(),
      seed: this.seed,
      mapId: this.mapId,
      timeOfDay: this.timeOfDay,
      cloudiness: this.cloudiness || 'auto',
      plane: this.plane,
      storm: this.storm,
      ...this.serializeWorldState(),
      players: this.serializePlayers(),
      botDifficulty: this.botDifficulty,
      practice: this.practice,
      // Práctica: el inventario completo (cargadores llenos) de cada humano; el snapshot solo trae qué armas tiene
      practiceLoadouts: this.practice ? this.practiceLoadouts() : undefined
    });
  },

  /**
   * Vida, inventario y estado de cero para empezar una partida (Battle Royale, práctica y campo de pruebas). No toca
   * la posición: la pone quien llama (boardPlane, placeOnGround).
   */
  resetForMatch(p) {
    p.alive = true;
    p.spectating = false;
    p.leftMatch = false;
    p.hp = 100;
    p.maxHp = 100;
    p.armor = 0;
    p.shield = 0;
    p.kills = 0;
    p.placement = 0;
    p.lastAlertedById = null;
    p.alertedUntil = 0;
    p.breath = SWIM_CONFIG.maxBreath;
    p.isSwimming = false;
    p.drownDamageAccum = 0;
    p.equipped = 'fists';
    p.weapons = this.createFreshWeaponsMap();
    p.throwables = {};
    p.stunnedUntil = 0;
    p.fireDamageAccum = 0;
    p.burningUntil = 0;
    if (!p.isBot && p.preferredSkins) p.weaponSkins = { ...p.preferredSkins };
    p.reserveAmmo = 24;
    p.medkits = 0;
    p.bandages = 1;
    // Accesorios de cero en cada partida (antes los de la práctica seguían en el servidor y no en el cliente)
    p.attachments = {};
    // En la partida libre (práctica) se empieza con todo el arsenal para probarlo sin buscar botín
    if (this.practice && !p.isBot) this.givePracticeArsenal(p);
    p.healingUntil = 0;
    p.healingItem = null;
    p.healEnd = '';
    p.reloadingUntil = 0;
    p.reloadWeapon = null;
  },

  /**
   * Avión de la partida a ~198 m sobre el valle (~10 s de caída libre). Sin `route` cruza todo el mapa; con ella
   * (modo Equipos) pasa por encima de { x, z } y recorre `half` metros a cada lado.
   * @param {() => number} rng
   * @param {{ x: number, z: number, half: number }|null} [route]
   */
  createMatchPlane(rng, route = null) {
    const valleyRefY = this.map.getTerrainHeightAt
      ? this.map.getTerrainHeightAt(0, 0)
      : this.map.getGroundHeightAt(0, 0);
    const planeY = quantize(valleyRefY + PARACHUTE_CONFIG.planeHeightAboveValley, 1);

    const angle = rng() * Math.PI * 2;
    let startX, startZ, endX, endZ;
    if (route) {
      startX = route.x - dcos(angle) * route.half;
      startZ = route.z - dsin(angle) * route.half;
      endX = route.x + dcos(angle) * route.half;
      endZ = route.z + dsin(angle) * route.half;
    } else if (isMaleconMapId(this.map?.mapId)) {
      // Vuelo diagonal sobre el sector independiente del Gran Malecón (ajustado a su worldHalf)
      const reverse = rng() < 0.5;
      const sDist = Math.round((this.map.worldHalf || 280) * 0.72);
      const dir = reverse ? -1 : 1;
      startX = dir * sDist;
      startZ = dir * sDist;
      endX = -dir * sDist;
      endZ = -dir * sDist;
    } else {
      const startDist = 295;
      startX = dcos(angle) * startDist;
      startZ = dsin(angle) * startDist;
      endX = -startX + (rng() - 0.5) * 48;
      endZ = -startZ + (rng() - 0.5) * 48;
    }

    const dx = endX - startX;
    const dz = endZ - startZ;
    const len = Math.hypot(dx, dz) || 1;
    const planeSpeed = 38;

    const activeAircraft =
      this.aircraftPreference === 'ac130' || this.aircraftPreference === 'ch47'
        ? this.aircraftPreference
        : ((this.matchCounter = (this.matchCounter || 0) + 1) % 2 === 1 ? 'ac130' : 'ch47');

    return {
      active: true,
      aircraftType: activeAircraft,
      label: activeAircraft === 'ch47' ? 'CH-47F Chinook' : 'AC-130J Ghostrider',
      x: startX,
      y: planeY,
      z: startZ,
      vx: (dx / len) * planeSpeed,
      vz: (dz / len) * planeSpeed,
      yaw: datan2(dx, dz),
      speed: planeSpeed,
      elapsed: 0,
      maxDuration: len / planeSpeed
    };
  },

  /** Sienta al participante en el avión de la partida (asiento `seat`), listo para saltar. */
  boardPlane(p, seat) {
    this.resetSilence(p);
    p.seatIndex = seat;
    p.cabinDisembarkStartAt = 0;
    p.cabinProgress = 0;
    p.state = PLAYER_STATE.PLANE;
    p.x = this.plane.x;
    p.y = this.plane.y;
    p.z = this.plane.z;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.yaw = this.plane.yaw;
    p.pitch = 0;
    p.onGround = false;
    p.isSliding = false;
    p.isCrouching = false;
    p.isProne = false;
    p.moveMode = MOVE_MODE.SEATED;
    p.jumpAltitude = PARACHUTE_CONFIG.planeHeightAboveValley;
    p.fallPeakY = this.plane.y;
  },

  /** De pie en un punto de salida del mapa, mirando hacia donde él diga (Battle Royale y Práctica en un escenario). */
  placeOnGround(p, spot) {
    this.resetSilence(p);
    const y = this.map.getGroundHeightAt(spot.x, spot.z);
    Object.assign(p, {
      seatIndex: 0,
      cabinDisembarkStartAt: 0,
      cabinProgress: 0,
      state: PLAYER_STATE.GROUND,
      x: spot.x,
      y,
      z: spot.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: spot.yaw ?? 0,
      pitch: 0,
      onGround: true,
      isSliding: false,
      isCrouching: false,
      isProne: false,
      isVaulting: false,
      moveMode: MOVE_MODE.IDLE,
      fallPeakY: y,
      airPeakY: y
    });
  },

  /** Inventario inicial de cada humano en la práctica (armas con su cargador y su reserva propia). */
  practiceLoadouts() {
    const out = {};
    for (const p of this.players.values()) {
      if (!p.isBot) out[p.id] = { weapons: p.weapons, reserveAmmo: p.reserveAmmo };
    }
    return out;
  },

  resetToLobby(removeBots = false) {
    this.phase = GAME_PHASE.LOBBY;
    this.mapLoadWait = null;
    this.clearTeamMatch?.();
    this.practice = false;
    this.endTestField?.();
    this.removePracticeDummies?.();
    this.pickNextSeed();
    this.plane = null;
    this.loot.clear();
    this.wildlife.clear();
    this.vehicles = new Map();
    this.lobbyCountdown = null;

    for (const [id, p] of this.players.entries()) {
      p.emote = ''; // un baile de la partida no sigue en la sala
      p.emotePending = null;
      p.emoteUntil = 0;
      if (removeBots && p.isBot) {
        this.players.delete(id);
        continue;
      }
      p.alive = true;
      p.spectating = false;
      p.leftMatch = false;
      p.hp = 100;
      p.maxHp = 100;
      p.armor = 0;
      p.shield = 0;
      p.kills = 0;
      p.isSliding = false;
      p.isCrouching = false;
      p.isProne = false;
      p.state = PLAYER_STATE.LOBBY;
    }

    if (!removeBots) {
      this.syncLobbyBotsCount(this.desiredBotCount);
    }

    this.coverAwayHost();
    this.checkAutoLobbyStart();
    this.broadcastLobbyState();
    this.io.emit(S2C.RETURNED_TO_LOBBY);
  }
};
