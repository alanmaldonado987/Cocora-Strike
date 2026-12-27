// test/puertasDiaNoche.test.js
// Las casas del Cocora empiezan la partida con parte de sus puertas y contraventanas abiertas si es de día y con todo
// cerrado si es de noche; y sus ventanas se cruzan con el salto por ventana (W + Espacio), que rompe el vidrio, siempre
// que las contraventanas estén abiertas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap, createPlayerKinematicState, stepPlayer, SIM_DT, PLAYER_STATE } from '../shared/mapData.js';
import { findVaultableObstacle, VAULT_KIND, VAULT_LOW_MAX, SILL_CLIMB_MAX } from '../shared/physics/vault.js';
import { interactablesMethods, HOUSE_OPEN_DAY } from '../server/room/interactables.js';
import { HOUSE_NIGHT_LIGHTS, litHouseIds, litWindowIds } from '../shared/map/destructibleHouses.js';

/** Sala mínima con la lógica de puertas sobre un mapa real. */
function houseRoom(map, timeOfDay, seed = 7) {
  const room = Object.assign(Object.create(interactablesMethods), {
    map,
    seed,
    timeOfDay,
    doorsById: new Map(),
    windowsById: new Map(),
    io: { emit() {} }
  });
  room.syncMapInteractiveIndex();
  return room;
}

const houseDoors = (map) => map.doors.filter((d) => d.house !== undefined);
const openIds = (map) => houseDoors(map).filter((d) => d.isOpen).map((d) => d.id).join();

test('de noche todo cerrado; de día, parte de las puertas y contraventanas abiertas, igual para la misma semilla', () => {
  const map = generateCocoraMap(7);
  const all = houseDoors(map);
  assert.ok(all.length > 40, `${all.length} puertas y hojas de casa`);

  // De noche solo quedan abiertas contraventanas de las casas con la luz prendida; ninguna puerta
  houseRoom(map, 'night').applyHouseOpenings();
  const lit = litHouseIds(map, 7);
  const withTree = map.destructibleHouses.filter((h) => h.tree).length;
  assert.equal(lit.size, Math.ceil(withTree * HOUSE_NIGHT_LIGHTS.share), 'casas con la luz prendida');
  const openAtNight = all.filter((d) => d.isOpen);
  assert.ok(openAtNight.length > 0, 'alguna contraventana abierta en las casas encendidas');
  const litWindows = litWindowIds(map, 7);
  for (const d of openAtNight) {
    assert.ok(d.shutter, `${d.id}: de noche no se abre ninguna puerta`);
    assert.ok(lit.has(d.house), `${d.id}: abierta en una casa sin luz`);
    assert.ok(litWindows.has(d.window), `${d.id}: no es de las ventanas junto al bombillo`);
  }
  // En cada casa encendida, las ventanas más cercanas al bombillo (HOUSE_NIGHT_LIGHTS.windows), con las dos hojas
  // (una casa con menos ventanas abre las que tenga)
  assert.ok(litWindows.size >= lit.size && litWindows.size <= lit.size * HOUSE_NIGHT_LIGHTS.windows, `${litWindows.size} ventanas`);
  assert.equal(new Set(openAtNight.map((d) => d.window)).size, litWindows.size);
  for (const d of all) assert.equal(d.collider.enabled, !d.isOpen, d.id);
  const nightIds = openIds(map);
  assert.deepEqual([...litHouseIds(map, 7)], [...lit], 'las mismas casas para la misma semilla');

  houseRoom(map, 'day').applyHouseOpenings();
  const doors = all.filter((d) => !d.shutter);
  const shutters = all.filter((d) => d.shutter);
  const share = (list) => list.filter((d) => d.isOpen).length / list.length;
  assert.ok(Math.abs(share(doors) - HOUSE_OPEN_DAY.doors) < 0.25, `puertas abiertas: ${(share(doors) * 100).toFixed(0)} %`);
  assert.ok(Math.abs(share(shutters) - HOUSE_OPEN_DAY.shutters) < 0.2, `contraventanas abiertas: ${(share(shutters) * 100).toFixed(0)} %`);
  // Abierta: sin colisión (se pasa). Las dos hojas de una ventana van juntas
  for (const d of all) assert.equal(d.collider.enabled, !d.isOpen, d.id);
  const byWindow = new Map();
  for (const d of shutters) byWindow.set(d.window, (byWindow.get(d.window) || new Set()).add(d.isOpen));
  for (const [win, states] of byWindow) assert.equal(states.size, 1, `${win}: una hoja abierta y otra cerrada`);

  // Lo decide la semilla: la misma partida da lo mismo; otra semilla, otro reparto
  const first = openIds(map);
  houseRoom(map, 'day').applyHouseOpenings();
  assert.equal(openIds(map), first);
  houseRoom(map, 'day', 8).applyHouseOpenings();
  assert.notEqual(openIds(map), first);
  // Y volver a la noche deja lo mismo que la primera noche (un mapa que quedó armado de la partida anterior)
  houseRoom(map, 'night').applyHouseOpenings();
  assert.equal(openIds(map), nightIds);
});

/**
 * Un jugador que llega por fuera a una ventana: se deja caer a 1,6 m de ella y camina hasta topar con el muro. Así
 * queda de pie donde de verdad se puede estar (el corredor de la casa, o el terreno si ese lado no tiene).
 */
