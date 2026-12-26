// test/helpers/registroErrores.mjs
// Escribe un registro de errores con el formato del servidor (rust/cocora-server/src/registro.rs) y la hora que se le diga,
// para test/readReports.test.js: al servidor no se le puede cambiar el reloj. Que el formato es el mismo lo dice
// test/readReports.test.js con los avisos de casosRed.mjs, los mismos que contesta el servidor de verdad.

import { MAX_FILE_BYTES } from '../../tools/replay/readReports.mjs';

const KINDS = { error: 'ERROR', congelado: 'CONGELADO', grafica: 'GRÁFICA', cierre: 'CIERRE DE GOLPE', medida: 'MEDIDA' };

/** Texto imprimible en una línea (o varias, con `lines`): sin caracteres de control. */
function clean(v, max, lines = false) {
  // eslint-disable-next-line no-control-regex
  const s = String(v ?? '').slice(0, max).replace(lines ? /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g : /[\u0000-\u001f\u007f-\u009f]+/g, ' ');
  return s.trim();
}

const indent = (s) => s.split('\n').map((l) => `    ${l}`).join('\n');
const valueOf = (v) => (typeof v === 'boolean' ? (v ? 'sí' : 'no') : clean(v, 100));

/** Lo que queda escrito de un aviso, sin la hora; null si no se acepta. @returns {string | null} */
function noticeText(p, ip) {
  if (p === null || typeof p !== 'object' || Array.isArray(p)) return null;
  if (!Object.hasOwn(KINDS, p.kind) || typeof p.message !== 'string' || !p.message.trim()) return null;
  const fields = p.ctx && typeof p.ctx === 'object' && !Array.isArray(p.ctx) ? Object.entries(p.ctx).slice(0, 24) : [];
  const ctx = fields.filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [clean(k, 24), valueOf(v)]);
  const who = ctx.find(([k]) => k === 'jugador')?.[1] || 'sin nombre';
  const rest = ctx.filter(([k]) => k !== 'jugador').map(([k, v]) => `${k}: ${v}`).join(' · ');
  const count = Number.isInteger(p.count) ? Math.max(1, Math.min(1e6, p.count)) : 1;
  const [stack, agent] = [clean(p.stack, 3000, true), clean(p.agent, 200)];
  const head = `${KINDS[p.kind]} · ${who} (${ip})${count > 1 ? ` · ${count} veces` : ''}`;
  return [head, indent(clean(p.message, 1500, true)), rest && `    ${rest}`, stack && indent(stack), agent && `    ${agent}`].filter(Boolean).join('\n');
}

/** Un registro que empieza a las 20:00:00. */
export function createErrorLogText(ip = '192.168.1.7') {
  let time = '20:00:00';
  let text = '';
  const write = (entry) => {
    if (Buffer.byteLength(text) > MAX_FILE_BYTES) return;
    text += `[${time}] ${entry}\n`.toWellFormed(); // (medio emoji queda como «�», igual que al escribir el archivo)
  };
  return {
    /** @param {string} at `HH:MM:SS` */
    clock: (at) => { time = at; },
    write,
    /** Un aviso como los que manda client/js/core/errorLog.js. */
    post(notice) {
      const entry = noticeText(notice, ip);
      if (entry) write(entry);
    },
    text: () => text
  };
}
