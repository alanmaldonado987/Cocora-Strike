// server/room/combat.js
// Combate autoritativo: disparos, impactos, daño, eliminaciones y condición de victoria.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { buildDeathCrateContents } from '../../shared/crate.js';
import {
  WEAPONS,
  hasLineOfSight,
  GAME_PHASE,
  PLAYER_STATE,
  WILDLIFE_STATE,
  MOVE_MODE,
  DEPLOY_CONFIG
} from '../../shared/mapData.js';
import { resolveRewindTime } from './lagCompensation.js';
import { VEHICLE_TYPES, seatCanShoot } from '../../shared/vehicles.js';
import { rayHitsBody, hitboxPoseOf, coverBodyDrop } from '../../shared/hitbox.js';
import { isAlly, TEAM_ROUND_STATE } from '../../shared/teamMode.js';
import { S2C } from '../../shared/protocol.js';
import { isShotSuppressed } from '../../shared/suppressor.js';
import { absorbWithArmor } from '../../shared/armor.js';
import { absorbWithShield, shieldCovers, shieldCoversZone, shieldPoseOf, shieldStopsSource, shieldWearOf } from '../../shared/shield.js';
import { shotSpread, pelletOffset } from '../../shared/spread.js';
import { hasAltFire, noteShot, shotCadenceOk, shotRounds, triangleDirs } from '../../shared/fireModes.js';
import { coverPeekPart } from '../../shared/physics/cover.js';
import { meleeSwing, noteMeleeSwing } from '../../shared/melee.js';
import { activeDrink, drinkDamage } from '../../shared/drinks.js';
import { SIM_DT, MOVEMENT_CONFIG } from '../../shared/config.js';

const _body = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, pose: 'stand' };
// Perdigones: ejes del disparo y dirección de cada uno (reutilizados)
const _pelletRight = { x: 1, y: 0, z: 0 };
const _pelletUp = { x: 0, y: 1, z: 0 };
const _pelletUV = { u: 0, v: 0 };
const _pelletDir = { x: 0, y: 0, z: 1 };
/** Margen (ms) con que se acepta un disparo justo al terminar de sacar el arma: el vaivén de la red entre el cambio y el tiro. */
const DRAW_NET_MARGIN_MS = 80;
const _peekPart = { dx: 0, dz: 0, minY: 0, maxY: 0, r: 0 };
const _coverEye = { dx: 0, dz: 0, minY: 0, maxY: 0, r: 0 };
const _triangleDirs = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];

/** Dónde lleva el escudo un jugador (shared/shield.js): lo mismo que dibujan los clientes. */
function shieldPoseOfPlayer(p) {
  return shieldPoseOf({
    equipped: p.equipped,
    state: p.state,
    prone: Boolean(p.isProne) || p.moveMode === MOVE_MODE.DIVE,
    swimming: Boolean(p.isSwimming),
    healing: p.healingUntil > Date.now(),
    reviving: Boolean(p.reviving),
    emote: Boolean(p.emote),
    drone: Boolean(p.droneControl)
  });
}

/** Posición horizontal (x, z) del origen del daño, redondeada al cm; null si no hay (tormenta, caída...). */
function damageSourceXZ(src) {
  if (!src || !Number.isFinite(src.x) || !Number.isFinite(src.z)) return null;
  return { x: Math.round(src.x * 100) / 100, z: Math.round(src.z * 100) / 100 };
}

/**
 * Blanco fijado del Javelin (lockOn): punto finito dentro del alcance [minRange, range] que el tirador ve desde los
 * ojos. Si además apunta a un jugador vivo cerca de ese punto, el misil lo persigue (lockId). Sin blanco válido no se
 * dispara: como en CoD, el Javelin no tira sin fijar.
 */
export function sanitizeLockTarget(room, shooter, payload, wSpec) {
  const t = payload?.target;
  if (!t || ![t.x, t.y, t.z].every(Number.isFinite)) return null;
  const eye = { x: shooter.x, y: shooter.y + room.getParticipantEyeHeight(shooter), z: shooter.z };
  const dist = Math.hypot(t.x - eye.x, t.y - eye.y, t.z - eye.z);
  if (dist < (wSpec.minRange || 0) * 0.8 || dist > wSpec.range * 1.05) return null;
  // Se ve desde los ojos (el punto fijado suele estar sobre una superficie: se mira hasta medio metro antes)
  const back = Math.max(0, dist - 0.6) / dist;
  const near = { x: eye.x + (t.x - eye.x) * back, y: eye.y + (t.y - eye.y) * back, z: eye.z + (t.z - eye.z) * back };
  if (!hasLineOfSight(room.map, eye, near, 0.05)) return null;
  const out = { x: t.x, y: t.y, z: t.z, lockId: null };
  const locked = typeof payload.lockId === 'string' ? room.players.get(payload.lockId) : null;
  if (locked && locked.alive && locked.id !== shooter.id && Math.hypot(locked.x - t.x, locked.z - t.z) < 6) out.lockId = locked.id;
  // También un vehículo (el helicóptero, sobre todo): el misil lo persigue
  const veh = !locked && typeof payload.lockId === 'string' ? room.vehicles?.get(payload.lockId) : null;
  if (veh && !veh.destroyedAt && veh.id !== shooter.vehicleId && Math.hypot(veh.x - t.x, veh.y - t.y, veh.z - t.z) < 8) out.lockId = veh.id;
  // Un dron en el aire (no uno propio): el Javelin lo persigue y lo derriba (server/room/drones.js)
  const drone = !out.lockId && typeof payload.lockId === 'string' ? room.drones?.get(payload.lockId) : null;
  if (drone && drone.owner !== shooter.id && Math.hypot(drone.x - t.x, drone.y - t.y, drone.z - t.z) < 14) out.lockId = drone.id;
  return out;
}

