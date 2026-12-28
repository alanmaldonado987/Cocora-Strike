// Medida del patinaje de los pies (tools/medir_patinaje.mjs): un pie apoyado que no se mueve en el mundo no patina
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { footSlide, DIRECTIONS } from '../tools/medir_patinaje.mjs';

const DT = 1 / 60;

/** Un paso: 0,3 s apoyado (avanzando `slip` m/s en el mundo) y 0,3 s en el aire, subiendo hasta 20 cm. */
function step(slip) {
  const out = [];
  for (let i = 0; i < 36; i++) {
    const t = i * DT;
    const air = i >= 18;
    out.push({ x: 0, y: air ? 0.1 + 0.2 * Math.sin(((i - 18) / 18) * Math.PI) : 0.1, z: air ? slip * 0.3 + (t - 0.3) * 4 : slip * t });
  }
  return out;
}

test('patinaje: un pie apoyado y quieto da 0; si se arrastra, su velocidad', () => {
  const still = footSlide(step(0), DT);
  assert.ok(still.slide < 1e-9);
  assert.ok(Math.abs(still.planted - 18 / 35) < 0.02, `apoyado ${still.planted}`);
  assert.ok(Math.abs(footSlide(step(1.5), DT).slide - 1.5) < 1e-6);
});

test('patinaje: se miden las 8 direcciones, una cada 45°', () => {
  assert.equal(DIRECTIONS.length, 8);
  assert.deepEqual(DIRECTIONS.map(([, d]) => ((d % 360) + 360) % 360).sort((a, b) => a - b), [0, 45, 90, 135, 180, 225, 270, 315]);
});

// ---- Locomoción con los clips de la Universal Animation Library (soldier_loco.anim.glb, LOCO_GAITS.ual) ----
const THREE = await import('three');
const { SOLDIER_CLIPS, LOCO_GAITS, gaitRate, gaitStrideOf, hasUalLoco, locomotionRate } = await import('../client/js/player/soldierClips.js');
const { createSoldierAnimGraph } = await import('../client/js/player/soldierAnimGraph.js');
const { measureSlide } = await import('../tools/medir_patinaje.mjs');
const { MOVEMENT_CONFIG } = await import('../shared/config.js');

test('zancada: cada clip va a ritmo 1 a su velocidad y el ritmo no salta entre ellos', () => {
  for (const gait of [LOCO_GAITS.ual, LOCO_GAITS.legacy]) {
    for (const k of ['walk', 'run', 'sprint']) assert.ok(Math.abs(gaitRate(gait, gait[k].speed) - 1) < 1e-9, k);
    let prev = gaitRate(gait, 0.1);
    for (let v = 0.15; v <= gait.sprint.speed + 2; v += 0.05) {
      const r = gaitRate(gait, v);
      assert.ok(Math.abs(r - prev) < 0.08, `salto de ritmo a ${v.toFixed(2)} m/s`);
      prev = r;
    }
    assert.ok(Math.abs(gaitStrideOf(gait, gait.run.speed) - gait.run.speed * gait.run.cycle) < 1e-9);
  }
  // Los clips de antes conservan su ritmo
  assert.ok(Math.abs(locomotionRate(5.6) - gaitRate(LOCO_GAITS.legacy, 5.6)) < 1e-12);
  // Los de la librería calzan con las velocidades del juego: a ritmo casi 1 al caminar y al esprintar
  assert.ok(Math.abs(gaitRate(LOCO_GAITS.ual, MOVEMENT_CONFIG.walkSpeed) - 1) < 0.06);
  assert.ok(Math.abs(gaitRate(LOCO_GAITS.ual, MOVEMENT_CONFIG.sprintSpeed) - 1) < 0.06);
});

