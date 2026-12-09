/* eslint-disable no-undef -- el código de page.evaluate corre en el navegador */
// tools/perf/game_perf.mjs
// Carga inicial y tiempos por fotograma del juego real en modo práctica, con la GPU de la máquina (Chrome por
// Playwright con ANGLE D3D11) y caché fría (navegador nuevo en cada ejecución).
// Uso: PORT=3106 node tools/perf/game_perf.mjs <salida.json> [calidad: auto|minima|baja|media|alta] [repeticiones]
//   El servidor se arranca solo si PORT no responde. SHOT_W/SHOT_H: ventana (por defecto 1366×768, DPR 1).
//   GAME_PERF_HEADED=1: con ventana. GAME_PERF_PROFILE=1: perfil de CPU y funciones de cada fotograma > 100 ms.
//   GAME_PERF_QUERY: más parámetros de la URL (p. ej. warmsincompilar).
// Mide: bytes por categoría (JS, armas GLB, packs de primera persona, texturas, sonidos...), tiempo hasta la sala y
// hasta aparecer (avión) y llegar al suelo; fotogramas de la sala mientras precarga los packs; y p50/p95/p99/máximo
// del tiempo entre fotogramas (requestAnimationFrame) en cada escenario de la práctica. Con ?resfija (sin resolución
// dinámica ni bajada automática de calidad) para comparar antes/después con la misma carga de píxeles.
import { chromium } from '@playwright/test'; // (dependencia del repo; playwright a secas solo viene con ella)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] || 'game_perf.json';
const calidad = process.argv[3] || 'auto';
const reps = Number(process.argv[4] || 1);
const PORT = Number(process.env.PORT || 3106);
const W = Number(process.env.SHOT_W || 1366);
const H = Number(process.env.SHOT_H || 768);

