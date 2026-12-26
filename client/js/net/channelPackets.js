// client/js/net/channelPackets.js
// Los paquetes del canal UDP (rtcChannel.js) con el servidor de Rust: leer el estado del mundo y escribir los pasos del
// jugador. Del otro lado están rust/cocora-server/src/paquete.rs; si cambia algo aquí, cambia allá y sube PACKET_VERSION.
// Todo va en little endian y sin DOM, para probarlo en Node.
//
// Estado: u8 versión, u32 partida, u32 eco (último paquete recibido de este cliente), u16 ms que el servidor lo tuvo, u8
// cuántos ticks y, por tick, u32 número, u32 largo y el cuerpo: u32 largo y el JSON del world_tick sin sus tablas, y por
// tabla u8 cuál, u32 largo y sus bytes.
// Entrada: u8 versión, u32 partida, u32 número, i32 último tick aplicado (-1: ninguno), u8 si trae entrada y, si la trae,
// f64 giro, f64 inclinación, u8 cuántos pasos y, por paso, u32 seq, f64 moveX, moveZ, yaw y pitch, y u8 botones.

const PACKET_VERSION = 1;
/** Las tablas binarias del world_tick (shared/snapshotCodec.js), por su número en el paquete. */
export const TABLE_KEYS = Object.freeze(['pb', 'wb', 'vb', 'db']);
/**
 * Con qué opciones se abre el canal: sin orden y con lo mandado olvidado a los 100 ms. No es `maxRetransmits: 0`, que suena a lo
 * mismo: así, un paquete perdido cuenta como «en camino» hasta un segundo, SCTP deja de mandar y los ticks hacen fila.
 * Con 200 ms, lo que hace fila ya se nota en el ping; con 60, más ticks se quedan por fuera.
 */
export const CHANNEL_OPTIONS = Object.freeze({ ordered: false, maxPacketLifeTime: 100 });

/** Pasos que caben en un paquete (los mismos de PLAYER_INPUT en rust/cocora-server/src/limpieza.rs). */
export const MAX_STEPS = 12;

const STATE_HEADER_BYTES = 12;
const INPUT_HEADER_BYTES = 14;
const VIEW_BYTES = 17;
const STEP_BYTES = 37;

const text = new TextDecoder('utf-8', { fatal: true });

/** @param {ArrayBuffer} buffer @param {number} start @param {number} end */
function readBody(buffer, start, end) {
  const dv = new DataView(buffer, start, end - start);
  const jsonEnd = start + 4 + dv.getUint32(0, true);
  if (jsonEnd > end) return null;
  const msg = JSON.parse(text.decode(new Uint8Array(buffer, start + 4, jsonEnd - start - 4)));
  if (msg === null || typeof msg !== 'object') return null;
  let o = jsonEnd;
  while (o < end) {
    const key = TABLE_KEYS[dv.getUint8(o - start)];
    const tableEnd = o + 5 + dv.getUint32(o - start + 1, true);
    if (!key || tableEnd > end) return null;
    msg[key] = buffer.slice(o + 5, tableEnd); // como la entrega Socket.IO
    o = tableEnd;
  }
  return msg;
}

/** @param {ArrayBuffer} buffer */
function readState(buffer) {
  const dv = new DataView(buffer);
  if (dv.getUint8(0) !== PACKET_VERSION) return null;
  const packet = { matchId: dv.getUint32(1, true), echo: dv.getUint32(5, true), heldMs: dv.getUint16(9, true), ticks: /** @type {{ n: number, msg: any }[]} */ ([]) };
  let o = STATE_HEADER_BYTES;
  for (let i = dv.getUint8(11); i > 0; i--) {
    const end = o + 8 + dv.getUint32(o + 4, true);
    if (end > buffer.byteLength) return null;
    const msg = readBody(buffer, o + 8, end);
    if (!msg) return null;
    packet.ticks.push({ n: dv.getUint32(o, true), msg });
    o = end;
  }
  return o === buffer.byteLength ? packet : null;
}

/**
 * Lee un paquete de estado. `msg` es el mensaje del world_tick tal como llega por Socket.IO.
 * @param {ArrayBuffer} buffer
 * @returns {{ matchId: number, echo: number, heldMs: number, ticks: { n: number, msg: any }[] } | null} null si no se entiende
 */
export function readStatePacket(buffer) {
  try {
    return readState(buffer);
  } catch {
    return null; // cortado (RangeError de DataView) o con un JSON o un texto dañado
  }
}

/**
 * Escribe un paquete del jugador. Sin `input` solo confirma lo que llegó.
 * @param {{ number: number, matchId: number, ack: number, input?: { yaw: number, pitch: number, steps?: Array<Record<string, number>> } | null }} packet
 * @returns {ArrayBuffer}
 */
export function writeInputPacket({ number, matchId, ack, input }) {
  const steps = input?.steps ?? [];
  const dv = new DataView(new ArrayBuffer(INPUT_HEADER_BYTES + (input ? VIEW_BYTES + steps.length * STEP_BYTES : 0)));
  let o = 0;
  const u8 = (v) => { dv.setUint8(o, v); o += 1; };
  const u32 = (v) => { dv.setUint32(o, v, true); o += 4; };
  // Sin el signo de -0, como lo escribe JSON: el servidor debe simular con lo mismo por los dos caminos
  const f64 = (v) => { dv.setFloat64(o, v + 0, true); o += 8; };
  u8(PACKET_VERSION);
  u32(matchId);
  u32(number);
  u32(ack); // (-1 es 0xffffffff: el servidor lo lee con signo)
  u8(input ? 1 : 0);
  if (input) {
    f64(input.yaw);
    f64(input.pitch);
    u8(steps.length);
    for (const s of steps) {
      u32(s.seq);
      f64(s.moveX);
      f64(s.moveZ);
      f64(s.yaw);
      f64(s.pitch);
      u8(s.buttons);
    }
  }
  return dv.buffer;
}
