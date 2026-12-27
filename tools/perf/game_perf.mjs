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
// Por escenario también: llamadas de dibujo y triángulos por fotograma (las de la sombra aparte), tiempo de CPU del hilo
// principal (callbacks de requestAnimationFrame) frente al del fotograma, y memoria (montón de JS, geometrías y
// texturas de three, y memoria de los procesos de Chrome) en la sala, al aterrizar y al final.
//   GAME_PERF_CLASSIC=0: sin los 11 escenarios clásicos. GAME_PERF_NEW=0: sin los nuevos (cámara fija en el árbol, un
//   puente, regalos, drones, humo de granada, de espaldas a los muñecos). GAME_PERF_BOTS=0: sin la partida con 8 bots.
//   GAME_PERF_SHOTS=<carpeta>: capturas de cada escenario de cámara fija (prefijo GAME_PERF_SHOT_TAG).
//   GAME_PERF_SEED=<n>: el servidor arranca con Math.random fijo (mismo mapa en cada ejecución que lo arranque).
//   GAME_PERF_DYNAMIC=1: sin ?resfija, con el gobernador de fotograma (cada escenario guarda sus escalones en gov).
import { chromium } from '@playwright/test'; // (dependencia del repo; playwright a secas solo viene con ella)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] || 'game_perf.json';
const calidad = process.argv[3] || 'auto';
const reps = Number(process.argv[4] || 1);
const PORT = Number(process.env.PORT || 3106);
/** Bots de la partida de botsMatch: 8, o GAME_PERF_BOT_COUNT (más de 8 pide al servidor MAX_BOTS, que esta herramienta le pasa). */
const BOT_COUNT = Math.max(0, Math.floor(Number(process.env.GAME_PERF_BOT_COUNT ?? 8)) || 0);
const W = Number(process.env.SHOT_W || 1366);
const H = Number(process.env.SHOT_H || 768);

const health = async () => { try { return (await fetch(`http://localhost:${PORT}/health`)).ok; } catch { return false; } };
let server = null;
if (!(await health())) {
  const env = { ...process.env, PORT: String(PORT) };
  if (BOT_COUNT > 8 && !env.MAX_BOTS) env.MAX_BOTS = String(BOT_COUNT); // server/room/constants.js
  delete env.NO_COLOR;
  // GAME_PERF_SEED: Math.random del servidor con semilla fija (tools/perf/seed_random.mjs): mismo mapa y botín
  const pre = process.env.GAME_PERF_SEED ? ['--import', new URL('./seed_random.mjs', import.meta.url).href] : [];
  server = spawn(process.execPath, [...pre, 'server/index.js'], { env, stdio: 'ignore' });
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

/** p50/p95 de una serie (null si está vacía). */
function pct(xs) {
  if (!xs?.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  return { p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), avg: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1), max: +s[s.length - 1].toFixed(1) };
}

/** Trabajo por fotograma de un tramo: CPU del hilo principal, llamadas de dibujo y triángulos (sin y con sombra). */
function frameWork(r) {
  const noShadow = []; const withShadow = []; const tris = [];
  for (let i = 0; i < r.calls.length; i++) {
    if (r.calls[i] <= 0) continue;
    (r.shadow[i] > 0 ? withShadow : noShadow).push(r.calls[i]);
    tris.push(r.tris[i]);
  }
  const cpu = pct(r.cpu);
  const frame = pct(r.d);
  return {
    cpuMs: cpu, callsSinSombra: pct(noShadow), callsConSombra: pct(withShadow), shadowCalls: pct(r.shadow.filter((x) => x > 0)),
    trisK: pct(tris.map((t) => t / 1000)),
    // Límite probable: CPU si el hilo principal ocupa > 75 % del fotograma (p50)
    limit: cpu && frame ? (cpu.p50 > 0.75 * frame.p50 ? 'CPU' : 'GPU/espera') : null
  };
}

