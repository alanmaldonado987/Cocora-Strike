// Alivio de rendimiento en partida sin recompilar shaders (core/perfRelief.js, world.applyPerfRelief, main.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { reliefSettings, PERF_RELIEF_MAX, RELIEF_MIN_SHADOW_MAP } from '../client/js/core/perfRelief.js';
import { lightMethods } from '../client/js/world/lights.js';

const baja = { id: 'baja', lowDetail: true, shadowEvery: 3, shadowMapSize: 1024 };
const alta = { id: 'alta', shadowEvery: 1, shadowMapSize: 2048 };
const minima = { id: 'minima', lowDetail: true, shadowEvery: 3, shadowMapSize: 0 };

test('escalón 0: los valores del preset', () => {
  const s = reliefSettings(0, baja);
  assert.equal(s.shadowEvery, 3);
  assert.equal(s.shadowMapSize, 1024);
  assert.equal(s.grassRadiusCap, null);
  assert.equal(s.lootDistance, 90);
  assert.equal(s.animLodScale, 1);
  assert.equal(s.avatarShadowScale, 1);
});

test('cada escalón alivia más (nunca menos) y la sombra nunca se apaga', () => {
  for (const preset of [baja, alta]) {
    let prev = reliefSettings(0, preset);
    for (let l = 1; l <= PERF_RELIEF_MAX; l++) {
      const s = reliefSettings(l, preset);
      assert.ok(s.shadowEvery >= prev.shadowEvery, `${preset.id} ${l}: shadowEvery`);
      assert.ok(s.shadowMapSize > 0 && s.shadowMapSize >= RELIEF_MIN_SHADOW_MAP, `${preset.id} ${l}: mapa de sombras`);
      assert.ok(s.lootDistance <= prev.lootDistance && s.animLodScale <= prev.animLodScale && s.avatarShadowScale <= prev.avatarShadowScale);
      assert.ok(s.grassRadiusCap > 0);
      prev = s;
    }
  }
  // Sin sombras en el preset: sigue sin ellas (0), no se encienden
  assert.equal(reliefSettings(PERF_RELIEF_MAX, minima).shadowMapSize, 0);
  // Fuera de rango: se acota
  assert.equal(reliefSettings(99, baja).level, PERF_RELIEF_MAX);
  assert.equal(reliefSettings(-2, baja).level, 0);
});

/** Mundo mínimo con lo que toca applyPerfRelief. */
function fakeWorld(preset) {
  const w = Object.assign(Object.create(null), lightMethods);
  w.qualityPreset = preset;
  w.sunLight = new THREE.DirectionalLight();
  w.sunLight.castShadow = true;
  w.sunLight.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
  w.shadowHalf = 56;
  w.structuresGroup = new THREE.Group();
  const prop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  prop.userData.keepSeparate = true;
  prop.castShadow = true;
  prop.receiveShadow = true;
  w.structuresGroup.add(prop);
  w.prop = prop;
  w.groundCover = { group: new THREE.Group(), radiusCap: Infinity, setVisibleRadius() {} };
  return w;
}

test('world.applyPerfRelief no cambia nada de la clave de programa (sombra del sol, receiveShadow)', () => {
  const w = fakeWorld(alta);
  w.applyPerfRelief(reliefSettings(PERF_RELIEF_MAX, alta));
  assert.equal(w.sunLight.castShadow, true, 'el sol sigue proyectando sombra');
  assert.equal(w.sunLight.shadow.mapSize.x, 1024, 'mapa a la mitad');
  assert.equal(w.prop.receiveShadow, true, 'receiveShadow intacto');
  assert.equal(w.prop.castShadow, false, 'las piezas sueltas dejan de proyectar');
  assert.equal(w.lootVisibleDistance, 45);
  assert.equal(w.animLodScale, 0.5);
  assert.equal(w.groundCover.radiusCap, 30);
  // Volver al escalón 0 (cambio de calidad en Ajustes) lo deja como estaba
  w.applyPerfRelief(reliefSettings(0, alta));
  assert.equal(w.sunLight.shadow.mapSize.x, 2048);
  assert.equal(w.prop.castShadow, true);
  assert.equal(w.lootVisibleDistance, 90);
  assert.equal(w.groundCover.radiusCap, Infinity);
});

test('main.js: el vigilante de FPS no apaga sombras ni cambia materiales en caliente', () => {
  const src = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  const start = src.indexOf('perfGuard.sample(');
  assert.ok(start > 0);
  const block = src.slice(start, src.indexOf('lastFrameAt = now;', start));
  for (const bad of ['shadowMap.enabled', 'applyQualityPreset', 'setLowDetail', 'castShadow', 'shadowMapSize: 0']) {
    assert.ok(!block.includes(bad), `el vigilante usa ${bad}`);
  }
  const fn = src.slice(src.indexOf('function applyPerfRelief('), src.indexOf('\n}', src.indexOf('function applyPerfRelief(')));
  assert.ok(!fn.includes('shadowMap.enabled'), 'applyPerfRelief no apaga el mapa de sombras');
});
