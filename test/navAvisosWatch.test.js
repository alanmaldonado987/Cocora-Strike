// npm run dev (node --watch): el hilo de navegación manda un aviso por cada módulo que importa. No son mallas: ni se
// anuncian como «sin malla» ni tocan la que se está construyendo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NavService, navKey } from '../server/nav/navService.js';

test('navService ignora los avisos de node --watch y atiende los errores de verdad', async () => {
  const warns = [];
  const svc = new NavService({ log: { warn: (...a) => warns.push(a.join(' ')), info() {} } });
  const key = navKey(7, 'cocora');
  svc.byKey.set(key, { status: 'pending' });
  await svc._onMessage({ 'watch:import': ['file:///server/nav/navWorker.js'] });
  assert.deepEqual(warns, []);
  assert.equal(svc.byKey.get(key).status, 'pending');
  await svc._onMessage({ seed: 7, mapId: 'cocora', error: 'sin geometría' });
  assert.equal(warns.length, 1);
  assert.equal(svc.byKey.get(key).status, 'failed');
});