/**
 * Cámara fija para los escenarios nuevos: la cámara (y el "espectador" de los repartos por distancia del mundo: botín,
 * vegetación, sombra) se ponen en una pose dada sin mover al jugador; el arma en mano no se dibuja mientras tanto (es la
 * misma antes y después). Drones de mentira (solo en el cliente) en window.__perfDrones.
 */
async function installPerfCam(page) {
  await page.evaluate(() => {
    if (window.__perfCamInstalled) return;
    window.__perfCamInstalled = true;
    const { localPlayer: lp, camera: cam, world: w } = window.__cocoro;
    window.__perfCam = null;
    window.__perfDrones = [];
    const lpu = lp.update;
    lp.update = function (...a) {
      const r = lpu.apply(this, a);
      const pc = window.__perfCam;
      if (pc) { cam.position.set(pc.x, pc.y, pc.z); cam.lookAt(pc.tx, pc.ty, pc.tz); cam.updateMatrixWorld(); }
      return r;
    };
    const rv = lp.renderViewmodel;
    lp.renderViewmodel = function (...a) { return window.__perfCam ? undefined : rv.apply(this, a); };
    const wu = w.update;
    w.update = function (dt, t, p, s, v) { return wu.call(this, dt, t, p, s, window.__perfCam || v); };
    const wrb = w.updateRenderBudget;
    w.updateRenderBudget = function (v, c, dt) { return wrb.call(this, window.__perfCam || v, c, dt); };
    // window.__perfHideAvatars: todos los soldados remotos ocultos (para aislar lo que cuestan fuera de cámara)
    const net = window.__cocoro.net;
    const ui = net.updateInterpolation;
    net.updateInterpolation = function (...a) {
      const r = ui.apply(this, a);
      if (window.__perfHideAvatars) for (const e of this.remotePlayers.values()) e.avatar.root.visible = false;
      return r;
    };
    const sd = w.syncDrones;
    w.syncDrones = function (list) { return sd.call(this, [...(list || []), ...window.__perfDrones]); };
  });
}

