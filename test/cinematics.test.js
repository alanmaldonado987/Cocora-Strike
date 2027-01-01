// test/cinematics.test.js
// Pruebas de la lógica pura de cinemáticas: curvas de cámara y condiciones de `planeIntroCinematic.js`, resolución de
// ganadores y guion de `victoryCinematic.js`, catálogo de video de `mapLoading.js`, ajuste `cinematics` de
// `settings.js` y comando `cinematica` de `consoleCommands.js`.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER_STATE } from '../shared/config.js';
import {
  PLANE_INTRO_DURATION_S,
  PLANE_INTRO_MAX_ELAPSED_S,
  samplePlaneIntroPose,
  canStartPlaneIntro
} from '../client/js/player/planeIntroCinematic.js';
import {
  VICTORY_DURATION_S,
  VICTORY_SUMMARY_AT_S,
  VICTORY_MAX_WINNERS,
  resolveWinners,
  canStartVictoryCinematic,
  sampleVictoryState
} from '../client/js/player/victoryCinematic.js';
import { LOADING_VIDEOS, loadingVideoSrc } from '../client/js/ui/mapLoading.js';
import { sanitizeSettings } from '../client/js/core/settings.js';
import { createConsoleCommands, runCommandLine } from '../client/js/ui/consoleCommands.js';

describe('Cinemática de intro del avión', () => {
  for (const type of ['ac130', 'ch47']) {
    test(`${type}: recorre exterior, rampa y empalma exactamente con el ancla de cabina`, () => {
      const anchor = { x: 0.1, y: 0.52, z: 1.9 };
      const p0 = samplePlaneIntroPose(type, 0, anchor, {});
      const pMid = samplePlaneIntroPose(type, 2.4, anchor, {});
      const pEnd = samplePlaneIntroPose(type, PLANE_INTRO_DURATION_S, anchor, {});

      assert.equal(p0.view, 'open');
      assert.equal(p0.done, false);
      assert.equal(p0.progress, 0);
      assert.equal(pMid.view, 'cabin');
      assert.equal(pMid.done, false);
      assert.equal(pEnd.view, 'cabin');
      assert.equal(pEnd.done, true);
      assert.equal(pEnd.progress, 1);
      assert.ok(Math.abs(pEnd.posX - anchor.x) < 1e-6);
      assert.ok(Math.abs(pEnd.posY - anchor.y) < 1e-6);
      assert.ok(Math.abs(pEnd.posZ - anchor.z) < 1e-6);
      assert.equal(pEnd.fov, 76);
      assert.ok(p0.fov < pMid.fov && pMid.fov < pEnd.fov);
    });
  }

  test('canStartPlaneIntro respeta ajuste, práctica, reconexión tardía y forzado', () => {
    const plane = { active: true, elapsed: 0.3 };
    const aliveInPlane = { alive: true, state: PLAYER_STATE.PLANE };
    assert.equal(canStartPlaneIntro({ enabled: true, planeState: plane, localPlayer: aliveInPlane }), true);
    assert.equal(canStartPlaneIntro({ enabled: false, planeState: plane, localPlayer: aliveInPlane }), false);
    assert.equal(canStartPlaneIntro({ enabled: true, planeState: plane, localPlayer: aliveInPlane, practiceMatch: true }), false);
    assert.equal(canStartPlaneIntro({ enabled: true, planeState: { active: true, elapsed: PLANE_INTRO_MAX_ELAPSED_S }, localPlayer: aliveInPlane }), false);
    assert.equal(canStartPlaneIntro({ enabled: true, planeState: plane, localPlayer: { alive: true, state: PLAYER_STATE.GROUND } }), false);
    assert.equal(canStartPlaneIntro({ enabled: false, planeState: { active: true, elapsed: 15 }, localPlayer: aliveInPlane, practiceMatch: true, force: true }), true);
  });
});

