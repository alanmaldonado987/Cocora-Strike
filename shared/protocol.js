// shared/protocol.js
// Protocolo de red compartido por servidor (Node) y cliente (navegador): nombres de los mensajes Socket.IO y
// cuantización de números en los snapshots. Los valores en cable son EXACTAMENTE los mismos strings de siempre;
// centralizarlos evita errores tipográficos silenciosos (un evento mal escrito nunca llega y no da error).
// @ts-check

/** Mensajes cliente -> servidor. */
export const C2S = Object.freeze({
  /**
   * { name, resume?: ficha de LOBBY_JOINED para volver a su jugador tras un corte (rust/cocora-server/src/red.rs),
   *   account?: código de cuenta guardado en el navegador (rust/cocora-server/src/cuentas.rs) }
   */
  JOIN_LOBBY: 'join_lobby',
  /** ¿Sigue viva la conexión? Con acuse de recibo (al volver de la pantalla bloqueada). */
  ALIVE: 'alive',
  CONFIGURE_BOTS: 'configure_bots',
  ADD_BOT: 'add_bot',
  CLEAR_BOTS: 'clear_bots',
  START_GAME: 'start_game',
  /** Al empezar la partida: este cliente arma el mapa; el avión espera su MAP_READY (rust/cocora-sala/src/vestibulo.rs). */
  MAP_LOADING: 'map_loading',
  /** El mapa de la partida ya está armado y en la GPU: el avión puede despegar (rust/cocora-sala/src/vestibulo.rs). */
  MAP_READY: 'map_ready',
  RESET_LOBBY: 'reset_lobby',
  PLAYER_FORFEIT: 'player_forfeit',
  /** Faltó algún world_tick (reconexión): pide un fotograma clave solo para él (shared/snapshotCodec.js). */
  WORLD_RESYNC: 'world_resync',
  PLAYER_INPUT: 'player_input',
  PLAYER_JUMP: 'player_jump',
  PLAYER_SLIDE: 'player_slide',
  PLAYER_SHOOT: 'player_shoot',
  PLAYER_RELOAD: 'player_reload',
  PLAYER_SWITCH_WEAPON: 'player_switch_weapon',
  /** Arma blanca guardada (puños) o en la mano: { hands } (tecla 1 otra vez; shared/melee.js). */
  PLAYER_MELEE_HANDS: 'player_melee_hands',
  /** Lanza el arma blanca de la mano hacia la mira: { dir }. */
  PLAYER_THROW_MELEE: 'player_throw_melee',
  PLAYER_HEAL: 'player_heal',
  PLAYER_DRINK: 'player_drink', // { drink }: toma esa de las bebidas que lleva (shared/drinks.js)
  PLAYER_CANCEL_HEAL: 'player_cancel_heal',
  PLAYER_PICKUP: 'player_pickup',
  CRATE_TAKE: 'crate_take', // { lootId, index: número de entrada | 'all' }
  PLAYER_DROP_WEAPON: 'player_drop_weapon',
  LOBBY_CHAT: 'lobby_chat',
  PLAYER_INTERACT_DOOR: 'player_interact_door',
  PLAYER_BREAK_WINDOW: 'player_break_window',
  SET_WEAPON_SKINS: 'set_weapon_skins',
  SET_LOADOUT: 'set_loadout',
  PLAYER_SELECT_THROWABLE: 'player_select_throwable',
  // Detonador del C4 (tarea 17): estallan todas las cargas pegadas del jugador (sin datos)
  PLAYER_DETONATE: 'player_detonate',
  KICK_PLAYER: 'kick_player',
  TRANSFER_HOST: 'transfer_host',
  PRACTICE_DUMMIES_HERE: 'practice_dummies_here',
  /** Marca (shared/pings.js): { kind: 'go'|'enemy'|'clear', x, y, z }: punto fijo, una por jugador */
  PLAYER_PING: 'player_ping',
  /** Práctica: consola de comandos → aparece un vehículo (type de VEHICLE_TYPES) delante del jugador */
  DEV_SPAWN_VEHICLE: 'dev_spawn_vehicle',
  DEV_TELEPORT: 'dev_teleport',
  /** Práctica: consola «dron atlas|halcon» → el dron guardado, listo para J / K (rust/cocora-sala/src/drones.rs) */
  DEV_GRANT_DRONE: 'dev_grant_drone',
  PLAYER_EMOTE: 'player_emote', // { id: gesto de shared/emotes.js | null para cortarlo, seq?: último paso de entrada }
  // Vehículos (rust/cocora-sala/src/vehiculos.rs): subir { vehicleId }, bajar, siguiente asiento, enderezar { vehicleId }
  VEHICLE_ENTER: 'vehicle_enter',
  VEHICLE_EXIT: 'vehicle_exit',
  VEHICLE_SEAT: 'vehicle_seat',
  VEHICLE_FLIP: 'vehicle_flip',
  // Modo Equipos
  SET_TEAM: 'set_team',
  MOVE_TEAM: 'move_team',
  SET_TEAM_CONFIG: 'set_team_config',
  // Modo Resurgimiento (shared/resurgenceMode.js): opciones del anfitrión
  SET_RESURGENCE_CONFIG: 'set_resurgence_config',
  // Modo Captura la bandera (shared/ctfMode.js): opciones del anfitrión
  SET_CTF_CONFIG: 'set_ctf_config',
  // Modo Carrera de armas (shared/gunGameMode.js): opciones del anfitrión
  SET_GUN_GAME_CONFIG: 'set_gun_game_config',
  TEAM_REVIVE: 'team_revive',
  ZOMBIE_BUY: 'zombie_buy',
  // Drones (rust/cocora-sala/src/drones.rs): J/K { type } despliega o entra/sale de su cámara; mando del Atlas { mx, mz, up, yaw,
  // pitch } y del Halcón { ax, az, lock, trigger }; disparo del Halcón { weapon, salvo, dx, dz } (la torreta .50 va con
  // trigger y cada bala llega en SHOT_FIRED con droneId)
  DRONE_USE: 'drone_use',
  DRONE_INPUT: 'drone_input',
  DRONE_FIRE: 'drone_fire',
  /** Diagnóstico de un cliente abierto con ?perf: resumen de rendimiento para la consola del servidor (rust/cocora-server/src/informe.rs) */
  PERF_REPORT: 'perf_report',
  /** { sdp }: la oferta de WebRTC del canal UDP. Solo la atiende el servidor de Rust, si mandó CHANNEL_READY (rust/cocora-server/src/canal.rs) */
  CHANNEL_OFFER: 'channel_offer',
  // Gran Malecón del Río: atracciones interactivas (Luna del Río / Carrusel) y controlador Día/Noche
  PLAYER_INTERACT_ATTRACTION: 'player_interact_attraction',
  /** Agarrar un racimo de un árbol con fruta del Gran Malecón (shared/fruitTrees.js): { treeId } */
  PICK_FRUIT: 'pick_fruit',
  SET_TIME_OF_DAY: 'set_time_of_day',
  /**
   * Campo de pruebas (rust/cocora-sala/src/campo.rs), solo el anfitrión: { cmd: uno de shared/testField.js, args: string[],
   * at?: {x, y, z} punto al que apunta }
   */
  TEST_FIELD_CMD: 'test_field_cmd',
  /** Migración de la cuenta, una sola vez (cuando ACCOUNT trae needsImport): { stats, loadout, skins, novedades } */
  ACCOUNT_IMPORT: 'account_import',
  /** El jugador cerró la ventana de novedades: { id } de la entrada más nueva que vio */
  ACCOUNT_NEWS_SEEN: 'account_news_seen',
  /** Pide un código de recuperación nuevo para su cuenta (llega en ACCOUNT_RECOVERY; el anterior deja de servir) */
  ACCOUNT_RECOVERY_NEW: 'account_recovery_new',
  /** Recuperar una cuenta en este navegador con su código: { code } */
  ACCOUNT_RECOVER: 'account_recover'
});

