// client/js/world/effects.js
// Efectos por Object Pooling (cero new THREE.* por evento): partículas, trazadoras, astillas de puerta, cristales,
// polvo de derrape, ondas en el agua, curación y disparos.

import { WATER_LEVEL } from '/shared/mapData.js';
import { pinnedTracerStart } from '../player/muzzleProject.js';

const _pinEnd = { x: 0, y: 0, z: 0 };
const _pinStart = { x: 0, y: 0, z: 0 };

export const effectMethods = {
  _acquireParticle(x, y, z, vx, vy, vz, mat, ttl, gravity = 14, scale = 1.0, growRate = 0.0) {
    const slot = this.particlePool[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particlePool.length;
    slot.active = true;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.gravity = gravity;
    slot.growRate = growRate;
    slot.scale = scale;
    slot.ttl = ttl;
    slot.maxTtl = ttl;
    slot.mat = mat;
    slot.x = x;
    slot.y = y;
    slot.z = z;
  },

  _acquireTracer(ox, oy, oz, ex, ey, ez, hitPlayer, pinLocal = null) {
    const slot = this.tracerPool[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracerPool.length;
    slot.active = true;
    // Trazadora propia en primera persona: refreshPinnedTracers recoloca su inicio cada fotograma tras mover la cámara
    slot.pinned = Boolean(pinLocal);
    if (pinLocal) {
      slot.lx = pinLocal.x;
      slot.ly = pinLocal.y;
      slot.lz = pinLocal.z;
    }
    slot.ttl = 0.08;
    slot.maxTtl = 0.08;
    // Mismos colores de antes (#fde047 al impactar a un jugador, #bae6fd si no), en espacio lineal
    if (hitPlayer) {
      slot.r = 0.9823;
      slot.g = 0.7454;
      slot.b = 0.063;
    } else {
      slot.r = 0.491;
      slot.g = 0.7913;
      slot.b = 0.9823;
    }
    this.writeTracer(slot, ox, oy, oz, ex, ey, ez, 0.88);
    this.tracerLines.visible = true;
  },

  /** ¿Hay alguna trazadora propia viva con el inicio pegado a la cámara? */
  anyPinnedTracer() {
    for (let i = 0; i < this.tracerPool.length; i++) if (this.tracerPool[i].active && this.tracerPool[i].pinned) return true;
    return false;
  },

  /**
   * Recoloca el inicio de las trazadoras propias con la cámara de ESTE fotograma (llamar tras mover la cámara y antes de
   * dibujar): desde la boca de ahora o, si no se ve el arma, desde el punto guardado respecto a la cámara
   * (muzzleProject.pinnedTracerStart). El impacto queda fijo. Sin asignaciones.
   * @param {{x:number,y:number,z:number}} eye
   * @param {{x:number,y:number,z:number}} forward
   * @param {{x:number,y:number,z:number}} up
   * @param {{x:number,y:number,z:number}|null} liveMuzzle
   * @param {number} adsBlend
   */
  refreshPinnedTracers(eye, forward, up, liveMuzzle, adsBlend) {
    const pos = this.tracerPosAttr;
    let any = false;
    for (let i = 0; i < this.tracerPool.length; i++) {
      const t = this.tracerPool[i];
      if (!t.active || !t.pinned) continue;
      const a = t.index * 2;
      _pinEnd.x = pos.getX(a + 1);
      _pinEnd.y = pos.getY(a + 1);
      _pinEnd.z = pos.getZ(a + 1);
      _pinStart.x = t.lx;
      _pinStart.y = t.ly;
      _pinStart.z = t.lz;
      pinnedTracerStart(eye, forward, up, liveMuzzle, _pinEnd, adsBlend, _pinStart, _pinStart);
      pos.setXYZ(a, _pinStart.x, _pinStart.y, _pinStart.z);
      any = true;
    }
    if (any) pos.needsUpdate = true;
  },

  spawnDoorBreakFX(x, y, z) {
    for (let i = 0; i < 12; i++) {
      this._acquireParticle(
        x + (Math.random() - 0.5) * 1.1,
        y + (Math.random() - 0.5) * 1.4,
        z + (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 6.5,
        1.5 + Math.random() * 4.0,
        (Math.random() - 0.5) * 6.5,
        this.poolMats.woodSplinter,
        0.55,
        15,
        1.45,
        0
      );
    }
  },

  spawnWindowShatterFX(x, y, z) {
    for (let i = 0; i < 14; i++) {
      this._acquireParticle(
        x + (Math.random() - 0.5) * 1.2,
        y + (Math.random() - 0.5) * 0.9,
        z + (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 5.8,
        0.8 + Math.random() * 3.2,
        (Math.random() - 0.5) * 5.8,
        this.poolMats.glassShard,
        0.48,
        16,
        1.1,
        0
      );
    }
  },

  spawnSlideDust(x, y, z, yaw) {
    const backX = -Math.sin(yaw);
    const backZ = -Math.cos(yaw);
    for (let i = 0; i < 2; i++) {
      this._acquireParticle(
        x + (Math.random() - 0.5) * 0.35,
        y + 0.10,
        z + (Math.random() - 0.5) * 0.35,
        backX * (1.8 + Math.random() * 1.5) + (Math.random() - 0.5) * 1.4,
        0.9 + Math.random() * 1.4,
        backZ * (1.8 + Math.random() * 1.5) + (Math.random() - 0.5) * 1.4,
        this.poolMats.dust,
        0.34,
        12,
        1.15
      );
    }
  },

  spawnWaterRipples(x, z, isMoving = false, intensity = 1.0) {
    const count = isMoving ? 3 : 2;
    const surfY = (this.mapData?.waterLevel ?? WATER_LEVEL) + 0.05;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.22 + Math.random() * 0.38;
      const outSpeed = (isMoving ? 1.45 : 0.75) * intensity;
      this._acquireParticle(
        x + Math.cos(ang) * rad,
        surfY,
        z + Math.sin(ang) * rad,
        Math.cos(ang) * outSpeed,
        isMoving ? (0.45 + Math.random() * 0.85) * intensity : 0.12,
        Math.sin(ang) * outSpeed,
        i === 0 ? this.poolMats.waterFoam : this.poolMats.waterRipple,
        0.42,
        isMoving ? 4.8 : 0.5,
        0.75 * intensity,
        1.65
      );
    }
  },

  spawnHealParticles(x, y, z) {
    for (let i = 0; i < 2; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.25 + Math.random() * 0.32;
      this._acquireParticle(
        x + Math.cos(ang) * rad,
        y + 0.75 + Math.random() * 0.45,
        z + Math.sin(ang) * rad,
        (Math.random() - 0.5) * 0.4,
        1.5 + Math.random() * 0.9,
        (Math.random() - 0.5) * 0.4,
        this.poolMats.healGreen,
        0.58,
        -0.4,
        0.95
      );
    }
  },

  /**
   * @param {{x:number,y:number,z:number}} origin inicio de la trazadora
   * @param {{x:number,y:number,z:number}|null} endPoint impacto
   * @param {boolean} [hitPlayer]
   * @param {{x:number,y:number,z:number}[]|null} [extraEnds] perdigones
   * @param {{x:number,y:number,z:number}|null} [pinLocal] trazadora propia en primera persona: su inicio en coordenadas
   *   de la cámara del disparo (muzzleProject.toViewLocal); refreshPinnedTracers lo sigue con la cámara y el arma
   */
  spawnShotFX(origin, endPoint, hitPlayer = false, extraEnds = null, pinLocal = null) {
    if (endPoint) {
      this._acquireTracer(origin.x, origin.y, origin.z, endPoint.x, endPoint.y, endPoint.z, hitPlayer, pinLocal);
    }
    if (extraEnds && extraEnds.length > 0) {
      for (let i = 0; i < extraEnds.length; i++) {
        const ep = extraEnds[i];
        if (ep) this._acquireTracer(origin.x, origin.y, origin.z, ep.x, ep.y, ep.z, hitPlayer, pinLocal);
      }
    }

    // El impacto (polvo, astillas, chispas o sangre) lo dibuja world/gunFx.js; aquí queda solo como respaldo
    if (endPoint && !this.impactFxExternal) {
      const pCount = hitPlayer ? 6 : 4;
      const mat = hitPlayer ? this.poolMats.hitRed : this.poolMats.sparkGold;
      for (let i = 0; i < pCount; i++) {
        this._acquireParticle(
          endPoint.x,
          endPoint.y,
          endPoint.z,
          (Math.random() - 0.5) * 6,
          Math.random() * 4 + 0.8,
          (Math.random() - 0.5) * 6,
          mat,
          0.28,
          14,
          0.9
        );
      }
    }
  }
};