describe('Cinemática de extracción de ganadores', () => {
  test('resolveWinners elige al ganador en Battle Royale y toma su apariencia del roster', () => {
    const roster = new Map([
      ['p1', { name: 'Dairo', character: 'comando', weapon: 'ak47', weaponSkins: { ak47: 'oro' }, colorIdx: 2 }]
    ]);
    const data = {
      winnerId: 'p1',
      ranking: [
        { id: 'p1', name: 'Dairo', kills: 7, placement: 1 },
        { id: 'p2', name: 'Bot', kills: 2, placement: 2 }
      ]
    };
    const winners = resolveWinners(data, roster);
    assert.equal(winners.length, 1);
    assert.deepEqual(winners[0], {
      id: 'p1',
      name: 'Dairo',
      kills: 7,
      character: 'comando',
      weapon: 'ak47',
      weaponSkins: { ak47: 'oro' },
      colorIdx: 2
    });
  });

  test('resolveWinners toma hasta 4 ganadores ordenados por bajas en Equipos y ninguno en empate o derrota Zombie', () => {
    const teamData = {
      teams: { kind: 'resurgence', winner: 'A' },
      ranking: [
        { id: 'a1', name: 'Uno', team: 'A', kills: 3 },
        { id: 'a2', name: 'Dos', team: 'A', kills: 9 },
        { id: 'a3', name: 'Tres', team: 'A', kills: 5 },
        { id: 'a4', name: 'Cuatro', team: 'A', kills: 1 },
        { id: 'a5', name: 'Cinco', team: 'A', kills: 8 },
        { id: 'b1', name: 'Rival', team: 'B', kills: 12 }
      ]
    };
    const teamWinners = resolveWinners(teamData, new Map());
    assert.equal(teamWinners.length, VICTORY_MAX_WINNERS);
    assert.deepEqual(teamWinners.map((w) => w.id), ['a2', 'a5', 'a3', 'a1']);

    assert.deepEqual(resolveWinners({ teams: { kind: 'teams', winner: null }, ranking: teamData.ranking }, new Map()), []);
    assert.deepEqual(resolveWinners({ zombies: { round: 6, won: false }, winnerId: 'a1', ranking: [] }, new Map()), []);
  });

  test('sampleVictoryState recorre llegada, apertura y cierre de rampa, resumen y despegue', () => {
    const s0 = sampleVictoryState(0, 0, {});
    const sHover = sampleVictoryState(4.0, 0, {});
    const sClose = sampleVictoryState(7.8, 0, {});
    const sSummary = sampleVictoryState(VICTORY_SUMMARY_AT_S, 0, {});
    const sEnd = sampleVictoryState(VICTORY_DURATION_S, 0, {});
    const sHigh = sampleVictoryState(4.0, 1.5, {});

    assert.ok(s0.heliY > sHover.heliY + 15, 'el Chinook empieza alto');
    assert.equal(s0.doorsOpen, false);
    assert.equal(sHover.doorsOpen, true);
    assert.ok(sHover.dustAmount > 0.5);
    assert.equal(sClose.doorsOpen, false);
    assert.equal(sClose.showSummary, false);
    assert.equal(sSummary.showSummary, true);
    assert.equal(sEnd.done, true);
    assert.ok(sEnd.heliY > sHover.heliY + 20, 'el Chinook asciende al despegar');
    assert.ok(Math.abs((sHigh.heliY - sHover.heliY) - 1.5) < 1e-6, 'respeta hoverClearance');
  });

  test('canStartVictoryCinematic respeta ajuste, abandono, práctica y ganadores vacíos', () => {
    const w = [{ id: 'p1', name: 'Dairo' }];
    assert.equal(canStartVictoryCinematic({ enabled: true, data: {}, winners: w }), true);
    assert.equal(canStartVictoryCinematic({ enabled: false, data: {}, winners: w }), false);
    assert.equal(canStartVictoryCinematic({ enabled: true, data: {}, winners: w, leftMatch: true }), false);
    assert.equal(canStartVictoryCinematic({ enabled: true, data: {}, winners: w, practiceMatch: true }), false);
    assert.equal(canStartVictoryCinematic({ enabled: true, data: {}, winners: [] }), false);
    assert.equal(canStartVictoryCinematic({ enabled: false, data: null, winners: w, force: true }), true);
  });
});

describe('Video en carga, ajustes y consola', () => {
  test('loadingVideoSrc elige el clip según tema y si el mapa usa avión', () => {
    assert.equal(loadingVideoSrc('cocora', null, true), LOADING_VIDEOS.plane);
    assert.equal(loadingVideoSrc('cocora', 'zombies', false), LOADING_VIDEOS.zombies);
    assert.equal(loadingVideoSrc('pueblo_atomico', null, false), null);
  });

  test('settings conserva cinematics activo por defecto y permite apagarlo', () => {
    assert.equal(sanitizeSettings(null).cinematics, true);
    assert.equal(sanitizeSettings({ cinematics: false }).cinematics, false);
    assert.equal(sanitizeSettings({ cinematics: true }).cinematics, true);
  });

  test('consola: comando cinematica acepta intro, extraccion y parar', () => {
    const calls = [];
    const cmds = createConsoleCommands({
      triggerCinematic: (mode) => {
        calls.push(mode);
        return { ok: true, message: `ok:${mode}` };
      }
    });
    const out = [];
    runCommandLine('cinematica intro', cmds, (t, k) => out.push([t, k]));
    runCommandLine('cin extraccion', cmds, (t, k) => out.push([t, k]));
    runCommandLine('cinematica stop', cmds, (t, k) => out.push([t, k]));
    runCommandLine('cinematica otra', cmds, (t, k) => out.push([t, k]));

    assert.deepEqual(calls, ['intro', 'extraccion', 'parar']);
    assert.equal(out[0][1], 'ok');
    assert.equal(out[3][1], 'error');
  });
});
