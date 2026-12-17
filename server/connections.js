// server/connections.js
// Conexiones de Socket.IO con la sala: quién entra, qué mensajes atiende y qué pasa cuando se corta.
//
// - Un jugador NO es un socket. Su id es el del primer socket con el que entró y no cambia; al volver de un corte con otro
//   socket, ese socket pasa a ser el suyo (socket.data.playerId y la sala de Socket.IO con su id, que es a donde manda
//   room.io.to(id)). Así nada de la partida (vehículo, dron, revivir, bandos...) se entera del cambio.
// - Reanudar: cada conexión recibe una ficha (resumeToken en LOBBY_JOINED, 192 bits al azar, solo para su dueño) que se
//   cambia por otra al usarla. La usada aún vale hasta el primer mensaje de juego del socket nuevo (la otra llegó) o
//   TOKEN_OVERLAP_MS: si la respuesta se pierde con otro corte, el cliente solo tiene esa.
//   Si la red se cae (Wi-Fi, pantalla bloqueada, pestaña descartada por el teléfono) el cuerpo sigue en la partida durante
//   RESUME_GRACE_MS; quien vuelve con la ficha recupera su jugador. Vale también si el servidor todavía no notó el corte: el
//   socket viejo se cierra. Un cierre a propósito (cerrar la pestaña, expulsado) no reanuda.
// - Los mensajes de la sala (room.io.emit) van solo a quien entró (PLAYERS_ROOM), no a cualquier conexión abierta.

import { randomBytes } from 'node:crypto';
import { RateLimiter, sanitizers, guardedHandler } from './validation.js';
import { C2S, S2C } from '../shared/protocol.js';
import { GAME_PHASE } from '../shared/config.js';
import { applyRoomInput, PLAY_EVENTS, HOST_EVENTS, ROOM_OP } from './roomInputs.js';

/** Sala de Socket.IO con los jugadores que entraron. */
const PLAYERS_ROOM = 'jugadores';
/** Cuánto espera el jugador de quien perdió la red: en la partida y en la sala (ahí solo estorba a los demás). */
/** Lo que un abatido no puede hacer (shared/downed.js): solo arrastrarse, mirar, marcar y hablar. */
export const BLOCKED_WHILE_DOWNED = new Set([
  C2S.PLAYER_SHOOT, C2S.PLAYER_RELOAD, C2S.PLAYER_SWITCH_WEAPON, C2S.PLAYER_SELECT_THROWABLE, C2S.PLAYER_DETONATE,
  C2S.PLAYER_JUMP, C2S.PLAYER_SLIDE, C2S.PLAYER_HEAL, C2S.PLAYER_PICKUP, C2S.CRATE_TAKE, C2S.PLAYER_DROP_WEAPON,
  C2S.PLAYER_INTERACT_DOOR, C2S.PLAYER_BREAK_WINDOW, C2S.PLAYER_EMOTE, C2S.TEAM_REVIVE, C2S.VEHICLE_ENTER,
  C2S.VEHICLE_EXIT, C2S.VEHICLE_SEAT, C2S.VEHICLE_FLIP, C2S.VEHICLE_FIRE, C2S.DRONE_USE, C2S.DRONE_INPUT, C2S.DRONE_FIRE,
  C2S.PLAYER_INTERACT_ATTRACTION, C2S.PICK_FRUIT
]);

export const RESUME_GRACE_MS = 60_000;
export const RESUME_GRACE_LOBBY_MS = 30_000;
/** Cuánto vale aún la ficha con la que se volvió si el cliente no da señal de haber recibido la nueva. */
export const TOKEN_OVERLAP_MS = 10_000;
/** Humanos como máximo en la sala (MAX_PLAYERS lo cambia). */
export const DEFAULT_MAX_HUMANS = 24;
/** Conexiones abiertas de más sobre los jugadores (páginas cargando, reconexiones que aún no soltaron el socket viejo). */
const SPARE_CONNECTIONS = 16;

/** Motivos de desconexión que son un corte de la red (y no un cierre a propósito). */
const NETWORK_DROPS = new Set(['transport close', 'transport error', 'ping timeout']);

/**
 * Lo que la sala usa de Socket.IO (emit, to, except) limitado a quien entró en ella.
 * @param {import('socket.io').Server} io
 */
export function createRoomIo(io) {
  return {
    emit: (event, ...args) => io.to(PLAYERS_ROOM).emit(event, ...args),
    to: (target) => io.to(target),
    except: (target) => io.to(PLAYERS_ROOM).except(target)
  };
}

/** Fichas de reanudación: una vigente por jugador y, un momento, la que acaba de usar para volver. */
export class ResumeTokens {
  /** @param {{ overlapMs?: number, now?: () => number }} [opts] */
  constructor({ overlapMs = TOKEN_OVERLAP_MS, now = () => performance.now() } = {}) {
    this.overlapMs = overlapMs;
    this.now = now;
    /** @type {Map<string, { playerId: string, until: number }>} ficha → jugador y hasta cuándo vale */
    this.byToken = new Map();
    /** @type {Map<string, { token: string, used: string | null }>} id de jugador → su ficha y la usada sin confirmar */
    this.byPlayer = new Map();
  }

