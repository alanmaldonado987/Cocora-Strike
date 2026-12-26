// tools/rust/vectoresCanal.mjs
// Vectores de los paquetes del canal UDP (rust/cocora-server/src/paquete.rs): Node escribe en rust/cocora-server/tests/data/
// canal.jsonl lo que manda y lo que espera leer el cliente, y `cargo test -p cocora-server` lo compara.
//
//   node tools/rust/vectoresCanal.mjs
//
// Cada línea es `["entrada", paquete en hexadecimal, {number, matchId, ack, input}]`, con `input` como llega por Socket.IO,
// o `["cuerpo", world_tick en hexadecimal]`, de la partida del Valle de test/helpers/ticksCongelados.mjs.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MAX_STEPS, TABLE_KEYS, writeInputPacket } from '../../client/js/net/channelPackets.js';
import { createRNG } from '../../shared/math.js';
import { frozenTicks } from '../../test/helpers/ticksCongelados.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-server/tests/data/', import.meta.url));
const SEMILLA = 7;
const ENTRADAS = 200;
const CUERPOS = 200;

/** Un world_tick como lo escribe paquete.rs. */
export function bodyOf(msg) {
  const datos = Object.fromEntries(Object.entries(msg).filter(([k]) => !TABLE_KEYS.includes(k)));
  const json = Buffer.from(JSON.stringify(datos));
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const tablas = TABLE_KEYS.flatMap((k, i) => (msg[k] ? [Buffer.from([i]), u32(msg[k].byteLength), Buffer.from(msg[k])] : []));
  return Buffer.concat([u32(json.length), json, ...tablas]);
}

/** Un paquete de estado como lo escribe paquete.rs. */
export function statePacket({ matchId, echo, heldMs, ticks }) {
  const cabeza = Buffer.alloc(12);
  cabeza.writeUInt8(1, 0);
  cabeza.writeUInt32LE(matchId, 1);
  cabeza.writeUInt32LE(echo, 5);
  cabeza.writeUInt16LE(heldMs, 9);
  cabeza.writeUInt8(ticks.length, 11);
  const partes = ticks.flatMap(({ n, msg }) => {
    const cuerpo = bodyOf(msg);
    const de = Buffer.alloc(8);
    de.writeUInt32LE(n, 0);
    de.writeUInt32LE(cuerpo.length, 4);
    return [de, cuerpo];
  });
  return new Uint8Array(Buffer.concat([cabeza, ...partes])).buffer;
}

/** Paquetes de entrada con los valores raros que un cliente de verdad puede mandar. */
export function inputPackets(cuantos, semilla = SEMILLA) {
  const rng = createRNG(semilla);
  const raros = [0, -0, 1, -1, 0.1, 1 / 3, 1e-7, 5e-324, Math.PI, -Math.PI, Math.SQRT1_2, 123456.789];
  const valor = () => (rng() < 0.4 ? raros[Math.floor(rng() * raros.length)] : (rng() - 0.5) * 8);
  return Array.from({ length: cuantos }, (_, i) => {
    const pasos = Array.from({ length: i % (MAX_STEPS + 1) }, (_, k) => ({
      seq: i * 40 + k + 1, moveX: valor(), moveZ: valor(), yaw: valor(), pitch: valor(), buttons: Math.floor(rng() * 256)
    }));
    const input = i % 7 === 3 ? null : { yaw: valor(), pitch: valor(), ...(pasos.length > 0 && { steps: pasos }) };
    return { number: i % 50 === 9 ? 0xffffffff : i + 1, matchId: Math.floor(rng() * 1000), ack: i % 9 === 0 ? -1 : i * 3, input };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lineas = inputPackets(ENTRADAS).map((p) => JSON.stringify(['entrada', Buffer.from(writeInputPacket(p)).toString('hex'), p]));
  for (const msg of frozenTicks().slice(0, CUERPOS)) lineas.push(JSON.stringify(['cuerpo', bodyOf(msg).toString('hex')]));
  mkdirSync(DATOS, { recursive: true });
  const texto = lineas.join('\n') + '\n';
  writeFileSync(`${DATOS}canal.jsonl`, texto);
  console.log(`canal.jsonl: ${lineas.length} líneas, ${(texto.length / 1024).toFixed(0)} KB`);
}
