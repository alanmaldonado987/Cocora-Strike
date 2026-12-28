// test/maleconEntradas.test.js
// Sitios del Malecón donde quien caía dentro en paracaídas no podía salir: el pabellón de cristal y la cancha de fútbol
// (shared/map/maleconOpenings.js), la cabaña del bosque y la planta química (shared/map/maleconSouthLayout.js).
// Se comprueba con el control del jugador y con la malla recortada del cliente.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { generateMap, DEFAULT_MAP_SEED, hasCapsuleClearance } from '../shared/mapData.js';
import { stepPlayer, createPlayerKinematicState } from '../shared/physics/playerController.js';
import { SIM_DT, PLAYER_STATE, PLAYER_INPUT_BUTTONS } from '../shared/config.js';
import { PAVILION_DOOR, PAVILION_SLAB, SOCCER_GATE } from '../shared/map/maleconOpenings.js';
import { cutOpening } from '../client/js/world/maleconOpenings.js';

const S = Math.SQRT1_2;
const map = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');
/** Corredor unido (cx, cz) → mundo y vuelta. */
const world = (cx, cz) => ({ x: (cx - cz) * S, z: (cx + cz) * S });
const corridor = (p) => ({ cx: (p.x + p.z) * S, cz: (p.z - p.x) * S });

/** Camina en línea recta de `from` a `to` ([cx, cz] unidos), saltando o no, y devuelve dónde queda. */
function walk(from, to, jump = false) {
  const a = world(...from);
  const b = world(...to);
  const s = createPlayerKinematicState({ ...a, y: map.getFloorBelowY(a.x, 3, a.z), yaw: 0, onGround: true, state: PLAYER_STATE.GROUND });
  for (let i = 0; i < 12 / SIM_DT; i++) {
    const dx = b.x - s.x;
    const dz = b.z - s.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.4) break;
    // (salta solo desde el suelo: pulsar en el aire es el segundo salto, que sí pasa por encima de estas paredes)
    const buttons = jump && s.onGround && i % 30 === 0 ? PLAYER_INPUT_BUTTONS.JUMP : 0;
    stepPlayer(s, { moveX: dx / d, moveZ: dz / d, yaw: Math.atan2(dx, dz), pitch: 0, buttons }, SIM_DT, map);
  }
  return corridor(s);
}
const reaches = (from, to, jump) => {
  const end = walk(from, to, jump);
  return Math.hypot(end.cx - to[0], end.cz - to[1]) < 0.5;
};

test('pabellón de cristal: se entra y se sale por la puerta del lado del río, y solo por ahí', () => {
  const inside = [-206, -53];
  const outside = [-206, -64];
  assert.ok(reaches(inside, outside), 'sale andando');
  assert.ok(reaches(outside, inside), 'entra andando');
  assert.ok(reaches(inside, outside, true), 'sale saltando: el dintel no lo frena');
  for (const cx of [-203.5, -208.5, -200, -212]) assert.ok(!reaches([cx, -53], [cx, -64], true), `el vidrio sigue cerrado en cx ${cx}`);
  assert.ok(!reaches(inside, [-206, -40], true), 'el muro de atrás sigue cerrado');
});

test('pabellón de cristal: el muro de atrás es macizo, no un hueco en el que se cabe', () => {
  for (let cx = -217.5; cx <= -194.5; cx += 0.25) {
    for (let cz = -46.6; cz <= -45.5; cz += 0.1) {
      const p = world(cx, cz);
      assert.ok(!hasCapsuleClearance(map, p.x, PAVILION_SLAB.top + 0.02, p.z, 0.15, 1), `hueco en (${cx}, ${cz.toFixed(1)})`);
    }
  }
});

/** Marco del Norte → corredor unido (como lo corre UNIFIED_SEGMENTS). */
const north = (cx, cz) => [cx - 251, cz - 37.17];
const floorAt = (m, cx, cz) => {
  const p = world(...north(cx, cz));
  return m.getFloorBelowY(p.x, 1, p.z);
};

test('pabellón de cristal: el piso se pisa donde se dibuja la losa, y afuera sigue el del paseo', () => {
  const o = PAVILION_SLAB;
  for (let cx = o.cx0 + 0.2; cx <= o.cx1 - 0.2; cx += 0.4) {
    for (let cz = o.cz0 + 0.2; cz <= o.cz1 - 0.2; cz += 0.3) assert.equal(floorAt(map, cx, cz), o.top, `(${cx.toFixed(1)}, ${cz.toFixed(1)})`);
  }
  // (medio metro más allá del borde ya no hay losa; en el lado del río, la puerta queda después del escalón)
  for (let cx = o.cx0; cx <= o.cx1; cx += 0.5) for (const cz of [o.cz0 - 0.5, o.cz1 + 0.5]) assert.equal(floorAt(map, cx, cz), 0.24);
  for (let cz = o.cz0; cz <= o.cz1; cz += 0.5) for (const cx of [o.cx0 - 0.5, o.cx1 + 0.5]) assert.equal(floorAt(map, cx, cz), 0.24);
});

