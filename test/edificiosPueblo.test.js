// test/edificiosPueblo.test.js
// Los edificios de pueblo de la calle de Salento (casa con terraza, bar, centro médico y escuela): van pegados a la
// calzada con su andén, traen varios cofres repartidos por los cuartos y la escuela tiene las ventanas abiertas (sin
// vidrio), que se saltan como un muro bajo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap, createPlayerKinematicState, stepPlayer, SIM_DT, PLAYER_STATE } from '../shared/mapData.js';
import { findVaultableObstacle, VAULT_KIND } from '../shared/physics/vault.js';
import { POIS } from '../shared/map/pois.data.js';
import { DH_TYPES, HOUSE_CHESTS } from '../shared/map/destructibleHouses.js';
import { CASAS_3D } from '../shared/map/casas3d.data.js';
import { SALENTO_TOWN, TOWN_BUILDINGS, salentoTownLots } from '../shared/map/salentoTown.js';

const S = POIS.salento;
const streetZ = S.z + SALENTO_TOWN.streetZ;
const map = generateCocoraMap(7);
const town = map.destructibleHouses.filter((h) => TOWN_BUILDINGS.has(h.key));

test('cada edificio grande trae sus cofres adentro, en cuartos distintos y lejos del arbolito', () => {
  for (const h of map.destructibleHouses) {
    const want = HOUSE_CHESTS[h.key] || 0;
    assert.equal((h.chests || []).length, want, `${h.key}: cofres`);
    if (!want) continue;
    const type = DH_TYPES[h.key];
    const all = [h.tree, ...h.chests];
    for (const [i, c] of h.chests.entries()) {
      // En el piso de adentro (ni en el andén ni en un patio más bajo) y bajo techo de la propia casa
      assert.ok(Math.abs(c.y - (h.y + type.floorY)) < 0.07, `${h.key} cofre ${i}: a ${(c.y - h.y).toFixed(2)} m`);
      const roof = map.colliders.queryNear(c.x, c.z, 0.6).some((k) => k.type === 'box' && k.meta?.house === h.id && k.minX <= c.x && k.maxX >= c.x && k.minZ <= c.z && k.maxZ >= c.z && k.minY > c.y + 1.7);
      assert.ok(roof, `${h.key} cofre ${i}: sin techo`);
      for (const o of all) if (o !== c) assert.ok(Math.hypot(o.x - c.x, o.z - c.z) >= 2.49, `${h.key} cofre ${i}: pegado a otro`);
      for (const l of map.lootSpawns) assert.ok(Math.hypot(l.x - c.x, l.z - c.z) >= 1.19, `${h.key} cofre ${i}: sobre el botín suelto`);
    }
  }
  // Los del pueblo traen bastantes: la escuela, la que más
  assert.ok(HOUSE_CHESTS.escuela_pueblo >= 5 && HOUSE_CHESTS.escuela_pueblo > HOUSE_CHESTS.bar_pueblo);
  assert.ok(town.reduce((n, h) => n + h.chests.length + 1, 0) >= 20, 'al menos 20 cofres en los edificios de pueblo');
});

test('la escuela tiene las ventanas abiertas: sin vidrio, y se entra saltando el alféizar', () => {
  const school = town.find((h) => h.key === 'escuela_pueblo');
  assert.ok(school);
  const open = CASAS_3D.escuela_pueblo.windows.filter((w) => w[6] < 0);
  assert.equal(open.length, 25);
  assert.equal(map.windows.filter((w) => w.house === school.id).length, 0, 'ningún vidrio');
  const sills = map.colliders.allColliders.filter((c) => c.tag === 'sill' && c.meta?.house === school.id);
  assert.equal(sills.length, 25);
  assert.ok(sills.every((c) => !c.meta.windowId));
  // Desde el andén, de frente a cada vano de la fachada: se salta de un brinco y se cae adentro
  const front = sills.filter((c) => Math.abs((c.minZ + c.maxZ) / 2 - streetZ) < SALENTO_TOWN.streetHalf + 2.6);
  assert.ok(front.length >= 8, `vanos a la calle: ${front.length}`);
  let crossed = 0;
  for (const c of front) {
    const x = (c.minX + c.maxX) / 2;
    const z = (c.minZ + c.maxZ) / 2;
    const out = Math.sign(streetZ - z);
    const yaw = Math.atan2(0, -out);
    const p = createPlayerKinematicState({ x, y: c.maxY + 0.4, z: z + out * 1.5, onGround: false, state: PLAYER_STATE.GROUND });
    const still = { moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0 };
    for (let n = 0; n < 90; n++) stepPlayer(p, still, SIM_DT, map);
    for (let n = 0; n < 60; n++) stepPlayer(p, { ...still, moveZ: -out }, SIM_DT, map);
    assert.ok(Math.abs(p.z - z) < 1.0, `no llegó al vano: quedó a ${Math.abs(p.z - z).toFixed(2)} m`);
    const v = findVaultableObstacle(map, p.x, p.y, p.z, yaw);
    if (!v) continue; // (un pupitre del otro lado no deja sitio para caer)
    assert.equal(v.kind, VAULT_KIND.VAULT, `alféizar a ${(c.maxY - p.y).toFixed(2)} m`);
    assert.equal(v.breakWindowId ?? null, null);
    assert.ok((v.endZ - z) * out < 0, 'cae adentro');
    crossed++;
  }
  assert.ok(crossed >= front.length * 0.6, `se cruzan ${crossed} de ${front.length}`);
});
