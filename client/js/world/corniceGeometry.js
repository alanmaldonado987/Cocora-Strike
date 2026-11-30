// client/js/world/corniceGeometry.js
// Cornisa colonial de terracota entre pisos: un MARCO perimetral sobre el borde de los muros.
// Antes era una caja maciza del tamaño de toda la planta (BoxGeometry(w + 0.24, 0.14, d + 0.24)) que, sin colisión,
// tapaba visualmente el hueco de la escalera hacia el segundo piso. Ahora es un anillo (THREE.Shape con un agujero
// del tamaño del interior), así que el hueco y todo el interior quedan despejados.

import * as THREE from 'three';

/** Vuelo exterior de la cornisa más allá del muro (m) y cuánto entra sobre el muro hacia dentro (m). */
export const CORNICE_OVERHANG = 0.12;
export const CORNICE_INSET = 0.3;
export const CORNICE_THICKNESS = 0.14;

/**
 * Geometría del marco centrada en el origen (plano XZ) con su cara superior en y = +THICKNESS/2.
 * @param {number} w ancho exterior de la fachada (X)
 * @param {number} d fondo exterior de la fachada (Z)
 */
export function buildCorniceRingGeometry(w, d) {
  const ox = w * 0.5 + CORNICE_OVERHANG;
  const oz = d * 0.5 + CORNICE_OVERHANG;
  const ix = Math.max(0.2, w * 0.5 - CORNICE_INSET);
  const iz = Math.max(0.2, d * 0.5 - CORNICE_INSET);
  const shape = new THREE.Shape();
  shape.moveTo(-ox, -oz);
  shape.lineTo(ox, -oz);
  shape.lineTo(ox, oz);
  shape.lineTo(-ox, oz);
  shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-ix, -iz);
  hole.lineTo(-ix, iz);
  hole.lineTo(ix, iz);
  hole.lineTo(ix, -iz);
  hole.closePath();
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: CORNICE_THICKNESS, bevelEnabled: false, curveSegments: 1 });
  // La forma se dibuja en XY y se extruye en Z: se tumba al plano XZ y se centra en altura
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -CORNICE_THICKNESS * 0.5, 0);
  geo.computeVertexNormals();
  return geo;
}
