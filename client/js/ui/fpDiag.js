// client/js/ui/fpDiag.js
// Diagnóstico de la primera persona (informe bug-fp-vacio): un panel para que un jugador al que no se le ven las manos
// ni el arma pueda mandar una captura. Se abre con ?diag en la dirección o con F9 (Mayús+F9 copia el volcado) y tiene
// un botón "Copiar" (JSON). Cerrado no cuesta nada por fotograma: solo escucha F9 y guarda los últimos avisos de la
// consola de la primera persona; abierto se rehace dos veces por segundo.
//
// Muestra: motor (backend, GPU, WebGL2, extensiones, contexto perdido, checkShaderErrors, calidad, tamaños), jugador
// (vivo, estado, vista, nadar, baile, conducir, M2, dron, mira con máscara), arma (ranura, pack, qué se dibuja, cuánto
// lleva la mano vacía, pivote, brazos del pack), packs y la cola de construcción (fase y edad; "INTERBLOQUEO?" si hay dos
// construcciones paradas más de 10 s), banderas, cámara del arma (aspecto, fov, near/far, capas, NaN), mallas a la vista,
// programas de la GPU que no enlazaron y los últimos avisos.

/** Prefijos de los avisos de la consola que se guardan (los de la primera persona y los de los shaders). */
const WARN_PREFIXES = ['[viewmodel]', '[fpPackRig]', '[dron]', 'THREE.WebGLProgram', 'THREE.WebGLRenderer'];
/** Avisos guardados (los últimos). */
const WARN_KEEP = 5;
/** Dos construcciones sin cambiar de fase más de esto (ms): posible interbloqueo de la cola. */
export const DIAG_STUCK_MS = 10000;

/** @type {{ at: number, text: string }[]} */
const _warns = [];
let _capturing = false;

/** Guarda los últimos avisos de la primera persona (console.warn / console.error). Una vez, al arrancar. */
export function captureFpWarnings() {
  if (_capturing) return;
  _capturing = true;
  for (const level of /** @type {const} */ (['warn', 'error'])) {
    const orig = console[level].bind(console);
    console[level] = (...args) => {
      const first = typeof args[0] === 'string' ? args[0] : '';
      if (WARN_PREFIXES.some((p) => first.startsWith(p))) {
        _warns.push({ at: Math.round(performance.now() / 1000), text: args.map(argText).join(' ').slice(0, 240) });
        if (_warns.length > WARN_KEEP) _warns.shift();
      }
      orig(...args);
    };
  }
}