test('pabellón de cristal: quien cae dentro en paracaídas queda de pie sobre la losa', () => {
  const o = PAVILION_SLAB;
  let onSlab = 0;
  for (let cx = -214; cx <= -198; cx += 4) {
    const { landed } = dropAndWalk(cx, -53, 0);
    const lx = landed.cx + 251;
    const lz = landed.cz + 37.17;
    if (lx < o.cx0 + 1 || lx > o.cx1 - 1 || lz < o.cz0 + 1 || lz > -11) continue;
    onSlab++;
    assert.ok(Math.abs(landed.y - o.top) < 0.01, `y ${landed.y} al caer sobre ${cx}`);
  }
  assert.ok(onSlab >= 3, `solo ${onSlab} caídas tocaron la losa`);
});

test('pabellón de cristal: el botín de adentro queda sobre la losa', () => {
  const o = PAVILION_SLAB;
  let found = 0;
  for (const seed of [7, 12345, DEFAULT_MAP_SEED]) {
    const m = generateMap(seed, 'malecon_norte');
    for (const p of m.lootSpawns) {
      const { cx, cz } = corridor(p);
      if (cx < o.cx0 + 0.1 || cx > o.cx1 - 0.1 || cz < o.cz0 + 0.1 || cz > o.cz1 - 0.1) continue;
      found++;
      assert.ok(p.y > o.top && p.y < o.top + 0.1, `semilla ${seed}: y ${p.y}`);
    }
  }
  assert.ok(found > 0);
});

test('pabellón de cristal: si lo derriban, la losa se va con él', () => {
  const m = generateMap(DEFAULT_MAP_SEED, 'malecon_norte');
  const at = world(45, -14);
  assert.equal(m.getFloorBelowY(at.x, 1, at.z), PAVILION_SLAB.top);
  for (const c of m.maleconDestructibles.find((d) => d.name === 'destructible_pabellon_cristal').colliders) c.enabled = false;
  assert.equal(m.getFloorBelowY(at.x, 1, at.z), 0.24);
});

/** Cae en paracaídas sobre (cx, cz) y, desde donde toca, anda `seconds` hacia cada uno de los cuatro lados del corredor. */
function dropAndWalk(cx, cz, seconds) {
  const s = createPlayerKinematicState({ ...world(cx, cz), y: 9, yaw: 0, onGround: false, state: PLAYER_STATE.PARACHUTING });
  const step = (input) => stepPlayer(s, { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, ...input }, SIM_DT, map);
  const at = () => ({ ...corridor(s), y: s.y });
  for (let i = 0; i < 5 / SIM_DT; i++) step({});
  const start = { ...s };
  const landed = at();
  const ends = [0, 1, 2, 3].map((k) => {
    Object.assign(s, start);
    const yaw = Math.PI / 4 + (k * Math.PI) / 2;
    for (let i = 0; i < seconds / SIM_DT; i++) step({ moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw });
    return at();
  });
  return { landed, ends };
}

test('esquina del pabellón con el restaurante: quien cae ahí en paracaídas sale andando', () => {
  for (let cx = -198; cx <= -193; cx += 1) {
    for (let cz = -48; cz <= -42; cz += 1) {
      const { landed, ends } = dropAndWalk(cx, cz, 2);
      const far = ends.map((e) => Math.hypot(e.cx - landed.cx, e.cz - landed.cz));
      assert.ok(Math.max(...far) > 4, `atrapado en (${landed.cx.toFixed(1)}, ${landed.cz.toFixed(1)}) al caer sobre (${cx}, ${cz})`);
    }
  }
});

test('cabaña del bosque: se entra y se sale por la puerta del lado de la avenida, y solo por ahí', () => {
  const inside = [383, -82.5];
  const outside = [383, -76];
  assert.ok(reaches(inside, outside), 'sale andando');
  assert.ok(reaches(outside, inside), 'entra andando');
  for (const cx of [381, 385]) assert.ok(!reaches([cx, -82.5], [cx, -76], true), `la pared sigue cerrada en cx ${cx}`);
  assert.ok(!reaches(inside, [383, -89], true), 'la pared del fondo sigue cerrada');
  assert.ok(!reaches(inside, [377, -82.5], true), 'la pared de un lado sigue cerrada');
  assert.ok(!reaches(inside, [389, -82.5], true), 'la pared del otro lado sigue cerrada');
});

