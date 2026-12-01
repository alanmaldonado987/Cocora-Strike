// tools/splash_scene.js
/* global window */
// Compone y captura el arte de la pantalla de carga (client/assets/ui/splash.jpg) con los modelos reales del juego:
// los cinco personajes de la sala armados frente al monumento COCORA, con explosivos y armas pesadas en el suelo.
// Lo sirve tools/capture_splash.mjs; desde la consola de http://localhost:3002/?debug (cuando el juego ya cargó):
//   await import('/__splash-scene.js').then((m) => m.captureSplash())

const CHARACTERS = ['selva', 'oficial', 'paisa', 'montana', 'guerrillero'];
const WEAPONS = ['sniper', 'assault_rifle', 'rocket_launcher', 'lmg_m60', 'shotgun'];
// Formación en V (metros desde el monumento): el del centro, adelante
const LAYOUT = [[-4.6, 3.6], [-2.3, 5.0], [0, 6.3], [2.3, 5.0], [4.6, 3.6]];
// Giro extra de cada uno sobre "mirar a la cámara": la pose de apuntado gira el torso a la derecha
const YAW_OFFSETS = [1.2, 1.0, 0.85, 0.7, 0.5];
// Botín en el suelo: [ranura, variante, dx, dz, escala, giro]
const PROPS = [
  ['throwable', 'v2:granada-fragmentacion', -1.3, 7.2, 2.2, 0.3],
  ['throwable', 'v2:molotov', 1.4, 7.4, 1.6, -0.5],
  ['throwable', 'glb:landmine', -3.3, 6.5, 1.5, 0],
  ['mortar_60mm', 'glb:mortar_60mm', 3.6, 6.3, 1.0, 0.8],
  ['lmg_m60', 'glb:m60', -2.4, 5.4, 1.0, 1.2],
  ['throwable', 'v2:granada-humo', 0.3, 7.7, 2.0, 1.0]
];

export async function captureSplash({ width = 1920, height = 1080, quality = 0.86 } = {}) {
  const { THREE, renderer, scene, world, localPlayer } = window.__cocoro;
  const { createVoxelAvatar } = await import('/js/player/avatar.js');
  const { createWeaponVariantMesh } = await import('/js/player/weaponVariants.js');
  const map = world.mapData;
  const mon = map.cocoraMonument;
  const cx = mon.x + 2;
  const ground = (x, z) => map.getGroundHeightAt(x, z, mon.y + 3);

  const cam = new THREE.PerspectiveCamera(44, width / height, 0.1, 1500);
  cam.position.set(cx, mon.y + 1.45, mon.z + 12.2);
  cam.lookAt(cx, mon.y + 2.25, mon.z);

  const added = [];
  const avatars = CHARACTERS.map((character, i) => {
    const a = createVoxelAvatar('', i, true, null, character);
    const x = cx + LAYOUT[i][0];
    const z = mon.z + LAYOUT[i][1];
    a.root.position.set(x, ground(x, z), z);
    a.root.rotation.y = Math.atan2(cam.position.x - x, cam.position.z - z) + YAW_OFFSETS[i];
    a.setWeapon(WEAPONS[i]);
    scene.add(a.root);
    added.push(a.root);
    return a;
  });
  // Varios pasos de animación para que la pose de apuntado quede asentada
  for (let f = 0; f < 160; f++) {
    avatars.forEach((a, i) => a.animate(0, 'ground', WEAPONS[i], -0.05, 'idle', 0.05, false, false, false, 0, -1));
  }
  for (const [slot, id, dx, dz, s, yaw] of PROPS) {
    const mesh = createWeaponVariantMesh(slot, id);
    if (mesh.userData.muzzleFlash) mesh.userData.muzzleFlash.visible = false;
    mesh.scale.multiplyScalar(s);
    if (slot === 'lmg_m60') mesh.rotation.z = Math.PI / 2 - 0.1; // tumbada de lado
    const holder = new THREE.Group();
    holder.add(mesh);
    const x = cx + dx;
    const z = mon.z + dz;
    holder.position.set(x, ground(x, z), z);
    holder.rotation.y = yaw;
    scene.add(holder);
    holder.updateMatrixWorld(true);
    holder.position.y -= new THREE.Box3().setFromObject(holder).min.y - holder.position.y;
    added.push(holder);
  }

  // La vegetación cercana se genera alrededor del jugador: se lo lleva junto a la cámara
  localPlayer.x = cam.position.x;
  localPlayer.y = cam.position.y;
  localPlayer.z = cam.position.z;
  for (let i = 0; i < 6; i++) {
    world.updateRenderBudget?.(localPlayer, cam, 0.05);
    await new Promise((r) => setTimeout(r, 60));
  }

  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.render(scene, cam);
  const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', quality));
  renderer.setPixelRatio(prevRatio);
  renderer.setSize(prevSize.x, prevSize.y, false);
  for (const o of added) o.removeFromParent();

  const res = await fetch('/__splash', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  return res.json();
}

/**
 * Fondo del lobby (client/assets/ui/lobby_bg.jpg): el valle con el monumento COCORA en la colina, enmarcado por
 * palmas de cera, sin personajes (el lobby dibuja encima, en 3D, el personaje elegido).
 */
export async function captureLobbyBackground({ width = 1920, height = 1080, quality = 0.85 } = {}) {
  const { THREE, renderer, scene, world, localPlayer } = window.__cocoro;
  const map = world.mapData;
  const mon = map.cocoraMonument;
  const cam = new THREE.PerspectiveCamera(55, width / height, 0.1, 1500);
  const px = mon.x + 22;
  const pz = mon.z + 46;
  cam.position.set(px, map.getTerrainHeightAt(px, pz) + 5, pz);
  cam.lookAt(mon.x - 2, mon.y + 2, mon.z);
  localPlayer.x = px;
  localPlayer.y = cam.position.y;
  localPlayer.z = pz;
  for (let i = 0; i < 8; i++) {
    world.updateRenderBudget?.(localPlayer, cam, 0.05);
    await new Promise((r) => setTimeout(r, 60));
  }
  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.render(scene, cam);
  const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', quality));
  renderer.setPixelRatio(prevRatio);
  renderer.setSize(prevSize.x, prevSize.y, false);
  const res = await fetch('/__splash?name=lobby_bg', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  return res.json();
}
