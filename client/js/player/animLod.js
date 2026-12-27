// client/js/player/animLod.js
// Nivel de detalle de la animación de los soldados remotos y bots (módulo puro: se prueba en Node).
// El esqueleto (mixer + grafo + pose procedural) cuesta ~0.1 ms por soldado; cerca y en pantalla se anima en cada
// fotograma, lejos o fuera de cámara cada 2, 4 u 8 fotogramas con el tiempo acumulado (no pierden el ritmo).
// Con la mira (FOV pequeño) la distancia se escala por el zoom: un enemigo lejano visto con mira cuenta como cerca.
// También decide hasta qué distancia proyectan sombra (avatarCastsShadow).

/** Distancias (m, ya escaladas por el zoom) a partir de las cuales se anima cada 2, 4 y 8 fotogramas. */
export const ANIM_LOD_DISTANCES = Object.freeze([28, 60, 120]);
/** Fotogramas entre actualizaciones de un soldado fuera de cámara. */
export const ANIM_LOD_HIDDEN_STRIDE = 8;
/**
 * Fuera de cámara y lejos (más de ANIM_LOD_HIDDEN_FAR_DISTANCE m): aún menos (no se dibuja ni proyecta sombra; solo se
 * mantiene la pose al día para que no salte al volver a cámara, donde el paso baja en el mismo fotograma).
 */
export const ANIM_LOD_HIDDEN_FAR_STRIDE = 16;
export const ANIM_LOD_HIDDEN_FAR_DISTANCE = 40;
/** FOV vertical (grados) de referencia: el de la cámara sin mira. */
export const ANIM_LOD_BASE_FOV = 72;

/** Factor de zoom de la cámara: < 1 con mira (la distancia efectiva se acorta). */
export function fovZoomScale(fovDeg, baseFovDeg = ANIM_LOD_BASE_FOV) {
  const t = Math.tan((Math.max(1, fovDeg) * Math.PI) / 360);
  const b = Math.tan((baseFovDeg * Math.PI) / 360);
  return Math.min(1, t / b);
}

/** Cada cuántos fotogramas se actualiza la animación de un soldado. */
export function animationStride(distance, inView, zoomScale = 1) {
  if (!inView) return distance > ANIM_LOD_HIDDEN_FAR_DISTANCE ? ANIM_LOD_HIDDEN_FAR_STRIDE : ANIM_LOD_HIDDEN_STRIDE;
  const d = distance * zoomScale;
  if (!(d > ANIM_LOD_DISTANCES[0])) return 1;
  if (d <= ANIM_LOD_DISTANCES[1]) return 2;
  if (d <= ANIM_LOD_DISTANCES[2]) return 4;
  return 8;
}

/**
 * Distancia (m, escalada por el zoom) hasta la que un soldado proyecta sombra. Cada uno son ~11 k triángulos con
 * esqueleto que la pasada de sombras vuelve a dibujar; a más distancia su sombra ocupa pocos texels del mapa de
 * sombras (2048 px para ~112 m) y no se echa en falta.
 */
export const AVATAR_SHADOW_DISTANCE = 32;

/** Si un soldado a `distance` m proyecta sombra (con histéresis de 2 m para que no parpadee en el borde). */
export function avatarCastsShadow(distance, zoomScale = 1, wasCasting = true) {
  const d = distance * zoomScale;
  return d < AVATAR_SHADOW_DISTANCE + (wasCasting ? 2 : -2);
}

/**
 * Multitud. Con muchos soldados a la vista y cerca (la bodega del avión con 49, un pueblo donde caen todos) la distancia sola
 * no rebaja nada: están todos a menos de 28 m y cada uno cuesta lo mismo que si estuviera solo. Aquí cuenta el puesto: los
 * más cercanos a la cámara van con todo y los demás se animan a saltos, sin sombra y con la malla de nivel 1.
 * Con pocos a la vista (menos que el primer puesto de cada lista) no cambia nada.
 */
