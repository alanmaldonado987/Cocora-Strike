// client/js/player/footIK.js
// Pies en el terreno (módulo puro: se prueba en Node). El avatar se apoya en la cota del suelo bajo su centro; en
// escalones, rampas y laderas cada pie mide el suelo bajo sí mismo y se desplaza esa diferencia (IK de dos huesos de
// la pierna). Si un pie queda más bajo que el centro, la cadera baja lo necesario para que esa pierna llegue.
// Todo se suaviza en el tiempo para no dar saltos al pisar un borde.

export const FOOT_IK = Object.freeze({
  /** Desnivel máximo (m) que corrige un pie: más que eso es un borde, no un escalón. */
  maxStepM: 0.45,
  /** Si el centro está a más de esto (m) del suelo, el soldado está en el aire y no se aplica. */
  groundedTolM: 0.2,
  /** Altura (m) sobre el soldado desde la que se busca el suelo (escalones y losas por encima de los pies). */
  probeUpM: 0.6,
  /** Rapidez del suavizado (1/s). */
  smoothRate: 12
});

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createFootIKState() {
  return { w: 0, drop: 0, off: [0, 0] };
}

/**
 * Actualiza peso, desfase de cada pie y descenso de cadera (suavizados). Devuelve el peso 0..1.
 * @param {{w:number,drop:number,off:number[]}} st
 * @param {number} dt
 * @param {boolean} enabled soldado cerca, en suelo y en locomoción
 * @param {number} rootY cota del soldado
 * @param {number} rootGround suelo bajo el centro
 * @param {number} groundL suelo bajo el pie izquierdo
 * @param {number} groundR suelo bajo el pie derecho
 */
export function updateFootIK(st, dt, enabled, rootY, rootGround, groundL, groundR) {
  const k = Math.min(1, Math.max(0, dt) * FOOT_IK.smoothRate);
  const grounded = enabled && Number.isFinite(rootGround) && Math.abs(rootGround - rootY) < FOOT_IK.groundedTolM;
  st.w += ((grounded ? 1 : 0) - st.w) * k;
  let minOff = 0;
  for (let i = 0; i < 2; i++) {
    const g = i === 0 ? groundL : groundR;
    const target = grounded && Number.isFinite(g) ? clamp(g - rootGround, -FOOT_IK.maxStepM, FOOT_IK.maxStepM) : 0;
    st.off[i] += (target - st.off[i]) * k;
    if (st.off[i] < minOff) minOff = st.off[i];
  }
  st.drop += (minOff - st.drop) * k;
  return st.w;
}
