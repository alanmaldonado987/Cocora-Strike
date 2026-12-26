// test/aircraftCrew.test.js
// Bloque 6D: las aeronaves ya no dibujan tripulantes de cápsulas; dejan puestos (anclajes) que el juego rellena
// con el soldado jugable real. Se comprueba la geometría de esos puestos y que las empuñaduras sigan al afuste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildAC130Transport } from '../client/js/models/ac130Transport.js';
import { buildCH47Transport } from '../client/js/models/ch47Transport.js';

const rigs = [buildAC130Transport(), buildCH47Transport()];

for (const rig of rigs) {
  test(`${rig.id}: puestos de tripulación (2 pilotos y un artillero por afuste) sin muñecos de cápsulas`, () => {
    const stations = rig.crewStations || [];
    const pilots = stations.filter((s) => s.userData.crew?.role === 'pilot');
    const gunners = stations.filter((s) => s.userData.crew?.role === 'gunner');
    assert.equal(pilots.length, 2);
    assert.equal(gunners.length, rig.turrets.length);
    // Ninguna malla de cápsula (los antiguos tripulantes eran cápsulas y esferas)
    let capsules = 0;
    rig.group.traverse((o) => {
      if (o.isMesh && o.geometry?.type === 'CapsuleGeometry') capsules++;
    });
    assert.equal(capsules, 0, `${rig.id}: quedan ${capsules} mallas de cápsula`);
    // Los anclajes están vacíos: el soldado real se añade desde el juego
    for (const s of stations) assert.equal(s.children.length, 0);
  });

  test(`${rig.id}: butacas de cabina con altura y respaldo realistas y manos en los mandos`, () => {
    for (const s of rig.crewStations.filter((st) => st.userData.crew.role === 'pilot')) {
      const c = s.userData.crew;
      assert.ok(c.seatTopY > 0.35 && c.seatTopY < 0.5, `cojín a ${c.seatTopY} m del piso`);
      assert.ok(c.backZ < -0.12 && c.backZ > -0.3, `respaldo a ${c.backZ} m`);
      assert.ok(c.handL && c.handR, 'ambas manos tienen un mando');
      // Mandos delante del asiento (la colectiva del CH-47 va junto a la cadera) y por encima del cojín
      rig.group.updateMatrixWorld(true);
      for (const h of [c.handL, c.handR]) {
        const p = s.worldToLocal(h.getWorldPosition(new THREE.Vector3())).multiplyScalar(c.airScale);
        assert.ok(p.z > 0.05 && p.z < 0.6, `mando a ${p.z.toFixed(2)} m al frente`);
        assert.ok(p.y > c.seatTopY && p.y < c.seatTopY + 0.6, `mando a ${p.y.toFixed(2)} m de alto`);
      }
    }
  });

  test(`${rig.id}: las empuñaduras siguen pan/tilt del afuste y el artillero queda dentro del fuselaje`, () => {
    const gunners = rig.crewStations.filter((s) => s.userData.crew.role === 'gunner');
    rig.group.updateMatrixWorld(true);
    const before = gunners.map((s) => s.userData.crew.gripL.getWorldPosition(new THREE.Vector3()));
    rig.aimTurrets(new THREE.Vector3(60, -50, 30));
    rig.setFiring(true);
    for (let i = 0; i < 40; i++) rig.update(0.05, { pitch: 0, roll: 0 });
    rig.group.updateMatrixWorld(true);
    gunners.forEach((s, i) => {
      const c = s.userData.crew;
      assert.ok(c.gripL.parent === c.mount.recoil && c.gripR.parent === c.mount.recoil, 'empuñaduras en el grupo de retroceso');
      const after = c.gripL.getWorldPosition(new THREE.Vector3());
      assert.ok(after.distanceTo(before[i]) > 0.02, 'la empuñadura se movió con el afuste');
      // Pies del artillero en el piso de la bodega y más cerca del eje que el afuste (no atraviesa la ventana)
      assert.ok(Math.abs(s.position.x) < Math.abs(c.mount.pan.position.x), 'el artillero está dentro de la bodega');
    });
  });
}
