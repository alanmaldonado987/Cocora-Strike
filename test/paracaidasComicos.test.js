// test/paracaidasComicos.test.js
// Paracaídas cómicos hechos por código (client/js/player/parachuteBuilders.js): están en el catálogo de la sala, se arman
// sin GLB, cuelgan de las manos como los de tela y comparten geometría y materiales entre copias.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PARACHUTE_OPTIONS, sanitizeLoadout } from '../shared/loadout.js';
import { PARACHUTE_FUN_STYLES, PARACHUTE_CLOTH_STYLES } from '../shared/map/openingStyles.js';
import { register } from 'node:module';

// Los módulos del cliente importan '/shared/...': el cargador de las herramientas lo resuelve
register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { buildParachuteTemplate, isFunParachute } = await import('../client/js/player/parachuteBuilders.js');
const { createParachuteRig, createParachutePortraitModel, disposeParachuteRig, resolveParachuteStyle, PARACHUTE_HARNESS_MOUNT_Y } = await import('../client/js/player/parachuteModel.js');
const { isSharedCocoraResource } = await import('../client/js/world/cocoraAssets.js');

test('catálogo: los cuatro cómicos se pueden elegir en la sala y no entran en el reparto automático', () => {
  assert.equal(PARACHUTE_FUN_STYLES.length, 4);
  for (const id of PARACHUTE_FUN_STYLES) {
    assert.ok(PARACHUTE_OPTIONS.some((o) => o.id === id && o.label && o.hint), id);
    assert.equal(sanitizeLoadout({ parachute: id }).parachute, id);
    assert.equal(isFunParachute(id), true);
    assert.ok(!PARACHUTE_CLOTH_STYLES.includes(id));
    assert.equal(resolveParachuteStyle(id, 0), id);
  }
  // Todo lo elegible tiene modelo: de tela o cómico
  for (const o of PARACHUTE_OPTIONS) assert.ok(o.id === 'auto' || PARACHUTE_CLOTH_STYLES.includes(o.id) || isFunParachute(o.id), o.id);
  for (let i = 0; i < 12; i++) assert.ok(PARACHUTE_CLOTH_STYLES.includes(resolveParachuteStyle('auto', i)));
  for (let i = 0; i < 12; i++) assert.ok(PARACHUTE_CLOTH_STYLES.includes(resolveParachuteStyle(i)), 'los paquetes aéreos, de tela');
});

test('modelos: cada cómico se arma, es liviano y queda a la altura de las manos', () => {
  const size = new THREE.Vector3();
  for (const id of PARACHUTE_FUN_STYLES) {
    const tpl = buildParachuteTemplate(id);
    assert.ok(tpl, id);
    const box = new THREE.Box3().setFromObject(tpl);
    box.getSize(size);
    let meshes = 0;
    let tris = 0;
    tpl.traverse((o) => {
      if (!o.isMesh) return;
      meshes++;
      tris += o.geometry.attributes.position.count / 3;
      assert.ok(isSharedCocoraResource(o.geometry) && isSharedCocoraResource(o.material), `${id}: recursos compartidos`);
      const p = o.geometry.attributes.position.array;
      for (let i = 0; i < p.length; i += 97) assert.ok(Number.isFinite(p[i]), `${id}: vértices válidos`);
    });
    // (la bicicleta lleva sus piezas móviles aparte: cuadro, dirección, ruedas, bielas y pedales)
    // (y los globos, tres grupos que se mecen más el nudo)
    assert.ok(meshes >= 1 && meshes <= (id === 'parachute_bicycle' ? 9 : id === 'parachute_balloons' ? 4 : 2), `${id}: ${meshes} mallas`);
    assert.ok(tris < 9000, `${id}: ${tris} triángulos`);
    assert.ok(size.x > 0.5 && size.x < 4 && size.z < 4, `${id}: ancho ${size.x.toFixed(2)}`);
    if (id === 'parachute_bicycle') {
      // La bicicleta va debajo: sillín bajo la cadera y ruedas por los pies, sin llegar al suelo del personaje
      assert.ok(box.max.y < 0.2 && box.min.y > -PARACHUTE_HARNESS_MOUNT_Y - 0.05, `bicicleta entre ${box.min.y.toFixed(2)} y ${box.max.y.toFixed(2)}`);
    } else {
      // Los demás van por encima de la cabeza (unos 12 cm sobre las manos)
      assert.ok(box.max.y > 1.2, `${id}: llega a ${box.max.y.toFixed(2)}`);
      assert.ok(box.min.y > -0.2, `${id}: nada por debajo de las manos`);
    }
  }
  assert.equal(buildParachuteTemplate('parachute_inventado'), null);
});

