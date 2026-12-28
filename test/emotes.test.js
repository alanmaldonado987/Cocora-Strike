// Gestos (bailes): el servidor los guarda como "id#n", los corta al moverse, disparar o recibir daño, y viajan en el
// snapshot como campo frío
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMOTES, getEmote, parseEmoteField } from '../shared/emotes.js';
import { PLAYER_COLD_FIELDS } from '../shared/snapshotCodec.js';

test('gestos: lista válida y lectura del campo de red', () => {
  assert.equal(EMOTES.length, 5);
  for (const e of EMOTES) {
    assert.ok(e.clip.startsWith('emote_'));
    assert.ok(e.seconds > 0);
  }
  assert.equal(parseEmoteField('salsa#3')?.id, 'salsa');
  assert.equal(parseEmoteField(''), null);
  assert.equal(parseEmoteField('baile_inventado#1'), null);
  assert.equal(getEmote('raya')?.loop, false);
  assert.ok(PLAYER_COLD_FIELDS.includes('emote'), 'viaja en el snapshot');
});
