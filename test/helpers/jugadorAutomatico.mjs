// test/helpers/jugadorAutomatico.mjs
// Un jugador que juega solo contra un servidor de verdad (test/rustServidorPartidas.test.js y tools/rust/medirServidor.mjs):
// decide con lo que ve un navegador, sus mensajes. Busca al enemigo más cercano, le dispara, recoge, recarga, se cura y
// lanza lo que tenga; en el Valle salta del avión y se sube a lo que encuentre. No sabe dónde hay paredes: si se tranca,
// salta o da un rodeo.
import { WorldTickDecoder } from '../../shared/snapshotCodec.js';
import { EXPLOSIVES, PLAYER_INPUT_BUTTONS as B, PLAYER_STATE } from '../../shared/config.js';
import { C2S, S2C } from '../../shared/protocol.js';
import { createRNG } from '../../shared/math.js';
import { HALCON_WEAPON_IDS } from '../../shared/drones.js';

const TICK_MS = 50;
const STEPS_PER_TICK = 3;
const THROWABLES = Object.keys(EXPLOSIVES).filter((type) => EXPLOSIVES[type].maxCarry);
const GAITS = [B.SPRINT, B.SPRINT, B.SPRINT, 0, B.CROUCH, B.ADS, B.COVER, B.PRONE, B.SPRINT | B.SLIDE];

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const nearest = (p, list) => list.reduce((best, it) => (!best || flat(p, it) < flat(p, best) ? it : best), null);

export class AutoPlayer {
  /**
   * @param {any} socket
   * @param {number} seed azar de este jugador
   */
  constructor(socket, seed) {
    this.rng = createRNG(seed);
    this.id = null;
    this.token = null;
    this.seq = 0;
    this.loot = new Map();
    /** Ticks recibidos y sus bytes binarios. */
    this.ticks = 0;
    this.use(socket);
    this.timer = setInterval(() => this.play(), TICK_MS);
  }

  /** Con qué conexión juega: la primera o, tras un corte, la nueva. */
  use(socket) {
    this.socket = socket;
    this.decoder = new WorldTickDecoder();
    this.world = null;
    socket.on(S2C.LOBBY_JOINED, (d) => {
      this.id = d.selfId;
      this.token = d.resumeToken ?? this.token;
    });
    const start = (d) => {
      this.decoder.seedPlayers(d.players);
      this.loot = new Map(d.loot.map((l) => [l.id, l]));
      socket.emit(C2S.MAP_READY);
    };
    socket.on(S2C.GAME_STARTED, start);
    socket.on(S2C.RESUMED, start);
    socket.on(S2C.SELF_STATE, (d) => this.decoder.setSelf(this.id, d));
    socket.on(S2C.LOOT_SPAWNED, (d) => {
      for (const l of d.items) this.loot.set(l.id, l);
    });
    socket.on(S2C.DRONE_ITEMS, (d) => {
      this.drones = d;
    });
    socket.on(S2C.LOOT_PICKED, (d) => this.loot.delete(d.lootId));
    socket.on(S2C.WORLD_TICK, (raw) => {
      this.ticks++;
      this.world = this.decoder.decode(raw);
      if (this.decoder.needsKeyframe) socket.emit(C2S.WORLD_RESYNC);
    });
  }

  get me() {
    return this.world?.players[this.id];
  }

  pick(list) {
    return list[Math.floor(this.rng() * list.length)];
  }

  /** Un turno: lo que haría una persona en 50 ms. */
  play() {
    const { me, rng, socket } = this;
    if (!me?.alive || !socket.connected) return;
    if (this.rescue(me)) return;
    if (me.state === PLAYER_STATE.PLANE) {
      if (rng() < 0.02) socket.emit(C2S.PLAYER_JUMP);
      return;
    }
    this.seq = Math.max(this.seq, me.lastSeq ?? 0);
    const foes = Object.entries(this.world.players).filter(([id, o]) => o.alive && id !== this.id && (!me.team || o.team !== me.team)).map(([, o]) => o);
    const foe = nearest(me, foes);
    if (rng() < 0.05) this.goLoot = rng() < 0.4;
    if (foe) this.flyHalcon(foe);
    if (foe && rng() < 0.4 && flat(foe, me) < 70) this.shoot(me, foe);
    this.useHands(me);
    this.ride(me);
    this.walk(me, this.goLoot ? nearest(me, [...this.loot.values()]) : foe);
  }

