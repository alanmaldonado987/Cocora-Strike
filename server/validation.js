// server/validation.js
// Validación de los mensajes que llegan del cliente y límite de frecuencia por socket.
// Cada sanitizador devuelve un payload limpio o null si el mensaje debe descartarse.

import { sanitizePing } from '../shared/pings.js';
import { sanitizeTestFieldCmd } from '../shared/testField.js';
import {
  BOT_DIFFICULTIES,
  PLAYER_STATE,
  TRANSPORT_AIRCRAFT_TYPES,
  WEAPONS,
  EXPLOSIVES,
  MAP_CATALOG,
  TIME_OF_DAY_MODES,
  CLOUDINESS_MODES,
  sanitizeMapId,
  sanitizeTimeOfDay,
  sanitizeCloudiness
} from '../shared/mapData.js';
import { C2S } from '../shared/protocol.js';
import { MAX_BOTS } from './room/constants.js';
import { sanitizeWeaponSkins } from '../shared/weaponVariants.js';
import { sanitizeLoadout } from '../shared/loadout.js';
import { sanitizeTeamConfig, isTeamId } from '../shared/teamMode.js';
import { sanitizeResurgenceConfig } from '../shared/resurgenceMode.js';
import { sanitizeGunGameConfig } from '../shared/gunGameMode.js';
import { stripInvisible } from '../shared/text.js';
import { ACCOUNT_TOKEN_RE, sanitizeImport, normalizeRecoveryCode } from './accounts.js';

/** Bando: 'A', 'B' o null (sin bando). undefined si no vale. */
function teamOrNull(v) {
  if (v === null) return null;
  return isTeamId(v) ? v : undefined;
}

const MAX_ID_LENGTH = 64;
const MAX_COORD = 10000;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function optionalFinite(v) {
  return finite(v) && Math.abs(v) <= MAX_COORD ? v : undefined;
}

function optionalBool(v) {
  return typeof v === 'boolean' ? v : undefined;
}

function vec3(v) {
  if (!isObject(v)) return null;
  const { x, y, z } = v;
  if (![x, y, z].every((n) => finite(n) && Math.abs(n) <= MAX_COORD)) return null;
  return { x, y, z };
}

function id(v) {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_LENGTH) return v;
  return null;
}

// Quita caracteres invisibles; el servidor además recorta a 16 caracteres.
export function sanitizeName(v) {
  if (typeof v !== 'string') return '';
  // Se recorta antes de limpiar: un nombre de 500 mil caracteres costaba ~30 ms
  return Array.from(stripInvisible(v.slice(0, 256))).slice(0, 32).join('');
}

/** Largo máximo de un mensaje del chat de la sala. */
export const CHAT_MAX_LENGTH = 160;

/** Texto del chat: sin caracteres invisibles, espacios colapsados y recortado. Vacío = no se envía. */
export function sanitizeChatText(v) {
  if (typeof v !== 'string') return '';
  const clean = stripInvisible(v.slice(0, CHAT_MAX_LENGTH * 4));
  return Array.from(clean.replace(/\s+/g, ' ').trim()).slice(0, CHAT_MAX_LENGTH).join('');
}

/** Id de otro jugador (socket) en p.targetId, o null: texto no vacío y con largo de id. */
function targetIdOf(p) {
  return isObject(p) && typeof p.targetId === 'string' && p.targetId.length > 0 && p.targetId.length <= MAX_ID_LENGTH ? p.targetId : null;
}

function botConfig(p) {
  const out = {};
  if (typeof p.botDifficulty === 'string' && Object.hasOwn(BOT_DIFFICULTIES, p.botDifficulty)) {
    out.botDifficulty = p.botDifficulty;
  }
  if (finite(p.botCount)) out.botCount = clamp(Math.round(p.botCount), 0, MAX_BOTS);
  if (typeof p.aircraftType === 'string' && TRANSPORT_AIRCRAFT_TYPES.includes(p.aircraftType)) {
    out.aircraftType = p.aircraftType;
  }
  if (typeof p.mapId === 'string' && Object.hasOwn(MAP_CATALOG, p.mapId)) {
    out.mapId = sanitizeMapId(p.mapId);
  }
  if (typeof p.timeOfDay === 'string' && TIME_OF_DAY_MODES.includes(p.timeOfDay)) {
    out.timeOfDay = sanitizeTimeOfDay(p.timeOfDay);
  }
  if (typeof p.cloudiness === 'string' && CLOUDINESS_MODES.includes(p.cloudiness)) {
    out.cloudiness = sanitizeCloudiness(p.cloudiness);
  }
  return out;
}

