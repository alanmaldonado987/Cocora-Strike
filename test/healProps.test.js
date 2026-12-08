// Objetos de curarse (client/js/player/healProps.js, tarea 20): perfil del antebrazo medido de la malla, venda en espiral
// pegada a la manga y que gana grosor, lo enrollado por rango de dibujo, botiquín con tapa en bisagra e inyector.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  measureLimbProfile, profileRadius, limbPointsFromSkin, buildWrapGeometry, wrapIndexCount, createWrapMesh, setWrapAmount,
  healMaterials, createRollModel, setRollAmount, createMedkitModel, setMedkitState, createInjectorModel, setInjectorState,
  placeStrip, BANDAGE_DIMS, medkitTabPoint
} from '../client/js/player/healProps.js';

/** Antebrazo de prueba: elipse (rx 4 cm, rz 3 cm) a lo largo de +Y de 0 a 25 cm, un poco cónico. */
function forearmPoints(holes = false) {
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * 0.25;
    const k = 1 - 0.2 * (t / 0.25);
    for (let j = 0; j < 48; j++) {
      const a = (j / 48) * Math.PI * 2;
      if (holes && a > 1 && a < 2) continue;
      pts.push(0.04 * k * Math.cos(a), t, 0.03 * k * Math.sin(a));
    }
  }
  return new Float32Array(pts);
}

test('perfil del antebrazo: radio por altura y ángulo, sin huecos', () => {
  const pr = measureLimbProfile(forearmPoints(), [0, 1, 0], 0, 0.25);
  assert.deepEqual(pr.u, [1, 0, 0]);
  const r0 = profileRadius(pr, 0.05, 0); // a lo ancho (x)
  const r90 = profileRadius(pr, 0.05, Math.PI / 2); // a lo hondo (z)
  assert.ok(r0 > 0.036 && r0 < 0.043, `ancho ${r0}`);
  assert.ok(r90 > 0.026 && r90 < 0.034, `hondo ${r90}`);
  assert.ok(profileRadius(pr, 0.22, 0) < r0, 'más fino hacia la muñeca');
  const holes = measureLimbProfile(forearmPoints(true), [0, 1, 0], 0, 0.25);
  for (const r of holes.radii) assert.ok(r > 0.02, 'huecos rellenados con los vecinos');
});

test('perfil desde una malla con piel: solo los vértices de ese hueso, en su espacio', () => {
  const pts = forearmPoints();
  const n = pts.length / 3;
  const g = new THREE.BufferGeometry();
  // El hueso está en y = 1 (los vértices de la malla, desplazados) y la mitad de los vértices son de otro hueso
  const pos = new Float32Array(n * 3 * 2);
  const si = new Uint16Array(n * 4 * 2);
  const sw = new Float32Array(n * 4 * 2);
  for (let i = 0; i < n; i++) {
    pos.set([pts[i * 3], pts[i * 3 + 1] + 1, pts[i * 3 + 2]], i * 3);
    pos.set([5, 5, 5], (n + i) * 3);
    si.set([1, 0, 0, 0], i * 4);
    sw.set([1, 0, 0, 0], i * 4);
    si.set([0, 0, 0, 0], (n + i) * 4);
    sw.set([1, 0, 0, 0], (n + i) * 4);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const root = new THREE.Bone();
  const fore = new THREE.Bone();
  fore.position.y = 1;
  root.add(fore);
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
  mesh.add(root);
  mesh.bind(new THREE.Skeleton([root, fore]));
  const out = limbPointsFromSkin(mesh, fore);
  assert.equal(out.length, pts.length);
  for (let i = 0; i < out.length; i++) assert.ok(Math.abs(out[i] - pts[i]) < 1e-5);
});

test('venda en espiral: siempre por fuera de la manga, cada vuelta sobre la anterior, y el extremo donde acaba', () => {
  const pr = measureLimbProfile(forearmPoints(), [0, 1, 0], 0, 0.25);
  const geo = buildWrapGeometry(pr, { tStart: 0.2, tEnd: 0.08, turns: 3, scale: 1 });
  const pos = geo.attributes.position;
  const ud = geo.userData;
  assert.equal(pos.count, ud.samples * 2);
  assert.equal(geo.index.count, ud.segments * 6);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const a = Math.atan2(-z, x); // v = axis × u = −z
    assert.ok(r >= profileRadius(pr, y, a) + BANDAGE_DIMS.gap - 1e-6, `vértice ${i} dentro de la manga`);
  }
  // Grosor: el mismo punto del brazo una vuelta después queda más fuera (la vuelta nueva tapa a la anterior)
  const K = ud.segments / 3;
  const rAt = (i) => Math.hypot(pos.getX(i * 2), pos.getZ(i * 2));
  assert.ok(rAt(K + 2) > rAt(2), 'segunda vuelta por encima de la primera');
  // Hacia el codo: la tira avanza de tStart a tEnd
  assert.ok(pos.getY(pos.count - 1) < pos.getY(1));
  const lead = ud.lead(1, new THREE.Vector3());
  assert.ok(lead.distanceTo(ud.end.pos) < 1e-9);
  // Caras hacia fuera
  const a = new THREE.Vector3().fromBufferAttribute(pos, geo.index.getX(0));
  const b = new THREE.Vector3().fromBufferAttribute(pos, geo.index.getX(1)).sub(a);
  const c = new THREE.Vector3().fromBufferAttribute(pos, geo.index.getX(2)).sub(a);
  const n = new THREE.Vector3().fromBufferAttribute(geo.attributes.normal, geo.index.getX(0));
  assert.ok(b.cross(c).dot(n) > 0);
});

