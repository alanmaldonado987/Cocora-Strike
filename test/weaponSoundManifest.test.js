// test/weaponSoundManifest.test.js
// Banco de disparos (tools/build_weapon_sounds.mjs): cada arma tiene sus tomas cercana, propia y lejana, las que
// admiten silenciador sus variantes _sup y _sup_far, y todos los archivos son FLAC mono 16 bits (48 kHz; las lejanas
// 24 kHz), existen, no pasan de -1 dBFS, las variantes de un mismo nombre suenan igual de fuerte y no sobra ninguno.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUPPRESSIBLE_WEAPONS } from '../shared/suppressor.js';
import { SHOT_SAMPLE_WEAPONS } from '../client/js/audio/shotMix.js';
import { decodeAudioFile, peakAbs, gainToDb, truePeakDb, loudness } from '../tools/sound/dsp.mjs';
import { WEAPON_SOUNDS } from '../tools/sound/weaponSources.mjs';

const SOUNDS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client', 'assets', 'sounds');
const manifest = JSON.parse(fs.readFileSync(path.join(SOUNDS, 'manifest.json'), 'utf8'));

test('manifiesto: cercana, propia y lejana de cada arma; silenciadas solo las que admiten silenciador', () => {
  assert.deepEqual(Object.keys(WEAPON_SOUNDS).sort(), [...SHOT_SAMPLE_WEAPONS].sort(), 'receta para cada arma con muestras');
  for (const w of SHOT_SAMPLE_WEAPONS) {
    for (const suffix of ['', '_own', '_far']) {
      const list = manifest.samples[`shot_${w}${suffix}`];
      const min = suffix === '_far' ? 1 : 2; // lejos basta una (con su variación de tono)
      assert.ok(Array.isArray(list) && list.length >= min, `shot_${w}${suffix} con al menos ${min} variantes`);
    }
    const sup = SUPPRESSIBLE_WEAPONS.includes(w);
    assert.equal(Boolean(manifest.samples[`shot_${w}_sup`]?.length), sup, `shot_${w}_sup`);
    assert.equal(Boolean(manifest.samples[`shot_${w}_sup_far`]?.length), sup, `shot_${w}_sup_far`);
  }
});

test('manifiesto: ganancias de mezcla razonables y solo de muestras que existen', () => {
  for (const [name, db] of Object.entries(manifest.gains || {})) {
    assert.ok(manifest.samples[name], `${name} existe`);
    assert.ok(Number.isFinite(db) && Math.abs(db) <= 6, `${name}: ${db} dB`);
  }
});

const decoded = new Map();
const load = (rel) => {
  if (!decoded.has(rel)) decoded.set(rel, decodeAudioFile(fs.readFileSync(path.join(SOUNDS, rel))));
  return decoded.get(rel);
};

test('archivos de disparo: FLAC mono (48 kHz; lejanas 24 kHz), pico <= -1 dBFS, y ninguno huérfano en shots/', () => {
  const listed = new Set();
  for (const [name, files] of Object.entries(manifest.samples)) {
    if (!name.startsWith('shot_')) continue;
    for (const rel of files) {
      listed.add(path.basename(rel));
      assert.ok(rel.endsWith('.flac'), `${rel} en FLAC`);
      const { channels, rate, bits } = load(rel);
      assert.equal(rate, name.endsWith('_far') ? 24000 : 48000, rel);
      assert.equal(bits, 16, rel);
      assert.equal(channels.length, 1, `${rel} mono (la amplitud del propio la da la sala del motor)`);
      const pk = gainToDb(peakAbs(channels[0]));
      assert.ok(pk <= -0.95, `${rel} pico ${pk.toFixed(2)} dBFS`);
      const secs = channels[0].length / rate;
      assert.ok(secs >= 0.5 && secs <= 2.6, `${rel} dura ${secs.toFixed(2)} s`);
    }
  }
  const orphans = fs.readdirSync(path.join(SOUNDS, 'shots')).filter((f) => !listed.has(f));
  assert.deepEqual(orphans, []);
});

test('pico verdadero <= -1 dBTP (muestra de archivos: uno por perspectiva de cada arma)', () => {
  for (const w of SHOT_SAMPLE_WEAPONS) {
    for (const suffix of ['', '_own', '_far']) {
      const rel = manifest.samples[`shot_${w}${suffix}`][0];
      const { channels, rate } = load(rel);
      const tp = truePeakDb(channels[0].subarray(0, rate * 0.4), rate); // el pico está en el ataque
      assert.ok(tp <= -0.9, `${rel} ${tp.toFixed(2)} dBTP`);
    }
  }
});

test('variantes de un mismo nombre: como mucho 1 dB de diferencia de sonoridad (no saltan de un disparo a otro)', () => {
  for (const [name, files] of Object.entries(manifest.samples)) {
    if (!name.startsWith('shot_') || files.length < 2) continue;
    const levels = files.map((rel) => {
      const { channels, rate } = load(rel);
      return loudness(channels[0], rate).momentaryMax;
    });
    const spread = Math.max(...levels) - Math.min(...levels);
    assert.ok(spread <= 1, `${name}: ${levels.map((v) => v.toFixed(1)).join(' / ')} LUFS`);
  }
});
