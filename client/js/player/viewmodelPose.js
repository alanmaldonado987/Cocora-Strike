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
  long: { pos: [0.27, -0.2, -0.22], rot: [0, 0.18, -0.08] },
  // Subfusil: más corto, un poco más lejos para que no llene media pantalla
  smg: { pos: [0.25, -0.2, -0.26], rot: [0, 0.18, -0.08] },
  // Francotirador y ametralladora: la telescópica y el asa sobresalen por arriba; más bajos y a la derecha
  sniper: { pos: [0.29, -0.26, -0.26], rot: [0, 0.2, -0.1] },
  lmg_m60: { pos: [0.31, -0.28, -0.28], rot: [-0.02, 0.2, -0.12] },
  // Pistola y revólver: a medio brazo (las dos manos en la empuñadura, codos abajo), la boca hacia la mira
  pistol: { pos: [0.18, -0.2, -0.5], rot: [-0.03, 0.18, 0] },
  // Arma blanca y explosivo: su posición la fija viewmodel.js; solo el leve giro de siempre
  fists: { pos: [0.28, -0.22, -0.42], rot: [0, -0.035, 0] },
  throwable: { pos: [0.2, -0.17, -0.36], rot: [0, -0.035, 0] }
};

/** Armas cortas: comparten la postura de la pistola. */
const HANDGUN_IDS = new Set(['pistol', 'revolver']);

/**
 * Postura de cadera del arma: la propia si la tiene; si no, la de su clase (corta o larga).
 * @param {string} weaponId
 * @returns {{ pos: number[], rot: number[] }}
 */
export function hipPose(weaponId) {
  return FP_HIP_POSE[weaponId] || (HANDGUN_IDS.has(weaponId) ? FP_HIP_POSE.pistol : FP_HIP_POSE.long);
}
