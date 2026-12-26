// test/protocol.test.js
// El protocolo compartido no debe cambiar lo que viaja por el cable: mismos strings de evento y misma cuantización.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { C2S, S2C, quantize } from '../shared/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('protocolo: nombres de evento únicos, congelados y en snake_case', () => {
  const all = [...Object.values(C2S), ...Object.values(S2C)];
  assert.equal(new Set(all).size, all.length);
  assert.ok(Object.isFrozen(C2S) && Object.isFrozen(S2C));
  for (const [key, value] of Object.entries({ ...C2S, ...S2C })) {
    assert.equal(key, value.toUpperCase());
    assert.match(value, /^[a-z]+(_[a-z]+)*$/);
  }
});

test('protocolo: quantize equivale exactamente a Number(x.toFixed(n))', () => {
  const samples = [0, -0, 1.23456789, -987.654321, 0.0005, 0.0015, 1e-7, 123456.789, Math.PI, -Math.E];
  for (const v of samples) {
    for (const n of [0, 1, 2, 3]) assert.equal(Object.is(quantize(v, n), Number(v.toFixed(n))), true);
  }
});

test('protocolo: el servidor de Rust conoce cada mensaje de C2S y de S2C', () => {
  const sources = ['cocora-server', 'cocora-sala'].flatMap((crate) => {
    const dir = path.join(ROOT, 'rust', crate, 'src');
    return fs.readdirSync(dir).filter((f) => f.endsWith('.rs')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  }).join('\n');
  const unknown = [...Object.values(C2S), ...Object.values(S2C)].filter((ev) => !sources.includes(`"${ev}"`));
  assert.deepEqual(unknown, []);
});

test('protocolo: el cliente no usa strings sueltos de evento en emit/on', () => {
  const declared = new Set([...Object.values(C2S), ...Object.values(S2C)]);
  const src = fs.readFileSync(path.join(ROOT, 'client/js/net/network.js'), 'utf8');
  const offenders = [...src.matchAll(/(?:\.emit|\.on|\bon)\(\s*'([a-z_]+)'/g)].map((m) => m[1]).filter((ev) => declared.has(ev));
  assert.deepEqual(offenders, []);
});
