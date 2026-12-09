// test/vehicleControls.test.js
// Mandos de los vehículos (tarea 16): qué agarra cada asiento, cuánto se deslizan las manos en el volante a tope, el giro
// del puño del acelerador, las manetas, el cíclico y el colectivo, a partir de las teclas (conductor local) o del estado
// que llega en el snapshot (los demás), y la mezcla al subir.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  driveKindFor,
  wheelHandAngle,
  wheelHandAngles,
  WHEEL_HAND_LIMIT,
  WHEEL_HAND_FALL,
  hasDriver,
  WHEEL_TURN_RATIO,
  createControls,
  controlTargetsFromInput,
  controlTargetsFromState,
  stepControls,
  throttleTwist,
  THROTTLE_TWIST,
  leverPull,
  LEVER_PULL,
  cyclicTilt,
  CYCLIC_TILT,
  collectiveLift,
  COLLECTIVE_LIFT,
  handGrips,
  stepDriveBlend,
  stepDriveExit,
  driveBlendAfterExit,
  DRIVE_ENTER_S,
  DRIVE_EXIT_S,
  driveReach,
  driverEyeOffset
} from '../client/js/world/vehicleControls.js';
import { SEATED_EYE_HEIGHT, SEATED_FEET_BELOW_SEAT } from '../shared/vehicles.js';
import { PLAYER_INPUT_BUTTONS as B } from '../shared/config.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('agarre por asiento: el conductor de cada vehículo; los pasajeros llevan su arma (nada que agarrar)', () => {
  assert.equal(driveKindFor('hummer', 0), 'wheel');
  assert.equal(driveKindFor('moto', 0), 'bar');
  assert.equal(driveKindFor('bicycle', 0), 'bar');
  assert.equal(driveKindFor('helicopter', 0), 'heli');
  for (const [type, t] of Object.entries(VEHICLE_TYPES)) {
    for (let s = 1; s < t.seats.length; s++) assert.equal(driveKindFor(type, s), null, `${type} asiento ${s}`);
  }
  assert.equal(driveKindFor('tanque', 0), null);
  assert.equal(driveKindFor('hummer', -1), null);
});

test('volante: las manos siguen el aro y, pasado el límite, se deslizan (no cruzan los brazos)', () => {
  assert.equal(wheelHandAngle(0), 0);
  // En giros normales van pegadas al aro (menos de 3° de deslizamiento hasta 40°)
  assert.ok(Math.abs(wheelHandAngle(0.7) - 0.7) < 0.05);
  // A tope (las ruedas a steerMax, el volante tres veces más) las manos no pasan del límite
  const full = VEHICLE_TYPES.hummer.steerMax * WHEEL_TURN_RATIO;
  assert.ok(full > WHEEL_HAND_LIMIT, 'a tope el volante gira más de lo que siguen las manos');
  const h = wheelHandAngle(full);
  assert.ok(h < WHEEL_HAND_LIMIT && h > WHEEL_HAND_LIMIT * 0.8, `manos a ${h.toFixed(2)} rad`);
  // Simétrico y monótono
  assert.ok(near(wheelHandAngle(-full), -h));
  let prev = -Infinity;
  for (let a = -3; a <= 3; a += 0.1) {
    const v = wheelHandAngle(a);
    assert.ok(v > prev);
    prev = v;
  }
});

test('volante a tope: la mano que sube acompaña el aro hasta arriba; la que baja se queda cerca de las 3 / las 9', () => {
  const full = VEHICLE_TYPES.hummer.steerMax * WHEEL_TURN_RATIO;
  const o = { left: 0, right: 0 };
  // A la derecha (horario): la izquierda sube, la derecha baja (ángulo de cada mano, + = horario)
  wheelHandAngles(full, o);
  assert.ok(o.left > 0.8 && o.left < WHEEL_HAND_LIMIT, `izquierda sube a ${o.left.toFixed(2)}`);
  assert.ok(o.right > 0.3 && o.right < WHEEL_HAND_FALL, `derecha baja solo a ${o.right.toFixed(2)}`);
  // Simétrico a la izquierda
  const r = { left: 0, right: 0 };
  wheelHandAngles(-full, r);
  assert.ok(near(r.left, -o.right) && near(r.right, -o.left));
  // Giros pequeños: las dos pegadas al aro
  wheelHandAngles(0.3, o);
  assert.ok(near(o.left, 0.3) && near(o.right, 0.3));
  wheelHandAngles(0, o);
  assert.deepEqual(o, { left: 0, right: 0 });
});

