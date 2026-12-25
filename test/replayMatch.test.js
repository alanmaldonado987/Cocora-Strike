// Reproductor de partidas grabadas (tools/replay/replayMatch.mjs): repite la sesión y compara el estado tick a tick
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { GameRoom } from '../server/gameRoom.js';
import { rowsDigest } from '../server/recording/stateDigest.js';
import { applyRoomInput, ROOM_OP } from '../server/roomInputs.js';
import { sanitizers } from '../server/validation.js';
import { C2S, S2C } from '../shared/protocol.js';
import { replayRecording } from '../tools/replay/replayMatch.mjs';
import { relevo, startResurgence } from './helpers/resurgenceScripts.mjs';
import { recordScriptedMatch } from './helpers/scriptedMatch.mjs';

const fakeIo = () => { const io = { emit() {}, to() { return io; }, except() { return io; } }; return io; };
const send = (room, ev, id, data) => room.input(ev, id, data, () => applyRoomInput(room, ev, id, data));

/** Partida sintética: 2 humanos, 6 bots, movimiento guionizado y un corte de red con vuelta a mitad. */
async function recordScripted(dir) {
  let t = 1_700_000_000_000;
  const room = new GameRoom(fakeIo(), { randomSeed: 77, clock: () => t });
  clearTimeout(room.tickInterval);
  room.startRecording(dir, { header: { physics: 'legacy', nav: false } });
  send(room, ROOM_OP.JOIN, 'h1', { name: 'Uno' });
  send(room, ROOM_OP.JOIN, 'h2', { name: 'Dos' });
  send(room, C2S.START_GAME, 'h1', { autoFillBots: false, botCount: 6 });
  let seq = 0;
  for (let i = 0; i < 400; i++) {
    t += 50;
    if (i % 5 === 0) {
      const steps = [{ seq: ++seq, moveX: Math.sin(i / 40), moveZ: -1, dt: 0.05, yaw: i * 0.01, pitch: 0 }];
      send(room, C2S.PLAYER_INPUT, 'h1', sanitizers[C2S.PLAYER_INPUT]({ yaw: i * 0.01, pitch: 0, steps }));
    }
    if (i === 100) send(room, ROOM_OP.AWAY, 'h2', null);
    if (i === 140) send(room, ROOM_OP.RESUME, 'h2', {});
    room.tick();
  }
  return room.stopRecording();
}

/** Resumen que guardó la grabación en un tick. */
function recordedDigest(path, tick) {
  const lines = gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
  return lines.find((l) => l.k === 't' && l.t === tick).dg;
}

test('repetir una partida grabada da el mismo estado en cada tick', async () => {
  const path = await recordScripted(mkdtempSync(join(tmpdir(), 'cocorarec-')));
  const r = await replayRecording(path);
  assert.equal(r.firstDivergence, null);
  assert.equal(r.ticks, 400);
});

test('ticks seguidos tras un atasco: la repetición manda las mismas instantáneas y lo mismo a cada quien', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const seen = {};
  /** Los avisos, copiados al salir: la sala reutiliza sus objetos. */
  const collector = () => {
    const sent = [];
    return { sent, onEmit: (...emit) => sent.push(JSON.stringify(emit)) };
  };
  const live = collector();
  const path = await recordScriptedMatch(dir, { mapId: 'pueblo_atomico', ticks: 240, burst: 3, script: relevo(seen), onEmit: live.onEmit });
  assert.ok(seen.picked, 'h1 debe recoger el subfusil dentro de la tanda');
  const keys = live.sent.map((l) => JSON.parse(l)).filter(([, to, ev]) => ev === S2C.SELF_STATE && to[0] === 'h1').map(([, , , d]) => d.primaries);
  assert.deepEqual(keys.at(-1), [null, 'smg'], 'nadie miró las teclas entre soltar y recoger');
  const again = collector();
  const r = await replayRecording(path, { onEmit: again.onEmit });
  assert.equal(r.firstDivergence, null);
  assert.equal(again.sent.length, live.sent.length);
  for (let i = 0; i < live.sent.length; i++) assert.equal(again.sent[i], live.sent[i], `aviso ${i}`);
});

test('una entrada cambiada en el archivo se detecta después de aplicarla', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const path = await recordScripted(dir);
  const lines = gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
  // Un bot menos al empezar (el humano aún va en el avión: sus pasos no cambian nada todavía)
  const victim = lines.find((l) => l.k === 'i' && l.ev === C2S.START_GAME);
  victim.d.botCount = 5;
  const altered = join(dir, 'alterada.cocorarec.gz');
  writeFileSync(altered, gzipSync(lines.map((l) => JSON.stringify(l)).join('\n') + '\n'));
  const r = await replayRecording(altered);
  assert.ok(r.firstDivergence, 'debe encontrar la diferencia');
  assert.ok(r.firstDivergence.tick > victim.t, `diverge en el tick ${r.firstDivergence.tick}, la entrada iba tras el ${victim.t}`);
});

