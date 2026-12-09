// client/js/player/fpPackSight.js
// Línea de mira de hierro de un pack de primera persona (lógica pura, arrays [x, y, z] en el espacio del rig; se prueba
// en test/fpPackState.test.js). packs.json mide el alza en el FONDO de su ranura (AKM) o en el centro de la apertura
// (M4) y el punto de mira en la cima del poste. Con la línea ranura→cima el poste queda tapado por el borde de la
// ranura; el tirador real pone la cima del poste a ras del borde superior: el ojo sube `lift` sobre el fondo de la
// ranura y mira a la cima del poste, que queda en el centro de la pantalla.

/**
 * @param {number[]} rear alza (fondo de la ranura o centro de la apertura)
 * @param {number[]} front cima del poste del punto de mira
 * @param {number[]} up arriba del arma (unitario)
 * @param {number} lift cuánto sube el ojo sobre `rear` (m); 0 = la línea medida
 * @param {number} relief distancia del ojo al alza (m)
 * @returns {{ eye: number[], dir: number[] }} ojo y dirección (unitaria) de la mirada hacia la cima del poste
 */
export function ironSightLine(rear, front, up, lift, relief) {
  const r = [rear[0] + up[0] * lift, rear[1] + up[1] * lift, rear[2] + up[2] * lift];
  const d = [front[0] - r[0], front[1] - r[1], front[2] - r[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const dir = [d[0] / len, d[1] / len, d[2] / len];
  return { eye: [r[0] - dir[0] * relief, r[1] - dir[1] * relief, r[2] - dir[2] * relief], dir };
}
