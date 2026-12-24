// server/clientErrors.js
// Registro de errores en logs/errores-AAAA-MM-DD.log: los de los navegadores de los jugadores (client/js/core/errorLog.js, por
// POST /api/client-error) y los del propio servidor. De cada jugador sale también una línea en la consola.
// Lo que llega de fuera se limpia y se acorta (va a un archivo y a una terminal), con tope por dirección y por archivo.

import fs from 'node:fs';
import path from 'node:path';
import { format } from 'node:util';

export const MAX_PER_MINUTE = 20;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const KEEP_DAYS = 14;
const FILE = /^errores-\d{4}-\d{2}-\d{2}\.log$/;
const KINDS = { error: 'ERROR', congelado: 'CONGELADO', grafica: 'GRÁFICA', cierre: 'CIERRE DE GOLPE', medida: 'MEDIDA' };

/** Texto imprimible en una línea (o varias, con `lines`): sin caracteres de control ni secuencias de la terminal. */
function clean(v, max, lines = false) {
  // eslint-disable-next-line no-control-regex
  const s = String(v ?? '').slice(0, max).replace(lines ? /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g : /[\u0000-\u001f\u007f-\u009f]+/g, ' ');
  return s.trim();
}

/** @returns {{ kind: string, message: string, stack: string, count: number, ctx: [string, string][], agent: string } | null} */
export function sanitizeClientError(p) {
  if (p === null || typeof p !== 'object' || Array.isArray(p)) return null;
  if (!Object.hasOwn(KINDS, p.kind) || typeof p.message !== 'string' || !p.message.trim()) return null;
  const ctx = [];
  if (p.ctx && typeof p.ctx === 'object' && !Array.isArray(p.ctx)) {
    for (const [k, v] of Object.entries(p.ctx).slice(0, 24)) {
      if (['string', 'number', 'boolean'].includes(typeof v)) ctx.push([clean(k, 24), typeof v === 'boolean' ? (v ? 'sí' : 'no') : clean(v, 100)]);
    }
  }
  return {
    kind: p.kind,
    message: clean(p.message, 1500, true),
    stack: clean(p.stack, 3000, true),
    count: Number.isInteger(p.count) ? Math.max(1, Math.min(1e6, p.count)) : 1,
    ctx,
    agent: clean(p.agent, 200)
  };
}

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const indent = (s) => s.split('\n').map((l) => `    ${l}`).join('\n');

/** @param {{ dir: string, now?: () => Date, warn?: (line: string) => void }} opts */
export function createErrorFile({ dir, now = () => new Date(), warn = console.warn }) {
  let broken = false;
  let day = '';
  /** Quita los archivos propios de hace más de KEEP_DAYS días (al empezar cada día). */
  function prune(today) {
    const limit = dayOf(new Date(today.getTime() - KEEP_DAYS * 86400000));
    for (const f of fs.readdirSync(dir)) if (FILE.test(f) && f.slice(8, 18) < limit) fs.rmSync(path.join(dir, f), { force: true });
  }
  return {
    /** Al momento (síncrono): si el servidor se está cayendo, no hay otra ocasión. @param {string} text */
    write(text) {
      if (broken) return;
      try {
        const d = now();
        const file = path.join(dir, `errores-${dayOf(d)}.log`);
        if (day !== dayOf(d)) {
          fs.mkdirSync(dir, { recursive: true });
          prune(d);
          day = dayOf(d);
        }
        if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_FILE_BYTES) return;
        fs.appendFileSync(file, `[${timeOf(d)}] ${text}\n`);
      } catch (err) {
        broken = true; // carpeta sin permiso de escritura (instalado): queda la consola
        warn(`[errores] no se puede escribir en ${dir}: ${err?.message || err}`);
      }
    }
  };
}

/** Los errores del servidor, al mismo archivo: lo que sale por console.error y la excepción que lo tumbe. */
export function captureServerErrors(file, { con = console, proc = process } = {}) {
  const original = con.error.bind(con);
  con.error = (...args) => {
    original(...args);
    file.write(`SERVIDOR\n${indent(format(...args))}`);
  };
  // (solo mira: el servidor se cae igual que antes, pero queda escrito por qué)
  proc.on('uncaughtExceptionMonitor', (err) => file.write(`SERVIDOR CAÍDO\n${indent(String(err?.stack || err))}`));
}

/**
 * @param {import('express').Express} app
 * @param {{ json: (opts: any) => any, file: { write: (text: string) => void }, ipOf: (req: any) => string, log?: (line: string) => void, now?: () => number }} opts
 */
export function mountClientErrors(app, { json, file, ipOf, log = console.warn, now = Date.now }) {
  /** @type {Map<string, { at: number, n: number }>} avisos por dirección en el minuto en curso */
  const recent = new Map();
  const allow = (ip) => {
    const t = now();
    if (recent.size > 200) for (const [k, v] of recent) if (t - v.at > 60000) recent.delete(k);
    const r = recent.get(ip);
    if (!r || t - r.at > 60000) {
      recent.set(ip, { at: t, n: 1 });
      return true;
    }
    return ++r.n <= MAX_PER_MINUTE;
  };
  app.post(
    '/api/client-error',
    (req, res, next) => (allow(ipOf(req)) ? next() : res.status(429).end()),
    json({ limit: '16kb' }),
    (req, res) => {
      const e = sanitizeClientError(req.body);
      if (!e) return res.status(400).end();
      const who = e.ctx.find(([k]) => k === 'jugador')?.[1] || 'sin nombre';
      const rest = e.ctx.filter(([k]) => k !== 'jugador').map(([k, v]) => `${k}: ${v}`).join(' · ');
      const head = `${KINDS[e.kind]} · ${who} (${ipOf(req)})${e.count > 1 ? ` · ${e.count} veces` : ''}`;
      file.write([head, indent(e.message), rest && `    ${rest}`, e.stack && indent(e.stack), e.agent && `    ${e.agent}`].filter(Boolean).join('\n'));
      log(`[error de jugador] ${head} · ${e.message.split('\n')[0].slice(0, 160)}`);
      return res.status(204).end();
    }
  );
  // Cuerpo mal formado o demasiado grande
  app.use('/api/client-error', (err, _req, res, _next) => res.status(err?.status === 413 ? 413 : 400).end());
}