  /**
   * Ficha nueva. Las demás del jugador dejan de valer, salvo `used` (con la que acaba de volver): vale hasta confirm() o
   * overlapMs.
   * @param {string} playerId
   * @param {string} [used]
   * @returns {string}
   */
  issue(playerId, used) {
    const keep = used !== undefined && this.playerOf(used) === playerId ? used : null;
    this.revoke(playerId);
    const token = randomBytes(24).toString('base64url');
    this.byToken.set(token, { playerId, until: Infinity });
    if (keep) this.byToken.set(keep, { playerId, until: this.now() + this.overlapMs });
    this.byPlayer.set(playerId, { token, used: keep });
    return token;
  }

  /** @param {unknown} token @returns {string | null} id de su jugador, si la ficha vale */
  playerOf(token) {
    const entry = typeof token === 'string' ? this.byToken.get(token) : undefined;
    return entry && this.now() < entry.until ? entry.playerId : null;
  }

  /** El cliente recibió la ficha nueva: la usada ya no vale. @param {string} playerId */
  confirm(playerId) {
    const own = this.byPlayer.get(playerId);
    if (!own?.used) return;
    this.byToken.delete(own.used);
    own.used = null;
  }

  /** @param {string} playerId */
  revoke(playerId) {
    const own = this.byPlayer.get(playerId);
    if (!own) return;
    this.byPlayer.delete(playerId);
    this.byToken.delete(own.token);
    if (own.used) this.byToken.delete(own.used);
  }
}

/**
 * @param {import('socket.io').Server} io
 * @param {import('./gameRoom.js').GameRoom} room
 * @param {{ networkInfo?: () => any, maxHumans?: number, graceMs?: number, graceLobbyMs?: number, tokenOverlapMs?: number,
 *   onJoin?: (socket: import('socket.io').Socket, playerId: string, resumed: boolean) => void,
 *   onLeave?: (socket: import('socket.io').Socket, playerId: string, reason: string, waiting: boolean) => void }} [opts]
 *   onJoin/onLeave: avisos para el registro de entradas y salidas (server/index.js); waiting = corte de red, se le espera
 */
