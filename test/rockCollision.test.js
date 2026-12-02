// test/rockCollision.test.js
// Las rocas se pueden atravesar solo si su colisión es más chica que el modelo: aquí se camina contra ellas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAP_SEED,
  SIM_DT,
  PLAYER_RADIUS,
  PLAYER_STATE,
  generateCocoraMap,
  createPlayerKinematicState,
  stepPlayer
} from '../shared/mapData.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);
// Radio horizontal del modelo de roca (boulder.glb ajustado) por unidad de escala, medido en el cliente
const VISUAL_RADIUS = 0.62;

/** Camina 4 s hacia el centro de la roca desde 7 m y devuelve lo más cerca que llegó del centro. */
function closestApproach(rock) {
  const yaw0 = 1.3; // siempre desde el mismo lado (prueba determinista)
  const start = { x: rock.x + Math.sin(yaw0) * 7, z: rock.z + Math.cos(yaw0) * 7 };
  const st = createPlayerKinematicState({
    x: start.x,
    y: map.getFloorBelowY(start.x, rock.y + 4, start.z),
    z: start.z,
    onGround: true,
    state: PLAYER_STATE.GROUND
  });
  let best = Infinity;
  for (let i = 0; i < 240; i++) {
    // moveX / moveZ son la dirección en el mundo: derecho hacia el centro de la roca
    const dx = rock.x - st.x;
    const dz = rock.z - st.z;
    const len = Math.hypot(dx, dz) || 1;
    stepPlayer(st, { moveX: dx / len, moveZ: dz / len, yaw: Math.atan2(dx, dz), pitch: 0, buttons: 0 }, SIM_DT, map);
    if (st.y < rock.y + rock.sy * 0.5) best = Math.min(best, Math.hypot(st.x - rock.x, st.z - rock.z));
  }
  return best;
}

test('rocas: el jugador no se mete dentro de las rocas grandes', () => {
  const big = map.props.boulders
    .filter((b) => b.scale > 2.2 && map.getSlopeAt(b.x, b.z) < 0.3)
    .slice(0, 6);
  assert.ok(big.length >= 3, 'hay rocas grandes para probar');
  for (const rock of big) {
    const visual = VISUAL_RADIUS * Math.max(rock.sx, rock.sz);
    const closest = closestApproach(rock);
    // El cuerpo del jugador (centro + su radio) se detiene en la superficie de la roca, con un margen de 25 cm
    // por lo irregular del modelo. Con las colisiones anteriores quedaba ~0.6 m dentro.
    assert.ok(
      closest >= visual + PLAYER_RADIUS - 0.25,
      `roca en (${rock.x.toFixed(1)}, ${rock.z.toFixed(1)}) escala ${rock.scale.toFixed(2)}: llegó a ${closest.toFixed(2)} m del centro (modelo ${visual.toFixed(2)} m)`
    );
  }
});

test('rocas: también las pequeñas tienen colisión', () => {
  const small = map.props.boulders.filter((b) => b.scale < 1.1);
  assert.ok(small.length > 0);
  for (const rock of small.slice(0, 10)) {
    const near = map.colliders.querySegmentXZ(rock.x - 0.1, rock.z, rock.x + 0.1, rock.z);
    assert.ok(near.some((c) => c.tag === 'boulder' && Math.hypot(c.x - rock.x, c.z - rock.z) < 0.01), 'roca chica sin colisión');
  }
});
