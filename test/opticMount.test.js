// test/opticMount.test.js
// Monturas de las miras en primera persona (client/js/player/opticMount.js): dónde apoya cada mira en cada arma (asiento),
// qué montura se pone en las armas sin riel (AKM de pack: montura lateral con riel sobre la tapa; escopeta, revólver y
// pistola: riel o placa atornillados; M249: riel en la tapa de alimentación) y que las miras largas no se metan en la
// cara (la nocturna tapaba media pantalla en cadera).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { OPTIC_SEATS, OPTIC_MOUNTS, MOUNT_CLAMP_HALF, opticSeat, createOpticMount } from '../client/js/player/opticMount.js';
import { createOpticModel } from '../client/js/player/opticModels.js';
import { SIGHTS, compatibleSights } from '../shared/sights.js';

const packs = JSON.parse(fs.readFileSync(new URL('../client/assets/models/fp/packs.json', import.meta.url), 'utf8'));
/** Clave del asiento de cada arma que admite miras: la ranura del pack o la variante de nuestro modelo (M249). */
const SEAT_KEY = { pistol: 'pistol', revolver: 'revolver', shotgun: 'shotgun', smg: 'smg', assault_rifle: 'assault_rifle', rifle: 'rifle', lmg_m60: 'glb:m249' };

test('asiento: cada arma con cada mira compatible apoya sobre un riel (propio o de la montura) y la mira no sobresale hacia la cara', () => {
  for (const [weapon, key] of Object.entries(SEAT_KEY)) {
    const seat = OPTIC_SEATS[key];
    assert.ok(seat, `${key}: sin asiento`);
    const rail = seat.mount ? OPTIC_MOUNTS[seat.mount].rail : seat.rail;
    assert.ok(rail, `${key}: sin riel donde apoyar`);
    for (const id of compatibleSights(weapon)) {
      const rear = createOpticModel(SIGHTS[id]).userData.rear;
      const s = opticSeat(key, rear);
      // La base de la mira sobre el lomo del riel
      assert.equal(s.lift, rail.top, `${key}/${id}: base a la altura del riel`);
      // La abrazadera entera sobre el riel
      assert.ok(s.along - MOUNT_CLAMP_HALF >= rail.z0 - 1e-9 && s.along + MOUNT_CLAMP_HALF <= rail.z1 + 1e-9, `${key}/${id}: abrazadera fuera del riel (${s.along.toFixed(3)})`);
      // El ocular no pasa del límite trasero (más atrás tapaba la vista en cadera) y la mira nunca va hacia atrás
      assert.ok(s.along - rear >= -seat.back - 1e-9, `${key}/${id}: el ocular sobresale ${(rear - s.along).toFixed(3)} > ${seat.back}`);
      assert.ok(s.along >= (seat.at ?? 0) - 1e-9, `${key}/${id}: hacia atrás`);
    }
  }
});

test('asiento: las miras largas se adelantan lo justo; las cortas se quedan en el centro del montaje', () => {
  const m4 = OPTIC_SEATS.assault_rifle;
  assert.equal(opticSeat('assault_rifle', 0.03).along, 0);
  const night = createOpticModel(SIGHTS.night).userData.rear;
  assert.ok(Math.abs(opticSeat('assault_rifle', night).along - (night - m4.back)) < 1e-9);
  // Sin asiento (otra arma o variante): en el centro del riel medido, como siempre
  assert.deepEqual(opticSeat('glb:otra', 0.1), { along: 0, lift: 0, mount: null });
});

test('armas sin riel: cada pack de fuego con miras compatibles y sin riel medido lleva su montura', () => {
  for (const [slot, meta] of Object.entries(packs.slots)) {
    if (meta.melee || !compatibleSights(slot).length || slot === 'sniper') continue; // francotirador: mira de fábrica
    const seat = OPTIC_SEATS[slot];
    if (meta.rail) assert.equal(seat.mount, null, `${slot}: ya tiene riel`);
    else assert.ok(seat.mount && OPTIC_MOUNTS[seat.mount], `${slot}: sin riel y sin montura`);
  }
  // El AKM: montura lateral (placa en el costado izquierdo del cajón hasta su riel lateral y riel sobre la tapa)
  assert.equal(OPTIC_SEATS.rifle.mount, 'ak_side');
  // La pistola lleva la mira en la corredera (se mueve con ella al disparar)
  assert.equal(OPTIC_SEATS.pistol.node, 'slide');
  // El M4 del pack pliega (oculta) su alza fija con una óptica montada
  assert.ok(OPTIC_SEATS.assault_rifle.foldIron);
});

test('monturas: una sola malla de pocos triángulos, riel arriba a la altura del asiento y apoyada en el arma (sin hueco)', () => {
  for (const [kind, spec] of Object.entries(OPTIC_MOUNTS)) {
    const m = createOpticMount(kind);
    assert.ok(m?.isMesh, `${kind}: una malla (una draw call)`);
    const tris = m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3;
    assert.ok(tris > 12 && tris < 1500, `${kind}: ${tris} triángulos`);
    const b = new THREE.Box3().setFromObject(m);
    assert.ok(Math.abs(b.max.y - spec.rail.top) < 1e-4, `${kind}: lomo del riel ${b.max.y.toFixed(4)} frente a ${spec.rail.top}`);
    assert.ok(b.min.y <= spec.surface + 1e-4, `${kind}: no llega al arma (${b.min.y.toFixed(4)} > ${spec.surface})`);
    assert.ok(Math.abs(b.min.z - spec.rail.z0) < 0.012 && Math.abs(b.max.z - spec.rail.z1) < 0.012, `${kind}: largo del riel`);
    // Compartida: la misma geometría en cada copia
    assert.equal(createOpticMount(kind).geometry, m.geometry);
    for (const [key, seat] of Object.entries(OPTIC_SEATS)) if (seat.mount === kind) assert.equal(seat.lift, spec.rail.top, `${key}: asiento sobre su montura`);
  }
  // AKM: la placa baja por el costado izquierdo (+X) del cajón hasta su riel lateral
  const ak = new THREE.Box3().setFromObject(createOpticMount('ak_side'));
  assert.ok(ak.max.x > 0.028 && ak.min.y < -0.045, `ak_side: placa lateral ${ak.max.x.toFixed(3)} / ${ak.min.y.toFixed(3)}`);
  assert.equal(createOpticMount('nada'), null);
});
