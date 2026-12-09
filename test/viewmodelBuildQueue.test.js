// test/viewmodelBuildQueue.test.js
// Cola de construcción de los packs de primera persona dentro del viewmodel (client/js/player/viewmodel.js: buildSlice,
// pumpBuilds, buildPack). Bug de la mano vacía de un amigo (informe bug-fp-vacio): una construcción de fondo esperaba la
// promesa de la del arma en mano; si el jugador sacaba justo esa arma de fondo, cada una esperaba a la otra y ninguna
// acababa: las dos armas sin nada en la mano y la cola parada en toda la sesión (también tras morir y en otra ronda).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FirstPersonWeaponRig, fetchPlan, fpFileBytes, fakeRenderer, readyRig, frame, sleep, until } from './helpers/fpRigHarness.js';

const entry = (slot) => {
  const e = { key: slot, slot, ready: null, done: null };
  e.ready = new Promise((r) => (e.done = r));
  return e;
};
const settles = (p, ms) => Promise.race([p.then(() => true), sleep(ms).then(() => false)]);
const status = (rig, ...keys) => keys.map((k) => rig.packStatus(k));

test('buildSlice: la de fondo que pasa a ser la del arma en mano no se queda esperando a la otra', async () => {
  const smg = entry('smg');
  const ak = entry('assault_rifle');
  const rig = Object.assign(Object.create(FirstPersonWeaponRig.prototype), {
    skins: {},
    currentWeapon: 'assault_rifle',
    _unlocked: { smg: true, assault_rifle: true },
    _building: new Set([smg, ak])
  });
  const smgSlice = rig.buildSlice(smg); // de fondo: parada mientras se construye la del AK (arma en mano)
  rig.currentWeapon = 'smg'; // el jugador saca el subfusil
  const akSlice = rig.buildSlice(ak); // el AK pasa a ser de fondo: parado mientras se construye la del subfusil
  assert.ok(await settles(smgSlice, 600), 'la del arma en mano sigue construyéndose');
  smg.done({});
  rig._building.delete(smg);
  assert.ok(await settles(akSlice, 600), 'y después la del AK');
});

test('descarga lenta del arma en mano y cambio a la de fondo: las dos acaban y la cola sigue', async () => {
  const rig = await readyRig();
  fetchPlan['assault_rifle.glb'] = 1200;
  try {
    rig.syncPacks({ smg: true }); // recogida sin sacarla: construcción de fondo
    rig.syncPacks({ smg: true, assault_rifle: true });
    rig.setWeapon('assault_rifle'); // en la mano: se adelanta a la de fondo
    assert.deepEqual([...rig._building].map((b) => b.key).sort(), ['assault_rifle', 'smg']);
    await sleep(400);
    rig.setWeapon('smg'); // antes de que acabe el AK
    assert.ok(await until(() => status(rig, 'smg', 'assault_rifle').every((s) => s === 'ready'), 10000), `${status(rig, 'smg', 'assault_rifle')}`);
    assert.equal(rig._building.size, 0);
    for (let i = 0; i < 4; i++) frame(rig);
    assert.equal(frame(rig).view, 'pack');
    assert.ok(frame(rig).meshes > 0, 'manos y arma a la vista');
    // Lo que se recoge después también se construye
    rig.syncPacks({ smg: true, assault_rifle: true, pistol: true });
    rig.setWeapon('pistol');
    assert.ok(await until(() => rig.packStatus('pistol') === 'ready', 6000));
  } finally {
    delete fetchPlan['assault_rifle.glb'];
  }
});

test('dos armas en el suelo: se recoge una (se equipa sola), luego la otra y se saca enseguida', async () => {
  for (const X of [150, 400]) {
    const rig = await readyRig({ compileMs: 250 });
    // main.js: armas del suelo cerca -> repuestos de fondo
    rig.prewarmPack('smg');
    rig.prewarmPack('shotgun');
    await sleep(5);
    rig.syncPacks({ shotgun: true }); // con el arma blanca en la mano el servidor la equipa
    rig.setWeapon('shotgun');
    await sleep(X);
    rig.syncPacks({ shotgun: true, smg: true });
    rig.setWeapon('smg');
    assert.ok(await until(() => status(rig, 'smg', 'shotgun').every((s) => s === 'ready'), 10000), `X=${X}: ${status(rig, 'smg', 'shotgun')}`);
    for (let i = 0; i < 4; i++) frame(rig);
    assert.ok(frame(rig).meshes > 0, `X=${X}: el subfusil se ve`);
  }
});

test('tras morir y en la ronda siguiente las armas nuevas se construyen y se ven', async () => {
  const rig = await readyRig();
  fetchPlan['assault_rifle.glb'] = 1200;
  try {
    rig.syncPacks({ smg: true });
    rig.syncPacks({ smg: true, assault_rifle: true });
    rig.setWeapon('assault_rifle');
    await sleep(400);
    rig.setWeapon('smg');
    await sleep(300);
    // Muere: sin armas, el arma blanca en la mano (se sigue viendo)
    rig.setWeapon('fists');
    rig.syncPacks({});
    for (let i = 0; i < 3; i++) frame(rig);
    assert.ok(frame(rig).meshes > 0, 'arma blanca');
    // Ronda nueva
    rig.syncPacks({ shotgun: true });
    rig.setWeapon('shotgun');
    rig.syncPacks({ shotgun: true, smg: true });
    assert.ok(await until(() => status(rig, 'shotgun', 'smg').every((s) => s === 'ready'), 10000), `${status(rig, 'shotgun', 'smg')}`);
    for (const w of ['shotgun', 'smg']) {
      rig.setWeapon(w);
      for (let i = 0; i < 4; i++) frame(rig);
      assert.ok(frame(rig).meshes > 0, `${w} a la vista`);
    }
  } finally {
    delete fetchPlan['assault_rifle.glb'];
  }
});