/** Desde estos puestos (0 = el más cercano de los que se ven) la animación va cada 2, 3 y 4 fotogramas. */
export const CROWD_ANIM_RANKS = Object.freeze([10, 20, 32]);
/** Solo los soldados de puesto menor proyectan sombra. */
export const CROWD_SHADOW_RANK = 12;
/** Solo los soldados de puesto menor llevan la malla entera. */
export const CROWD_MESH_RANK = 12;
/** Puestos de margen para quien ya iba con todo: sin él, dos soldados a la misma distancia se turnarían la sombra. */
export const CROWD_HYSTERESIS = 3;
/** Píxeles de alto que se le dan a avatarLod.js para un soldado fuera de los primeros puestos: por debajo de su nivel 1. */
export const CROWD_MESH_PX = 80;

/** Cada cuántos fotogramas se anima, como mínimo, el soldado de puesto `rank`. */
export function crowdStride(rank) {
  if (rank < CROWD_ANIM_RANKS[0]) return 1;
  if (rank < CROWD_ANIM_RANKS[1]) return 2;
  return rank < CROWD_ANIM_RANKS[2] ? 3 : 4;
}

/** Si el soldado de puesto `rank` está entre los `limit` primeros. @param {boolean} [wasFront] lo estaba en el fotograma anterior */
export function crowdFront(rank, limit, wasFront = true) {
  return rank < limit + (wasFront ? CROWD_HYSTERESIS : 0);
}

/** Píxeles de alto con los que se elige la malla. @param {number} px los que mide de verdad @param {boolean} front */
export function crowdPixels(px, front) {
  return front ? px : Math.min(px, CROWD_MESH_PX);
}

/**
 * Puesto de cada soldado a la vista según su distancia. Se pregunta soldado a soldado, en el orden que sea, así que el
 * puesto sale de las distancias del fotograma anterior (cuántos había más cerca) y las de este se guardan para el siguiente.
 * En el primer fotograma todos son el 0.
 */
export function createCrowdRanker() {
  /** @type {number[]} */
  let prev = [];
  /** @type {number[]} */
  let cur = [];
  return {
    /** Empieza un fotograma: lo apuntado en el anterior pasa a ser la referencia. */
    begin() {
      const done = cur;
      done.sort((a, b) => a - b);
      cur = prev;
      cur.length = 0;
      prev = done;
    },
    /** @param {number} distance m (ya escalada por el zoom) de un soldado que se ve @returns {number} cuántos había más cerca */
    rank(distance) {
      cur.push(distance);
      let lo = 0;
      let hi = prev.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (prev[mid] < distance) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
  };
}

/**
 * Placa de nombre y vida sobre los demás jugadores: solo de cerca, para que no delate a rivales lejanos.
 * Opaca hasta FULL m y se desvanece hasta desaparecer en MAX m. La distancia es la real (no se escala por
 * el zoom): apuntar con mira no revela nombres lejanos.
 */
export const OVERHEAD_PLATE_FULL_DISTANCE = 18;
export const OVERHEAD_PLATE_MAX_DISTANCE = 25;

/**
 * Por debajo de esta distancia (m) la placa se encoge con la cercanía y así ocupa siempre lo mismo en pantalla:
 * sin tope, la de un compañero de asiento en el avión tapaba media vista.
 */
export const OVERHEAD_PLATE_NEAR_DISTANCE = 8;

/** Factor de tamaño (0..1) de la placa de un jugador a `distance` m de la cámara. */
export function overheadPlateScale(distance) {
  if (!(distance < OVERHEAD_PLATE_NEAR_DISTANCE)) return 1;
  return Math.max(0, distance) / OVERHEAD_PLATE_NEAR_DISTANCE;
}

/** Opacidad (0..1) de la placa de un jugador a `distance` m de la cámara. */
export function overheadPlateOpacity(distance) {
  if (!(distance < OVERHEAD_PLATE_MAX_DISTANCE)) return 0;
  if (distance <= OVERHEAD_PLATE_FULL_DISTANCE) return 1;
  return (OVERHEAD_PLATE_MAX_DISTANCE - distance) / (OVERHEAD_PLATE_MAX_DISTANCE - OVERHEAD_PLATE_FULL_DISTANCE);
}