test('lo enrollado: rango de dibujo creciente, invisible sin nada y entera al final', () => {
  const pr = measureLimbProfile(forearmPoints(), [0, 1, 0], 0, 0.25);
  const geo = buildWrapGeometry(pr, { tStart: 0.2, tEnd: 0.08, turns: 3, scale: 1 });
  let prev = -1;
  for (let k = 0; k <= 100; k++) {
    const c = wrapIndexCount(geo, k / 100);
    assert.ok(c >= prev && c % 6 === 0);
    prev = c;
  }
  assert.equal(wrapIndexCount(geo, 1), geo.index.count);
  const m = createWrapMesh(geo, new THREE.MeshBasicMaterial());
  setWrapAmount(m, 0);
  assert.equal(m.visible, false);
  setWrapAmount(m, 0.5);
  assert.equal(m.visible, true);
  m.onBeforeRender();
  assert.equal(geo.drawRange.count, wrapIndexCount(geo, 0.5));
  // Dos avatares con la misma geometría: cada uno dibuja lo suyo
  const m2 = createWrapMesh(geo, new THREE.MeshBasicMaterial());
  setWrapAmount(m2, 1);
  m2.onBeforeRender();
  assert.equal(geo.drawRange.count, geo.index.count);
  m.onBeforeRender();
  assert.equal(geo.drawRange.count, wrapIndexCount(geo, 0.5));
});

test('botiquín: la tapa gira en su bisagra, dentro el inyector solo abierto; inyector: aguja al apretar', () => {
  const mats = healMaterials('fp');
  assert.equal(healMaterials('fp'), mats, 'materiales compartidos');
  const kit = createMedkitModel(mats);
  setMedkitState(kit, 0, true);
  const { hinge, slot } = kit.userData.parts;
  assert.ok(Math.abs(hinge.rotation.z) < 1e-12, 'cerrada');
  assert.equal(slot.visible, false, 'cerrado no se dibuja lo de dentro');
  setMedkitState(kit, 1, true);
  assert.ok(hinge.rotation.z > 1.5, 'abierta hacia la izquierda');
  // La lengüeta (canto derecho) sube y pasa a la izquierda al abrir
  const tab0 = medkitTabPoint(kit, new THREE.Matrix4(), new THREE.Vector3());
  setMedkitState(kit, 0, true);
  const tabC = medkitTabPoint(kit, new THREE.Matrix4(), new THREE.Vector3());
  setMedkitState(kit, 1, true);
  assert.ok(tabC.x > 0.05 && tab0.x < tabC.x && tab0.y > tabC.y + 0.05, 'lengüeta a la derecha cerrada, arriba y a la izquierda abierta');
  assert.equal(slot.visible, true);
  setMedkitState(kit, 1, false);
  assert.equal(slot.visible, false, 'el inyector está en la mano');
  const inj = createInjectorModel(mats);
  setInjectorState(inj, 0);
  assert.equal(inj.userData.parts.needle.visible, false);
  setInjectorState(inj, 1);
  assert.equal(inj.userData.parts.needle.visible, true);
  // Geometrías compartidas entre copias
  assert.equal(createInjectorModel(mats).children[0].geometry, inj.children[0].geometry);
  const roll = createRollModel(mats);
  setRollAmount(roll, 1);
  assert.ok(roll.userData.body.scale.x < 1 && roll.userData.body.scale.x > 0.4, 'el rollo adelgaza');
});

test('trozo suelto de venda: caja entre dos puntos, ancho a lo largo del brazo', () => {
  const p = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  placeStrip(p, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -0.1), new THREE.Vector3(1, 0, 0), 0.05, 0.002);
  assert.ok(Math.abs(p.position.z + 0.05) < 1e-9);
  assert.ok(Math.abs(p.scale.z - 0.1) < 1e-9);
  const x = new THREE.Vector3(1, 0, 0).applyQuaternion(p.quaternion);
  assert.ok(Math.abs(Math.abs(x.x) - 1) < 1e-9, 'ancho a lo largo de across');
  placeStrip(p, new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(1, 0, 0), 0.05, 0.002);
  assert.equal(p.visible, false);
});