test('una entrada que falla al repetirse no detiene la repetición (como en vivo: se registra y se sigue)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const path = await recordScripted(dir);
  const lines = gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
  const at = lines.findIndex((l) => l.k === 't' && l.t === 50);
  lines.splice(at, 0, { k: 'i', t: 49, ms: lines[at].ms, ev: 'x:desconocido', id: 'h1', d: null });
  const broken = join(dir, 'rota.cocorarec.gz');
  writeFileSync(broken, gzipSync(lines.map((l) => JSON.stringify(l)).join('\n') + '\n'));
  const r = await replayRecording(broken);
  assert.equal(r.ticks, 400);
  assert.equal(r.firstDivergence, null);
  assert.equal(r.inputErrors, 1);
});

test('una grabación cortada o con una línea ilegible se repite hasta ahí y se avisa', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const path = await recordScripted(dir);
  assert.equal((await replayRecording(path)).truncated, false);
  const lines = gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n');
  /** Repite `bytes` como grabación. */
  const replayBytes = async (name, bytes) => {
    const file = join(dir, `${name}.cocorarec.gz`);
    writeFileSync(file, bytes);
    const { firstDivergence, truncated, ticks } = await replayRecording(file);
    assert.equal(firstDivergence, null);
    return { truncated, ticks };
  };

  // El servidor se cerró sin terminar el gzip: a media línea, o justo después de vaciarlo (no queda ninguna a medias)
  const gz = readFileSync(path);
  const cut = await replayBytes('cortada', gz.subarray(0, gz.length >> 1));
  assert.ok(cut.truncated && cut.ticks > 0 && cut.ticks < 400, JSON.stringify(cut));
  const whole = gzipSync(lines.join('\n') + '\n');
  assert.deepEqual(await replayBytes('sin_cierre', whole.subarray(0, whole.length - 8)), { truncated: true, ticks: 400 });

  // Una línea dañada a mitad: lo que sigue no se repite
  const at = lines.findIndex((l) => l.startsWith('{"k":"t","t":101,'));
  const damaged = lines.toSpliced(at, 1, lines[at].slice(0, 20));
  assert.deepEqual(await replayBytes('ilegible', gzipSync(damaged.join('\n') + '\n')), { truncated: true, ticks: 100 });
});

test('una grabación de una versión anterior se rechaza: su resumen miraba otras cosas', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const path = await recordScripted(dir);
  const [header, ...rest] = gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n');
  const old = join(dir, 'vieja.cocorarec.gz');
  writeFileSync(old, gzipSync([JSON.stringify({ ...JSON.parse(header), v: 4 }), ...rest].join('\n') + '\n'));
  await assert.rejects(replayRecording(old), { message: /grabación de una versión anterior \(v4\): no se puede comparar/ });
  for (const tool of ['replayMatch.mjs', 'replayWithRust.mjs']) {
    const script = fileURLToPath(new URL(`../tools/replay/${tool}`, import.meta.url));
    const run = spawnSync(process.execPath, [script, old], { encoding: 'utf8' });
    assert.equal(run.status, 2, `${tool}: ${run.stdout}${run.stderr}`);
    assert.match(run.stderr, /versión anterior \(v4\)/);
  }
});

test('traceTick devuelve el estado completo de ese tick', async () => {
  const path = await recordScripted(mkdtempSync(join(tmpdir(), 'cocorarec-')));
  const r = await replayRecording(path, { traceTick: 120 });
  assert.equal(r.ticks, 400);
  assert.equal(r.trace.players.length, 8);
  const { bots, ...rows } = r.trace;
  assert.equal(bots.length, 6);
  assert.equal(rowsDigest(rows), recordedDigest(path, 120), 'es el estado que resume la grabación');
  assert.equal((await replayRecording(path)).trace, null);
});

test('con bots: la malla llega en el tick pedido, la repetición da lo mismo y la traza trae la memoria de cada bot', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const path = await recordScriptedMatch(dir, {
    mapId: 'carguero',
    ticks: 160,
    navFrom: 60,
    script: (ctx) => startResurgence(ctx, { teamSize: 4, fillBots: true })
  });
  const lines = gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
  const navTicks = lines.filter((l) => l.k === 't' && l.nav).map((l) => l.t);
  assert.equal(navTicks[0], 60);
  assert.equal(navTicks.length, 101, 'desde ahí, siempre');

  const r = await replayRecording(path, { traceTick: 150 });
  assert.equal(r.firstDivergence, null);
  assert.equal(r.tickErrors, 0);
  const { bots, ...rest } = r.trace;
  assert.equal(rowsDigest(rest), recordedDigest(path, 150), 'los bots de la traza no entran en el resumen');
  assert.equal(bots.length, 4);
  assert.ok(bots.every((b) => /^[0-9a-f]{16}$/.test(b.ai.wanderAngle)), 'los números, en sus bits');
  assert.ok(bots.some((b) => /^[0-9a-f]{16}$/.test(b.crowd?.pos.x)), 'con su agente en la multitud');
});
