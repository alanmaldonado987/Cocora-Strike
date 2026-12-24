// shared/map/maleconOpenings.js
// Entradas que el modelo del Malecón no trae: la del pabellón de cristal (Norte) y la de la cancha de fútbol (pieza del
// Central mudada a la plaza del Sur). Sin ellas, quien cae dentro en paracaídas no puede salir. El cliente recorta aquí el
// vidrio y la reja (client/js/world/maleconOpenings.js); los choques salen de EXTRA_DESTRUCTIBLE_WALLS (maleconMap.js) y
// de tools/maleconExtraColliders.mjs, que deja el hueco de la reja.
// @ts-check

/**
 * Hueco en el marco del corredor de su sector (cx a lo largo del río, cz del río a la ciudad), en metros.
 * @typedef {{ cx0: number, cx1: number, y0: number, y1: number, cz0: number, cz1: number }} Opening
 */

/** Pabellón: del lado del río, bajo el letrero y entre dos perfiles del vidrio (en cx 44 y 46). @type {Readonly<Opening>} */
export const PAVILION_DOOR = Object.freeze({ cx0: 44.03, cx1: 45.97, y0: 0, y1: 2.5, cz0: -22.6, cz1: -21 });

/** Cancha: del lado de la avenida, el tramo central entre dos postes; el travesaño de arriba queda. @type {Readonly<Opening>} */
export const SOCCER_GATE = Object.freeze({ cx0: -44.68, cx1: -41.32, y0: 0, y1: 3.09, cz0: -8.6, cz1: -7.3 });

/** Losa del pabellón, como la trae el modelo: se pisa a `top`, 26 cm por encima del paseo. */
export const PAVILION_SLAB = Object.freeze({ cx0: 33, cx1: 57, cz0: -21.25, cz1: -7.75, bottom: 0.1, top: 0.5 });
