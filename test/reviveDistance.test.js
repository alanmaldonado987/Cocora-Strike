// Reanimar a distancia: los bots se acercan hasta ~0.9 m del cuerpo antes de empezar; quien reanima desde más lejos
// acerca solo a la vista su cuerpo de rodillas (como mucho REVIVE_SHIFT_MAX) para que la mano llegue al pecho, y el
// cliente ofrece reanimar desde una distancia a la que eso basta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../client/js/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Una constante del servidor (rust/cocora-sala/src/<archivo>.rs). */
function serverConstant(file, name) {
  const src = fs.readFileSync(new URL(`../rust/cocora-sala/src/${file}.rs`, import.meta.url), 'utf8');
  return Number(new RegExp(`const ${name}: f64 = ([\\d.]+);`).exec(src)[1]);
}

test('reviveShiftFor: nada cerca, lo que falte después y como mucho REVIVE_SHIFT_MAX', async () => {
  // (el cliente la reexporta de shared/revive.js: la misma regla con la que el servidor mueve la caja de impacto)
  const mod = await import('../client/js/player/reviveTarget.js');
  const { reviveShiftFor, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX } = mod;
  assert.ok(REVIVE_SHIFT_MAX <= 0.9, 'tope pequeño');
  assert.equal(reviveShiftFor(0.5, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX), 0);
  assert.equal(reviveShiftFor(REVIVE_SHIFT_FROM, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX), 0);
  assert.ok(Math.abs(reviveShiftFor(REVIVE_SHIFT_FROM + 0.3, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX) - 0.3) < 1e-9);
  assert.equal(reviveShiftFor(5, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX), REVIVE_SHIFT_MAX);
  assert.equal(reviveShiftFor(NaN, REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX), 0);
  // El cliente ofrece reanimar desde donde, con el tope, la mano llega: pecho a ~0.25 m de la raíz del caído y alcance
  // medido en el arnés de ~1.87 m de la raíz al pecho con el cuerpo acercado REVIVE_SHIFT_MAX (sin acercar, ~1.0 m)
  const range = Number(/export const CLIENT_REVIVE_RANGE = ([\d.]+);/.exec(read('ui/teamHud.js'))[1]);
  assert.ok(range + 0.25 - REVIVE_SHIFT_MAX <= 1.0, `rango ${range}`);
  assert.ok(range < serverConstant('abatidos', 'REVIVE_RANGE'), 'margen para la latencia con el servidor');
  // Los bots, sin apenas acercar el cuerpo
  assert.ok(serverConstant('bots_equipo', 'BOT_REVIVE_START_M') + 0.25 - REVIVE_SHIFT_FROM <= 0.4);
});

test('soldierAvatar: solo se acerca el cuerpo de rodillas (la raíz no se mueve), suave, y el giro sale desde ahí', () => {
  const src = read('player/soldierAvatar.js');
  assert.match(src, /stepReviveShift\(dt\);\n\s*body\.position\.x = st\.reviveShiftX;\n\s*body\.position\.z = st\.reviveShiftZ( \+ bodyOffsetZ)?;/);
  // (la regla y el fundido, los de shared/revive.js: los mismos que mueven la caja de impacto en el servidor)
  assert.match(src, /function stepReviveShift\(dt\) \{[\s\S]*?reviveShiftGoal\(0, 0, _reviveGoal\.x, _reviveGoal\.z, _shiftGoal\)[\s\S]*?stepReviveShiftToward\(_shiftCur, _shiftGoal, dt, grounded\)/);
  assert.match(src, /reviveYawFor\(_reviveGoal\.x - st\.reviveShiftX, _reviveGoal\.z - st\.reviveShiftZ, REVIVE_HIP_SIDE\)/);
  const fn = /function stepReviveShift\(dt\) \{[\s\S]*?\n {2}\}\n/.exec(src)[0];
  assert.doesNotMatch(fn, /root\.position/);
});