const INPUT_STATES = new Set([
  PLAYER_STATE.GROUND,
  PLAYER_STATE.VEHICLE,
  PLAYER_STATE.SKYDIVING,
  PLAYER_STATE.PARACHUTING,
  PLAYER_STATE.PLANE,
  PLAYER_STATE.SWIMMING
]);

export const sanitizers = {
  [C2S.JOIN_LOBBY]: (p) => {
    const name = sanitizeName(isObject(p) ? p.name : '');
    // resume: ficha de reanudación (server/connections.js); algo que no lo parece se ignora y entra como nuevo
    const token = isObject(p) && typeof p.resume === 'string' && /^[\w-]{32}$/.test(p.resume) ? p.resume : undefined;
    // account: código de cuenta del navegador (server/accounts.js); sin él se juega sin cuenta
    const account = isObject(p) && typeof p.account === 'string' && ACCOUNT_TOKEN_RE.test(p.account) ? p.account : undefined;
    return { name, ...(token && { resume: token }), ...(account && { account }) };
  },

  // Cuenta: lo que el navegador sube una vez (con topes) y la última novedad vista
  [C2S.ACCOUNT_IMPORT]: (p) => (isObject(p) ? sanitizeImport(p) : null),
  [C2S.ACCOUNT_NEWS_SEEN]: (p) => (isObject(p) && finite(p.id) ? { id: clamp(Math.floor(p.id), 0, 1_000_000) } : null),
  [C2S.ACCOUNT_RECOVERY_NEW]: () => ({}),
  // code: null si no tiene forma de código (el servidor responde que no vale, sin buscarlo)
  [C2S.ACCOUNT_RECOVER]: (p) => ({ code: normalizeRecoveryCode(isObject(p) ? p.code : null) }),

  [C2S.CONFIGURE_BOTS]: (p) => (isObject(p) ? botConfig(p) : null),
  // Expulsar / pasar el anfitrión: id de socket de otro jugador
  [C2S.KICK_PLAYER]: (p) => (targetIdOf(p) ? { targetId: p.targetId } : null),
  [C2S.TRANSFER_HOST]: (p) => (targetIdOf(p) ? { targetId: p.targetId } : null),

  // Gesto (baile): id corto de shared/emotes.js (el manejador comprueba que exista) o null para cortarlo
  [C2S.PLAYER_EMOTE]: (p) => {
    if (!isObject(p)) return null;
    if (p.id === null) return { id: null };
    if (!(typeof p.id === 'string' && p.id.length > 0 && p.id.length <= 24)) return null;
    // seq: último paso de entrada del cliente al pedirlo (shared/emotes.js); sin él (clientes anteriores), como antes
    return Number.isSafeInteger(p.seq) && p.seq >= 0 ? { id: p.id, seq: p.seq } : { id: p.id };
  },

  // Marca: tipo conocido, punto finito, nombre corto sin caracteres de control (shared/pings.js)
  [C2S.PLAYER_PING]: (p) => sanitizePing(p),

  // Campo de pruebas: comando conocido, hasta 4 palabras cortas y, si viene, un punto finito dentro del mundo
  [C2S.TEST_FIELD_CMD]: (p) => sanitizeTestFieldCmd(p),

  // Consola de práctica: tipo de vehículo (el manejador comprueba que exista y que sea partida de práctica)
  [C2S.DEV_SPAWN_VEHICLE]: (p) =>
    isObject(p) && typeof p.type === 'string' && /^[a-z0-9_]{1,24}$/.test(p.type) ? { type: p.type, ride: p.ride === true } : null,

  [C2S.DEV_TELEPORT]: (p) =>
    isObject(p) && Number.isFinite(p.x) && Number.isFinite(p.z) && Math.abs(p.x) < 5000 && Math.abs(p.z) < 5000 ? { x: Number(p.x), z: Number(p.z) } : null,

  [C2S.DEV_GRANT_DRONE]: (p) => (isObject(p) && (p.type === 'atlas' || p.type === 'halcon') ? { type: p.type } : null),

  [C2S.START_GAME]: (p) => {
    if (!isObject(p)) return { autoFillBots: false };
    return { autoFillBots: p.autoFillBots === true, practice: p.practice === true, teams: p.teams === true, resurgence: p.resurgence === true, gunGame: p.gunGame === true, testField: p.testField === true, ...botConfig(p) };
  },

  // Modo Equipos
  [C2S.SET_TEAM]: (p) => {
    if (!isObject(p)) return null;
    const team = teamOrNull(p.team);
    return team === undefined ? null : { team };
  },
  [C2S.MOVE_TEAM]: (p) => {
    if (!targetIdOf(p)) return null;
    const team = teamOrNull(p.team);
    return team === undefined ? null : { targetId: p.targetId, team };
  },
  // La configuración completa se valida contra las opciones de shared/teamMode.js (lo desconocido se descarta)
  [C2S.SET_TEAM_CONFIG]: (p) => (isObject(p) && isObject(p.config) ? { config: sanitizeTeamConfig(p.config) } : null),
  // Modo Resurgimiento: lo mismo con sus opciones (shared/resurgenceMode.js)
  [C2S.SET_RESURGENCE_CONFIG]: (p) => (isObject(p) && isObject(p.config) ? { config: sanitizeResurgenceConfig(p.config) } : null),
  // Modo Carrera de armas (shared/gunGameMode.js)
  [C2S.SET_GUN_GAME_CONFIG]: (p) => (isObject(p) && isObject(p.config) ? { config: sanitizeGunGameConfig(p.config) } : null),
  [C2S.TEAM_REVIVE]: (p) => {
    if (!targetIdOf(p)) return null;
    return { targetId: p.targetId, active: p.active === true };
  },

  [C2S.PLAYER_INPUT]: (p) => {
    if (!isObject(p)) return null;
    let steps;
    if (Array.isArray(p.steps) && p.steps.length > 0 && p.steps.length <= 12) {
      const cleanSteps = [];
      for (let i = 0; i < p.steps.length; i++) {
        const s = p.steps[i];
        if (!isObject(s)) continue;
        const seq = typeof s.seq === 'number' && Number.isInteger(s.seq) && s.seq > 0 ? s.seq : null;
        if (seq === null) continue;
        cleanSteps.push({
          seq,
          moveX: finite(s.moveX) ? clamp(s.moveX, -1.5, 1.5) : 0,
          moveZ: finite(s.moveZ) ? clamp(s.moveZ, -1.5, 1.5) : 0,
          yaw: finite(s.yaw) && Math.abs(s.yaw) <= MAX_COORD ? s.yaw : 0,
          pitch: finite(s.pitch) ? clamp(s.pitch, -1.45, 1.45) : 0,
          buttons: typeof s.buttons === 'number' && Number.isFinite(s.buttons) ? (s.buttons >>> 0) & 0x1ff : 0
        });
      }
      if (cleanSteps.length > 0) steps = cleanSteps;
    }

    const out = {
      x: optionalFinite(p.x),
      y: optionalFinite(p.y),
      z: optionalFinite(p.z),
      yaw: optionalFinite(p.yaw),
      pitch: optionalFinite(p.pitch),
      animWalk: optionalFinite(p.animWalk),
      onGround: optionalBool(p.onGround),
      isSliding: optionalBool(p.isSliding),
      isCrouching: optionalBool(p.isCrouching),
      isVaulting: optionalBool(p.isVaulting),
      isSwimming: optionalBool(p.isSwimming),
      // Modos como 'crouch_walk', 'swimming' o 'swim_idle' llevan guion bajo
      moveMode: typeof p.moveMode === 'string' && /^[a-z_]{1,16}$/.test(p.moveMode) ? p.moveMode : undefined,
      state: typeof p.state === 'string' && INPUT_STATES.has(p.state) ? p.state : undefined,
      steps
    };
    // La posición solo cuenta si llega completa
    if (out.x === undefined || out.y === undefined || out.z === undefined) {
      out.x = out.y = out.z = undefined;
    }
    return out;
  },

  [C2S.PLAYER_SLIDE]: (p) => ({ active: isObject(p) && p.active === true }),

  // Apariencia de armas: solo ranuras y variantes del catálogo (shared/weaponVariants.js)
  [C2S.SET_WEAPON_SKINS]: (p) => (isObject(p) ? { skins: sanitizeWeaponSkins(p.skins) } : null),
  // Personaje y arma inicial elegidos en la sala (solo valores del catálogo, shared/loadout.js)
  // level: nivel del perfil local (solo cosmético, se ve en la sala)
  [C2S.SET_LOADOUT]: (p) =>
    isObject(p) ? { loadout: sanitizeLoadout(p), level: finite(p.level) ? clamp(Math.round(p.level), 1, 999) : 1 } : null,
  // Tipo de explosivo lanzable a poner en mano (solo los que existen en el catálogo)
  // Detonador del C4: sin datos (el servidor sabe qué cargas son del jugador)
  [C2S.PLAYER_DETONATE]: () => ({}),
  [C2S.PLAYER_SELECT_THROWABLE]: (p) =>
    isObject(p) && typeof p.type === 'string' && Object.hasOwn(EXPLOSIVES, p.type) ? { type: p.type } : null,

  [C2S.PLAYER_SHOOT]: (p) => {
    if (!isObject(p)) return null;
    const origin = vec3(p.origin);
    const dir = vec3(p.dir);
    if (!origin || !dir) return null;
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (len < 1e-6) return null;
    // viewTime: hora del servidor que veía el tirador (el servidor la acota al rebobinar)
    const viewTime = finite(p.viewTime) ? p.viewTime : null;
    // cookMs: lanzables cocinados (el servidor lo acota a la mecha de cada tipo)
    const cookMs = finite(p.cookMs) ? clamp(p.cookMs, 0, 20000) : 0;
    // target: punto fijado por el Javelin (el servidor lo comprueba)
    const target = p.target === undefined ? null : vec3(p.target);
    // lockId: jugador o vehículo ('veh_N') fijado por el Javelin (el servidor comprueba que siga vivo y cerca del punto); antes se perdía
    // aquí y el misil nunca perseguía al blanco
    const lockId = typeof p.lockId === 'string' && p.lockId.length > 0 && p.lockId.length <= 64 ? p.lockId : null;
    // sup: el tirador lleva el silenciador puesto (el servidor comprueba que lo tenga y que el arma lo admita)
    // alt: disparo alterno del clic derecho (la pistola rápida: tres balas en triángulo; shared/fireModes.js)
    // ads: apuntando con la mira (la escopeta cierra su patrón de perdigones)
    return { origin, dir: { x: dir.x / len, y: dir.y / len, z: dir.z / len }, viewTime, cookMs, target, lockId, sup: p.sup === true, alt: p.alt === true, ads: p.ads === true };
  },

  [C2S.PLAYER_SWITCH_WEAPON]: (p) => {
    if (!isObject(p) || typeof p.weapon !== 'string') return null;
    return p.weapon === 'fists' || Object.hasOwn(WEAPONS, p.weapon) ? { weapon: p.weapon } : null;
  },

  // Arma blanca guardada o en la mano, y su lanzamiento (shared/melee.js)
  [C2S.PLAYER_MELEE_HANDS]: (p) => ({ hands: isObject(p) && p.hands === true }),
  [C2S.PLAYER_THROW_MELEE]: (p) => {
    const dir = isObject(p) ? vec3(p.dir) : null;
    if (!dir) return null;
    const len = Math.hypot(dir.x, dir.y, dir.z);
    return len < 1e-6 ? null : { dir: { x: dir.x / len, y: dir.y / len, z: dir.z / len } };
  },

  // Cuál de las bebidas que lleva (shared/drinks.js); el servidor comprueba que la lleve
  [C2S.PLAYER_DRINK]: (p) => ({ drink: isObject(p) && typeof p.drink === 'string' && p.drink.length <= 24 ? p.drink : '' }),

  [C2S.PLAYER_HEAL]: (p) => {
    const itemType = isObject(p) ? p.itemType : undefined;
    return { itemType: itemType === 'bandage' ? 'bandage' : 'medkit' };
  },

  [C2S.LOBBY_CHAT]: (p) => {
    const text = isObject(p) ? sanitizeChatText(p.text) : '';
    return text ? { text } : null;
  },

  [C2S.PLAYER_PICKUP]: (p) => {
    const lootId = isObject(p) ? id(p.lootId) : null;
    return lootId === null ? null : { lootId };
  },

  // Vehículos: subir y enderezar llevan el id del vehículo
  [C2S.VEHICLE_ENTER]: (p) => {
    const vehicleId = isObject(p) ? id(p.vehicleId) : null;
    return vehicleId === null ? null : { vehicleId };
  },
  [C2S.VEHICLE_FLIP]: (p) => {
    const vehicleId = isObject(p) ? id(p.vehicleId) : null;
    return vehicleId === null ? null : { vehicleId };
  },

  // Saquear la caja de un jugador caído: sin este saneador el mensaje llegaba sin datos y no se podía tomar nada
  [C2S.CRATE_TAKE]: (p) => {
    if (!isObject(p)) return null;
    const lootId = id(p.lootId);
    const index = p.index === 'all' ? 'all' : Number.isInteger(p.index) && p.index >= 0 && p.index < 256 ? p.index : null;
    return lootId === null || index === null ? null : { lootId, index };
  },

  [C2S.PLAYER_INTERACT_DOOR]: (p) => {
    const doorId = isObject(p) ? id(p.doorId) : null;
    return doorId === null ? null : { doorId };
  },

  [C2S.PLAYER_BREAK_WINDOW]: (p) => {
    const windowId = isObject(p) ? id(p.windowId) : null;
    return windowId === null ? null : { windowId };
  },
  [C2S.PLAYER_INTERACT_ATTRACTION]: (p) => {
    if (!isObject(p)) return null;
    const attraction = p.attraction === 'ferris' || p.attraction === 'carousel' || p.attraction === 'bascule' ? p.attraction : null;
    const actions = attraction === 'bascule' ? ['raise', 'lower', 'toggle'] : ['toggle_door', 'enter', 'exit'];
    const action = actions.includes(p.action) ? p.action : null;
    if (!attraction || !action) return null;
    const cabinIndex = typeof p.cabinIndex === 'number' && Number.isInteger(p.cabinIndex) ? clamp(p.cabinIndex, 1, 24) : 1;
    return { attraction, action, cabinIndex };
  },
  [C2S.PICK_FRUIT]: (p) => (isObject(p) && Number.isInteger(p.treeId) && p.treeId >= 0 && p.treeId < 100000 ? { treeId: p.treeId } : null),
  [C2S.SET_TIME_OF_DAY]: (p) => {
    if (!isObject(p)) return null;
    return { timeOfDay: sanitizeTimeOfDay(p.timeOfDay) };
  },

  // Drones (server/room/drones.js)
  [C2S.DRONE_USE]: (p) => {
    const type = isObject(p) ? p.type : null;
    return type === 'atlas' || type === 'halcon' ? { type } : null;
  },
  // Atlas: mx, mz, up, yaw, pitch. Halcón: la mira en el suelo (ax, az), si está fijada (lock) y el disparador de la
  // torreta (trigger)
  [C2S.DRONE_INPUT]: (p) => {
    if (!isObject(p)) return null;
    const n = (v, lim) => (finite(v) ? clamp(v, -lim, lim) : 0);
    const out = { mx: n(p.mx, 1), mz: n(p.mz, 1), up: n(p.up, 1), yaw: n(p.yaw, 1000), pitch: n(p.pitch, 2), lock: Boolean(p.lock), trigger: Boolean(p.trigger) };
    if (finite(p.ax) && finite(p.az)) Object.assign(out, { ax: clamp(p.ax, -2000, 2000), az: clamp(p.az, -2000, 2000) });
    return out;
  },
  // Halcón: el arma; el blanco es el punto fijado o la mira que ya tiene el servidor. salvo: ráfaga en línea
  // desde el punto fijado en la dirección (dx, dz) del suelo
  [C2S.DRONE_FIRE]: (p) => {
    if (!isObject(p)) return null;
    const weapon = ['missile', 'gbu', 'bt500'].includes(p.weapon) ? p.weapon : null;
    if (!weapon) return null;
    const out = { weapon, salvo: Boolean(p.salvo) };
    if (out.salvo) Object.assign(out, { dx: finite(p.dx) ? clamp(p.dx, -1, 1) : 0, dz: finite(p.dz) ? clamp(p.dz, -1, 1) : 0 });
    return out;
  },

};