function walkTo(map, win) {
  const h = map.destructibleHouses[win.house];
  const nx = win.axis === 'x' ? 1 : 0;
  const nz = win.axis === 'z' ? 1 : 0;
  const out = Math.sign((win.x - h.x) * nx + (win.z - h.z) * nz) || 1;
  const yaw = Math.atan2(-nx * out, -nz * out);
  const p = createPlayerKinematicState({ x: win.x + nx * out * 1.6, y: win.y + 1.2, z: win.z + nz * out * 1.6, onGround: false, state: PLAYER_STATE.GROUND });
  const still = { moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0 };
  for (let n = 0; n < 90; n++) stepPlayer(p, still, SIM_DT, map);
  for (let n = 0; n < 60; n++) stepPlayer(p, { ...still, moveX: -nx * out, moveZ: -nz * out }, SIM_DT, map);
  return { p, yaw, h, dist: Math.abs((p.x - win.x) * nx + (p.z - win.z) * nz) };
}

test('salto por ventana en las casas: con las contraventanas abiertas se cruza y rompe el vidrio; cerradas, no', () => {
  const map = generateCocoraMap(7);
  const wins = map.windows.filter((w) => w.house !== undefined);
  // El mapa de la semilla 7 es el mismo objeto de la prueba anterior: se parte de todo cerrado
  for (const d of houseDoors(map)) {
    d.isOpen = false;
    d.collider.enabled = true;
  }
  const crossed = {};
  const kinds = new Set();
  for (const win of wins) {
    const leaves = map.doors.filter((d) => d.window === win.id);
    const { p, yaw, h, dist } = walkTo(map, win);
    if (dist > 1.3) continue; // (no llegó a la ventana: algo del corredor lo frenó)
    for (const d of leaves) {
      d.isOpen = false;
      d.collider.enabled = true;
    }
    if (leaves.length) assert.equal(findVaultableObstacle(map, p.x, p.y, p.z, yaw), null, `${h.key} ${win.id}: se cruza con las contraventanas cerradas`);
    for (const d of leaves) {
      d.isOpen = true;
      d.collider.enabled = false;
    }
    const v = findVaultableObstacle(map, p.x, p.y, p.z, yaw);
    const sillUp = win.y - p.y;
    if (sillUp > SILL_CLIMB_MAX) {
      // (la choza: el vano empieza a 1,59 m de su piso y a 2 m del terreno)
      assert.equal(v, null, `${h.key} ${win.id}: alféizar a ${sillUp.toFixed(2)} m`);
      continue;
    }
    if (!v) continue; // (una jardinera bajo la ventana, o un mueble del otro lado que no deja sitio para caer)
    assert.equal(v.breakWindowId, win.id, `${h.key} ${win.id}`);
    // De un brinco si el borde está a la mano; trepando si queda más alto (un lado de la casa sin corredor)
    assert.equal(v.kind, sillUp > VAULT_LOW_MAX ? VAULT_KIND.CLIMB : VAULT_KIND.WINDOW, `${h.key} ${win.id}: alféizar a ${sillUp.toFixed(2)} m`);
    kinds.add(v.kind);
    // Cae del otro lado del muro, dentro de la casa
    assert.ok((v.endX - win.x) * (p.x - win.x) + (v.endZ - win.z) * (p.z - win.z) < 0, `${h.key} ${win.id}: no cruzó`);
    crossed[h.key] = (crossed[h.key] || 0) + 1;
  }
  const count = (key) => wins.filter((w) => map.destructibleHouses[w.house].key === key).length;
  assert.equal(crossed.finca_destructible_v2, count('finca_destructible_v2'), 'la finca de un cuarto: todas');
  // (en las demás fincas algunas no se cruzan: una jardinera bajo la ventana o un mueble del otro lado)
  assert.ok(crossed.finca_modular_v1 >= count('finca_modular_v1') * 0.7, `modular v1: ${crossed.finca_modular_v1}`);
  assert.ok(crossed.finca_modular_v2 >= count('finca_modular_v2') * 0.6, `modular v2: ${crossed.finca_modular_v2}`);
  assert.ok(crossed.finca_destructible >= count('finca_destructible') * 0.5, `finca destructible: ${crossed.finca_destructible}`);
  // (las de la choza quedan a 2 m del terreno: solo se trepan las del costado, desde el zócalo de la propia choza)
  assert.ok((crossed.choza_destructible || 0) < count('choza_destructible'), 'no todas las de la choza se alcanzan');
  assert.ok(kinds.has(VAULT_KIND.WINDOW) && kinds.has(VAULT_KIND.CLIMB), 'hay ventanas de brinco y ventanas de trepar');
  // El alféizar pertenece a su fragmento de la casa: al caer el muro, deja de estar
  // (los de un vano abierto, sin vidrio, no traen windowId: test/edificiosPueblo.test.js)
  const sills = map.colliders.allColliders.filter((c) => c.tag === 'sill' && c.meta?.house !== undefined && c.meta.windowId);
  assert.equal(sills.length, wins.length);
  for (const sill of sills) {
    const h = map.destructibleHouses[sill.meta.house];
    assert.ok([...h.cells.values()].some((cell) => cell.colliders.includes(sill)), `${h.key}: alféizar suelto`);
  }
});
