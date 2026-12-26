// client/js/player/fpMelee.js
// Armas blancas en primera persona con pack animado (brazos + clips de golpe, client/assets/models/fp/<pack>.glb,
// tools/import_fp_pack.mjs "melee"): qué pack usa cada arma blanca (variante de la ranura fists), cómo se cuelga su modelo
// del hueso del arma del pack y qué golpes da. Lógica pura (sin THREE): se prueba en Node (test/fpMelee.test.js) y la
// usan fpPackRig.js (golpes y modelo en la mano) y viewmodel.js (qué pack cargar para la ranura fists).
//
// El golpe lo cuenta el servidor al recibir el disparo (alcance y daño de WEAPONS.fists, cadencia fireRateMs): el clip
// se acelera lo justo para que la hoja golpee (su `impact`, medido en el pack y anotado en packs.json) a MELEE_IMPACT_S
// del clic, como el golpe por código de siempre. El siguiente golpe corta el final del anterior con un fundido corto.
//
// Añadir un arma blanca (cuchillo, karambit, mariposa, bate...):
//   1. su variante en shared/weaponVariants.js (WEAPON_VARIANTS.fists) con su modelo (createWeaponVariantMesh);
//   2. una entrada en FP_MELEE con la clave de la variante:
//      - pack: ranura de packs.json con los brazos y los clips (la del cuchillo, 'fists', o un pack nuevo importado con
//        tools/import_fp_pack.mjs y "melee" en tools/fp_packs.json, con su PACK_VIEW en fpPackRig.js);
//      - model: marco del modelo en su propio espacio (m): `guard` = punto de la guarda (donde acaba el mango),
//        `forward` = hacia la punta, `edge` = hacia el filo. Se lleva sobre la hoja medida del pack (guarda sobre guarda,
//        punta y filo como los del arma del pack). null = el arma del propio pack (sus mallas, packs.json
//        melee.meshes: el cuchillo que animó el autor), que se oculta cuando se cuelga otro modelo;
//      - attacks: sus golpes (nombres de clip del pack) en el orden en que se alternan.

/** Instante (s desde el clic) en que la hoja golpea en pantalla: el golpe por código de siempre lo pintaba a 0.07-0.16 s. */
export const MELEE_IMPACT_S = 0.11;
/** Velocidad máxima de un clip de golpe (uno con el impacto muy tarde se acelera hasta aquí y golpea algo después). */
export const MELEE_MAX_SPEED = 1.6;
/**
 * El tajo sigue a su velocidad hasta este tiempo de clip después del impacto (medido en los packs de DJMaesen: la hoja
 * corre hasta ~0.05 s tras el golpe y después se queda a la vista y vuelve a la guardia).
 */
export const MELEE_FOLLOW_S = 0.05;
/** Velocidad máxima de esa vuelta a la guardia. */
export const MELEE_RECOVER_MAX_SPEED = 2.4;

/**
 * @typedef {{ guard: number[], forward: number[], edge: number[] }} MeleeModelFrame
 * @typedef {{ pack: string, model: MeleeModelFrame | null, attacks: readonly string[], combo?: readonly string[], tilt?: number }} MeleeEntry
 * combo: los tres golpes de la cadena (shared/melee.js), en orden; el tercero es el remate.
 * tilt: giro de la muñeca (rad) alrededor del filo, con la mano y el arma juntas (fpPackRig.applyMeleeTilt): positivo
 * levanta la punta en la guardia. Para un arma más larga que la del pack, que en la guardia cruzaría la pantalla.
 */

/** @type {Readonly<Record<string, Readonly<MeleeEntry>>>} */
export const FP_MELEE = Object.freeze({
  // Machete cafetero (weaponVariants.createCafeteroMachete): mango a lo largo de +Z con la guarda de latón en z 0.095,
  // hoja hasta ~0.57 m con el filo abajo (-Y, el lado de la panza que sube hacia la punta). El filo va como el del
  // cuchillo del pack (por delante en la guardia y en los dos tajos) girado 25° sobre la hoja: en la guardia se ve su
  // cara y no solo el lomo (de canto era una línea gris). `tilt` levanta la punta: la hoja mide 0.47 m (la del cuchillo
  // 0.2 m) y en la guardia del pack cruzaba la pantalla de lado a lado. Con los brazos del cuchillo de DJMaesen: sus dos
  // tajos alternados (revés de izquierda a derecha y diagonal de arriba a la derecha hacia abajo a la izquierda); la
  // puñalada y el golpe con la hoja invertida (stab, jab) son de cuchillo y quedan para los cuchillos nuevos (el machete
  // no se voltea en la mano)
  cafetero: Object.freeze({
    pack: 'fists',
    model: Object.freeze({ guard: Object.freeze([0, 0, 0.095]), forward: Object.freeze([0, 0, 1]), edge: Object.freeze([-0.42, -0.9, 0]) }),
    attacks: Object.freeze(['slash', 'slash2']),
    // Cadena: revés, diagonal y estocada de remate (la estocada solo aquí: suelta, el machete alterna sus dos tajos)
    combo: Object.freeze(['slash', 'slash2', 'stab']),
    tilt: 0.32
  }),
  // Cuchillo táctico: el del mismo pack, en su mano y con sus cuatro golpes (dos tajos, puñalada y estocada con la hoja
  // invertida, uno al azar distinto del anterior)
  'glb:knife_tactical': Object.freeze({
    pack: 'fists',
    model: null,
    attacks: Object.freeze(['slash', 'slash2', 'stab', 'jab']),
    combo: Object.freeze(['slash', 'slash2', 'stab'])
  }),
  // Cuchillo de combate (bayoneta de 55 cm): el otro pack de cuchillo de DJMaesen, con sus brazos y sus cuatro golpes
  'glb:knife_combat': Object.freeze({
    pack: 'fists_combate',
    model: null,
    attacks: Object.freeze(['slash', 'slash2', 'stab', 'jab']),
    combo: Object.freeze(['slash', 'slash2', 'stab'])
  })
});