function rig(withLoco) {
  const root = new THREE.Object3D();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  root.add(hips);
  const names = [SOLDIER_CLIPS.idle, SOLDIER_CLIPS.walk, SOLDIER_CLIPS.run, SOLDIER_CLIPS.crouch, SOLDIER_CLIPS.jump, SOLDIER_CLIPS.swim, SOLDIER_CLIPS.dead, SOLDIER_CLIPS.slide];
  if (withLoco) names.push(SOLDIER_CLIPS.locoWalk, SOLDIER_CLIPS.locoJog, SOLDIER_CLIPS.locoSprint);
  const clips = new Map(names.map((n, i) => [n, new THREE.AnimationClip(n, 1, [new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 1], [i, i + 1])])]));
  const mixer = new THREE.AnimationMixer(root);
  return { mixer, clips, graph: createSoldierAnimGraph(mixer, clips) };
}

test('grafo: con los tres clips de la librería usa su zancada; si falta alguno, la de siempre', () => {
  const a = rig(true);
  assert.equal(hasUalLoco(a.clips), true);
  assert.equal(a.graph.gait, LOCO_GAITS.ual);
  // El ritmo de la locomoción sale de esa zancada, no del que trae la elección
  a.graph.apply({ node: 'loco', blend: LOCO_GAITS.ual.run.speed, rate: 3 });
  assert.ok(Math.abs(a.graph.states.loco.timeScale - 1) < 1e-9);
  assert.ok(a.mixer.existingAction(a.clips.get(SOLDIER_CLIPS.locoJog)), 'el trote de la librería está en el árbol');
  const b = rig(false);
  assert.equal(b.graph.gait, LOCO_GAITS.legacy);
  b.clips.set(SOLDIER_CLIPS.locoWalk, a.clips.get(SOLDIER_CLIPS.locoWalk));
  assert.equal(hasUalLoco(b.clips), false, 'con uno solo no basta');
});

test('avatar de verdad: de frente y hacia atrás el pie apoyado patina menos del 15 % a las velocidades del juego', async () => {
  const { rows } = await measureSlide({
    id: 'base',
    speeds: [MOVEMENT_CONFIG.walkSpeed, MOVEMENT_CONFIG.sprintSpeed],
    directions: [['frente', 0], ['frente-izq', 45], ['atrás', 180]]
  });
  for (const r of rows) {
    // (no se esprinta hacia atrás)
    if (r.dir === 'atrás' && r.speed === MOVEMENT_CONFIG.sprintSpeed) continue;
    assert.ok(r.pct < 15, `${r.dir} a ${r.speed} m/s: ${r.pct} %`);
  }
});

// ---- Locomoción en 8 direcciones (soldier_loco8.anim.glb, paquete de Mixamo) ----
const { hasLoco8, loco8ClipName, loco8Radius, LOCO8_DIRS, LOCO8_GAIT_KEYS, LOCO8_GAIT } = await import('../client/js/player/soldierClips.js');
const { LOCO8_CLIPS } = await import('../client/js/player/loco8.data.js');
const { LOCO8_TURN_RATE } = await import('../client/js/player/soldierAnimGraph.js');

test('8 direcciones: cada marcha va a la misma velocidad en todas y avanza hacia donde dice su nombre', () => {
  for (const g of LOCO8_GAIT_KEYS) {
    for (const [d, deg] of LOCO8_DIRS) {
      const c = LOCO8_CLIPS[g][d];
      assert.ok(Math.abs(c.speed - LOCO8_CLIPS[g].f.speed) < 0.05, `${g} ${d}: ${c.speed} m/s`);
      assert.ok(Math.abs(((c.deg - deg + 540) % 360) - 180) < 5, `${g} ${d}: avanza a ${c.deg}°`);
    }
  }
  assert.ok(LOCO8_GAIT.walk.speed < LOCO8_GAIT.run.speed && LOCO8_GAIT.run.speed < LOCO8_GAIT.sprint.speed);
});

test('8 direcciones: el anillo de la mezcla sube con la velocidad, sin saltos', () => {
  assert.equal(loco8Radius(0), 0);
  assert.ok(Math.abs(loco8Radius(LOCO8_GAIT.walk.speed) - 1) < 1e-9);
  assert.ok(Math.abs(loco8Radius(LOCO8_GAIT.run.speed) - 2) < 1e-9);
  assert.ok(Math.abs(loco8Radius(LOCO8_GAIT.sprint.speed) - 3) < 1e-9);
  assert.equal(loco8Radius(20), 3);
  let prev = 0;
  for (let v = 0; v <= 9; v += 0.05) {
    const r = loco8Radius(v);
    assert.ok(r >= prev && r - prev < 0.08, `a ${v.toFixed(2)} m/s`);
    prev = r;
  }
});

