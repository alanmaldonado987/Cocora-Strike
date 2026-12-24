// server/roomInputs.js
// Lo que cada mensaje de un jugador le hace a la sala. Lo usan las conexiones (server/connections.js) y el reproductor de
// partidas grabadas (tools/replay/replayMatch.mjs): así una partida repetida aplica exactamente lo mismo que la jugada.
//
// Además de los mensajes de Socket.IO (C2S.*), hay cuatro operaciones de conexión que también cambian la sala:
// entrar (ROOM_OP.JOIN), volver con la ficha (RESUME), perder la red (AWAY) y salir del todo (REMOVE).

import { C2S } from '../shared/protocol.js';

/** Operaciones de conexión que cambian la sala (no son mensajes del cliente). */
export const ROOM_OP = Object.freeze({ JOIN: 'op:join', RESUME: 'op:resume', AWAY: 'op:away', REMOVE: 'op:remove' });

/** Socket mínimo para llamar a la sala sin conexión real (el reproductor). */
export function offlineSocket(id) {
  return { id, data: {}, emit() {}, join() {}, leave() {}, disconnect() {} };
}

/** Mensajes de un jugador que ya entró: (sala, id, datos ya saneados). */
const PLAY = {
  [C2S.WORLD_RESYNC]: (room, id) => room.requestKeyframe(id),
  [C2S.MAP_LOADING]: (room, id) => room.handleMapLoading(id),
  [C2S.MAP_READY]: (room, id) => room.handleMapReady(id),
  [C2S.SET_WEAPON_SKINS]: (room, id, { skins }) => room.setWeaponSkins(id, skins),
  [C2S.SET_LOADOUT]: (room, id, { loadout, level }) => room.setLoadout(id, loadout, level),
  [C2S.PLAYER_SELECT_THROWABLE]: (room, id, { type }) => room.handleSelectThrowable(id, type),
  [C2S.PLAYER_DETONATE]: (room, id) => room.handleDetonate(id),
  [C2S.PLAYER_JUMP]: (room, id) => room.handlePlayerJump(id),
  [C2S.PLAYER_INPUT]: (room, id, data) => room.handlePlayerInput(id, data),
  [C2S.PLAYER_SLIDE]: (room, id, data) => room.handlePlayerSlide(id, data),
  [C2S.PLAYER_SHOOT]: (room, id, data) => room.handleShoot(id, data),
  [C2S.PLAYER_RELOAD]: (room, id) => room.handleReload(id),
  [C2S.PLAYER_SWITCH_WEAPON]: (room, id, { weapon }) => room.handleSwitchWeapon(id, weapon),
  [C2S.PLAYER_HEAL]: (room, id, { itemType }) => room.handleHeal(id, itemType),
  [C2S.PLAYER_CANCEL_HEAL]: (room, id) => room.handleCancelHeal(id),
  [C2S.PLAYER_PICKUP]: (room, id, { lootId }) => room.handlePickup(id, lootId),
  [C2S.CRATE_TAKE]: (room, id, { lootId, index }) => room.handleCrateTake(id, lootId, index),
  [C2S.PLAYER_DROP_WEAPON]: (room, id) => room.handleDropWeapon(id),
  [C2S.LOBBY_CHAT]: (room, id, { text }) => room.handleLobbyChat(id, text),
  [C2S.PLAYER_INTERACT_DOOR]: (room, id, { doorId }) => room.handleInteractDoor(id, doorId),
  [C2S.PLAYER_BREAK_WINDOW]: (room, id, { windowId }) => room.handleBreakWindow(id, windowId),
  // El anfitrión gestiona la sala: pasar el mando (expulsar va por ROOM_OP.REMOVE: también cierra el socket)
  [C2S.TRANSFER_HOST]: (room, id, { targetId }) => room.transferHost(id, targetId),
  [C2S.PLAYER_FORFEIT]: (room, id) => room.handleForfeit(id),
  // Práctica: traer los muñecos de tiro delante del jugador
  [C2S.PRACTICE_DUMMIES_HERE]: (room, id) => room.handlePracticeDummiesHere(id),
  // Atracciones del Gran Malecón, hora del día y consola de desarrollo (práctica)
  [C2S.PLAYER_INTERACT_ATTRACTION]: (room, id, data) => room.handleInteractAttraction(id, data),
  [C2S.PICK_FRUIT]: (room, id, { treeId }) => room.handlePickFruit(id, treeId),
  [C2S.SET_TIME_OF_DAY]: (room, id, { timeOfDay }) => {
    if (room.isHost(id) || room.practice) room.setTimeOfDay(timeOfDay);
  },
  [C2S.DEV_SPAWN_VEHICLE]: (room, id, data) => room.handleDevSpawnVehicle(id, data?.type, data?.ride === true),
  [C2S.DEV_TELEPORT]: (room, id, data) => room.handleDevTeleport(id, data?.x, data?.z),
  // Campo de pruebas: comandos del anfitrión (server/room/testField.js comprueba que lo sea y que esté en el campo)
  [C2S.TEST_FIELD_CMD]: (room, id, data) => room.handleTestFieldCmd(id, data),
  // Marcas y gestos (bailes)
  [C2S.PLAYER_PING]: (room, id, data) => room.handlePing(id, data),
  [C2S.PLAYER_EMOTE]: (room, id, data) => room.handleEmote(id, data?.id ?? null, data?.seq),
  // Modo Equipos: elegir bando, el anfitrión mueve a otros; mantener E junto a un aliado caído
  [C2S.SET_TEAM]: (room, id, { team }) => room.setPlayerTeam(id, team),
  [C2S.MOVE_TEAM]: (room, id, { targetId, team }) => room.moveToTeam(id, targetId, team),
  [C2S.TEAM_REVIVE]: (room, id, data) => room.handleTeamRevive(id, data),
  // Vehículos (server/room/vehicles.js)
  [C2S.VEHICLE_ENTER]: (room, id, { vehicleId }) => room.handleVehicleEnter(id, vehicleId),
  [C2S.VEHICLE_EXIT]: (room, id) => room.handleVehicleExit(id),
  [C2S.VEHICLE_SEAT]: (room, id) => room.handleVehicleSeat(id),
  [C2S.VEHICLE_FLIP]: (room, id, { vehicleId }) => room.handleVehicleFlip(id, vehicleId),
  // Drones (server/room/drones.js)
  [C2S.DRONE_USE]: (room, id, { type }) => room.handleDroneUse(id, type),
  [C2S.DRONE_INPUT]: (room, id, data) => room.handleDroneInput(id, data),
  [C2S.DRONE_FIRE]: (room, id, data) => room.handleDroneFire(id, data)
};

