// Selección de clip del avatar de soldado (sustituye al avatar de piezas) según estado y modo de movimiento
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickSoldierClip, SOLDIER_CLIPS } from '../client/js/player/soldierClips.js';
import { PLAYER_STATE, MOVE_MODE } from '../shared/config.js';

const pick = (state, mode, opts) => ({ ...pickSoldierClip({}, state, mode, opts) });

test('soldado: locomoción en suelo con ritmo según la velocidad', () => {
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.IDLE).clip, SOLDIER_CLIPS.idle);
  const walk = pick(PLAYER_STATE.GROUND, MOVE_MODE.WALK, { horizSpeed: 3.2 });
  assert.equal(walk.clip, SOLDIER_CLIPS.walk);
  assert.ok(walk.timeScale > 1 && walk.timeScale <= 1.6);
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.SPRINT, { horizSpeed: 6 }).clip, SOLDIER_CLIPS.run);
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.CROUCH_WALK, { horizSpeed: 1 }).clip, SOLDIER_CLIPS.crouch);
  const crouchIdle = pick(PLAYER_STATE.GROUND, MOVE_MODE.CROUCH_IDLE);
  assert.equal(crouchIdle.timeScale, 0);
  assert.ok(crouchIdle.holdAt >= 0, 'agachado quieto = pose congelada');
});

test('soldado: deslizar, saltar, nadar, morir y fases del avión', () => {
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.SLIDE, { isSliding: true }).clip, SOLDIER_CLIPS.slide);
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.JUMP).clip, SOLDIER_CLIPS.jump);
  assert.equal(pick(PLAYER_STATE.SWIMMING, MOVE_MODE.SWIM).clip, SOLDIER_CLIPS.swim);
  const dead = pick(PLAYER_STATE.DEAD, MOVE_MODE.IDLE);
  assert.equal(dead.clip, SOLDIER_CLIPS.dead);
  assert.equal(dead.loop, false);
  assert.equal(pick(PLAYER_STATE.PLANE, MOVE_MODE.SEATED).sit, true, 'sentado en la bodega');
  assert.equal(pick(PLAYER_STATE.PLANE, MOVE_MODE.STAND).sit, false);
  assert.equal(pick(PLAYER_STATE.PLANE, MOVE_MODE.WALK_CABIN).clip, SOLDIER_CLIPS.walk);
  const ramp = pick(PLAYER_STATE.PLANE, MOVE_MODE.RAMP_JUMP);
  assert.equal(ramp.clip, SOLDIER_CLIPS.jump);
  assert.equal(ramp.rampDive, true, 'salto en rampa inicia el impulso hacia caída libre');
  const sky = pick(PLAYER_STATE.SKYDIVING, MOVE_MODE.FALL);
  assert.equal(sky.skydive, true, 'caída libre = pose aerodinámica');
  assert.equal(sky.timeScale, 0, 'congela el idle base para eliminar balanceo de muñeco de trapo');
  assert.ok(sky.holdAt >= 0);
  const chute = pick(PLAYER_STATE.PARACHUTING, MOVE_MODE.FALL);
  assert.equal(chute.parachute, true);
  assert.equal(chute.timeScale, 0);
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.IDLE).skydive, false);
});

test('soldado: con arma de fuego apunta salvo al correr', () => {
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.IDLE, { armed: true }).aim, 1);
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.WALK, { armed: true, horizSpeed: 2 }).aim, 1);
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.SPRINT, { armed: true, horizSpeed: 6 }).aim, 0);
  assert.equal(pick(PLAYER_STATE.GROUND, MOVE_MODE.IDLE, { armed: false }).aim, 0);
});

test('soldado: todos los clips usados existen en los GLB optimizados', async () => {
  const fs = await import('node:fs');
  const names = new Set();
  for (const f of ['soldier.glb', 'soldier_moves.anim.glb', 'soldier_combat.anim.glb']) {
    const b = fs.readFileSync(new URL(`../client/assets/models/characters/${f}`, import.meta.url));
    const len = b.readUInt32LE(12);
    for (const a of JSON.parse(b.subarray(20, 20 + len).toString()).animations || []) names.add(a.name);
  }
  for (const clip of Object.values(SOLDIER_CLIPS)) assert.ok(names.has(clip), `falta el clip ${clip}`);
});