/** Lo que puede separarse el origen del disparo de donde el servidor tiene al jugador estando quieto (m). */
export const SHOT_ORIGIN_BASE = 2.1;
/** Tiempo (s) de pasos que el cliente ya dio y aún no llegaron cuando sale el disparo (manda pasos cada ~33 ms). */
const SHOT_ORIGIN_NET_SEC = 0.12;
const SHOT_ORIGIN_MAX = 8;

/**
 * Hasta cuánto (m) se acepta el origen del disparo que manda el cliente. El cliente va por delante del servidor: los
 * pasos que ya mandó y siguen en cola (hasta ~150 ms en marcha normal, más tras un atasco de la red) y los que aún no
 * mandó. Corriendo eso son metros. Con un margen fijo de 2,1 m el origen se descartaba al correr y la bala salía en
 * paralelo desde la posición vieja: no daba aunque la cruz estuviera sobre el rival. El margen crece con el tiempo que
 * lleva de adelanto y con lo rápido que va; quieto es el de siempre.
 * @param {any} shooter
 * @param {number} [vehicleSpeed] velocidad del vehículo en el que va (m/s)
 */
export function shotOriginSlack(shooter, vehicleSpeed = 0) {
  if (shooter.isBot) return SHOT_ORIGIN_BASE;
  const queued = (shooter.inputQueue?.length || 0) * SIM_DT;
  const speed = Math.max(
    Math.hypot(shooter.vx || 0, shooter.vy || 0, shooter.vz || 0),
    queued > 0 ? MOVEMENT_CONFIG.sprintSpeed : 0, // los pasos en cola pueden ser de arrancar a correr
    Math.abs(vehicleSpeed) || 0
  );
  return Math.min(SHOT_ORIGIN_MAX, SHOT_ORIGIN_BASE + speed * (queued + SHOT_ORIGIN_NET_SEC));
}

