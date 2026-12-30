// Gestos (bailes) junto a lo de la rama de armas: curarse, reanimar, recargar, el arma emplazada, subirse a un vehículo
// y el detonador no dejan empezar un baile o lo cortan, con la misma regla en el cliente y el servidor
// (shared/emotes.js emoteBlocker); y en tercera persona el gesto apaga las capas procedurales del soldado
// (player/emoteLayers.js) que pelearían con su clip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { emoteBlocker, getEmote } from '../shared/emotes.js';
import {
  EMOTE_SUPPRESSED_LAYERS,
  emoteLayerTarget,
  emoteAllowsLayer,
  stepEmoteBlend
} from '../client/js/player/emoteLayers.js';

const read = (rel) => fs.readFileSync(new URL(`../client/js/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('emoteBlocker: de pie, quieto y con las manos libres se puede bailar; cada acción lo impide con su motivo', () => {
  const free = { alive: true, ground: true };
  assert.equal(emoteBlocker(free), null);
  const cases = {
    heal: { healing: true },
    revive: { reviving: true },
    reload: { reloading: true },
    deployed: { deployed: true },
    mount: { mounted: true },
    throw: { throwing: true },
    drone: { drone: true },
    prone: { prone: true },
    crouch: { crouching: true },
    swim: { swimming: true }
  };
  for (const [reason, extra] of Object.entries(cases)) assert.equal(emoteBlocker({ ...free, ...extra }), reason);
  assert.equal(emoteBlocker({ alive: false, ground: true }), 'dead');
  assert.equal(emoteBlocker({ alive: true, ground: false }), 'air');
});

test('cliente: la misma regla (emoteBlocker) y cada acción con las manos llama a interruptEmote', () => {
  const emotes = read('player/emotes.js');
  assert.match(emotes, /canEmote\(motion = true\) \{[\s\S]*?emoteBlocker\(\{[\s\S]*?healing: this\.isHealing[\s\S]*?reviving: this\.isReviving[\s\S]*?mounted: this\.isMountFp/);
  assert.match(read('player/weapons.js'), /tryReload\(\) \{[\s\S]*?this\.interruptEmote\?\.\(\);[\s\S]*?this\.reloading = true;/);
  assert.match(read('player/controller.js'), /tryRequestHeal\([^)]*\) \{[\s\S]*?this\.interruptEmote\?\.\(\);/);
  const grenade = read('player/grenadeThrow.js');
  assert.match(grenade, /startGrenadeCook\(source[^\n]*\{[\s\S]*?this\.interruptEmote\?\.\(\);[\s\S]*?grenadeCookStart = now;/);
  assert.match(grenade, /pressDetonator\(now[^\n]*\{[\s\S]*?this\.interruptEmote\?\.\(\);[\s\S]*?onDetonateRequest/);
  const main = read('main.js');
  assert.match(main, /kind === 'vehicle'\) \{\n\s*localPlayer\.interruptEmote\(\);/);
  assert.match(main, /revivingTargetId = target\.id;\n\s*localPlayer\.interruptEmote\(\);/);
});

test('cliente: cortar el baile disparando no vuelve a sacar el arma (dispara ya); al terminar o moverse sí', () => {
  const emotes = read('player/emotes.js');
  assert.match(emotes, /this\.mouseDownLeft \|\| this\.pendingShotPress \|\| this\.aimingZoom\) \{\n\s*this\.stopEmote\(true\);/);
  assert.match(emotes, /if \(moving\) this\.stopEmote\(true, true\);/);
  assert.match(emotes, /this\.emoteEndsAt\) \{\n\s*this\.stopEmote\(false, true\);/);
  assert.match(emotes, /if \(redraw && this\.viewMode === 'first'\) this\.fpRig\?\.redrawWeapon\?\.\(\);/);
  // Y el arma de primera persona sube desde abajo o con el clip de sacar del pack
  assert.match(read('player/viewmodel.js'), /redrawWeapon\(\) \{[\s\S]*?this\._equipS\.value = 0;[\s\S]*?this\.activePack\?\.equip\(\);/);
});

test('capas del soldado: bailando se apagan las procedurales y vuelven con su fundido al terminar', () => {
  for (const layer of ['aim', 'heal', 'revive', 'reviveTurn', 'deploy', 'detonator', 'drive']) {
    assert.ok(EMOTE_SUPPRESSED_LAYERS.includes(layer), layer);
    assert.equal(emoteLayerTarget(layer, 1, true), 0, `${layer} apagada bailando`);
    assert.equal(emoteLayerTarget(layer, 1, false), 1, `${layer} sin gesto`);
    assert.equal(emoteAllowsLayer(layer, true), false);
    assert.equal(emoteAllowsLayer(layer, false), true);
  }
  assert.equal(emoteLayerTarget('foot', 1, true), 1, 'los pies en el suelo siguen');
  // Fundido de ~150 ms: ni de golpe ni lento
  let b = 0;
  for (let i = 0; i < 9; i++) b = stepEmoteBlend(b, true, 1 / 60);
  assert.ok(b > 0.5 && b < 0.75, `a los 150 ms ${b.toFixed(2)}`);
  for (let i = 0; i < 60; i++) b = stepEmoteBlend(b, true, 1 / 60);
  assert.ok(b > 0.99);
  for (let i = 0; i < 9; i++) b = stepEmoteBlend(b, false, 1 / 60);
  assert.ok(b < 0.5, 'vuelve igual de rápido');
});

test('soldierAvatar: cada capa procedural pasa por emoteLayers y el arma se guarda bailando', () => {
  const src = read('player/soldierAvatar.js');
  assert.match(src, /emoteLayerTarget\('aim', st\.oneShot \? 0 : carryTarget\.arms, emoteOn\)/, 'guardia, apoyo, M2 en brazos y recarga (tpCarry.js)');
  assert.match(src, /emoteAllowsLayer\('deploy', emoteOn\)/);
  assert.match(src, /if \(!emoteAllowsLayer\('detonator', emoteOn\)\) st\.detT = -1;/);
  assert.match(src, /emoteLayerTarget\('drive', onControls \? 1 : 0, emoteOn\)/);
  assert.match(src, /emoteLayerTarget\('revive', st\.reviving && st\.reviveAt \? 1 : 0/);
  assert.match(src, /emoteAllowsLayer\('reviveTurn'/);
  assert.match(src, /heal\.step\(dt, healing && !reviving && healAllowed,/);
  assert.match(src, /const emoteHides = Boolean\(emoteSt\.action\) \|\| st\.emoteBlend > EMOTE_WEAPON_BACK_AT;/);
  assert.match(src, /weaponMount\.visible =[\s\S]{0,200}&& !emoteHides;/);
  // El porro sale de las definiciones compartidas (propFrom/litFrom) y la mano lo agarra
  assert.ok(getEmote('porro').propFrom < getEmote('porro').litFrom);
  // (la derecha: el porro en pinza y, si no, el agarre de la empuñadura de su arma: handGrip.handleGripFor)
  assert.match(src, /cigarProp\.visible \? GRIP_POSES\.pinch : grips\.right === 'handle' \? handleGripFor\(st\.activeWeapon\) : GRIP_POSES\[grips\.right\]/);
});
