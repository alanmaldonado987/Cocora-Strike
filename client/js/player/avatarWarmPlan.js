// client/js/player/avatarWarmPlan.js
// Plan del calentamiento de los avatares de muestra en la sala (player/avatarWarmUp.js, main.js). Lógica sin navegador
// (se prueba en Node): qué se hace en cada tramo libre y en qué orden.
//  - Crear cada avatar (clonar el personaje, esqueleto, manos, armas) en su propio tramo, sin dibujar nada; ahí mismo se
//    piden en paralelo (compileAsync) los programas nuevos de sus piezas.
//  - Subir cada textura una vez, una por tramo (las del personaje: 1024², 20-90 ms en la Iris Xe).
//  - Dibujar una pieza por tramo y solo las que traen un programa que aún no se dibujó (firma partProgramKey): el primer
//    dibujo de un programa aún enlazaba 100-250 ms con ANGLE (D3D11); las demás piezas comparten programa.
//  - Tareas sueltas que trae el avatar (root.userData.warmTasks: p. ej. medir el apoyo de la mano de cada arma larga,
//    tpSupport.js), una por tramo y antes que sus texturas.
//  - Se puede parar (sale de la sala) y seguir; finish() acaba lo que falte cediendo entre pasos (al empezar la partida,
//    mientras la escena aún no se dibuja).

const MAP_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'gradientMap', 'bumpMap', 'lightMap', 'specularMap'];

/**
 * Firma de lo que decide el programa de una pieza (aproximada a la clave de programas de three): tipo de material y de
 * objeto (con piel, sprite...), qué mapas lleva, transparencia, caras, corte alfa, colores por vértice, morph, sombreado
 * plano, y la clave propia del material si la tiene. Dos piezas con la misma firma comparten programa.
 * @param {any} part
 * @returns {string}
 */
export function partProgramKey(part) {
  const m = part.material;
  const mats = Array.isArray(m) ? m : [m];
  const g = part.geometry;
  const kind = part.isSkinnedMesh ? 'skin' : part.isInstancedMesh ? 'inst' : part.isSprite ? 'sprite' : part.isLine ? 'line' : part.isPoints ? 'pts' : 'mesh';
  const morph = g?.morphAttributes ? Object.keys(g.morphAttributes).join('+') : '';
  return mats
    .map((x) => {
      if (!x) return '-';
      const maps = MAP_KEYS.filter((k) => x[k]).join('+');
      const custom = typeof x.customProgramCacheKey === 'function' ? x.customProgramCacheKey() : '';
      return [x.type, kind, maps, x.transparent ? 't' : 'o', x.side, x.alphaTest > 0 ? 'a' : '', x.vertexColors ? 'vc' : '', x.flatShading ? 'f' : '', x.fog === false ? 'nf' : '', morph, custom].join('|');
    })
    .join('/');
}

/**
 * @param {{ specs: [string, boolean][], createAvatar: (id: string, local: boolean) => any,
 *   drawPart: (part: any) => void, uploadTexture: (tex: any) => void, compilePart?: ((part: any) => unknown) | null,
 *   now?: () => number, maxCompileWaitMs?: number }} deps compilePart: compilación en paralelo (promesa); el dibujo de
 *   la pieza espera a que acabe (o maxCompileWaitMs): con ANGLE el enlace sigue en el controlador mientras tanto
 * @returns {{ step: () => 'create' | 'task' | 'texture' | 'draw' | 'wait' | null, done: () => boolean,
 *   finish: (yieldFn: () => Promise<void>) => Promise<void>, progress: () => { avatars: number, steps: number } }}
 */
export function createAvatarWarmWorker({ specs, createAvatar, drawPart, uploadTexture, compilePart = null, now = () => performance.now(), maxCompileWaitMs = 3000 }) {
  const seenKeys = new Set();
  const seenTex = new Set();
  /**
   * Pasos pendientes de los avatares creados; los dibujos esperan a su compilación en paralelo (ready) o a que pasen
   * maxCompileWaitMs desde que se pidió (since)
   * @type {{ kind: 'task' | 'texture' | 'draw', item: any, ready?: { done: boolean }, since?: number }[]}
   */
  const pending = [];
  let next = 0;
  let steps = 0;
  let rushing = false;

  function plan(root) {
    const textures = [];
    const draws = [];
    root.traverse((o) => {
      if (!(o.isMesh || o.isSprite || o.isLine || o.isPoints)) return;
      const key = partProgramKey(o);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        const ready = { done: true };
        const r = compilePart ? compilePart(o) : null;
        if (r && typeof (/** @type {any} */ (r).then) === 'function') {
          ready.done = false;
          /** @type {Promise<unknown>} */ (r).then(
            () => (ready.done = true),
            () => (ready.done = true)
          );
        }
        draws.push({ item: o, ready });
      }
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const k of MAP_KEYS) {
          const t = m?.[k];
          if (t?.isTexture && !seenTex.has(t)) {
            seenTex.add(t);
            textures.push(t);
          }
        }
      }
    });
    // Primero las tareas y las texturas (dan tiempo a la compilación en paralelo) y después los dibujos
    const tasks = root.userData?.warmTasks;
    if (Array.isArray(tasks)) for (const fn of tasks) if (typeof fn === 'function') pending.push({ kind: 'task', item: fn });
    for (const t of textures) pending.push({ kind: 'texture', item: t });
    const t = now();
    for (const d of draws) pending.push({ kind: 'draw', item: d.item, ready: d.ready, since: t });
  }

  /** ¿Se puede dar ya este paso? Una textura, siempre; un dibujo, compilado o tras esperar lo bastante. */
  const runnable = (/** @type {{ kind: string, ready?: { done: boolean }, since?: number }} */ s) =>
    rushing || s.kind !== 'draw' || !s.ready || s.ready.done || now() - (s.since || 0) >= maxCompileWaitMs;

  /** @returns {'create' | 'task' | 'texture' | 'draw' | 'wait' | null} */
  function step() {
    const i = pending.findIndex(runnable);
    if (i >= 0) {
      const s = pending.splice(i, 1)[0];
      if (s.kind === 'task') {
        // Una tarea que falla no para el calentamiento (ni la entrada a la partida, que acaba lo que falte con finish)
        try {
          s.item();
        } catch (err) {
          console.warn('[avatarWarmPlan] tarea de calentamiento fallida:', /** @type {any} */ (err)?.message || err);
        }
      }
      else if (s.kind === 'texture') uploadTexture(s.item);
      else drawPart(s.item);
      steps++;
      return s.kind;
    }
    if (next < specs.length) {
      const [id, local] = specs[next++];
      const root = createAvatar(id, local);
      if (root) plan(root);
      steps++;
      return 'create';
    }
    return pending.length ? 'wait' : null;
  }

  const done = () => !pending.length && next >= specs.length;

  /** Acabar de golpe (transición a la partida: la escena aún no se dibuja): sin esperar a las compilaciones. */
  async function finish(yieldFn) {
    rushing = true;
    while (!done()) {
      step();
      await yieldFn();
    }
  }

  return { step, done, finish, progress: () => ({ avatars: next, steps }) };
}