  /** En Equipos: levanta al compañero caído que tenga cerca, quieto y con la E. */
  rescue(me) {
    const mate = me.team && !me.downed && nearest(me, Object.values(this.world.players).filter((o) => o.downed && o.team === me.team));
    if (!mate || flat(mate, me) > 12) return false;
    if (flat(mate, me) > 1.4) this.walk(me, mate);
    else if (!me.reviving) this.socket.emit(C2S.TEAM_REVIVE, { targetId: mate.id, active: true });
    return true;
  }

  shoot(me, foe) {
    const { rng } = this;
    const origin = { x: me.x, y: me.y + (me.isCrouching ? 1.02 : 1.64), z: me.z };
    const aim = { x: foe.x + (rng() - 0.5) * 0.5, y: foe.y + rng() * 1.7, z: foe.z + (rng() - 0.5) * 0.5 };
    const dir = { x: aim.x - origin.x, y: aim.y - origin.y, z: aim.z - origin.z };
    this.socket.emit(C2S.PLAYER_SHOOT, { origin, dir, viewTime: this.world.t - 100, ads: rng() < 0.5, cookMs: rng() * 1500 });
  }

  /** Con un Halcón: lo lanza, y manejándolo dispara al enemigo; de a ratos sale de su cámara para pelear a pie. */
  flyHalcon(foe) {
    const { rng, socket, drones } = this;
    const id = drones?.active.halcon;
    if (drones?.items.halcon || (id && rng() < 0.03)) return socket.emit(C2S.DRONE_USE, { type: 'halcon' });
    const drone = id && drones.control === id && this.world.drones?.find((d) => d.id === id);
    if (!drone) return;
    const dir = { x: foe.x - drone.x, y: foe.y - drone.y, z: foe.z - drone.z };
    socket.emit(C2S.DRONE_INPUT, { mx: 0, mz: 0, up: 0, yaw: Math.atan2(dir.x, dir.z), pitch: -0.8 });
    if (rng() < 0.1) socket.emit(C2S.DRONE_FIRE, { weapon: this.pick(HALCON_WEAPON_IDS), dir });
  }

  useHands(me) {
    const { rng, socket } = this;
    const guns = me.unlockedWeapons ?? [];
    if (rng() < 0.03 && guns.length) {
      socket.emit(C2S.PLAYER_SWITCH_WEAPON, { weapon: this.pick(guns) });
      socket.emit(C2S.PLAYER_SELECT_THROWABLE, { type: this.pick(THROWABLES) });
    }
    if (me.mag === 0 && rng() < 0.2) socket.emit(C2S.PLAYER_RELOAD);
    if (me.hp < me.maxHp && rng() < 0.02) socket.emit(C2S.PLAYER_HEAL, { itemType: this.pick(['bandage', 'medkit']) });
    if (rng() < 0.01) socket.emit(C2S.PLAYER_DETONATE);
    const near = [...this.loot.values()].filter((l) => flat(l, me) < 3);
    if (near.length && rng() < 0.3) {
      const { id, type } = this.pick(near);
      if (type === 'crate') socket.emit(C2S.CRATE_TAKE, { lootId: id, index: 'all' });
      socket.emit(C2S.PLAYER_PICKUP, { lootId: id });
      if (rng() < 0.2) this.loot.delete(id); // si no se puede, no se queda ahí
    }
  }