/**
 * Arma blanca con pack de la variante (o null: se queda el machete por código con los brazos del soldado).
 * @param {string | undefined} variantId
 * @returns {Readonly<MeleeEntry> | null}
 */
export function meleeFor(variantId) {
  return (variantId && Object.prototype.hasOwnProperty.call(FP_MELEE, variantId) && FP_MELEE[variantId]) || null;
}

/**
 * Siguiente golpe: con dos o menos, se alternan en orden; con más, uno al azar distinto del anterior. El primero tras
 * equipar (prev < 0) es el primero de la lista.
 * @param {number} n golpes del arma
 * @param {number} prev índice del anterior (-1 = ninguno)
 * @param {number} rnd 0..1
 */
export function nextAttack(n, prev, rnd) {
  if (n <= 0) return -1;
  if (prev < 0 || prev >= n) return 0;
  if (n <= 2) return (prev + 1) % n;
  return (prev + 1 + Math.min(n - 2, Math.floor(rnd * (n - 1)))) % n;
}

/**
 * Velocidad del clip de golpe para que la hoja golpee a MELEE_IMPACT_S del clic (nunca más lento que el animador ni más
 * rápido que MELEE_MAX_SPEED).
 * @param {number} impact instante del golpe en el clip (s); sin dato, velocidad 1
 */
export function attackSpeed(impact) {
  if (!(impact > 0)) return 1;
  return Math.min(MELEE_MAX_SPEED, Math.max(1, impact / MELEE_IMPACT_S));
}

/**
 * Tiempos de un golpe: el tajo a `speed` (attackSpeed) hasta `from` (impacto + MELEE_FOLLOW_S, s del clip) y la vuelta a
 * la guardia a `speed2`, lo justo para que el clip acabe antes de que se pueda dar el siguiente golpe (`cadenceSec`,
 * WEAPONS.fists.fireRateMs): a la cadencia del juego (0.42 s) los clips de 0.63-0.7 s se cortaban a media vuelta, con
 * el cuchillo aún lejos de la guardia. Si la vuelta ya cabe, a la misma velocidad que el tajo.
 * @param {number} impact instante del golpe en el clip (s)
 * @param {number} dur duración del clip (s)
 * @param {number} cadenceSec tiempo mínimo entre golpes (s)
 * @returns {{ speed: number, from: number, speed2: number }}
 */
export function attackTiming(impact, dur, cadenceSec) {
  const speed = attackSpeed(impact);
  const from = Math.min(dur, (impact > 0 ? impact : 0) + MELEE_FOLLOW_S);
  const left = cadenceSec - from / speed;
  const need = left > 1e-3 ? (dur - from) / left : Infinity;
  return { speed, from, speed2: Math.min(MELEE_RECOVER_MAX_SPEED, Math.max(speed, need)) };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
/** `e` sin su componente sobre `f` (unitario): el filo perpendicular al eje de la hoja. */
const across = (e, f) => {
  const k = dot(e, f);
  return unit([e[0] - k * f[0], e[1] - k * f[1], e[2] - k * f[2]]);
};

/**
 * Matriz (4x4 por columnas, como THREE.Matrix4.elements) que coloca el modelo del arma blanca en el espacio del nodo del
 * arma del pack: su guarda sobre la guarda medida, hacia la punta y hacia el filo como la hoja del pack, a escala 1 en
 * el rig (`scale` = escala de mundo del nodo del arma en el rig: el modelo está en metros).
 * @param {MeleeModelFrame} model marco del modelo (FP_MELEE[...].model)
 * @param {{ axis: number[], edge: number[], guard: number[] }} blade packs.json melee.blade.local
 * @param {number} scale
 * @returns {number[]}
 */
export function meleeAttachMatrix(model, blade, scale) {
  const f = unit(model.forward);
  const e = across(model.edge, f);
  const s = cross(f, e);
  const a = unit(blade.axis);
  const d = across(blade.edge, a);
  const c = cross(a, d);
  const k = 1 / (scale || 1);
  // R = [a d c]·[f e s]^T lleva el marco del modelo al de la hoja del pack
  const R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[i] * f[j] + d[i] * e[j] + c[i] * s[j]));
  const g = model.guard;
  const t = [0, 1, 2].map((i) => blade.guard[i] - k * (R[i][0] * g[0] + R[i][1] * g[1] + R[i][2] * g[2]));
  return [
    k * R[0][0], k * R[1][0], k * R[2][0], 0,
    k * R[0][1], k * R[1][1], k * R[2][1], 0,
    k * R[0][2], k * R[1][2], k * R[2][2], 0,
    t[0], t[1], t[2], 1
  ];
}
