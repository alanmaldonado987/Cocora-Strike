// shared/map/natureColliders.js
// Colisión de la vegetación con la forma de los modelos que se ven (client/js/world/unityNature.js), medida en el
// cliente: se cortó cada modelo, ya ajustado a su tamaño, entre 0.6 y 1.9 m de alto (a la altura del cuerpo), y
// se midió dónde está su tronco y su grosor. Los troncos de varios modelos no están en el centro del modelo (este
// se centra por su caja, que incluye la copa): antes la colisión iba en el centro, así que el plátano tenía una pared
// invisible donde no hay nada y su tallo, a 0.7 m de ahí, se atravesaba; a las palmas les pasaba algo parecido.
// @ts-check

/**
 * Tronco de cada especie con escala 1: centro (x, z) en el espacio del modelo antes de girarlo, y radio.
 * La posición en el mundo gira con la instancia (rotY) y todo se multiplica por su escala.
 */
export const NATURE_TRUNKS = Object.freeze({
  // Palma de cera: tronco de ~0.42 m de radio, 0.24 m fuera del centro
  waxPalms: { x: -0.15, z: -0.19, r: 0.42 },
  // Árbol de niebla: tronco con raíces, ~0.85 m de radio a la altura del cuerpo (antes 0.62: se metía en él)
  cloudTrees: { x: 0, z: 0, r: 0.85 },
  // Árbol de selva: tronco con raíces tabulares, macizo hasta ~1.8 m del centro; las raíces que salen de ahí son bajas (a la rodilla) y se pueden pisar
  jungleTrees: { x: 0, z: 0, r: 1.8 },
  // Palma de selva: tronco de ~0.45 m de radio, 0.33 m fuera del centro
  junglePalms: { x: -0.24, z: -0.23, r: 0.45 },
  // Guadua: mata de tallos repartidos hasta ~1.8 m del centro; se cierra hasta 1.6 m (fuera quedan tallos sueltos)
  guadua: { x: 0, z: 0, r: 1.6 },
  // Plátano: el tallo está a 0.7 m del centro del modelo
  plantains: { x: -0.39, z: 0.58, r: 0.32 }
});

/**
 * Tronco caído (fallen_log.glb): eje (del extremo a al b) y medio grosor, con escala 1. El tronco va algo en diagonal
 * en el modelo (~10°): una sola caja alineada a los ejes lo envolvía con paredes invisibles a los lados.
 */
// Extremos del eje recortados medio grosor (las cajas lo vuelven a sumar): el tronco mide 3.94 m de punta a punta
export const FALLEN_LOG = Object.freeze({ ax: -1.65, az: 0.24, bx: 1.67, bz: -0.31, half: 0.34, top: 0.72, segments: 3 });

/** Posición en el mundo de un punto (x, z) del modelo, con la instancia en (wx, wz), escala y giro rotY (THREE). */
export function modelToWorldXZ(px, pz, wx, wz, scale, rotY) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return { x: wx + (px * c + pz * s) * scale, z: wz + (-px * s + pz * c) * scale };
}

/** Cilindro del tronco de una especie: { x, z, r } en el mundo. */
export function natureTrunk(key, wx, wz, scale, rotY) {
  const t = NATURE_TRUNKS[key];
  const p = modelToWorldXZ(t.x, t.z, wx, wz, scale, rotY);
  return { x: p.x, z: p.z, r: t.r * scale };
}

/**
 * Cajas (alineadas a los ejes) que siguen el tronco caído: lo parten en tramos y cada uno envuelve su trozo.
 * @returns {Array<{ minX: number, maxX: number, minZ: number, maxZ: number, top: number }>}
 */
export function fallenLogBoxes(wx, wz, scale, rotY) {
  const L = FALLEN_LOG;
  const a = modelToWorldXZ(L.ax, L.az, wx, wz, scale, rotY);
  const b = modelToWorldXZ(L.bx, L.bz, wx, wz, scale, rotY);
  const h = L.half * scale;
  const out = [];
  for (let i = 0; i < L.segments; i++) {
    const t0 = i / L.segments;
    const t1 = (i + 1) / L.segments;
    const x0 = a.x + (b.x - a.x) * t0;
    const z0 = a.z + (b.z - a.z) * t0;
    const x1 = a.x + (b.x - a.x) * t1;
    const z1 = a.z + (b.z - a.z) * t1;
    out.push({
      minX: Math.min(x0, x1) - h,
      maxX: Math.max(x0, x1) + h,
      minZ: Math.min(z0, z1) - h,
      maxZ: Math.max(z0, z1) + h,
      top: L.top * scale
    });
  }
  return out;
}
