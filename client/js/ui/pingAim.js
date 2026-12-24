// client/js/ui/pingAim.js
// Dónde cae una marca (ping): el primer choque del rayo de la mira entre el mundo y lo que se mueve encima, es decir,
// soldados (rivales, compañeros, bots y muñecos), vehículos y objetos del suelo. Así se marca justo sobre un
// carro o una persona sin apuntar al suelo. La marca queda fija en ese punto: no sigue a nadie (shared/pings.js).
// Cuentas puras (sin three) para probarlas en Node.

/** Medidas de un soldado para el rayo (m): cápsula vertical desde los pies. */
export const PING_BODY = Object.freeze({ height: 1.8, radius: 0.42 });
/** Radio (m) de un objeto del suelo para el rayo, centrado PING_LOOT_LIFT por encima de su punto. */
export const PING_LOOT_RADIUS = 0.45;
export const PING_LOOT_LIFT = 0.3;

/**
 * Rayo contra una esfera: distancia al primer choque (>= 0) o Infinity.
 * @param {{x:number,y:number,z:number}} o origen @param {{x:number,y:number,z:number}} d dirección unitaria
 */
export function raySphere(o, d, cx, cy, cz, r) {
  const ox = o.x - cx;
  const oy = o.y - cy;
  const oz = o.z - cz;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  const t = -b - s >= 0 ? -b - s : -b + s;
  return t >= 0 ? t : Infinity;
}

/**
 * Rayo contra una cápsula vertical (pies en `base`, alto `h`, radio `r`): distancia o Infinity.
 * @param {{x:number,y:number,z:number}} o @param {{x:number,y:number,z:number}} d @param {{x:number,y:number,z:number}} base
 */
export function rayCapsule(o, d, base, h, r) {
  const y0 = base.y + r;
  const y1 = base.y + Math.max(r, h - r);
  let best = Infinity;
  // Cilindro (solo en el plano)
  const ox = o.x - base.x;
  const oz = o.z - base.z;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-9) {
    const b = ox * d.x + oz * d.z;
    const c = ox * ox + oz * oz - r * r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      for (const t of [(-b - s) / a, (-b + s) / a]) {
        const y = o.y + d.y * t;
        if (t >= 0 && y >= y0 && y <= y1) {
          best = Math.min(best, t);
          break;
        }
      }
    }
  }
  // Tapas redondas
  best = Math.min(best, raySphere(o, d, base.x, y0, base.z, r), raySphere(o, d, base.x, y1, base.z, r));
  return best;
}

/**
 * Rayo contra una caja orientada por su rumbo (giro sobre Y): `c` es el centro del piso de la caja, `heading` el
 * rumbo (el morro hacia +z con rumbo 0), medidas en m. Distancia o Infinity.
 * @param {{x:number,y:number,z:number}} o @param {{x:number,y:number,z:number}} d @param {{x:number,y:number,z:number}} c
 */
export function rayHeadingBox(o, d, c, heading, length, width, height) {
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  // Al marco de la caja: x a lo ancho, z a lo largo
  const px = o.x - c.x;
  const pz = o.z - c.z;
  const lo = { x: px * cos - pz * sin, y: o.y - c.y, z: px * sin + pz * cos };
  const ld = { x: d.x * cos - d.z * sin, y: d.y, z: d.x * sin + d.z * cos };
  const min = [-width / 2, 0, -length / 2];
  const max = [width / 2, height, length / 2];
  const oa = [lo.x, lo.y, lo.z];
  const da = [ld.x, ld.y, ld.z];
  let tn = 0;
  let tf = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(da[i]) < 1e-9) {
      if (oa[i] < min[i] || oa[i] > max[i]) return Infinity;
      continue;
    }
    let t1 = (min[i] - oa[i]) / da[i];
    let t2 = (max[i] - oa[i]) / da[i];
    if (t1 > t2) [t1, t2] = [t2, t1];
    tn = Math.max(tn, t1);
    tf = Math.min(tf, t2);
    if (tn > tf) return Infinity;
  }
  return tn;
}

/**
 * Primer choque del rayo entre el mundo (wallDist) y lo que hay encima. Devuelve { dist, what } o null si no choca
 * con nada antes de maxDist.
 * @param {{x:number,y:number,z:number}} o
 * @param {{x:number,y:number,z:number}} d unitaria
 * @param {number} wallDist distancia al mundo (Infinity si no choca)
 * @param {{ bodies?: Array<{x:number,y:number,z:number,height?:number}>,
 *   vehicles?: Array<{x:number,y:number,z:number,heading:number,length:number,width:number,height:number}>,
 *   loot?: Array<{x:number,y:number,z:number}> }} targets
 * @param {number} [maxDist]
 * @returns {{ dist: number, what: 'world'|'body'|'vehicle'|'loot' } | null}
 */
export function pickPingHit(o, d, wallDist, targets, maxDist = 500) {
  let dist = Number.isFinite(wallDist) ? wallDist : Infinity;
  let what = 'world';
  for (const b of targets.bodies || []) {
    const t = rayCapsule(o, d, b, b.height ?? PING_BODY.height, PING_BODY.radius);
    if (t < dist) {
      dist = t;
      what = 'body';
    }
  }
  for (const v of targets.vehicles || []) {
    const t = rayHeadingBox(o, d, v, v.heading, v.length, v.width, v.height);
    if (t < dist) {
      dist = t;
      what = 'vehicle';
    }
  }
  for (const it of targets.loot || []) {
    const t = raySphere(o, d, it.x, it.y + PING_LOOT_LIFT, it.z, PING_LOOT_RADIUS);
    if (t < dist) {
      dist = t;
      what = 'loot';
    }
  }
  return dist <= maxDist ? { dist, what } : null;
}
