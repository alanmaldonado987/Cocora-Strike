// client/js/player/palmMeasure.js
// Centro de la palma a partir de los vértices de la mano (en el espacio del hueso de la mano, +Y hacia los dedos).
// Los puños y las mangas anchas pesan sobre el hueso de la mano y corrían el centro hacia la muñeca o hacia un lado
// (la novia: 4,6 cm de lado y ~4 cm más cerca de la muñeca que el soldado). Se descartan dos cosas:
//  1. (desactivado, ver PALM_KEEP_FRACTION) lo que queda más allá de una fracción de la mano hacia el antebrazo;
//  2. lo que se aparta de lado más de LATERAL_MAX_FACTOR veces la desviación mediana (mangas que cuelgan).
// Sin dependencias de three: corre en Node y en pruebas.

/**
 * Parte de la mano (desde la punta de los dedos hacia el antebrazo) que se conserva. 1 = sin recorte axial. Se probó
 * 0,6 (la fracción de la auditoría): movía la empuñadura de TODOS los personajes 3,5 cm hacia los dedos (el soldado base
 * de 12,7 a 16,2) y no acercaba a la novia ni a la ejecutiva al base (la distancia al base seguía en ~5 cm), así que
 * queda desactivado; la constante sigue aquí por si se recalibran las armas.
 */
export const PALM_KEEP_FRACTION = 1;
/** Los vértices a más de esto por la desviación mediana lateral del centro quedan fuera. */
export const LATERAL_MAX_FACTOR = 1.6;
/** Con menos puntos que esto no se recorta nada (una mano de muy pocos vértices). */
const MIN_POINTS = 12;

/**
 * @param {ArrayLike<number>} pts x, y, z de cada vértice, seguidos
 * @returns {[number, number, number] | null} centro, o null sin puntos
 */
export function palmCenter(pts) {
  const n = Math.floor(pts.length / 3);
  if (n === 0) return null;
  const mean = (keep) => {
    let sx = 0, sy = 0, sz = 0, c = 0;
    for (let i = 0; i < n; i++) {
      if (!keep(i)) continue;
      sx += pts[i * 3]; sy += pts[i * 3 + 1]; sz += pts[i * 3 + 2]; c++;
    }
    return c ? [sx / c, sy / c, sz / c] : null;
  };
  if (n < MIN_POINTS) return mean(() => true);
  let yMin = Infinity, yMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = pts[i * 3 + 1];
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  const yCut = yMax - PALM_KEEP_FRACTION * (yMax - yMin);
  const distal = (i) => pts[i * 3 + 1] >= yCut;
  const c0 = mean(distal);
  if (!c0) return mean(() => true);
  const lat = [];
  for (let i = 0; i < n; i++) if (distal(i)) lat.push(Math.hypot(pts[i * 3] - c0[0], pts[i * 3 + 2] - c0[2]));
  lat.sort((a, b) => a - b);
  const limit = Math.max(1e-6, lat[lat.length >> 1]) * LATERAL_MAX_FACTOR;
  return mean((i) => distal(i) && Math.hypot(pts[i * 3] - c0[0], pts[i * 3 + 2] - c0[2]) <= limit) || c0;
}
