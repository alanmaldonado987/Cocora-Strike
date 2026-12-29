// test/puebloSalento.test.js
// El pueblo de Salento: una calle empedrada que sale de la plaza hacia el este, con una fila de casas a cada lado, de
// frente a la calle (shared/map/salentoTown.js). El resto de las fincas del valle sigue en sus sitios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap, createPlayerKinematicState, stepPlayer, SIM_DT, PLAYER_STATE } from '../shared/mapData.js';
import { SURFACE } from '../shared/config.js';
import { POIS } from '../shared/map/pois.data.js';
import { DH_TYPES } from '../shared/map/destructibleHouses.js';
import { SALENTO_SIDEWALK, SALENTO_TOWN, TOWN_BUILDINGS, salentoTownLots, salentoTownRect } from '../shared/map/salentoTown.js';

const S = POIS.salento;
const streetZ = S.z + SALENTO_TOWN.streetZ;

for (const seed of [7, 12345]) {
  test(`pueblo de Salento (semilla ${seed}): ocho casas en dos filas, de frente a la calle, sobre terreno plano y empedrado`, () => {
    const map = generateCocoraMap(seed);
    const lots = salentoTownLots(S);
    assert.equal(lots.length, 8);
    const plaza = map.getTerrainHeightAt(S.x + 38, S.z + 30); // (la plaza, lejos de las raíces del árbol)
    const town = [];
    for (const lot of lots) {
      const h = map.destructibleHouses.find((x) => x.key === lot.key && Math.hypot(x.x - lot.x, x.z - lot.z) < 0.01);
      assert.ok(h, `falta ${lot.key} en su lote`);
      town.push(h);
      assert.ok(Math.abs(h.y - plaza) < 0.05, `${lot.key}: a ${(h.y - plaza).toFixed(2)} m de la altura de la plaza`);
      // De frente a la calle: su puerta de entrada (la más cercana al eje) queda del lado de la calle
      const doors = map.doors.filter((d) => d.house === h.id && !d.shutter);
      assert.ok(doors.length >= 1);
      const front = doors.reduce((a, b) => (Math.abs(b.z - streetZ) < Math.abs(a.z - streetZ) ? b : a));
      const side = Math.sign(h.z - streetZ);
      assert.equal(Math.sign(front.z - streetZ), side, `${lot.key}: la puerta quedó al otro lado de la calle`);
      assert.ok(Math.abs(front.z - streetZ) < Math.abs(h.z - streetZ), `${lot.key}: la puerta mira hacia afuera`);
      assert.ok(Math.abs(front.z - streetZ) >= SALENTO_TOWN.streetHalf, `${lot.key}: la puerta invade la calzada`);
      // Con su arbolito adentro
      assert.ok(h.tree && Math.abs(h.tree.z - h.z) < DH_TYPES[h.key].dims[2] / 2);
    }
    // Las casas no se pisan entre sí ni invaden la calzada
    const box = (h) => {
      const [w, , d] = DH_TYPES[h.key].dims;
      return [h.x - w / 2, h.x + w / 2, h.z - d / 2, h.z + d / 2];
    };
    for (let i = 0; i < town.length; i++) {
      const a = box(town[i]);
      // (un edificio de pueblo va sin retiro: su andén toca justo el borde de la calzada)
      assert.ok(a[2] > streetZ + SALENTO_TOWN.streetHalf - 0.01 || a[3] < streetZ - SALENTO_TOWN.streetHalf + 0.01, `${town[i].key}: sobre la calzada`);
      for (let j = i + 1; j < town.length; j++) {
        const b = box(town[j]);
        assert.ok(a[1] < b[0] || b[1] < a[0] || a[3] < b[2] || b[3] < a[2], `${town[i].key} y ${town[j].key} se pisan`);
      }
    }
    // Terreno del pueblo: plano, a la altura de la plaza, y empedrado en la calle
    const rect = salentoTownRect(S);
    for (let x = rect.x0 + 4; x <= rect.x1 - 4; x += 6) {
      for (let z = rect.z0 + 4; z <= rect.z1 - 4; z += 6) {
        assert.ok(Math.abs(map.getTerrainHeightAt(x, z) - plaza) < 0.06, `desnivel en (${x.toFixed(0)}, ${z.toFixed(0)})`);
      }
      assert.equal(map.getSurfaceAt(x, streetZ), SURFACE.TOWN_COBBLESTONE, 'la calle va empedrada');
    }
    // Sin árboles, rocas ni edificaciones de época dentro del pueblo
    const own = new Set(['house_chunk', 'door', 'window', 'sill', 'house_tree', 'town_sidewalk']);
    for (const c of map.colliders.allColliders) {
      const cx = c.minX !== undefined ? (c.minX + c.maxX) / 2 : c.x;
      const cz = c.minZ !== undefined ? (c.minZ + c.maxZ) / 2 : c.z;
      if (cx > rect.x0 + 6 && cx < rect.x1 - 3 && cz > rect.z0 + 3 && cz < rect.z1 - 3) assert.ok(own.has(c.tag), `${c.tag} dentro del pueblo`);
    }
    // El sendero al Caserío arranca al final de la calle
    assert.ok(map.trailSegments.some((t) => Math.abs(t[0] - rect.x1) < 0.01 && Math.abs(t[1] - streetZ) < 0.01), 'el sendero no sale de la calle');
    // Y las demás fincas del valle siguen ahí: todos los tipos de casa, 15 en total
    assert.equal(map.destructibleHouses.length, 15);
    for (const key of Object.keys(DH_TYPES)) {
      const outside = map.destructibleHouses.some((h) => h.key === key && !town.includes(h));
      // Las fincas, por todo el valle; los edificios de pueblo (con andén), solo en la calle
      if (TOWN_BUILDINGS.has(key)) {
        assert.ok(!outside, `${key} fuera del pueblo`);
        assert.ok(town.some((h) => h.key === key), `${key} no está en el pueblo`);
      } else assert.ok(outside, `${key} fuera del pueblo`);
    }
  });
}

