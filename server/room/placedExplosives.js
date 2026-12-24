// server/room/placedExplosives.js
// Explosivos que se colocan (tarea 17), autoritativos en el servidor. Métodos mezclados en GameRoom.prototype (como
// explosives.js, que los llama desde throwExplosive / updateExplosives / detonate). Lógica pura en
// shared/placedExplosives.js (la usa también el cliente).
//   - Claymore: se planta en el suelo delante del jugador (plantSpot: sin agua, cuesta fuerte ni pared en medio; si no,
//     a sus pies) mirando hacia donde mira. Armada (armMs) tiende un sensor horizontal hacia delante (hasta la primera
//     pared o subida del suelo) y estalla cuando un enemigo lo cruza (cápsula barrida entre ticks): no el dueño ni sus
//     compañeros de equipo; los bots sí cuentan. Daño dirigido (cono delante y rebufo cerca: claymoreDamageFactor).
//   - C4: se pega donde se pone (a placeReach m del ojo: suelo, pared, vehículo) o donde choca al lanzarlo suave, plano
//     contra la superficie; pegado a un vehículo se mueve con él. Sin mecha: lo detona su dueño con el detonador
//     (handleDetonate, todas sus cargas con un retardo de radio). Muerto el dueño, sigue puesto ORPHAN_C4_MS (nadie más
//     lo detona) y se retira; si el dueño sale de la partida, se retira en el acto. El detonador solo funciona con el C4 en mano
//     (DETONATOR_MIN_EQUIP_MS tras sacarlo: subirlo y quitar el seguro). Los bots lo pulsan solos botFuseMs después
//     de lanzarlo (mismo camino y mismo aviso que los jugadores; muerto el bot, su carga queda huérfana).
//   - La ranura de lanzables no se cierra mientras el jugador tenga alguna carga, pegada o aún en vuelo
//     (remoteChargesOf): con el último C4 lanzado, el detonador sigue a mano.
//   - Límite de colocados por jugador (plantedLimit): al pasarse se retira el más viejo. Cadena: otra explosión cerca
//     los hace estallar (applyBlast adelanta su espoleta, como con los demás).
// Los clientes los reciben en la lista `placed` del world_tick (packPlaced; el códec solo la reenvía al cambiar).

import { EXPLOSIVES, PLAYER_STATE, THROWABLE_WEAPON_ID, hasLineOfSight, getWaterDepthAt } from '../../shared/mapData.js';
import { castGrenadeRay } from '../../shared/grenade.js';
import { worldToVehicleLocal, vehicleLocalToWorld, VEHICLE_TYPES } from '../../shared/vehicles.js';
import { isAlly } from '../../shared/teamMode.js';
import {
  plantSpot,
  sensorEnd,
  sensorCrossed,
  plantedLimit,
  packPlaced,
  ORPHAN_C4_MS,
  SENSOR_MAX_SLOPE,
  DETONATOR_MIN_EQUIP_MS,
  SENSOR_BODY_RADIUS,
  segSegDist2,
  DETONATOR_DELAY_MS,
  DETONATOR_STAGGER_MS
} from '../../shared/placedExplosives.js';
import { S2C } from '../../shared/protocol.js';
import { distanceToCell } from '../../shared/map/destructibleHouses.js';
import { rayHitsVehicle } from './vehicles.js';
import { dsin, dcos, datan2 } from '../../shared/detMath.js';
/** Un salto mayor que esto entre dos ticks es un teletransporte (aparecer, revivir): no barre el sensor. */
const SENSOR_SWEEP_MAX = 3;
/** Lo mismo para los vehículos (van más rápido: hasta ~120 km/h entre dos ticks). */
const SENSOR_SWEEP_MAX_VEH = 7;
/** El C4 queda separado de la superficie (m) lo justo para no hundirse en ella. */
const STICK_OFFSET = 0.03;
/** Una carga a menos de esto (m) de algo que cayó pudo estar apoyada en ello (el rayo de apoyo mide ~0,23 m). */
const SUPPORT_MARGIN = 0.6;

