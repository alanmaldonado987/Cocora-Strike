// client/js/world/effects.js
// Efectos por Object Pooling (cero new THREE.* por evento): partículas, trazadoras, astillas de puerta, cristales,
// polvo de derrape, ondas en el agua, curación y disparos.

import { WATER_LEVEL } from '/shared/mapData.js';
import { pinnedTracerStart } from '../player/muzzleProject.js';
import { bulletGravityOf } from '/shared/ballistics.js';

/** Color de las trazadoras en espacio lineal: amarillo de bala (#ffd36b) y, al acertar a alguien, naranja (#ffb030). */
const TRACER_RGB = Object.freeze([1, 0.658, 0.147]);
const TRACER_HIT_RGB = Object.freeze([1, 0.434, 0.025]);

const _pinEnd = { x: 0, y: 0, z: 0 };
const _pinStart = { x: 0, y: 0, z: 0 };
const _head = { x: 0, y: 0, z: 0 };
const _tail = { x: 0, y: 0, z: 0 };
/** Largo de la trazadora en segundos de vuelo: v₀ × 22 ms (16 m a 740 m/s). */
export const TRACER_TRAIL_S = 0.022;
const TRACER_ALPHA = 0.9;
/** Silenciada y subsónica: casi no se ve. */
const TRACER_DIM_ALPHA = 0.18;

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

  /**
   * Trazadora de una bala. Con `flight` > 0 es un segmento corto (TRACER_TRAIL_S de largo) que recorre la parábola de
   * (ox,oy,oz) a (ex,ey,ez) en `flight` segundos con gravedad `grav`; al llegar la punta avisa a onTracerArrive(shot,
   * endIdx) (impacto, hueco y sonido). Sin vuelo (machete, repetición) es la línea entera de antes, 80 ms.
   */
  _acquireTracer(ox, oy, oz, ex, ey, ez, pinLocal = null, flight = 0, grav = 0, alpha = TRACER_ALPHA, shot = null, endIdx = -1, hitPlayer = false) {
    const slot = this.tracerPool[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracerPool.length;
    // Se reutiliza una que aún volaba (más de 128 en el aire): su impacto sale ya, no se pierde
    if (slot.active && !slot.arrived) this._tracerArrive(slot);
    slot.active = true;
    // Trazadora propia en primera persona: refreshPinnedTracers recoloca su inicio cada fotograma tras mover la cámara
    slot.pinned = Boolean(pinLocal);
    if (pinLocal) {
      slot.lx = pinLocal.x;
      slot.ly = pinLocal.y;
      slot.lz = pinLocal.z;
    }
    slot.ox = ox;
    slot.oy = oy;
    slot.oz = oz;
    slot.ex = ex;
    slot.ey = ey;
    slot.ez = ez;
    slot.flight = flight > 0 ? flight : 0;
    slot.grav = grav;
    slot.alpha = alpha;
    slot.t = 0;
    slot.shot = shot;
    slot.endIdx = endIdx;
    slot.arrived = false;
    slot.ttl = 0.08;
    slot.maxTtl = 0.08;
    // Amarillo cálido de trazadora real (#ffd36b); al dar a un jugador, más naranja e intenso (#ffb030). Espacio lineal
    const c = hitPlayer ? TRACER_HIT_RGB : TRACER_RGB;
    slot.r = c[0];
    slot.g = c[1];
    slot.b = c[2];
    if (slot.flight > 0) this._writeFlyingTracer(slot);
    else {
      this.writeTracer(slot, ox, oy, oz, ex, ey, ez, alpha);
      this._tracerArrive(slot);
    }
    this.tracerLines.visible = true;
  },

  /** Punto de la parábola de la trazadora `time` s después de salir (exacta: pasa por la salida y por el impacto). */
  _tracerPoint(slot, time, out) {
    const k = time / slot.flight;
    out.x = slot.ox + (slot.ex - slot.ox) * k;
    out.y = slot.oy + (slot.ey - slot.oy) * k + 0.5 * slot.grav * time * (slot.flight - time);
    out.z = slot.oz + (slot.ez - slot.oz) * k;
    return out;
  },

  /** Escribe el segmento viajero: cola en t − TRACER_TRAIL_S, punta en t (sin pasar del impacto). */
  _writeFlyingTracer(slot) {
    const head = Math.min(slot.t, slot.flight);
    const tail = Math.min(Math.max(0, slot.t - TRACER_TRAIL_S), slot.flight);
    this._tracerPoint(slot, tail, _tail);
    this._tracerPoint(slot, head, _head);
    this.writeTracer(slot, _tail.x, _tail.y, _tail.z, _head.x, _head.y, _head.z, slot.alpha);
  },

  _tracerArrive(slot) {
    slot.arrived = true;
    const shot = slot.shot;
    slot.shot = null;
    if (shot) this.onTracerArrive?.(shot, slot.endIdx);
  },

  /**
   * Un fotograma de las trazadoras (un solo LineSegments): las viajeras avanzan y, al llegar la punta, disparan su
   * impacto; las de línea entera se desvanecen. Sin asignaciones.
   * @param {number} dt
   */
  updateTracers(dt) {
    let anyTracer = false;
    const col = this.tracerColAttr;
    for (let i = 0; i < this.tracerPool.length; i++) {
      const t = this.tracerPool[i];
      if (!t.active) continue;
      if (t.flight > 0) {
        t.t += dt;
        if (!t.arrived && t.t >= t.flight) this._tracerArrive(t);
        if (t.t - TRACER_TRAIL_S >= t.flight) {
          this.clearTracer(t);
          continue;
        }
        this._writeFlyingTracer(t);
        anyTracer = true;
        continue;
      }
      t.ttl -= dt;
      if (t.ttl <= 0) {
        this.clearTracer(t);
      } else {
        const alpha = t.alpha * (t.ttl / t.maxTtl);
        col.setW(t.index * 2, alpha);
        col.setW(t.index * 2 + 1, alpha);
        col.needsUpdate = true;
        anyTracer = true;
      }
    }
    this.tracerLines.visible = anyTracer;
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
      _pinEnd.x = t.ex;
      _pinEnd.y = t.ey;
      _pinEnd.z = t.ez;
      _pinStart.x = t.lx;
      _pinStart.y = t.ly;
      _pinStart.z = t.lz;
      pinnedTracerStart(eye, forward, up, liveMuzzle, _pinEnd, adsBlend, _pinStart, _pinStart);
      t.ox = _pinStart.x;
      t.oy = _pinStart.y;
      t.oz = _pinStart.z;
      if (t.flight > 0) this._writeFlyingTracer(t);
      else pos.setXYZ(t.index * 2, _pinStart.x, _pinStart.y, _pinStart.z);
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

  /**
   * Soplo del segundo salto: un aro claro que se abre bajo los pies y sube un poco detrás del jugador.
   * Va en el aire, así que no usa el polvo del suelo (spawnSlideDust), que ahí no se distingue.
   */
  spawnAirJumpPuff(x, y, z) {
    const n = 10;
    const turn = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const ang = turn + (i / n) * Math.PI * 2;
      const out = 2.2 + Math.random() * 0.6;
      this._acquireParticle(
        x + Math.cos(ang) * 0.18,
        y + 0.05,
        z + Math.sin(ang) * 0.18,
        Math.cos(ang) * out,
        // Sube detrás del jugador (que sale a 9,4 m/s): si se queda donde nació, a la décima de segundo ya está un
        // metro por debajo de los pies y fuera de la pantalla en tercera persona
        4.2 + Math.random() * 0.8,
        Math.sin(ang) * out,
        this.poolMats.waterFoam,
        0.45,
        7,
        0.9,
        1.3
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
   * Trazadoras de un disparo (y de sus perdigones).
   * @param {{x:number,y:number,z:number}} origin inicio de la trazadora
   * @param {{x:number,y:number,z:number}|null} endPoint impacto
   * @param {boolean} [hitPlayer]
   * @param {{x:number,y:number,z:number}[]|null} [extraEnds] perdigones
   * @param {{x:number,y:number,z:number}|null} [pinLocal] trazadora propia en primera persona: su inicio en coordenadas
   *   de la cámara del disparo (muzzleProject.toViewLocal); refreshPinnedTracers lo sigue con la cámara y el arma
   * @param {{ muzzleVelocity?: number, bulletGravity?: number } | null} [spec] arma: con velocidad, la trazadora viaja
   * @param {boolean} [dim] silenciada y subsónica: apenas se ve
   * @param {any} [shot] lo que se pasa a onTracerArrive al llegar (el SHOT_FIRED); null = el impacto lo dibuja quien llama
   */
  spawnShotFX(origin, endPoint, hitPlayer = false, extraEnds = null, pinLocal = null, spec = null, dim = false, shot = null) {
    const v = spec?.muzzleVelocity || 0;
    const grav = v > 0 ? bulletGravityOf(spec) : 0;
    const alpha = dim ? TRACER_DIM_ALPHA : TRACER_ALPHA;
    if (endPoint) {
      const flight = v > 0 ? Math.hypot(endPoint.x - origin.x, endPoint.y - origin.y, endPoint.z - origin.z) / v : 0;
      this._acquireTracer(origin.x, origin.y, origin.z, endPoint.x, endPoint.y, endPoint.z, pinLocal, flight, grav, alpha, shot, -1, hitPlayer);
    }
    if (extraEnds && extraEnds.length > 0) {
      for (let i = 0; i < extraEnds.length; i++) {
        const ep = extraEnds[i];
        if (!ep) continue;
        const flight = v > 0 ? Math.hypot(ep.x - origin.x, ep.y - origin.y, ep.z - origin.z) / v : 0;
        this._acquireTracer(origin.x, origin.y, origin.z, ep.x, ep.y, ep.z, pinLocal, flight, grav, alpha, shot, i, hitPlayer);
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
