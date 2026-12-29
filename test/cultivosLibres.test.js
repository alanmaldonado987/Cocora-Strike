// test/cultivosLibres.test.js
// Dentro de una parcela de café no queda nada del reparto de naturaleza (árboles, palmas, rocas, troncos, muros...):
// solo las matas del cultivo. Lo que caía ahí se quita sin mover el resto del mapa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap } from '../shared/mapData.js';
import { COFFEE_PLOTS, coffeePlotAt } from '../shared/map/coffeePlots.js';
import { SpatialExclusionGrid } from '../shared/spatial.js';

/** Listas que no son objetos sueltos: las matas son el cultivo y los tramos de sendero siguen el camino. */
const KEEP = new Set(['coffeeBushes', 'equestrianTrails', 'mossyPaths', 'riverCobbles', 'riverFoam']);
/** Choques que pone el reparto de naturaleza (los de casas y construcciones no entran aquí). */
const NATURE_TAGS = new Set(['palm_trunk', 'tree_trunk', 'boulder', 'stone_wall', 'sacks', 'barrel', 'cart', 'fence', 'fallen_log', 'bench', 'streetlight', 'stone_steps']);

test('cultivos: hay tres parcelas y el punto se reconoce con su margen', () => {
  assert.equal(COFFEE_PLOTS.length, 3);
  const p = COFFEE_PLOTS[0];
  assert.equal(coffeePlotAt(p.x, p.z), p, 'el centro está dentro');
  // Justo fuera a lo largo de las hileras: solo entra con margen
  const x = p.x - p.nz * (p.halfAlong + 0.5);
  const z = p.z + p.nx * (p.halfAlong + 0.5);
  assert.equal(coffeePlotAt(x, z), null);
  assert.equal(coffeePlotAt(x, z, 1), p);
});

test('cultivos: dentro de las parcelas de café no quedan árboles, rocas ni obstáculos', () => {
  for (const seed of [12345, 7]) {
    const map = generateCocoraMap(seed);
    for (const [key, list] of Object.entries(map.props)) {
      if (KEEP.has(key)) continue;
      const inside = list.filter((o) => coffeePlotAt(o.x, o.z, 1));
      assert.equal(inside.length, 0, `semilla ${seed}: ${inside.length} de «${key}» dentro de una parcela`);
    }
    // Sin tronco invisible: tampoco quedan sus choques (centro de la caja o del cilindro dentro de la parcela)
    const stray = map.colliders.allColliders.filter((c) => {
      if (!NATURE_TAGS.has(c.tag)) return false;
      const x = c.x ?? (c.minX + c.maxX) / 2;
      const z = c.z ?? (c.minZ + c.maxZ) / 2;
      return coffeePlotAt(x, z) !== null;
    });
    assert.equal(stray.length, 0, `semilla ${seed}: quedan choques de ${[...new Set(stray.map((c) => c.tag))].join(', ')}`);
    // Y sí hay árboles fuera, pegados o no: no se despejó de más
    assert.ok(map.props.waxPalms.length > 150 && map.props.cloudTrees.length > 180, `semilla ${seed}: se perdieron demasiados árboles`);
    assert.ok(map.props.coffeeBushes.length > 200, `semilla ${seed}: las matas siguen`);
  }
});

test('la reserva de un sitio se puede quitar', () => {
  const grid = new SpatialExclusionGrid(8);
  grid.register(10, 10, 2);
  grid.register(300, 300, 40); // radio grande: va en la lista aparte
  assert.equal(grid.canPlace(11, 10, 1), false);
  assert.equal(grid.unregister(10, 10, 2), true);
  assert.equal(grid.canPlace(11, 10, 1), true);
  assert.equal(grid.unregister(10, 10, 2), false, 'ya no está');
  assert.equal(grid.canPlace(310, 300, 1), false);
  assert.equal(grid.unregister(300, 300, 40), true);
  assert.equal(grid.canPlace(310, 300, 1), true);
});
