// client/js/ui/loadoutPortraits.js
// Retratos para las tarjetas del selector de la sala: cada personaje (con su pose de espera) y cada arma inicial
// (con la apariencia elegida en la armería). Se dibujan una vez con un renderizador WebGL propio y pequeño que se
// libera al terminar; el resultado son imágenes (data URL), así las tarjetas no mantienen contextos WebGL vivos.
import * as THREE from 'three';
import { createSoldierPortraitModel } from '../player/soldierAvatar.js';
import { createWeaponVariantMesh } from '../player/weaponVariants.js';
import { createParachutePortraitModel } from '../player/parachuteModel.js';

const CHAR_W = 180;
const CHAR_H = 240;
const WEAPON_W = 200;
const WEAPON_H = 110;
const CHUTE_W = 200;
const CHUTE_H = 180;

function withRenderer(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#f8fafc', '#3f4a3a', 1.9));
  const key = new THREE.DirectionalLight('#fff4e0', 2.2);
  key.position.set(1.6, 2.8, 2.6);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#9fd3ff', 0.9);
  rim.position.set(-2, 1.5, -2);
  scene.add(rim);
  try {
    return draw(renderer, scene, canvas);
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

/**
 * @param {string[]} ids personajes de shared/loadout.js (los que no tengan modelo se omiten)
 * @returns {Map<string, string>} id -> data URL PNG
 */
export function renderCharacterPortraits(ids) {
  const out = new Map();
  withRenderer(CHAR_W, CHAR_H, (renderer, scene, canvas) => {
    const camera = new THREE.PerspectiveCamera(24, CHAR_W / CHAR_H, 0.1, 20);
    // Plano americano: de las rodillas a la cabeza, en tres cuartos
    camera.position.set(1.05, 1.32, 3.1);
    camera.lookAt(0, 1.12, 0);
    for (const id of ids) {
      const model = createSoldierPortraitModel(id);
      if (!model) continue;
      model.rotation.y = 0.32;
      scene.add(model);
      renderer.render(scene, camera);
      out.set(id, canvas.toDataURL('image/png'));
      scene.remove(model);
    }
  });
  return out;
}

/**
 * @param {Array<{ id: string, skin: string }>} weapons ranura del arma y apariencia elegida
 * @returns {Map<string, string>} id -> data URL PNG
 */
export function renderWeaponPortraits(weapons) {
  const out = new Map();
  withRenderer(WEAPON_W, WEAPON_H, (renderer, scene, canvas) => {
    const camera = new THREE.PerspectiveCamera(28, WEAPON_W / WEAPON_H, 0.01, 20);
    for (const { id, skin } of weapons) {
      const mesh = createWeaponVariantMesh(id, skin);
      if (!mesh) continue;
      const holder = new THREE.Group();
      holder.add(mesh);
      const box = new THREE.Box3().setFromObject(mesh);
      mesh.position.sub(box.getCenter(new THREE.Vector3()));
      // De perfil (cañón a la derecha), un poco desde arriba
      holder.rotation.y = Math.PI / 2;
      holder.rotation.z = 0.08;
      const size = box.getSize(new THREE.Vector3()).length() || 0.5;
      camera.position.set(0, size * 0.18, size * 1.05);
      camera.lookAt(0, 0, 0);
      scene.add(holder);
      renderer.render(scene, camera);
      out.set(id, canvas.toDataURL('image/png'));
      scene.remove(holder);
    }
  });
  return out;
}

/**
 * Renderiza retratos 3D de los paracaídas GLB para el selector de equipamiento del lobby.
 * @param {string[]} ids
 * @returns {Map<string, string>}
 */
export function renderParachutePortraits(ids) {
  const out = new Map();
  withRenderer(CHUTE_W, CHUTE_H, (renderer, scene, canvas) => {
    const camera = new THREE.PerspectiveCamera(34, CHUTE_W / CHUTE_H, 0.1, 30);
    for (const id of ids) {
      const model = createParachutePortraitModel(id);
      if (!model) continue;
      const box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      const dim = box.getSize(new THREE.Vector3());
      model.position.sub(center);
      model.rotation.y = 0.48;
      model.rotation.x = 0.14;
      const span = Math.max(dim.x, dim.y, dim.z, 1.0);
      camera.position.set(0, span * 0.12, span * 1.52);
      camera.lookAt(0, 0, 0);
      scene.add(model);
      renderer.render(scene, camera);
      out.set(id, canvas.toDataURL('image/png'));
      scene.remove(model);
    }
  });
  return out;
}
