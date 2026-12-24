// Reproductor de partidas grabadas (tools/replay/replayMatch.mjs): repite la sesión y compara el estado tick a tick
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { GameRoom } from '../server/gameRoom.js';
import { applyRoomInput, ROOM_OP } from '../server/roomInputs.js';
import { sanitizers } from '../server/validation.js';
import { C2S } from '../shared/protocol.js';
import { replayRecording } from '../tools/replay/replayMatch.mjs';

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

test('repetir una partida grabada da el mismo estado en cada tick', async () => {
  const path = await recordScripted(mkdtempSync(join(tmpdir(), 'cocorarec-')));
  const r = await replayRecording(path);
  assert.equal(r.firstDivergence, null);
  assert.equal(r.ticks, 400);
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