test('la calle del pueblo se camina de punta a punta sin tropezar con nada', () => {
  const map = generateCocoraMap(7);
  const rect = salentoTownRect(S);
  for (const off of [-3.5, 0, 3.5]) {
    const z = streetZ + off;
    const p = createPlayerKinematicState({ x: S.x + 44, y: map.getTerrainHeightAt(S.x + 44, z) + 0.05, z, onGround: true, state: PLAYER_STATE.GROUND });
    const input = { moveX: 1, moveZ: 0, yaw: Math.PI / 2, pitch: 0, buttons: 0 };
    for (let n = 0; n < 40 / SIM_DT && p.x < rect.x1 - 2; n++) stepPlayer(p, input, SIM_DT, map);
    assert.ok(p.x >= rect.x1 - 2, `por z ${off}: se frenó en x ${(p.x - S.x).toFixed(1)}`);
    assert.ok(Math.abs(p.z - z) < 0.5, `por z ${off}: se desvió ${(p.z - z).toFixed(2)} m`);
  }
});

test('las fincas de la calle tienen andén: del borde de la calzada a la base de la casa, y se sube caminando', () => {
  const map = generateCocoraMap(7);
  const walks = map.salentoTown.sidewalks;
  const fincas = salentoTownLots(S).filter((l) => !TOWN_BUILDINGS.has(l.key));
  assert.equal(walks.length, fincas.length);
  assert.ok(walks.length >= 3);
  const y = map.salentoTown.y;
  const H = SALENTO_SIDEWALK.height;
  for (const w of walks) {
    // Empieza justo en el borde de la calzada y no la invade
    assert.ok(Math.abs(Math.abs(w.curbZ - streetZ) - SALENTO_TOWN.streetHalf) < 1e-6, `${w.key}: no arranca en el borde de la calzada`);
    assert.ok(Math.abs(w.parts[0].x0 - w.x0) < 1e-3 && Math.abs(w.parts.at(-1).x1 - w.x1) < 1e-3, `${w.key}: no cubre todo el frente`);
    for (const p of w.parts) {
      assert.ok(p.depth >= SALENTO_TOWN.setback - 1e-6, `${w.key}: más corto que el retiro`);
      assert.ok(p.depth <= SALENTO_TOWN.setback + SALENTO_SIDEWALK.maxReach + 0.05, `${w.key}: se mete ${p.depth} m`);
      const x = (p.x0 + p.x1) / 2;
      // Encima se pisa a 18 cm de la calle; un paso antes, en la calzada, no
      const floor = map.getFloorBelowY(x, y + 0.9, w.curbZ + w.dir * 0.3);
      assert.ok(Math.abs(floor - (y + H)) < 0.02, `${w.key}: junto al borde el piso queda a ${(floor - y).toFixed(2)} m`);
      // La losa choca hasta el fondo (ahí puede haber encima un poste del alero, así que se mira la losa misma)
      const zFar = w.curbZ + w.dir * (p.depth - 0.05);
      const slab = map.colliders.allColliders.find((c) => c.tag === 'town_sidewalk' && x > c.minX && x < c.maxX && zFar > c.minZ && zFar < c.maxZ);
      assert.ok(slab && slab.walkableTop && Math.abs(slab.maxY - (y + H)) < 1e-6, `${w.key}: la losa no llega al fondo`);
      assert.ok(map.getFloorBelowY(x, y + 0.9, w.curbZ - w.dir * 0.3) < y + 0.05, `${w.key}: el andén invade la calzada`);
    }
    // De la calzada a la casa caminando: sube al andén sin saltar y se mete bien adentro de la losa
    const p0 = w.parts.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a));
    const x = (p0.x0 + p0.x1) / 2;
    const p = createPlayerKinematicState({ x, y: y + 0.05, z: w.curbZ - w.dir * 2, onGround: true, state: PLAYER_STATE.GROUND });
    const input = { moveX: 0, moveZ: w.dir, yaw: 0, pitch: 0, buttons: 0 };
    const goal = w.curbZ + w.dir * (p0.depth - 1);
    for (let n = 0; n < 6 / SIM_DT && (goal - p.z) * w.dir > 0; n++) stepPlayer(p, input, SIM_DT, map);
    assert.ok((goal - p.z) * w.dir <= 0, `${w.key}: no subió al andén (se quedó a ${Math.abs(p.z - w.curbZ).toFixed(2)} m del borde)`);
    assert.ok(Math.abs(p.y - (y + H)) < 0.03, `${w.key}: sobre el andén los pies quedan a ${(p.y - y).toFixed(2)} m`);
  }
});