const health = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
let server = null;
if (!(await health())) {
  const env = { ...process.env, PORT: String(PORT) };
  delete env.NO_COLOR;
  server = spawn(process.execPath, ['server/index.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 120 && !(await health()); i++) await new Promise((r) => setTimeout(r, 250));
}

/** Categoría de una descarga por su ruta. */
function category(url) {
  const p = decodeURIComponent(new URL(url).pathname);
  if (/\/fp\//.test(p)) return 'packs primera persona';
  if (/\.(m?js)$/.test(p)) return 'JS';
  if (/\.wasm$/.test(p)) return 'wasm';
  if (/\/weapons\/.*\.glb$/.test(p)) return 'armas GLB';
  if (/\.(glb|gltf|bin)$/.test(p)) return 'otros modelos GLB';
  if (/\.(png|jpe?g|webp|ktx2|avif)$/.test(p)) return 'texturas/imágenes';
  if (/\.(ogg|mp3|wav|m4a|opus)$/.test(p)) return 'sonidos';
  if (/\.(json)$/.test(p) || p.startsWith('/api/')) return 'JSON';
  if (/\.(css|html?)$/.test(p) || p === '/') return 'HTML/CSS';
  if (/socket\.io/.test(p)) return 'socket.io';
  return 'otros';
}

/** p50/p95/p99/máximo y cuántos pasan de 50/100 ms. */
function stats(deltas) {
  if (!deltas.length) return null;
  const s = [...deltas].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  const sum = deltas.reduce((a, b) => a + b, 0);
  return {
    frames: s.length, fps: +(1000 * s.length / sum).toFixed(1),
    p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), p99: +q(0.99).toFixed(1), max: +s[s.length - 1].toFixed(1),
    over50: s.filter((d) => d > 50).length, over100: s.filter((d) => d > 100).length
  };
}

async function runOnce(rep) {
  const browser = await chromium.launch({
    channel: 'chrome', headless: !process.env.GAME_PERF_HEADED,
    args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required']
  });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(`CONSOLE ${m.text()}`); });
  // Registro de fotogramas (marca de tiempo de cada requestAnimationFrame) y tareas largas, desde antes del juego
  await page.addInitScript(() => {
    const fr = (window.__fr = { ts: new Float64Array(1 << 18), n: 0, long: [], slow: [], progs: [] });
    // Atribución sin perfil: primer uso de cada programa de la GPU (getUniforms espera a que enlace) y subidas de
    // textura lentas (> 12 ms), con su instante (performance.now)
    let glWrapped = false;
    const wrapProgram = (p) => {
      {
        fr.progs.push([Math.round(performance.now()), p.name || '?', String(p.cacheKey)]);
        const orig = p.getUniforms;
        const label = `${p.name || p.type || '?'} ${String(p.cacheKey).slice(0, 90)}`;
        p.getUniforms = function () {
          const a = performance.now(); const u = orig.call(this); const ms = performance.now() - a;
          if (ms > 12) fr.slow.push(['programa', label, Math.round(a), Math.round(ms)]);
          this.getUniforms = orig;
          return u;
        };
      }
    };
    const watch = () => {
      const r = window.__cocoro?.renderer;
      if (!r) return;
      if (!glWrapped) {
        glWrapped = true;
        // three añade cada programa nuevo con push (WebGLPrograms.acquireProgram): se envuelve al nacer
        const progs = r.info.programs || [];
        for (const p of progs) wrapProgram(p);
        progs.push = function (...ps) { for (const p of ps) wrapProgram(p); return Array.prototype.push.apply(this, ps); };
        // Dibujos lentos (> 12 ms: primer uso de un programa, subida de texturas) con el objeto y sus padres
        const rbd = r.renderBufferDirect;
        r.renderBufferDirect = function (cam, sc, geo, mat, obj, grp) {
          const a = performance.now(); const v = rbd.call(this, cam, sc, geo, mat, obj, grp); const ms = performance.now() - a;
          if (ms > 12) {
            const path = [];
            for (let o = obj; o && path.length < 6; o = o.parent) path.push(o.name || o.type);
            fr.slow.push(['dibujo', `${mat?.type}${mat?.name ? `(${mat.name})` : ''} ${mat?.transparent ? 'transp ' : ''}${obj?.isSkinnedMesh ? 'piel ' : ''}${path.join('<')}`, Math.round(a), Math.round(ms)]);
          }
          return v;
        };
        const gl = r.getContext();
        for (const fn of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexSubImage2D', 'generateMipmap']) {
          const o = gl[fn];
          if (!o) continue;
          gl[fn] = function (...args) {
            const a = performance.now(); const v = o.apply(this, args); const ms = performance.now() - a;
            if (ms > 12) {
              const src = args.find((x) => x && typeof x === 'object' && 'width' in x);
              fr.slow.push(['textura', `${fn} ${src ? `${src.width}x${src.height} ${src.constructor?.name}` : args.slice(2, 6).join('x')}`, Math.round(a), Math.round(ms)]);
            }
            return v;
          };
        }
      }
    };
    const loop = (t) => { if (fr.n < fr.ts.length) fr.ts[fr.n++] = t; watch(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) fr.long.push([Math.round(e.startTime), Math.round(e.duration)]); })
        .observe({ type: 'longtask', buffered: true });
    } catch { /* sin longtask (otro navegador): solo los fotogramas */ }
  });
  // Bytes por descarga (CDP: tamaño codificado de verdad, con cabeceras)
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  const reqs = new Map();
  cdp.on('Network.responseReceived', (e) => { const r = reqs.get(e.requestId) || {}; r.url = e.response.url; r.fromCache = e.response.fromDiskCache; reqs.set(e.requestId, r); });
  cdp.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId) || {}; r.bytes = e.encodedDataLength; r.end = e.timestamp; reqs.set(e.requestId, r); });
  // GAME_PERF_PROFILE=1: perfil de CPU de toda la sesión (muestreo cada 1 ms) para atribuir los fotogramas largos
  const profiling = Boolean(process.env.GAME_PERF_PROFILE);
  if (profiling) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
    await cdp.send('Profiler.start');
  }

  const tOpen = Date.now();
  const q = calidad === 'auto' ? 'calidad=auto' : `calidad=${calidad}`;
  await page.goto(`http://localhost:${PORT}/?debug&resfija&${q}${process.env.GAME_PERF_QUERY ? `&${process.env.GAME_PERF_QUERY}` : ''}`);
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'desconocido';
  });
  await page.fill('#nickname-input', 'Perf').catch(() => {});
  if (await page.locator('#btn-join-lobby').isVisible().catch(() => false)) await page.click('#btn-join-lobby');
  await page.waitForFunction(() => { const b = document.getElementById('btn-start-practice'); return b && !b.disabled && window.__boot?.marks?.cargaLista; }, null, { timeout: 180000 });
  const lobbyMs = Date.now() - tOpen;
  // Precarga de los packs en la sala (viewmodel.preloadPacks): hasta que termina
  await page.waitForFunction(() => window.__boot?.marks?.packs, null, { timeout: 180000 }).catch(() => {});
  // Sala: 8 s moviendo el ratón y pulsando teclas (el calentamiento de avatares espera) y después quieta hasta que acaba
  // (main.js startAvatarWarm): el peor fotograma del menú en cada tramo
  const lobbyFramesIn = (a, b) => page.evaluate(([x, y]) => {
    const fr = window.__fr; const d = [];
    for (let i = 1; i < fr.n; i++) if (fr.ts[i] >= x && fr.ts[i] <= y) d.push(fr.ts[i] - fr.ts[i - 1]);
    return d;
  }, [a, b]);
  const iA = await page.evaluate(() => performance.now());
  for (let k = 0; k < 160; k++) {
    await page.mouse.move(300 + ((k * 37) % 700), 200 + ((k * 23) % 400));
    if (k % 8 === 0) await page.keyboard.press('Shift');
    await page.waitForTimeout(50);
  }
  const iB = await page.evaluate(() => performance.now());
  await page.waitForFunction(() => window.__boot?.marks?.avatares, null, { timeout: 120000 }).catch(() => {});
  const iC = await page.evaluate(() => performance.now());
  await page.waitForTimeout(1500);
  const lobbyInteract = stats(await lobbyFramesIn(iA, iB));
  const lobbyIdle = stats(await lobbyFramesIn(iB, iC));
  const avatarWarm = await page.evaluate(() => window.__boot.avatarWarm);
  const boot = await page.evaluate(() => ({ marks: window.__boot.marks, fpPackBytes: window.__boot.fpPackBytes, avatarWarmMs: window.__boot.avatarWarmMs }));
  const lobbyEnd = await page.evaluate(() => performance.now());
  const qualityId = await page.evaluate(() => (localStorage.getItem('cocora.calidad') || 'auto'));
  const lobbyFrames = await page.evaluate(([a, b]) => {
    const fr = window.__fr; const d = [];
    for (let i = 1; i < fr.n; i++) if (fr.ts[i] >= a && fr.ts[i] <= b) d.push(fr.ts[i] - fr.ts[i - 1]);
    return { deltas: d, long: fr.long.filter(([s]) => s >= a && s <= b) };
  }, [boot.marks.cargaLista ?? 0, lobbyEnd]);

  // Práctica: clic (se reintenta: el primero puede llegar antes de ser anfitrión)
  const tClick = Date.now();
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => document.getElementById('btn-start-practice')?.click());
    const ok = await page.waitForFunction(() => { const s = window.__cocoro?.localPlayer?.state; return s && s !== 'lobby'; }, null, { timeout: 3000 }).then(() => true, () => false);
    if (ok) break;
  }
  const spawnMs = Date.now() - tClick;
  const tSpawnPerf = await page.evaluate(() => performance.now());
  for (let i = 0; i < 300; i++) {
    const st = await page.evaluate(() => window.__cocoro.localPlayer.state);
    if (st === 'ground') break;
    if (i % 4 === 1) await page.keyboard.press('KeyF').catch(() => {});
    if (i % 4 === 3) await page.keyboard.press('Space').catch(() => {});
    await page.waitForTimeout(500);
  }
  const groundMs = Date.now() - tClick;
  const tGroundPerf = await page.evaluate(() => performance.now());
  // Que terminen de construirse los rigs de la práctica (todas las armas a la vez)
  await page.waitForFunction(() => {
    const r = window.__cocoro.localPlayer.fpRig;
    return r._building.size === 0 && r._buildQueue.length === 0;
  }, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const tBuiltPerf = await page.evaluate(() => performance.now());
  const burst = await page.evaluate(([a, b]) => {
    const fr = window.__fr; const d = [];
    for (let i = 1; i < fr.n; i++) if (fr.ts[i] >= a && fr.ts[i] <= b) d.push(fr.ts[i] - fr.ts[i - 1]);
    return d;
  }, [tSpawnPerf, tBuiltPerf]);

  await page.evaluate(() => { const lp = window.__cocoro.localPlayer; lp.cameraMode = 'first'; lp.pitch = -0.04; lp.ensureSightState(); });
  const wait = (ms) => page.waitForTimeout(ms);
  const scenarios = [];
  async function scenario(name, fn, ms) {
    const a = await page.evaluate(() => performance.now());
    await fn();
    if (ms) await wait(ms);
    const b = await page.evaluate(() => performance.now());
    const r = await page.evaluate(([x, y]) => {
      const fr = window.__fr; const d = []; const at = [];
      for (let i = 1; i < fr.n; i++) if (fr.ts[i] >= x && fr.ts[i] <= y) { d.push(fr.ts[i] - fr.ts[i - 1]); at.push(fr.ts[i - 1]); }
      return { d, at, long: fr.long.filter(([s]) => s >= x && s <= y) };
    }, [a, b]);
    const worst = r.d.map((v, i) => [v, r.at[i]]).filter(([v]) => v > 50).map(([v, t]) => [+v.toFixed(0), +(t - a).toFixed(0)]);
    scenarios.push({ name, ...stats(r.d), worst, long: r.long.map(([s, dur]) => [Math.round(s - a), dur]) });
    console.log(`  ${name}: ${JSON.stringify(scenarios.at(-1))}`);
  }
  const set = (code) => page.evaluate(code);
  const sw = (id) => page.evaluate((w) => { const lp = window.__cocoro.localPlayer; lp.cameraMode = 'first'; lp.aimingZoom = false; lp.mouseDownLeft = false; lp.trySwitchWeapon(w); }, id);

  await sw('assault_rifle'); await wait(1500);
  await scenario('quieto (M4)', async () => {}, 5000);
  await scenario('caminando (M4)', () => set(() => { window.__cocoro.localPlayer.keys.KeyW = true; }), 5000);
  await set(() => { window.__cocoro.localPlayer.keys.KeyW = false; });
  await scenario('disparo automático (M4)', () => set(() => { const lp = window.__cocoro.localPlayer; lp.mouseDownLeft = true; lp.pendingShotPress = true; }), 3000);
  await set(() => { window.__cocoro.localPlayer.mouseDownLeft = false; });
  await wait(3500); // recarga automática o manual
  await set(() => { const lp = window.__cocoro.localPlayer; lp.sightChoice.assault_rifle = 'x4'; });
  await scenario('apuntando x4 (M4)', () => set(() => { window.__cocoro.localPlayer.aimingZoom = true; }), 5000);
  await set(() => { window.__cocoro.localPlayer.aimingZoom = false; });
  await wait(800);
  const slots = ['fists', 'pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'hmg_m2', 'rocket_launcher', 'javelin', 'mortar_60mm', 'tatuco', 'throwable'];
  await scenario('cambiar por todas las ranuras', async () => {
    for (const s of slots) {
      if (s === 'throwable') await set(() => window.__cocoro.localPlayer.selectOrCycleThrowable());
      else await sw(s);
      await wait(700);
    }
  }, 500);
  await scenario('disparar con cada arma', async () => {
    for (const s of ['pistol', 'revolver', 'shotgun', 'smg', 'rifle', 'sniper', 'hmg_m2', 'javelin', 'mortar_60mm', 'tatuco']) {
      await sw(s);
      await wait(700);
      await set(() => { window.__cocoro.localPlayer.pendingShotPress = true; });
      await wait(400);
      await set(() => window.__cocoro.localPlayer.tryReload());
      await wait(300);
    }
  }, 500);
  await sw('assault_rifle'); await wait(1200);
  await scenario('lanzar granada', async () => {
    await set(() => window.__cocoro.localPlayer.selectOrCycleThrowable());
    await wait(900);
    await set(() => window.__cocoro.localPlayer.startGrenadeCook('key'));
    await wait(500);
    await set(() => window.__cocoro.localPlayer.releaseGrenade('key'));
  }, 4000);
  await sw('rocket_launcher'); await wait(1500);
  await scenario('RPG disparo + recarga', async () => {
    await set(() => { window.__cocoro.localPlayer.pendingShotPress = true; });
    await wait(1200);
    await set(() => window.__cocoro.localPlayer.tryReload());
  }, 4500);
  await sw('lmg_m60'); await wait(1500);
  await scenario('M249 disparo + recarga', async () => {
    await set(() => { const lp = window.__cocoro.localPlayer; lp.mouseDownLeft = true; lp.pendingShotPress = true; });
    await wait(1500);
    await set(() => { const lp = window.__cocoro.localPlayer; lp.mouseDownLeft = false; lp.tryReload(); });
  }, 6500);
  await sw('fists'); await wait(900);
  await scenario('cuchillo: golpes seguidos', async () => {
    for (let i = 0; i < 6; i++) {
      await set(() => { window.__cocoro.localPlayer.pendingShotPress = true; });
      await wait(450);
    }
  }, 500);
  await scenario('curar (venda)', () => set(() => window.__cocoro.localPlayer.tryRequestHeal('bandage')), 4000);
  await sw('assault_rifle'); await wait(800);

  const programs = await page.evaluate(() => window.__cocoro.renderer.info.programs?.length ?? null);
  const buildLog = await page.evaluate(() => window.__cocoro.localPlayer.fpRig.buildLog).catch(() => null);
  // Bytes por categoría
  const byCat = {};
  let total = 0;
  for (const r of reqs.values()) {
    if (!r.url || r.bytes == null || r.url.startsWith('data:')) continue;
    const c = category(r.url);
    byCat[c] ??= { bytes: 0, files: 0 };
    byCat[c].bytes += r.bytes; byCat[c].files++;
    total += r.bytes;
  }
  const bigFiles = [...reqs.values()].filter((r) => r.url && r.bytes > 300000).sort((a, b) => b.bytes - a.bytes).slice(0, 25)
    .map((r) => [decodeURIComponent(new URL(r.url).pathname), r.bytes]);
  // Fotogramas > 100 ms de toda la sesión y, con perfil, qué funciones ocupaban la CPU en cada uno
  const longFrames = await page.evaluate(() => {
    const fr = window.__fr; const o = [];
    for (let i = 1; i < fr.n; i++) if (fr.ts[i] - fr.ts[i - 1] > 100) o.push([fr.ts[i - 1], fr.ts[i]]);
    return { o, now: performance.now(), slow: fr.slow, progs: fr.progs };
  });
  const hitches = longFrames.o.map(([a, b]) => ({ at: Math.round(a), ms: Math.round(b - a), slow: longFrames.slow.filter(([, , t]) => t >= a - 1 && t <= b) }));
  if (profiling) {
    const { profile } = await cdp.send('Profiler.stop');
    // Reloj del perfil (µs) → performance.now (ms): la última muestra es ~ahora
    let t = profile.startTime;
    const times = profile.timeDeltas.map((d) => (t += d));
    const offset = profile.endTime / 1000 - longFrames.now;
    const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
    const key = (n) => {
      const cf = n.callFrame;
      const file = cf.url ? cf.url.replace(/^.*\/(js|three|node_modules)\//, '$1/').replace(/\?.*$/, '') : '';
      return `${cf.functionName || '(anónima)'} ${file}:${cf.lineNumber + 1}`;
    };
    for (const h of hitches) {
      const a = (h.at + offset) * 1000; const b = (h.at + h.ms + offset) * 1000;
      const incl = new Map(); const self = new Map(); let n = 0;
      for (let i = 0; i < profile.samples.length; i++) {
        if (times[i] < a || times[i] > b) continue;
        n++;
        let id = profile.samples[i];
        const leaf = key(nodes.get(id));
        self.set(leaf, (self.get(leaf) || 0) + 1);
        const seen = new Set();
        while (id != null) { const k = key(nodes.get(id)); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) || 0) + 1); } id = parent.get(id); }
      }
      const top = (m, k) => [...m].sort((x, y) => y[1] - x[1]).slice(0, k).map(([f, c]) => `${(c / Math.max(1, n) * 100).toFixed(0)}% ${f}`);
      h.samples = n; h.inclusive = top(incl, 18); h.self = top(self, 8);
    }
  }
  await browser.close();
  const res = {
    rep, calidad, qualityId, gpu, viewport: `${W}x${H}`,
    load: { lobbyMs, spawnMs, groundMs, totalBytes: total, byCat, bigFiles, boot },
    lobbyPreload: { ...stats(lobbyFrames.deltas), long: lobbyFrames.long },
    lobbyInteract, lobbyIdle, avatarWarm,
    practiceBurst: stats(burst), burstWorst: burst.filter((d) => d > 50).map((d) => +d.toFixed(0)),
    scenarios, programs, buildLog, hitches, slow: longFrames.slow, progs: longFrames.progs, marks: { spawn: Math.round(tSpawnPerf), ground: Math.round(tGroundPerf), built: Math.round(tBuiltPerf) }, errors
  };
  return res;
}

const results = [];
for (let i = 0; i < reps; i++) {
  console.log(`ejecución ${i + 1}/${reps} (${calidad})`);
  const r = await runOnce(i);
  console.log(JSON.stringify({ gpu: r.gpu, load: { ...r.load, bigFiles: undefined, boot: r.load.boot.marks }, lobbyPreload: r.lobbyPreload, practiceBurst: r.practiceBurst, burstWorst: r.burstWorst, errors: r.errors }));
  results.push(r);
}
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(results, null, 1));
server?.kill();