test('en el personaje: se cuelga a la altura del arnés, solo el de bolsas lleva bandas y al quitarlo no libera lo compartido', () => {
  for (const id of PARACHUTE_FUN_STYLES) {
    const rig = createParachuteRig(id, 3);
    assert.equal(rig.userData.parachuteStyle, id);
    assert.equal(rig.userData.isFunParachute, true);
    assert.equal(rig.position.y, PARACHUTE_HARNESS_MOUNT_Y);
    assert.equal(rig.visible, false);
    const risers = rig.children.some((c) => c.name === 'parachuteRisers');
    assert.equal(risers, id === 'parachute_trash', id);
    // Dos copias comparten la geometría
    const other = createParachuteRig(id, 5);
    const geos = (r) => {
      const out = [];
      r.traverse((o) => o.isMesh && o.name.startsWith('fun') && out.push(o.geometry));
      return out;
    };
    assert.deepEqual(geos(rig), geos(other));
    let disposed = 0;
    for (const g of geos(rig)) g.addEventListener('dispose', () => disposed++);
    disposeParachuteRig(rig);
    assert.equal(rig.children.length, 0);
    assert.equal(disposed, 0, `${id}: la geometría compartida sigue viva`);
    disposeParachuteRig(other);
    assert.ok(createParachutePortraitModel(id), `${id}: retrato para la sala`);
  }
});

test('agarre: sombrilla y globos van en la mano derecha; la bicicleta trae pedales, dirección y ruedas que giran', () => {
  for (const id of ['parachute_umbrella', 'parachute_balloons']) {
    const g = buildParachuteTemplate(id).userData.grip;
    assert.ok(g && g.right.length === 3 && !g.left, id);
    assert.ok(g.right[0] < -0.1 && g.right[2] > 0, `${id}: a la derecha (-X) y por delante`);
  }
  for (const id of ['parachute_military', 'parachute_tactical', 'parachute_airdrop', 'parachute_trash']) {
    const tpl = buildParachuteTemplate(id);
    assert.equal(tpl.userData.grip, undefined, `${id}: a dos manos`);
    assert.equal(tpl.userData.bike, undefined);
  }
  const bike = buildParachuteTemplate('parachute_bicycle');
  for (const name of ['bikeSteer', 'bikeCrank', 'bikePedalL', 'bikePedalR', 'bikeWheelF', 'bikeWheelR']) assert.ok(bike.getObjectByName(name), name);
  assert.ok(bike.getObjectByName('bikeSteer').getObjectByName('bikeWheelF'), 'la rueda delantera gira con la dirección');
  assert.ok(bike.getObjectByName('bikeCrank').getObjectByName('bikePedalL'), 'los pedales giran con las bielas');
  const { axis, grips } = bike.userData.bike;
  assert.ok(Math.abs(Math.hypot(...axis) - 1) < 1e-6 && axis[1] > 0.9, 'eje de dirección casi vertical');
  assert.ok(grips.left[0] > 0.2 && grips.right[0] < -0.2, 'un puño a cada lado');
  // Al girar las bielas media vuelta, los pedales cambian de sitio: uno arriba y otro abajo
  bike.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  const yL0 = bike.getObjectByName('bikePedalL').getWorldPosition(p).y;
  const yR0 = bike.getObjectByName('bikePedalR').getWorldPosition(p).y;
  bike.getObjectByName('bikeCrank').rotation.x = Math.PI;
  bike.updateMatrixWorld(true);
  const yL1 = bike.getObjectByName('bikePedalL').getWorldPosition(p).y;
  assert.ok(yL0 > yR0 + 0.3 && Math.abs(yL1 - yR0) < 1e-6);
  // El clon del avatar conserva los datos y los nombres
  const rig = createParachuteRig('parachute_bicycle', 0);
  const model = rig.getObjectByName('parachuteModel');
  assert.ok(model.userData.bike && model.getObjectByName('bikeCrank'));
  disposeParachuteRig(rig);
});

