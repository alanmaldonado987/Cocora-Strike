// test/civilVehicles.test.js
// Pruebas integrales de los 8 vehículos civiles colombianos (Meshy) en el Gran Malecón del Río:
// - 4 carros (taxi_co, spark_gt, tesla_m3, suzuki_swift) + 4 motos (akt_nkd, suzuki_gixxer, suzuki_gsxr, bajaj_boxer).
// - GLB locales optimizados con pivote ground-center y presupuesto de triángulos 30+ FPS.
// - Partes articuladas: ruedas, dirección y puertas laterales abatibles (door_left, door_right).
// - Spawns en la Avenida del Río y parqueaderos del Malecón, conducción, daño por balas, humo < 30 % HP,
//   chispas de impacto, explosión con impulso al chasis y carcasa quemada inutilizable.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  VEHICLE_TYPES,
  CIVIL_VEHICLE_IDS,
  MALECON_VEHICLE_SPAWNS
} from '../shared/vehicles.js';
import { PLAYER_STATE, S2C } from '../shared/mapData.js';
import { createVehicleModel, VEHICLE_MODEL_IDS } from '../client/js/world/vehicleModels.js';
import { createVehicleView } from '../client/js/world/vehicles.js';
import { GameRoom } from '../server/gameRoom.js';
import { rayHitsVehicle } from '../server/room/vehicles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VEH_MODELS_DIR = path.join(ROOT, 'client', 'assets', 'models', 'vehicles');

function createMockIo() {
  const events = [];
  return {
    events,
    emit(ev, payload) {
      events.push({ ev, payload });
    },
    to() {
      return {
        emit(ev, payload) {
          events.push({ ev, payload });
        }
      };
    }
  };
}

function createMockSocket(id) {
  return { id, emit() {} };
}

test('Vehículos civiles: 8 modelos Meshy empaquetados localmente y presentes en catálogo', () => {
  assert.equal(CIVIL_VEHICLE_IDS.length, 8);
  for (const id of CIVIL_VEHICLE_IDS) {
    assert.ok(VEHICLE_TYPES[id], `Falta ${id} en VEHICLE_TYPES`);
    assert.ok(VEHICLE_MODEL_IDS.includes(id), `Falta ${id} en VEHICLE_MODEL_IDS`);
    assert.ok(MALECON_VEHICLE_SPAWNS.some((s) => s.type === id), `Falta spawn de ${id} en el Malecón`);
    const glbPath = path.join(VEH_MODELS_DIR, `${id}.glb`);
    assert.ok(fs.existsSync(glbPath), `Falta GLB empaquetado: ${glbPath}`);
    const kb = fs.statSync(glbPath).size / 1024;
    assert.ok(kb > 5 && kb < 500, `Peso fuera de presupuesto en ${id}.glb: ${kb.toFixed(1)} KB`);
  }
});

test('Vehículos civiles: ruedas, dirección y puertas laterales door_left/door_right con bisagra', () => {
  for (const id of CIVIL_VEHICLE_IDS) {
    const t = VEHICLE_TYPES[id];
    const m = createVehicleModel(id);
    const { parts } = m.userData;
    assert.equal(parts.wheels.length, t.wheels.length, `${id}: cantidad de ruedas`);
    assert.ok(parts.steerPivots.length >= 1, `${id}: pivote de dirección`);
    assert.ok(parts.grips.left && parts.grips.right, `${id}: puntos de agarre de manos`);
    if (t.category === 'car') {
      assert.ok(parts.doorLeft && parts.doorRight, `${id}: puertas laterales abatibles`);
      assert.ok(parts.steeringWheel, `${id}: volante articulado`);
    }
  }
});

