// server/room/melee.js
// Cuerpo a cuerpo que no es el golpe suelto: guardar el arma blanca para ir a puños (tecla 1 otra vez), lanzarla y su
// vuelo hasta que da en alguien o cae. Las reglas y los números están en shared/melee.js; la cadena de tres golpes se
// aplica en el disparo (combat.js executeAuthoritativeShot). Métodos mezclados en GameRoom.prototype.

import { GAME_PHASE, PLAYER_STATE, MOVEMENT_CONFIG, FALL_DAMAGE_CONFIG, PLAYER_RADIUS, PLAYER_HEIGHT } from '../../shared/mapData.js';
import { resolveSlidingHorizontal } from '../../shared/physics/collision.js';
import { raycastVoxels } from '../../shared/physics/raycast.js';
import { S2C } from '../../shared/protocol.js';
import { DEFAULT_WEAPON_SKINS } from '../../shared/weaponVariants.js';
import { isAlly } from '../../shared/teamMode.js';
import { coverPeekPart } from '../../shared/physics/cover.js';
import { MELEE_HANDS, MELEE_PROFILES, MELEE_THROW, isUnarmed, thrownBladeAt, thrownBladeVelocity, thrownDamage } from '../../shared/melee.js';

/** Lo que tarda en estar listo el puño o la hoja al guardarla o sacarla (ms). */
const SHEATHE_MS = 260;
const _o = { x: 0, y: 0, z: 0 };
const _d = { x: 0, y: 0, z: 0 };
const _next = { x: 0, y: 0, z: 0 };
const _peek = { dx: 0, dz: 0, minY: 0, maxY: 0, r: 0 };