// Mensajes por segundo permitidos (ráfaga = rate * burstSeconds).
// El cliente envía player_input cada 45 ms (~22/s); el arma más rápida dispara cada ~70 ms.
export const RATE_LIMITS = {
  [C2S.PLAYER_INPUT]: 40,
  [C2S.WORLD_RESYNC]: 2,
  [C2S.MAP_LOADING]: 2,
  [C2S.MAP_READY]: 2,
  [C2S.ALIVE]: 2,
  [C2S.PLAYER_SHOOT]: 30,
  [C2S.PLAYER_SLIDE]: 6,
  [C2S.SET_WEAPON_SKINS]: 4,
  [C2S.SET_LOADOUT]: 6,
  [C2S.PLAYER_SELECT_THROWABLE]: 10,
  [C2S.PLAYER_DETONATE]: 4,
  [C2S.PLAYER_JUMP]: 6,
  [C2S.PLAYER_RELOAD]: 6,
  [C2S.PLAYER_SWITCH_WEAPON]: 12,
  [C2S.PLAYER_HEAL]: 6,
  [C2S.PLAYER_CANCEL_HEAL]: 6,
  [C2S.PLAYER_PICKUP]: 15,
  [C2S.CRATE_TAKE]: 15,
  [C2S.VEHICLE_ENTER]: 4,
  [C2S.VEHICLE_EXIT]: 4,
  [C2S.VEHICLE_SEAT]: 4,
  [C2S.VEHICLE_FLIP]: 6,
  [C2S.PLAYER_DROP_WEAPON]: 4,
  [C2S.PLAYER_DRINK]: 4,
  [C2S.PLAYER_MELEE_HANDS]: 6,
  [C2S.PLAYER_THROW_MELEE]: 4,
  [C2S.LOBBY_CHAT]: 2,
  [C2S.PLAYER_INTERACT_DOOR]: 8,
  [C2S.PLAYER_BREAK_WINDOW]: 10,
  [C2S.DRONE_USE]: 6,
  [C2S.DRONE_INPUT]: 40,
  [C2S.DRONE_FIRE]: 8,
  [C2S.JOIN_LOBBY]: 3,
  [C2S.ACCOUNT_IMPORT]: 1,
  [C2S.ACCOUNT_NEWS_SEEN]: 2,
  [C2S.ACCOUNT_RECOVERY_NEW]: 1,
  [C2S.ACCOUNT_RECOVER]: 1,
  [C2S.CONFIGURE_BOTS]: 6,
  [C2S.ADD_BOT]: 6,
  [C2S.CLEAR_BOTS]: 4,
  [C2S.START_GAME]: 2,
  [C2S.RESET_LOBBY]: 2,
  [C2S.PLAYER_FORFEIT]: 2,
  [C2S.KICK_PLAYER]: 3,
  [C2S.TRANSFER_HOST]: 3,
  [C2S.PRACTICE_DUMMIES_HERE]: 2,
  [C2S.DEV_SPAWN_VEHICLE]: 2,
  [C2S.DEV_TELEPORT]: 2,
  [C2S.DEV_GRANT_DRONE]: 2,
  [C2S.PICK_FRUIT]: 4,
  [C2S.PLAYER_EMOTE]: 4,
  [C2S.PLAYER_PING]: 3,
  [C2S.SET_TEAM]: 6,
  [C2S.MOVE_TEAM]: 8,
  [C2S.SET_TEAM_CONFIG]: 8,
  [C2S.SET_RESURGENCE_CONFIG]: 8,
  [C2S.SET_GUN_GAME_CONFIG]: 8,
  [C2S.TEAM_REVIVE]: 8,
  [C2S.TEST_FIELD_CMD]: 8
};

