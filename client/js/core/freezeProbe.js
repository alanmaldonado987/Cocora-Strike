// client/js/core/freezeProbe.js
// Qué estaba haciendo el juego mientras se quedó congelado. El aviso «CONGELADO» de errorLog.js solo decía cuánto duró y
// en qué pantalla; con esto trae las funciones que tuvieron parado el hilo principal, tomadas en el equipo del jugador
// (hay congelamientos que en el equipo de desarrollo no se reproducen). Dos fuentes, las dos del navegador:
//   - el perfilador de JavaScript (new Profiler, hace falta la cabecera «Document-Policy: js-profiling» que manda
//     server/staticFiles.js): una muestra de la pila cada SAMPLE_MS. Da la función exacta, también dentro de una
//     llamada a la GPU;
//   - los fotogramas largos (PerformanceObserver «long-animation-frame»): qué tarea los ocupó. Menos detalle, pero no
//     necesita la cabecera.
// Si el navegador no tiene ninguna de las dos, el aviso sale como antes.

/** Cada cuánto se toma una muestra de la pila (ms). */
export const SAMPLE_MS = 20;
/** Muestras que guarda el perfilador antes de volver a empezar (unos 80 s). */
const BUFFER = 4000;
/** Fotogramas largos que se recuerdan y desde qué duración (ms). */
const LOAF_KEEP = 12;
const LOAF_MIN_MS = 400;

/** Muestra sin pila: el navegador no la da cuando el hilo está en su propio código o en uno sin archivo del juego. */
const NO_STACK = '(sin pila a la vista: el navegador, la GPU o código que no es del juego)';

/** Dirección de un archivo sin servidor, versión ni parámetros: js/main.js */
const shortUrl = (u) => String(u || '').replace(/^https?:\/\/[^/]+\//, '').replace(/^v\/[^/]+\//, '').replace(/\?.*$/, '');
const isVendor = (file) => /^vendor\//.test(file);

/**
 * Resume las muestras de la pila que cayeron en la ventana [from, to] (ms de performance.now): por cada muestra, la
 * función donde estaba parado el hilo y, hacia arriba, las primeras funciones del juego que la llamaron.
 * @param {{ frames: { name?: string, resourceId?: number, line?: number }[], stacks: { frameId: number, parentId?: number }[],
 *   resources: string[], samples: { timestamp: number, stackId?: number }[] } | null} trace lo que devuelve Profiler.stop()
 * @param {number} from
 * @param {number} to
 * @param {number} [max] líneas como mucho
 * @returns {string[]} «62 % getProgramInfoLog < onFirstUse vendor/three/three.module.js:6799 < render js/core/upscaler.js:237»
 */
export function summarizeTrace(trace, from, to, max = 5) {
  if (!trace?.samples?.length) return [];
  const label = (frameId) => {
    const f = trace.frames[frameId] || {};
    const file = f.resourceId != null ? shortUrl(trace.resources[f.resourceId]) : '';
    return { text: `${f.name || '(anónima)'}${file ? ` ${file}${f.line ? `:${f.line}` : ''}` : ''}`, file };
  };
  /** @type {Map<string, number>} */
  const count = new Map();
  let total = 0;
  for (const s of trace.samples) {
    if (s.timestamp < from || s.timestamp > to) continue;
    total++;
    if (s.stackId == null) {
      count.set(NO_STACK, (count.get(NO_STACK) || 0) + 1);
      continue;
    }
    // De la función más interna hacia fuera: la primera, y hasta tres del juego (las de la librería se saltan)
    const parts = [];
    let own = 0;
    for (let id = s.stackId; id != null && parts.length < 6; id = trace.stacks[id]?.parentId) {
      const l = label(trace.stacks[id].frameId);
      if (parts.length === 0) parts.push(l.text);
      else if (l.file && !isVendor(l.file)) {
        parts.push(l.text);
        if (++own >= 3) break;
      } else if (parts.length === 1) parts.push(l.text); // quién llamó a la función interna, aunque sea de la librería
    }
    const key = parts.join(' < ');
    count.set(key, (count.get(key) || 0) + 1);
  }
  if (!total) return [];
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([k, n]) => `${Math.round((100 * n) / total)} % ${k}`);
}

