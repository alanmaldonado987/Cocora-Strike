// client/js/world/seaPlane.js
// Mar abierto de un escenario en altamar (map.seaLevel): un disco hasta el horizonte con las mismas texturas de agua
// del río (materials.js: su corriente y sus ondas se animan en world.update, así el mar también se mueve), repetidas
// cada SEA_TILE m. Módulo hoja (solo THREE): se prueba en Node.

import * as THREE from 'three';

/** Radio del mar (m): dentro del plano lejano de la cámara, como el paisaje del valle. */
const SEA_RADIUS = 1100;
/** Metros de mar que cubre una repetición de las texturas. */
const SEA_TILE = 14;

/**
 * El mar del mapa, o null si el mapa no tiene (los de tierra).
 * @param {{ seaLevel?: number }} map
 * @param {{ waterTexture: THREE.Texture, waterNormalTexture?: THREE.Texture | null }} textures
 * @returns {THREE.Mesh | null}
 */
export function buildSeaPlane(map, { waterTexture, waterNormalTexture }) {
  if (!Number.isFinite(map.seaLevel)) return null;
  const geo = new THREE.CircleGeometry(SEA_RADIUS, 64);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / SEA_TILE, pos.getZ(i) / SEA_TILE);
  geo.translate(0, map.seaLevel, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: '#2c6d8c',
    map: waterTexture,
    normalMap: waterNormalTexture || null,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.12,
    metalness: 0.22
  });
  const sea = new THREE.Mesh(geo, mat);
  sea.name = 'mar';
  sea.receiveShadow = true;
  sea.userData.noCameraBlock = true;
  sea.matrixAutoUpdate = false;
  sea.updateMatrix();
  return sea;
}
