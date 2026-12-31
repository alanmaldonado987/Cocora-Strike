// Nivel de detalle de la animación de soldados remotos y bots
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { animationStride, fovZoomScale, ANIM_LOD_HIDDEN_STRIDE, ANIM_LOD_BASE_FOV } from '../client/js/player/animLod.js';

test('animLod: cerca y visible cada fotograma, lejos cada 2/4/8, fuera de cámara cada 8', () => {
  assert.equal(animationStride(5, true), 1);
  assert.equal(animationStride(28, true), 1);
  assert.equal(animationStride(40, true), 2);
  assert.equal(animationStride(100, true), 4);
  assert.equal(animationStride(300, true), 8);
  assert.equal(animationStride(3, false), ANIM_LOD_HIDDEN_STRIDE);
  assert.equal(animationStride(NaN, true), 1, 'distancia inválida = la más segura');
});

test('animLod: con mira el enemigo lejano cuenta como cercano', () => {
  assert.equal(fovZoomScale(ANIM_LOD_BASE_FOV), 1);
  assert.equal(fovZoomScale(90), 1, 'nunca alarga la distancia');
  const scope4x = fovZoomScale(20);
  assert.ok(scope4x > 0.2 && scope4x < 0.3, `zoom ${scope4x}`);
  assert.equal(animationStride(110, true, scope4x), 1, 'a 110 m con mira x4 se anima cada fotograma');
});

test('animLod: placa de nombre y vida solo de cerca, se desvanece y desaparece lejos', async () => {
  const { overheadPlateOpacity, OVERHEAD_PLATE_FULL_DISTANCE: full, OVERHEAD_PLATE_MAX_DISTANCE: max } =
    await import('../client/js/player/animLod.js');
  assert.equal(overheadPlateOpacity(2), 1);
  assert.equal(overheadPlateOpacity(full), 1);
  const mid = overheadPlateOpacity((full + max) / 2);
  assert.ok(mid > 0.4 && mid < 0.6, `a media transición ${mid}`);
  assert.equal(overheadPlateOpacity(max), 0);
  assert.equal(overheadPlateOpacity(200), 0, 'un rival lejano no se delata');
  assert.equal(overheadPlateOpacity(NaN), 0, 'distancia inválida = oculta');
});

test('placa de nombre: de muy cerca se encoge para no crecer en pantalla', async () => {
  const { overheadPlateScale, OVERHEAD_PLATE_NEAR_DISTANCE: near } = await import('../client/js/player/animLod.js');
  assert.equal(overheadPlateScale(near), 1);
  assert.equal(overheadPlateScale(20), 1);
  assert.equal(overheadPlateScale(near / 4), 0.25, 'a la cuarta parte de distancia, la cuarta parte de tamaño');
  assert.equal(overheadPlateScale(0), 0);
});

test('multitud: con pocos a la vista nadie pierde detalle; con muchos, solo los más lejanos de los que se ven', async () => {
  const { crowdStride, crowdFront, crowdPixels, createCrowdRanker, CROWD_ANIM_RANKS, CROWD_SHADOW_RANK, CROWD_MESH_RANK, CROWD_MESH_PX, CROWD_HYSTERESIS } =
    await import('../client/js/player/animLod.js');
  // Los escalones de la malla (avatarLod.js no carga en Node: trae la escena del juego)
  const fs = await import('node:fs');
  const lodPx = JSON.parse(/AVATAR_LOD_PX = Object\.freeze\((\[[^\]]+\])\)/.exec(fs.readFileSync(new URL('../client/js/player/avatarLod.js', import.meta.url), 'utf8'))[1]);
  const avatarLodLevel = (px, current) => {
    const at = (i) => lodPx[i] * (current > i ? 1.12 : 1);
    return px < at(2) ? 3 : px < at(1) ? 2 : px < at(0) ? 1 : 0;
  };
  // Una partida normal (8 a la vista como mucho): todo como antes
  for (let rank = 0; rank < Math.min(CROWD_ANIM_RANKS[0], CROWD_SHADOW_RANK, CROWD_MESH_RANK); rank++) {
    assert.equal(crowdStride(rank), 1);
    assert.equal(crowdFront(rank, CROWD_SHADOW_RANK, false), true);
    assert.equal(crowdFront(rank, CROWD_MESH_RANK, false), true);
  }
  assert.ok(CROWD_ANIM_RANKS[0] >= 8, 'los 8 de una partida normal no bajan');
  assert.deepEqual([CROWD_ANIM_RANKS[0], CROWD_ANIM_RANKS[1], CROWD_ANIM_RANKS[2], 48].map(crowdStride), [2, 3, 4, 4]);
  // Margen: el que ya proyectaba sombra aguanta unos puestos; el que no, entra solo si está entre los primeros
  assert.equal(crowdFront(CROWD_SHADOW_RANK, CROWD_SHADOW_RANK, true), true);
  assert.equal(crowdFront(CROWD_SHADOW_RANK, CROWD_SHADOW_RANK, false), false);
  assert.equal(crowdFront(CROWD_SHADOW_RANK + CROWD_HYSTERESIS, CROWD_SHADOW_RANK, true), false);
  // Malla: de cerca mediría 400 px (nivel 0); fuera de los primeros puestos se queda en el nivel 1, no más abajo
  assert.equal(crowdPixels(400, true), 400);
  assert.equal(avatarLodLevel(crowdPixels(400, false), 0), 1);
  assert.equal(avatarLodLevel(crowdPixels(400, false), 1), 1);
  assert.equal(crowdPixels(30, false), 30, 'el que ya era pequeño sigue con lo suyo');
  assert.ok(CROWD_MESH_PX < lodPx[0]);

  // Puesto: cuántos había más cerca en el fotograma anterior
  const crowd = createCrowdRanker();
  const dist = Array.from({ length: 49 }, (_, i) => 2 + i * 0.4);
  crowd.begin();
  assert.deepEqual(dist.map((d) => crowd.rank(d)), dist.map(() => 0), 'primer fotograma: sin referencia, todos con todo');
  crowd.begin();
  const shuffled = [...dist.keys()].sort((a, b) => ((a * 17) % 49) - ((b * 17) % 49));
  for (const i of shuffled) assert.equal(crowd.rank(dist[i]), i, 'no importa el orden en que se pregunte');
  crowd.begin();
  const full = dist.filter((d) => crowdStride(crowd.rank(d)) === 1).length;
  assert.equal(full, CROWD_ANIM_RANKS[0]);
  // Y al vaciarse la vista vuelve a no haber nadie delante
  crowd.begin();
  crowd.begin();
  assert.equal(crowd.rank(30), 0);
});
