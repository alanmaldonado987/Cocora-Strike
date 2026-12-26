import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TEAM_CONFIG,
  sanitizeTeamConfig,
  isAlly,
  timeoutRoundWinner,
  assignMissingTeams,
  teamStormPhases,
  advanceTeamStorm,
  ZONE_SIZES
} from '../shared/teamMode.js';
import { STORM_STATE } from '../shared/config.js';

test('teamMode: la configuración se valida y los tamaños fijos mandan', () => {
  const c = sanitizeTeamConfig({ preset: '2v2', teamSize: 7, roundsToWin: 99, weapons: 'nada', friendlyFire: 'sí' });
  assert.equal(c.teamSize, 2);
  assert.equal(c.roundsToWin, DEFAULT_TEAM_CONFIG.roundsToWin);
  assert.equal(c.weapons, DEFAULT_TEAM_CONFIG.weapons);
  assert.equal(c.friendlyFire, DEFAULT_TEAM_CONFIG.friendlyFire);
  assert.equal(c.planeDrop, true, 'saltar del avión viene marcado por defecto');
  const custom = sanitizeTeamConfig({ preset: 'custom', teamSize: 6, weapons: 'sniper', roundTimeSec: 0, planeDrop: false });
  assert.equal(custom.teamSize, 6);
  assert.equal(custom.weapons, 'sniper');
  assert.equal(custom.roundTimeSec, 0);
  assert.equal(custom.planeDrop, false);
  assert.equal(sanitizeTeamConfig({ preset: 'custom', teamSize: 50 }).teamSize, 8);
});

test('teamMode: aliados, reparto de bandos y ganador por tiempo', () => {
  assert.ok(isAlly({ id: '1', team: 'A' }, { id: '2', team: 'A' }));
  assert.ok(!isAlly({ id: '1', team: 'A' }, { id: '1', team: 'A' }));
  assert.ok(!isAlly({ id: '1', team: null }, { id: '2', team: null }), 'en Battle Royale nadie es aliado');
  const ps = [{ team: 'A' }, { team: null }, { team: null }, { team: null }];
  assignMissingTeams(ps);
  assert.deepEqual(ps.map((p) => p.team), ['A', 'B', 'A', 'B']);
  assert.equal(timeoutRoundWinner([{ team: 'A', alive: true, hp: 10 }, { team: 'B', alive: true, hp: 90 }]), 'B');
  assert.equal(timeoutRoundWinner([{ team: 'A', alive: true, hp: 50 }, { team: 'A', alive: true, hp: 5 }, { team: 'B', alive: true, hp: 100 }]), 'A');
  assert.equal(timeoutRoundWinner([{ team: 'A', alive: true, hp: 50 }, { team: 'B', alive: true, hp: 50 }]), null);
});

test('teamMode: la zona se cierra por pasos hasta el radio final y 0 la deja fija', () => {
  const cfg = { stormDelaySec: 30, stormCloseSec: 120, stormFinalRadius: 8 };
  const zone = ZONE_SIZES.small;
  const phases = teamStormPhases(cfg, zone);
  assert.equal(phases.length, 3);
  assert.equal(phases[0].waitSec, 30, 'la primera espera es el retraso configurado');
  assert.equal(phases.at(-1).targetRadius, 8);
  for (let i = 1; i < phases.length; i++) assert.ok(phases[i].targetRadius < phases[i - 1].targetRadius);
  const closingTime = phases.reduce((n, ph, i) => n + ph.shrinkSec + (i ? ph.waitSec : 0), 0);
  assert.ok(Math.abs(closingTime - 120) < 1e-6, 'encoger + pausas = tiempo de cierre');
  assert.deepEqual(teamStormPhases({ ...cfg, stormCloseSec: 0 }, zone), [], 'sin cierre: zona fija');

  const storm = { state: STORM_STATE.WAITING, phaseIndex: 0, timer: phases[0].waitSec, radius: zone.radius, targetRadius: zone.radius, dps: 0 };
  for (let t = 0; t < 200; t += 0.5) advanceTeamStorm(storm, phases, 0.5, STORM_STATE);
  assert.equal(storm.state, STORM_STATE.CLOSED);
  assert.equal(storm.radius, 8);
  assert.ok(storm.dps > phases.at(-1).dps, 'cerrada, la tormenta pega más');
});