export function attachConnections(io, room, {
  networkInfo = () => ({}),
  onJoin = () => {},
  onLeave = () => {},
  maxHumans = DEFAULT_MAX_HUMANS,
  graceMs = RESUME_GRACE_MS,
  graceLobbyMs = RESUME_GRACE_LOBBY_MS,
  tokenOverlapMs = TOKEN_OVERLAP_MS
} = {}) {
  const tokens = new ResumeTokens({ overlapMs: tokenOverlapMs });
  /**
   * Lo que cambia la sala pasa por room.input (reloj fijo durante el mensaje y grabación de partidas, si está activa).
   * Lo que se graba (recorded) no lleva fichas de reanudación.
   */
  const input = (ev, playerId, recorded, apply) => (room.input ? room.input(ev, playerId, recorded, apply) : apply());
  /** @type {Map<string, import('socket.io').Socket>} id de jugador → su socket de ahora */
  const socketOf = new Map();
  // La sala consulta la cola de envío de cada jugador (server/room/sendGate.js)
  room.setSocketLookup?.((playerId) => socketOf.get(playerId) ?? null);
  /** @type {Map<string, ReturnType<typeof setTimeout>>} jugadores sin conexión, esperando a que vuelvan */
  const away = new Map();

  const removePlayer = (playerId) => {
    clearTimeout(away.get(playerId));
    away.delete(playerId);
    socketOf.delete(playerId);
    tokens.revoke(playerId);
    input(ROOM_OP.REMOVE, playerId, null, () => applyRoomInput(room, ROOM_OP.REMOVE, playerId, null));
  };

  /** El socket pasa a ser el de este jugador. */
  const bind = (socket, playerId) => {
    socket.data.playerId = playerId;
    socketOf.set(playerId, socket);
    if (socket.id !== playerId) socket.join(playerId);
    socket.join(PLAYERS_ROOM);
  };

  /** Vuelve a su jugador con la ficha. @returns {boolean} */
  const resume = (socket, token) => {
    const playerId = tokens.playerOf(token);
    if (!playerId || !room.players.has(playerId)) return false;
    clearTimeout(away.get(playerId));
    away.delete(playerId);
    const old = socketOf.get(playerId);
    bind(socket, playerId);
    if (old && old !== socket && old.connected) {
      // El servidor aún no había notado el corte (o es otra pestaña): manda el nuevo
      old.data.playerId = null;
      old.leave(PLAYERS_ROOM);
      old.leave(playerId);
      old.emit(S2C.KICKED, { reason: 'replaced' });
      old.disconnect(true);
    }
    socket.data.unconfirmed = true;
    const resumeToken = tokens.issue(playerId, token);
    input(ROOM_OP.RESUME, playerId, {}, () => applyRoomInput(room, ROOM_OP.RESUME, playerId, { resumeToken }, socket));
    onJoin(socket, playerId, true);
    return true;
  };

  io.use((_socket, next) => {
    if (io.engine.clientsCount > maxHumans + SPARE_CONNECTIONS) next(new Error('lleno'));
    else next();
  });

  io.on('connection', (socket) => {
    socket.data.playerId = null;
    socket.emit(S2C.NETWORK_INFO, networkInfo());
    // El estado de la sala, solo a quien se conecta (los demás ya lo tienen: antes se repetía a todos en cada conexión)
    socket.emit(S2C.LOBBY_STATE, room.lobbyState());

    const limiter = new RateLimiter();
    // Registra un evento: aplica límite de frecuencia, sanitiza el payload y aísla errores
    // para que un mensaje malformado nunca tumbe el servidor.
    const on = (event, handler) => {
      socket.on(event, guardedHandler({
        event,
        limiter,
        sanitize: sanitizers[event],
        handler,
        onError: (err) => console.error(`[${event}] error procesando mensaje de ${socket.id}:`, err)
      }));
    };
    /** Mensajes de un jugador que ya entró: handler(id, datos). */
    const play = (event, handler) => on(event, (data) => {
      const id = socket.data.playerId;
      if (!id) return;
      if (socket.data.unconfirmed) {
        // El cliente no manda nada de juego hasta recibir su ficha (NetworkManager): la recibió
        socket.data.unconfirmed = false;
        tokens.confirm(id);
      }
      if (BLOCKED_WHILE_DOWNED.has(event) && room.players.get(id)?.downed) return;
      handler(id, data);
    });

    on(C2S.JOIN_LOBBY, ({ name, resume: token }) => {
      const id = socket.data.playerId;
      if (id && room.players.has(id)) {
        // Apodo nuevo: mismo jugador
        input(ROOM_OP.JOIN, id, { name }, () => applyRoomInput(room, ROOM_OP.JOIN, id, { name }, socket));
        return;
      }
      if (token && resume(socket, token)) return;
      let humans = 0;
      for (const p of room.players.values()) if (!p.isBot) humans++;
      if (humans >= maxHumans) {
        socket.emit(S2C.KICKED, { reason: 'full', max: maxHumans });
        socket.disconnect(true);
        return;
      }
      // addHumanPlayer confirma el id (LOBBY_JOINED) antes de difundir el estado de la sala
      bind(socket, socket.id);
      const resumeToken = tokens.issue(socket.id);
      input(ROOM_OP.JOIN, socket.id, { name }, () => applyRoomInput(room, ROOM_OP.JOIN, socket.id, { name, resumeToken }, socket));
      onJoin(socket, socket.id, false);
    });
    // ¿Sigue viva la conexión? (el teléfono al volver de la pantalla bloqueada): solo responde
    socket.on(C2S.ALIVE, (ack) => {
      if (typeof ack === 'function' && limiter.allow(C2S.ALIVE)) ack();
    });
    // Mensajes de juego y controles del anfitrión (solo él): lo que hace cada uno está en server/roomInputs.js
    for (const ev of [...PLAY_EVENTS, ...HOST_EVENTS]) {
      play(ev, (id, data) => input(ev, id, data, () => applyRoomInput(room, ev, id, data)));
    }
    // El anfitrión gestiona la sala: expulsar a alguien (pasar el mando está en server/roomInputs.js)
    play(C2S.KICK_PLAYER, (id, { targetId }) => {
      if (!room.canKick(id, targetId)) return;
      const target = socketOf.get(targetId);
      const byName = room.players.get(id)?.name || 'El anfitrión';
      removePlayer(targetId);
      if (!target?.connected) return;
      target.data.playerId = null;
      target.emit(S2C.KICKED, { by: byName });
      target.disconnect(true);
    });

    socket.on('disconnect', (reason) => {
      const id = socket.data.playerId;
      if (!id || socketOf.get(id) !== socket) return; // no llegó a entrar, o su jugador ya es de otro socket
      if (!NETWORK_DROPS.has(reason) || !room.players.has(id)) {
        if (room.players.has(id)) onLeave(socket, id, reason, false);
        removePlayer(id);
        return;
      }
      onLeave(socket, id, reason, true);
      // Corte de red: su jugador se queda (y si era el anfitrión en la sala, manda otro mientras tanto)
      socketOf.delete(id);
      input(ROOM_OP.AWAY, id, null, () => applyRoomInput(room, ROOM_OP.AWAY, id, null));
      away.set(id, setTimeout(() => removePlayer(id), room.phase === GAME_PHASE.LOBBY ? graceLobbyMs : graceMs));
    });
  });

  return {
    /** Jugadores sin conexión a los que se espera (para /health y las pruebas). */
    awayCount: () => away.size,
    /** Socket de ahora de un jugador (null si está sin conexión): IP y hora de entrada para el panel de administración. */
    socketOf: (playerId) => socketOf.get(playerId) || null,
    dispose() {
      for (const t of away.values()) clearTimeout(t);
      away.clear();
    }
  };
}
