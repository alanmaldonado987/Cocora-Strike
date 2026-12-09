// Recorte por encuadre de los soldados remotos (remoteAvatarState.cullRemoteAvatar, network.updateInterpolation) y
// animación a saltos de los que quedan fuera de cámara y lejos (animLod.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  cullRemoteAvatar, hideRemoteAvatar, showRemoteAvatar, AVATAR_CULL_RADIUS, AVATAR_CULL_RADIUS_CHUTE
} from '../client/js/net/remoteAvatarState.js';
import {
  animationStride, ANIM_LOD_HIDDEN_STRIDE, ANIM_LOD_HIDDEN_FAR_STRIDE, ANIM_LOD_HIDDEN_FAR_DISTANCE
} from '../client/js/player/animLod.js';

const entryOf = () => ({ avatar: { root: { visible: true }, suspend() {}, setEmote() {} } });

test('fuera de cámara y sin sombra no se dibuja; con sombra o en cámara sí', () => {
  const e = entryOf();
  showRemoteAvatar(e);
  cullRemoteAvatar(e, false, false);
  assert.equal(e.avatar.root.visible, false);
  assert.equal(e.avatarShown, true, 'la decisión lógica no cambia');
  cullRemoteAvatar(e, false, true);
  assert.equal(e.avatar.root.visible, true, 'su sombra puede caer en pantalla');
  cullRemoteAvatar(e, true, false);
  assert.equal(e.avatar.root.visible, true);
});

test('un avatar oculto por la lógica (muerto, en la sala) no vuelve por el recorte', () => {
  const e = entryOf();
  hideRemoteAvatar(e);
  cullRemoteAvatar(e, true, true);
  assert.equal(e.avatar.root.visible, false);
  showRemoteAvatar(e);
  assert.equal(e.avatar.root.visible, true);
});

test('la esfera de recorte abarca el arma larga y la vela del paracaídas', () => {
  const cam = new THREE.PerspectiveCamera(72, 16 / 9, 0.1, 1000);
  cam.position.set(0, 1.7, 0);
  cam.lookAt(0, 1.7, -10);
  cam.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const sphere = new THREE.Sphere(new THREE.Vector3(), AVATAR_CULL_RADIUS);
  // Detrás de la cámara: fuera
  sphere.center.set(0, 0.9, 12);
  assert.equal(frustum.intersectsSphere(sphere), false);
  // Justo al borde izquierdo del encuadre, con el cuerpo fuera pero el cañón (≈1.2 m) dentro: cuenta como en cámara
  const halfH = Math.tan(THREE.MathUtils.degToRad(36)) * 10 * (16 / 9);
  sphere.center.set(-halfH - 1.2, 0.9, -10);
  assert.equal(frustum.intersectsSphere(sphere), true);
  assert.ok(AVATAR_CULL_RADIUS_CHUTE > AVATAR_CULL_RADIUS);
});

test('fuera de cámara: cada 8 fotogramas cerca y cada 16 lejos; en cámara como siempre', () => {
  assert.equal(animationStride(10, false), ANIM_LOD_HIDDEN_STRIDE);
  assert.equal(animationStride(ANIM_LOD_HIDDEN_FAR_DISTANCE + 1, false), ANIM_LOD_HIDDEN_FAR_STRIDE);
  assert.equal(animationStride(5, true), 1);
  assert.equal(animationStride(40, true), 2);
  assert.equal(animationStride(100, true), 4);
});

test('network.updateInterpolation recorta con la esfera del avatar después de mostrarlo', () => {
  const src = fs.readFileSync(new URL('../client/js/net/network.js', import.meta.url), 'utf8');
  const upd = src.slice(src.indexOf('  updateInterpolation('));
  const show = upd.indexOf('this.showAvatar(entry);\r\n      entry.avatar.root.rotation') >= 0
    ? upd.indexOf('this.showAvatar(entry);\r\n      entry.avatar.root.rotation')
    : upd.indexOf('this.showAvatar(entry);\n      entry.avatar.root.rotation');
  const cull = upd.indexOf('cullRemoteAvatar(entry, onScreen, entry.avatar.castsShadows)');
  assert.ok(show > 0 && cull > show, 'el recorte va después de showAvatar en el mismo fotograma');
  // El fuego de quien arde sigue la decisión lógica, no el recorte (main.js)
  const main = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.ok(!/setBurning\([^)]*avatar\.root\.visible/.test(main));
});

test('malla con piel: esfera fija y holgada para recortarla también cuando sigue visible por su sombra', async () => {
  const { useAvatarCullSphere, AVATAR_CULL_SPHERE_GROWTH } = await import('../client/js/player/avatarPerf.js');
  const geo = new THREE.BoxGeometry(0.6, 1.8, 0.3);
  const n = geo.attributes.position.count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
  const bone = new THREE.Bone();
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  useAvatarCullSphere(mesh);
  assert.equal(mesh.frustumCulled, true);
  geo.computeBoundingSphere();
  assert.ok(mesh.boundingSphere.radius >= geo.boundingSphere.radius * AVATAR_CULL_SPHERE_GROWTH * 0.99, `radio ${mesh.boundingSphere.radius}`);
  assert.ok(mesh.boundingSphere.radius > 1.4, 'cubre al soldado tumbado o con los brazos abiertos');
  // three la usa tal cual para el encuadre: detrás de la cámara no se dibuja
  const cam = new THREE.PerspectiveCamera(72, 16 / 9, 0.1, 500);
  cam.lookAt(0, 0, -1);
  cam.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  mesh.position.set(0, 0, 10);
  mesh.updateMatrixWorld(true);
  assert.equal(frustum.intersectsObject(mesh), false);
  mesh.position.set(0, 0, -10);
  mesh.updateMatrixWorld(true);
  assert.equal(frustum.intersectsObject(mesh), true);
});

test('nadie decide con root.visible de un remoto (el recorte por encuadre lo cambia): espectar, dron Atlas, fuego', () => {
  for (const f of ['main.js', 'player/droneControl.js', 'ui/teamHud.js', 'world/explosivesFx.js']) {
    const src = fs.readFileSync(new URL(`../client/js/${f}`, import.meta.url), 'utf8');
    assert.ok(!/\be\.avatar\?*\.root\?*\.visible\b|\bentry\.avatar\.root\.visible\b/.test(src), `${f} lee root.visible de un remoto`);
  }
  const main = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  const spec = main.slice(main.indexOf('getSpectateTargets'));
  assert.match(spec.slice(0, 2000), /avatarShown === false/);
});
