// test/fpDrive.test.js
// Manos de primera persona en los mandos (client/js/player/fpDrive.js, tarea 16) con los brazos de verdad (arms.glb) y
// los modelos de los vehículos: el centro de cada puño llega al punto de agarre también a tope (volante girado del todo,
// manubrio, cíclico y colectivo en sus extremos) y la manga se alarga hasta el hombro (sin el corte deshilachado).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { setOutfitTextureLoader } = await import('../client/js/player/fpArmsOutfit.js');
setOutfitTextureLoader(() => new THREE.Texture());
const { FpArms } = await import('../client/js/player/fpArms.js');
const { fpDriveMethods } = await import('../client/js/player/fpDrive.js');
const { createVehicleModel, applyVehicleControls } = await import('../client/js/world/vehicleModels.js');
const { createControls, driverEyeOffset, driveKindFor } = await import('../client/js/world/vehicleControls.js');
const VEH = await import('../shared/vehicles.js');

const FP_DIR = new URL('../client/assets/models/fp/', import.meta.url);
const meta = JSON.parse(fs.readFileSync(new URL('packs.json', FP_DIR), 'utf8')).arms;
async function loadArms() {
  const buf = fs.readFileSync(new URL(meta.file, FP_DIR));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return new FpArms(meta, gltf);
}
const arms = await loadArms();

/** Lo mínimo del viewmodel que usa fpDrive: su escena con la cámara en el origen. */
function fakeRig() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 6);
  scene.add(camera);
  return Object.assign(Object.create(fpDriveMethods), {
    packArms: arms,
    arms: null,
    camera,
    scene,
    healProps: null,
    _driveArmsShown: false,
    _driveBlend: 0,
    _driveOcc: null,
    _packArmsReady: null,
    _packArmsRetryAt: 0,
    armsStatus: () => 'ready',
    _equipS: { value: 1, vel: 0 }
  });
}

/**
 * Conduce `type` con el volante/manubrio a `steer` y los mandos `c` desde los ojos del conductor (como camera.js);
 * devuelve la distancia (cm) del centro de cada puño a su agarre.
 */
function reach(type, steer, c = createControls(), pitch = -0.3, yaw = 0) {
  const rig = fakeRig();
  const model = createVehicleModel(type);
  applyVehicleControls(model.userData.parts, c, steer);
  model.updateMatrixWorld(true);
  const t = VEH.VEHICLE_TYPES[type];
  const seat = t.seats[0];
  const off = driverEyeOffset(driveKindFor(type, 0), { back: 0, down: 0 });
  const cam = new THREE.PerspectiveCamera(78, 16 / 9, 0.05, 500);
  cam.position.set(seat.x, seat.y - VEH.SEATED_FEET_BELOW_SEAT + VEH.SEATED_EYE_HEIGHT - off.down, seat.z - off.back);
  cam.lookAt(cam.position.x + Math.sin(yaw) * Math.cos(pitch), cam.position.y + Math.sin(pitch), cam.position.z + Math.cos(yaw) * Math.cos(pitch));
  cam.updateMatrixWorld();
  const info = { vehicle: { type, root: model, controls: c }, driveCamera: cam, steer };
  for (let i = 0; i < 40; i++) rig.solvePackDrive(1 / 60, info);
  arms.root.updateMatrixWorld(true);
  const d = {};
  for (const [side, key, palm] of [['Left', 'left', arms.palmL], ['Right', 'right', arms.palmR]]) {
    const hand = side === 'Left' ? arms.leftHand : arms.rightHand;
    const fist = hand.localToWorld(palm.clone());
    const grip = model.userData.parts.grips[key].getWorldPosition(new THREE.Vector3()).applyMatrix4(cam.matrixWorldInverse);
    d[side] = fist.distanceTo(grip) * 100;
  }
  return d;
}

const TOL_CM = 1.5;
const check = (label, d) => {
  for (const [side, cm] of Object.entries(d)) assert.ok(cm < TOL_CM, `${label} ${side}: puño a ${cm.toFixed(1)} cm del agarre`);
};

test('Hummer: los dos puños en el aro, también con el volante girado del todo a cada lado', () => {
  const full = VEH.VEHICLE_TYPES.hummer.steerMax;
  for (const s of [0, full * 0.5, full, -full * 0.5, -full]) check(`volante ${s.toFixed(2)}`, reach('hummer', s));
  // Mirando abajo y a los lados las manos siguen en el aro (cuelgan del cuerpo, no de la cámara)
  check('mirando abajo a tope', reach('hummer', full, createControls(), -0.8));
  check('mirando a la izquierda', reach('hummer', -full, createControls(), -0.3, 1.1));
});

test('moto y bici: los puños en el manubrio a tope, acelerando (puño girado) y frenando', () => {
  for (const type of ['moto', 'bicycle']) {
    const full = VEH.VEHICLE_TYPES[type].steerMax;
    for (const s of [0, full, -full]) check(`${type} manubrio ${s.toFixed(2)}`, reach(type, s));
    const c = createControls();
    c.throttle = 1;
    c.brake = 1;
    check(`${type} gas y freno`, reach(type, 0, c));
  }
});

test('helicóptero: cíclico y colectivo en sus extremos', () => {
  for (const [x, z, col] of [[1, 0, 1], [-1, 0, -1], [0, 1, 0], [0, -1, 1], [1, 1, 1]]) {
    const c = createControls();
    c.cyclicX = x;
    c.cyclicZ = z;
    c.collective = col;
    check(`cíclico ${x},${z} colectivo ${col}`, reach('helicopter', 0, c));
  }
});

test('manga: un tubo por brazo con el material de los brazos (la ropa) desde el codo hasta pasado el hombro', () => {
  assert.equal(arms.sleeves.length, 2);
  const mats = new Set(arms.materials);
  for (const s of arms.sleeves) {
    assert.ok(mats.has(s.material), 'mismo material (ropa del personaje)');
    assert.ok(s.parent === arms.bones.get('RightArm') || s.parent === arms.bones.get('LeftArm'), 'cuelga del hueso del brazo');
    s.geometry.computeBoundingBox();
    // Llega a la articulación del hombro (el origen del hueso) y no pasa del codo
    const along = arms.bones.get(s.parent === arms.bones.get('RightArm') ? 'RightForeArm' : 'LeftForeArm').position.clone().normalize();
    const pts = s.geometry.attributes.position;
    let tMin = Infinity;
    let tMax = -Infinity;
    for (let i = 0; i < pts.count; i++) {
      const t = new THREE.Vector3().fromBufferAttribute(pts, i).dot(along);
      tMin = Math.min(tMin, t);
      tMax = Math.max(tMax, t);
    }
    const len = arms.bones.get('RightForeArm').position.length();
    assert.ok(tMin < 0 && tMax < len * 0.6, `de ${tMin.toFixed(1)} a ${tMax.toFixed(1)} (brazo de ${len.toFixed(1)})`);
  }
});