/** Controles de sala: solo el anfitrión (primer humano); el resto se ignora en silencio. */
const HOST = {
  [C2S.CONFIGURE_BOTS]: (room, cfg) => room.configureBots(cfg),
  [C2S.ADD_BOT]: (room) => room.addBot(),
  [C2S.CLEAR_BOTS]: (room) => room.clearBots(),
  [C2S.START_GAME]: (room, opts) => room.startGame(opts),
  [C2S.RESET_LOBBY]: (room) => room.resetToLobby(false),
  [C2S.SET_TEAM_CONFIG]: (room, { config }) => room.setTeamConfig(config),
  [C2S.SET_RESURGENCE_CONFIG]: (room, { config }) => room.setResurgenceConfig(config),
  [C2S.SET_GUN_GAME_CONFIG]: (room, { config }) => room.setGunGameConfig(config)
};

/** Operaciones de conexión. */
const OPS = {
  [ROOM_OP.JOIN]: (room, id, { name, resumeToken }, socket) =>
    room.addHumanPlayer(socket ?? offlineSocket(id), name, { playerId: id, resumeToken }),
  [ROOM_OP.RESUME]: (room, id, { resumeToken }, socket) => room.resumeHumanPlayer(socket ?? offlineSocket(id), id, { resumeToken }),
  [ROOM_OP.AWAY]: (room, id) => room.setPlayerAway(id, true),
  [ROOM_OP.REMOVE]: (room, id) => room.removePlayer(id)
};

/** Manejadores por mensaje (las pruebas comprueban que los que leen datos tienen saneador). */
export const PLAY_HANDLERS = Object.freeze({ ...PLAY });
export const HOST_HANDLERS = Object.freeze({ ...HOST });
/** Mensajes de jugador (C2S) que cambian la sala. */
export const PLAY_EVENTS = Object.freeze(Object.keys(PLAY));
/** Mensajes del anfitrión (C2S). */
export const HOST_EVENTS = Object.freeze(Object.keys(HOST));

/**
 * Aplica a la sala un mensaje (C2S.*) o una operación de conexión (ROOM_OP.*).
 * @param {any} room
 * @param {string} ev
 * @param {string} id jugador
 * @param {any} data datos ya saneados (los mismos que se graban)
 * @param {any} [socket] socket real en vivo; el reproductor no lo tiene (offlineSocket)
 */
export function applyRoomInput(room, ev, id, data, socket) {
  if (PLAY[ev]) return PLAY[ev](room, id, data ?? {});
  if (HOST[ev]) {
    if (room.isHost(id)) HOST[ev](room, data ?? {});
    return undefined;
  }
  if (OPS[ev]) return OPS[ev](room, id, data ?? {}, socket);
  throw new Error(`entrada de sala desconocida: ${ev}`);
}
