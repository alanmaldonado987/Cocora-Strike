// server/room/drones.js
// Drones del evento de Navidad (shared/drones.js): Atlas X1 (reconocimiento, se estrella contra casas y personajes) y
// Halcón MQ-X (órbita con láser, misiles y bombas). Inventario de drones de cada jugador, despliegue, control remoto,
// vuelo, choques, daño, derribo y bono por baja.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { PLAYER_STATE, raycastVoxels, EXPLOSIVES } from '../../shared/mapData.js';
import { WORLD_HALF } from '../../shared/config.js';
import { S2C, quantize } from '../../shared/protocol.js';
import { claymoreDamageFactor } from '../../shared/placedExplosives.js';
import { bodyXZ } from '../../shared/revive.js';
import { isAlly } from '../../shared/teamMode.js';

const _body = { x: 0, z: 0 };
import {
  DRONE_TYPES,
  DRONE_KILL_BONUS_TEST,
  HALCON_WEAPONS,
  HALCON_GUN,
  halconAmmo,
  stepAtlasFlight,
  droneSphereHit,
  halconOrbitPose,
  skipScenarioBounds
} from '../../shared/drones.js';

/** El Atlas sigue el último mando hasta este tiempo sin mensajes nuevos (ms); luego se queda flotando. */
const INPUT_STALE_MS = 400;
/** Choque contra un personaje: distancia horizontal al eje del cuerpo (m) y alto del cuerpo (m). */
const PLAYER_HIT_RADIUS = 0.75;
const PLAYER_HIT_HEIGHT = 1.9;

const _pose = { x: 0, y: 0, z: 0, yaw: 0 };
/** Cámara de la torreta del Halcón: esto por debajo del centro del modelo (igual que el cliente, droneControl.js). */
const HALCON_CAMERA_DROP = 1.6;
const _aimPt = { x: 0, y: 0, z: 0 };
/**
 * Ráfaga del Halcón (clic o F con un punto fijado): hasta SALVO_COUNT impactos en línea recta desde el punto fijado, en la dirección que
 * marca la mira, a SALVO_GAP_M uno del otro y lanzados cada SALVO_STAGGER_MS (caen uno tras otro, «caminando»).
 */
export const HALCON_SALVO = Object.freeze({ count: 3, gapM: 10, staggerMs: 350 });
/** Fijado a un blanco (como el Javelin): a menos de esto (m, en el suelo) del punto del láser se engancha a él. */
export const HALCON_LOCK_RADIUS = Object.freeze({ player: 6, vehicle: 8, drone: 14 });

