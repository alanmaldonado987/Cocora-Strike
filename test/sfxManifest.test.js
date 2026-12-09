// test/sfxManifest.test.js
// Banco de efectos generado por tools/build_sfx.mjs: todos los nombres del registro existen en el manifiesto, los
// archivos son FLAC mono a 48 kHz (24 kHz los lejanos, ecos y motores, que el motor ya decodifica así), con el pico
// verdadero <= -1 dBTP, sin huérfanos; los alias apuntan a nombres que existen y los archivos retirados no se piden.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../tools/sound/dsp.mjs';
import { SFX_SAMPLES } from '../client/js/audio/sfxRegistry.js';
import { LOW_RATE_SAMPLE } from '../client/js/audio/sampleBank.js';
import { SFX_SOUNDS } from '../tools/sound/sfxSources.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOUNDS = path.join(ROOT, 'client', 'assets', 'sounds');
const manifest = JSON.parse(fs.readFileSync(path.join(SOUNDS, 'manifest.json'), 'utf8'));

test('cada nombre del registro tiene receta y muestras en el manifiesto', () => {
  for (const name of SFX_SAMPLES) {
    assert.ok(SFX_SOUNDS[name], `${name}: receta en sfxSources.mjs`);
    assert.ok(manifest.samples[name]?.length, `${name}: en el manifiesto`);
  }
  for (const name of Object.keys(SFX_SOUNDS)) assert.ok(SFX_SAMPLES.includes(name), `${name}: registrado`);
});

test('archivos FLAC mono, a su frecuencia, con pico verdadero <= -1 dBTP y sin huérfanos', () => {
  const listed = new Set();
  for (const name of SFX_SAMPLES) {
    const low = LOW_RATE_SAMPLE.test(name);
    for (const rel of manifest.samples[name]) {
      listed.add(rel);
      const buf = fs.readFileSync(path.join(SOUNDS, rel));
      const { channels, rate } = D.decodeAudioFile(buf);
      assert.equal(channels.length, 1, rel);
      assert.equal(rate, low ? 24000 : 48000, `${rel}: ${rate} Hz`);
      assert.ok(D.truePeakDb(channels[0], rate) <= -0.95, `${rel}: pico`);
    }
  }
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const f of walk(path.join(SOUNDS, 'sfx'))) {
    const rel = path.relative(SOUNDS, f).split(path.sep).join('/');
    assert.ok(listed.has(rel), `huérfano: ${rel}`);
  }
});

test('alias del banco anterior a nombres existentes; todo archivo del manifiesto existe', () => {
  for (const [alias, target] of Object.entries(manifest.aliases || {})) {
    assert.ok(manifest.samples[target], `${alias} -> ${target}`);
    assert.ok(!manifest.samples[alias], `${alias}: no se carga dos veces`);
  }
  for (const [name, files] of Object.entries(manifest.samples)) {
    for (const rel of files) assert.ok(fs.existsSync(path.join(SOUNDS, rel)), `${name}: falta ${rel}`);
  }
  for (const [name, db] of Object.entries(manifest.gains || {})) {
    assert.ok(manifest.samples[name], `ganancia de ${name} sin muestras`);
    assert.ok(Number.isFinite(db) && Math.abs(db) <= 12, `${name}: ${db} dB`);
  }
});
