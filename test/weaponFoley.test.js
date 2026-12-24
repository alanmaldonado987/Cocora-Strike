// Realismo del sonido de las armas (client/js/audio/weaponFoley.js): lógica pura.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shotArrivalDelay, SPEED_OF_SOUND_MPS, SHOT_DELAY_MAX_S, ownShotLayers, outdoorEcho, OUTDOOR_ECHO, reloadFoley,
  meleeSwingVariation
} from '../client/js/audio/weaponFoley.js';
import { MAG_RELOAD_PHASES, planReload } from '../shared/reloadPlan.js';
import { SFX_SAMPLES } from '../client/js/audio/sfxRegistry.js';
import fs from 'node:fs';

test('el disparo ajeno llega a la velocidad del sonido; cerca, sin retraso; con tope', () => {
  assert.equal(shotArrivalDelay(0), 0);
  assert.equal(shotArrivalDelay(5), 0);
  assert.ok(Math.abs(shotArrivalDelay(100) - 100 / SPEED_OF_SOUND_MPS) < 1e-9);
  assert.equal(shotArrivalDelay(5000), SHOT_DELAY_MAX_S);
});

test('capas del disparo propio: golpe en todas las armas de fuego, mecanismo solo en las automáticas y semiautomáticas', () => {
  assert.equal(ownShotLayers('fists'), null);
  assert.equal(ownShotLayers('rocket_launcher'), null);
  assert.ok(ownShotLayers('assault_rifle').mech);
  assert.equal(ownShotLayers('shotgun').mech, null, 'el bombeo ya es una muestra grabada');
  assert.equal(ownShotLayers('sniper').mech, null, 'el cerrojo ya es una muestra grabada');
  // Las pesadas golpean más grave y más fuerte que la pistola
  assert.ok(ownShotLayers('hmg_m2').punch[0] < ownShotLayers('pistol').punch[0]);
  assert.ok(ownShotLayers('hmg_m2').punch[3] > ownShotLayers('pistol').punch[3]);
  // Con silenciador: menos golpe; el mecanismo, igual (la muestra _sup ya trae el grabado)
  const sup = ownShotLayers('smg', true);
  const open = ownShotLayers('smg');
  assert.ok(sup.punch[3] < open.punch[3] && sup.mech.vol === open.mech.vol);
});

test('eco del valle: solo al aire libre, sin silenciador y más tenue cerca de un interior', () => {
  const r = () => 0.5;
  assert.equal(outdoorEcho('rifle', 0.8, false, r), null);
  assert.equal(outdoorEcho('rifle', 0, true, r), null);
  assert.equal(outdoorEcho('fists', 0, false, r), null);
  const open = outdoorEcho('rifle', 0, false, r);
  const near = outdoorEcho('rifle', 0.3, false, r);
  assert.ok(open.gain > near.gain && near.gain > 0);
  assert.ok(open.delay >= OUTDOOR_ECHO.delayMin && open.delay <= OUTDOOR_ECHO.delayMax);
  assert.ok(outdoorEcho('sniper', 0, false, r).gain > open.gain, 'las grandes retumban más');
});

test('recarga: en vacío el cargador cae al suelo y suena según lo que se pisa; en la táctica va al portacargador', () => {
  const empty = planReload('assault_rifle', 0, 30);
  const ev = reloadFoley('assault_rifle', empty, MAG_RELOAD_PHASES.empty, 'stone');
  assert.ok(ev.some((e) => e.name === 'casing_heavy'));
  assert.ok(ev.some((e) => e.name === 'imp_stone'));
  const drop = ev.find((e) => e.name === 'casing_heavy');
  assert.ok(drop.t > MAG_RELOAD_PHASES.empty.magOut * (empty.durationMs / 1000), 'cae después de sacarlo');
  const tac = reloadFoley('assault_rifle', planReload('assault_rifle', 10, 20), MAG_RELOAD_PHASES.tactical, 'stone');
  assert.ok(!tac.some((e) => e.name === 'casing_heavy'));
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i].t >= ev[i - 1].t);
  for (const e of ev) assert.ok(e.t >= 0 && e.t <= empty.durationMs / 1000);
  // Escopeta, revólver y lanzadores: sin cargador que caiga
  assert.ok(!reloadFoley('shotgun', planReload('shotgun', 0, 4), null).some((e) => e.name === 'casing_heavy'));
  assert.deepEqual(reloadFoley('rifle', null, null), []);
});

test('las muestras que usa el foley existen en el banco', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../client/assets/sounds/manifest.json', import.meta.url), 'utf8'));
  const names = new Set([...Object.keys(manifest.samples), ...SFX_SAMPLES]);
  const ev = reloadFoley('pistol', planReload('pistol', 0, 15), MAG_RELOAD_PHASES.empty, 'wood');
  for (const g of ['grass', 'sand', 'stone', 'wood', 'metal', 'water']) {
    for (const e of reloadFoley('pistol', planReload('pistol', 0, 15), MAG_RELOAD_PHASES.empty, g)) ev.push(e);
  }
  for (const e of ev) assert.ok(names.has(e.name), e.name);
});

test('cada tajo del arma blanca cambia de tono y fuerza dentro de un margen', () => {
  const lo = meleeSwingVariation(() => 0);
  const hi = meleeSwingVariation(() => 1);
  assert.ok(lo.pitch < hi.pitch && lo.volume < hi.volume);
  assert.ok(lo.pitch > 0.8 && hi.pitch < 1.2);
});