/** Tamaño máximo de un mensaje del cliente (bytes). El mayor de verdad (entradas, aspecto de las armas) es de ~2 KB;
 * con el 1 MB de Socket.IO por defecto un cliente hacía parsear y sanear megas por mensaje antes del límite de ritmo. */
export const MAX_CLIENT_MESSAGE_BYTES = 64 * 1024;

/**
 * Manejador de un mensaje del cliente: límite de ritmo, saneado del contenido y errores aislados. Un error del
 * saneador o del manejador se registra y no sale de aquí: Socket.IO llama a los oyentes desde process.nextTick, así que
 * una excepción que escapara cerraría el servidor (no hay process.on('uncaughtException')).
 * @param {{ event: string, limiter: { allow: (event: string) => boolean }, sanitize?: ((raw: any) => any) | null,
 *   handler: (payload: any) => void, onError?: (err: unknown) => void }} o
 * @returns {(raw: any) => void}
 */
export function guardedHandler({ event, limiter, sanitize = null, handler, onError = () => {} }) {
  return (raw) => {
    if (!limiter.allow(event)) return;
    try {
      const payload = sanitize ? sanitize(raw) : undefined;
      if (sanitize && payload === null) return;
      handler(payload);
    } catch (err) {
      onError(err);
    }
  };
}

