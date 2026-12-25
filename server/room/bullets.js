// server/room/bullets.js
// Balas con tiempo de vuelo en el servidor (docs/DISENO_BALISTICA_Y_ARMAS.md 2.4). Métodos mezclados en
// GameRoom.prototype (usan `this` como la sala).
//
// Al disparar (fireBullet): el primer tramo, un tick (50 ms, ~15-43 m según la velocidad), se resuelve en el acto, con el
// mismo rebobinado de latencia de siempre: a quemarropa no hay retraso. Si la bala sigue volando, entra al pool de la
// sala y se calcula hasta dónde llegaría (para la trazadora que sale ya en SHOT_FIRED). Cada tick (updateBullets)
// avanza las que vuelan; las personas y vehículos se prueban donde estaban hace `evalOffsetMs` (el ping del tirador,
// hasta 300 ms): quien dispara solo adelanta la mira por el vuelo de la bala, no por su ping. Si al caer no da donde se
// calculó (alguien se cruzó o se apartó), BULLET_IMPACT corrige el impacto en los clientes.
//
// Perforación (shared/bulletSim.js): vidrio, contraventanas, puertas y rejas de madera según penPower, un salto por bala.

import { PLAYER_STATE } from '../../shared/config.js';
import { S2C } from '../../shared/protocol.js';
import { raycastVoxels } from '../../shared/physics/raycast.js';
import { skipScenarioBounds } from '../../shared/drones.js';
import { zoneDamageMult } from '../../shared/hitbox.js';
import { isAlly } from '../../shared/teamMode.js';
import { damageFalloffMult } from '../../shared/ballistics.js';
import {
  createBulletPool, spawnWeaponBullet, sweepBullet, removeBullet, copyBullet, bulletPointAt, canPierce, pierceBullet,
  pierceRuleFor, boxExitDistance, BULLET_STEP_S, BULLET_FLYING
} from '../../shared/bulletSim.js';
import { positionAt, vehiclePoseAt, MAX_REWIND_MS } from './lagCompensation.js';
import { rayHitsVehicle } from './vehicles.js';

/** Alcance extra del machete contra el cuerpo (la hoja, más allá del rayo). */
const MELEE_REACH_M = 0.22;
/** Diferencia (m) entre el impacto calculado al disparar y el real a partir de la cual se avisa a los clientes. */
const IMPACT_CORRECTION_M = 0.75;
/** Ticks que se mira hacia delante para la trazadora (una bala vive como mucho ~0,7 s). */
const MAX_PREDICT_STEPS = 40;

const HIT_NONE = 0;
const HIT_WORLD = 1;
const HIT_PLAYER = 2;
const HIT_ANIMAL = 3;
const HIT_VEHICLE = 4;
const HIT_DRONE = 5;

const _o = { x: 0, y: 0, z: 0 };
const _d = { x: 0, y: 0, z: 0 };
const _p = { x: 0, y: 0, z: 0 };
const _vehPose = { type: '', x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0 };

/**
 * Lo que dio el último tramo probado, y cómo terminó la bala que se está moviendo. Un solo trazador a la vez: el
 * servidor corre en un hilo.
 */
const _ctx = {
  room: /** @type {any} */ (null),
  pool: /** @type {any} */ (null),
  apply: true,
  /** Instante (ms) en que se miran los blancos que se mueven; null = donde están ahora. */
  evalTime: /** @type {number | null} */ (null),
  kind: HIT_NONE,
  target: /** @type {any} */ (null),
  zone: /** @type {string | null} */ (null),
  collider: /** @type {any} */ (null),
  hx: 0,
  hy: 0,
  hz: 0,
  endEntity: false,
  ended: false
};