test('vigilante: una construcción que no avanza se da por fallida, se ve el arma de siempre y la cola sigue', async () => {
  const rig = await readyRig();
  rig._renderer = fakeRenderer({ compileMs: Infinity }); // la compilación del subfusil no acaba nunca
  rig.buildPhaseMaxMs = 600;
  const warns = [];
  const warn = console.warn;
  console.warn = (...a) => warns.push(a.join(' '));
  try {
    rig.syncPacks({ smg: true });
    rig.setWeapon('smg');
    assert.ok(await until(() => { frame(rig); return rig.packStatus('smg') === 'failed'; }, 5000), rig.packStatus('smg'));
    assert.equal(rig._building.size, 0, 'su hueco queda libre');
    assert.ok(warns.some((w) => /construcción del pack smg atascada .*fase compilar/.test(w)), warns.join('\n'));
    for (let i = 0; i < 4; i++) frame(rig);
    const f = frame(rig);
    assert.equal(f.view, 'legacy', 'el arma de siempre mientras se reintenta');
    assert.ok(f.meshes > 0);
    // La cola no se queda parada: con la GPU bien, lo siguiente se construye
    rig._renderer = fakeRenderer({ compileMs: 50 });
    rig.syncPacks({ smg: true, pistol: true });
    rig.setWeapon('pistol');
    assert.ok(await until(() => { frame(rig); return rig.packStatus('pistol') === 'ready'; }, 6000));
  } finally {
    console.warn = warn;
  }
});

test('vigilante: lo parado por la del arma en mano no cuenta (la de fondo no se da por atascada)', async () => {
  const rig = await readyRig({ compileMs: 150 });
  rig.buildPhaseMaxMs = 900;
  fetchPlan['assault_rifle.glb'] = 3000; // la del AK (en la mano) se queda bajando más que el límite de fase
  const warn = console.warn;
  console.warn = () => {};
  try {
    rig.syncPacks({ smg: true }); // de fondo
    await sleep(30);
    rig.syncPacks({ smg: true, assault_rifle: true });
    rig.setWeapon('assault_rifle');
    await until(() => { frame(rig); return rig.packStatus('smg') !== 'loading'; }, 8000);
    assert.equal(rig.packStatus('smg'), 'ready', 'la de fondo, parada mientras tanto, acaba bien');
  } finally {
    console.warn = warn;
    delete fetchPlan['assault_rifle.glb'];
  }
});

test('mano vacía: con una descarga lenta pero viva, a los ~3 s el arma de siempre; al llegar el pack, un solo cambio', async () => {
  const rig = await readyRig({ compileMs: 50 });
  // El revólver (bytes aún no pedidos en este proceso) baja a trozos cada 250 ms (nunca 10 s sin datos: la descarga no cuenta como fallo)
  const bytes = fpFileBytes('revolver.glb');
  const n = 24;
  fetchPlan['revolver.glb'] = () => {
    let i = 0;
    const body = new ReadableStream({
      async pull(c) {
        await sleep(250);
        if (i >= n) return c.close();
        c.enqueue(bytes.subarray(Math.floor((i * bytes.length) / n), Math.floor(((i + 1) * bytes.length) / n)));
        i++;
      }
    });
    return new Response(body);
  };
  try {
    rig.syncPacks({ revolver: true });
    rig.setWeapon('revolver');
    const t0 = performance.now();
    const seen = [];
    let legacyAt = -1;
    let legacyMeshes = 0;
    while (performance.now() - t0 < 12000) {
      const f = frame(rig, {}, 0.05);
      if (seen.at(-1) !== f.view) seen.push(f.view);
      if (f.view === 'legacy' && legacyAt < 0) legacyAt = performance.now() - t0;
      if (f.view === 'legacy') legacyMeshes = Math.max(legacyMeshes, f.meshes);
      if (f.view === 'pack' && rig.packStatus('revolver') === 'ready') break;
      await sleep(50);
    }
    assert.deepEqual(seen, ['wait', 'legacy', 'swap', 'pack'], 'nada, el de siempre, baja y sale el pack (sin parpadeos)');
    assert.ok(legacyAt >= 2800 && legacyAt < 4000, `el de siempre a los ${Math.round(legacyAt)} ms`);
    assert.ok(legacyMeshes > 0, 'el de siempre se ve');
    for (let i = 0; i < 4; i++) frame(rig);
    assert.ok(frame(rig).meshes > 0);
  } finally {
    delete fetchPlan['revolver.glb'];
  }
});

test('vigilante: una pausa (pestaña oculta o minimizada) no cuenta: al volver no se abandona lo que estaba en curso', async () => {
  const rig = await readyRig();
  rig._renderer = fakeRenderer({ compileMs: Infinity });
  rig.buildPhaseMaxMs = 600;
  rig.syncPacks({ rifle: true });
  rig.setWeapon('rifle');
  assert.ok(await until(() => [...rig._building].some((b) => b.phase === 'compilar'), 5000));
  const now = performance.now();
  rig.checkStuckBuilds(now);
  rig.checkStuckBuilds(now + 30000); // 30 s sin fotogramas (minimizada): hueco, no atasco
  assert.equal(rig.packStatus('rifle'), 'loading');
  assert.equal(rig._building.size, 1);
  const warn = console.warn;
  console.warn = () => {};
  try {
    rig.checkStuckBuilds(now + 30500);
    rig.checkStuckBuilds(now + 31000); // ya de vuelta, sigue sin avanzar: ahora sí cuenta
  } finally {
    console.warn = warn;
  }
  assert.equal(rig.packStatus('rifle'), 'failed');
});
