// client/js/core/errorLog.js
// Registro de errores del navegador: lo que falla en el equipo de un jugador llega al servidor (POST /api/client-error,
// rust/cocora-server/src/registro.rs), que lo guarda en logs/. Se carga antes que main.js, así también avisa si el juego no arranca.
//   - error:     excepciones, promesas rechazadas sin manejar y console.error (three avisa así de los shaders);
//   - congelado: el juego no respondió durante FREEZE_MS o más con la pestaña a la vista;
//   - grafica:   se perdió el contexto WebGL (lo avisa main.js con report);
//   - medida:    el informe de partida de ?simwasm y ?protowasm (net/wasmReport.js): no es un error, sale siempre;
//   - cierre:    la pestaña se cerró de golpe. No se puede avisar en ese momento: queda una marca que se renueva cada segundo y
//                se borra al salir bien; si al volver a entrar sigue ahí, se avisa con lo último que se estaba haciendo.
// Cada aviso lleva la situación (mapa, arma, si apuntaba…) que da main.js con setContext. El de congelado trae además
// qué funciones tuvieron parado el juego (freezeProbe.js), cuando el navegador lo permite.

import { createFreezeProbe } from './freezeProbe.js';

const URL_ERRORS = '/api/client-error';
const MARK = 'cocora.sesion.';
const TAB_KEY = 'cocora.pestana';
export const BEAT_MS = 1000;
export const FREEZE_MS = 2500;
/** Marca de otra pestaña sin renovar durante este tiempo: ya no existe. */
const STALE_MS = 15000;
/** Un error que se repite en cada fotograma se vuelve a mandar, con su cuenta, como mucho cada tanto. */
const REPEAT_MS = 30000;
/**
 * Tras empezar a salir de la página (recargar, cerrar, ir a otra dirección) los errores no se avisan durante este tiempo:
 * el navegador corta las descargas en curso y cada textura de un GLB a medio cargar falla («Couldn't load texture
 * blob:…», 15 a 20 de golpe). No es un fallo del juego. Si al final no se sale (se canceló), se vuelve a avisar.
 */
export const LEAVING_MS = 4000;
const MAX_SENT = 40;

/** Direcciones de archivos sin servidor ni versión: client/js/main.js:10:5 */
export const shortStack = (s) =>
  String(s || '').replace(/https?:\/\/[^/\s)]+\/(?:v\/[^/]+\/)?/g, '').replace(/\?[^\s:)]*/g, '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12).join('\n');

const textOf = (v) => {
  if (v instanceof Error || (v && typeof v === 'object' && v.stack)) return shortStack(v.stack).startsWith(String(v.name)) ? shortStack(v.stack) : `${v.name}: ${v.message}\n${shortStack(v.stack)}`;
  if (v && typeof v === 'object') return v.message || Object.prototype.toString.call(v);
  return String(v);
};

/**
 * @param {any} win window
 * @param {{ now?: () => number, probe?: { explain: (gapMs: number) => Promise<string> } | null }} [opts] now: hora (ms);
 *   probe: quien explica un congelamiento (freezeProbe.js); sin él, el aviso sale sin esa parte
 */