test('bicicleta: al virar a la derecha (D) la rueda delantera apunta a la derecha del personaje', async () => {
  const { bikeSteerAngle } = await import('../client/js/player/soldierAvatar.js');
  const bike = buildParachuteTemplate('parachute_bicycle');
  const axis = new THREE.Vector3().fromArray(bike.userData.bike.axis);
  const front = (steer) => new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(axis, bikeSteerAngle(steer)));
  // El personaje mira a +Z: su derecha es -X y su izquierda +X
  assert.ok(front(1).x < -0.3, 'derecha');
  assert.ok(front(-1).x > 0.3, 'izquierda');
  assert.ok(Math.abs(front(0).x) < 1e-9, 'recto');
  assert.equal(bikeSteerAngle(5), bikeSteerAngle(1), 'acotado');
});

test('globos: tres grupos que se mecen sobre el nudo del puño, a destiempo, y se quedan atrás al moverse', async () => {
  const { swayAngles } = await import('../client/js/player/soldierAvatar.js');
  const tpl = buildParachuteTemplate('parachute_balloons');
  const names = tpl.userData.sway;
  assert.equal(names.length, 3);
  const grip = tpl.userData.grip.right;
  for (const n of names) {
    const g = tpl.getObjectByName(n);
    assert.ok(g && g.children.length === 1, n);
    // Gira sobre el nudo, que está en el puño
    assert.ok(Math.hypot(g.position.x - grip[0], g.position.y - grip[1], g.position.z - grip[2]) < 0.06, `${n}: pivote en el puño`);
    // Al girar el grupo, sus globos se mueven; el nudo no
    tpl.updateMatrixWorld(true);
    const box0 = new THREE.Box3().setFromObject(g);
    g.rotation.z = 0.2;
    tpl.updateMatrixWorld(true);
    const box1 = new THREE.Box3().setFromObject(g);
    const cx = (b) => (b.min.x + b.max.x) / 2;
    assert.ok(cx(box0) - cx(box1) > 0.2, `${n}: girar sobre +Z lo lleva hacia -X (se movió ${(cx(box0) - cx(box1)).toFixed(2)} m)`);
    g.rotation.z = 0;
  }
  // Quietos: vaivén pequeño, distinto en cada grupo y en cada momento
  const a = swayAngles(1, 0, 0, 0, { x: 0, z: 0 });
  const b = swayAngles(1, 1, 0, 0, { x: 0, z: 0 });
  const c = swayAngles(2.3, 0, 0, 0, { x: 0, z: 0 });
  assert.ok(Math.abs(a.z - b.z) > 0.005 && Math.abs(a.z - c.z) > 0.005, 'a destiempo');
  for (let t = 0; t < 40; t += 0.37) {
    const s = swayAngles(t, 2, 0, 0, { x: 0, z: 0 });
    assert.ok(Math.abs(s.x) < 0.09 && Math.abs(s.z) < 0.1, 'vaivén suave');
  }
  // Promedio en el tiempo: al virar a la derecha se van a la izquierda (+X: giro z negativo); al avanzar, atrás (giro x negativo)
  const mean = (steer, fwd) => {
    let x = 0;
    let z = 0;
    for (let k = 0; k < 400; k++) {
      const s = swayAngles(k * 0.25, 0, steer, fwd, { x: 0, z: 0 });
      x += s.x / 400;
      z += s.z / 400;
    }
    return { x, z };
  };
  assert.ok(mean(1, 0).z < -0.15 && mean(-1, 0).z > 0.15, 'se quedan atrás al virar');
  assert.ok(mean(0, 1).x < -0.1, 'se quedan atrás al avanzar');
  const up = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(0, 0, mean(1, 0).z));
  assert.ok(up.x > 0.1, 'virando a la derecha el racimo cae hacia la izquierda del personaje (+X)');
});
