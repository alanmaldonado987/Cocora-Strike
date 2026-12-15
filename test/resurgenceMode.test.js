// Reglas puras del modo Resurgimiento (shared/resurgenceMode.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RESURGENCE_CONFIG,
  RESURGENCE_TEAM_SIZES,
  RESURGENCE_DURATIONS,
  RESPAWN_DELAY_MS,
  BOUNDS_WARN_M,
  sanitizeResurgenceConfig,
  resurgenceWinner,
  pickRespawnPoint
} from '../shared/resurgenceMode.js';

test('resurgenceMode: saneo', () => {
  assert.deepEqual(DEFAULT_RESURGENCE_CONFIG, {
    teamSize: 4,
    durationSec: 600,
    weapons: 'assault_rifle',
    fillBots: true,
    botDifficulty: 'normal',
    mapId: 'pueblo_atomico'
  });
  assert.deepEqual([...RESURGENCE_TEAM_SIZES], [2, 3, 4]);
  assert.deepEqual([...RESURGENCE_DURATIONS], [300, 600, 900]);
  assert.equal(RESPAWN_DELAY_MS, 5000);
  assert.equal(BOUNDS_WARN_M, 5);
  const c = sanitizeResurgenceConfig({ teamSize: 5, durationSec: 123, mapId: 'cocora', weapons: 'loot', fillBots: 'x', botDifficulty: '??' });
  assert.equal(c.teamSize, 4);
  assert.equal(c.durationSec, 600);
  assert.equal(c.mapId, 'pueblo_atomico', 'el modo solo se juega en escenarios');
  assert.equal(c.weapons, 'assault_rifle');
  assert.equal(c.fillBots, true);
  assert.equal(c.botDifficulty, 'normal');
  const d = sanitizeResurgenceConfig({ teamSize: 2, durationSec: 300, weapons: 'shotgun', fillBots: false, botDifficulty: 'hard' });
  assert.deepEqual(d, { teamSize: 2, durationSec: 300, weapons: 'shotgun', fillBots: false, botDifficulty: 'hard', mapId: 'pueblo_atomico' });
  assert.deepEqual(sanitizeResurgenceConfig(null), DEFAULT_RESURGENCE_CONFIG);
  assert.equal(sanitizeResurgenceConfig({ weapons: 'all' }).weapons, 'all');
  assert.equal(sanitizeResurgenceConfig({ weapons: 'fists' }).weapons, 'fists');
  assert.equal(sanitizeResurgenceConfig({ weapons: 'hmg_m2' }).weapons, 'assault_rifle', 'solo las armas de Equipos');
});

test('resurgenceMode: ganador', () => {
  assert.equal(resurgenceWinner({ A: 10, B: 8 }, { A: 9, B: 9 }), 'A');
  assert.equal(resurgenceWinner({ A: 3, B: 8 }, { A: 0, B: 9 }), 'B');
  assert.equal(resurgenceWinner({ A: 8, B: 8 }, { A: 5, B: 7 }), 'A');
  assert.equal(resurgenceWinner({ A: 8, B: 8 }, { A: 7, B: 5 }), 'B');
  assert.equal(resurgenceWinner({ A: 8, B: 8 }, { A: 6, B: 6 }), null);
  assert.equal(resurgenceWinner({ A: 0, B: 0 }, { A: 0, B: 0 }), null);
});

test('resurgenceMode: reaparición lejos del enemigo', () => {
  const pts = [
    { x: -70, z: 0, yaw: 0 },
    { x: 70, z: 0, yaw: 0 },
    { x: 0, z: 70, yaw: 0 },
    { x: 0, z: -70, yaw: 0 }
  ];
  // Un enemigo al este: el punto del oeste es el más lejano
  assert.deepEqual(pickRespawnPoint(pts, [{ x: 60, z: 0 }], []), pts[0]);
  // Si el enemigo ve todos menos el del norte (z = -70), se elige ese aunque esté más cerca
  const sees = (p) => p.z !== -70;
  assert.deepEqual(pickRespawnPoint(pts, [{ x: 60, z: 0 }], [], sees), pts[3]);
  // Si los ve todos, el más lejano igual
  assert.deepEqual(pickRespawnPoint(pts, [{ x: 60, z: 0 }], [], () => true), pts[0]);
  // Sin enemigos: el más cercano a un aliado
  assert.deepEqual(pickRespawnPoint(pts, [], [{ x: 5, z: 60 }]), pts[2]);
  // Sin enemigos ni aliados: alguno de la lista
  assert.ok(pts.includes(pickRespawnPoint(pts, [], [])));
});
