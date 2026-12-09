// Primera persona: volver a subir al vehículo a media salida. La salida lleva el campo de visión de los brazos hacia el
// del arma; al volver pasa del que llevaba al de conducir a la vez que las manos suben (antes saltaba de golpe).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  stepDriveBlend,
  stepDriveExit,
  driveBlendAfterExit,
  driveReach,
  driveFovOnReturn
} from '../client/js/world/vehicleControls.js';

const DRIVE_FOV = 78;
const WEAPON_FOV = 62;
const DT = 1 / 60;

test('driveFovOnReturn: sin vuelta en curso, el de conducir; con ella, del que llevaba al de conducir según suben', () => {
  assert.equal(driveFovOnReturn(null, DRIVE_FOV, 0.3, 0.2), DRIVE_FOV);
  assert.equal(driveFovOnReturn(70, DRIVE_FOV, 0.5, 1), DRIVE_FOV, 'ya en los mandos');
  assert.equal(driveFovOnReturn(70, DRIVE_FOV, 0.2, 0.2), 70, 'al volver, el que llevaba');
  assert.equal(driveFovOnReturn(70, DRIVE_FOV, 1, 0.2), DRIVE_FOV, 'en los mandos, el de conducir');
  assert.equal(driveFovOnReturn(70, DRIVE_FOV, 0.6, 0.2), 74, 'a mitad del camino, a mitad');
});

test('volver a media salida: el campo de visión no salta y llega al de conducir cuando llegan las manos', () => {
  for (const exitFrames of [2, 6, 9, 11]) {
    // Salida (fpDrive.stepDriveExit): el campo de visión va del de conducir al del arma con driveReach(exit)
    let exit = 0;
    let fov = DRIVE_FOV;
    for (let i = 0; i < exitFrames; i++) {
      exit = stepDriveExit(exit, DT);
      fov = DRIVE_FOV + (WEAPON_FOV - DRIVE_FOV) * driveReach(exit);
    }
    assert.ok(fov < DRIVE_FOV, `a media salida (${exitFrames} fotogramas) ya bajó: ${fov.toFixed(1)}`);
    // Vuelta (fpDrive.solvePackDrive)
    let blend = driveBlendAfterExit(exit);
    const from = fov;
    const reach0 = driveReach(blend);
    let prev = fov;
    let maxJump = 0;
    for (let i = 0; i < 60; i++) {
      blend = stepDriveBlend(blend, DT, true);
      const f = driveFovOnReturn(from, DRIVE_FOV, driveReach(blend), reach0);
      maxJump = Math.max(maxJump, Math.abs(f - prev));
      assert.ok(f >= prev - 1e-9, 'sube sin volver atrás');
      prev = f;
    }
    assert.ok(maxJump < 1.5, `sin saltos (máx. ${maxJump.toFixed(2)}° por fotograma; antes ${(DRIVE_FOV - from).toFixed(1)}° de golpe)`);
    assert.ok(Math.abs(prev - DRIVE_FOV) < 1e-9, 'acaba en el de conducir');
  }
});

test('fpDrive: al volver guarda el campo de visión y la altura de las manos; endDrive lo olvida', () => {
  const src = fs.readFileSync(new URL('../client/js/player/fpDrive.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /if \(back !== null\) \{\n\s*this\._driveBlend = back;[\s\S]*?this\._driveFovFrom = this\.camera\.fov;\n\s*this\._driveReach0 = driveReach\(back\);/);
  assert.match(src, /const fov = driveFovOnReturn\(this\._driveFovFrom \?\? null, cam\.fov, reach, this\._driveReach0 \?\? 1\);/);
  assert.match(src, /endDrive\(fov\) \{[\s\S]*?this\._driveFovFrom = null;/);
});
