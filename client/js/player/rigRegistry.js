// client/js/player/rigRegistry.js
// Excepciones opcionales por personaje (Opción C de docs/personajes/AUDITORIA_INDIVIDUAL_SKINS.md): un solo manifiesto, sin mover ningún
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
//  - bodyOffsetZ  desplazamiento del cuerpo en z (m; negativo = hacia atrás) para recentrar la cadera sobre la raíz del
//                 avatar: la diferencia de la cadera con la del soldado base (soldierAvatar.js, al crear el avatar)
//  - colorScale   factor (0-1) que oscurece el color del cuerpo (se multiplica por la textura): con una ropa casi blanca (la Novia) el sombreado
//                 toon del juego la quema y se ve como una silueta lisa sin pliegues
//  - holster      { beltSlope?, beltMaxOut? }: ajuste del machete en el cinto (tpHolster.js measureHolsterFit); beltMaxOut = lo máximo
//                 (m) que sale la cadera: con una pantaloneta que vuela la hoja quedaba a 10-13 cm de la pierna
//  - reachScale   factor de lo que la clavícula de apoyo se adelanta hacia el guardamanos (SUPPORT_PROTRACT): con brazos
//                 cortos la mano de apoyo llega más adelante (soldierAvatar.js, paso 5 de animate)

/** @typedef {{ heightFrom?: 'head_end' | 'box', scaleOverride?: number, family?: 'T' | 'A', fingers?: boolean, hipsRest?: [number, number, number], handMount?: [number, number, number], bodyOffsetZ?: number, reachScale?: number, colorScale?: number, holster?: { beltSlope?: number, beltMaxOut?: number } }} RigOverride */

const RS = 1.6;
const COLOR_NOVIA = 0.5;

/** @type {Readonly<Record<string, Readonly<RigOverride>>>} */
export const RIG_OVERRIDES = Object.freeze({
  // La Garra: esqueleto de 24 huesos, sin dedos (rigProfile ya lo detecta; se deja dicho aquí para que no dependa de ello)
  'characters/character_garra.glb': Object.freeze({ fingers: false }),
  // Cadera adelantada respecto al soldado base (cm medidos: novia 17,9, montana 16,4, guerrillero 13,7, maga 11,3)
  'characters/character_novia.glb': Object.freeze({ bodyOffsetZ: -0.179, colorScale: COLOR_NOVIA }),
  'characters/soldier_montana.glb': Object.freeze({ bodyOffsetZ: -0.164 }),
  'characters/character_guerrillero.glb': Object.freeze({ bodyOffsetZ: -0.137, reachScale: RS }),
  'characters/character_maga.glb': Object.freeze({ bodyOffsetZ: -0.113, reachScale: RS }),
  // Brazos cortos (déficit de alcance con el fusil de 5 a 8 cm)
  'characters/character_paisa.glb': Object.freeze({ reachScale: RS }),
  'characters/character_pibe.glb': Object.freeze({ reachScale: RS, holster: Object.freeze({ beltMaxOut: 0.14 }) }),
  'characters/character_scout.glb': Object.freeze({ reachScale: RS }),
  'characters/character_operadora.glb': Object.freeze({ reachScale: RS }),
  // El Comando (plantilla modular): el bajo de la chaqueta se abre en la cadera y la hoja bajaba en diagonal, lejos del
  // muslo (docs/PLANTILLA_PERSONAJE_BASE.md)
  'characters/character_comando.glb': Object.freeze({ holster: Object.freeze({ beltSlope: 0.04, beltMaxOut: 0.14 }) }),
  'characters/character_neblina.glb': Object.freeze({ reachScale: RS })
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