export class RateLimiter {
  constructor(limits = RATE_LIMITS, burstSeconds = 1.5, now = () => Date.now()) {
    this.limits = limits;
    this.burstSeconds = burstSeconds;
    this.now = now;
    this.buckets = new Map();
  }

  allow(event) {
    const rate = this.limits[event];
    if (!rate) return true;
    const t = this.now();
    const capacity = rate * this.burstSeconds;
    let b = this.buckets.get(event);
    if (!b) {
      b = { tokens: capacity, last: t };
      this.buckets.set(event, b);
    }
    b.tokens = Math.min(capacity, b.tokens + ((t - b.last) / 1000) * rate);
    b.last = t;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }
}

// Velocidad horizontal máxima creíble por estado (m/s), con margen sobre la real:
// suelo (sprint/slide en bajada ~13-16), paracaídas ~18.5, caída libre ~23.5.
export const MAX_HORIZONTAL_SPEED = {
  ground: 20,
  parachuting: 26,
  skydiving: 32
};

// Presupuesto de movimiento: acumula distancia permitida con el tiempo (tope de 0.6 s)
// para tolerar paquetes que llegan agrupados, sin permitir teletransportes.
export function consumeMoveBudget(p, state, distance, now = Date.now()) {
  const speed = MAX_HORIZONTAL_SPEED[state] ?? MAX_HORIZONTAL_SPEED.ground;
  const cap = speed * 0.6 + 1.0;
  if (p.moveBudget === undefined || p.moveBudgetAt === undefined) {
    p.moveBudget = cap;
  } else {
    p.moveBudget = Math.min(cap, p.moveBudget + ((now - p.moveBudgetAt) / 1000) * speed);
  }
  p.moveBudgetAt = now;
  const allowed = Math.min(distance, Math.max(0, p.moveBudget));
  p.moveBudget -= allowed;
  return allowed;
}