test('Vehículos civiles: spawns en Gran Malecón, daño por balas, chispas, humo < 30 % y explosión con impulso', () => {
  const io = createMockIo();
  const room = new GameRoom(io);
  try {
    const sock = createMockSocket('driver_1');
    room.addHumanPlayer(sock, 'Costeño');
    room.startGame({ practice: true, mapId: 'malecon', timeOfDay: 'day' });

    assert.equal(room.vehicles.size, room.map.vehicleSpawns.length);

    // Probar raycast de bala + daño + explosión en el taxi amarillo
    const taxi = [...room.vehicles.values()].find((v) => v.type === 'taxi_co');
    assert.ok(taxi, 'Debe haber al menos un taxi_co en el Malecón');
    const maxHp = VEHICLE_TYPES.taxi_co.maxHp;
    assert.equal(taxi.hp, maxHp);

    // Disparo lateral al chasis
    const hit = rayHitsVehicle(
      taxi,
      { x: taxi.x + 4, y: taxi.y + 0.7, z: taxi.z },
      { x: -1, y: 0, z: 0 },
      10
    );
    assert.ok(hit, 'El rayo de bala debe impactar la hitbox del taxi');

    // Vista de cliente: verificar chispas al bajar HP, humo oscuro < 30 % HP y puerta abatible al subir
    const scene = new THREE.Scene();
    let sparks = 0;
    let smokes = 0;
    const view = createVehicleView(scene, {
      onHitSparks() { sparks++; },
      onEngineSmoke() { smokes++; }
    });

    view.applySnapshot([{ id: taxi.id, type: 'taxi_co', x: taxi.x, y: taxi.y, z: taxi.z, heading: taxi.heading, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, hp: maxHp, occupants: '', rotor: 0, flags: 8 }], 1000);
    // Bajar al 20% de vida + subir conductor (abre door_left)
    const lowHp = Math.round(maxHp * 0.2);
    view.applySnapshot([{ id: taxi.id, type: 'taxi_co', x: taxi.x, y: taxi.y, z: taxi.z, heading: taxi.heading, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, hp: lowHp, occupants: 'driver_1,,,', rotor: 0, flags: 9 }], 1050);
    assert.equal(sparks, 1, 'Debe emitir chispas al recibir impacto de bala');
    view.update(0.15, 1050);
    assert.ok(smokes >= 1, 'Debe emitir humo oscuro del motor al bajar del 30 % de HP');
    const entry = view.get(taxi.id);
    assert.ok(entry.root.userData.parts.doorLeft.rotation.y < -0.2, 'La puerta izquierda debe abrirse al subir');

    // Conducir en servidor y luego destruir a 0 HP
    const p = room.players.get('driver_1');
    p.state = PLAYER_STATE.GROUND;
    p.x = taxi.x + 1.2;
    p.y = taxi.y;
    p.z = taxi.z;
    assert.equal(room.handleVehicleEnter('driver_1', taxi.id), true, 'El jugador debe poder subir al taxi');
    assert.equal(p.state, PLAYER_STATE.VEHICLE);

    room.damageVehicle(taxi, maxHp * 3, null, 'bullet');
    assert.equal(taxi.hp, 0);
    assert.ok(taxi.destroyedAt > 0, 'El vehículo debe quedar marcado como destruido');
    assert.ok(taxi.vy > 4 && !taxi.onGround, 'La explosión debe aplicar impulso físico al chasis');
    assert.ok(
      io.events.some((e) => e.ev === S2C.VEHICLE_DESTROYED && e.payload.id === taxi.id),
      'Debe emitirse S2C.VEHICLE_DESTROYED'
    );

    // En cliente, marcar carcasa quemada/ennegrecida al recibir flag de destruido
    view.applySnapshot([{ id: taxi.id, type: 'taxi_co', x: taxi.x, y: taxi.y, z: taxi.z, heading: taxi.heading, pitch: taxi.pitch, roll: taxi.roll, vx: 0, vy: taxi.vy, vz: 0, speed: 0, steer: 0, hp: 0, occupants: '', rotor: 0, flags: 4 }], 1100);
    view.update(0.05, 1100);
    assert.equal(entry.burnt, true, 'El chasis debe cambiar a material quemado/ennegrecido');
  } finally {
    room.dispose?.();
    if (room.tickInterval) clearInterval(room.tickInterval);
  }
});