/** Poses de cámara de los escenarios nuevos (con el mapa de la partida). */
function perfPoses() {
  const { world: w, localPlayer: lp, net } = window.__cocoro;
  const map = w.mapData;
  const H = (x, z) => (map.getTerrainHeightAt ? map.getTerrainHeightAt(x, z) : map.getGroundHeightAt(x, z, 999));
  const P = {};
  const T = map.christmasTree;
  if (T) {
    P.arbolCerca = { x: T.x + 42, y: T.y + 1.7, z: T.z + 12, tx: T.x, ty: T.y + 28, tz: T.z };
    const fx = T.x + 300 * 0.8; const fz = T.z + 300 * 0.6;
    P.arbolLejos = { x: fx, y: Math.max(H(fx, fz), T.y) + 20, z: fz, tx: T.x, ty: T.y + 45, tz: T.z };
  }
  const b = map.bridges?.[0];
  if (b) {
    P.puenteEncima = { x: b.x - b.spanHalf + 1.5, y: b.deckY + 1.7, z: b.z, tx: b.x + 12, ty: b.deckY + 1.2, tz: b.z };
    P.puenteLejos = { x: b.x + 6, y: b.deckY + 7, z: b.z - 75, tx: b.x, ty: b.deckY, tz: b.z };
  }
  const gifts = [...w.lootItemsData.values()].filter((i) => i.type === 'gift' && !i.opened);
  let best = null; let bestN = -1;
  for (const g of gifts) {
    let n = 0;
    for (const o of gifts) if (Math.hypot(o.x - g.x, o.z - g.z) < 60) n++;
    if (n > bestN) { bestN = n; best = g; }
  }
  if (best) {
    P.regalosCerca = { x: best.x + 3.2, y: best.y + 1.7, z: best.z + 1.2, tx: best.x, ty: best.y + 0.3, tz: best.z };
    P.regalosZona = { x: best.x + 30, y: best.y + 18, z: best.z + 24, tx: best.x, ty: best.y, tz: best.z };
    P.regalosZona.n = bestN;
  }
  const gy = H(lp.x, lp.z);
  P.drones = [
    { id: 'perf-atlas', type: 'atlas', x: lp.x, y: gy + 7, z: lp.z + 8, yaw: 0.6 },
    { id: 'perf-halcon', type: 'halcon', x: lp.x + 26, y: gy + 22, z: lp.z + 34, yaw: 2.2 }
  ];
  P.dronCerca = { x: lp.x + 2.4, y: gy + 7.6, z: lp.z + 5.2, tx: lp.x, ty: gy + 7, tz: lp.z + 8 };
  P.dronesLejos = { x: lp.x - 45, y: gy + 12, z: lp.z - 40, tx: lp.x + 13, ty: gy + 15, tz: lp.z + 21 };
  const dummies = [...net.remotePlayers.values()].filter((e) => e.alive && e.avatar?.root);
  if (dummies.length) {
    let cx = 0; let cz = 0; let cy = 0;
    for (const e of dummies) { cx += e.avatar.root.position.x; cy += e.avatar.root.position.y; cz += e.avatar.root.position.z; }
    cx /= dummies.length; cy /= dummies.length; cz /= dummies.length;
    let dx = lp.x - cx; let dz = lp.z - cz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    P.muñecosEspalda = { x: cx + dx * 14, y: cy + 1.7, z: cz + dz * 14, tx: cx + dx * 40, ty: cy + 1.5, tz: cz + dz * 40, n: dummies.length };
    P.muñecosFrente = { x: cx + dx * 14, y: cy + 1.7, z: cz + dz * 14, tx: cx, ty: cy + 1, tz: cz, n: dummies.length };
  }
  return P;
}

/**
 * Mallas y lotes del contenido del evento (para ver el efecto del fundido): árbol (mallas, luces que titilan, estrellas),
 * puentes (mallas por tramo), regalos (lotes instanciados y sus llamadas) y drones.
 */
function structStats() {
  const w = window.__cocoro.world;
  const meshes = (o) => { let n = 0; o?.traverse((c) => { if (c.isMesh) n++; }); return n; };
  const tree = (w.eraModels || []).find((m) => /arbol_navidad/.test(m.name));
  const anim = w.christmasTreeAnim;
  return {
    arbolMallas: meshes(tree), arbolLuces: anim?.lights?.length ?? null, arbolEstrellas: anim?.stars?.length ?? null,
    arbolNiveles: tree?.levels?.length ?? 1,
    puentes: (w.bridgeSections || []).map((secs) => secs.map((m) => m.length)),
    regalos: [...(w.lootItemsData?.values() || [])].filter((i) => i.type === 'gift').length,
    regalosLotes: w.giftBatcher ? w.giftBatcher.batches.size : null, regalosLlamadas: w.giftBatcher?.drawCalls ?? null,
    drones: [...(w.dronesById?.values() || [])].map((e) => meshes(e.root)),
    // Esfera de recorte de la malla con piel de un muñeco frente a su posición (la esfera tiene que envolverlo)
    esferaSoldado: (() => {
      const e = [...window.__cocoro.net.remotePlayers.values()].find((x) => x.alive);
      let sk = null;
      e?.avatar.root.traverse((o) => { if (o.isSkinnedMesh && !sk) sk = o; });
      if (!sk) return null;
      sk.updateMatrixWorld(true);
      const T = window.__cocoro.THREE;
      const sph = (sk.boundingSphere || sk.geometry.boundingSphere).clone().applyMatrix4(sk.matrixWorld);
      const box = new T.Box3().setFromObject(sk, true);
      const root = e.avatar.root.position;
      return { culled: sk.frustumCulled, radio: +sph.radius.toFixed(2), centroAlPie: +sph.center.distanceTo(root).toFixed(2), alto: +(box.max.y - box.min.y).toFixed(2), cubre: sph.containsPoint(box.min) && sph.containsPoint(box.max) };
    })()
  };
}

