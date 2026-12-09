// client/js/player/viewmodelPose.js
// Postura de cadera (sin apuntar) del arma en primera persona, por arma. Lógica pura (sin THREE): se prueba en Node.
// Espacio de la cámara del arma: +X derecha, +Y arriba, -Z al frente. `pos` es el pivote del arma (delante de la
// empuñadura lo que diga FP_FORWARD en viewmodel.js) y `rot` = [cabeceo, guiñada, alabeo] en radianes: guiñada
// positiva = la boca hacia la izquierda (hacia la mira), alabeo negativo = el lomo se inclina hacia la derecha.
//
// Como en los shooters modernos (CS2, Valorant): el arma abajo a la derecha, girada hacia el centro para que se vea
// de lado con el cañón casi horizontal y la boca justo debajo y a la derecha de la mira, sin tapar el centro. Antes
// el arma apuntaba recta al frente desde poco más abajo de la cámara y en perspectiva se veía de culata, "hacia el
// cielo"; y la pistola quedaba a 33 cm del ojo con los codos abiertos y las manos encima de la corredera.

export const FP_HIP_POSE = {
  // Armas largas (escopeta, fusiles): culata fuera por la esquina inferior derecha
  long: { pos: [0.2, -0.19, -0.25], rot: [0, 0.13, -0.06] },
  // Subfusil: más corto, un poco más lejos para que no llene media pantalla
  smg: { pos: [0.2, -0.19, -0.28], rot: [0, 0.12, -0.06] },
  // Francotirador y ametralladora: la telescópica y el asa sobresalen por arriba; más bajos y a la derecha
  sniper: { pos: [0.22, -0.24, -0.27], rot: [0, 0.12, -0.08] },
  lmg_m60: { pos: [0.24, -0.26, -0.29], rot: [-0.02, 0.12, -0.1] },
  // Pistola y revólver: a medio brazo (las dos manos en la empuñadura, codos abajo), la boca hacia la mira
  pistol: { pos: [0.18, -0.2, -0.5], rot: [-0.03, 0.18, 0] },
  // RPG-7 y Javelin: a la derecha y bajos (el Javelin, con su unidad de mira, más aún) para no tapar el centro
  rocket_launcher: { pos: [0.27, -0.22, -0.24], rot: [0, 0.18, -0.08] },
  javelin: { pos: [0.32, -0.26, -0.3], rot: [0, 0.15, -0.1] },
  // Armas emplazadas (ametralladora .50, mortero, tatuco): la postura anterior; no se ajustaron en esta tarea
  legacy: { pos: [0.15, -0.19, -0.34], rot: [0, -0.035, 0] },
  // Arma blanca y explosivo: su posición la fija viewmodel.js (pos null); solo el leve giro de siempre
  fists: { pos: null, rot: [0, -0.035, 0] },
  throwable: { pos: null, rot: [0, -0.035, 0] }
};

/** Armas con la postura de cadera anterior a la de los shooters modernos (sin capturas que la justifiquen). */
const LEGACY_IDS = new Set(['hmg_m2', 'mortar_60mm', 'tatuco']);

/** Armas cortas: comparten la postura de la pistola. */
const HANDGUN_IDS = new Set(['pistol', 'revolver']);

/**
 * Postura de cadera del arma: la propia si la tiene; si no, la de su clase (corta, emplazada o larga).
 * @param {string} weaponId
 * @returns {{ pos: number[] | null, rot: number[] }} pos null = la fija viewmodel.js
 */
export function hipPose(weaponId) {
  if (FP_HIP_POSE[weaponId]) return FP_HIP_POSE[weaponId];
  if (HANDGUN_IDS.has(weaponId)) return FP_HIP_POSE.pistol;
  return LEGACY_IDS.has(weaponId) ? FP_HIP_POSE.legacy : FP_HIP_POSE.long;
}

/**
 * Giro de cadera mezclado con el apuntado: el de la postura en cadera (adsBlend 0) y nada al apuntar (adsBlend 1), así
 * la mira queda centrada. Escribe [cabeceo, guiñada, alabeo] en out (sin crear objetos por fotograma).
 * @param {string} weaponId
 * @param {number} adsBlend 0..1
 * @param {number[]} out
 */
export function hipRotation(weaponId, adsBlend, out) {
  const r = hipPose(weaponId).rot;
  const k = 1 - Math.min(1, Math.max(0, adsBlend));
  out[0] = r[0] * k;
  out[1] = r[1] * k;
  out[2] = r[2] * k;
  return out;
}

/**
 * Postura de la recarga del pack (fpPackRig.PACK_VIEW[...].reload: [x, y, z, cabeceo, guiñada, alabeo]) con la mezcla de
 * la recarga (viewmodel.reloadBlend, que vuelve a 0 al cambiar de arma) en `out`: ceros sin postura o sin recarga.
 * @param {readonly number[] | null | undefined} reload
 * @param {number} blend
 * @param {number[]} out 6 valores
 */
export function packReloadPose(reload, blend, out) {
  const k = reload && blend > 0 ? Math.min(1, blend) : 0;
  for (let i = 0; i < 6; i++) out[i] = k ? reload[i] * k : 0;
  return out;
}