/** @type {import('../../shared/bulletSim.js').BulletTracer} */
const TRACER = {
  cast(ox, oy, oz, dx, dy, dz, len, i) {
    const room = _ctx.room;
    const ref = _ctx.pool.refs[i];
    const shooter = ref.shooter;
    const evalTime = _ctx.evalTime;
    _o.x = ox;
    _o.y = oy;
    _o.z = oz;
    _d.x = dx;
    _d.y = dy;
    _d.z = dz;
    // (la torreta del Halcón viene de arriba: pasa el techo invisible de los escenarios)
    const world = raycastVoxels(room.map, _o, _d, len, ref.spec.throughBounds ? skipScenarioBounds : undefined);
    let best = world.hit ? world.dist : len;
    let kind = world.hit ? HIT_WORLD : HIT_NONE;
    let target = null;
    let zone = null;
    let windowSeat = -1;

    // Vehículos (no el propio): carrocería, o la ventana de un asiento de la cabina
    if (room.vehicles) {
      for (const veh of room.vehicles.values()) {
        if (veh.destroyedAt || veh.id === shooter.vehicleId) continue;
        const pose = evalTime === null ? veh : vehiclePoseAt(veh, evalTime, _vehPose);
        const hit = rayHitsVehicle(pose, _o, _d, best);
        if (hit && hit.dist < best) {
          best = hit.dist;
          kind = HIT_VEHICLE;
          target = veh;
          windowSeat = hit.window;
        }
      }
    }

    // Drones en el aire (server/room/drones.js): esferas
    const droneHit = room.rayHitsDrone?.(_o, _d, best, shooter.id);
    if (droneHit) {
      best = droneHit.dist;
      kind = HIT_DRONE;
      target = droneHit.drone;
      windowSeat = -1;
    }

    const reach = ref.weaponId === 'fists' ? MELEE_REACH_M : 0;
    for (const p of room.players.values()) {
      if (p.id === shooter.id || !p.alive || p.state === PLAYER_STATE.PLANE || p.spectating) continue;
      // Dentro de una cabina solo se le alcanza por su ventana (abajo)
      if (room.isShieldedOccupant?.(p)) continue;
      const pos = evalTime === null ? p : positionAt(p, evalTime);
      const hit = room.intersectRayPlayer(_o, _d, p, best, pos, reach);
      if (hit && hit.dist < best) {
        best = hit.dist;
        kind = HIT_PLAYER;
        target = p;
        zone = hit.zone;
        windowSeat = -1;
      }
    }

    for (const animal of room.wildlife.values()) {
      if (!animal.alive) continue;
      const aPos = evalTime === null ? animal : positionAt(animal, evalTime);
      const hit = room.intersectRayCylinder(_o, _d, aPos.x, aPos.y, aPos.z, animal.radius + 0.14, animal.height + 0.12, best);
      if (hit && hit.dist < best) {
        best = hit.dist;
        kind = HIT_ANIMAL;
        target = animal;
        zone = null;
        windowSeat = -1;
      }
    }

    // Por una ventana: el tiro es para quien va en ese asiento si está expuesto (sin cabina, o disparando por ella); si
    // no hay nadie o la cabina lo protege, el vidrio blindado es del vehículo
    if (kind === HIT_VEHICLE && windowSeat >= 0) {
      const occ = target.occupants[windowSeat];
      const p = occ ? room.players.get(occ) : null;
      if (p?.alive && !room.isShieldedOccupant?.(p)) {
        const hy = oy + dy * best;
        kind = HIT_PLAYER;
        zone = hy > p.y + 1.05 ? 'head' : 'chest';
        target = p;
      }
    }

    _ctx.kind = kind;
    _ctx.target = target;
    _ctx.zone = zone;
    _ctx.collider = kind === HIT_WORLD ? world.collider : null;
    return kind === HIT_NONE ? -1 : best;
  },

  hit(i, x, y, z, dx, dy, dz) {
    const room = _ctx.room;
    const pool = _ctx.pool;
    const ref = pool.refs[i];
    const kind = _ctx.kind;
    if (kind !== HIT_WORLD) {
      if (_ctx.apply) room.recordBulletHit(ref, kind, _ctx.target, _ctx.zone, x, y, z, bulletDamage(pool, i, ref));
      endAt(x, y, z, true);
      return -1;
    }
    const col = _ctx.collider;
    const tag = col?.tag;
    const door = tag === 'door' && col.meta?.doorId ? room.doorsById?.get(col.meta.doorId) : null;
    const rule = pierceRuleFor(tag, Boolean(door?.shutter));
    if (canPierce(pool, i, rule, ref.penPower)) {
      if (_ctx.apply) room.bulletHitsWorld(ref, col, door, x, y, z, dx, dz);
      pierceBullet(pool, i, /** @type {any} */ (rule), ref.penPower);
      return boxExitDistance(col, x, y, z, dx, dy, dz);
    }
    if (_ctx.apply) room.bulletHitsWorld(ref, col, door, x, y, z, dx, dz);
    endAt(x, y, z, false);
    return -1;
  }
};