/** Escenarios nuevos: árbol, puente, regalos, drones, humo de granada y muñecos de espaldas/de frente. */
async function newScenarios({ page, scenario, set, wait }) {
  await installPerfCam(page);
  const shots = process.env.GAME_PERF_SHOTS;
  const tag = process.env.GAME_PERF_SHOT_TAG || 'shot';
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const P = await page.evaluate(perfPoses);
  const struct = await page.evaluate(structStats);
  console.log(`  contenido del evento: ${JSON.stringify(struct)}`);
  console.log(`  poses: ${JSON.stringify(Object.fromEntries(Object.entries(P).map(([k, v]) => [k, v.n ?? (Array.isArray(v) ? v.length : 1)])))}`);
  const fixed = async (name, key, shot) => {
    if (!P[key]) { console.log(`  (sin ${key})`); return; }
    await page.evaluate((p) => { window.__perfCam = p; }, P[key]);
    await wait(2500); // asentarse: streaming de vegetación y pasto, subidas a la GPU
    await scenario(`${name}${P[key].n ? ` (${P[key].n})` : ''}`, async () => {}, 5000);
    // Con poca RAM la captura puede tardar: no tumba la ejecución si falla
    if (shots && shot) await page.screenshot({ path: path.join(shots, `${tag}_${shot}.png`), timeout: 120000 }).catch((e) => console.log(`  (sin captura ${shot}: ${String(e?.message || e).slice(0, 80)})`));
  };
  await fixed('árbol de cerca (42 m)', 'arbolCerca', 'arbol_cerca');
  await fixed('árbol de lejos (300 m)', 'arbolLejos', 'arbol_lejos');
  await fixed('encima de un puente', 'puenteEncima', 'puente_cerca');
  await fixed('puente de lejos (75 m)', 'puenteLejos', 'puente_lejos');
  await fixed('regalos de cerca', 'regalosCerca', 'regalos_cerca');
  await fixed('zona de regalos (vista alta)', 'regalosZona', 'regalos_lejos');
  await page.evaluate((d) => { window.__perfDrones = d; window.__cocoro.world.syncDrones([]); }, P.drones);
  await wait(500);
  await fixed('dron de cerca', 'dronCerca', 'dron_cerca');
  await fixed('drones de lejos', 'dronesLejos', 'dron_lejos');
  struct.dronesEnVuelo = (await page.evaluate(structStats)).drones;
  await page.evaluate(() => { window.__perfDrones = []; window.__cocoro.world.syncDrones([]); });
  await fixed('de espaldas a los muñecos', 'muñecosEspalda', null);
  // La misma pose sin dibujar ningún soldado: la diferencia es lo que cuestan los muñecos que no se ven
  await page.evaluate(() => { window.__perfHideAvatars = true; });
  await fixed('de espaldas, muñecos ocultos (referencia)', 'muñecosEspalda', null);
  await page.evaluate(() => { window.__perfHideAvatars = false; });
  await fixed('mirando a los muñecos', 'muñecosFrente', 'munecos_frente');
  await page.evaluate(() => { window.__perfCam = null; });
  await wait(1500);
  // Dentro del humo de una granada (16 s): se mide después de que crece (2.5 s)
  await set(() => {
    const lp = window.__cocoro.localPlayer;
    window.__cocoro.explosivesFx.addArea({ id: 'perf-humo', kind: 'smoke', x: lp.x, y: lp.y, z: lp.z + 1.5, r: 7.5, durationMs: 16000 });
  });
  await wait(2800);
  await scenario('dentro del humo de granada', async () => {}, 5000);
  await wait(9000);
  return struct;
}