export const combatMethods = {
  handleShoot(socketId, payload) {
    if (this.phase !== GAME_PHASE.PLAYING) return;
    const shooter = this.players.get(socketId);
    if (!shooter || !shooter.alive) return;
    if (shooter.isSwimming) return; // nadando el arma va guardada
    if (shooter.emote || shooter.emotePending) this.stopEmote(shooter); // disparar corta el baile (y el pedido)
    if (!payload || !payload.origin || !payload.dir) return;
    if (shooter.state === PLAYER_STATE.VEHICLE) {
      // Desde un vehículo: solo pasajeros con asiento de tiro, hacia fuera por su ventana y sin armas emplazadas
      const veh = this.vehicleOf(shooter);
      const d = payload.dir;
      const len = Math.hypot(d.x || 0, d.y || 0, d.z || 0) || 1;
      if (!veh || veh.destroyedAt || WEAPONS[shooter.equipped]?.deploy) return;
      if (!seatCanShoot(VEHICLE_TYPES[veh.type], shooter.seat, veh.heading, Math.atan2(d.x || 0, d.z || 0), Math.asin(Math.max(-1, Math.min(1, (d.y || 0) / len))))) return;
    } else if (shooter.state !== PLAYER_STATE.GROUND) return;

    // Armas emplazadas (la M2): solo con el montaje hecho
    let aimTarget = null;
    const wSpec = WEAPONS[shooter.equipped];
    if (wSpec?.lockOn && !shooter.isBot) {
      aimTarget = sanitizeLockTarget(this, shooter, payload, wSpec);
      if (!aimTarget) return;
    }
    if (wSpec?.deploy) {
      if (shooter.moveMode !== MOVE_MODE.DEPLOYED) return;
      if ((shooter.deployTimer || 0) < DEPLOY_CONFIG.setupSec * DEPLOY_CONFIG.serverSetupFraction) return;
    }

    if (shooter.healingUntil > 0) {
      this.cancelHealForPlayer(shooter);
    }
    if (shooter.reviving) this.cancelRevive(shooter); // disparar suelta al aliado que se revivía
    shooter.suppressorFitted = payload.sup === true;
    const alt = payload.alt === true && hasAltFire(wSpec);
    shooter.adsShot = payload.ads === true;
    this.executeAuthoritativeShot(shooter, payload.origin, payload.dir, shooter.equipped, 1.0, payload.viewTime, aimTarget, payload.cookMs || 0, alt);
  },

  // viewTime: instante (hora del servidor) en que el tirador veía a los demás; los bots no lo usan.
  // aimTarget (opcional, bots): punto al que apuntan los lanzables y morteros con tiro parabólico
  // cookMs (opcional): tiempo sin seguro de un lanzable cocinable antes de soltarlo
  // alt: disparo alterno (tres balas en triángulo, shared/fireModes.js); las ráfagas son disparos sueltos seguidos
  executeAuthoritativeShot(shooter, rawOrigin, rawDir, weaponId, damageMult = 1.0, viewTime = null, aimTarget = null, cookMs = 0, alt = false) {
    const now = Date.now();
    if (shooter.isBot && shooter.stunnedUntil > now) return; // aturdido por una granada aturdidora
    const rewindTime = shooter.isBot ? null : resolveRewindTime(viewTime, now);
    let wSpec = WEAPONS[weaponId];
    const wState = shooter.weapons[weaponId];
    if (!wSpec || !wState || !wState.unlocked) return;
    // Cuerpo a cuerpo: el golpe que toca de la cadena (shared/melee.js). Su arma lleva el daño y el alcance de la hoja o
    // de los puños y, como cadencia, la espera que dejó el golpe anterior
    const swing = weaponId === 'fists' ? meleeSwing(shooter.weaponSkins?.fists, shooter, now) : null;
    if (swing) wSpec = swing.spec;
    // Escopeta cargando cartucho a cartucho: disparar la interrumpe si ya hay alguno dentro
    if (shooter.reloadingUntil > now && !this.interruptShellReload(shooter, weaponId, now)) return;
    // Cadencia: la normal, la de dentro de una ráfaga o la del disparo alterno
    if (!shotCadenceOk(wSpec, shooter, now, alt)) return;
    // Aún sacando el arma (handleSwitchWeapon); el margen cubre el vaivén de la red
    if (!shooter.isBot && now < (shooter.weaponReadyAt || 0) - DRAW_NET_MARGIN_MS) return;

    const shot = shotRounds(wSpec, alt, wState.mag);
    if (wSpec.magSize > 0) {
      if (wState.mag <= 0) {
        this.startReloadForPlayer(shooter);
        return;
      }
      wState.mag -= shot.rounds;
    }
    noteShot(wSpec, shooter, now, alt);
    if (swing) {
      noteMeleeSwing(shooter, swing.step, now);
      damageMult *= swing.mult;
    }
    // El remate empuja a quien dé (bullets.js applyBulletPlayerHit → melee.js knockBack); solo durante este golpe
    this._meleeKnock = swing && swing.knockback > 0 ? { shooter, speed: swing.knockback } : null;

    const eyeH = this.getParticipantEyeHeight(shooter);
    const expectedOrigin = { x: shooter.x, y: shooter.y + eyeH, z: shooter.z };
    // Asomado por una esquina: los ojos están fuera del borde (shared/physics/cover.js)
    const peekEye = coverPeekPart(shooter, _coverEye);
    if (peekEye) {
      expectedOrigin.x += peekEye.dx;
      expectedOrigin.z += peekEye.dz;
    }
    const originDist = Math.hypot(
      (rawOrigin.x ?? expectedOrigin.x) - expectedOrigin.x,
      (rawOrigin.y ?? expectedOrigin.y) - expectedOrigin.y,
      (rawOrigin.z ?? expectedOrigin.z) - expectedOrigin.z
    );

    let origin = expectedOrigin;
    const riding = shooter.state === PLAYER_STATE.VEHICLE ? this.vehicleOf(shooter) : null;
    const ridingSpeed = riding ? Math.hypot(riding.vx || 0, riding.vy || 0, riding.vz || 0) : 0;
    if (originDist <= shotOriginSlack(shooter, ridingSpeed) && hasLineOfSight(this.map, expectedOrigin, rawOrigin, 0.04)) {
      origin = rawOrigin;
    }

    const baseLen = Math.hypot(rawDir.x || 0, rawDir.y || 0, rawDir.z || 0) || 1;
    const baseDir = {
      x: (rawDir.x || 0) / baseLen,
      y: (rawDir.y || 0) / baseLen,
      z: (rawDir.z || 0) / baseLen
    };
    // Pegado a una pared, un cliente antiguo podía mandar la dirección desde la boca del arma (metida en la pared)
    // hacia un punto que quedaba detrás: la bala salía hacia atrás. Nunca se dispara a espaldas de quien dispara.
    if (!shooter.isBot && Number.isFinite(shooter.yaw)) {
      const fx = Math.sin(shooter.yaw);
      const fz = Math.cos(shooter.yaw);
      const horiz = Math.hypot(baseDir.x, baseDir.z);
      if (horiz > 0.2 && (baseDir.x * fx + baseDir.z * fz) / horiz < -0.2) {
        baseDir.x = fx * horiz;
        baseDir.z = fz * horiz;
      }
    }

    // Explosivos lanzables y armas de proyectil (lanzacohetes, Javelin): no son disparos instantáneos
    if (wSpec.throwable) {
      this.throwExplosive(shooter, origin, baseDir, now, aimTarget, cookMs);
      return;
    }
    if (wSpec.projectile) {
      this.launchHeavyProjectile(shooter, origin, baseDir, wSpec, now, aimTarget);
      this.io.emit(S2C.SHOT_FIRED, {
        shooterId: shooter.id,
        weapon: weaponId,
        origin,
        endPoint: origin,
        extraEnds: [],
        hitPlayer: false,
        mag: wState.mag,
        reserveAmmo: shooter.reserveAmmo
      });
      return;
    }

    if (weaponId !== 'fists') {
      for (const animal of this.wildlife.values()) {
        if (!animal.alive || animal.species !== 'capybara') continue;
        if (Math.hypot(animal.x - shooter.x, animal.z - shooter.z) < 16) {
          animal.aiState = WILDLIFE_STATE.FLEEING;
          animal.pose = 'run';
          animal.fleeFromX = shooter.x;
          animal.fleeFromZ = shooter.z;
          animal.fleeUntil = now + 7000;
        }
      }
      for (const other of this.players.values()) {
        if (other.isBot && other.alive && other.id !== shooter.id && other.state === PLAYER_STATE.GROUND && !isAlly(other, shooter)) {
          if (Math.hypot(other.x - shooter.x, other.z - shooter.z) < 42) {
            other.lastAlertedById = shooter.id;
            other.alertedUntil = now + 4500;
          }
        }
      }
    }

    const pelletCount = shot.pellets;
    // Disparo en triángulo: las balas van a sus tres puntas, siempre iguales
    const triangle = alt ? triangleDirs(baseDir, wSpec.altFire.spreadRad, _triangleDirs) : null;
    // Los perdigones los reparte el servidor: al correr, saltar o deslizarse se abren igual que las balas (shared/spread.js)
    const pelletCone = pelletCount > 1 && !triangle ? shotSpread(weaponId, wSpec, {
      speed: Math.hypot(shooter.vx || 0, shooter.vz || 0),
      airborne: shooter.state === PLAYER_STATE.GROUND && shooter.onGround === false,
      sliding: shooter.isSliding,
      crouching: shooter.isCrouching,
      prone: shooter.isProne,
      // Apuntando con la mira, el patrón se cierra (lo manda el cliente en el disparo; los bots, de cadera)
      ads: !shooter.isBot && shooter.adsShot === true
    }) : wSpec.spread;
    // Perdigones en patrón circular (shared/spread.js pelletOffset), en los ejes derecha y arriba del disparo
    const pelletRot = Math.random() * Math.PI * 2;
    if (pelletCount > 1) {
      const h = Math.hypot(baseDir.x, baseDir.z);
      if (h > 1e-4) {
        _pelletRight.x = -baseDir.z / h;
        _pelletRight.y = 0;
        _pelletRight.z = baseDir.x / h;
      } else {
        _pelletRight.x = 1;
        _pelletRight.y = 0;
        _pelletRight.z = 0;
      }
      _pelletUp.x = _pelletRight.y * baseDir.z - _pelletRight.z * baseDir.y;
      _pelletUp.y = _pelletRight.z * baseDir.x - _pelletRight.x * baseDir.z;
      _pelletUp.z = _pelletRight.x * baseDir.y - _pelletRight.y * baseDir.x;
    }
    const tracerEnds = [];
    let anyEntityHit = false;
    this.ensureBulletPool();

    for (let pIdx = 0; pIdx < pelletCount; pIdx++) {
      let dir = baseDir;
      if (triangle) dir = triangle[pIdx];
      else if (pelletCount > 1) {
        pelletOffset(pIdx, pelletCount, pelletCone, pelletRot, Math.random() * 2 - 1, Math.random() * 2 - 1, _pelletUV);
        const px = baseDir.x + _pelletRight.x * _pelletUV.u + _pelletUp.x * _pelletUV.v;
        const py = baseDir.y + _pelletRight.y * _pelletUV.u + _pelletUp.y * _pelletUV.v;
        const pz = baseDir.z + _pelletRight.z * _pelletUV.u + _pelletUp.z * _pelletUV.v;
        const plen = Math.hypot(px, py, pz) || 1;
        _pelletDir.x = px / plen;
        _pelletDir.y = py / plen;
        _pelletDir.z = pz / plen;
        dir = _pelletDir;
      }
      // Bala con tiempo de vuelo (server/room/bullets.js): el primer tick se resuelve ya (a quemarropa, sin retraso) con
      // el rebobinado de latencia; si sigue volando, cae en los ticks siguientes. Aquí vuelve dónde da o dará.
      const end = this.fireBullet(shooter, weaponId, wSpec, damageMult, origin, dir, rewindTime, now);
      if (end.entity) anyEntityHit = true;
      if (pIdx < 5) tracerEnds.push({ x: end.x, y: end.y, z: end.z });
    }

    // La fauna oye el disparo si no va silenciado (server/room/wildlife.js)
    if (shooter.isBot || !isShotSuppressed(shooter.attachments, weaponId, shooter.suppressorFitted)) {
      this.wildlifeHearNoise(origin.x, origin.z, shooter, 1, now);
    }
    this.io.emit(S2C.SHOT_FIRED, {
      shooterId: shooter.id,
      weapon: weaponId,
      origin,
      endPoint: tracerEnds[0] || origin,
      extraEnds: tracerEnds.slice(1),
      hitPlayer: anyEntityHit,
      // Silenciado: los demás lo oyen bajo y de cerca, sin fogonazo
      suppressed: !shooter.isBot && isShotSuppressed(shooter.attachments, weaponId, shooter.suppressorFitted),
      // Golpe de la cadena (0, 1 o 2 = remate): los demás animan ese golpe
      combo: swing ? swing.step : undefined,
      mag: wState.mag,
      reserveAmmo: shooter.reserveAmmo
    });

    // Daño de lo que dio en el primer tick (lo que sigue volando lo aplica updateBullets)
    this.flushBulletHits(now);
    this._meleeKnock = null;

    if (wSpec.magSize > 0 && wState.mag === 0 && shooter.reserveAmmo > 0) {
      this.startReloadForPlayer(shooter);
    }
  },

  intersectRayCylinder(origin, dir, cx, cy, cz, hitRadius, height, maxDist) {
    const ox = origin.x - cx;
    const oz = origin.z - cz;
    const a = dir.x * dir.x + dir.z * dir.z;

    let tEnter = 0.1;
    let tExit = maxDist;

    if (a < 1e-8) {
      if (ox * ox + oz * oz > hitRadius * hitRadius) return null;
    } else {
      const b = 2 * (ox * dir.x + oz * dir.z);
      const c = ox * ox + oz * oz - hitRadius * hitRadius;
      const disc = b * b - 4 * a * c;
      if (disc < 0) return null;

      const sqrtDisc = Math.sqrt(disc);
      const t1 = (-b - sqrtDisc) / (2 * a);
      const t2 = (-b + sqrtDisc) / (2 * a);
      if (t2 < 0.1 || t1 > maxDist) return null;
      tEnter = Math.max(0.1, t1);
      tExit = Math.min(maxDist, t2);
    }

    if (Math.abs(dir.y) < 1e-8) {
      if (origin.y < cy - 0.08 || origin.y > cy + height + 0.08) return null;
    } else {
      let ty1 = (cy - 0.08 - origin.y) / dir.y;
      let ty2 = (cy + height + 0.08 - origin.y) / dir.y;
      if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
      tEnter = Math.max(tEnter, ty1);
      tExit = Math.min(tExit, ty2);
      if (tEnter > tExit) return null;
    }

    if (tEnter < 0.1 || tEnter > maxDist) return null;

    return {
      dist: tEnter,
      point: {
        x: origin.x + dir.x * tEnter,
        y: origin.y + dir.y * tEnter,
        z: origin.z + dir.z * tEnter
      }
    };
  },

  // pos: posición a usar para el objetivo (por defecto la actual; con compensación de latencia, la rebobinada). Quien
  // reanima desde lejos tiene la caja acercada al caído como se dibuja su cuerpo de rodillas (sx, sz: teams.js
  // updateReviveShift; rebobinada con el historial). El cuerpo: cápsulas según la postura (shared/hitbox.js)
  intersectRayPlayer(origin, dir, target, maxDist, pos = target, inflate = 0) {
    const now = pos === target;
    _body.x = pos.x + ((now ? target.reviveShiftX : pos.sx) || 0);
    _body.y = pos.y;
    _body.z = pos.z + ((now ? target.reviveShiftZ : pos.sz) || 0);
    _body.yaw = pos.yaw ?? target.yaw ?? 0;
    _body.pitch = pos.pitch ?? target.pitch ?? 0;
    _body.pose = (now ? null : pos.pose) || hitboxPoseOf(target);
    // Cubierto tras algo bajo: el cuerpo baja hasta quedar a ras de él (o asoma solo la cabeza)
    const inCover = target.coverMode > 0 && !target.downed;
    if (inCover) {
      _body.pose = hitboxPoseOf(target);
      _body.y -= coverBodyDrop(target);
    }
    const hit = rayHitsBody(origin, dir, _body, maxDist, inflate);
    // Asomado por una esquina (shared/physics/cover.js): la cabeza y el hombro salen del borde; es lo único expuesto
    // por ese lado y cuenta como cabeza
    const part = inCover ? coverPeekPart(target, _peekPart) : null;
    const peekHit = part
      ? this.intersectRayCylinder(origin, dir, _body.x + part.dx, pos.y + part.minY, _body.z + part.dz, part.r + inflate, part.maxY - part.minY, maxDist)
      : null;
    if (peekHit && (!hit || peekHit.dist < hit.dist)) {
      const head = peekHit.point.y >= pos.y + part.maxY - 0.3;
      return { ...peekHit, zone: head ? 'head' : 'chest', isHeadshot: head };
    }
    if (!hit) return null;
    return {
      dist: hit.dist,
      point: { x: origin.x + dir.x * hit.dist, y: origin.y + dir.y * hit.dist, z: origin.z + dir.z * hit.dist },
      zone: hit.zone,
      isHeadshot: hit.zone === 'head'
    };
  },

  // sourcePos: de dónde vino el daño (explosión, animal) para el indicador de dirección; por defecto, el atacante
  // zone: dónde dio la bala (shared/hitbox.js); null si no es un tiro
  damagePlayer(victim, amount, attacker, sourceName, isHeadshot = false, hitPoint = null, sourcePos = null, zone = null) {
    if (!victim.alive || this.phase !== GAME_PHASE.PLAYING || amount <= 0) return;
    // Recién abatido: la misma ráfaga no lo remata (abandonar sí cuenta)
    if (victim.downed && sourceName !== 'quit' && Date.now() < victim.downedGraceUntil) return;
    // Campo de pruebas: modo dios (comando `dios`); abandonar sí cuenta
    if (victim.godMode && sourceName !== 'quit') return;
    // Bebida de quien lo recibe (shared/drinks.js): la zona no le quita, o todo le quita menos
    amount = drinkDamage(amount, sourceName, activeDrink(victim, Date.now()));
    if (amount <= 0) return;
    if ((victim.emote || victim.emotePending) && !victim.isDummy) this.stopEmote(victim); // un golpe corta el baile (y el pedido)
    const tm = this.teamMatch;
    if (tm) {
      if (tm.roundState !== TEAM_ROUND_STATE.FIGHTING) return; // entre rondas nadie recibe daño
      // Sin fuego aliado, los compañeros no se hacen daño (el daño propio, p. ej. una granada, sí cuenta)
      if (!tm.config.friendlyFire && attacker && attacker.id !== victim.id && isAlly(attacker, victim)) return;
      if (victim.reviving) this.cancelRevive(victim);
    }

    // Escudo antidisturbios (shared/shield.js): las balas y los machetazos que llegan por su lado los para él
    const from = attacker && attacker.id !== victim.id ? attacker : null;
    const shieldPose = (victim.shield || 0) > 0 ? shieldPoseOfPlayer(victim) : 'none';
    const shieldCovered = Boolean(from) && shieldStopsSource(sourceName) && shieldCoversZone(shieldPose, zone, Boolean(victim.isCrouching || victim.isSliding)) && shieldCovers(victim, from.x, from.z, shieldPose);
    const blocked = absorbWithShield(victim.shield, amount, shieldCovered, shieldWearOf(sourceName));
    victim.shield = blocked.shield;
    // Una explosión no la para, pero si llega por su lado lo gasta
    if (sourceName === 'explosion' && sourcePos && shieldCovers(victim, sourcePos.x, sourcePos.z, shieldPose)) {
      victim.shield = Math.max(0, victim.shield - amount);
      blocked.broke = victim.shield <= 0;
    }
    const shieldHit = Math.round(blocked.absorbed);
    amount = blocked.damage;
    if (shieldHit > 0) isHeadshot = false; // el visor también para el tiro a la cabeza

    // Blindaje: las balas al cuerpo lo gastan primero (la cabeza, las explosiones y el resto van directo a la salud)
    const shield = absorbWithArmor(victim.armor, amount, sourceName, isHeadshot, zone);
    victim.armor = shield.armor;
    const armorHit = shield.absorbed;
    amount = shield.damage;
    const hpBefore = victim.hp;
    victim.hp = Math.max(0, victim.hp - amount);
    victim.hitSeq = (victim.hitSeq || 0) + 1; // el golpe llegó (aunque lo parara el escudo o el muñeco recupere la vida)
    // Muñeco de práctica: muestra el impacto y vuelve a vida completa (nunca cae)
    const dummyHp = victim.hp;
    if (victim.isDummy) victim.hp = victim.maxHp;

    // La vida solo le llega a quien puede verla de cerca y a quien pegó (gameRoom.emitHidingVitals)
    this.emitHidingVitals(S2C.PLAYER_DAMAGED, {
      targetId: victim.id,
      targetName: victim.name,
      attackerId: attacker ? attacker.id : null,
      damage: amount,
      armorDamage: armorHit,
      armor: victim.armor,
      shieldDamage: shieldHit || undefined,
      shield: victim.shield || 0,
      shieldBroken: blocked.broke || undefined,
      hp: dummyHp,
      hpBefore, // la que tenía justo antes (el registro de daño de quien pegó no cuenta lo que sobró)
      maxHp: victim.maxHp,
      isHeadshot,
      zone: zone || undefined,
      source: sourceName,
      hitPoint: hitPoint || { x: victim.x, y: victim.y + 1.1, z: victim.z },
      from: damageSourceXZ(sourcePos || attacker)
    }, victim, ['hp', 'hpBefore', 'armor', 'shield'], attacker);

    if (victim.hp <= 0 && !victim.isDummy) {
      // Modo Equipos con revivir: cae abatido en vez de morir (teams.js)
      if (tm && this.knockDown(victim, attacker, sourceName)) return;
      this.eliminatePlayer(victim, attacker, sourceName);
      this.checkWinCondition();
    }
  },

  /** Muerte definitiva: estado, baja, caja o cuerpo y aviso. Quien llama comprueba después si la partida terminó. */
  eliminatePlayer(victim, attacker, sourceName) {
    const tm = this.teamMatch;
    // Abatido que muere sin que otro lo remate (se desangra, la zona...): la baja es de quien lo tumbó
    if (victim.downed && (!attacker || attacker.id === victim.id) && sourceName !== 'quit' && victim.downedBy) {
      attacker = this.players.get(victim.downedBy.id) || null;
      sourceName = victim.downedBy.source;
    }
    victim.downed = false;
    victim.downedBy = null;
    victim.hp = 0;
    this.clearDrinkEffect(victim); // la bebida no sigue tras morir (ni al reaparecer)
    const aliveBefore = this.getAliveCount();
    const wasInPlane = victim.state === PLAYER_STATE.PLANE;
    // Muere dentro de un vehículo: el cuerpo cae junto a él y el asiento queda libre
    if (victim.state === PLAYER_STATE.VEHICLE) this.exitVehicle(victim, { forced: true });
    victim.alive = false;
    victim.ridingAttraction = null; // ya no sigue la cabina de la rueda ni el carrusel
    victim.isSliding = false;
    victim.isCrouching = false;
    victim.isProne = false;
    if (victim.healingUntil > 0) this.noteHealEnd(victim, 'cancel');
    victim.healingUntil = 0;
    victim.healingItem = null;
    victim.state = PLAYER_STATE.DEAD;
    victim.placement = aliveBefore;

    // Matar a un compañero (con fuego aliado) no cuenta como baja
    if (attacker && attacker.id && attacker.id !== victim.id && this.players.has(attacker.id) && !isAlly(attacker, victim)) {
      attacker.kills += 1;
      // Bono por baja (modo TEST): el Halcón MQ-X (shared/drones.js)
      this.onDroneKillBonus?.(attacker);
    }

    // Caja militar con todo lo que llevaba (shared/crate.js); quien abandona desde el avión no deja nada
    // En el modo Equipos el caído conserva lo suyo (se le puede revivir) y su cuerpo queda para ello
    if (tm?.kind === 'resurgence') this.onResurgenceDeath(victim, attacker, sourceName);
    // Carrera de armas: sube de nivel a quien hizo la baja, sin caja (gunGame.js)
    else if (tm?.kind === 'gungame') this.onGunGameDeath(victim, attacker, sourceName);
    else if (tm) this.onTeamDeath(victim);
    // En el campo de pruebas no quedan cajas: se reaparece con todo (server/room/testField.js)
    else if (!this.testField && !(sourceName === 'quit' && wasInPlane)) {
      this.spawnCrate(buildDeathCrateContents(victim), victim.x, victim.y, victim.z, { ownerName: victim.name });
    }

    let killerLabel = attacker ? attacker.name : 'La Tormenta';
    if (sourceName === 'bear') killerLabel = 'Oso de Anteojos';
    else if (sourceName === 'jaguar') killerLabel = 'Jaguar Colombiano';
    else if (sourceName === 'fall') killerLabel = 'Caída de Altura';
    else if (sourceName === 'drown') killerLabel = this.map?.maleconData ? 'El Río Magdalena' : 'El Río Quindío';
    else if (!attacker && sourceName === 'explosion') killerLabel = 'Una explosión';
    else if (!attacker && sourceName === 'fire') killerLabel = 'El fuego';
    else if (sourceName === 'quit') killerLabel = 'Abandonó la partida';
    else if (!attacker && sourceName === 'vehicle') killerLabel = 'Un vehículo';

    const eliminated = {
      victimId: victim.id,
      victimName: victim.name,
      killerId: attacker ? attacker.id : null,
      killerName: killerLabel,
      reason: sourceName,
      teamKill: tm && attacker ? isAlly(attacker, victim) : undefined,
      // Tu puesto y entre cuántos, para la pantalla de eliminado (en Equipos no hay puesto individual)
      placement: tm ? undefined : victim.placement,
      total: tm ? undefined : [...this.players.values()].filter((p) => !p.spectating && !p.isDummy).length
    };
    // "Vida que le quedó" a quien te eliminó (resumen de la muerte): solo al caído, que pudo no tenerlo cerca
    const killerHp = attacker && attacker.id !== victim.id && attacker.alive && Number.isFinite(attacker.hp) ? attacker.hp : undefined;
    if (killerHp === undefined || victim.isBot || typeof this.io.except !== 'function') {
      this.io.emit(S2C.PLAYER_ELIMINATED, eliminated);
    } else {
      this.io.except([victim.id]).emit(S2C.PLAYER_ELIMINATED, eliminated);
      this.io.to([victim.id]).emit(S2C.PLAYER_ELIMINATED, { ...eliminated, killerHp });
    }
  },

  getAliveCount() {
    let count = 0;
    for (const p of this.players.values()) {
      if (p.alive && !p.spectating && !p.isDummy) count++;
    }
    return count;
  },

  checkWinCondition() {
    if (this.phase !== GAME_PHASE.PLAYING) return;
    // Modo Equipos: la ronda acaba cuando un bando se queda sin nadie en pie
    if (this.teamMatch) {
      this.checkTeamRound();
      return;
    }
    // Campo de pruebas: no termina; quien cae reaparece (updateTestField)
    if (this.testField) return;

    const aliveList = Array.from(this.players.values()).filter((p) => p.alive && !p.spectating && !p.isDummy);
    // En partida libre se termina solo cuando no queda nadie vivo
    if (this.practice ? aliveList.length === 0 : aliveList.length <= 1) this.finishMatch(aliveList[0] || null);
    else this.endMatchIfNoHumans();
  },

  /** Humanos que juegan esta partida (sin bots, muñecos ni quien entró a mitad solo a mirar). */
  matchHumans() {
    return [...this.players.values()].filter((p) => !p.isBot && !p.isDummy && !p.spectating);
  },

  /**
   * Una partida sin humanos no sigue con los bots solos: termina ya (con su GAME_OVER, cuenta para las estadísticas).
   * - Battle Royale y práctica: cuando ya no queda ningún humano en pie (cayeron o salieron a la sala). Gana el bot
   *   vivo con más bajas.
   * - Equipos: cuando todos salieron a la sala (un caído vuelve en la ronda siguiente o lo reviven).
   * Salir a la sala es abandonar (handleForfeit). Si además nadie la está mirando, la sala vuelve enseguida
   * (returnToLobbyIfUnwatched).
   * @returns {boolean} si la terminó
   */
  endMatchIfNoHumans() {
    if (this.phase !== GAME_PHASE.PLAYING || this.testField) return false;
    const humans = this.matchHumans();
    if (this.teamMatch) {
      if (humans.some((p) => !p.leftMatch)) return false;
      if (this.teamMatch.kind === 'resurgence') this.finishResurgence();
      else if (this.teamMatch.kind === 'gungame') this.finishGunGame(null);
      else this.finishTeamMatch();
      return true;
    }
    if (humans.some((p) => p.alive)) return false;
    let winner = null;
    for (const p of this.players.values()) {
      if (p.alive && !p.spectating && !p.isDummy && (!winner || p.kills > winner.kills)) winner = p;
    }
    this.finishMatch(winner);
    return true;
  },

  /** Partida terminada que ya no mira ningún humano (todos salieron a la sala): la sala vuelve sin esperar. */
  returnToLobbyIfUnwatched() {
    if (this.phase !== GAME_PHASE.ENDED) return;
    if (this.matchHumans().every((p) => p.leftMatch)) this.resetToLobby(false);
  },

  /** Fin de la partida (Battle Royale o práctica): fase, ranking y GAME_OVER. */
  finishMatch(winner) {
    if (winner) winner.placement = 1;

    const ranking = Array.from(this.players.values())
      .filter((p) => !p.spectating && !p.isDummy)
      .map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        kills: p.kills,
        // Varios vivos (la partida terminó sin humanos): el ganador primero, el resto detrás en el mismo puesto
        placement: p === winner ? 1 : p.alive ? 2 : p.placement || 99
      }))
      .sort((a, b) => a.placement - b.placement || b.kills - a.kills);

    this.announceGameOver({
      winnerId: winner ? winner.id : null,
      winnerName: winner ? winner.name : 'Nadie',
      winnerKills: winner ? winner.kills : 0,
      ranking
    });
  }
};