export const dronesMethods = {
  resetDrones() {
    this.drones = new Map();
    this.nextDroneId = 1;
    for (const p of this.players.values()) {
      p.droneItems = { atlas: 0, halcon: 0 };
      p.droneControl = null;
    }
  },

  /** Inventario de drones del jugador (para su panel y las teclas J / K). */
  sendDroneItems(p, message = null) {
    if (!p || p.isBot) return;
    const active = {};
    for (const d of this.drones?.values() || []) if (d.owner === p.id) active[d.type] = d.id;
    this.io.to(p.id).emit(S2C.DRONE_ITEMS, { items: { ...p.droneItems }, active, control: p.droneControl, message });
  },

  /** Da un dron al jugador (uno de cada tipo guardado). Devuelve false si ya lo tenía. */
  grantDroneItem(p, type, message = null) {
    if (!p || p.isBot || !DRONE_TYPES[type] || !this.dronesAllowed()) return false;
    p.droneItems ??= { atlas: 0, halcon: 0 };
    if (p.droneItems[type] >= 1) return false;
    p.droneItems[type] = 1;
    this.sendDroneItems(p, message);
    return true;
  },

  /**
   * Los drones se usan en todos los modos (Battle Royale, Práctica, Equipos y Resurgimiento) y en todos los mapas: desde
   * el 22 de diciembre de 2026 el Halcón atraviesa el techo invisible de los escenarios pequeños y los mapas sin árbol
   * de Navidad reparten sus regalos con drones (server/room/loot.js spawnDroneGifts). En la Carrera de armas (a pie,
   * con el arma que toca) no hay drones ni su bono.
   */
  dronesAllowed() {
    return this.teamMatch?.kind !== 'gungame';
  },

  /** Bono por baja (modo TEST: cada baja da el Halcón si no tiene uno guardado ni en el aire). */
  onDroneKillBonus(killer) {
    if (!DRONE_KILL_BONUS_TEST || !killer || killer.isBot || !this.dronesAllowed()) return;
    if (this.activeDroneOf(killer, 'halcon')) return;
    this.grantDroneItem(killer, 'halcon', 'BONO (modo TEST): ¡Halcón MQ-X desbloqueado! Estás listo para ver su potencia · pulsa K para activarlo');
  },

  activeDroneOf(p, type) {
    for (const d of this.drones?.values() || []) if (d.owner === p.id && d.type === type) return d;
    return null;
  },

  /** Práctica: consola «dron atlas|halcon» → el dron guardado, listo para J / K (solo en partidas de práctica). */
  handleDevGrantDrone(socketId, type) {
    if (!this.practice || !DRONE_TYPES[type]) return false;
    const p = this.players.get(socketId);
    if (!p || p.isBot || !p.alive) return false;
    const key = type === 'atlas' ? 'J' : 'K';
    if (!this.grantDroneItem(p, type, `${DRONE_TYPES[type].name} listo · pulsa ${key} para activarlo`)) {
      this.sendDroneItems(p, `Ya tienes un ${DRONE_TYPES[type].name} guardado · pulsa ${key}`);
      return false;
    }
    return true;
  },

  /** J (Atlas) / K (Halcón): sin dron en el aire lo despliega (si lo tiene); con él en el aire, entra o sale de su cámara. */
  handleDroneUse(socketId, type) {
    const p = this.players.get(socketId);
    if (!p || !p.alive || !DRONE_TYPES[type] || !this.drones || !this.dronesAllowed()) return;
    const active = this.activeDroneOf(p, type);
    if (active) {
      p.droneControl = p.droneControl === active.id ? null : active.id;
      this.sendDroneItems(p);
      return;
    }
    if (p.state !== PLAYER_STATE.GROUND || !(p.droneItems?.[type] >= 1)) return;
    p.droneItems[type] = 0;
    const d = type === 'atlas' ? this.spawnAtlas(p) : this.spawnHalcon(p);
    p.droneControl = d.id;
    if (p.emote || p.emotePending) this.stopEmote?.(p); // manejar el dron corta el baile (y el pedido)
    this.sendDroneItems(p, type === 'atlas'
      ? 'Atlas X1 en el aire · W/A/S/D, Espacio sube, C baja · choca contra casas o enemigos para explotarlo · J vuelve a tu personaje'
      : 'Halcón MQ-X en órbita · el ratón mueve la mira por el suelo, clic derecho la fija, clic dispara, 1/2/3/4 cambia de arma (4: torreta, mantén el clic), Shift vista cenital · K vuelve a tu personaje');
  },

  spawnAtlas(p) {
    const yaw = Number(p.yaw) || 0;
    const id = `drone_${this.nextDroneId++}`;
    const d = {
      id,
      type: 'atlas',
      owner: p.id,
      x: p.x + Math.sin(yaw) * 1.2,
      y: p.y + 1.8,
      z: p.z + Math.cos(yaw) * 1.2,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw,
      pitch: -0.2,
      hp: DRONE_TYPES.atlas.hp,
      input: null,
      inputAt: 0
    };
    this.drones.set(id, d);
    return d;
  },

  spawnHalcon(p) {
    const spec = DRONE_TYPES.halcon;
    const yaw0 = Number(p.yaw) || 0;
    // La órbita gira alrededor de donde se activó, a `altitude` sobre lo más alto bajo el círculo
    let top = p.y;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      for (const r of [0, spec.orbitRadius * 0.5, spec.orbitRadius]) {
        top = Math.max(top, this.map.getTerrainHeightAt(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r));
      }
    }
    const id = `drone_${this.nextDroneId++}`;
    const ang = Math.random() * Math.PI * 2;
    const d = {
      id,
      type: 'halcon',
      owner: p.id,
      cx: p.x,
      cz: p.z,
      altY: top + spec.altitude,
      ang,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: -0.9,
      // Torreta: mira un punto del suelo (aimX, aimZ; aimY = su altura) que sigue sola mientras orbita. aimYaw y
      // aimPitch salen de ahí en cada tick (stepHalcon). lock: punto fijado con el clic derecho ({ x, y, z } o null)
      aimX: p.x + Math.sin(yaw0) * 25,
      aimZ: p.z + Math.cos(yaw0) * 25,
      aimY: p.y,
      lock: null,
      aimYaw: 0,
      aimPitch: -0.9,
      hp: spec.hp,
      ammo: halconAmmo(),
      fired: [],
      nextShotAt: 0,
      /** Ráfaga en curso ({ weapon, targets, index, nextAt }) o null. */
      salvo: null,
      /** Torreta .50: disparador apretado (lo manda el mando), cuándo llegó y cuándo toca la siguiente bala. */
      trigger: false,
      triggerAt: 0,
      nextGunAt: 0,
      leavingAt: 0
    };
    halconOrbitPose(d.cx, d.cz, d.altY, d.ang, _pose);
    Object.assign(d, { x: _pose.x, y: _pose.y, z: _pose.z, yaw: _pose.yaw });
    this.updateHalconAim(d);
    this.drones.set(id, d);
    return d;
  },

  /**
   * Mando del Atlas (movimiento) o mira del Halcón: el punto del suelo (ax, az) y si está fijado (lock). La mira se
   * acota al alcance del láser desde el dron y al mapa. Con lock en true se fija el punto del láser una sola vez (se
   * queda quieto aunque la mira siga moviéndose); con lock en false se suelta.
   */
  handleDroneInput(socketId, data) {
    const p = this.players.get(socketId);
    const d = p?.droneControl ? this.drones?.get(p.droneControl) : null;
    if (!d || d.owner !== p.id) return;
    if (d.type === 'atlas') {
      d.input = { mx: data.mx, mz: data.mz, up: data.up, yaw: data.yaw, pitch: data.pitch };
      d.inputAt = Date.now();
      return;
    }
    if (Number.isFinite(data.ax) && Number.isFinite(data.az)) {
      const half = (this.map.worldHalf ?? WORLD_HALF) - 1;
      let ax = Math.max(-half, Math.min(half, data.ax));
      let az = Math.max(-half, Math.min(half, data.az));
      const range = DRONE_TYPES.halcon.laserRange;
      const dx = ax - d.x;
      const dz = az - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range) {
        ax = d.x + (dx / dist) * range;
        az = d.z + (dz / dist) * range;
      }
      d.aimX = ax;
      d.aimZ = az;
    }
    d.trigger = Boolean(data.trigger);
    d.triggerAt = Date.now();
    if (data.lock && !d.lock) d.lock = this.halconLockTarget(d, p, this.halconLaserPoint(d));
    else if (!data.lock && d.lock) d.lock = null;
    this.updateHalconAim(d);
  },

  /**
   * Punto fijado: si junto al punto del láser hay un enemigo (a pie o en un vehículo) o un dron ajeno, el fijado se
   * engancha a él (lockId) y lo sigue, y el misil lo persigue como el Javelin (steerGuided en explosives.js). Si no,
   * un punto fijo del suelo.
   */
  halconLockTarget(d, owner, pt) {
    let best = null;
    let bestD = Infinity;
    const consider = (id, x, y, z, radius, name) => {
      const dist = Math.hypot(x - pt.x, z - pt.z);
      if (dist < radius && dist < bestD) {
        best = { x, y, z, lockId: id, name };
        bestD = dist;
      }
    };
    for (const t of this.players.values()) {
      if (t.id === owner.id || !t.alive || t.spectating || t.state === PLAYER_STATE.PLANE || isAlly(owner, t)) continue;
      if (t.state === PLAYER_STATE.VEHICLE) continue; // (va en el vehículo: se fija el vehículo)
      consider(t.id, t.x, t.y + 0.9, t.z, HALCON_LOCK_RADIUS.player, t.name);
    }
    for (const v of this.vehicles?.values() || []) {
      if (v.destroyedAt || v.id === owner.vehicleId) continue;
      // Solo con alguien dentro: un carro parqueado junto al punto no roba el fijado
      const rider = (v.occupants || []).find(Boolean);
      const who = rider ? this.players.get(rider) : null;
      if (!who || isAlly(owner, who)) continue;
      consider(v.id, v.x, v.y + 1.2, v.z, HALCON_LOCK_RADIUS.vehicle, who.name || null);
    }
    for (const o of this.drones?.values() || []) {
      if (o.owner === owner.id || o.id === d.id) continue;
      const who = this.players.get(o.owner);
      if (who && isAlly(owner, who)) continue;
      consider(o.id, o.x, o.y, o.z, HALCON_LOCK_RADIUS.drone, DRONE_TYPES[o.type]?.name || null);
    }
    return best || { x: pt.x, y: pt.y, z: pt.z, lockId: null, name: null };
  },

  /** El punto fijado sigue a su blanco; si el blanco ya no está, se queda donde lo vio por última vez. */
  followHalconLock(d) {
    const l = d.lock;
    if (!l?.lockId) return;
    const t = this.players.get(l.lockId);
    if (t) {
      if (!t.alive || t.spectating) {
        l.lockId = null;
        return;
      }
      if (t.state === PLAYER_STATE.VEHICLE && t.vehicleId && this.vehicles?.has(t.vehicleId)) {
        // Se subió a un vehículo: ahora se sigue el vehículo
        const v = this.vehicles.get(t.vehicleId);
        Object.assign(l, { lockId: v.id, x: v.x, y: v.y + 1.2, z: v.z });
        return;
      }
      Object.assign(l, { x: t.x, y: t.y + 0.9, z: t.z });
      return;
    }
    const v = this.vehicles?.get(l.lockId);
    if (v) {
      if (v.destroyedAt) l.lockId = null;
      else Object.assign(l, { x: v.x, y: v.y + 1.2, z: v.z });
      return;
    }
    const o = this.drones?.get(l.lockId);
    if (o) Object.assign(l, { x: o.x, y: o.y, z: o.z });
    else l.lockId = null;
  },

  /** Altura del suelo (o del piso más alto) bajo la mira del Halcón. */
  halconGroundY(x, z) {
    return this.map.getTopSolidY ? this.map.getTopSolidY(x, z) : this.map.getGroundHeightAt(x, z);
  },

  /**
   * Donde pega el láser del Halcón: desde la cámara de la torreta hacia la mira en el suelo; si algo se cruza (un
   * techo, una pared), ahí. Pasa el techo invisible de los escenarios pequeños (antes lo marcaba y el misil estallaba ahí).
   */
  halconLaserPoint(d, ax = d.aimX, az = d.aimZ) {
    const origin = { x: d.x, y: d.y - HALCON_CAMERA_DROP, z: d.z };
    const ty = this.halconGroundY(ax, az);
    const dx = ax - origin.x;
    const dy = Math.min(-0.5, ty - origin.y); // siempre hacia abajo: el láser marca el suelo, no el cielo
    const dz = az - origin.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const n = { x: dx / len, y: dy / len, z: dz / len };
    const range = Math.min(DRONE_TYPES.halcon.laserRange, len + 2);
    const hit = raycastVoxels(this.map, origin, n, range, skipScenarioBounds);
    return hit.hit ? { x: hit.point.x, y: hit.point.y, z: hit.point.z } : { x: ax, y: ty, z: az };
  },

  /** Ángulos de la torreta hacia el punto fijado o, sin él, hacia la mira en el suelo (van en la instantánea). */
  updateHalconAim(d) {
    this.followHalconLock(d);
    const t = d.lock || _aimPt;
    if (!d.lock) {
      _aimPt.x = d.aimX;
      _aimPt.z = d.aimZ;
      _aimPt.y = this.halconGroundY(d.aimX, d.aimZ);
    }
    d.aimY = t.y;
    const dx = t.x - d.x;
    const dz = t.z - d.z;
    d.aimYaw = Math.atan2(dx, dz);
    d.aimPitch = Math.max(-1.55, Math.min(0.2, Math.atan2(t.y - (d.y - HALCON_CAMERA_DROP), Math.hypot(dx, dz))));
  },

  /**
   * Halcón: dispara el arma elegida al punto fijado o, sin él, a donde marca el láser ahora. Con `salvo` y un
   * punto fijado, una ráfaga: hasta HALCON_SALVO.count impactos en línea recta desde el punto fijado en la dirección
   * (dx, dz) que marca la mira, uno tras otro (stepSalvo). Sin punto fijado no hay ráfaga.
   */
  handleDroneFire(socketId, data) {
    const p = this.players.get(socketId);
    const d = p?.droneControl ? this.drones?.get(p.droneControl) : null;
    if (!d || d.type !== 'halcon' || d.owner !== p.id || d.leavingAt) return;
    const w = HALCON_WEAPONS[data.weapon];
    const now = Date.now();
    // (la torreta no se dispara por aquí: va con el disparador del mando, stepHalconGun)
    if (!w || w.gun || !(d.ammo[data.weapon] > 0) || now < d.nextShotAt || d.salvo) return;
    if (!data.salvo) {
      this.launchHalconWeapon(d, p, data.weapon, d.lock || this.halconLaserPoint(d), now);
      return;
    }
    if (!d.lock) return;
    // Dirección en el suelo: la que manda el cliente (del punto fijado hacia la mira) o, si no vale, la del dron al punto
    let dx = Number(data.dx) || 0;
    let dz = Number(data.dz) || 0;
    let len = Math.hypot(dx, dz);
    if (len < 1e-3) {
      dx = d.lock.x - d.x;
      dz = d.lock.z - d.z;
      len = Math.hypot(dx, dz) || 1;
    }
    dx /= len;
    dz /= len;
    const n = Math.min(HALCON_SALVO.count, d.ammo[data.weapon]);
    const targets = [];
    for (let k = 0; k < n; k++) {
      const tx = d.lock.x + dx * HALCON_SALVO.gapM * k;
      const tz = d.lock.z + dz * HALCON_SALVO.gapM * k;
      targets.push(k === 0 ? { ...d.lock } : this.halconLaserPoint(d, tx, tz));
    }
    d.salvo = { weapon: data.weapon, targets, index: 0, nextAt: now };
    this.stepSalvo(d, p, now);
  },

  /** Lanza los impactos de la ráfaga que ya toquen (uno cada HALCON_SALVO.staggerMs); al acabar, la quita. */
  stepSalvo(d, p, now) {
    const s = d.salvo;
    if (!s) return;
    while (d.salvo && now >= s.nextAt) {
      if (s.index >= s.targets.length || !(d.ammo[s.weapon] > 0) || d.leavingAt) {
        d.salvo = null;
        break;
      }
      this.launchHalconWeapon(d, p, s.weapon, s.targets[s.index], now);
      s.index += 1;
      s.nextAt = now + HALCON_SALVO.staggerMs;
      if (s.index >= s.targets.length) d.salvo = null;
    }
  },

  /** Suelta un misil o una bomba del Halcón hacia `aim` (gasta munición, esconde la pieza del modelo y avisa). */
  launchHalconWeapon(d, p, weaponId, aim, now) {
    const w = HALCON_WEAPONS[weaponId];
    const origin = { x: d.x, y: d.y - 1.2, z: d.z };
    const part = w.parts[w.count - d.ammo[weaponId]];
    d.ammo[weaponId] -= 1;
    if (part) d.fired.push(part);
    d.nextShotAt = now + w.cooldownMs;
    // Sale de debajo del ala (las bombas caen primero; el misil sale disparado hacia el punto)
    const cfg = EXPLOSIVES[w.projectile];
    const s = weaponId === 'missile' ? cfg.speed * 0.6 : 12;
    const fx = Math.sin(d.yaw);
    const fz = Math.cos(d.yaw);
    const pr = this.spawnProjectile(w.projectile, p, origin.x, origin.y, origin.z, fx * s, weaponId === 'missile' ? -4 : -10, fz * s, now, 0);
    // throughBounds: en vuelo tampoco choca con el techo ni las paredes invisibles (server/room/explosives.js).
    // lockId: fijado a un enemigo, un vehículo o un dron, el misil lo persigue (steerGuided)
    Object.assign(pr, { guided: true, guideStage: 'dive', tx: aim.x, ty: aim.y, tz: aim.z, startX: origin.x, startZ: origin.z, apexY: origin.y, throughBounds: true, lockId: aim.lockId || null });
    this.io.emit(S2C.DRONE_FIRED, { droneId: d.id, weapon: weaponId, x: quantize(aim.x, 1), y: quantize(aim.y, 1), z: quantize(aim.z, 1) });
    this.retireEmptyHalcon(d, p, now);
  },

  /** Sin misiles, bombas ni balas: se despide. */
  retireEmptyHalcon(d, p, now) {
    if (d.leavingAt || d.ammo.missile + d.ammo.gbu + d.ammo.bt500 + d.ammo.gun > 0) return;
    d.leavingAt = now + DRONE_TYPES.halcon.leaveSec * 1000;
    d.salvo = null;
    this.sendDroneItems(p, 'El Halcón gastó todas sus armas y se retira');
  },

  /**
   * Torreta .50: con el disparador apretado y su cámara puesta, una bala cada HALCON_GUN.fireRateMs hacia el punto
   * fijado o la mira. La cadencia se acumula: el tick llega con vaivén y contando desde la última bala se perdería.
   */
  stepHalconGun(d, p, now) {
    if (!d.trigger || p.droneControl !== d.id || now - d.triggerAt > INPUT_STALE_MS || !(d.ammo.gun > 0)) return;
    if (now - d.nextGunAt > HALCON_GUN.fireRateMs) d.nextGunAt = now;
    while (now >= d.nextGunAt && d.ammo.gun > 0) {
      this.fireHalconRound(d, p, now);
      d.nextGunAt += HALCON_GUN.fireRateMs;
    }
    this.retireEmptyHalcon(d, p, now);
  },

  /** Una bala de la torreta (con vuelo y dispersión): sale de la cámara y la ven todos (SHOT_FIRED con droneId). */
  fireHalconRound(d, p, now) {
    const origin = { x: d.x, y: d.y - HALCON_CAMERA_DROP, z: d.z };
    const aim = d.lock || this.halconLaserPoint(d);
    let x = aim.x - origin.x;
    let y = aim.y - origin.y;
    let z = aim.z - origin.z;
    const len = Math.hypot(x, y, z) || 1;
    // Dispersión: un punto al azar de un disco perpendicular al tiro (mira desde arriba, así que nunca es vertical del todo)
    const h = Math.hypot(x, z) || 1;
    const r = Math.sqrt(Math.random()) * HALCON_GUN.spread;
    const a = Math.random() * Math.PI * 2;
    const u = Math.cos(a) * r;
    const v = Math.sin(a) * r;
    const rx = -z / h;
    const rz = x / h;
    x /= len;
    y /= len;
    z /= len;
    const dir = { x: x + rx * u - rz * y * v, y: y + (rz * x - rx * z) * v, z: z + rz * u + rx * y * v };
    const n = Math.hypot(dir.x, dir.y, dir.z) || 1;
    dir.x /= n;
    dir.y /= n;
    dir.z /= n;
    d.ammo.gun -= 1;
    const end = this.fireBullet(p, HALCON_GUN.id, HALCON_GUN, 1, origin, dir, null, now);
    this.io.emit(S2C.SHOT_FIRED, {
      shooterId: p.id,
      droneId: d.id,
      weapon: HALCON_GUN.id,
      origin,
      endPoint: { x: end.x, y: end.y, z: end.z },
      extraEnds: [],
      hitPlayer: end.entity
    });
    this.flushBulletHits(now);
  },

  updateDrones(dt, now) {
    if (!this.drones) return;
    for (const d of [...this.drones.values()]) {
      const owner = this.players.get(d.owner);
      if (!owner || !owner.alive || owner.downed) {
        this.destroyDrone(d, null, 'owner');
        continue;
      }
      if (d.type === 'atlas') this.stepAtlas(d, owner, dt, now);
      else this.stepHalcon(d, owner, dt);
    }
    // (los drones viajan en el world_tick, en binario: shared/snapshotCodec.js DRONE_HOT_FIELDS)
  },

  stepAtlas(d, owner, dt, now) {
    const spec = DRONE_TYPES.atlas;
    const controlled = owner.droneControl === d.id && Date.now() - d.inputAt < INPUT_STALE_MS;
    const px = d.x;
    const py = d.y;
    const pz = d.z;
    stepAtlasFlight(d, controlled ? d.input : null, dt);
    // Alcance y techo: no se aleja más de maxRange de quien lo maneja ni sube más de maxAltitude
    const dx = d.x - owner.x;
    const dz = d.z - owner.z;
    const dist = Math.hypot(dx, dz);
    if (dist > spec.maxRange) {
      d.x = owner.x + (dx / dist) * spec.maxRange;
      d.z = owner.z + (dz / dist) * spec.maxRange;
    }
    const ceiling = this.map.getTerrainHeightAt(d.x, d.z) + spec.maxAltitude;
    if (d.y > ceiling) {
      d.y = ceiling;
      d.vy = Math.min(0, d.vy);
    }
    const speed = Math.hypot(d.vx, d.vy, d.vz);
    // Contra un personaje (que no sea su dueño): lo golpea y explota
    for (const t of this.players.values()) {
      if (t.id === d.owner || !t.alive || t.state === PLAYER_STATE.PLANE || t.spectating) continue;
      // (el cuerpo, acercado si reanima desde lejos: shared/revive.js bodyXZ)
      bodyXZ(t, _body);
      if (Math.hypot(_body.x - d.x, _body.z - d.z) > PLAYER_HIT_RADIUS + spec.radius) continue;
      if (d.y < t.y - spec.radius || d.y > t.y + PLAYER_HIT_HEIGHT + spec.radius) continue;
      if (speed >= spec.crashSpeed * 0.6) {
        this.damagePlayer(t, spec.crashPlayerDamage, owner, 'drone', false, { x: d.x, y: d.y, z: d.z });
        this.crashDrone(d, owner, now);
        return;
      }
    }
    const hit = droneSphereHit(this.map, d.x, d.y, d.z, spec.radius);
    if (!hit) return;
    if (speed >= spec.crashSpeed) {
      // Choque fuerte: explota ahí (la onda rompe la casa contra la que se estrelló)
      this.crashDrone(d, owner, now);
      return;
    }
    // Choque suave: se queda donde estaba (contra el suelo, apoyado encima)
    if (hit.kind === 'terrain') {
      d.y = hit.ground + spec.radius;
      d.vy = Math.max(0, d.vy);
    } else {
      d.x = px;
      d.y = py;
      d.z = pz;
      d.vx = d.vy = d.vz = 0;
    }
  },

  /** El Atlas se estrella: explosión pequeña (daña casas, puertas, ventanas y personajes cercanos) y se pierde. */
  crashDrone(d, owner, now) {
    const blast = DRONE_TYPES.atlas.crashBlast;
    const cfg = { kind: 'frag', radius: blast.radius, damage: blast.damage };
    this.io.emit(S2C.EXPLOSION, { id: `drone_${d.id}`, type: 'drone', kind: 'frag', x: quantize(d.x, 2), y: quantize(d.y, 2), z: quantize(d.z, 2), r: blast.radius });
    this.applyBlast(d.x, d.y, d.z, cfg, owner, now);
    this.destroyDrone(d, null, 'crash');
  },

  stepHalcon(d, owner, dt) {
    const spec = DRONE_TYPES.halcon;
    if (d.leavingAt) {
      // Se va en línea recta y desaparece
      d.x += Math.sin(d.yaw) * spec.speed * 1.4 * dt;
      d.z += Math.cos(d.yaw) * spec.speed * 1.4 * dt;
      d.y += 4 * dt;
      if (Date.now() >= d.leavingAt) this.destroyDrone(d, null, 'left');
      return;
    }
    d.ang += (spec.speed / spec.orbitRadius) * dt;
    halconOrbitPose(d.cx, d.cz, d.altY, d.ang, _pose);
    // Velocidad (la usa el Javelin para adelantarse al blanco)
    d.vx = (_pose.x - d.x) / dt;
    d.vy = 0;
    d.vz = (_pose.z - d.z) / dt;
    d.x = _pose.x;
    d.y = _pose.y;
    d.z = _pose.z;
    d.yaw = _pose.yaw;
    // La torreta sigue el punto del suelo mientras el dron da la vuelta
    this.updateHalconAim(d);
    // Ráfaga en curso: el siguiente impacto cuando le toque
    if (d.salvo) this.stepSalvo(d, owner, Date.now());
    this.stepHalconGun(d, owner, Date.now());
  },

  /** Daño a un dron (balas o explosiones). */
  damageDrone(d, dmg, attackerId = null) {
    if (!this.drones?.has(d.id) || !(dmg > 0)) return;
    d.hp -= dmg;
    if (d.hp <= 0) this.destroyDrone(d, attackerId, 'shot');
  },

  /** Quita el dron del aire y se lo avisa a su dueño (`reason`: shot, crash, owner, left). */
  destroyDrone(d, attackerId, reason) {
    if (!this.drones?.delete(d.id)) return;
    const owner = this.players.get(d.owner);
    if (owner && owner.droneControl === d.id) owner.droneControl = null;
    this.io.emit(S2C.DRONE_DESTROYED, { droneId: d.id, type: d.type, reason, x: quantize(d.x, 2), y: quantize(d.y, 2), z: quantize(d.z, 2) });
    const name = DRONE_TYPES[d.type].name;
    const attacker = attackerId ? this.players.get(attackerId) : null;
    const msg =
      reason === 'shot'
        ? `${attacker ? `${attacker.name} derribó` : 'Derribaron'} tu ${name}`
        : reason === 'crash'
        ? `Tu ${name} se estrelló`
        : null;
    if (owner) this.sendDroneItems(owner, msg);
  },

  /**
   * Onda expansiva sobre los drones (applyBlast). yaw (Claymore): el mismo cono delante y rebufo cerca que a los
   * jugadores (claymoreDamageFactor); un dron detrás o a un lado, lejos, no recibe nada.
   */
  blastDrones(x, y, z, cfg, owner, yaw = null) {
    for (const d of [...(this.drones?.values() || [])]) {
      const dist = Math.max(0, Math.hypot(d.x - x, d.y - y, d.z - z) - DRONE_TYPES[d.type].radius);
      if (dist > cfg.radius) continue;
      const k = yaw === null ? 1 - 0.8 * (dist / cfg.radius) : claymoreDamageFactor(cfg, yaw, d.x - x, d.z - z, dist);
      if (k > 0) this.damageDrone(d, cfg.damage * k, owner ? owner.id : null);
    }
  },

  /** Rayo de bala contra los drones (esferas). Devuelve { drone, dist, point } o null. */
  rayHitsDrone(origin, dir, maxDist, shooterId) {
    let best = null;
    for (const d of this.drones?.values() || []) {
      if (d.owner === shooterId) continue;
      const r = DRONE_TYPES[d.type].radius;
      const ox = origin.x - d.x;
      const oy = origin.y - d.y;
      const oz = origin.z - d.z;
      const b = ox * dir.x + oy * dir.y + oz * dir.z;
      const c = ox * ox + oy * oy + oz * oz - r * r;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > maxDist || (best && t >= best.dist)) continue;
      best = { drone: d, dist: t, point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t } };
    }
    return best;
  },

  serializeDrones() {
    const out = [];
    for (const d of this.drones.values()) {
      const e = {
        id: d.id,
        type: d.type,
        owner: d.owner,
        x: quantize(d.x, 2),
        y: quantize(d.y, 2),
        z: quantize(d.z, 2),
        yaw: quantize(d.yaw, 3),
        pitch: quantize(d.type === 'halcon' ? d.aimPitch : d.pitch, 3),
        hp: Math.max(0, Math.round(d.hp)),
        maxHp: DRONE_TYPES[d.type].hp
      };
      if (d.type === 'halcon') {
        e.aimYaw = quantize(d.aimYaw, 3);
        e.aimY = quantize(d.aimY, 2);
        e.ammo = d.ammo;
        e.fired = d.fired;
        e.leaving = Boolean(d.leavingAt);
        // [x, y, z, nombre del blanco al que sigue o null]
        e.lock = d.lock ? [quantize(d.lock.x, 2), quantize(d.lock.y, 2), quantize(d.lock.z, 2), d.lock.lockId ? d.lock.name || '' : null] : null;
      }
      out.push(e);
    }
    return out;
  }
};