test('conductor: hay alguien en el asiento 0 (ocupantes del snapshot)', () => {
  assert.equal(hasDriver('p1'), true);
  assert.equal(hasDriver('p1,,p3'), true);
  assert.equal(hasDriver(',p2'), false);
  assert.equal(hasDriver(''), false);
  assert.equal(hasDriver(undefined), false);
});

test('los demás sin conductor: los mandos quietos aunque el vehículo se mueva (rueda cuesta abajo, cae sin piloto)', () => {
  const o = {};
  controlTargetsFromState('moto', { speed: 10, occupants: ',p2' }, 9, 0.1, o);
  assert.equal(o.throttle, 0);
  const f = VEHICLE_TYPES.helicopter.flight;
  controlTargetsFromState('helicopter', { speed: 10, pitch: -f.maxTilt, roll: 0, vy: -10, occupants: '' }, 10, 0.1, o);
  assert.deepEqual([o.cyclicX, o.collective], [0, 0]);
  // Con conductor (o sin el campo, como en las pruebas de antes) sí
  controlTargetsFromState('moto', { speed: 10, occupants: 'p1' }, 9, 0.1, o);
  assert.ok(o.throttle > 0);
});

test('teclas del conductor: acelerar, frenar (tecla contraria o freno de mano) y marcha atrás', () => {
  const o = {};
  controlTargetsFromInput('moto', { moveX: 0, moveZ: 1, buttons: 0 }, 5, o);
  assert.equal(o.throttle, 1);
  assert.equal(o.brake, 0);
  controlTargetsFromInput('moto', { moveX: 0, moveZ: -1, buttons: 0 }, 5, o);
  assert.equal(o.throttle, 0);
  assert.equal(o.brake, 1, 'S yendo hacia delante es freno');
  controlTargetsFromInput('moto', { moveX: 0, moveZ: -1, buttons: 0 }, 0, o);
  assert.equal(o.brake, 0, 'parado, S es marcha atrás (gas)');
  assert.ok(o.throttle > 0);
  controlTargetsFromInput('bicycle', { moveX: 0, moveZ: 0, buttons: B.JUMP }, 3, o);
  assert.equal(o.brake, 1, 'freno de mano');
  controlTargetsFromInput('hummer', { moveX: 1, moveZ: 0, buttons: 0 }, 3, o);
  assert.equal(o.throttle, 0);
  assert.equal(o.cyclicX, 0);
});

test('teclas del piloto: cíclico con W/S y A/D, colectivo con Espacio y C, pedales con A/D', () => {
  const o = {};
  controlTargetsFromInput('helicopter', { moveX: 1, moveZ: 1, buttons: B.JUMP }, 0, o);
  assert.deepEqual([o.cyclicX, o.cyclicZ, o.collective, o.pedal], [1, 1, 1, 1]);
  controlTargetsFromInput('helicopter', { moveX: -1, moveZ: -1, buttons: B.CROUCH }, 0, o);
  assert.deepEqual([o.cyclicX, o.cyclicZ, o.collective, o.pedal], [-1, -1, -1, -1]);
  controlTargetsFromInput('helicopter', { moveX: 0, moveZ: 0, buttons: B.JUMP | B.CROUCH }, 0, o);
  assert.equal(o.collective, 0);
  assert.equal(o.throttle, 0);
});

