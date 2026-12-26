// tools/lib/bodySides.mjs
// Qué cuerpos van con material de dos caras y por qué. Lo aplica tools/ajustes_skins_p2.mjs y lo vigila
// test/skinSeams.test.js: con una cara, por estos cuerpos se ve el fondo al animarse (tools/medir_huecos.mjs).

/** Faldas, velos, sombreros de ala y capas: sus interiores se ven y necesitan las dos caras. */
export const OPEN_GARMENTS = Object.freeze(['novia', 'maga', 'paisa']);
/**
 * Costuras de la axila o la entrepierna que se abren al animar (test/skinSeams.test.js) y no se pueden cerrar sin estirar
 * la piel (close_skin_seams.mjs), o faldones sueltos que se ven por debajo (guerrillero): con las dos caras, por la raja
 * se ve la tela de dentro y no el fondo. Se les pone.
 */
export const OPEN_SEAMS = Object.freeze(['drifter', 'Petro', 'Uribe', 'bollo', 'guerrillero']);
/**
 * Cuerpos cerrados que aun así dejan ver el fondo con una cara: con el brazo arriba (paracaídas, caída libre, trepar,
 * bailes) la piel de la axila y del hombro se dobla sobre sí misma, esas caras quedan de espaldas y no se dibujan.
 * Cerrarles las costuras no lo quita. Medido con tools/medir_huecos.mjs: hasta 2,4 % del cuerpo; con dos caras, 0 %.
 * Se les pone.
 */
export const FOLDED_ARMPITS = Object.freeze(['selva', 'oficial', 'montana', 'Abelardo', 'garra', 'cunado', 'ejecutiva']);
/** Todos los que deben quedar de dos caras (el pibe ya lo era: sus rajas dejan ver la tela de dentro). */
export const TWO_SIDED = Object.freeze([...OPEN_GARMENTS, ...OPEN_SEAMS, ...FOLDED_ARMPITS, 'pibe']);
