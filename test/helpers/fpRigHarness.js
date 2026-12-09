// test/helpers/fpRigHarness.js
// Arnés para construir el viewmodel real (client/js/player/viewmodel.js) en Node: DOM mínimo (lienzos 2D que no pintan),
// fetch servido desde el disco (con retardo o fallo por archivo), createImageBitmap de 1 píxel y un renderer falso cuyo
// compileAsync tarda lo que se le diga (lo que en el navegador tarda la GPU en compilar). Importar ANTES que viewmodel.js.

import fs from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

register(new URL('../../tools/perf/loader.mjs', import.meta.url).href);

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const ctx2d = new Proxy(
  {},
  {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k === 'getImageData' || k === 'createImageData') {
        return (...a) => ({ data: new Uint8ClampedArray((a.length === 4 ? a[2] * a[3] : a[0] * a[1]) * 4) });
      }
      if (k === 'measureText') return () => ({ width: 1 });
      return () => {};
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    }
  }
);
const element = () => ({
  width: 1,
  height: 1,
  style: {},
  getContext: () => ctx2d,
  addEventListener() {},
  removeEventListener() {},
  appendChild() {},
  setAttribute() {},
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
});
globalThis.self ??= globalThis;
globalThis.document ??= /** @type {any} */ ({
  createElement: element,
  createElementNS: element,
  body: element(),
  addEventListener() {},
  getElementById: () => null,
  querySelector: () => null
});
globalThis.window ??= /** @type {any} */ ({ innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, location: { search: '' }, addEventListener() {} });
globalThis.requestAnimationFrame ??= (f) => setTimeout(() => f(performance.now()), 16);
globalThis.createImageBitmap = async () => /** @type {any} */ ({ width: 1, height: 1, close() {} });

/** Por archivo de client/assets/models/fp/: ms antes de responder, 'fail' (404) o un ReadableStream a medida. */
export const fetchPlan = {};
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('blob:')) return new Response(new Blob([new Uint8Array(4)]));
  const rel = url.replace(/^https?:\/\/[^/]+/, '');
  const plan = fetchPlan[rel.split('/').pop()];
  if (plan === 'fail') return new Response('no', { status: 404 });
  if (typeof plan === 'function') return plan(rel, opts);
  if (typeof plan === 'number') {
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, plan);
      opts.signal?.addEventListener?.('abort', () => {
        clearTimeout(t);
        reject(new Error('abort'));
      });
    });
  }
  const file = rel.startsWith('/assets/') ? `${ROOT}client${rel}` : `${ROOT}${rel.slice(1)}`;
  return new Response(fs.readFileSync(file));
};

/** Bytes de un GLB de primera persona (para servirlos a trozos). */
export const fpFileBytes = (name) => fs.readFileSync(`${ROOT}client/assets/models/fp/${name}`);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Renderer falso para warmRig / warmDraw / render: compileAsync tarda `compileMs` (Infinity = no acaba); programas enlazados salvo que
 * `linked` diga lo contrario (getProgramParameter LINK_STATUS).
 * @param {{ compileMs?: number, linked?: (material: any) => boolean }} [opts]
 */
export function fakeRenderer({ compileMs = 250, linked = () => true } = {}) {
  const LINK_STATUS = 0x8b82;
  const progs = new Map();
  const gl = { LINK_STATUS, getProgramParameter: (p, k) => (k === LINK_STATUS ? p.linked : null) };
  return {
    isWebGLRenderer: true,
    autoClear: true,
    renders: 0,
    // Infinity: la compilación no acaba nunca (un cuelgue de la GPU o del controlador)
    compileAsync: () => new Promise((r) => Number.isFinite(compileMs) && setTimeout(r, compileMs)),
    initTexture() {},
    render() {
      this.renders++;
    },
    clearDepth() {},
    getContext: () => gl,
    getSize: (v) => v.set(1280, 720),
    properties: {
      get(m) {
        if (!progs.has(m)) progs.set(m, { currentProgram: { program: { linked: linked(m) }, name: m.name } });
        return progs.get(m);
      }
    },
    getRenderTarget: () => null,
    getScissorTest: () => false,
    getViewport: (v) => v,
    getScissor: (v) => v,
    setViewport() {},
    setScissor() {},
    setScissorTest() {},
    info: { programs: [] }
  };
}

const { FirstPersonWeaponRig } = await import('../../client/js/player/viewmodel.js');
const { PLAYER_STATE } = await import('../../shared/mapData.js');
export { FirstPersonWeaponRig, PLAYER_STATE };

/** Mallas que se dibujarían en la escena del arma (visibles con todos sus padres y en las capas de la cámara). */
export function drawnMeshes(rig) {
  rig.scene.updateMatrixWorld(true);
  let n = 0;
  rig.scene.traverseVisible((o) => {
    if (o.isMesh && o.layers.test(rig.camera.layers)) n++;
  });
  return n;
}

/**
 * Un fotograma "vivo, en primera persona, de pie" (más `over`): lo que se dibujaría.
 * @returns {{ view: string, renders: boolean, meshes: number }}
 */
export function frame(rig, over = {}, dt = 1 / 60) {
  rig.update(dt, { visible: true, state: PLAYER_STATE.GROUND, alive: true, moving: false, onGround: true, healProgress: 0, ...over });
  const renders = rig.pivot.visible || rig._driveArmsShown;
  return { view: rig._fpView, renders, meshes: renders ? drawnMeshes(rig) : 0 };
}

/** Rig nuevo con el renderer falso y el pack del arma blanca ya construido. */
export async function readyRig(opts) {
  const rig = new FirstPersonWeaponRig();
  rig._renderer = fakeRenderer(opts);
  frame(rig);
  await rig.packs.get(rig.packKeyOf('fists')).ready;
  await sleep(50);
  frame(rig);
  return rig;
}

/** Espera a que `pred()` se cumpla (sondeo cada 50 ms) o a `ms`. */
export async function until(pred, ms) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (pred()) return true;
    await sleep(50);
  }
  return pred();
}
