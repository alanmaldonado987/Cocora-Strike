// server/rooms.js
// Varias salas en un mismo servidor. Cada sala es una partida entera e independiente: su GameRoom, sus conexiones
// (server/connections.js) y su espacio de Socket.IO. La sala 1 es la de siempre, en el espacio por defecto («/»): quien
// entra sin elegir cae ahí y nada de lo que había cambia. Las demás van en «/s2», «/s3»… y se crean cuando alguien las
// pide (POST /api/rooms), hasta `maxRooms`. Una sala creada se queda: vacía y en espera casi no gasta (su tick dura
// centésimas de milisegundo), y así su número no cambia para quien vuelve a ella.
//
// El cliente elige sala con `?sala=N` (client/js/net/roomChoice.js) y ve la lista en la ventana de salas
// (client/js/ui/roomsPanel.js): en cuál hay partida, en cuál se está esperando y cuánta gente hay.

import { GAME_PHASE } from '../shared/config.js';

/** Salas como mucho (MAX_ROOMS lo cambia). Cada partida en marcha con bots ocupa procesador: en un portátil, pocas. */
export const DEFAULT_MAX_ROOMS = 4;
/** Tope duro, se pida lo que se pida. */
export const MAX_ROOMS_LIMIT = 12;

/** Espacio de Socket.IO de la sala `n` (la 1, el de por defecto). */
export function roomNamespace(n) {
  return n <= 1 ? '/' : `/s${n}`;
}

/**
 * Número de sala pedido por un cliente: un entero de 1 en adelante; cualquier otra cosa, 0 (no vale).
 * @param {unknown} value
 */
export function parseRoomNumber(value) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d{1,3}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 ? n : 0;
}

/** Cuántas salas permite el servidor con esta variable de entorno. */
export function maxRoomsFrom(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_ROOMS_LIMIT) : DEFAULT_MAX_ROOMS;
}

/**
 * Lo que se cuenta de una sala a quien elige: sin nombres ni ids de nadie.
 * @param {number} n
 * @param {import('./gameRoom.js').GameRoom} room
 * @param {number} maxHumans
 */
export function roomSummary(n, room, maxHumans) {
  let humans = 0;
  let bots = 0;
  for (const p of room.players.values()) {
    if (p.isBot || p.isDummy) bots++;
    else humans++;
  }
  const waiting = room.phase === GAME_PHASE.LOBBY;
  return {
    id: n,
    // 'lobby': esperando en la sala (se puede entrar a jugar la próxima); lo demás, partida en marcha
    phase: room.phase,
    waiting,
    humans,
    bots,
    maxHumans,
    full: humans >= maxHumans,
    mapId: waiting ? room.lobbyChosenMapId?.() ?? room.nextMapId : room.mapId
  };
}

/**
 * Registro de las salas abiertas.
 * @param {{ maxRooms?: number, maxHumans: number, open: (n: number) => { room: any, connections: any } }} opts
 *   open(n): arma la sala n (su GameRoom en su espacio de Socket.IO, con sus conexiones)
 */
export function createRoomHub({ maxRooms = DEFAULT_MAX_ROOMS, maxHumans, open }) {
  /** @type {Map<number, { room: any, connections: any }>} */
  const rooms = new Map();
  return {
    maxRooms,
    /** Registra una sala ya armada (la 1, que el servidor crea al arrancar). */
    add(n, room, connections) {
      rooms.set(n, { room, connections });
    },
    /** @param {number} n */
    get(n) {
      return rooms.get(n) || null;
    },
    /** Abre una sala nueva en el primer número libre. @returns {number} su número, o 0 si ya no caben más */
    create() {
      if (rooms.size >= maxRooms) return 0;
      let n = 1;
      while (rooms.has(n)) n++;
      rooms.set(n, open(n));
      return n;
    },
    /** Las salas, por número. */
    list() {
      return [...rooms.entries()].sort((a, b) => a[0] - b[0]).map(([n, r]) => roomSummary(n, r.room, maxHumans));
    },
    /** Personas conectadas entre todas las salas (sin bots). */
    humans() {
      let total = 0;
      for (const r of rooms.values()) for (const p of r.room.players.values()) if (!p.isBot && !p.isDummy) total++;
      return total;
    },
    /** Todas las salas (para avisos del servidor a todo el mundo y el cierre). */
    all() {
      return [...rooms.values()];
    }
  };
}
