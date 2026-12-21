// client/js/core/nearPlane.js
// Plano cercano de la cámara según la altura. La profundidad de 24 bits se reparte entre el plano cercano y el lejano:
// con 6 cm (hace falta a ras del suelo y dentro de las cabinas) a 300 m no se distinguen dos superficies a menos de ~9 cm
// y a 500 m, ~25 cm. Desde el avión, la caída, un helicóptero o una azotea el agua, las vías y los pisos (a pocos cm del
// terreno) se turnaban en cada fotograma y parpadeaban. Ahí arriba no hay nada pegado a la cámara: se aleja el plano
// cercano y la precisión a lo lejos sube en la misma proporción. No cuesta nada y sirve en cualquier equipo.

/** Plano cercano de siempre (m): a ras del suelo. */
export const NEAR_BASE = 0.06;
/** Altura (m) sobre el suelo desde la que empieza a alejarse y en la que llega a su tope. */
const FROM_HEIGHT = 8;
const FULL_HEIGHT = 30;
/** Tope (m) por vista. */
const NEAR_TOP = Object.freeze({ cabin: 0.1, first: 0.3, third: 0.2, open: 0.8 });
/** A pie en primera persona lo más cercano es una pared a 0.35 m (el radio del jugador): con margen. */
const WALL_CLEARANCE = 0.33;

/**
 * Tope a pie para que esa pared no se corte ni en las esquinas de la pantalla (ahí el plano queda más lejos del ojo que
 * en el centro): ~0.17 con la vista de fábrica, menos con el campo de visión más abierto y más con una mira.
 */
function firstPersonTop(fov, aspect) {
  const t = Math.tan((fov * Math.PI) / 360);
  return WALL_CLEARANCE / Math.hypot(1, t, t * aspect);
}

/**
 * @param {number} height altura de la cámara sobre el suelo (m)
 * @param {'cabin' | 'first' | 'third' | 'open'} view cabin: dentro de un vehículo o del avión; first: ojos a pie (o dron);
 *   third: detrás del jugador a pie (puede quedar contra una pared); open: en el aire y por fuera (caída, paracaídas,
 *   avión o vehículo desde afuera)
 * @param {number} [subject] distancia (m) de la cámara a lo que sigue: el plano nunca pasa de un cuarto
 * @param {number} [fov] campo de visión vertical (grados)
 * @param {number} [aspect] ancho / alto
 */
export function nearPlaneFor(height, view, subject = Infinity, fov = 78, aspect = 16 / 9) {
  const t = Math.min(1, Math.max(0, (height - FROM_HEIGHT) / (FULL_HEIGHT - FROM_HEIGHT)));
  const top = Math.max(NEAR_BASE, Math.min(NEAR_TOP[view] ?? NEAR_BASE, subject * 0.25, view === 'first' ? firstPersonTop(fov, aspect) : Infinity));
  return NEAR_BASE + (top - NEAR_BASE) * (Number.isFinite(t) ? t * t * (3 - 2 * t) : 0);
}

/** Separación (m) más chica que distingue una profundidad de `bits` a `dist` metros. */
export function depthStepAt(dist, near, bits = 24) {
  return (dist * dist) / (near * 2 ** bits);
}

/** Pone el plano cercano (solo si cambia lo suficiente para notarse). */
export function applyNearPlane(camera, near) {
  if (Math.abs(near - camera.near) <= camera.near * 0.02) return false;
  camera.near = near;
  camera.updateProjectionMatrix();
  return true;
}