/**
 * Partida normal con bots (sin muñecos): de vuelta a la sala, empezar, medir en el avión (todos a bordo y cerca: el
 * peor caso de personajes a la vista), saltar y medir ya en el suelo.
 */
async function botsMatch({ page, scenario, wait }) {
  await page.evaluate(() => { window.__perfCam = null; window.__cocoro.net.socket.emit('reset_lobby'); });
  await page.waitForFunction(() => window.__cocoro.localPlayer.state === 'lobby' || !window.__cocoro.localPlayer.active, null, { timeout: 20000 }).catch(() => {});
  await wait(3000);
  for (let i = 0; i < 10; i++) {
    await page.evaluate((n) => window.__cocoro.net.startGame({ autoFillBots: false, botCount: n }), BOT_COUNT);
    const ok = await page.waitForFunction(() => { const s = window.__cocoro?.localPlayer?.state; return s && s !== 'lobby'; }, null, { timeout: 4000 }).then(() => true, () => false);
    if (ok) break;
  }
  // En el avión, recién empezada: los bots saltan poco a poco, así que se mide enseguida
  const inPlane = await page.waitForFunction(() => window.__cocoro.localPlayer.state === 'plane', null, { timeout: 60000 }).then(() => true, () => false);
  if (inPlane) {
    await wait(1500);
    const aboard = await page.evaluate(() => [...window.__cocoro.net.remotePlayers.values()].filter((e) => e.alive && e.state === 'plane').length);
    await scenario(`en el avión con ${BOT_COUNT} bots (${aboard} a bordo)`, async () => {}, 5000);
  }
  for (let i = 0; i < 300; i++) {
    const st = await page.evaluate(() => window.__cocoro.localPlayer.state);
    if (st === 'ground') break;
    if (i % 4 === 1) await page.keyboard.press('KeyF').catch(() => {});
    if (i % 4 === 3) await page.keyboard.press('Space').catch(() => {});
    await page.waitForTimeout(500);
  }
  await wait(4000);
  const n = await page.evaluate(() => [...window.__cocoro.net.remotePlayers.values()].filter((e) => e.alive).length);
  await scenario(`partida con ${BOT_COUNT} bots (${n} vivos)`, async () => {}, 8000);
}