function rig8() {
  const { clips } = rig(false);
  for (const g of LOCO8_GAIT_KEYS) for (const [d] of LOCO8_DIRS) clips.set(loco8ClipName(g, d), new THREE.AnimationClip(loco8ClipName(g, d), 1, [new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 1], [0, 1])]));
  const root = new THREE.Object3D();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  root.add(hips);
  const mixer = new THREE.AnimationMixer(root);
  return { mixer, clips, graph: createSoldierAnimGraph(mixer, clips) };
}

test('grafo en 8 direcciones: mezcla por dirección y velocidad, y gira poco a poco al cambiar de lado', () => {
  const a = rig8();
  assert.equal(hasLoco8(a.clips), true);
  assert.equal(a.graph.loco8, true);
  assert.equal(a.graph.gait, LOCO8_GAIT);
  const loco = a.graph.states.loco;
  const weight = (g, d) => a.mixer.existingAction(a.clips.get(loco8ClipName(g, d))).getEffectiveWeight();
  const go = (fwd, side, speed) => a.graph.apply({ node: 'loco', blend: speed }, 1, { fwd, side });
  // Arranca hacia la izquierda a velocidad de correr: desde quieto la dirección entra de una vez
  go(0, 4, LOCO8_GAIT.run.speed);
  a.graph.update(0.016);
  assert.ok(Math.abs(loco.blendValue.azimuth - Math.PI / 2) < 1e-6 && Math.abs(loco.blendValue.radius - 2) < 1e-6);
  assert.ok(weight('run', 'l') > 0.95, `correr a la izquierda pesa ${weight('run', 'l').toFixed(2)}`);
  // Cambia a la derecha: no salta; gira a LOCO8_TURN_RATE
  go(0, -4, LOCO8_GAIT.run.speed);
  a.graph.update(0.05);
  const moved = Math.abs(Math.atan2(Math.sin(loco.blendValue.azimuth - Math.PI / 2), Math.cos(loco.blendValue.azimuth - Math.PI / 2)));
  assert.ok(Math.abs(moved - LOCO8_TURN_RATE * 0.05) < 1e-6, `giró ${moved.toFixed(2)} rad en 50 ms`);
  for (let i = 0; i < 20; i++) a.graph.update(0.05);
  assert.ok(weight('run', 'r') > 0.95);
  // Sin los 24 clips, el árbol de siempre
  const b = rig(true);
  assert.equal(b.graph.loco8, false);
});

test('avatar de verdad en 8 direcciones: el pie apoyado patina menos del 15 % (hacia atrás a la derecha, menos del 25 %)', async () => {
  const { rows } = await measureSlide({ id: 'base', speeds: [MOVEMENT_CONFIG.walkSpeed] });
  assert.equal(rows.length, 8);
  // (el clip de retroceder en diagonal a la derecha del paquete patina más que los demás)
  for (const r of rows) assert.ok(r.pct < (r.dir === 'atrás-der' ? 25 : 15), `${r.dir}: ${r.pct} %`);
});

// ---- Costuras del paquete y agachado en 8 direcciones ----
const { loco8SnapAzimuth, LOCO8_SEAMS, hasCrouch8, crouch8Radius, crouch8Rate, LOCO8_CROUCH_SKIP, LOCO8_CROUCH_SPEED } = await import('../client/js/player/soldierClips.js');

