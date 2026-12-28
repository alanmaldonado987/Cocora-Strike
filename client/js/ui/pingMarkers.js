// client/js/ui/pingMarkers.js
// Marcas en pantalla (shared/pings.js): un ícono pequeño del color de la marca (azul «aquí», rojo «enemigo») fijo
// sobre el punto marcado y, debajo, la distancia en metros y el nombre de quien la puso. Fuera de la vista se pega al
// borde con una flecha hacia donde está. Una por jugador: la nueva reemplaza a la anterior y 'clear' la quita. Se van
// solas a los PING_TTL_MS. El minimapa las lee con list().

import { iconSvg } from './icons.js';
import * as THREE from 'three';
import { PING_KINDS, PING_CLEAR } from '/shared/pings.js';

const EDGE_PAD = 34;
const _v = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _to = new THREE.Vector3();

function injectStyle() {
  if (document.getElementById('ping-style')) return;
  const style = document.createElement('style');
  style.id = 'ping-style';
  style.textContent = `
    #ping-layer { position: fixed; inset: 0; pointer-events: none; z-index: 19; overflow: hidden; }
    .ping { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center;
      will-change: transform; transition: opacity .25s; }
    .ping-ico { width: 18px; height: 18px; color: var(--c); filter: drop-shadow(0 0 1px #000) drop-shadow(0 1px 2px rgba(0,0,0,.8)); }
    .ping-ico svg { width: 100%; height: 100%; display: block; stroke-width: 2.6; }
    .ping-txt { margin-top: 1px; font: 700 10px/1.2 system-ui, sans-serif; color: #fff; text-align: center;
      white-space: nowrap; text-shadow: 0 1px 2px #000, 0 0 3px #000; }
    .ping-dist { color: var(--c); filter: brightness(1.35); }
    .ping-arrow { position: absolute; top: 9px; left: 50%; width: 0; height: 0; display: none;
      border-left: 5px solid transparent; border-right: 5px solid transparent; border-bottom: 8px solid var(--c); }
    .ping.off .ping-arrow { display: block; }
    .ping.off .ping-who { display: none; }
    .ping.pop .ping-ico { animation: pingPop .3s ease-out; }
    @keyframes pingPop { 0% { transform: scale(1.8); opacity: 0 } 100% { transform: scale(1); opacity: 1 } }
  `;
  document.head.appendChild(style);
}

/**
 * @param {{ camera: THREE.PerspectiveCamera, getSelfId: () => string | null, getSelfPos: () => {x:number,y:number,z:number},
 *   onAdd?: (ping: object, mine: boolean) => void }} deps
 */
export function createPingMarkers({ camera, getSelfId, getSelfPos, onAdd = null }) {
  injectStyle();
  const layer = document.createElement('div');
  layer.id = 'ping-layer';
  document.body.appendChild(layer);
  /** @type {Array<{ id: number, from: string, name: string, kind: string, x: number, y: number, z: number, born: number, ttl: number, el: HTMLElement, dist: HTMLElement, arrow: HTMLElement }>} */
  const pings = [];

  function remove(i) {
    pings[i].el.remove();
    pings.splice(i, 1);
  }

  function removeFrom(from) {
    for (let i = pings.length - 1; i >= 0; i--) if (pings[i].from === from) remove(i);
  }

  function build(p) {
    const spec = PING_KINDS[p.kind];
    const el = document.createElement('div');
    el.className = 'ping pop';
    el.style.setProperty('--c', spec.color);
    const ico = document.createElement('div');
    ico.className = 'ping-ico';
    ico.innerHTML = iconSvg(spec.icon);
    const arrow = document.createElement('div');
    arrow.className = 'ping-arrow';
    const txt = document.createElement('div');
    txt.className = 'ping-txt';
    const dist = document.createElement('div');
    dist.className = 'ping-dist';
    const who = document.createElement('div');
    who.className = 'ping-who';
    who.textContent = p.name || '';
    txt.append(dist, who);
    el.append(ico, arrow, txt);
    layer.appendChild(el);
    return { el, dist, arrow };
  }

  return {
    /** Marca que llegó del servidor (propia o de un compañero); 'clear' quita la de ese jugador. */
    add(p) {
      if (p.kind === PING_CLEAR) {
        removeFrom(p.from);
        return;
      }
      if (!PING_KINDS[p.kind]) return;
      const mine = p.from === getSelfId();
      // Una por jugador: la nueva (o la roja que reemplaza a la azul recién puesta) quita la anterior
      removeFrom(p.from);
      const { el, dist, arrow } = build(p);
      pings.push({ ...p, born: performance.now(), ttl: PING_KINDS[p.kind].ttlMs, el, dist, arrow });
      onAdd?.(p, mine);
    },

    /** Marca viva de un jugador (o null). */
    ownedBy(from) {
      const p = pings.find((q) => q.from === from);
      return p ? { kind: p.kind, x: p.x, y: p.y, z: p.z } : null;
    },

    /** Marcas vivas (para el minimapa): { kind, x, z, color }. */
    list() {
      return pings.map((p) => ({ kind: p.kind, x: p.x, z: p.z, color: PING_KINDS[p.kind].color }));
    },

    clear() {
      while (pings.length) remove(pings.length - 1);
    },

    /** Coloca cada marca en pantalla (una vez por fotograma). */
    update() {
      const now = performance.now();
      const w = window.innerWidth;
      const h = window.innerHeight;
      const self = getSelfPos();
      camera.getWorldDirection(_camDir);
      for (let i = pings.length - 1; i >= 0; i--) {
        const p = pings[i];
        const age = now - p.born;
        if (age > p.ttl) {
          remove(i);
          continue;
        }
        _v.set(p.x, p.y, p.z);
        const behind = _to.copy(_v).sub(camera.position).dot(_camDir) < 0;
        _v.project(camera);
        let sx = (_v.x * 0.5 + 0.5) * w;
        let sy = (-_v.y * 0.5 + 0.5) * h;
        if (behind) {
          sx = w - sx;
          sy = h - sy;
        }
        const off = behind || sx < EDGE_PAD || sx > w - EDGE_PAD || sy < EDGE_PAD || sy > h - EDGE_PAD;
        let rot = 0;
        if (off) {
          // Al borde, en la dirección del punto desde el centro de la pantalla
          const cx = w / 2;
          const cy = h / 2;
          const dx = sx - cx;
          let dy = sy - cy;
          if (behind && Math.abs(dy) < 1) dy = h; // justo detrás: abajo
          const k = Math.min((cx - EDGE_PAD) / Math.max(1e-3, Math.abs(dx)), (cy - EDGE_PAD) / Math.max(1e-3, Math.abs(dy)));
          sx = cx + dx * k;
          sy = cy + dy * k;
          rot = Math.atan2(dy, dx) + Math.PI / 2;
        }
        p.el.classList.toggle('off', off);
        // El ícono queda justo sobre el punto (su centro); el texto, debajo
        p.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -9px)`;
        if (off) p.arrow.style.transform = `translate(-50%, -50%) rotate(${rot}rad) translateY(-17px)`;
        p.dist.textContent = `${Math.round(Math.hypot(p.x - self.x, p.y - self.y, p.z - self.z))} m`;
        // Se apaga en el último segundo
        p.el.style.opacity = String(Math.min(1, (p.ttl - age) / 1000));
      }
    }
  };
}
