// client/js/world/lampGlow.js
// Resplandor de noche de las farolas del Cocora. Cada farola es una sola malla con textura (elementosAssets.js), sin
// ninguna pieza que brille: de noche se le suma un elipsoide cálido en cada cabeza de luz, lo bastante claro para que
// el brillo del postproceso (core/postFx.js: luminancia lineal desde 0,6) lo tome. Una sola malla instanciada para
// todas las farolas del mapa; la prende y la apaga applyTimeOfDay (maleconLoader.js).

import * as THREE from 'three';

/**
 * Cabezas de luz de cada modelo, en el marco de la farola (poste en el origen, apoyada en y = 0, sin girar):
 * [x, y, z, radioX, radioY, radioZ] en metros. Medidas sobre las mallas de `props/streetlight_*.glb` ya normalizadas.
 */
export const LAMP_HEADS = Object.freeze({
  // Poste con un brazo: la luminaria cuelga en la punta del brazo
  streetlightsMountain: [[-0.62, 4.25, 0, 0.18, 0.07, 0.1]],
  // Doble brazo: una luminaria en cada punta
  streetlightsTwin: [
    [-1.25, 4.65, 0, 0.24, 0.07, 0.1],
    [1.25, 4.65, 0, 0.24, 0.07, 0.1]
  ],
  // Farol colonial: el resplandor envuelve la caja de vidrio
  streetlightsLantern: [[-0.03, 3.22, -0.2, 0.4, 0.56, 0.4]]
});

/** Color del resplandor: sumado al cielo de noche pasa de 0,8 de luminancia lineal. */
export const LAMP_GLOW_COLOR = '#ffe6b0';

/**
 * Dónde va cada resplandor en el mundo.
 * @param {Record<string, { x: number, y: number, z: number, rotY?: number, scale?: number }[] | undefined>} props map.props
 * @returns {{ x: number, y: number, z: number, rotY: number, sx: number, sy: number, sz: number }[]}
 */
export function lampGlowSpots(props) {
  const out = [];
  for (const [key, heads] of Object.entries(LAMP_HEADS)) {
    for (const lamp of props?.[key] || []) {
      const s = lamp.scale ?? 1;
      const rotY = lamp.rotY || 0;
      const cos = Math.cos(rotY);
      const sin = Math.sin(rotY);
      for (const [hx, hy, hz, rx, ry, rz] of heads) {
        out.push({
          // Giro sobre Y como el de las mallas instanciadas (Euler de three)
          x: lamp.x + (hx * cos + hz * sin) * s,
          y: lamp.y + hy * s,
          z: lamp.z + (-hx * sin + hz * cos) * s,
          rotY,
          sx: rx * s,
          sy: ry * s,
          sz: rz * s
        });
      }
    }
  }
  return out;
}

/**
 * Malla instanciada con el resplandor de todas las farolas (null si el mapa no tiene).
 * @param {Parameters<typeof lampGlowSpots>[0]} props
 * @returns {THREE.InstancedMesh | null}
 */
export function buildLampGlow(props) {
  const spots = lampGlowSpots(props);
  if (!spots.length) return null;
  // Aditivo: no tapa la farola, la aclara; sin niebla para que de lejos siga siendo un punto de luz
  const material = new THREE.MeshBasicMaterial({
    color: LAMP_GLOW_COLOR,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false
  });
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), material, spots.length);
  mesh.name = 'farolasEncendidas';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  spots.forEach((s, i) => {
    q.setFromEuler(e.set(0, s.rotY, 0));
    mesh.setMatrixAt(i, m.compose(p.set(s.x, s.y, s.z), q, sc.set(s.sx, s.sy, s.sz)));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