export function createErrorLog(win, { now = () => Date.now(), probe = null } = {}) {
  const doc = win.document;
  /** @type {() => Record<string, any>} */
  let context = () => ({});
  /** @type {Map<string, { count: number, sentAt: number }>} */
  const seen = new Map();
  let sent = 0;
  let inside = false;
  /** Cuándo empezó a irse la página (LEAVING_MS). */
  let leavingAt = -Infinity;

  const store = (name) => {
    try {
      return win[name];
    } catch {
      return null; // navegación privada o almacenamiento bloqueado
    }
  };
  const local = store('localStorage');
  const session = store('sessionStorage');
  const put = (s, k, v) => { try { s?.setItem(k, v); } catch { /* lleno o bloqueado */ } };
  const get = (s, k) => { try { return s?.getItem(k) ?? null; } catch { return null; } };
  const del = (s, k) => { try { s?.removeItem(k); } catch { /* bloqueado */ } };

  function contextNow() {
    try {
      return context() || {};
    } catch {
      return {}; // el juego puede estar a medio romper: el aviso sale igual
    }
  }

  function send(body) {
    if (body.kind !== 'medida') {
      if (sent >= MAX_SENT) return;
      sent++;
    }
    try {
      win.fetch(URL_ERRORS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true })?.catch?.(() => {});
    } catch { /* sin red: no hay a quién avisar */ }
  }

  /**
   * @param {'error' | 'congelado' | 'grafica' | 'cierre' | 'medida'} kind
   * @param {string} message
   * @param {{ stack?: string, ctx?: Record<string, any> }} [more]
   */
  function report(kind, message, { stack = '', ctx } = {}) {
    if (inside) return; // un fallo al avisar no se avisa a sí mismo
    if (kind === 'error' && now() - leavingAt < LEAVING_MS) return; // cargas cortadas por salir de la página
    inside = true;
    try {
      const body = (count) => ({ kind, message: String(message).slice(0, 1500), stack: stack.slice(0, 3000), count, ctx: ctx ?? contextNow(), agent: win.navigator?.userAgent });
      if (kind === 'medida') return send(body(1)); // uno por partida: ni se descarta por repetido ni cuenta para el tope
      const key = `${kind}|${String(message).slice(0, 160)}|${stack.slice(0, 200)}`;
      const s = seen.get(key) ?? { count: 0, sentAt: -Infinity };
      seen.set(key, s);
      s.count++;
      if (now() - s.sentAt < REPEAT_MS) return;
      s.sentAt = now();
      send(body(s.count));
    } finally {
      inside = false;
    }
  }

  win.addEventListener('error', (e) => {
    if (e.message !== undefined || e.error) {
      report('error', e.message || textOf(e.error), { stack: shortStack(e.error?.stack || `${e.filename || ''}:${e.lineno || 0}:${e.colno || 0}`) });
    } else if (e.target?.tagName === 'SCRIPT') report('error', `No se pudo cargar ${shortStack(e.target.src)}`);
  }, true);
  win.addEventListener('unhandledrejection', (e) => report('error', `Promesa rechazada: ${textOf(e.reason).split('\n')[0]}`, { stack: shortStack(e.reason?.stack) }));
  const con = win.console;
  if (con?.error) {
    const original = con.error;
    con.error = function (...args) {
      original.apply(this, args);
      report('error', `console.error: ${args.map(textOf).join(' ')}`);
    };
  }

  // ---- Latido: congelamientos y cierres de golpe ----
  const oldTab = get(session, TAB_KEY);
  const tab = oldTab || Math.random().toString(36).slice(2, 10);
  put(session, TAB_KEY, tab);
  let lastBeat = now();
  const unmark = () => del(local, MARK + tab);
  function beat() {
    const t = now();
    const gap = t - lastBeat;
    lastBeat = t;
    if (doc.hidden) return; // en segundo plano el navegador frena los relojes y el teléfono cierra pestañas: es normal
    if (gap - BEAT_MS >= FREEZE_MS) {
      // La situación, la de ahora; qué lo tuvo parado llega un momento después (los fotogramas largos se anotan al acabar)
      const ctx = { ...contextNow(), segundos: Math.round(gap / 100) / 10 };
      const tell = (why = '') => report('congelado', 'El juego dejó de responder', { ctx, stack: String(why || '') });
      if (probe) Promise.resolve().then(() => probe.explain(gap)).then(tell, () => tell());
      else tell();
    }
    put(local, MARK + tab, JSON.stringify({ t, ctx: contextNow() }));
  }

  /** Marcas que quedaron de una sesión que no se despidió: la de esta misma pestaña o la de una que ya no existe. */
  function reportLostSessions() {
    const keys = [];
    try {
      for (let i = 0; i < (local?.length ?? 0); i++) {
        const k = local.key(i);
        if (k?.startsWith(MARK)) keys.push(k);
      }
    } catch { /* bloqueado */ }
    for (const k of keys) {
      let m = null;
      try {
        m = JSON.parse(get(local, k) || 'null');
      } catch { /* dañada: se quita */ }
      const ago = now() - (m?.t ?? 0);
      if (m && k !== MARK + tab && ago < STALE_MS) continue; // otra pestaña abierta
      del(local, k);
      if (m) report('cierre', 'La pestaña se cerró de golpe (o se apagó el equipo)', { ctx: { ...m.ctx, haceSegundos: Math.round(ago / 1000) } });
    }
  }

  win.addEventListener('pagehide', unmark);
  // Saliendo: desde beforeunload el navegador ya corta las descargas (ver LEAVING_MS)
  const leaving = () => { leavingAt = now(); };
  win.addEventListener('beforeunload', leaving);
  win.addEventListener('pagehide', leaving);
  win.addEventListener('pageshow', () => {
    lastBeat = now();
    leavingAt = -Infinity; // volvió (caché de páginas del navegador)
  });
  doc.addEventListener('visibilitychange', () => {
    lastBeat = now();
    if (doc.hidden) unmark();
  });
  reportLostSessions();
  win.setInterval(beat, BEAT_MS);

  return { report, beat, /** @param {() => Record<string, any>} fn */ setContext(fn) { context = fn; } };
}

// (en las pruebas de Node no hay página)
if (typeof window !== 'undefined' && typeof window.document?.addEventListener === 'function') {
  /** @type {any} */ (window).__errorLog = createErrorLog(window, { probe: new URLSearchParams(window.location.search).has('sinperfil') ? null : createFreezeProbe(window) });
}