function endAt(x, y, z, entity) {
  _ctx.hx = x;
  _ctx.hy = y;
  _ctx.hz = z;
  _ctx.endEntity = entity;
  _ctx.ended = true;
}

/** Daño de la bala al llegar: el del arma, por la distancia recorrida y lo que perdió al atravesar algo. */
function bulletDamage(pool, i, ref) {
  return ref.spec.damage * ref.damageMult * damageFalloffMult(ref.spec, pool.travelled[i]) * pool.dmgScale[i];
}

/**
 * Mueve la bala `steps` ticks (o hasta que dé en algo) con el trazador; deja en _ctx dónde terminó.
 * @returns {number} estado de shared/bulletSim.js
 */
function runBullet(room, pool, i, apply, evalTime, steps) {
  _ctx.room = room;
  _ctx.pool = pool;
  _ctx.apply = apply;
  _ctx.evalTime = evalTime;
  _ctx.ended = false;
  let status = BULLET_FLYING;
  for (let s = 0; s < steps && status === BULLET_FLYING; s++) status = sweepBullet(pool, i, BULLET_STEP_S, TRACER);
  if (!_ctx.ended) {
    bulletPointAt(pool, i, pool.t[i], _p);
    endAt(_p.x, _p.y, _p.z, false);
  }
  return status;
}

/** Dónde terminó la última bala lanzada con fireBullet (se reutiliza: cópialo si lo guardas). */
const _shotEnd = { x: 0, y: 0, z: 0, entity: false, flying: false };

