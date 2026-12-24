// server/room/testField.js
// Campo de pruebas: partida en el mapa plano (shared/map/flatMap.js) que solo abre el anfitrión estando solo, desde la
// consola del juego (`campo`). Reutiliza la práctica (arsenal completo, munición y curas infinitas, tormenta quieta) y
// añade: aparición en el suelo sin avión, reaparición al caer, una fila de vehículos de cada tipo, los muñecos en el
// polígono de tiro y los comandos de C2S.TEST_FIELD_CMD (hacer aparecer cosas, modo dios, teletransporte, dar objetos,
// tormenta y limpiar). Cada comando responde con S2C.TEST_FIELD_REPLY, que la consola escribe.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import {
  GAME_PHASE,
  PLAYER_STATE,
  MOVE_MODE,
  SWIM_CONFIG,
  FLAT_TEST_MAP_SEED,
  WILDLIFE_TYPES,
  LOOT_TYPES,
  EXPLOSIVES,
  BOT_DIFFICULTIES,
  THROWABLE_WEAPON_ID,
  WORLD_HALF,
  createRNG
} from '../../shared/mapData.js';
import { S2C } from '../../shared/protocol.js';
import { VEHICLE_TYPES } from '../../shared/vehicles.js';
import { ARMOR_MAX } from '../../shared/armor.js';
import { SHIELD_MAX } from '../../shared/shield.js';
import { buildAirdropContents } from '../../shared/crate.js';
import { TEST_FIELD_ZONES, TEST_FIELD_SPAWN, RANGE_ANCHOR, vehicleBaySpot, testFieldZoneAt, floorLabel, findTestFieldZone } from '../../shared/map/flatMap.js';
import { TEST_FIELD_MAX_BOTS, TEST_FIELD_MAX_REACH, TEST_FIELD_RESPAWN_MS } from '../../shared/testField.js';
import { dsin, dcos, datan2 } from '../../shared/detMath.js';

/** Donde se aparece: fuera de la torre, en la plaza, mirando a la entrada de la recepción. */
const SPAWN = TEST_FIELD_SPAWN;
/** Lo que se tarda en retirar un bot caído (s): da tiempo a ver la caída. */
const DEAD_BOT_REMOVE_MS = 5000;
const DIFFICULTY_WORDS = { facil: 'easy', easy: 'easy', normal: 'normal', dificil: 'hard', hard: 'hard' };
const LIMIT = WORLD_HALF - 4;
const clampWorld = (v) => Math.max(-LIMIT, Math.min(LIMIT, v));