test('los demás (sin teclas): del estado del snapshot', () => {
  const o = {};
  const t = VEHICLE_TYPES.moto;
  // Gana velocidad: acelerador; la pierde de golpe: freno
  controlTargetsFromState('moto', { speed: 10, pitch: 0, roll: 0, vy: 0 }, 10 - t.accel * 0.1, 0.1, o);
  assert.ok(o.throttle > 0.9 && o.brake === 0, `gas ${o.throttle}`);
  controlTargetsFromState('moto', { speed: 10, pitch: 0, roll: 0, vy: 0 }, 10 + t.brake * 0.1, 0.1, o);
  assert.ok(o.brake > 0.9 && o.throttle === 0, `freno ${o.brake}`);
  controlTargetsFromState('moto', { speed: 10, pitch: 0, roll: 0, vy: 0 }, 10, 0.1, o);
  assert.equal(o.throttle, 0);
  assert.equal(o.brake, 0);
  // Primer fotograma (sin velocidad previa) o sin tiempo: nada
  controlTargetsFromState('moto', { speed: 10 }, NaN, 0.1, o);
  assert.equal(o.throttle, 0);
  controlTargetsFromState('moto', { speed: 10 }, 0, 0, o);
  assert.equal(o.throttle, 0);
  // Helicóptero: morro abajo = cíclico adelante; alabeo a la derecha (lado izquierdo arriba) = cíclico a la derecha;
  // subiendo = colectivo arriba
  const f = VEHICLE_TYPES.helicopter.flight;
  controlTargetsFromState('helicopter', { speed: 20, pitch: -f.maxTilt, roll: f.maxRoll * 0.5, vy: f.climb }, 20, 0.05, o);
  assert.ok(near(o.cyclicX, 1) && near(o.cyclicZ, 0.5) && near(o.collective, 1), JSON.stringify(o));
  controlTargetsFromState('helicopter', { speed: 20, pitch: f.maxTilt * 2, roll: 0, vy: -f.descend * 3 }, 20, 0.05, o);
  assert.ok(near(o.cyclicX, -1) && near(o.collective, -1), 'acotados a ±1');
});

test('suavizado: se acerca sin pasarse y sin crear objetos', () => {
  const c = createControls();
  const tgt = { throttle: 1, brake: 0, cyclicX: -1, cyclicZ: 0.5, collective: 1, pedal: -1 };
  stepControls(c, tgt, 1 / 60);
  assert.ok(c.throttle > 0 && c.throttle < 1);
  assert.ok(c.cyclicX < 0 && c.cyclicX > -1);
  for (let i = 0; i < 200; i++) stepControls(c, tgt, 1 / 60);
  for (const k of Object.keys(tgt)) assert.ok(near(c[k], tgt[k], 1e-3), k);
  const before = { ...c };
  stepControls(c, tgt, 0);
  assert.deepEqual(c, before, 'dt 0 no cambia nada');
});

test('piezas: puño del acelerador, manetas, cíclico y colectivo proporcionales al mando', () => {
  assert.equal(throttleTwist(0), 0);
  assert.ok(near(throttleTwist(1), THROTTLE_TWIST));
  assert.ok(near(throttleTwist(0.5), THROTTLE_TWIST * 0.5));
  assert.equal(throttleTwist(-1), 0, 'el puño no gira al revés');
  assert.ok(THROTTLE_TWIST > 0.3 && THROTTLE_TWIST < 1.2, 'un cuarto de vuelta, más o menos');
  assert.equal(leverPull(0), 0);
  assert.ok(near(leverPull(1), LEVER_PULL));
  assert.equal(leverPull(2), LEVER_PULL);
  const out = { x: 0, z: 0 };
  cyclicTilt(1, -0.5, out);
  assert.ok(near(out.x, CYCLIC_TILT) && near(out.z, -0.5 * CYCLIC_TILT));
  assert.ok(near(collectiveLift(1), COLLECTIVE_LIFT));
  assert.ok(near(collectiveLift(-1), -COLLECTIVE_LIFT * 0.4), 'abajo apenas baja (va casi al tope)');
});

test('dedos: puños cerrados; en la moto la derecha a la maneta al frenar; en la bici las dos', () => {
  const c = createControls();
  const g = { right: '', left: '' };
  assert.deepEqual(handGrips('wheel', c, g), { right: 'grip', left: 'grip' });
  c.brake = 0.8;
  assert.deepEqual(handGrips('bar', c, g, 'moto'), { right: 'lever', left: 'grip' });
  assert.deepEqual(handGrips('bar', c, g, 'bicycle'), { right: 'lever', left: 'lever' });
  assert.deepEqual(handGrips('wheel', c, g), { right: 'grip', left: 'grip' });
  assert.deepEqual(handGrips('heli', c, g), { right: 'grip', left: 'grip' });
  c.brake = 0.1;
  assert.deepEqual(handGrips('bar', c, g, 'bicycle'), { right: 'grip', left: 'grip' });
});

