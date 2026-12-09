// client/js/player/adsView.js
// Apuntando y disparando en primera persona (lógica pura, sin THREE; se prueba en test/adsView.test.js).
//
// Al apuntar, el plano cercano de la cámara del arma sube hasta justo antes de la mira (adsNear de viewmodel.js y
// fpPackRig.js): lo que queda entre el ojo y el alza (culata, cajón) no tapa la vista. Pero el retroceso trae el arma
// hacia el ojo (hasta 12 cm por código, más el golpe del clip de disparo de algunos packs) y ese plano fijo cortaba el
// alza, el cajón y los guantes: desaparecían texturas y se veía el interior del arma (mallas a una cara). Dos arreglos:
//  - adsRecoil: al apuntar el retroceso hacia atrás se queda corto (y con tope) y el cabeceo, menor; en cadera el de
//    siempre (el arma "golpea" en el hombro, la mira no se mete en el ojo).
//  - adsNearPlane: el plano cercano retrocede lo que el arma se acerca al ojo respecto a su reposo apuntando (medido
//    cada fotograma en el punto de la mira, así vale también para el golpe del clip): se ve siempre la misma sección.

/**
 * Retroceso por código al apuntar: z = parte del de cadera (con tope en m), cabeceo = parte del de cadera.
 * @type {Readonly<{ z: number, maxZ: number, pitch: number }>}
 */
export const ADS_KICK = Object.freeze({ z: 0.45, maxZ: 0.03, pitch: 0.6 });

/**
 * Retroceso aplicado al pivote del arma, mezclado con el apuntado. Escribe [z, cabeceo] en out (sin asignar).
 * @param {number} recoilZ retroceso hacia atrás en cadera (m)
 * @param {number} recoilPitch cabeceo en cadera (rad)
 * @param {number} adsBlend 0..1
 * @param {number[]} out
 */
export function adsRecoil(recoilZ, recoilPitch, adsBlend, out) {
  const b = Math.min(1, Math.max(0, adsBlend));
  const zAds = Math.min(recoilZ * ADS_KICK.z, ADS_KICK.maxZ);
  out[0] = recoilZ + (zAds - recoilZ) * b;
  out[1] = recoilPitch * (1 - b * (1 - ADS_KICK.pitch));
  return out;
}

/**
 * Plano cercano de la cámara del arma: el mínimo en cadera y el de la mira (nearAds) al apuntar (curva b², como antes),
 * menos lo que el punto de la mira está más cerca del ojo que en reposo apuntando (relief): el plano retrocede con el
 * arma y la distancia mira-plano se mantiene.
 * @param {number} nearMin plano cercano en cadera (m)
 * @param {number} nearAds plano cercano apuntando en reposo (m)
 * @param {number} adsBlend 0..1
 * @param {number} relief distancia del ojo al punto de la mira apuntando en reposo (m)
 * @param {number} depth distancia de ese punto al ojo ahora, a lo largo de la mirada (m)
 */
export function adsNearPlane(nearMin, nearAds, adsBlend, relief, depth) {
  const b2 = adsBlend * adsBlend;
  const kick = Math.max(0, relief - depth);
  return Math.max(nearMin, nearMin + (nearAds - nearMin - kick) * b2);
}
