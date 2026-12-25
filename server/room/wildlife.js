// server/room/wildlife.js
// Fauna silvestre: aparición, IA, daño y serialización.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import {
  WATER_LEVEL,
  PLAYER_RADIUS,
  WILDLIFE_TYPES,
  stepCharacterPhysics,
  hasLineOfSight,
  GAME_PHASE,
  PLAYER_STATE,
  WILDLIFE_STATE
} from '../../shared/mapData.js';
import { normalizeAngle } from './constants.js';
import { S2C, quantize } from '../../shared/protocol.js';

export const wildlifeMethods = {
  spawnInitialWildlife(rng) {
    this.wildlife.clear();
    this.nextAnimalId = 1;

    // Uno de cada tres sitios de chigüiro es de una danta (aquí y no en el generador: el mapa y su semilla no cambian)
    let capybaras = 0;
    for (const sp of this.map.wildlifeSpawns) {
      const species = sp.species === 'capybara' && capybaras++ % 3 === 2 ? 'tapir' : sp.species;
      this.spawnAnimal(species, sp.x, sp.y, sp.z, rng);
    }
  },

  /**
   * Un animal de `species` (WILDLIFE_TYPES) en (x, y, z); el cóndor vuela y da vueltas a esa altura. Lo ven los clientes
   * en la siguiente sincronización de fauna.
   * @returns {any} el animal, o null si la especie no existe
   */
  spawnAnimal(species, x, y, z, rng = Math.random) {
    const spec = WILDLIFE_TYPES[species];
    if (!spec) return null;
    const sp = { species, x, y, z };
    const id = `animal_${this.nextAnimalId++}`;
    const animal = {
      id,
      species: sp.species,
      alive: true,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      radius: spec.radius,
      height: spec.height,
      x: sp.x,
      y: sp.y,
      z: sp.z,
      vy: 0,
      onGround: sp.species !== 'condor',
      yaw: rng() * Math.PI * 2,
      aiState: WILDLIFE_STATE.PEACEFUL,
      pose: sp.species === 'condor' ? 'soar' : 'wander',
      animPhase: rng() * 6.28,
      homeX: sp.x,
      homeZ: sp.z,
      orbitAngle: rng() * Math.PI * 2,
      orbitRadius: 55 + rng() * 45,
      baseAlt: sp.y,
      nextStateAt: Date.now() + 1500 + rng() * 3000,
      targetId: null,
      hostileUntil: 0,
      fleeFromX: 0,
      fleeFromZ: 0,
      fleeUntil: 0,
      lastAttackAt: 0,
      stuckRefX: sp.x,
      stuckRefZ: sp.z,
      stuckTimer: 0,
      nextSenseAt: 0,
      alertSince: 0,
      alertUntil: 0
    };
    this.wildlife.set(id, animal);
    return animal;
  },

  damageWildlife(animal, amount, attacker, hitPoint) {
    if (!animal.alive || this.phase !== GAME_PHASE.PLAYING) return;
    const now = Date.now();
    const spec = WILDLIFE_TYPES[animal.species];
    animal.hp = Math.max(0, animal.hp - amount);

    this.io.emit(S2C.WILDLIFE_HIT, {
      animalId: animal.id,
      species: animal.species,
      speciesName: spec?.name || animal.species,
      attackerId: attacker ? attacker.id : null,
      damage: amount,
      hp: animal.hp,
      maxHp: animal.maxHp,
      hitPoint
    });

    if (animal.hp <= 0) {
      animal.alive = false;
      const drops = spec?.lootDrop || ['medkit', 'ammo'];
      this.spawnDroppedLootList(drops, animal.x, animal.y, animal.z);
      this.io.emit(S2C.WILDLIFE_KILLED, {
        animalId: animal.id,
        species: animal.species,
        speciesName: spec?.name || animal.species,
        killerId: attacker ? attacker.id : null,
        killerName: attacker ? attacker.name : 'Desconocido'
      });
      return;
    }

    if ((spec?.behavior === 'predator' || spec?.behavior === 'defensive') && attacker) {
      this.aggroWildlife(animal, attacker, now);
    } else if (spec?.behavior === 'timid' && attacker) {
      this.scareWildlife(animal, attacker.x, attacker.z, now, 8000);
    } else if (spec?.behavior === 'aerial') {
      animal.orbitRadius = Math.min(165, animal.orbitRadius + 20);
    }
  },

  /** El animal va por `target` (avisa a los clientes la primera vez). */
  aggroWildlife(animal, target, now) {
    const spec = WILDLIFE_TYPES[animal.species];
    const wasHostile = animal.aiState === WILDLIFE_STATE.HOSTILE;
    animal.aiState = WILDLIFE_STATE.HOSTILE;
    animal.pose = 'run';
    animal.targetId = target.id;
    animal.hostileUntil = now + (spec.hostileMs ?? 18000);
    animal.alertSince = 0;
    if (!wasHostile) {
      this.io.emit(S2C.WILDLIFE_AGGRO, {
        animalId: animal.id,
        species: animal.species,
        speciesName: spec.name,
        targetId: target.id,
        x: animal.x,
        y: animal.y,
        z: animal.z
      });
    }
  },

  /** El animal sale corriendo en dirección contraria a (x, z) durante `ms`. */
  scareWildlife(animal, x, z, now, ms) {
    animal.aiState = WILDLIFE_STATE.FLEEING;
    animal.pose = 'run';
    animal.fleeFromX = x;
    animal.fleeFromZ = z;
    animal.fleeUntil = now + ms;
    animal.alertSince = 0;
  },

  /** El animal se queda quieto mirando hacia (x, z); la postura 'alert' dura hasta `alertUntil`. */
  alertWildlife(animal, x, z, now, ms) {
    animal.pose = 'alert';
    animal.yaw = Math.atan2(x - animal.x, z - animal.z);
    animal.alertUntil = now + ms;
    animal.nextStateAt = Math.max(animal.nextStateAt, animal.alertUntil);
  },

  /**
   * Un ruido fuerte en (x, z): disparo sin silenciador (loudness 1) o explosión (2). Los depredadores van por quien lo
   * hizo si fue cerca y, si no, se ponen en alerta; los demás huyen; el cóndor abre su vuelo. Un animal que ya persigue
   * a alguien no cambia de presa.
   * @param {any} source jugador que hizo el ruido, o null
   */
  wildlifeHearNoise(x, z, source, loudness = 1, now = Date.now()) {
    if (this.phase !== GAME_PHASE.PLAYING) return;
    for (const animal of this.wildlife.values()) {
      if (!animal.alive || animal.aiState === WILDLIFE_STATE.HOSTILE) continue;
      const spec = WILDLIFE_TYPES[animal.species];
      if (!spec?.hearRange) {
        if (spec?.behavior === 'aerial' && Math.hypot(animal.x - x, animal.z - z) < 90 * loudness) {
          animal.orbitRadius = Math.min(165, animal.orbitRadius + 6);
        }
        continue;
      }
      const d = Math.hypot(animal.x - x, animal.z - z);
      if (d > spec.hearRange * loudness) continue;
      if (spec.behavior === 'predator') {
        const canChase = source && source.alive && source.state === PLAYER_STATE.GROUND;
        if (canChase && d <= spec.noiseAggroRange * loudness) this.aggroWildlife(animal, source, now);
        else if (animal.aiState === WILDLIFE_STATE.PEACEFUL) this.alertWildlife(animal, x, z, now, 3500);
      } else {
        this.scareWildlife(animal, x, z, now, 7000);
      }
    }
  },

  /**
   * Lo que el animal nota a su alrededor (cada 300 ms, en calma): al jugador más cercano que esté a pie. Agachado se le
   * puede acercar a la mitad de la distancia.
   */
  senseWildlifeThreat(animal, spec, now) {
    let nearest = null;
    let nearestD = Infinity;
    for (const p of this.players.values()) {
      if (!p.alive || p.state !== PLAYER_STATE.GROUND || Math.abs(p.y - animal.y) > 12) continue;
      const d = Math.hypot(p.x - animal.x, p.z - animal.z) / (p.isCrouching ? 0.5 : 1);
      if (d < nearestD) {
        nearestD = d;
        nearest = p;
      }
    }
    const fights = spec.behavior === 'predator' || spec.behavior === 'defensive';
    if (nearest && fights && nearestD <= spec.chargeRange) {
      this.aggroWildlife(animal, nearest, now);
    } else if (nearest && spec.fleeRange && nearestD <= spec.fleeRange) {
      this.scareWildlife(animal, nearest.x, nearest.z, now, 6000);
    } else if (nearest && nearestD <= spec.alertRange) {
      animal.alertSince ||= now;
      if (fights && now - animal.alertSince >= spec.alertPatienceMs) this.aggroWildlife(animal, nearest, now);
      else this.alertWildlife(animal, nearest.x, nearest.z, now, 700);
    } else {
      animal.alertSince = 0;
    }
  },

  updateWildlife(dt, now) {
    for (const animal of this.wildlife.values()) {
      if (!animal.alive) continue;
      const spec = WILDLIFE_TYPES[animal.species];
      if (!spec) continue;

      if (spec.behavior === 'aerial') {
        animal.orbitAngle += (spec.walkSpeed / animal.orbitRadius) * dt;
        const nextX = animal.homeX + Math.cos(animal.orbitAngle) * animal.orbitRadius;
        const nextZ = animal.homeZ + Math.sin(animal.orbitAngle * 0.85) * animal.orbitRadius;
        animal.yaw = Math.atan2(nextX - animal.x, nextZ - animal.z);
        animal.x = nextX;
        animal.z = nextZ;
        const minSafeAlt = this.map.getGroundHeightAt(animal.x, animal.z) + 28;
        animal.y = Math.max(minSafeAlt, animal.baseAlt + Math.sin(animal.orbitAngle * 2) * 3.5);
        animal.animPhase += dt * 3.2;
        continue;
      }

      if (animal.aiState === WILDLIFE_STATE.HOSTILE) {
        const target = animal.targetId ? this.players.get(animal.targetId) : null;
        if (!target || !target.alive || target.state !== PLAYER_STATE.GROUND || now > animal.hostileUntil) {
          animal.aiState = WILDLIFE_STATE.PEACEFUL;
          animal.pose = 'wander';
          animal.targetId = null;
        } else {
          const dx = target.x - animal.x;
          const dz = target.z - animal.z;
          const horizDist = Math.hypot(dx, dz);
          const contactReach = spec.attackRange + PLAYER_RADIUS;

          const animalMouth = { x: animal.x, y: animal.y + animal.height * 0.65, z: animal.z };
          const targetBody = { x: target.x, y: target.y + 0.9, z: target.z };
          const canReachTarget =
            horizDist <= contactReach &&
            Math.abs(target.y - animal.y) <= 1.8 &&
            hasLineOfSight(this.map, animalMouth, targetBody, 0.08);

          if (canReachTarget) {
            animal.yaw = Math.atan2(dx, dz);
            animal.pose = 'attack';
            if (now - animal.lastAttackAt >= spec.attackCooldownMs) {
              animal.lastAttackAt = now;
              this.io.emit(S2C.WILDLIFE_ATTACK, {
                animalId: animal.id,
                species: animal.species,
                targetId: target.id,
                x: animal.x,
                y: animal.y,
                z: animal.z
              });
              this.damagePlayer(target, spec.attackDamage, null, animal.species, false, null, animal);
            }
          } else {
            const wp = this.resolveRiverCrossingWaypoint(animal.x, animal.z, target.x, target.z);
            const steered = this.steerWithWhiskers(
              animal,
              Math.atan2(wp.x - animal.x, wp.z - animal.z),
              3.2,
              animal.radius
            );
            animal.yaw = steered.yaw;
            animal.pose = 'run';
            if (steered.shouldJump && animal.onGround) {
              animal.vy = 7.4;
              animal.onGround = false;
            }
            stepCharacterPhysics(
              this.map,
              animal,
              Math.sin(animal.yaw) * spec.runSpeed,
              Math.cos(animal.yaw) * spec.runSpeed,
              dt,
              22,
              animal.radius,
              animal.height
            );
            animal.animPhase += dt * 14;

            animal.stuckTimer += dt;
            if (animal.stuckTimer >= 1.2) {
              if (Math.hypot(animal.x - animal.stuckRefX, animal.z - animal.stuckRefZ) < 0.45 && animal.onGround) {
                animal.vy = 7.4;
                animal.onGround = false;
                animal.yaw += Math.PI * 0.65;
              }
              animal.stuckRefX = animal.x;
              animal.stuckRefZ = animal.z;
              animal.stuckTimer = 0;
            }
          }
          const minG = this.map.getGroundHeightAt(animal.x, animal.z, animal.y);
          if (animal.y < minG) animal.y = minG;
          continue;
        }
      }

      if (animal.aiState === WILDLIFE_STATE.FLEEING) {
        if (now > animal.fleeUntil) {
          animal.aiState = WILDLIFE_STATE.PEACEFUL;
          animal.pose = 'wander';
        } else {
          const steered = this.steerWithWhiskers(
            animal,
            Math.atan2(animal.x - animal.fleeFromX, animal.z - animal.fleeFromZ),
            3.0,
            animal.radius
          );
          animal.yaw = steered.yaw;
          animal.pose = 'run';
          stepCharacterPhysics(
            this.map,
            animal,
            Math.sin(animal.yaw) * spec.runSpeed,
            Math.cos(animal.yaw) * spec.runSpeed,
            dt,
            22,
            animal.radius,
            animal.height
          );
          animal.animPhase += dt * 15;
          const minG = this.map.getGroundHeightAt(animal.x, animal.z, animal.y);
          if (animal.y < minG) animal.y = minG;
          continue;
        }
      }

      if (spec.alertRange && now >= animal.nextSenseAt && this.phase === GAME_PHASE.PLAYING) {
        animal.nextSenseAt = now + 300;
        this.senseWildlifeThreat(animal, spec, now);
        if (animal.aiState !== WILDLIFE_STATE.PEACEFUL) continue; // embiste o huye desde el siguiente tick
      }
      // Fin de la alerta: vuelve a lo suyo
      if (animal.pose === 'alert' && now >= animal.alertUntil) animal.nextStateAt = now;

      if (now >= animal.nextStateAt) {
        const roll = Math.random();
        if (roll < 0.48) {
          animal.pose = 'wander';
          const distHome = Math.hypot(animal.x - animal.homeX, animal.z - animal.homeZ);
          if (distHome > 38) {
            animal.yaw = Math.atan2(animal.homeX - animal.x, animal.homeZ - animal.z) + (Math.random() - 0.5) * 0.8;
          } else {
            animal.yaw = normalizeAngle(animal.yaw + (Math.random() - 0.5) * 2.2);
          }
          animal.nextStateAt = now + 2600 + Math.random() * 2800;
        } else if (roll < 0.8) {
          animal.pose = 'graze';
          animal.nextStateAt = now + 2200 + Math.random() * 2600;
        } else {
          animal.pose = 'rest';
          animal.nextStateAt = now + 2500 + Math.random() * 3000;
        }
      }

      if (animal.pose === 'wander') {
        const nextX = animal.x + Math.sin(animal.yaw) * 3.0;
        const nextZ = animal.z + Math.cos(animal.yaw) * 3.0;
        if (this.map.getGroundHeightAt(nextX, nextZ) < WATER_LEVEL - 0.2) {
          animal.yaw = normalizeAngle(animal.yaw + Math.PI * 0.75);
        }
        const steered = this.steerWithWhiskers(animal, animal.yaw, 2.8, animal.radius);
        animal.yaw = steered.yaw;
        stepCharacterPhysics(
          this.map,
          animal,
          Math.sin(animal.yaw) * spec.walkSpeed,
          Math.cos(animal.yaw) * spec.walkSpeed,
          dt,
          22,
          animal.radius,
          animal.height
        );
        animal.animPhase += dt * 5.5;
      } else {
        stepCharacterPhysics(this.map, animal, 0, 0, dt, 22, animal.radius, animal.height);
        animal.animPhase += dt * 1.8;
      }

      const minG = this.map.getGroundHeightAt(animal.x, animal.z, animal.y);
      if (animal.y < minG) animal.y = minG;
    }
  },

  serializeWildlife() {
    const out = [];
    for (const a of this.wildlife.values()) {
      if (!a.alive) continue;
      out.push({
        id: a.id,
        species: a.species,
        x: quantize(a.x, 2),
        y: quantize(a.y, 2),
        z: quantize(a.z, 2),
        yaw: quantize(a.yaw, 3),
        hp: a.hp,
        maxHp: a.maxHp,
        aiState: a.aiState,
        pose: a.pose,
        animPhase: quantize(a.animPhase, 2)
      });
    }
    return out;
  }
};
