// client/js/core/textureSharpness.js
// Nitidez de las texturas que se ven de cerca: el arma, las miras y los brazos en primera persona (y las mismas armas y
// miras en el suelo, que comparten la textura de color). Sus caras se ven muy de canto (el lomo del cajón y el riel al
// apuntar, el costado del guardamanos en la cadera) y, solo con mipmaps, la GPU elige el nivel por el eje más
// comprimido y la textura queda borrosa. El filtrado anisótropo toma varias muestras a lo largo de ese eje.
// Medido en la GPU del usuario (Intel Iris Xe, 1366×768): 1, 4, 8 y 16 muestras cuestan lo mismo dentro del ruido
// (±0.1 ms por fotograma con el arma en mano), en todas las calidades. WebGLRenderer lo limita al máximo de la GPU.

/** Muestras de filtrado anisótropo de las texturas de primera persona (todas las calidades). */
export const FP_TEXTURE_ANISOTROPY = 8;

/**
 * Sube el filtrado anisótropo de una textura al de primera persona (nunca lo baja). Hay que llamarlo antes de que la
 * textura se suba a la GPU: three solo aplica la anisotropía al subirla.
 * @template {{ anisotropy: number } | null | undefined} T
 * @param {T} texture
 * @param {number} [level]
 * @returns {T}
 */
export function sharpenTexture(texture, level = FP_TEXTURE_ANISOTROPY) {
  if (texture && !(texture.anisotropy >= level)) texture.anisotropy = level;
  return texture;
}
