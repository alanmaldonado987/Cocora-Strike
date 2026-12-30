// El arma larga no se mete en el pecho en tercera persona (client/js/player/tpChest.js): con la M4, la AK y la escopeta,
// en guardia, apuntando y caminando, casi ningún punto del arma queda dentro del tronco del soldado base, el Comando
// (chaqueta) ni el Paisa (ruana, 4 mil triángulos). Antes de la corrección eran 30 a 900 puntos según el caso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureStock } from '../tools/medir_culata.mjs';
import { CHEST_WEAPONS } from '../client/js/player/tpChest.js';

for (const weapon of ['assault_rifle', 'rifle', 'shotgun']) {
  test(`culata: ${weapon} fuera del pecho en guardia, apuntando y caminando`, () => {
    assert.ok(CHEST_WEAPONS.has(weapon));
    for (const who of ['base', 'comando', 'paisa']) {
      for (const pose of ['guardia', 'apuntando', 'caminando']) {
        const r = measureStock(who, weapon, pose);
        assert.ok(r.inside <= 40, `${who} ${pose}: ${r.inside} puntos del arma dentro del tronco`);
      }
    }
  });
}
