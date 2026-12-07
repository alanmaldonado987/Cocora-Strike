// client/js/player/avatarWarmUp.js
// Avatares de muestra (uno de cada personaje, como rival y como jugador local) que viven ocultos en la escena para que
// sus programas de la GPU estén enlazados antes de la partida: el cuerpo con piel (opaco y, el local, transparente para
// el fundido de cámara), los guantes de cinco dedos, la placa con el nombre, el paracaídas y las armas en tercera
// persona. Antes se compilaban al verse por primera vez: al subir al avión (el avatar local y los de la bodega) y al
// aterrizar en práctica (los 28 muñecos), con fotogramas de 0.5-1 s en la Iris Xe (medido en la tarea 14b).
// Compilar no basta con ANGLE (D3D11): el primer dibujo de cada programa aún enlazaba ~100 ms. Por eso main.js, ya en la
// sala (que se dibuja a 2 fps), los crea de uno en uno y dibuja cada uno aparte en un píxel (quality.js drawIsolated)
// en momentos libres, sin alargar la carga. El grupo está oculto, muy por debajo del suelo y diminuto, y sus matrices
// no se actualizan cada fotograma (matrixWorldAutoUpdate = false); se conservan sus materiales para que three no
// libere esos programas.
import * as THREE from 'three';
import { createVoxelAvatar } from './avatar.js';
import { CHARACTER_VARIANTS, AUTO_VARIANT_COUNT } from './characterModels.js';

/**
 * Avatares de muestra: [personaje, local]. Cada personaje como rival (primero los uniformes que reparte 'auto', los de
 * los bots) y uno como jugador local (materiales transparentes para el fundido de cámara: el mismo tipo de material en
 * todos los personajes, así que basta uno).
 */
export function avatarWarmSpecs() {
  const ids = CHARACTER_VARIANTS.map((v) => v.id);
  const auto = ids.slice(0, AUTO_VARIANT_COUNT);
  const out = [['base', true], ...auto.map((id) => [id, false]), ['base', false]];
  for (const id of ids.slice(AUTO_VARIANT_COUNT)) out.push([id, false]);
  return out;
}

/**
 * Grupo oculto (aún vacío) para los avatares de muestra.
 * @returns {THREE.Group}
 */
export function createAvatarWarmGroup() {
  const group = new THREE.Group();
  group.name = 'avatarWarmUp';
  group.visible = false;
  group.matrixWorldAutoUpdate = false;
  group.position.set(0, -4000, 0);
  group.scale.setScalar(1e-3);
  group.updateMatrixWorld(true);
  return group;
}

/**
 * Añade al grupo un avatar del personaje `id` (rival o local) con todas sus armas, todo visible dentro del grupo oculto
 * y sin recorte por cámara (para dibujarlo aparte o con la cola de calentamiento).
 * @param {THREE.Group} group
 * @param {string} id
 * @param {boolean} local
 * @returns {THREE.Object3D}
 */
export function addWarmAvatar(group, id, local) {
  const avatar = createVoxelAvatar('-', 0, local, null, id, 'auto');
  const root = avatar.root;
  root.traverse((o) => {
    o.visible = true;
    if (/** @type {any} */ (o).isMesh || /** @type {any} */ (o).isSprite) o.frustumCulled = false;
  });
  group.add(root);
  root.updateMatrixWorld(true); // una vez: después three no lo recorre (matrixWorldAutoUpdate del grupo)
  return root;
}

/** Cede hasta un momento libre tras el siguiente fotograma (o 300 ms como mucho). */
export function idleSlice() {
  return new Promise((resolve) => {
    const idle = () => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => resolve(), { timeout: 300 }) : setTimeout(resolve, 30));
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(idle, 0));
    else setTimeout(idle, 16);
  });
}
