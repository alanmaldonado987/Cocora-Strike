// test/salaRust.test.js
// La sala de Rust (rust/cocora-sala) repite partidas de Resurgimiento grabadas en Node y llega al mismo resumen en cada
// tick, con los mismos avisos a los clientes. Necesita `cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml`; sin el binario, se salta.

import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPLOSIVES, GAME_PHASE } from '../shared/config.js';
import { SCENARIO_MAP_IDS } from '../shared/maps.js';
import { S2C } from '../shared/protocol.js';
import { duelo, escopetazo, estallidos, paseo, quietos, relevo, saqueo, vestibulo } from './helpers/resurgenceScripts.mjs';
import { igualEnRust, skip } from './helpers/salaRust.mjs';

for (const mapId of SCENARIO_MAP_IDS) {
  for (const weapons of ['assault_rifle', 'all', 'sniper']) {
    test(`quietos (${mapId}, ${weapons}): la partida empieza igual`, { skip }, () => igualEnRust({ mapId, ticks: 40, script: quietos({ weapons }) }));
  }

  test(`vestíbulo (${mapId}): lo que se elige en la sala, anfitrión sin red, bailes y gente que entra a mitad`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 620, script: vestibulo(seen) });
    for (const ev of [S2C.LOBBY_JOINED, S2C.LOBBY_CHAT_HISTORY, S2C.JOINED_MIDGAME, S2C.RESUMED, S2C.GAME_STARTED, S2C.SELF_STATE]) assert.ok(avisos[ev] > 0, `no hubo «${ev}»`);
    assert.ok(avisos['fotograma clave a uno solo'] >= 3, 'nadie pidió un fotograma clave');
    assert.ok(seen.danced, 'el baile de quien salió no se acabó');
    assert.equal(seen.phase, GAME_PHASE.LOBBY);
  });

  test(`relevo (${mapId}): ticks seguidos tras un atasco, con una sola instantánea`, { skip }, async () => {
    const seen = {};
    await igualEnRust({ mapId, ticks: 240, burst: 3, script: relevo(seen) });
    assert.ok(seen.picked, 'h1 no recogió el subfusil dentro de la tanda');
  });

  test(`paseo (${mapId}): posturas, saltos, caídas, empujones y red mala`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 1200, script: paseo(seen) });
    for (const k of ['isProne', 'isSliding', 'isCrouching', 'cover', 'air', 'emote', 'stepBank']) assert.ok(seen[k], `nadie hizo «${k}»`);
    assert.ok(avisos[S2C.PLAYER_SLID] > 0, 'nadie se deslizó');
    if (mapId !== 'carguero') return;
    assert.ok(seen.isVaulting, 'nadie trepó');
    assert.ok(avisos[S2C.PLAYER_DAMAGED] > 0, 'nadie se golpeó al caer');
    assert.ok(avisos[S2C.PLAYER_JUMPED] > 0, 'nadie abrió el paracaídas');
  });

  for (const weapons of ['all', 'assault_rifle']) {
    test(`saqueo (${mapId}, ${weapons}): regalos, botín, armas soltadas, puertas, vidrios y curas`, { skip }, async () => {
      const seen = {};
      const avisos = await igualEnRust({ mapId, ticks: 1600, script: saqueo(seen, 12, weapons) });
      const hubo = [S2C.GIFT_OPENED, S2C.LOOT_PICKED, S2C.WEAPON_DROPPED, S2C.PING, S2C.PLAYER_ELIMINATED];
      if (mapId === 'carguero') hubo.push(S2C.DOOR_STATE_CHANGED, S2C.WINDOW_BROKEN, S2C.HEAL_STARTED, S2C.PLAYER_HEALED, S2C.HEAL_CANCELLED);
      for (const ev of hubo) assert.ok(avisos[ev] > 0, `ningún «${ev}»`);
      assert.ok(seen.emptyHands, 'nadie se quedó con las manos vacías');
    });
  }

  test(`duelo (${mapId}): balas, daño, muertes y reapariciones`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 2400, script: duelo(seen, 23) });
    assert.equal(seen.guns.size, 17, `armas que dispararon: ${[...seen.guns].join(' ')}`);
    assert.deepEqual([...seen.reloads].sort(), ['empty', 'legacy', 'revolver', 'shells', 'tactical'], 'faltó un tipo de recarga');
    for (const z of ['head', 'chest', 'stomach', 'arm', 'leg']) assert.ok(avisos[`zona: ${z}`] > 0, `nadie recibió en «${z}»`);
    for (const ev of ['daño: fists', 'escudo', S2C.RESURGENCE_RESPAWN, S2C.CRATE_TAKEN, S2C.BULLET_IMPACT]) assert.ok(avisos[ev] > 0, `no hubo «${ev}»`);
  });

  test(`escopetazo (${mapId}): un tiro que les da a dos personas`, { skip }, async () => {
    const seen = {};
    await igualEnRust({ mapId, ticks: 1200, script: escopetazo(seen) });
    assert.ok(seen.both, 'ningún tiro les dio a las dos');
  });

  test(`estallidos (${mapId}): lanzables, cohetes, Javelin, Claymore, C4 y contenedores que caen`, { skip }, async () => {
    const seen = {};
    const avisos = await igualEnRust({ mapId, ticks: 2400, script: estallidos(seen, 41) });
    const hubo = Object.keys(EXPLOSIVES).filter((t) => !t.startsWith('uav_')).map((t) => `${t}: ${EXPLOSIVES[t].kind}`);
    hubo.push('rocket: dud', 'daño: explosion', 'daño: fire', S2C.AREA_EFFECT, S2C.STUNNED, S2C.PLAYER_BURNING, S2C.EXPLOSIVE_DETONATOR);
    if (mapId === 'carguero') hubo.push(S2C.CONTAINERS_DESTROYED, S2C.DOOR_STATE_CHANGED, S2C.WINDOW_BROKEN, 'aplastada');
    for (const ev of hubo) assert.ok(avisos[ev] > 0, `no hubo «${ev}»`);
    if (mapId === 'carguero') assert.ok(seen.resync, 'h1 no cayó callada con la pila');
  });
}