let currentBrowser = null;
async function runOnce(rep) {
  const browser = (currentBrowser = await chromium.launch({
    channel: 'chrome', headless: !process.env.GAME_PERF_HEADED,
    args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required']
  }));
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(`CONSOLE ${m.text()}`); });
  // Registro de fotogramas (marca de tiempo de cada requestAnimationFrame) y tareas largas, desde antes del juego
  await page.addInitScript(() => {
    const N = 1 << 18;
    const fr = (window.__fr = {
      ts: new Float64Array(N), n: 0, long: [], slow: [], progs: [],
      // Trabajo de cada fotograma (índice del fotograma que empezó en ts[i]): CPU de todos los callbacks de rAF,
      // llamadas de dibujo y triángulos de todos los render() y llamadas del pase de sombras
      cpu: new Float32Array(N), calls: new Float32Array(N), tris: new Float32Array(N), shadow: new Float32Array(N),
      curCpu: 0, curCalls: 0, curTris: 0, curShadow: 0
    });
    // CPU del hilo principal por fotograma: se envuelven todos los callbacks de requestAnimationFrame
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => {
      const a = performance.now();
      try { cb(t); } finally { fr.curCpu += performance.now() - a; }
    });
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
        // Llamadas y triángulos de cada render() (three los pone a cero al empezar cada uno) y los de la sombra
        const render = r.render;
        r.render = function (sc, cam) {
          const v = render.call(this, sc, cam);
          fr.curCalls += r.info.render.calls;
          fr.curTris += r.info.render.triangles;
          return v;
        };
        const sm = r.shadowMap;
        const smRender = sm.render;
        sm.render = function (...args) {
          const before = r.info.render.calls;
          const v = smRender.apply(this, args);
          fr.curShadow += r.info.render.calls - before;
          return v;
        };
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
    // Este callback va primero en cada fotograma (se registró antes que el juego): cierra el trabajo del anterior
    const loop = (t) => {
      if (fr.n > 0 && fr.n <= fr.ts.length) {
        const i = fr.n - 1;
        fr.cpu[i] = fr.curCpu; fr.calls[i] = fr.curCalls; fr.tris[i] = fr.curTris; fr.shadow[i] = fr.curShadow;
      }
      fr.curCpu = 0; fr.curCalls = 0; fr.curTris = 0; fr.curShadow = 0;
      if (fr.n < fr.ts.length) fr.ts[fr.n++] = t;
      watch();
      raf(loop);
    };
    raf(loop);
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
  /** Memoria: montón de JS, recursos de three y procesos de Chrome (CDP SystemInfo + Get-Process). */
  async function memory(label) {
    const page1 = await page.evaluate(() => {
      const r = window.__cocoro?.renderer;
      return {
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
        geometries: r?.info.memory.geometries ?? null, textures: r?.info.memory.textures ?? null, programs: r?.info.programs?.length ?? null
      };
    });
    let procs = null;
    try {
      const bcdp = await browser.newBrowserCDPSession();
      const info = await bcdp.send('SystemInfo.getProcessInfo');
      const ids = info.processInfo.map((p) => p.id).filter((id) => id > 0);
      const types = new Map(info.processInfo.map((p) => [p.id, p.type]));
      const ps = await new Promise((res) => {
        const ch = spawn('powershell', ['-NoProfile', '-Command', `Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue | Select-Object Id,WorkingSet64,PrivateMemorySize64 | ConvertTo-Json -Compress`]);
        let o = ''; ch.stdout.on('data', (d) => { o += d; }); ch.on('close', () => res(o));
      });
      const rows = [].concat(JSON.parse(ps || '[]'));
      procs = { totalWsMB: 0, totalPrivMB: 0, byType: {} };
      for (const row of rows) {
        const t = types.get(row.Id) || '?';
        const ws = row.WorkingSet64 / 1048576; const pm = row.PrivateMemorySize64 / 1048576;
        procs.totalWsMB += ws; procs.totalPrivMB += pm;
        procs.byType[t] = procs.byType[t] || { wsMB: 0, privMB: 0 };
        procs.byType[t].wsMB = +(procs.byType[t].wsMB + ws).toFixed(0); procs.byType[t].privMB = +(procs.byType[t].privMB + pm).toFixed(0);
      }
      procs.totalWsMB = +procs.totalWsMB.toFixed(0); procs.totalPrivMB = +procs.totalPrivMB.toFixed(0);
      await bcdp.detach();
    } catch (e) { procs = { error: String(e?.message || e) }; }
    const m = { label, ...page1, procs };
    console.log(`  memoria ${label}: ${JSON.stringify(m)}`);
    return m;
  }
  // GAME_PERF_PROFILE=1: perfil de CPU de toda la sesión (muestreo cada 1 ms) para atribuir los fotogramas largos
  const profiling = Boolean(process.env.GAME_PERF_PROFILE);
  if (profiling) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
    await cdp.send('Profiler.start');
  }

  const tOpen = Date.now();
  const q = calidad === 'auto' ? 'calidad=auto' : `calidad=${calidad}`;
  // GAME_PERF_DYNAMIC=1: sin ?resfija (con el gobernador de fotograma, para validarlo)
  await page.goto(`http://localhost:${PORT}/?debug&${process.env.GAME_PERF_DYNAMIC ? '' : 'resfija&'}${q}${process.env.GAME_PERF_QUERY ? `&${process.env.GAME_PERF_QUERY}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'desconocido';
  });
  // Navegador nuevo: la ventana de Novedades se abre sola y tapa la sala (ui/novedades.js). Se cierra en cuanto asoma;
  // puede salir antes o después de entrar a la sala, así que se vigila todo el rato
  const closeNews = async () => {
    const ok = page.locator('#lb-news-ok');
    if (await ok.isVisible().catch(() => false)) await ok.click({ timeout: 5000 }).catch(() => {});
  };
  const newsWatch = setInterval(() => { closeNews().catch(() => {}); }, 1500);
  await page.fill('#nickname-input', 'Perf').catch(() => {});
  // Con poca RAM la pantalla de carga puede tapar el botón más de 30 s: se espera hasta 3 min
  if (await page.locator('#btn-join-lobby').isVisible().catch(() => false)) await page.click('#btn-join-lobby', { timeout: 180000 });
  await page.waitForFunction(() => { const b = document.getElementById('btn-start-practice'); return b && !b.disabled && window.__boot?.marks?.cargaLista; }, null, { timeout: 180000 });
  const lobbyMs = Date.now() - tOpen;
  await page.waitForTimeout(2000);
  clearInterval(newsWatch);
  await closeNews();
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
  const mem = [await memory('sala')];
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
  mem.push(await memory('en el suelo'));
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
      const fr = window.__fr; const d = []; const at = []; const cpu = []; const calls = []; const tris = []; const shadow = [];
      for (let i = 1; i < fr.n; i++) {
        if (fr.ts[i] >= x && fr.ts[i] <= y) {
          d.push(fr.ts[i] - fr.ts[i - 1]); at.push(fr.ts[i - 1]);
          cpu.push(fr.cpu[i - 1]); calls.push(fr.calls[i - 1]); tris.push(fr.tris[i - 1]); shadow.push(fr.shadow[i - 1]);
        }
      }
      const r = window.__cocoro.renderer;
      return {
        d, at, cpu, calls, tris, shadow, long: fr.long.filter(([s]) => s >= x && s <= y),
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
        geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs?.length ?? null,
        gov: window.__cocoro.governor ? { gpu: window.__cocoro.governor.level.gpu, cpu: window.__cocoro.governor.level.cpu, targetMs: +window.__cocoro.governor.targetMs.toFixed(1), scale: window.__cocoro.upscaler?.scale } : null
      };
    }, [a, b]);
    const worst = r.d.map((v, i) => [v, r.at[i]]).filter(([v]) => v > 50).map(([v, t]) => [+v.toFixed(0), +(t - a).toFixed(0)]);
    scenarios.push({
      name, ...stats(r.d), ...frameWork(r), heapMB: r.heapMB, geometries: r.geometries, textures: r.textures, programs: r.programs, gov: r.gov,
      worst, long: r.long.map(([s, dur]) => [Math.round(s - a), dur]), window: [a, b]
    });
    console.log(`  ${name}: ${JSON.stringify(scenarios.at(-1))}`);
  }
  const set = (code) => page.evaluate(code);
  const sw = (id) => page.evaluate((w) => { const lp = window.__cocoro.localPlayer; lp.cameraMode = 'first'; lp.aimingZoom = false; lp.mouseDownLeft = false; lp.trySwitchWeapon(w); }, id);

  if (process.env.GAME_PERF_CLASSIC !== '0') {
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
  const slots = ['fists', 'pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'hmg_m2', 'rocket_launcher', 'javelin', 'throwable'];
  await scenario('cambiar por todas las ranuras', async () => {
    for (const s of slots) {
      if (s === 'throwable') await set(() => window.__cocoro.localPlayer.selectOrCycleThrowable());
      else await sw(s);
      await wait(700);
    }
  }, 500);
  await scenario('disparar con cada arma', async () => {
    for (const s of ['pistol', 'revolver', 'shotgun', 'smg', 'rifle', 'sniper', 'hmg_m2', 'javelin']) {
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
  }
  const struct = process.env.GAME_PERF_NEW !== '0' ? await newScenarios({ page, scenario, set, wait }) : null;
  mem.push(await memory('tras los escenarios'));
  if (process.env.GAME_PERF_BOTS !== '0') await botsMatch({ page, scenario, wait });
  if (process.env.GAME_PERF_BOTS !== '0') mem.push(await memory('partida con 8 bots'));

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
    // Lo mismo para cada escenario entero: en qué funciones se va la CPU (ms por fotograma del escenario)
    for (const sc of scenarios) {
      const a = (sc.window[0] + offset) * 1000; const b = (sc.window[1] + offset) * 1000;
      const incl = new Map(); const self = new Map(); const stacks = new Map(); let us = 0;
      for (let i = 0; i < profile.samples.length; i++) {
        if (times[i] < a || times[i] > b) continue;
        const dt = profile.timeDeltas[i + 1] ?? 0;
        us += dt;
        let id = profile.samples[i];
        const leaf = key(nodes.get(id));
        self.set(leaf, (self.get(leaf) || 0) + dt);
        const seen = new Set();
        const path = [];
        while (id != null) {
          const k = key(nodes.get(id));
          if (path.length < 7) path.push(k.replace(/ \S*$/, ''));
          if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) || 0) + dt); }
          id = parent.get(id);
        }
        // De dónde se llama a lo que más gasta: la función y sus seis llamadores (de dentro afuera)
        const st = path.join(' < ');
        stacks.set(st, (stacks.get(st) || 0) + dt);
      }
      const perFrame = (m, k) => [...m].sort((x, y) => y[1] - x[1]).slice(0, k).map(([f, c]) => `${(c / 1000 / Math.max(1, sc.frames)).toFixed(2)} ms ${f}`);
      sc.profile = { sampledMsPerFrame: +(us / 1000 / Math.max(1, sc.frames)).toFixed(1), inclusive: perFrame(incl, 60), self: perFrame(self, 40), stacks: perFrame(stacks, 60) };
    }
  }
  await browser.close();
  const res = {
    rep, calidad, qualityId, gpu, viewport: `${W}x${H}`,
    load: { lobbyMs, spawnMs, groundMs, totalBytes: total, byCat, bigFiles, boot },
    lobbyPreload: { ...stats(lobbyFrames.deltas), long: lobbyFrames.long },
    lobbyInteract, lobbyIdle, avatarWarm,
    practiceBurst: stats(burst), burstWorst: burst.filter((d) => d > 50).map((d) => +d.toFixed(0)),
    scenarios, mem, struct, programs, buildLog, hitches, slow: longFrames.slow, progs: longFrames.progs, marks: { spawn: Math.round(tSpawnPerf), ground: Math.round(tGroundPerf), built: Math.round(tBuiltPerf) }, errors
  };
  return res;
}

const results = [];
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
for (let i = 0; i < reps; i++) {
  console.log(`ejecución ${i + 1}/${reps} (${calidad})`);
  // Con poca RAM libre Chrome puede caerse a media ejecución: se reintenta una vez y el JSON se guarda tras cada una
  let r = null;
  for (let attempt = 0; attempt < 2 && !r; attempt++) {
    try {
      r = await runOnce(i);
    } catch (e) {
      await currentBrowser?.close().catch(() => {});
      console.log(`  ejecución ${i + 1} falló (intento ${attempt + 1}): ${String(e?.message || e).split(String.fromCharCode(10))[0]}`);
    }
  }
  if (!r) continue;
  console.log(JSON.stringify({ gpu: r.gpu, load: { ...r.load, bigFiles: undefined, boot: r.load.boot.marks }, lobbyPreload: r.lobbyPreload, practiceBurst: r.practiceBurst, burstWorst: r.burstWorst, errors: r.errors }));
  results.push(r);
  fs.writeFileSync(out, JSON.stringify(results, null, 1));
}
server?.kill();