export const bulletsMethods = {
  ensureBulletPool() {
    if (!this.bulletPool) {
      this.bulletPool = createBulletPool();
      this._bulletScratch = createBulletPool(1);
      this._bulletHits = { players: new Map(), animals: new Map(), vehicles: new Map(), drones: new Map() };
    }
    return this.bulletPool;
  },

  /** Al empezar o reiniciar la partida: ninguna bala en el aire. */
  resetBullets() {
    if (this.bulletPool) this.bulletPool.count = 0;
  },

  /**
   * Lanza una bala o perdigón. Resuelve el primer tick en el acto (rebobinado a `rewindTime`) y, si sigue en el aire, la
   * deja en el pool. Los daños quedan anotados: flushBulletHits los aplica.
   * @param {any} shooter
   * @param {string} weaponId
   * @param {any} spec arma (o la de un vehículo)
   * @param {number} damageMult
   * @param {{ x: number, y: number, z: number }} origin
   * @param {{ x: number, y: number, z: number }} dir normalizada
   * @param {number | null} rewindTime instante (ms) que veía el tirador; null = ahora (bots)
   * @param {number} now
   * @returns {{ x: number, y: number, z: number, entity: boolean, flying: boolean }} dónde da (o se calcula que dará)
   */
  fireBullet(shooter, weaponId, spec, damageMult, origin, dir, rewindTime, now) {
    let pool = this.ensureBulletPool();
    let i = spawnWeaponBullet(pool, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, spec);
    // Pool lleno (no debería pasar: ~50 balas en el aire en el peor tiroteo): esta se resuelve entera ahora
    const full = i < 0;
    if (full) {
      pool = this._bulletScratch;
      pool.count = 0;
      i = spawnWeaponBullet(pool, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, spec);
    }
    const ref = pool.refs[i];
    ref.shooter = shooter;
    ref.weaponId = weaponId;
    ref.spec = spec;
    ref.damageMult = damageMult;
    ref.penPower = spec.penPower || 0;
    ref.evalOffsetMs = rewindTime === null ? 0 : Math.min(MAX_REWIND_MS, Math.max(0, now - rewindTime));
    ref.shotOx = origin.x;
    ref.shotOy = origin.y;
    ref.shotOz = origin.z;

    // Paso A (CQB): el primer tick, ya
    const status = runBullet(this, pool, i, true, rewindTime, full ? MAX_PREDICT_STEPS : 1);
    _shotEnd.x = _ctx.hx;
    _shotEnd.y = _ctx.hy;
    _shotEnd.z = _ctx.hz;
    _shotEnd.entity = _ctx.endEntity;
    _shotEnd.flying = status === BULLET_FLYING && !full;
    if (!_shotEnd.flying) {
      removeBullet(pool, i);
      return _shotEnd;
    }

    // Paso B: sigue volando. Hasta dónde llegaría con todo quieto (la trazadora de SHOT_FIRED), sin tocar nada
    const scratch = this._bulletScratch;
    scratch.count = 1;
    copyBullet(pool, i, scratch, 0);
    const sRef = scratch.refs[0];
    sRef.shooter = shooter;
    sRef.weaponId = weaponId;
    sRef.spec = spec;
    sRef.damageMult = damageMult;
    sRef.penPower = ref.penPower;
    runBullet(this, scratch, 0, false, rewindTime, MAX_PREDICT_STEPS);
    scratch.count = 0;
    ref.predX = _shotEnd.x = _ctx.hx;
    ref.predY = _shotEnd.y = _ctx.hy;
    ref.predZ = _shotEnd.z = _ctx.hz;
    ref.predEntity = _shotEnd.entity = _ctx.endEntity;
    return _shotEnd;
  },

  /**
   * Un tick de las balas en el aire: avanzan 50 ms, dañan lo que tocan y, si cayeron en otro sitio del calculado al
   * disparar, se avisa a los clientes (BULLET_IMPACT).
   * @param {number} now
   */
  updateBullets(now) {
    const pool = this.bulletPool;
    if (!pool || pool.count === 0) return;
    // Hacia atrás: al soltar una, la última (ya movida en este tick) ocupa su hueco
    for (let i = pool.count - 1; i >= 0; i--) {
      const ref = pool.refs[i];
      const evalTime = ref.evalOffsetMs > 0 ? now - ref.evalOffsetMs : null;
      const status = runBullet(this, pool, i, true, evalTime, 1);
      if (status === BULLET_FLYING) continue;
      const off = Math.hypot(_ctx.hx - ref.predX, _ctx.hy - ref.predY, _ctx.hz - ref.predZ);
      if (_ctx.endEntity !== ref.predEntity || off > IMPACT_CORRECTION_M) {
        this.io.emit(S2C.BULLET_IMPACT, {
          shooterId: ref.shooter.id,
          weapon: ref.weaponId,
          origin: { x: ref.shotOx, y: ref.shotOy, z: ref.shotOz },
          point: { x: _ctx.hx, y: _ctx.hy, z: _ctx.hz },
          hitPlayer: _ctx.endEntity,
          fromDrone: ref.spec.throughBounds || undefined
        });
      }
      ref.shooter = null;
      ref.spec = null;
      removeBullet(pool, i);
    }
    this.flushBulletHits(now);
  },

  /**
   * Anota el daño de una bala a una persona, animal, vehículo o dron. Los perdigones de un mismo tiro se suman en un
   * solo golpe (la zona que se anuncia es la del que más hizo).
   */
  recordBulletHit(ref, kind, target, zone, x, y, z, dmg) {
    const hits = this._bulletHits;
    const shooter = ref.shooter;
    const spec = ref.spec;
    if (kind === HIT_PLAYER) {
      const pDmg = dmg * zoneDamageMult(zone, spec);
      let e = hits.players.get(target);
      if (e && (e.shooter !== shooter || e.weaponId !== ref.weaponId)) {
        this.applyBulletPlayerHit(target, e, Date.now());
        e = null;
      }
      if (!e) {
        e = { shooter, weaponId: ref.weaponId, dmg: 0, best: 0, zone, hitPoint: { x, y, z } };
        hits.players.set(target, e);
      }
      e.dmg += pDmg;
      if (pDmg > e.best) {
        e.best = pDmg;
        e.zone = zone;
      }
      e.hitPoint.x = x;
      e.hitPoint.y = y;
      e.hitPoint.z = z;
    } else if (kind === HIT_ANIMAL) {
      const e = hits.animals.get(target);
      if (e && e.shooter === shooter) {
        e.dmg += dmg;
        e.hitPoint = { x, y, z };
      } else {
        if (e) this.damageWildlife(target, Math.max(1, Math.round(e.dmg)), e.shooter, e.hitPoint);
        hits.animals.set(target, { shooter, dmg, hitPoint: { x, y, z } });
      }
    } else if (kind === HIT_VEHICLE) {
      // El machete no le hace nada a un blindado (el tanque)
      if (spec.armoredImmune && target.type === 'tanque') return;
      const e = hits.vehicles.get(target);
      if (e && e.shooterId === shooter.id) e.dmg += dmg;
      else {
        if (e) this.damageVehicle(target, e.dmg, e.shooterId, 'bullet');
        hits.vehicles.set(target, { shooterId: shooter.id, dmg });
      }
    } else if (kind === HIT_DRONE) {
      const e = hits.drones.get(target);
      if (e && e.shooterId === shooter.id) e.dmg += dmg;
      else {
        if (e) this.damageDrone(target, e.dmg, e.shooterId);
        hits.drones.set(target, { shooterId: shooter.id, dmg });
      }
    }
  },

  applyBulletPlayerHit(target, e, now) {
    if (target.isBot && !isAlly(target, e.shooter)) {
      target.lastAlertedById = e.shooter.id;
      target.alertedUntil = now + 6000;
    }
    // Remate cuerpo a cuerpo: si el golpe llegó (no entre rondas, ni a un aliado sin fuego amigo...), además lo empuja
    // (server/room/melee.js)
    const knock = e.weaponId === 'fists' && this._meleeKnock?.shooter === e.shooter ? this._meleeKnock : null;
    const before = target.hitSeq || 0;
    this.damagePlayer(target, Math.max(1, Math.round(e.dmg)), e.shooter, e.weaponId, e.zone === 'head', e.hitPoint, null, e.zone);
    if (knock && (target.hitSeq || 0) !== before) this.knockBack(target, e.shooter, knock.speed);
  },

  /** Aplica los daños anotados (al final del disparo o del tick). */
  flushBulletHits(now) {
    const hits = this._bulletHits;
    if (!hits) return;
    for (const [target, e] of hits.players) this.applyBulletPlayerHit(target, e, now);
    hits.players.clear();
    for (const [animal, e] of hits.animals) this.damageWildlife(animal, Math.max(1, Math.round(e.dmg)), e.shooter, e.hitPoint);
    hits.animals.clear();
    for (const [veh, e] of hits.vehicles) this.damageVehicle(veh, e.dmg, e.shooterId, 'bullet');
    hits.vehicles.clear();
    for (const [drone, e] of hits.drones) this.damageDrone(drone, e.dmg, e.shooterId);
    hits.drones.clear();
  },

  /**
   * Una bala contra algo del mapa: rompe el vidrio, daña puertas y contraventanas, árboles del Malecón y (la M2) los
   * muros de las casas destructibles. Lo que la deja pasar lo decide shared/bulletSim.js.
   */
  bulletHitsWorld(ref, col, door, x, y, z, dx, dz) {
    if (!col) return;
    const spec = ref.spec;
    const weaponId = ref.weaponId;
    if (door) {
      // (el machete tiene su propio daño a la madera: doorDamage)
      if (!door.destroyed) this.damageDoor(door, spec.doorDamage ?? Math.max(8, Math.round(spec.damage * ref.damageMult)));
    } else if (col.tag === 'window' && col.meta?.windowId) {
      const win = this.windowsById.get(col.meta.windowId);
      if (win && !win.broken) this.shatterWindow(win);
    } else if (col.tag === 'malecon_tree' && col.meta?.treeId !== undefined) {
      const isMelee = Boolean(spec.melee || weaponId === 'fists' || weaponId === 'machete' || weaponId === 'knife');
      const treeDmg = isMelee
        ? Math.max(48, Math.round(spec.damage * 1.45))
        : Math.max(10, Math.round(spec.damage * ref.damageMult * 0.85));
      this.damageMaleconTree?.(col.meta.treeId, treeDmg, x, y, z, dx, dz, isMelee ? 'melee' : 'bullet');
    } else if (col.tag === 'house_chunk' && spec.houseChunkDamage) {
      // Muros de las casas destructibles: las balas solo dejan agujeros (los dibuja el cliente); a la estructura solo
      // la destruyen las explosiones (damageHousesByBlast) y la M2 .50, que la erosiona (houseChunkDamage)
      _p.x = x;
      _p.y = y;
      _p.z = z;
      this.erodeHouseChunk?.(col.meta, spec.houseChunkDamage, _p);
    }
  }
};