/** ¿(x, y, z) está a SUPPORT_MARGIN de alguna caja de `gone` ({ min, max } o caja de colisión { minX, maxX, ... })? */
function nearGone(gone, x, y, z) {
  for (const b of gone) {
    const d = b.min
      ? distanceToCell(b, x, y, z)
      : Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minY - y, 0, y - b.maxY), Math.max(b.minZ - z, 0, z - b.maxZ));
    if (d <= SUPPORT_MARGIN) return true;
  }
  return false;
}

const _sensor = { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 };
const _lv = { x: 0, y: 0, z: 0 };
const _ln = { x: 0, y: 0, z: 0 };
const _sd = { x: 0, y: 0, z: 0 };

export const placedExplosivesMethods = {
  /** Colocados de un jugador de un tipo, del más viejo al más nuevo. */
  plantedOf(ownerId, type) {
    const out = [];
    if (!this.projectiles) return out;
    for (const pr of this.projectiles.values()) if (pr.placed && pr.owner === ownerId && pr.type === type) out.push(pr);
    return out;
  },

  /** Cargas remotas (C4) de un jugador de un tipo, pegadas o aún en vuelo: mientras quede alguna, su detonador sirve. */
  remoteChargesOf(ownerId, type) {
    let n = 0;
    if (!this.projectiles) return n;
    for (const pr of this.projectiles.values()) if (pr.owner === ownerId && pr.type === type && (pr.stuck || pr.sticky)) n++;
    return n;
  },

  /** Al colocar uno nuevo: si se pasa del tope, se retiran los más viejos (sin explotar). */
  enforcePlantedLimit(ownerId, type) {
    const list = this.plantedOf(ownerId, type);
    const max = plantedLimit(EXPLOSIVES[type], Boolean(this.practice));
    for (let i = 0; i < list.length - max; i++) this.projectiles.delete(list[i].id);
  },

  /**
   * Planta la Claymore delante del jugador (mirando a donde apunta dir en horizontal, o a su yaw). Devuelve la mina o
   * null si no puede (en el aire, nadando, en un vehículo).
   */
  plantClaymore(p, dir, now, type) {
    if (p.state !== PLAYER_STATE.GROUND || p.isSwimming || p.vehicleId) return null;
    const cfg = EXPLOSIVES[type];
    const h = Math.hypot(dir.x, dir.z);
    const yaw = h > 0.1 ? datan2(dir.x, dir.z) : p.yaw || 0;
    const map = this.map;
    const spot = plantSpot({ x: p.x, y: p.y, z: p.z }, yaw, {
      floorAt: (x, y, z) => map.getFloorBelowY(x, y, z),
      water: (x, z) => getWaterDepthAt(map, x, z) > 0.05,
      clear: (ax, ay, az, bx, by, bz) => hasLineOfSight(map, { x: ax, y: ay, z: az }, { x: bx, y: by, z: bz }, 0.05)
    });
    const pr = this.spawnProjectile(type, p, spot.x, spot.y, spot.z, 0, 0, 0, now);
    Object.assign(pr, { placed: true, mine: true, resting: true, yaw, nx: 0, ny: 1, nz: 0, armedAt: now + (cfg.armMs || 1500), fuseAt: Infinity });
    pr.sensorLen = this.claymoreSensorLength(pr, cfg);
    this.enforcePlantedLimit(pr.owner, type);
    return pr;
  },

  /**
   * Largo del sensor (en horizontal) y su pendiente (pr.sensorSlope): apunta a la misma altura sobre el suelo al final
   * (sigue la cuesta, como mucho SENSOR_MAX_SLOPE) y se corta en la primera pared, árbol o bulto del suelo por delante.
   */
  claymoreSensorLength(pr, cfg) {
    const max = cfg.sensorLen || 3.5;
    const h = cfg.sensorHeight || 0.3;
    const fx = dsin(pr.yaw);
    const fz = dcos(pr.yaw);
    const endFloor = this.map.getFloorBelowY(pr.x + fx * (max + 0.1), pr.y + max * SENSOR_MAX_SLOPE + 1, pr.z + fz * (max + 0.1));
    const rise = Number.isFinite(endFloor) ? endFloor - pr.y : 0;
    pr.sensorSlope = Math.max(-SENSOR_MAX_SLOPE, Math.min(SENSOR_MAX_SLOPE, rise / max));
    const s = sensorEnd(pr, max, h, _sensor);
    const k = Math.hypot(1, pr.sensorSlope);
    let len = max;
    const hit = castGrenadeRay(this.map, s.ax, s.ay, s.az, fx / k, pr.sensorSlope / k, fz / k, max * k);
    if (hit) len = Math.max(0, hit.t / k - 0.05);
    // Los bultos del suelo por delante también la cortan (a pasos de 25 cm)
    for (let d = 0.25; d <= len; d += 0.25) {
      const y = s.ay + pr.sensorSlope * d;
      const floor = this.map.getFloorBelowY(s.ax + fx * d, y + 0.5, s.az + fz * d);
      if (floor > y - 0.04) {
        len = Math.max(0, d - 0.25);
        break;
      }
    }
    return len;
  },

  /**
   * C4: pegado donde se pone (superficie a placeReach del ojo) o lanzado suave (se pega donde choca: stepStickyCharge).
   * target (bots): tiro parabólico al punto, como los demás lanzables.
   */
  placeOrThrowCharge(p, origin, dir, now, type, target, velocity) {
    const cfg = EXPLOSIVES[type];
    const yaw = p.yaw || datan2(dir.x, dir.z);
    if (!target) {
      const reach = cfg.placeReach || 2;
      const l = Math.hypot(dir.x, dir.y, dir.z) || 1;
      _sd.x = dir.x / l;
      _sd.y = dir.y / l;
      _sd.z = dir.z / l;
      const best = this.stickRay(origin, _sd, reach, p.vehicleId || null);
      if (best) {
        const pr = this.spawnProjectile(type, p, best.x, best.y, best.z, 0, 0, 0, now);
        pr.yaw = yaw;
        this.stickCharge(pr, best, best.n, best.veh, now);
        return pr;
      }
    }
    const sx = origin.x + dir.x * 0.45;
    const sy = origin.y + dir.y * 0.45 - 0.1;
    const sz = origin.z + dir.z * 0.45;
    const pr = this.spawnProjectile(type, p, sx, sy, sz, velocity.x, velocity.y, velocity.z, now);
    pr.sticky = true;
    pr.yaw = yaw;
    return pr;
  },

  /**
   * Primera superficie en el rayo (mundo y vehículos) hasta maxDist: { x, y, z, n, veh } o null. skipVehId: el vehículo
   * desde el que se lanza.
   */
  stickRay(from, dir, maxDist, skipVehId = null) {
    let best = null;
    const hit = castGrenadeRay(this.map, from.x, from.y, from.z, dir.x, dir.y, dir.z, maxDist);
    if (hit) {
      best = { t: hit.t, x: from.x + dir.x * hit.t, y: from.y + dir.y * hit.t, z: from.z + dir.z * hit.t, n: { x: hit.nx, y: hit.ny, z: hit.nz }, veh: null };
    }
    if (this.vehicles) {
      for (const veh of this.vehicles.values()) {
        if (veh.destroyedAt || veh.id === skipVehId) continue;
        const vh = rayHitsVehicle(veh, from, dir, best ? best.t : maxDist);
        if (!vh || (best && vh.dist >= best.t)) continue;
        // Normal: la cara de la caja por la que entra el rayo (en ejes del vehículo: face y su sentido), al mundo
        const s = vh.faceSign;
        vehicleLocalToWorld(veh, vh.face === 0 ? s : 0, vh.face === 1 ? s : 0, vh.face === 2 ? s : 0, _ln);
        const n = { x: _ln.x - veh.x, y: _ln.y - veh.y, z: _ln.z - veh.z };
        best = { t: vh.dist, x: vh.point.x, y: vh.point.y, z: vh.point.z, n, veh };
      }
    }
    return best;
  },

  /** Deja el C4 pegado en point con la normal n (unitaria); con veh, sujeto al vehículo. */
  stickCharge(pr, point, n, veh, now) {
    const l = Math.hypot(n.x, n.y, n.z) || 1;
    pr.nx = n.x / l;
    pr.ny = n.y / l;
    pr.nz = n.z / l;
    pr.x = point.x + pr.nx * STICK_OFFSET;
    pr.y = point.y + pr.ny * STICK_OFFSET;
    pr.z = point.z + pr.nz * STICK_OFFSET;
    pr.vx = pr.vy = pr.vz = 0;
    pr.resting = true;
    pr.sticky = false;
    pr.stuck = true;
    pr.placed = true;
    pr.remote = true;
    pr.yaw ??= 0;
    if (veh) {
      pr.vehicleId = veh.id;
      worldToVehicleLocal(veh, pr.x, pr.y, pr.z, _lv);
      worldToVehicleLocal(veh, pr.nx, pr.ny, pr.nz, _ln, true);
      pr.lx = _lv.x;
      pr.ly = _lv.y;
      pr.lz = _lv.z;
      pr.lnx = _ln.x;
      pr.lny = _ln.y;
      pr.lnz = _ln.z;
    }
    if (pr.owner) this.enforcePlantedLimit(pr.owner, pr.type);
    // Si la ranura se llegó a cerrar (p. ej. un cliente antiguo), con una carga pegada vuelve a abrirse con el C4
    const o = pr.owner ? this.players.get(pr.owner) : null;
    const slot = o?.weapons?.[THROWABLE_WEAPON_ID];
    if (slot && !slot.unlocked && o.alive) {
      slot.unlocked = true;
      o.weaponSkins = { ...o.weaponSkins, [THROWABLE_WEAPON_ID]: pr.type };
    }
    return pr;
  },

  /**
   * C4 en vuelo: avanza por su parábola y se pega a lo primero que toca (mundo, vehículo o el suelo bajo él). Devuelve
   * true si ya se ocupó del paso.
   */
  stepStickyCharge(pr, dt, now) {
    const mx = pr.vx * dt;
    const my = pr.vy * dt - 0.5 * pr.gravity * dt * dt;
    const mz = pr.vz * dt;
    pr.vy -= pr.gravity * dt;
    const len = Math.hypot(mx, my, mz);
    if (len < 1e-6) return true;
    _sd.x = mx / len;
    _sd.y = my / len;
    _sd.z = mz / len;
    const shooterVeh = now - pr.born < 300 ? this.players.get(pr.owner)?.vehicleId || null : null;
    const hit = this.stickRay(pr, _sd, len + 0.05, shooterVeh);
    if (hit) {
      this.stickCharge(pr, hit, hit.n, hit.veh, now);
      return true;
    }
    pr.x += mx;
    pr.y += my;
    pr.z += mz;
    const ground = this.map.getFloorBelowY(pr.x, pr.y + 0.3, pr.z);
    if (pr.y <= ground) this.stickCharge(pr, { x: pr.x, y: ground, z: pr.z }, { x: 0, y: 1, z: 0 }, null, now);
    else if (pr.y < -40) this.projectiles.delete(pr.id);
    return true;
  },

  /**
   * Cada tick, un colocado (antes de la espoleta): Claymore armada que alguien cruza; C4 sobre un vehículo (lo sigue, y
   * cae al suelo si el vehículo ya no está); C4 sin dueño (se retira).
   */
  updatePlaced(pr, now) {
    if (pr.mine) {
      if (now >= pr.armedAt && this.claymoreTriggered(pr)) this.detonate(pr, now);
      return;
    }
    if (pr.vehicleId) {
      const veh = this.vehicles?.get(pr.vehicleId);
      if (veh && !veh.destroyedAt) {
        vehicleLocalToWorld(veh, pr.lx, pr.ly, pr.lz, pr);
        vehicleLocalToWorld(veh, pr.lnx, pr.lny, pr.lnz, _ln);
        pr.nx = _ln.x - veh.x;
        pr.ny = _ln.y - veh.y;
        pr.nz = _ln.z - veh.z;
      } else {
        pr.vehicleId = null;
        const floor = this.map.getFloorBelowY(pr.x, pr.y + 0.3, pr.z);
        pr.y = (Number.isFinite(floor) ? floor : pr.y) + STICK_OFFSET;
        pr.nx = 0;
        pr.ny = 1;
        pr.nz = 0;
      }
    }
    if (pr.remote && pr.fuseAt === Infinity && pr.owner) {
      const owner = this.players.get(pr.owner);
      // Bot: pulsa su detonador cuando toca (si sigue vivo; si no, la carga queda huérfana como la de cualquiera)
      if (owner && pr.botDetonateAt && now >= pr.botDetonateAt && owner.alive) {
        this.detonateChargesOf(owner, now);
        return;
      }
      if (!owner) {
        this.projectiles.delete(pr.id); // salió de la partida: nadie la puede detonar ya
        return;
      }
      if (!owner.alive) {
        pr.orphanAt ??= now;
        if (now - pr.orphanAt >= ORPHAN_C4_MS) this.projectiles.delete(pr.id);
      } else {
        pr.orphanAt = null;
      }
    }
  },

  /** ¿Un enemigo del dueño cruzó el sensor de la Claymore desde el tick anterior? */
  claymoreTriggered(pr) {
    const cfg = EXPLOSIVES[pr.type];
    const s = sensorEnd(pr, pr.sensorLen || 0, cfg.sensorHeight || 0.3, _sensor);
    const owner = pr.owner ? this.players.get(pr.owner) : null;
    const prev = this._sensorPrev;
    for (const t of this.players.values()) {
      if (!t.alive || t.spectating || t.state !== PLAYER_STATE.GROUND || t.id === pr.owner) continue;
      if (owner && isAlly(owner, t)) continue;
      const last = prev?.get(t.id);
      let x0 = t.x;
      let z0 = t.z;
      let y0 = t.y;
      if (last && Math.hypot(last.x - t.x, last.z - t.z) <= SENSOR_SWEEP_MAX) {
        x0 = last.x;
        z0 = last.z;
        y0 = Math.min(last.y, t.y);
      }
      const height = this.getParticipantHeight ? this.getParticipantHeight(t) : 1.8;
      if (sensorCrossed(s, x0, z0, t.x, t.z, Math.min(y0, t.y), height)) return true;
    }
    // Vehículos con algún enemigo dentro: sus círculos de carrocería barridos contra la línea
    if (this.vehicles) {
      for (const veh of this.vehicles.values()) {
        if (veh.destroyedAt || !this.vehicleCarriesEnemy(veh, pr.owner, owner)) continue;
        if (this.vehicleCrossesSensor(veh, s)) return true;
      }
    }
    return false;
  },

  /** ¿Va dentro alguien que no sea el dueño ni de su equipo? */
  vehicleCarriesEnemy(veh, ownerId, owner) {
    for (const id of veh.occupants || []) {
      if (!id || id === ownerId) continue;
      const t = this.players.get(id);
      if (t && t.alive && !(owner && isAlly(owner, t))) return true;
    }
    return false;
  },

  /** Los círculos de la carrocería, del tick anterior a este, contra la línea del sensor (s: sensorEnd). */
  vehicleCrossesSensor(veh, s) {
    const type = VEHICLE_TYPES[veh.type];
    if (!type) return false;
    const last = this._sensorPrevVeh?.get(veh.id);
    const moved = last && Math.hypot(last.x - veh.x, last.z - veh.z) <= SENSOR_SWEEP_MAX_VEH;
    const fx = dsin(veh.heading || 0);
    const fz = dcos(veh.heading || 0);
    const ux = s.bx - s.ax;
    const uz = s.bz - s.az;
    const l2 = ux * ux + uz * uz;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((veh.x - s.ax) * ux + (veh.z - s.az) * uz) / l2)) : 0;
    const y = s.ay + (s.by - s.ay) * t;
    if (y < veh.y - 0.3 || y > veh.y + (type.height || 2)) return false;
    for (const c of type.bodyCircles || []) {
      const x1 = veh.x + fx * c.z;
      const z1 = veh.z + fz * c.z;
      const x0 = moved ? last.x + fx * c.z : x1;
      const z0 = moved ? last.z + fz * c.z : z1;
      const r = c.r + SENSOR_BODY_RADIUS * 0.5;
      if (segSegDist2(x0, z0, x1, z1, s.ax, s.az, s.bx, s.bz) <= r * r) return true;
    }
    return false;
  },

  /** Posiciones de este tick (el próximo barre el sensor desde ellas). Solo si hay alguna Claymore plantada. */
  rememberSensorPositions() {
    this._sensorPrev ??= new Map();
    const prev = this._sensorPrev;
    for (const t of this.players.values()) {
      let e = prev.get(t.id);
      if (!e) {
        e = { x: 0, y: 0, z: 0 };
        prev.set(t.id, e);
      }
      e.x = t.x;
      e.y = t.y;
      e.z = t.z;
    }
    if (prev.size > this.players.size) for (const id of prev.keys()) if (!this.players.has(id)) prev.delete(id);
    if (!this.vehicles) return;
    this._sensorPrevVeh ??= new Map();
    const pv = this._sensorPrevVeh;
    for (const veh of this.vehicles.values()) {
      let e = pv.get(veh.id);
      if (!e) {
        e = { x: 0, z: 0 };
        pv.set(veh.id, e);
      }
      e.x = veh.x;
      e.z = veh.z;
    }
    // Los que ya no están (destruidos y retirados, nueva ronda)
    if (pv.size > this.vehicles.size) for (const id of pv.keys()) if (!this.vehicles.has(id)) pv.delete(id);
  },

  /**
   * El jugador pulsa el detonador: todas sus cargas C4 estallan (retardo de radio, una tras otra). Devuelve si había
   * alguna. Solo el dueño, vivo y con el C4 en mano desde hace DETONATOR_MIN_EQUIP_MS (subirlo y quitar el seguro).
   */
  handleDetonate(socketId, now = this.now()) {
    const p = this.players.get(socketId);
    if (!p || !p.alive || p.spectating || !this.projectiles) return false;
    if (p.equipped !== THROWABLE_WEAPON_ID || !EXPLOSIVES[p.weaponSkins?.[THROWABLE_WEAPON_ID]]?.remote) return false;
    if (now - (p.equippedAt || 0) < DETONATOR_MIN_EQUIP_MS) return false;
    if (p.emote || p.emotePending) this.stopEmote?.(p); // apretar el detonador corta el baile (como disparar; y el pedido)
    return this.detonateChargesOf(p, now);
  },

  /**
   * Tras una explosión (applyBlast): el C4 pegado a un fragmento de finca, un tramo de puente o una puerta que ya no
   * está, y la Claymore plantada sobre un piso que cayó, bajan al piso de abajo (como el C4 de un vehículo destruido) y
   * siguen esperando su detonador o su sensor. Los que la misma onda ya encendió (cadena) no se mueven.
   * @param {any[] | null} [gone] lo que cayó con esa onda: cajas { min, max } (fragmentos, puentes) o cajas de colisión
   *   { minX, maxX, ... } (puertas, vidrios). Solo se revisan las cargas a SUPPORT_MARGIN de alguna; sin lista, todas.
   */
  dropUnsupportedCharges(gone = null) {
    if (!this.projectiles?.size || gone?.length === 0) return;
    for (const pr of this.projectiles.values()) {
      if (!pr.placed || !(pr.stuck || pr.mine) || pr.vehicleId || pr.fuseAt !== Infinity) continue;
      if (gone && !nearGone(gone, pr.x, pr.y, pr.z)) continue;
      // ¿Sigue habiendo superficie detrás? Rayo corto desde la carga hacia donde estaba apoyada
      const lift = 0.05;
      const reach = lift + STICK_OFFSET + 0.15;
      if (castGrenadeRay(this.map, pr.x + pr.nx * lift, pr.y + pr.ny * lift, pr.z + pr.nz * lift, -pr.nx, -pr.ny, -pr.nz, reach)) continue;
      const floor = this.map.getFloorBelowY(pr.x, pr.y + 0.1, pr.z);
      if (!Number.isFinite(floor) || floor < -40) {
        this.projectiles.delete(pr.id);
        if (pr.remote) this.afterChargeGone(pr.owner);
        continue;
      }
      pr.y = floor + (pr.mine ? 0 : STICK_OFFSET);
      pr.nx = 0;
      pr.ny = 1;
      pr.nz = 0;
      if (pr.mine) pr.sensorLen = this.claymoreSensorLength(pr, EXPLOSIVES[pr.type]);
    }
  },

  /** Todas las cargas pegadas de p estallan con el retardo de radio; aviso del detonador a todos. */
  detonateChargesOf(p, now) {
    let i = 0;
    for (const pr of this.projectiles.values()) {
      if (!pr.remote || !pr.stuck || pr.owner !== p.id || pr.fuseAt !== Infinity) continue;
      pr.fuseAt = now + DETONATOR_DELAY_MS + i * DETONATOR_STAGGER_MS;
      pr.botDetonateAt = 0;
      i++;
    }
    if (i === 0) return false;
    this.io.emit(S2C.EXPLOSIVE_DETONATOR, { playerId: p.id });
    return true;
  },

  /** Tras estallar su último C4: si no le queda ninguno ni en la mochila, la ranura pasa al siguiente lanzable. */
  afterChargeGone(ownerId) {
    const p = ownerId ? this.players.get(ownerId) : null;
    if (!p || p.weaponSkins?.[THROWABLE_WEAPON_ID] === undefined) return;
    const type = p.weaponSkins[THROWABLE_WEAPON_ID];
    if (!EXPLOSIVES[type]?.remote || (p.throwables?.[type] || 0) > 0) return;
    if (this.remoteChargesOf(p.id, type) > 0) return; // queda alguna (pegada o en vuelo): el detonador sigue
    this.selectNextThrowable(p);
  },

  /** ¿El bot puede lanzar el explosivo que lleva en mano? (la Claymore se planta, no se le tira a nadie) */
  botCanThrow(bot) {
    const type = bot.weaponSkins?.[THROWABLE_WEAPON_ID];
    const cfg = EXPLOSIVES[type];
    return Boolean(cfg && (bot.throwables?.[type] || 0) > 0 && cfg.place !== 'claymore');
  },

  /** Lista de colocados para el world_tick (packPlaced). */
  serializePlaced(now = this.now()) {
    if (!this.projectiles || this.projectiles.size === 0) return [];
    const out = [];
    for (const pr of this.projectiles.values()) if (pr.placed) out.push(packPlaced(pr, now));
    return out;
  }
};