function argText(a) {
  if (typeof a === 'string') return a;
  if (a instanceof Error) return a.message;
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

/** GPU y extensiones (una vez por renderer). @type {WeakMap<object, any>} */
const _gpu = new WeakMap();
/** LINK_STATUS por programa (cada programa se mira una vez). @type {WeakMap<object, boolean>} */
const _linked = new WeakMap();

function gpuInfo(renderer) {
  if (!renderer) return { gpu: '?', webgl2: false, parallelCompile: false, floatColor: false };
  if (_gpu.has(renderer)) return _gpu.get(renderer);
  const gl = renderer?.getContext?.();
  let info = { gpu: '?', webgl2: false, parallelCompile: false, floatColor: false };
  if (gl?.getParameter) {
    const dbg = gl.getExtension?.('WEBGL_debug_renderer_info');
    const ext = gl.getSupportedExtensions?.() || [];
    info = {
      gpu: String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
      webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
      parallelCompile: ext.includes('KHR_parallel_shader_compile'),
      floatColor: ext.includes('EXT_color_buffer_float')
    };
  }
  _gpu.set(renderer, info);
  return info;
}

/** Nombres de los programas de la GPU que no enlazaron (WebGL; cada programa se mira una vez). */
function unlinkedPrograms(renderer) {
  const gl = renderer?.getContext?.();
  const progs = renderer?.info?.programs;
  if (!gl?.getProgramParameter || !Array.isArray(progs)) return [];
  const bad = [];
  for (const p of progs) {
    if (!p?.program) continue;
    if (!_linked.has(p.program)) _linked.set(p.program, gl.getProgramParameter(p.program, gl.LINK_STATUS) !== false);
    if (!_linked.get(p.program)) bad.push(p.name || p.type || '?');
  }
  return bad;
}

const finite = (m) => Boolean(m?.elements?.every(Number.isFinite));
const r2 = (x) => (typeof x === 'number' ? Math.round(x * 100) / 100 : x);

/**
 * Estado de la primera persona para el panel y para copiar.
 * @param {{ renderer: any, localPlayer: any, droneControl?: any, quality?: string }} deps
 * @param {number} [now] ms (performance.now)
 */
export function fpDiagSnapshot({ renderer, localPlayer: pl, droneControl, quality }, now = performance.now()) {
  const rig = pl?.fpRig;
  const gl = renderer?.getContext?.();
  const size = renderer?.getSize ? renderer.getSize({ x: 0, y: 0, set(x, y) { this.x = x; this.y = y; return this; } }) : null;
  const win = typeof window !== 'undefined' ? window : /** @type {any} */ ({});
  const snap = {
    motor: {
      backend: renderer?.userData?.backend ?? '?',
      ...gpuInfo(renderer),
      contextoPerdido: Boolean(gl?.isContextLost?.()),
      checkShaderErrors: renderer?.debug?.checkShaderErrors ?? null,
      calidad: quality ?? null,
      escala: r2(renderer?.userData?.renderScale ?? 1),
      ventana: `${win.innerWidth}x${win.innerHeight} @${r2(win.devicePixelRatio)}`,
      lienzo: size ? `${size.x}x${size.y}` : '?'
    },
    jugador: pl
      ? {
          vivo: pl.alive,
          estado: pl.state,
          camara: pl.cameraMode,
          vista: pl.viewMode,
          nadando: Boolean(pl.isSwimming),
          baile: pl.emoteId || null,
          conduciendo: Boolean(pl.isDriving?.()),
          m2: Boolean(pl.isMountFp?.()),
          dron: droneControl ? `${droneControl.isControlling?.() ? 'manejando' : 'no'}${droneControl.viewOnDrone?.() ? ', vista en el dron' : ''}` : '?',
          miraConMascara: Boolean(rig?.scopeOverlay)
        }
      : null,
    arma: null,
    cola: null,
    banderas: null,
    camaraArma: null,
    programasSinEnlazar: unlinkedPrograms(renderer),
    avisos: _warns.map((w) => `${w.at}s ${w.text}`)
  };
  if (!rig) return snap;
  const key = rig.packKeyOf(rig.currentWeapon);
  const pa = rig.packArms;
  snap.arma = {
    ranura: rig.currentWeapon,
    pack: key,
    estadoPack: key ? rig.packStatus(key) : null,
    dibujado: rig._fpView,
    manoVaciaS: r2((rig._waitMs || 0) / 1000),
    pivote: rig.pivot.visible,
    packEnMano: rig.activePack?.key ?? null,
    brazosPack: pa ? 'ok' : `${rig.armsStatus()}${rig._packArmsFails ? ` x${rig._packArmsFails}` : ''}`,
    brazosSoldado: Boolean(rig.arms),
    mallasVisibles: countVisible(rig)
  };
  const building = [...rig._building];
  const stuck = building.length >= 2 && building.every((b) => now - (b.phaseAt || now) > DIAG_STUCK_MS);
  snap.cola = {
    interbloqueo: stuck,
    construyendo: building.map((b) => `${b.key} (prio ${rig.buildPrioOf(b)}, ${b.phase || '?'} ${r2((now - (b.phaseAt || now)) / 1000)} s, total ${r2((now - (b.startAt || now)) / 1000)} s)`),
    enCola: rig._buildQueue.map((b) => b.key),
    packs: [...rig.packs].map(([k, e]) =>
      `${k}: ${e.rig ? 'ok' : e.failed ? `fallo x${e.fails}${Number.isFinite(e.retryAt) ? `, reintento en ${Math.max(0, Math.round((e.retryAt - now) / 1000))} s` : ''}` : 'cargando'}`
    ),
    rotos: [...(rig._linkFailed || [])],
    ultimas: rig.buildLog.slice(-3).map((t) => `${t.key} ${t.total} ms`)
  };
  snap.banderas = {
    healHide: rig.healHide,
    healLower: r2(rig.healLower),
    interactHide: Boolean(rig.interactHide),
    interactLower: r2(rig.interactLower || 0),
    manosConducir: Boolean(rig._driveArmsShown),
    salidaConducir: r2(rig._driveExit),
    lanzando: Boolean(rig.throwPlan)
  };
  const cam = rig.camera;
  snap.camaraArma = {
    aspecto: r2(cam.aspect),
    fov: r2(cam.fov),
    near: cam.near,
    far: cam.far,
    capas: cam.layers.mask,
    nanProyeccion: !finite(cam.projectionMatrix),
    nanArma: !finite(rig.pivot.matrixWorld)
  };
  return snap;
}

function countVisible(rig) {
  let n = 0;
  rig.camera.traverseVisible((o) => {
    if (o.isMesh && o.layers.test(rig.camera.layers)) n++;
  });
  return n;
}

/** Texto del panel (una línea por apartado). */
export function formatFpDiag(snap) {
  const line = (title, obj) =>
    obj ? `${title}: ${Object.entries(obj).map(([k, v]) => `${k}=${Array.isArray(v) ? `[${v.join('; ')}]` : v}`).join('  ')}` : `${title}: -`;
  const out = [];
  if (snap.cola?.interbloqueo) out.push('*** INTERBLOQUEO? dos construcciones paradas más de 10 s ***');
  out.push('DIAGNÓSTICO PRIMERA PERSONA (F9 cierra, Mayús+F9 copia)');
  out.push(line('motor', snap.motor));
  out.push(line('jugador', snap.jugador));
  out.push(line('arma', snap.arma));
  out.push(line('cola', snap.cola));
  out.push(line('banderas', snap.banderas));
  out.push(line('cámara del arma', snap.camaraArma));
  out.push(`programas sin enlazar: ${snap.programasSinEnlazar.length ? snap.programasSinEnlazar.join(', ') : 'ninguno'}`);
  out.push('avisos:');
  for (const w of snap.avisos) out.push(`  ${w}`);
  return out.join('\n');
}

/** Copia texto al portapapeles (en la LAN por http no hay navigator.clipboard: se usa un textarea). */
function copyText(text) {
  if (navigator.clipboard?.writeText && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => copyFallback(text));
  return Promise.resolve(copyFallback(text));
}
function copyFallback(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {}
  ta.remove();
  return ok;
}

/**
 * Panel de diagnóstico (?diag o F9). Cerrado: solo el oyente de F9.
 * @param {{ renderer: any, localPlayer: any, droneControl?: any, getQuality?: () => string }} deps
 */
export function installFpDiag({ renderer, localPlayer, droneControl, getQuality }) {
  /** @type {HTMLDivElement | null} */
  let root = null;
  /** @type {HTMLPreElement | null} */
  let pre = null;
  let timer = 0;
  const snapshot = () => fpDiagSnapshot({ renderer, localPlayer, droneControl, quality: getQuality?.() });

  function refresh() {
    const snap = snapshot();
    if (pre) pre.textContent = formatFpDiag(snap);
    if (root) root.style.borderColor = snap.cola?.interbloqueo ? '#ff4d4d' : '#3a3';
  }
  function copy() {
    const text = JSON.stringify(snapshot(), null, 2);
    copyText(text).then((ok) => {
      if (pre) pre.textContent = `${ok ? 'Copiado al portapapeles' : 'No se pudo copiar: haz una captura de pantalla'}\n\n${pre.textContent}`;
    });
  }
  function open() {
    if (!root) {
      root = document.createElement('div');
      root.id = 'fp-diag';
      root.style.cssText =
        'position:fixed;right:8px;top:8px;z-index:10000;max-width:min(760px,60vw);max-height:90vh;overflow:auto;padding:8px 10px;' +
        'background:rgba(0,0,0,.82);color:#d8f5dc;border:2px solid #3a3;border-radius:6px;font:12px/1.4 ui-monospace,Consolas,monospace';
      const btn = document.createElement('button');
      btn.textContent = 'Copiar';
      btn.style.cssText = 'float:right;margin:0 0 6px 8px;font:inherit;cursor:pointer';
      btn.addEventListener('click', copy);
      pre = document.createElement('pre');
      pre.style.cssText = 'margin:0;white-space:pre-wrap;word-break:break-word';
      root.append(btn, pre);
      document.body.appendChild(root);
    }
    root.style.display = '';
    refresh();
    clearInterval(timer);
    timer = setInterval(refresh, 500);
  }
  function close() {
    clearInterval(timer);
    timer = 0;
    if (root) root.style.display = 'none';
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== 'F9' || e.repeat) return;
      e.preventDefault();
      if (e.shiftKey) {
        if (!timer) open();
        copy();
      } else if (timer) close();
      else open();
    },
    true
  );
  if (new URLSearchParams(window.location.search).has('diag')) open();
  return { open, close, snapshot };
}