  /** Se sube al vehículo que tenga al lado y se baja al rato; conducir es caminar con otro mando. */
  ride(me) {
    const { rng, socket } = this;
    if (me.state === PLAYER_STATE.VEHICLE) {
      if (rng() < 0.003) socket.emit(C2S.VEHICLE_EXIT);
      return;
    }
    const near = nearest(me, Object.values(this.world.vehicles ?? {}));
    if (near && flat(near, me) < 3 && rng() < 0.2) socket.emit(C2S.VEHICLE_ENTER, { vehicleId: near.id });
  }

  walk(me, goal) {
    const { rng } = this;
    this.stuck = this.last && flat(me, this.last) < 0.05 ? (this.stuck ?? 0) + 1 : 0;
    this.last = { x: me.x, z: me.z };
    if (this.stuck > 12) {
      this.detour = 10 + Math.floor(rng() * 25);
      this.yaw = rng() * 2 * Math.PI;
      this.stuck = 0;
    }
    if (this.detour > 0) this.detour--;
    else if (goal) this.yaw = Math.atan2(goal.x - me.x, goal.z - me.z);
    if (rng() < 0.04) this.gait = this.pick(GAITS);
    const yaw = this.yaw ?? 0;
    const buttons = (this.gait ?? B.SPRINT) | (this.stuck % 4 === 3 ? B.JUMP : 0);
    const step = () => ({ seq: ++this.seq, moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, pitch: 0, buttons });
    this.socket.emit(C2S.PLAYER_INPUT, { yaw, pitch: 0, steps: Array.from({ length: STEPS_PER_TICK }, step) });
  }

  stop() {
    clearInterval(this.timer);
  }
}

/**
 * Empieza una partida quien entró primero, y espera a que les llegue a todos.
 * @param {any[]} sockets
 * @param {{ mapId: string, mode?: 'resurgence' | 'royale' | 'teams' | 'gunGame' | 'practice' | 'testField', config?: Record<string, any> }} opts
 *   config: la del modo; en Battle Royale va en `start_game` (`botCount`, `botDifficulty`)
 */
export async function startMode([host, ...rest], { mapId, mode = 'resurgence', config = {} }) {
  const started = Promise.all([host, ...rest].map((s) => new Promise((resolve) => s.once(S2C.GAME_STARTED, resolve))));
  if (mode === 'resurgence') host.emit(C2S.SET_RESURGENCE_CONFIG, { config: { teamSize: 4, durationSec: 300, weapons: 'all', fillBots: true, ...config, mapId } });
  if (mode === 'gunGame') host.emit(C2S.SET_GUN_GAME_CONFIG, { config: { players: 8, durationSec: 300, fillBots: true, ...config, mapId } });
  if (mode === 'teams') host.emit(C2S.SET_TEAM_CONFIG, { config: { preset: '4v4', weapons: 'all', fillBots: true, planeDrop: false, ...config } });
  host.emit(C2S.START_GAME, mode === 'royale' ? { ...config, mapId } : { mapId, [mode]: true });
  await started;
}

/**
 * Entran `sockets.length` personas, en dos bandos si el modo los tiene, y empieza la partida (`startMode`).
 * @param {any[]} sockets
 * @param {{ mapId: string, config?: Record<string, any>, royale?: Record<string, any>, mode?: 'teams' | 'gunGame' | 'practice' | 'testField' }} opts
 *   config: la del modo; royale: con ella se juega Battle Royale; sin `royale` ni `mode`, Resurgimiento
 * @returns {Promise<AutoPlayer[]>}
 */
export async function startAutoMatch(sockets, { mapId, config, royale, mode = royale ? 'royale' : 'resurgence' }) {
  const players = sockets.map((s, i) => new AutoPlayer(s, 100 + i));
  for (const [i, s] of sockets.entries()) {
    const joined = new Promise((resolve) => s.once(S2C.LOBBY_JOINED, resolve));
    s.emit(C2S.JOIN_LOBBY, { name: `h${i + 1}` });
    await joined;
    if (mode !== 'royale') s.emit(C2S.SET_TEAM, { team: i % 2 ? 'B' : 'A' });
  }
  await startMode(sockets, { mapId, mode, config: royale ?? config });
  return players;
}
