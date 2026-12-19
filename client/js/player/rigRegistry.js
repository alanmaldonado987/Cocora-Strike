// client/js/player/rigRegistry.js
// Excepciones opcionales por personaje (Opción C de AUDITORIA_INDIVIDUAL_SKINS.md): un solo manifiesto, sin mover ningún
// .glb ni cambiar rutas (el CDN y las pruebas siguen igual). Un personaje nuevo NO necesita entrada aquí: basta su .glb y
// una línea en characterModels.js; rigProfile.js calcula solo huesos, dedos y pose. Se añade una entrada solo si el
// cuerpo necesita corregirse a mano.
// Clave: el archivo tal como está en characterModels.js (relativo a client/assets/models/). Sin dependencias (corre en Node).
//
// Campos (todos opcionales):
//  - heightFrom   'head_end' (por defecto: la escala mide hasta ese hueso, sin sombrero ni pelo) o 'box' (caja completa,
//                 como antes de la auditoría)
//  - scaleOverride  escala fija (m del juego por unidad del modelo); manda sobre heightFrom
//  - family       'T' | 'A': fuerza la pose de reposo detectada por rigProfile
//  - fingers      false: tratar el cuerpo como sin dedos aunque tenga huesos (mano rígida y guantes de cinco dedos)
//  - hipsRest     [x, y, z] cadera en reposo (unidades de la armadura) si la del .glb no es la buena
//  - handMount    [x, y, z] empuñadura en el espacio del hueso de la mano derecha; sustituye a la palma medida
//  - bodyOffsetZ  (reservado) desplazamiento del cuerpo hacia delante (m) para recentrar la cadera
//  - reachScale   (reservado) factor del alcance del brazo hacia el arma
// bodyOffsetZ y reachScale se exponen en la plantilla (`rigOverride`) pero aún no los consume ningún módulo.

/** @typedef {{ heightFrom?: 'head_end' | 'box', scaleOverride?: number, family?: 'T' | 'A', fingers?: boolean, hipsRest?: [number, number, number], handMount?: [number, number, number], bodyOffsetZ?: number, reachScale?: number }} RigOverride */

/** @type {Readonly<Record<string, Readonly<RigOverride>>>} */
export const RIG_OVERRIDES = Object.freeze({
  // La Garra: esqueleto de 24 huesos, sin dedos (rigProfile ya lo detecta; se deja dicho aquí para que no dependa de ello)
  'characters/character_garra.glb': Object.freeze({ fingers: false })
});

/** Altura (m) a la que queda `head_end` en el juego: la del soldado base, que mide 1,78 m con su pelo. Es la misma para los 20. */
export const HEAD_END_GAME_M = 1.744;

/**
 * Excepciones de un personaje, o un objeto vacío.
 * @param {string} file ruta como en characterModels.js
 * @returns {Readonly<RigOverride>}
 */
export function rigOverrideFor(file) {
  return RIG_OVERRIDES[file] || NONE;
}
const NONE = Object.freeze({});