test('planta química: quien cae encima queda en el techo y se baja andando', () => {
  const inside = (p) => Math.abs(p.cx - 595) < 7 && Math.abs(p.cz - 82.07) < 6.5;
  let onRoof = 0;
  for (let cx = 587; cx <= 603; cx += 2) {
    for (let cz = 74; cz <= 90; cz += 2) {
      const { landed, ends } = dropAndWalk(cx, cz, 5);
      // (el paracaídas avanza unos metros: cuenta dónde toca, no sobre dónde se soltó)
      if (inside(landed)) {
        onRoof++;
        assert.ok(landed.y > 5.4, `atraviesa el techo al caer sobre (${cx}, ${cz}): y ${landed.y.toFixed(2)}`);
      }
      assert.ok(ends.some((e) => e.y < 1 && !inside(e)), `no se baja al caer sobre (${cx}, ${cz})`);
    }
  }
  assert.ok(onRoof > 20, `solo ${onRoof} caídas tocaron el techo`);
});

test('callejón entre el pabellón y el restaurante: se pasa andando', () => {
  assert.ok(reaches([-192.9, -60], [-192.9, -34]));
});

test('cancha de fútbol: se entra y se sale por el portón del lado de la avenida, y solo por ahí', () => {
  const gate = 49; // centro del tramo quitado, en el corredor unido
  assert.ok(reaches([gate, -72], [gate, -58]), 'sale andando');
  assert.ok(reaches([gate, -58], [gate, -72]), 'entra andando');
  for (const cx of [gate - 5, gate + 5]) assert.ok(!reaches([cx, -72], [cx, -58], true), `la reja sigue cerrada en cx ${cx}`);
  assert.ok(!reaches([gate, -72], [gate, -88], true), 'del lado del río sigue cerrada');
});

/** Área (m²) de los triángulos de una geometría sin índice, y la de los que tocan el hueco por dentro. */
function areas(geometry, o) {
  const p = geometry.attributes.position;
  const tri = new THREE.Triangle();
  const mid = new THREE.Vector3();
  let total = 0;
  let within = 0;
  for (let i = 0; i < p.count; i += 3) {
    tri.setFromAttributeAndIndices(p, i, i + 1, i + 2);
    const area = tri.getArea();
    total += area;
    tri.getMidpoint(mid);
    const { cx, cz } = corridor(mid);
    if (cx > o.cx0 && cx < o.cx1 && mid.y > o.y0 && mid.y < o.y1 && cz > o.cz0 && cz < o.cz1) within += area;
  }
  return { total, within };
}

test('recorte del dibujo: quita del panel justo el hueco y deja lo demás con sus UV', () => {
  // Panel de 10 × 5 m a lo largo de cx en cz −22, con la UV en metros
  const o = PAVILION_DOOR;
  const mid = (o.cx0 + o.cx1) / 2;
  const geo = new THREE.PlaneGeometry(10, 5);
  for (let i = 0; i < 4; i++) geo.attributes.uv.setXY(i, geo.attributes.position.getX(i), geo.attributes.position.getY(i));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.rotation.y = -Math.PI / 4;
  const at = world(mid, -22);
  mesh.position.set(at.x, 2.5, at.z);
  const cut = cutOpening(mesh, o);
  const hole = (o.cx1 - o.cx0) * o.y1;
  const a = areas(cut.geometry.clone().applyMatrix4(mesh.matrixWorld), o);
  assert.ok(Math.abs(a.total - (50 - hole)) < 1e-3, `queda ${a.total} de ${50 - hole}`);
  assert.equal(a.within, 0, 'nada tapa el hueco');
  const { position, uv, normal } = cut.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    assert.ok(Math.abs(uv.getX(i) - position.getX(i)) < 1e-4 && Math.abs(uv.getY(i) - position.getY(i)) < 1e-4, 'UV corrida');
    assert.ok(Math.abs(normal.getZ(i) - 1) < 1e-4);
  }
});

test('recorte del dibujo: una malla instanciada queda en una sola, con cada barra en su sitio', () => {
  const o = SOCCER_GATE;
  const cz = (o.cz0 + o.cz1) / 2;
  // Dos travesaños de 12 m centrados en el portón: el de abajo se corta y el de arriba (3,13 m) queda entero
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 2);
  const at = world((o.cx0 + o.cx1) / 2, cz);
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 4);
  [0.5, 3.13].forEach((y, i) => bars.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(at.x, y, at.z), turn, new THREE.Vector3(12, 0.06, 0.06))));
  const cut = cutOpening(bars, o);
  assert.ok(!cut.isInstancedMesh);
  const a = areas(cut.geometry, o);
  const side = 4 * 0.06;
  const caps = 4 * 0.06 * 0.06;
  assert.ok(Math.abs(a.total - (side * (12 + 12 - (o.cx1 - o.cx0)) + caps)) < 1e-3, `queda ${a.total}`);
  assert.equal(a.within, 0);
});