/** Mensajes servidor -> cliente. */
export const S2C = Object.freeze({
  DRINK_USED: 'drink_used', // { playerId, drink, durationMs }: a toda la sala (shared/drinks.js)
  NETWORK_INFO: 'network_info',
  /** Este servidor atiende el canal UDP: el cliente puede mandar su CHANNEL_OFFER. */
  CHANNEL_READY: 'channel_ready',
  /** { sdp }: la respuesta a CHANNEL_OFFER. */
  CHANNEL_ANSWER: 'channel_answer',
  LOBBY_JOINED: 'lobby_joined',
  /**
   * Cuenta del jugador (rust/cocora-server/src/cuentas.rs), solo para él, al entrar y al terminar cada partida:
   * { needsImport: boolean, data: { nombre, stats: { games, wins, kills }, loadout, skins, novedades }, recovered?: true }
   * recovered: acaba de recuperarla con un código; el navegador copia todo y recarga
   */
  ACCOUNT: 'account',
  /** Respuesta a ACCOUNT_RECOVERY_NEW ({ code }) o a un ACCOUNT_RECOVER fallido ({ error: 'invalid' | 'wait' }) */
  ACCOUNT_RECOVERY: 'account_recovery',
  LOBBY_STATE: 'lobby_state',
  GAME_STARTED: 'game_started',
  JOINED_MIDGAME: 'joined_midgame',
  /** De vuelta en su partida tras un corte: el mundo como está ahora y su inventario (rust/cocora-sala/src/vestibulo.rs). */
  RESUMED: 'resumed',
  WORLD_TICK: 'world_tick',
  /** Lo privado del propio jugador (munición de reserva, curas, explosivos, accesorios), solo al cambiar. */
  SELF_STATE: 'self_state',
  /** Vida y cargador de quien este jugador ve de cerca (él, su bando, rivales cercanos), solo al cambiar. */
  NEAR_STATE: 'near_state',
  PLAYER_JUMPED: 'player_jumped',
  PLAYER_SLID: 'player_slid',
  PLAYER_CABIN_DISEMBARK: 'player_cabin_disembark',
  LOOT_PICKED: 'loot_picked',
  LOOT_SPAWNED: 'loot_spawned',
  CRATE_TAKEN: 'crate_taken', // contenido nuevo de una caja (y el inventario de quien tomó)
  GIFT_OPENED: 'gift_opened', // un regalo se abrió (queda desarmado); sus objetos llegan en loot_spawned
  DRONE_ITEMS: 'drone_items', // drones guardados del jugador, cuál tiene en el aire y si lo controla (+ aviso)
  DRONE_DESTROYED: 'drone_destroyed', // un dron cayó (derribado, estrellado, sin dueño o se retiró)
  DRONE_FIRED: 'drone_fired', // el Halcón lanzó un arma hacia el punto del láser
  BRIDGE_DAMAGED: 'bridge_damaged', // cayeron tramos de un puente { bridge, sections, x, y, z } (rust/cocora-sala/src/puentes.rs)
  AIRDROP_INBOUND: 'airdrop_inbound', // avión de suministros en camino: ruta, altura y tiempos (rust/cocora-sala/src/paquetes.rs)
  AIRDROP_LANDED: 'airdrop_landed', // el paquete tocó suelo: ya es una caja de botín
  WEAPON_DROPPED: 'weapon_dropped',
  LOBBY_CHAT_MESSAGE: 'lobby_chat_message',
  LOBBY_CHAT_HISTORY: 'lobby_chat_history',
  DOOR_STATE_CHANGED: 'door_state_changed',
  WINDOW_BROKEN: 'window_broken',
  HOUSE_CHUNKS_DESTROYED: 'house_chunks_destroyed',
  CONTAINERS_DESTROYED: 'containers_destroyed', // contenedores del Carguero { ids, x, y, z, loot? } (rust/cocora-sala/src/contenedores.rs)
  /** Marca de un compañero o propia: { id, from, name, kind, x, y, z, label?, targetId? } */
  PING: 'ping',
  MALECON_PROP_DESTROYED: 'malecon_prop_destroyed',
  MALECON_TREE_HIT: 'malecon_tree_hit',
  MALECON_TREE_FELLED: 'malecon_tree_felled',
  ATTRACTION_STATE: 'attraction_state',
  /** Racimos de un árbol con fruta: { treeId, fruits, by? } (by: quien comió) */
  FRUIT_STATE: 'fruit_state',
  TIME_OF_DAY_CHANGED: 'time_of_day_changed',
  SHOT_FIRED: 'shot_fired',
  /** Una bala que voló más de un tick cayó en otro sitio del que anunció SHOT_FIRED: { shooterId, weapon, origin, point, hitPlayer } */
  BULLET_IMPACT: 'bullet_impact',
  PLAYER_DAMAGED: 'player_damaged',
  PLAYER_ELIMINATED: 'player_eliminated',
  WILDLIFE_HIT: 'wildlife_hit',
  WILDLIFE_AGGRO: 'wildlife_aggro',
  WILDLIFE_ATTACK: 'wildlife_attack',
  WILDLIFE_KILLED: 'wildlife_killed',
  RELOAD_COMPLETE: 'reload_complete',
  /** Munición que entró durante una recarga que sigue (cargador dentro, cada cartucho de la escopeta). */
  AMMO_UPDATE: 'ammo_update',
  /** Vehículo destruido: explosión en (x, y, z); killerId = quien lo destruyó. */
  VEHICLE_DESTROYED: 'vehicle_destroyed',
  /** Alguien empuja un vehículo volcado (cada aviso aceptado de mantener E): { vehicleId, playerId, done }. */
  VEHICLE_FLIP_PUSH: 'vehicle_flip_push',
  HEAL_STARTED: 'heal_started',
  HEAL_CANCELLED: 'heal_cancelled',
  PLAYER_HEALED: 'player_healed',
  GAME_OVER: 'game_over',
  EXPLOSION: 'explosion',
  AREA_EFFECT: 'area_effect',
  STUNNED: 'stunned',
  PLAYER_BURNING: 'player_burning',
  /**
   * Alguien lanzó o colocó un explosivo: { playerId, type, placed } (gesto en tercera persona: agacharse a colocar si
   * placed, si no lanzar).
   */
  PLAYER_THREW: 'player_threw',
  /** Alguien lanzó su arma blanca: { id, playerId, variant, x, y, z, vx, vy, vz } (vuela por shared/melee.js thrownBladeAt). */
  MELEE_THROWN: 'melee_thrown',
  /** El arma lanzada dio en algo: { id, x, y, z, dx, dy, dz, hit: 'body' | 'world', lootId } (queda como botín). */
  MELEE_LANDED: 'melee_landed',
  /** Alguien pulsó su detonador de C4: { playerId } (su avatar saca el detonador y lo pulsa; se oye el clic cerca). */
  EXPLOSIVE_DETONATOR: 'explosive_detonator',
  RETURNED_TO_LOBBY: 'returned_to_lobby',
  KICKED: 'kicked',
  // Modo Equipos
  TEAM_ROUND_OVER: 'team_round_over',
  TEAM_REVIVE_STATE: 'team_revive_state',
  TEAM_REVIVED: 'team_revived',
  // Modo Resurgimiento: marcador/reloj/reapariciones pendientes y un jugador que vuelve a la partida
  RESURGENCE_STATE: 'resurgence_state',
  RESURGENCE_RESPAWN: 'resurgence_respawn',
  // Captura la bandera: a una bandera la tomaron, la soltaron, la devolvieron o la entregaron (el marcador va por RESURGENCE_STATE)
  CTF_FLAG: 'ctf_flag',
  // Modo Zombie (server/room/zombies.js): resumen de la ronda, cambio de ronda, puntos propios, un jugador que vuelve
  // y el golpe de un zombi
  ZOMBIE_STATE: 'zombie_state',
  ZOMBIE_ROUND: 'zombie_round',
  ZOMBIE_POINTS: 'zombie_points',
  ZOMBIE_RESPAWN: 'zombie_respawn',
  ZOMBIE_ATTACK: 'zombie_attack',
  ZOMBIE_BARRIER: 'zombie_barrier',
  /** Un zombi pierde una extremidad: { id, limbs } (máscara de ZOMBIE_LIMBS, shared/zombieMode.js). */
  ZOMBIE_LIMB: 'zombie_limb',
  /**
   * El jefe de la ronda, que sale tras la última oleada (rust/cocora-sala/src/zombis.rs), según `action`: 'incoming' { name, inMs }, 'spawn' { id, name,
   * ability, scale, hp, maxHp, x, y, z }, 'hp' { id, hp, maxHp }, 'slam' | 'leap' | 'summon' { id, x, y, z },
   * 'raze' { box: [minX, maxX, minZ, maxZ] } (tumbó una casa) y 'dead' { id, name }.
   */
  ZOMBIE_BOSS: 'zombie_boss',
  /**
   * Un jefe levanta algo para arrojarlo (rust/cocora-sala/src/zombis_lanzar.rs): { id, bossId, kind ('rock' | 'dirt' |
   * 'debris'), x, y, z, vx, vy, vz, g, releaseInMs }. Vuela desde que lo suelta: p = p0 + v·t − ½·g·t² en y.
   */
  ZOMBIE_THROW: 'zombie_throw',
  /** Cae lo arrojado: { id, kind, x, y, z, targetId } (a quién le dio, o null), o { id, dropped } si no llegó a soltarlo. */
  ZOMBIE_THROW_HIT: 'zombie_throw_hit',
  /** Alguien pagó el cartel de revivir: { by, name }. Los aliados caídos vuelven al empezar la siguiente oleada. */
  ZOMBIE_REVIVE: 'zombie_revive',
  ZOMBIE_PERKS: 'zombie_perks',
  ZOMBIE_POWERUP: 'zombie_powerup',
  // Modo Carrera de armas: orden, niveles, muertes y reloj; alguien subió de nivel { playerId, level, weapon, total, loadout? }
  // (la reaparición es la de Resurgimiento)
  GUN_GAME_STATE: 'gun_game_state',
  GUN_GAME_LEVEL: 'gun_game_level',
  TEAM_DOWNED: 'team_downed',
  // Campo de pruebas (rust/cocora-sala/src/campo.rs)
  /** Respuesta a un comando: { text, ok } (se escribe en la consola). */
  TEST_FIELD_REPLY: 'test_field_reply',
  /** Reapareció en la base: { x, y, z, yaw, hp, maxHp, armor, shield, medkits, bandages, equipped, weapons, reserveAmmo, throwables } */
  TEST_FIELD_RESPAWN: 'test_field_respawn',
  /** Se retiraron cosas: { vehicles?: id[], loot?: id[] } */
  TEST_FIELD_CLEARED: 'test_field_cleared'
});

/**
 * Redondea a `decimals` decimales para reducir el tamaño del JSON en cable (snapshots a 20 Hz).
 * Equivale a `Number(value.toFixed(decimals))`, con -0 convertido en 0 (el códec binario no distingue el signo del cero).
 * @param {number} value
 * @param {number} decimals
 * @returns {number}
 */
export function quantize(value, decimals) {
  return Number(value.toFixed(decimals)) + 0;
}