/**
 * Resume los fotogramas largos que tocan la ventana [from, to].
 * @param {{ start: number, ms: number, scripts: { fn: string, src: string, ms: number, how: string }[] }[]} frames
 * @returns {string[]}
 */
export function summarizeLongFrames(frames, from, to, max = 3) {
  const out = [];
  for (const f of frames) {
    if (f.start + f.ms < from || f.start > to) continue;
    const scripts = [...f.scripts].sort((a, b) => b.ms - a.ms).slice(0, 3)
      .map((s) => `${Math.round(s.ms)} ms ${s.fn || '(anónima)'}${s.src ? ` ${s.src}` : ''}${s.how ? ` [${s.how}]` : ''}`);
    out.push(`fotograma de ${Math.round(f.ms)} ms: ${scripts.join('; ') || 'sin JavaScript a la vista'}`);
  }
  return out.slice(-max);
}

/**
 * @param {any} win window
 * @returns {{ explain: (gapMs: number) => Promise<string>, stop: () => void }}
 */
export function createFreezeProbe(win) {
  const perf = win.performance;
  /** @type {any} */
  let profiler = null;
  let restarting = false;
  /** @type {{ start: number, ms: number, scripts: { fn: string, src: string, ms: number, how: string }[] }[]} */
  const longFrames = [];
  /** @type {any} */
  let observer = null;

  function startProfiler() {
    if (profiler || typeof win.Profiler !== 'function') return;
    try {
      profiler = new win.Profiler({ sampleInterval: SAMPLE_MS, maxBufferSize: BUFFER });
      // Lleno: se tira lo viejo y se empieza otra vez (solo interesa lo último)
      profiler.addEventListener?.('samplebufferfull', () => { restart(); });
    } catch {
      profiler = null; // sin la cabecera Document-Policy o navegador sin perfilador
    }
  }

  /** Para el perfilador en curso, arranca otro y devuelve lo que llevaba. */
  async function restart() {
    if (restarting || !profiler) return null;
    restarting = true;
    const old = profiler;
    profiler = null;
    startProfiler();
    try {
      return await old.stop();
    } catch {
      return null;
    } finally {
      restarting = false;
    }
  }

  function noteLongFrame(e) {
    if (!(e.duration >= LOAF_MIN_MS)) return;
    longFrames.push({
      start: e.startTime,
      ms: e.duration,
      scripts: (e.scripts || []).map((s) => ({
        fn: s.sourceFunctionName || '',
        src: shortUrl(s.sourceURL),
        ms: s.duration || 0,
        how: s.invoker && s.invoker !== s.sourceURL ? String(s.invoker).slice(0, 60) : ''
      }))
    });
    if (longFrames.length > LOAF_KEEP) longFrames.shift();
  }

  try {
    if (typeof win.PerformanceObserver === 'function' && win.PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) {
      observer = new win.PerformanceObserver((list) => { for (const e of list.getEntries()) noteLongFrame(e); });
      observer.observe({ type: 'long-animation-frame', buffered: true });
    }
  } catch {
    observer = null;
  }
  startProfiler();

  return {
    /**
     * Qué pasó en los últimos `gapMs` milisegundos (el congelamiento que acaba de terminar). Texto vacío si no se sabe.
     * @param {number} gapMs
     */
    async explain(gapMs) {
      const to = perf?.now?.() ?? 0;
      const from = to - gapMs - 50;
      // Los fotogramas largos llegan al acabar el fotograma: se pide lo pendiente y se espera un momento
      await new Promise((r) => win.setTimeout(r, 250));
      try {
        for (const e of observer?.takeRecords?.() ?? []) noteLongFrame(e);
      } catch { /* sin registros pendientes */ }
      const lines = [];
      const trace = await restart();
      const prof = summarizeTrace(trace, from, to);
      if (prof.length) lines.push('Dónde estuvo parado (muestras de la pila):', ...prof.map((l) => `  ${l}`));
      const frames = summarizeLongFrames(longFrames, from, to);
      if (frames.length) lines.push(...frames);
      return lines.join('\n');
    },
    stop() {
      try {
        observer?.disconnect?.();
      } catch { /* ya desconectado */ }
      const old = profiler;
      profiler = null;
      old?.stop?.().catch?.(() => {});
    }
  };
}
