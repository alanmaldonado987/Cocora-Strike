// client/js/world/slopeFit.js
// Acomodo visual de los objetos del valle a la pendiente: cercas, muros y troncos se inclinan a lo largo y se
// hunden un poco según la ladera, y los peñascos en talud bajan su base. Solo cambia el dibujo: las posiciones y los
// choques del mapa (shared/) quedan igual, por eso la inclinación y el descenso tienen tope.

import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
/** Inclinación máxima (rad): más que esto se separaría a la vista de su caja de colisión. */
const MAX_TILT = 0.38;
/** Lo más que puede bajar el centro de un objeto largo en una loma (m). */
const MAX_SINK = 0.45;
/** Hundimiento (m) en llano y en ladera fuerte (pendiente de 0,5 o más): tapa la rendija del lado de abajo. */
const SINK = Object.freeze([0.08, 0.22]);
/** Lo que el lote de foliage.js ya baja todos estos objetos (m). */
const BATCH_SINK = 0.03;
/** Lo más que baja la base de un peñasco (m). */
const MAX_BOULDER_DROP = 2.6;

/**
 * Objetos largos: la altura del suelo en sus dos puntas da el cabeceo. La inclinación va en `tilt` (cuaternión aplicado
 * después de rotY).
 * @param {any[]} list @param {THREE.BufferGeometry} geo @param {{ getTerrainHeightAt: (x: number, z: number) => number, getSlopeAt: (x: number, z: number) => number }} map
 */
export function lieLengthwise(list, geo, map) {
  if (!list?.length) return list;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const size = geo.boundingBox.getSize(new THREE.Vector3());
  const alongX = size.x >= size.z;
  const dir = new THREE.Vector3();
  return list.map((p) => {
    const half = (Math.max(size.x, size.z) * 0.46) * (p.scale || 1);
    const yaw = p.rotY || 0;
    dir.set(alongX ? Math.cos(yaw) : Math.sin(yaw), 0, alongX ? -Math.sin(yaw) : Math.cos(yaw));
    const a = map.getTerrainHeightAt(p.x - dir.x * half, p.z - dir.z * half);
    const b = map.getTerrainHeightAt(p.x + dir.x * half, p.z + dir.z * half);
    const pitch = Math.max(-MAX_TILT, Math.min(MAX_TILT, Math.atan2(b - a, half * 2)));
    const y = Math.max(p.y - MAX_SINK, Math.min(p.y + 0.1, (a + b) / 2));
    const sink = SINK[0] + (SINK[1] - SINK[0]) * Math.min(1, map.getSlopeAt(p.x, p.z) / 0.5) - BATCH_SINK;
    return { ...p, y: y - sink, tilt: new THREE.Quaternion().setFromAxisAngle(dir.clone().cross(UP).normalize(), pitch) };
  });
}

/**
 * Peñascos: donde el suelo cae alrededor, la roca se alarga hacia abajo hasta tocarlo. La cima no se mueve, así que sigue
 * coincidiendo con su colisión.
 * @param {number} sunk lo que el lote ya hunde todas las rocas (m)
 */
export function groundBoulders(list, geo, map, sunk) {
  if (!list?.length) return list;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const box = geo.boundingBox;
  const reach = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.4;
  return list.map((p) => {
    const s = p.scale || 1;
    const r = reach * Math.max(p.sx ?? s, p.sz ?? s);
    let low = Infinity;
    for (let k = 0; k < 8; k++) low = Math.min(low, map.getTerrainHeightAt(p.x + Math.cos((k * Math.PI) / 4) * r, p.z + Math.sin((k * Math.PI) / 4) * r));
    const gap = Math.min(MAX_BOULDER_DROP, p.y - sunk - low);
    if (gap <= 0.05) return p;
    const sy = p.sy ?? s;
    return { ...p, y: p.y - gap, sx: p.sx ?? s, sz: p.sz ?? s, sy: sy + gap / box.max.y };
  });
}
