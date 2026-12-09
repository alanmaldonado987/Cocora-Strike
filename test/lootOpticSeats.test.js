// test/lootOpticSeats.test.js
// Miras montadas en nuestros modelos (armas del suelo, loot.js, y en mano si el pack no cargó): el AK-47 y la escopeta
// 870 llevan la montura del pack que les corresponde, subida (base) hasta el lomo real del arma medido con rayos en el
// arnés (tarea 7: la mira se hundía 0.5-1 cm), y la M249 el riel de su asa; los asientos de los packs no cambian.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPTIC_SEATS, OPTIC_MOUNTS, opticSeat, seatBase } from '../client/js/player/opticMount.js';
import { IRON_LINES } from '../client/js/player/ironSights.js';

/** Lomo real de nuestros modelos bajo la abrazadera (máximo de los rayos del arnés, fp_task7/gnd_optics). */
const MEASURED_TOP = { 'glb:ak47': 0.1217, 'glb:shotgun_870': 0.1097, 'glb:m249': 0.26 };

test('nuestros modelos: la montura queda sobre el lomo real del arma y la mira sobre el riel de la montura', () => {
  for (const [key, top] of Object.entries(MEASURED_TOP)) {
    const seat = OPTIC_SEATS[key];
    assert.ok(seat?.mount && OPTIC_MOUNTS[seat.mount], `${key}: con montura`);
    const railTop = IRON_LINES[key].rail.top;
    const mountY = railTop + seatBase(key);
    // El origen de la montura no queda por debajo del lomo (la base de la montura se mete unos mm, como en mano)
    assert.ok(mountY >= top - 0.0005 && mountY <= top + 0.002, `${key}: montura en ${mountY.toFixed(4)}, lomo ${top}`);
    // La mira apoya en el riel de la montura
    const s = opticSeat(key, 0.03);
    assert.ok(Math.abs(railTop + s.lift - (mountY + OPTIC_MOUNTS[seat.mount].rail.top)) < 1e-9, key);
  }
  // Los asientos de los packs (en mano) no tienen base: la montura en el punto medido del pack
  for (const slot of ['pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle']) assert.equal(seatBase(slot), 0, slot);
  assert.equal(seatBase('glb:otra'), 0);
});