export const meleeMethods = {
  /**
   * Tecla 1 con el arma blanca ya en la mano: la guarda (puños) o la vuelve a sacar. `hands` es el estado que pide el
   * cliente, no un cambio: repetido no hace nada.
   */
  handleMeleeHands(socketId, hands) {
    const p = this.players.get(socketId);
    if (!p || !p.alive || this.phase !== GAME_PHASE.PLAYING) return false;
    const unarmed = isUnarmed(p.weaponSkins);
    if (hands === unarmed) return false;
    if (hands) {
      p.sheathed = p.weaponSkins?.fists || DEFAULT_WEAPON_SKINS.fists;
      p.weaponSkins = { ...p.weaponSkins, fists: MELEE_HANDS };
    } else {
      if (!p.sheathed) return false; // la lanzó: no hay qué sacar hasta recoger una
      p.weaponSkins = { ...p.weaponSkins, fists: p.sheathed };
      p.sheathed = null;
    }
    const now = Date.now();
    p.comboStep = null;
    if (p.equipped === 'fists') p.weaponReadyAt = now + SHEATHE_MS;
    return true;
  },

  /** Partida o ronda nueva: quien iba a puños vuelve a tener su arma blanca. */
  restoreMeleeBlade(p) {
    p.comboStep = null;
    if (isUnarmed(p.weaponSkins)) {
      const blade = p.sheathed || p.preferredSkins?.fists || DEFAULT_WEAPON_SKINS.fists;
      p.weaponSkins = { ...p.weaponSkins, fists: blade === MELEE_HANDS ? DEFAULT_WEAPON_SKINS.fists : blade };
    }
    p.sheathed = null;
  },

  /**
   * Lanza el arma blanca de la mano hacia la mira. Quien la lanza queda a puños hasta recoger esa u otra.
   * @param {string} socketId
   * @param {{ dir: { x: number, y: number, z: number } }} payload
   * @returns {object | null} el arma en vuelo
   */
  handleThrowMelee(socketId, payload) {
    if (this.phase !== GAME_PHASE.PLAYING) return null;
    const p = this.players.get(socketId);
    if (!p || !p.alive || p.downed || p.isSwimming || p.state !== PLAYER_STATE.GROUND) return null;
    if (p.equipped !== 'fists' || isUnarmed(p.weaponSkins) || !payload?.dir) return null;
    const now = Date.now();
    if (now < (p.weaponReadyAt || 0) || now - (p.lastShotAt || 0) < 200) return null;
    if (p.emote || p.emotePending) this.stopEmote(p);
    if (p.healingUntil > 0) this.cancelHealForPlayer(p);
    if (p.reviving) this.cancelRevive(p);

    const d = payload.dir;
    const len = Math.hypot(d.x || 0, d.y || 0, d.z || 0) || 1;
    const dir = { x: (d.x || 0) / len, y: (d.y || 0) / len, z: (d.z || 0) / len };
    // Nunca a espaldas de quien lanza (como los disparos)
    if (Number.isFinite(p.yaw)) {
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      const horiz = Math.hypot(dir.x, dir.z);
      if (horiz > 0.2 && (dir.x * fx + dir.z * fz) / horiz < -0.2) {
        dir.x = fx * horiz;
        dir.z = fz * horiz;
      }
    }
    const eye = { x: p.x, y: p.y + this.getParticipantEyeHeight(p), z: p.z };
    const peek = coverPeekPart(p, _peek);
    if (peek) {
      eye.x += peek.dx;
      eye.z += peek.dz;
    }
    const variant = p.weaponSkins.fists;
    const v = thrownBladeVelocity(dir, p.vx || 0, p.vz || 0);
    const blade = {
      id: `blade_${(this._nextBladeId = (this._nextBladeId || 0) + 1)}`,
      owner: p.id,
      variant,
      x: eye.x + dir.x * 0.4,
      y: eye.y + dir.y * 0.4 - 0.08,
      z: eye.z + dir.z * 0.4,
      vx: v.x,
      vy: v.y,
      vz: v.z,
      born: now,
      t: 0,
      // Posición del tick anterior (de aquí sale el tramo que se prueba); empieza en los ojos para no cruzar una pared pegada
      px: eye.x,
      py: eye.y,
      pz: eye.z
    };
    (this.thrownBlades ??= new Map()).set(blade.id, blade);

    p.weaponSkins = { ...p.weaponSkins, fists: MELEE_HANDS };
    p.sheathed = null;
    p.comboStep = null;
    // (los puños esperan lo que tarda el gesto de lanzar)
    p.lastShotAt = now + MELEE_THROW.recoverMs - MELEE_PROFILES.hands.steps[0].recoverMs;

    this.io.emit(S2C.MELEE_THROWN, {
      id: blade.id,
      playerId: p.id,
      variant,
      x: blade.x, y: blade.y, z: blade.z,
      vx: blade.vx, vy: blade.vy, vz: blade.vz
    });
    return blade;
  },

  /**
   * El remate empuja a `target` alejándolo de `from` con `speed` m/s. A un jugador se le suma a su velocidad: la física
   * compartida (stepPlayer) lo desplaza y lo frena con la fricción del suelo, y su cliente lo reproduce igual al
   * reconciliar con la instantánea. A los bots y muñecos, que no pasan por stepPlayer, los mueve updateKnockbacks.
   * No empuja a quien no está de pie en el suelo (abatido, cuerpo a tierra, nadando, trepando, en un vehículo o atracción).
   */
  knockBack(target, from, speed) {
    if (!target.alive || target.downed || target.state !== PLAYER_STATE.GROUND) return false;
    if (target.isSwimming || target.isProne || target.isVaulting || target.ridingAttraction) return false;
    let nx = target.x - from.x;
    let nz = target.z - from.z;
    let d = Math.hypot(nx, nz);
    if (d < 0.05) {
      nx = Math.sin(from.yaw || 0);
      nz = Math.cos(from.yaw || 0);
      d = 1;
    }
    nx /= d;
    nz /= d;
    if (target.isBot) {
      (this.knocked ??= new Map()).set(target, { vx: nx * speed, vz: nz * speed });
    } else {
      target.vx = (target.vx || 0) + nx * speed;
      target.vz = (target.vz || 0) + nz * speed;
    }
    return true;
  },

  /** Un tick de los bots y muñecos empujados: se deslizan frenando como un jugador, sin cruzar paredes ni caer por un borde. */
  updateKnockbacks(dt) {
    const knocked = this.knocked;
    if (!knocked || knocked.size === 0) return;
    for (const [bot, k] of knocked) {
      const speed = Math.hypot(k.vx, k.vz);
      if (!bot.alive || bot.downed || bot.state !== PLAYER_STATE.GROUND || speed < 0.4 || !this.players.has(bot.id)) {
        knocked.delete(bot);
        continue;
      }
      const nx = bot.x + k.vx * dt;
      const nz = bot.z + k.vz * dt;
      if (bot.y - this.map.getFloorBelowY(nx, bot.y + 0.5, nz) > FALL_DAMAGE_CONFIG.safeFallHeight) {
        knocked.delete(bot);
        continue;
      }
      const slid = resolveSlidingHorizontal(this.map, nx, bot.y, nz, PLAYER_RADIUS, PLAYER_HEIGHT);
      bot.x = slid.x;
      bot.z = slid.z;
      // La misma fricción que frena a un jugador (shared/physics/playerController.js applyGroundFriction)
      const drop = Math.max(speed, MOVEMENT_CONFIG.stopSpeed) * MOVEMENT_CONFIG.groundFriction * dt;
      const f = Math.max(0, speed - drop) / speed;
      k.vx *= f;
      k.vz *= f;
    }
  },

  /** Un tick de las armas blancas en el aire: avanzan por su parábola y se prueba el tramo recorrido. */
  updateThrownBlades(dt, now) {
    const blades = this.thrownBlades;
    if (!blades || blades.size === 0) return;
    for (const b of [...blades.values()]) {
      b.t += dt;
      thrownBladeAt(b, b.t, _next);
      _o.x = b.px;
      _o.y = b.py;
      _o.z = b.pz;
      const sx = _next.x - b.px;
      const sy = _next.y - b.py;
      const sz = _next.z - b.pz;
      const len = Math.hypot(sx, sy, sz);
      if (len > 1e-6) {
        _d.x = sx / len;
        _d.y = sy / len;
        _d.z = sz / len;
        if (this.sweepThrownBlade(b, _o, _d, len, now)) {
          blades.delete(b.id);
          continue;
        }
      }
      b.px = _next.x;
      b.py = _next.y;
      b.pz = _next.z;
      if (now - b.born > MELEE_THROW.maxLifeMs) {
        this.landThrownBlade(b, _next.x, _next.y, _next.z, _d, 'world');
        blades.delete(b.id);
      }
    }
  },

  /**
   * Prueba un tramo del vuelo contra el mapa, la gente y la fauna. Si da en algo, aplica el daño, deja el arma como
   * botín y devuelve true.
   */
  sweepThrownBlade(b, o, d, len, now) {
    const owner = this.players.get(b.owner) || null;
    const world = raycastVoxels(this.map, o, d, len);
    let best = world.hit ? world.dist : len;
    let victim = null;
    let zone = null;
    let animal = null;
    for (const p of this.players.values()) {
      if (p.id === b.owner || !p.alive || p.spectating || p.state === PLAYER_STATE.PLANE) continue;
      if (this.isShieldedOccupant?.(p)) continue;
      const hit = this.intersectRayPlayer(o, d, p, best, p, MELEE_THROW.reach);
      if (hit && hit.dist < best) {
        best = hit.dist;
        victim = p;
        zone = hit.zone;
      }
    }
    for (const a of this.wildlife.values()) {
      if (!a.alive) continue;
      const hit = this.intersectRayCylinder(o, d, a.x, a.y, a.z, a.radius + MELEE_THROW.reach, a.height + 0.12, best);
      if (hit && hit.dist < best) {
        best = hit.dist;
        victim = null;
        animal = a;
      }
    }
    if (!victim && !animal && !world.hit) return false;

    const x = o.x + d.x * best;
    const y = o.y + d.y * best;
    const z = o.z + d.z * best;
    const dmg = thrownDamage(b.variant);
    if (victim) {
      const head = zone === 'head';
      if (owner && victim.isBot && !isAlly(victim, owner)) {
        victim.lastAlertedById = owner.id;
        victim.alertedUntil = now + 6000;
      }
      this.damagePlayer(victim, Math.round(dmg * (head ? MELEE_THROW.headshotMult : 1)), owner, 'fists', head, { x, y, z }, null, zone);
    } else if (animal) {
      this.damageWildlife(animal, dmg, owner, { x, y, z });
    }
    this.landThrownBlade(b, x, y, z, d, victim || animal ? 'body' : 'world');
    return true;
  },

  /** El arma lanzada termina su vuelo: queda en el suelo como botín, bajo donde dio, para quien la recoja. */
  landThrownBlade(b, x, y, z, d, hit) {
    // Un paso atrás del impacto: que no quede dentro de la pared ni del cuerpo
    const bx = x - d.x * 0.35;
    const bz = z - d.z * 0.35;
    const safe = this.map.findSafeLootPlacement(bx, y, bz);
    const item = this.createLootItem('melee', safe.x, safe.y, safe.z, safe.onFlatStructure, b.variant);
    item.thrownBy = b.owner;
    this.io.emit(S2C.MELEE_LANDED, { id: b.id, x, y, z, dx: d.x, dy: d.y, dz: d.z, hit, lootId: item.id });
    this.io.emit(S2C.LOOT_SPAWNED, { items: [item] });
    return item;
  }
};
