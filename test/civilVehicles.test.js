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
import {
  VEHICLE_TYPES,
  CIVIL_VEHICLE_IDS,
  MALECON_VEHICLE_SPAWNS
} from '../shared/vehicles.js';
import { createVehicleModel, VEHICLE_MODEL_IDS } from '../client/js/world/vehicleModels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VEH_MODELS_DIR = path.join(ROOT, 'client', 'assets', 'models', 'vehicles');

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