export const testFieldMethods = {
  /** Vehículos de la pista: uno de cada tipo en fila, mirando hacia +x (resetVehicles los saca con esto). */
  testFieldVehicleSpots() {
    return Object.keys(VEHICLE_TYPES).map((type, i) => ({ type, ...vehicleBaySpot(i) }));
  },

  /**
   * Abre (o rehace con `reiniciar`) el campo de pruebas. Solo con una persona en la sala (los bots de la sala se van).
   * @returns {boolean}
   */
  startTestField() {
    if (this.phase === GAME_PHASE.PLAYING && !this.testField) return false;
    const humans = [...this.players.values()].filter((p) => !p.isBot);
    if (humans.length !== 1) return false;
    for (const p of this.players.values()) p.emote = '';
    for (const [id, p] of this.players.entries()) if (p.isBot) this.players.delete(id);
    this.clearTeamMatch?.();
    this.removePracticeDummies?.();
    this.practice = true;
    this.testField = true;
    this.testFieldStorm = false;

    this.nextSeed = FLAT_TEST_MAP_SEED;
    // El mapa plano sale de la semilla reservada con el generador del Valle (shared/mapGen.js), así que va como 'cocora'
    this.beginMatchMap({ mapId: 'cocora' });
    const rng = createRNG(this.seed + 77);
    this.plane = null;
    this.storm = this.createInitialStorm(rng);
    this.resetExplosives();
    this.resetDrones();
    this.resetBridges();
    this.resetAirdrops();
    this.airdropTimer = Infinity; // solo los que se pidan con `airdrop`
    this.resetVehicles();
    this.loot.clear();
    this.wildlife.clear();
    this.nextAnimalId = 1;

    const me = humans[0];
    const god = Boolean(me.godMode);
    this.resetForMatch(me);
    me.godMode = god;
    this.testFieldPlace(me, SPAWN.x, SPAWN.z, SPAWN.yaw);
    this.placePracticeDummies(RANGE_ANCHOR);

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
      practice: true,
      testField: true,
      practiceLoadouts: this.practiceLoadouts()
    });
    return true;
  },

  /** Al volver a la sala: fuera las marcas del campo (la semilla del Valle la elige pickNextSeed). */
  endTestField() {
    this.testField = false;
    this.testFieldStorm = false;
    for (const p of this.players.values()) {
      p.godMode = false;
      p.testDeadAt = 0;
    }
  },

  /** Deja a `p` de pie en (x, z), quieto y sin nada a medias (curas, recargas, vehículo, baile). */
  testFieldPlace(p, x, z, yaw = p.yaw ?? 0) {
    if (p.state === PLAYER_STATE.VEHICLE) this.exitVehicle(p, { forced: true });
    if (p.healingUntil > 0) this.noteHealEnd(p, 'cancel');
    const y = this.map.getGroundHeightAt(x, z);
    Object.assign(p, {
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw,
      pitch: 0,
      alive: true,
      spectating: false,
      state: PLAYER_STATE.GROUND,
      onGround: true,
      moveMode: MOVE_MODE.IDLE,
      seatIndex: 0,
      cabinDisembarkStartAt: 0,
      cabinProgress: 0,
      isSliding: false,
      isCrouching: false,
      isProne: false,
      isVaulting: false,
      isSwimming: false,
      breath: SWIM_CONFIG.maxBreath,
      fallPeakY: y,
      airPeakY: y,
      stunnedUntil: 0,
      burningUntil: 0,
      healingUntil: 0,
      healingItem: null,
      reloadingUntil: 0,
      reloadWeapon: null,
      deathPos: null,
      testDeadAt: 0,
      emote: '',
      emoteUntil: 0,
      emotePending: null
    });
    this.resetSilence(p);
  },

  /** Cada tick: el anfitrión caído reaparece en la base y los bots caídos se retiran. */
  updateTestField(now) {
    for (const [id, p] of this.players.entries()) {
      if (p.alive || p.isDummy) continue;
      p.testDeadAt ||= now;
      if (p.isBot) {
        if (now - p.testDeadAt > DEAD_BOT_REMOVE_MS) this.players.delete(id);
      } else if (!p.away && now - p.testDeadAt > TEST_FIELD_RESPAWN_MS) {
        this.respawnTestFieldPlayer(p);
      }
    }
  },

  /** Reaparece en la salida del ascensor del piso donde cayó (o en la plaza si cayó fuera de la torre). */
  respawnTestFieldPlayer(p) {
    const god = Boolean(p.godMode);
    const key = testFieldZoneAt(p.x, p.z) || 'entrada';
    const zone = TEST_FIELD_ZONES[key];
    this.resetForMatch(p);
    p.godMode = god;
    this.testFieldPlace(p, zone.arrive.x, zone.arrive.z, zone.arrive.yaw);
    this.io.to(p.id).emit(S2C.TEST_FIELD_RESPAWN, {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      hp: p.hp,
      maxHp: p.maxHp,
      armor: p.armor,
      shield: p.shield,
      medkits: p.medkits,
      bandages: p.bandages,
      equipped: p.equipped,
      weapons: p.weapons,
      reserveAmmo: p.reserveAmmo,
      throwables: p.throwables,
      place: key === 'entrada' ? zone.name : `${floorLabel(key)} · ${zone.name}`
    });
  },

  /**
   * Comando del anfitrión en el campo (ya saneado por server/validation.js). Responde siempre con TEST_FIELD_REPLY.
   * @param {string} socketId
   * @param {{ cmd: string, args: string[], at?: { x: number, y: number, z: number } }} data
   */
  handleTestFieldCmd(socketId, { cmd, args, at }) {
    const reply = (text, ok = true) => this.io.to(socketId).emit(S2C.TEST_FIELD_REPLY, { text, ok });
    if (!this.testField || this.phase !== GAME_PHASE.PLAYING || !this.isHost(socketId)) {
      reply('No estás en el campo de pruebas.', false);
      return;
    }
    const p = this.players.get(socketId);
    if (!p) return;
    try {
      const text = this.runTestFieldCmd(p, cmd, args, at);
      if (text) reply(text);
    } catch (err) {
      reply(err instanceof TestFieldError ? err.message : `Error en «${cmd}»: ${err?.message || err}`, false);
    }
  },

  /**
   * Punto donde aparece algo: el que apunta el jugador si está a su alcance, si no a `ahead` m delante de él.
   * @returns {{ x: number, y: number, z: number }}
   */
  testFieldTarget(p, at, ahead = 8) {
    if (at && Math.hypot(at.x - p.x, at.z - p.z) <= TEST_FIELD_MAX_REACH) {
      const x = clampWorld(at.x);
      const z = clampWorld(at.z);
      return { x, y: this.map.getGroundHeightAt(x, z, at.y + 0.5), z };
    }
    const x = clampWorld(p.x + dsin(p.yaw || 0) * ahead);
    const z = clampWorld(p.z + dcos(p.yaw || 0) * ahead);
    return { x, y: this.map.getGroundHeightAt(x, z), z };
  },

  /** @returns {string} texto para la consola */
  runTestFieldCmd(p, cmd, args, at) {
    const now = this.now();
    const arg = (i) => (args[i] ?? '').toLowerCase();
    switch (cmd) {
      case 'vehiculo': {
        const type = arg(0);
        if (!VEHICLE_TYPES[type]) fail(`Vehículo no válido. Opciones: ${Object.keys(VEHICLE_TYPES).join(', ')}.`);
        const t = this.testFieldTarget(p, at, 10);
        // Rumbo en grados si se da (el garaje del hangar: 180 = hacia el circuito); si no, de espaldas al jugador,
        // mirando hacia donde él apunta
        const deg = args[1] !== undefined && args[1] !== '' ? Number(args[1]) : NaN;
        const heading = Number.isFinite(deg)
          ? (deg * Math.PI) / 180
          : Math.hypot(t.x - p.x, t.z - p.z) > 1 ? datan2(t.x - p.x, t.z - p.z) : p.yaw || 0;
        const veh = this.spawnVehicleAt(type, t.x, t.z, heading);
        return `${VEHICLE_TYPES[type].name || type} en (${veh.x.toFixed(0)}, ${veh.z.toFixed(0)}).`;
      }
      case 'bot': {
        const passive = args.some((a) => a === 'pasivo' || a === 'quieto');
        const n = Math.max(1, Math.min(8, Math.round(Number(args.find((a) => /^\d+$/.test(a)) ?? 1))));
        const current = [...this.players.values()].filter((b) => b.isBot && !b.isDummy).length;
        const room = TEST_FIELD_MAX_BOTS - current;
        if (room <= 0) fail(`Ya hay ${TEST_FIELD_MAX_BOTS} bots. Usa «quitar bots».`);
        const t = this.testFieldTarget(p, at, 14);
        const count = Math.min(n, room);
        for (let i = 0; i < count; i++) {
          const bot = this._spawnOneBot({ ignoreCap: true });
          if (!bot) break;
          this.resetForMatch(bot);
          this.givePracticeArsenal(bot);
          bot.equipped = 'assault_rifle';
          bot.testPassive = passive;
          const a = (i / count) * Math.PI * 2;
          const r = count > 1 ? 3 : 0;
          this.testFieldPlace(bot, clampWorld(t.x + dcos(a) * r), clampWorld(t.z + dsin(a) * r), datan2(p.x - t.x, p.z - t.z));
        }
        return `${count} bot${count === 1 ? '' : 's'}${passive ? ' quieto' + (count === 1 ? '' : 's') : ''} (dificultad ${this.botDifficulty}).`;
      }
      case 'dificultad': {
        const d = DIFFICULTY_WORDS[arg(0)];
        if (!d || !BOT_DIFFICULTIES[d]) fail('Dificultad no válida: facil, normal o dificil.');
        this.botDifficulty = d;
        return `Bots en dificultad ${d}.`;
      }
      case 'animal': {
        const species = arg(0);
        if (!WILDLIFE_TYPES[species]) fail(`Especie no válida. Opciones: ${Object.keys(WILDLIFE_TYPES).join(', ')}.`);
        const t = this.testFieldTarget(p, at, 15);
        this.spawnAnimal(species, t.x, species === 'condor' ? t.y + 40 : t.y, t.z);
        return `${WILDLIFE_TYPES[species].name || species} en (${t.x.toFixed(0)}, ${t.z.toFixed(0)}).`;
      }
      case 'botin': {
        const type = arg(0);
        if (!LOOT_TYPES[type] || type === 'crate' || type === 'gift') fail('Tipo de botín no válido. Escribe «ayuda botin».');
        let variant = arg(1) || null;
        if (type === THROWABLE_WEAPON_ID) {
          variant ||= 'v2:granada-fragmentacion';
          if (!EXPLOSIVES[variant]?.maxCarry) fail('Explosivo no válido para lanzar.');
        }
        const t = this.testFieldTarget(p, at, 3);
        const safe = this.map.findSafeLootPlacement(t.x, t.y + 0.5, t.z);
        const item = this.createLootItem(type, safe.x, safe.y, safe.z, safe.onFlatStructure, type === THROWABLE_WEAPON_ID ? variant : null);
        this.io.emit(S2C.LOOT_SPAWNED, { items: [item] });
        return `${LOOT_TYPES[type].label || type} en el suelo.`;
      }
      case 'caja': {
        const t = this.testFieldTarget(p, at, 4);
        this.spawnCrate(buildAirdropContents(() => this.random()), t.x, t.y + 0.5, t.z, { airdrop: true });
        return 'Caja de suministros en el suelo.';
      }
      case 'airdrop': {
        const t = this.testFieldTarget(p, at, 25);
        this.launchAirdrop(now, () => this.random(), t);
        return `Avión de suministros hacia (${t.x.toFixed(0)}, ${t.z.toFixed(0)}).`;
      }
      case 'explosion': {
        const type = arg(0) || 'v2:granada-fragmentacion';
        if (!EXPLOSIVES[type]) fail(`Explosivo no válido. Opciones: ${Object.keys(EXPLOSIVES).join(', ')}.`);
        const t = this.testFieldTarget(p, at, 12);
        const pr = this.spawnProjectile(type, p, t.x, t.y + 0.3, t.z, 0, 0, 0, now);
        this.detonate(pr, now);
        return `Explosión «${type}» en (${t.x.toFixed(0)}, ${t.z.toFixed(0)}).`;
      }
      case 'munecos': {
        if (arg(0) === 'tiro') {
          this.placePracticeDummies(RANGE_ANCHOR);
          return 'Muñecos de vuelta en el polígono de tiro.';
        }
        if (!p.alive || p.state !== PLAYER_STATE.GROUND) fail('Tienes que estar de pie en el suelo.');
        this.placePracticeDummies(p);
        return 'Muñecos delante de ti.';
      }
      case 'dios': {
        const w = arg(0);
        p.godMode = w === 'on' ? true : w === 'off' ? false : !p.godMode;
        return `Modo dios ${p.godMode ? 'activado' : 'desactivado'}.`;
      }
      case 'vida': {
        const n = Math.round(Number(args[0]));
        if (!Number.isFinite(n) || n < 1 || n > 1000) fail('Uso: vida <1-1000>');
        if (!p.alive) fail('Estás caído: espera a reaparecer.');
        p.maxHp = Math.max(100, n);
        p.hp = n;
        return `Vida: ${n}/${p.maxHp}.`;
      }
      case 'dar': {
        const what = arg(0);
        const all = what === 'todo';
        const given = [];
        if (all || what === 'chaleco') {
          p.armor = ARMOR_MAX;
          given.push('chaleco');
        }
        if (all || what === 'escudo') {
          p.shield = SHIELD_MAX;
          given.push('escudo');
        }
        if (all || what === 'curas') {
          p.medkits = Math.max(p.medkits || 0, 3);
          p.bandages = Math.max(p.bandages || 0, 5);
          given.push('curas');
        }
        for (const drone of ['atlas', 'halcon']) {
          if (all || what === drone) {
            this.grantDroneItem(p, drone);
            given.push(drone);
          }
        }
        if (!given.length) fail('Uso: dar <chaleco|escudo|curas|atlas|halcon|todo>');
        return `Recibido: ${given.join(', ')}.`;
      }
      case 'tp': {
        let x;
        let z;
        let yaw;
        const coords = args.length >= 2 && Number.isFinite(Number(args[0])) && Number.isFinite(Number(args[1]));
        const key = coords ? null : findTestFieldZone(arg(0));
        const zone = key ? TEST_FIELD_ZONES[key] : null;
        if (zone) {
          ({ x, z, yaw } = zone.arrive);
        } else if (coords) {
          x = clampWorld(Number(args[0]));
          z = clampWorld(Number(args[1]));
        } else {
          fail(`Uso: tp <x> <z> o tp <piso> (${Object.keys(TEST_FIELD_ZONES).join(', ')}).`);
        }
        if (!p.alive) fail('Estás caído: espera a reaparecer.');
        this.testFieldPlace(p, x, z, yaw);
        if (zone) return key === 'entrada' ? `${zone.name}.` : `${floorLabel(key)} · ${zone.name}.`;
        return `Teletransportado a (${x.toFixed(0)}, ${z.toFixed(0)}).`;
      }
      case 'tormenta': {
        const w = arg(0);
        if (w !== 'on' && w !== 'off') fail('Uso: tormenta on|off');
        this.testFieldStorm = w === 'on';
        this.storm = this.createInitialStorm(createRNG(Math.floor(this.random() * 1e9)));
        this.stormDamageAccum = 0;
        return this.testFieldStorm ? 'Tormenta en marcha: se cierra por fases como en una partida.' : 'Tormenta apagada.';
      }
      case 'quitar':
        return this.clearTestField(arg(0) || 'todo');
      case 'reiniciar':
        this.startTestField();
        return 'Campo de pruebas rehecho.';
      default:
        fail(`Comando desconocido: «${cmd}».`);
    }
    return '';
  },

  /** Retira lo que se hizo aparecer: vehículos, bots, fauna, botín o explosivos (o todo). */
  clearTestField(what) {
    const all = what === 'todo';
    const done = [];
    const cleared = {};
    if (all || what === 'vehiculos') {
      for (const veh of this.vehicles.values()) {
        for (const id of veh.occupants) {
          const occ = id ? this.players.get(id) : null;
          if (occ) this.exitVehicle(occ, { forced: true });
        }
      }
      cleared.vehicles = [...this.vehicles.keys()];
      this.vehicles.clear();
      done.push('vehículos');
    }
    if (all || what === 'bots') {
      for (const [id, b] of this.players.entries()) if (b.isBot && !b.isDummy) this.players.delete(id);
      done.push('bots');
    }
    if (all || what === 'fauna') {
      this.wildlife.clear();
      done.push('fauna');
    }
    if (all || what === 'botin') {
      cleared.loot = [...this.loot.keys()];
      this.loot.clear();
      done.push('botín');
    }
    if (all || what === 'explosivos') {
      this.resetExplosives();
      done.push('explosivos');
    }
    if (!done.length) fail('Uso: quitar <vehiculos|bots|fauna|botin|explosivos|todo>');
    if (cleared.vehicles || cleared.loot) this.io.emit(S2C.TEST_FIELD_CLEARED, cleared);
    return `Retirado: ${done.join(', ')}.`;
  }
};

/** Error esperado de un comando (uso incorrecto): se responde tal cual. */
export class TestFieldError extends Error {}

function fail(msg) {
  throw new TestFieldError(msg);
}
