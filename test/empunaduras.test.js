// Dedos de la mano derecha en la empuñadura de cada arma (handGrip.HANDLE_GRIPS, medidos con tools/medir_empunaduras.mjs):
// con el cierre de su arma, las yemas de medio, anular y meñique quedan pegadas a la empuñadura. Con el agarre único
// de antes quedaban a 1,5-2,5 cm en la M4, la AK, la MP5 y la escopeta de tambor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureGrip, HANDLE_WEAPONS } from '../tools/medir_empunaduras.mjs';
import { HANDLE_GRIPS, GRIP_POSES } from '../client/js/player/handGrip.js';

test('HANDLE_GRIPS: cada arma que se empuña tiene su cierre, dentro de lo que dobla un dedo', () => {
  for (const id of HANDLE_WEAPONS) {
    const g = HANDLE_GRIPS[id];
    assert.ok(g, `${id} sin cierre medido`);
    for (const k of ['f1', 'f2', 'thumb']) assert.ok(g[k] >= 0 && g[k] <= 2, `${id}.${k} = ${g[k]}`);
    assert.equal(g.index, GRIP_POSES.handle.index, `${id}: el índice sigue en el gatillo`);
  }
});

for (const who of ['base', 'comando']) {
  for (const id of ['pistol', 'smg', 'assault_rifle', 'rifle', 'sniper', 'battle_rifle']) {
    test(`empuñadura: las yemas de ${who} tocan la de ${id}`, () => {
      const r = measureGrip(who, id);
      assert.ok(r, 'tiene mano de cinco dedos');
      // (la M4, de empuñadura inclinada, es la que menos cierra: 0,9-1,2 cm)
      assert.ok(r.before.finger < 0.013, `yemas a ${(r.before.finger * 100).toFixed(1)} cm de la empuñadura`);
    });
  }
}