test('costuras: dentro de una, la dirección va al clip más cercano y no parpadea en el centro', () => {
  const [a, b] = LOCO8_SEAMS[0];
  const mid = (a + b) / 2;
  assert.equal(loco8SnapAzimuth(a + 0.05), a);
  assert.equal(loco8SnapAzimuth(b - 0.05), b);
  assert.equal(loco8SnapAzimuth(mid + 0.02, a), a, 'cerca del centro conserva el lado anterior');
  assert.equal(loco8SnapAzimuth(mid + 0.2, a), b, 'pasado el margen, cambia');
  // Fuera de las costuras no toca nada
  for (const az of [0, -0.4, 2, 3.1, -1.2, a, b]) assert.equal(loco8SnapAzimuth(az), az);
  assert.equal(loco8SnapAzimuth(LOCO8_SEAMS[1][0] + 0.1), LOCO8_SEAMS[1][0]);
});

test('grafo agachado en 8 direcciones: un clip por dirección, el reposo de siempre en el centro y el giro que falta en las costuras', () => {
  const { clips } = rig8();
  for (const [d] of LOCO8_DIRS) if (!LOCO8_CROUCH_SKIP.has(d)) clips.set(loco8ClipName('crouch', d), new THREE.AnimationClip(loco8ClipName('crouch', d), 1, [new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 1], [0, 1])]));
  assert.equal(hasCrouch8(clips), true);
  const root = new THREE.Object3D();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  root.add(hips);
  const mixer = new THREE.AnimationMixer(root);
  const graph = createSoldierAnimGraph(mixer, clips);
  assert.equal(graph.crouch8, true);
  const weight = (d) => mixer.existingAction(clips.get(loco8ClipName('crouch', d))).getEffectiveWeight();
  // Agachado hacia la izquierda a la velocidad del juego: su clip entero, a un ritmo de casi el doble
  graph.apply({ node: 'crouch', blend: 3.4 }, 1, { fwd: 0, side: 3.4 });
  graph.update(0.3);
  assert.ok(weight('l') > 0.95, `pesa ${weight('l').toFixed(2)}`);
  assert.ok(Math.abs(graph.states.crouch.timeScale - crouch8Rate(3.4)) < 1e-9);
  assert.ok(Math.abs(crouch8Rate(3.4) - 3.4 / LOCO8_CROUCH_SPEED) < 1e-9 && crouch8Rate(3.4) < 2.1);
  assert.equal(graph.residual, 0, 'fuera de una costura no hay giro de piernas');
  // En mitad de la costura (67,5° a la izquierda): se queda con un clip y pide girar las piernas lo que falta
  const az = (67.5 * Math.PI) / 180 - 0.1;
  graph.apply({ node: 'crouch', blend: 3.4 }, 1, { fwd: 3.4 * Math.cos(az), side: 3.4 * Math.sin(az) });
  assert.ok(Math.abs(graph.residual - (az - Math.PI / 4)) < 1e-6, `falta ${graph.residual.toFixed(2)} rad`);
  // Quieto agachado: el centro
  assert.equal(crouch8Radius(0), 0);
  assert.equal(crouch8Radius(0.6), 1);
  assert.equal(crouch8Radius(3.4), 1);
});

test('avatar de verdad: agachado y en las costuras el pie apoyado no se arrastra', async () => {
  const crouch = await measureSlide({ id: 'base', speeds: [MOVEMENT_CONFIG.crouchSpeed], crouch: true });
  for (const r of crouch.rows) {
    // (los clips de agachado hacia delante en diagonal del paquete patinan más; de lado estaba en el 80 %)
    assert.ok(r.pct < (r.dir === 'frente-izq' ? 40 : 25), `agachado ${r.dir}: ${r.pct} %`);
    if (r.dir === 'izquierda' || r.dir === 'derecha') assert.ok(r.pct < 15, `agachado ${r.dir}: ${r.pct} %`);
  }
  // A cada lado del centro de las dos costuras (antes de evitarlas, ahí patinaba un 80 %). A -120° manda el clip de
  // retroceder en diagonal a la derecha, que patina más que los demás
  const seams = await measureSlide({ id: 'base', speeds: [MOVEMENT_CONFIG.walkSpeed], directions: [['60°', 60], ['75°', 75], ['-105°', -105], ['-120°', -120]] });
  for (const r of seams.rows) assert.ok(r.pct < (r.dir === '-120°' ? 28 : 18), `de pie a ${r.dir}: ${r.pct} %`);
});