test('bajar: las manos salen de la vista en DRIVE_EXIT_S (150-250 ms), sin saltos', () => {
  assert.ok(DRIVE_EXIT_S >= 0.15 && DRIVE_EXIT_S <= 0.25);
  let e = stepDriveExit(-1, 0);
  assert.equal(e, 0, 'empieza en 0 (sin salida: -1)');
  e = stepDriveExit(e, DRIVE_EXIT_S / 2);
  assert.ok(near(e, 0.5));
  let prev = driveReach(e);
  for (let i = 0; i < 30; i++) {
    e = stepDriveExit(e, 1 / 60);
    assert.ok(driveReach(e) - prev < 0.15, 'avanza poco a poco');
    prev = driveReach(e);
  }
  assert.equal(e, 1);
});

test('subir: las manos suben a los mandos en DRIVE_ENTER_S; al bajar la mezcla vuelve a 0', () => {
  let b = 0;
  b = stepDriveBlend(b, DRIVE_ENTER_S / 2, true);
  assert.ok(near(b, 0.5));
  b = stepDriveBlend(b, 1, true);
  assert.equal(b, 1);
  assert.equal(stepDriveBlend(b, 1 / 60, false), 0);
  assert.equal(driveReach(0), 0);
  assert.equal(driveReach(1), 1);
  assert.ok(driveReach(0.25) < 0.25 && driveReach(0.75) > 0.75, 'sale y llega suave');
});

test('ojos del conductor de moto y bici: inclinado sobre el manubrio, que asoma abajo de la vista (78°, mirando al frente)', () => {
  const out = { back: 0, down: 0 };
  for (const type of ['hummer', 'helicopter']) {
    driverEyeOffset(driveKindFor(type, 0), out);
    assert.deepEqual(out, { back: 0, down: 0 }, `${type}: sin cambios`);
  }
  driverEyeOffset(null, out);
  assert.deepEqual(out, { back: 0, down: 0 }, 'pasajeros: sin cambios');
  // Puños medidos en vehicleModels.js (moto: y 1.13, z 0.72 − 0.22; bici: y 1.04, z 0.38 − 0.07)
  const bars = { moto: { y: 1.13, z: 0.5 }, bicycle: { y: 1.04, z: 0.31 } };
  for (const [type, bar] of Object.entries(bars)) {
    const seat = VEHICLE_TYPES[type].seats[0];
    driverEyeOffset(driveKindFor(type, 0), out);
    assert.ok(out.back > 0 && out.back <= 0.2 && out.down >= 0 && out.down <= 0.15, `${type}: desplazamiento pequeño`);
    const eyeY = seat.y - SEATED_FEET_BELOW_SEAT + SEATED_EYE_HEIGHT - out.down;
    const below = Math.atan2(eyeY - bar.y, bar.z - (seat.z - out.back));
    // Cámara del juego con su cabeceo de marcha (−0.12) y medio campo vertical de 39°: el manubrio dentro con margen
    assert.ok(below - 0.12 < (39 * Math.PI) / 180 - 0.05, `${type}: manubrio a ${((below * 180) / Math.PI).toFixed(1)}° bajo el horizonte`);
  }
});

test('tercera persona: el soldado tiene la mano de la maneta (puño con el índice suelto) para frenar', async () => {
  const { GRIP_POSES } = await import('../client/js/player/handGrip.js');
  const { lever, fist } = GRIP_POSES;
  assert.ok(lever, 'pose lever');
  assert.deepEqual([lever.f1, lever.f2, lever.thumb], [fist.f1, fist.f2, fist.thumb], 'el resto del puño, cerrado');
  assert.ok(lever.index < 0.5, 'índice (y su par) estirado hacia la maneta');
});

test('volver a subir a media salida: las manos suben desde donde iban (sin saltar a los mandos)', () => {
  assert.equal(driveBlendAfterExit(-1), null, 'sin salida en curso, nada');
  for (const e of [0, 0.2, 0.5, 0.8, 1]) {
    const b = driveBlendAfterExit(e);
    // Altura de las manos: al bajar, 1 − driveReach(e) del camino a los mandos; al subir, driveReach(b)
    assert.ok(Math.abs(driveReach(b) - (1 - driveReach(e))) < 1e-12, `e=${e}`);
  }
  // Y de ahí sube como siempre, sin saltos
  let b = driveBlendAfterExit(0.6);
  let prev = driveReach(b);
  for (let i = 0; i < 30; i++) {
    b = stepDriveBlend(b, 1 / 60, true);
    assert.ok(driveReach(b) - prev < 0.15);
    prev = driveReach(b);
  }
});
