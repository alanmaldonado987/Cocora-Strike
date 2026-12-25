// test/helpers/salaRust.mjs
// Graba una partida de guion en Node, la repite con la sala de Rust (`repetir`, rust/cocora-sala) y compara el resumen de
// cada tick y los avisos a los clientes. Lo usan las pruebas test/salaRust*.test.js.

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { S2C } from '../../shared/protocol.js';
import { ALL_EXCEPT, replayRecording } from '../../tools/replay/replayMatch.mjs';
import { recordScriptedMatch } from './scriptedMatch.mjs';

const EXE = fileURLToPath(new URL(`../../rust/target/release/repetir${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
/** Motivo para saltarse las pruebas si no está el binario. */
export const skip = existsSync(EXE) ? false : 'falta el binario: cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml';

/** Las tablas binarias, en hexadecimal: `repetir --avisos` las escribe igual. */
const enHex = (_, v) => (v instanceof ArrayBuffer ? Buffer.from(v).toString('hex') : v);

/** Como llegan por la red: sin los campos `undefined` y con −0 como 0. */
const porLaRed = (v) => JSON.parse(JSON.stringify(v ?? null, enHex));

/** Avisos de la partida en Node: [tick, para, nombre, datos]. */
async function avisosDeNode(file) {
  const avisos = [];
  const r = await replayRecording(file, {
    onEmit: (tick, to, ev, data) => {
      avisos.push(porLaRed([tick, to === null ? null : to.join(), ev, data]));
    }
  });
  assert.equal(r.firstDivergence, null, 'Node no repite su propia grabación');
  return avisos;
}

/** Los nombres de los avisos y cuántos hubo de cada uno; de los daños, también la causa, la zona y lo que los frenó, y de las explosiones, cuál. */
function cuentas(avisos) {
  const n = {};
  const sumar = (k) => (n[k] = (n[k] ?? 0) + 1);
  let ultimaMuerte = -1;
  for (const [tick, to, ev, d] of avisos) {
    sumar(ev);
    if (ev === S2C.WORLD_TICK && to && !to.startsWith(ALL_EXCEPT)) sumar('fotograma clave a uno solo');
    if (ev === S2C.WORLD_TICK && d.s?.targetCenterX !== undefined) sumar('zona cerrándose');
    if (ev === S2C.DRONE_DESTROYED) sumar(`dron: ${d.reason}`);
    if (ev === S2C.PLAYER_ELIMINATED) {
      if (d.placement !== undefined) sumar(`puesto ${d.placement} de ${d.total}`);
      if (tick === ultimaMuerte) sumar('dos muertes en un tick');
      ultimaMuerte = tick;
    }
    if (ev === S2C.GAME_OVER && tick === ultimaMuerte) sumar('muerte en el último tick');
    if (ev === S2C.TEAM_ROUND_OVER) sumar(`ronda: ${d.reason}, gana ${d.winner}`);
    if (ev === S2C.PLAYER_ELIMINATED && d.teamKill && d.killerId !== d.victimId) sumar('baja de su bando');
    if (ev === S2C.TEAM_REVIVE_STATE) sumar(`reanimar: ${d.active}`);
    if (ev === S2C.EXPLOSION) sumar(`${d.type}: ${d.kind}`);
    if (ev !== S2C.PLAYER_DAMAGED) continue;
    sumar(`daño: ${d.source}`);
    if (d.zone) sumar(`zona: ${d.zone}`);
    if (d.shieldDamage) sumar('escudo');
    if (d.armorDamage) sumar('blindaje');
    if (d.source === 'explosion' && d.damage === 200) sumar('aplastada');
  }
  return n;
}

/**
 * Graba un guion, lo repite en Rust y compara el resumen de cada tick y los avisos uno a uno.
 * @returns {Promise<Record<string, number>>} cuántos avisos hubo de cada tipo: la prueba mira que el guion hizo lo suyo
 */
export async function igualEnRust(opts) {
  const dir = mkdtempSync(path.join(tmpdir(), 'sala-rust-'));
  try {
    const file = await recordScriptedMatch(dir, { physics: 'rapier', ...opts });
    const salida = path.join(dir, 'avisos.jsonl');
    const r = spawnSync(EXE, [file, '--avisos', salida], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    const rust = readFileSync(salida, 'utf8').split('\n').filter(Boolean).map((l) => porLaRed(JSON.parse(l)));
    const node = await avisosDeNode(file);
    for (let i = 0; i < Math.max(rust.length, node.length); i++) assert.deepEqual(rust[i], node[i], `aviso ${i}`);
    return cuentas(node);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
