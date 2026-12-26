// tools/rust/congelarTicks.mjs
// Guarda los primeros world_tick de una partida del Valle con bots, tal como los manda el servidor de Rust, para probar a quien
// los lee en el navegador (test/wasmProto.test.js) sin levantar un servidor. Hay que rehacerlo si cambian las tablas binarias
// (shared/snapshotBinary.js). Pide cocora-server compilado; tarda unos 20 s.
//
//   node tools/rust/congelarTicks.mjs

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { gzipSync } from 'node:zlib';
import { C2S, S2C } from '../../shared/protocol.js';
import { packTicks, TICKS_FILE } from '../../test/helpers/ticksCongelados.mjs';
import { connect, startServer } from './pruebaSocket.mjs';

const TICKS = 300;

const server = await startServer(['--semilla', '7']);
try {
  const ticks = [];
  let done;
  const enough = new Promise((resolve) => { done = resolve; });
  const socket = await connect(server.url, { transports: ['websocket'] }, (s) => {
    s.on(S2C.WORLD_TICK, (msg) => {
      if (ticks.push(msg) === TICKS) done();
    });
  });
  const joined = new Promise((resolve) => socket.once(S2C.LOBBY_JOINED, resolve));
  socket.emit(C2S.JOIN_LOBBY, { name: 'Tester' });
  await joined;
  // Solo los de la partida: en la sala también llegan
  socket.once(S2C.GAME_STARTED, () => { ticks.length = 0; });
  socket.emit(C2S.START_GAME, { mapId: 'cocora', autoFillBots: false, botCount: 12, botDifficulty: 'normal' });
  await enough;
  socket.close();
  const packed = gzipSync(packTicks(ticks.slice(0, TICKS)), { level: 9 });
  writeFileSync(TICKS_FILE, packed);
  console.log(`${TICKS} ticks en ${path.relative(process.cwd(), TICKS_FILE)} (${Math.round(packed.length / 1024)} KB)`);
} finally {
  server.stop();
}
