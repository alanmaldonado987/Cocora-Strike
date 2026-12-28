import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sanitizeNews, pendingNews, formatNewsDate, NEWS_MAX_SHOWN } from '../client/js/ui/novedades.js';

const raw = JSON.parse(fs.readFileSync(new URL('../client/novedades.json', import.meta.url), 'utf8'));

test('novedades.json: entradas completas, con id único y la más nueva primero', () => {
  assert.ok(Array.isArray(raw) && raw.length > 0);
  assert.equal(sanitizeNews(raw).length, raw.length, 'alguna entrada está incompleta o repite el id');
  const ids = raw.map((e) => e.id);
  assert.deepEqual(ids, [...ids].sort((a, b) => b - a), 'la entrada nueva va arriba con el id más alto');
  for (const e of raw) assert.ok(formatNewsDate(e.fecha), `fecha AAAA-MM-DD en la entrada ${e.id}`);
});

test('solo se abren solas las que salieron después de la última vista', () => {
  const entries = sanitizeNews([1, 2, 3, 4, 5, 6].map((id) => ({ id, titulo: `t${id}`, cambios: ['c'] })));
  assert.deepEqual(entries.map((e) => e.id), [6, 5, 4, 3, 2, 1]);
  assert.deepEqual(pendingNews(entries, 4, true).map((e) => e.id), [6, 5]);
  assert.deepEqual(pendingNews(entries, 6, true), []);
  assert.equal(pendingNews(entries, 0, true).length, NEWS_MAX_SHOWN);
});

test('jugador nuevo no ve la ventana; el que ya jugaba recibe las últimas', () => {
  const entries = sanitizeNews(raw);
  assert.deepEqual(pendingNews(entries, null, false), []);
  assert.deepEqual(pendingNews(entries, null, true), entries.slice(0, NEWS_MAX_SHOWN));
});

test('se descartan las entradas mal formadas', () => {
  assert.deepEqual(sanitizeNews(null), []);
  assert.deepEqual(sanitizeNews([{ id: 1, titulo: 'a', cambios: [] }, { id: 'x', titulo: 'a', cambios: ['c'] }, { id: 2, cambios: ['c'] }]), []);
  assert.equal(formatNewsDate('2026-12-25'), '25 de diciembre de 2026');
  assert.equal(formatNewsDate('ayer'), '');
});
