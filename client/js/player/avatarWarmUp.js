// client/js/player/avatarWarmUp.js
// Avatares de muestra (uno de cada personaje, como rival y como jugador local) que viven ocultos en la escena para que
// el precalentado de la GPU (core/quality.js warmUpGpu, en la sala y al empezar cada partida) compile sus programas:
// el cuerpo con piel (opaco y, el local, transparente para el fundido de cámara), los guantes de cinco dedos, la placa
// con el nombre, el paracaídas y las armas en tercera persona. Antes se compilaban al verse por primera vez: al subir al
// avión (el avatar local y los de la bodega) y al aterrizar en práctica (los 28 muñecos), con fotogramas de 0.5-1 s en
// la Iris Xe (medido en la tarea 14b). El grupo está oculto y sus matrices no se actualizan cada fotograma
// (matrixWorldAutoUpdate = false); se conservan sus materiales para que three no libere esos programas.
// Compilar no basta con ANGLE (D3D11): el primer dibujo de cada programa aún enlazaba ~100 ms; el grupo va en la cola de
// dibujos de calentamiento de quality.js (warmGroups), que lo dibuja con la pantalla de carga: diminuto y muy por debajo
// del suelo (fuera del plano lejano), no se ve, pero cada programa se usa y cada textura se sube.
import * as THREE from 'three';
import { createVoxelAvatar } from './avatar.js';
import { CHARACTER_VARIANTS } from './characterModels.js';

/**
 * Grupo oculto con un avatar de cada personaje ('base' y las variantes) como rival y como local, todas sus armas.
 * @returns {THREE.Group}
 */
export function createAvatarWarmGroup() {
  const group = new THREE.Group();
  group.name = 'avatarWarmUp';
  group.visible = false;
  group.matrixWorldAutoUpdate = false;
  group.position.set(0, -4000, 0);
  group.scale.setScalar(1e-3);
  for (const id of ['base', ...CHARACTER_VARIANTS.map((v) => v.id)]) {
    for (const local of [false, true]) {
      const avatar = createVoxelAvatar('-', 0, local, null, id, 'auto');
      for (const w of Object.values(avatar.weapons || {})) if (w) w.visible = true;
      group.add(avatar.root);
    }
  }
  group.updateMatrixWorld(true); // una vez: después three no lo recorre (matrixWorldAutoUpdate)
  return group;
}
