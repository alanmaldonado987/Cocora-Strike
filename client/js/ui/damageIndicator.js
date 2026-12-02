// client/js/ui/damageIndicator.js
// Indicador de dirección del daño (como en CoD, Free Fire o PUBG): un arco rojo alrededor del centro de la pantalla
// apunta hacia donde vino cada golpe. El arco se queda fijo en el mundo, no en la pantalla: si el jugador gira, el
// arco gira con él para seguir señalando el origen. Se desvanece en `lifeMs`; un golpe nuevo desde casi la misma
// dirección (o del mismo atacante) refresca el arco existente en vez de apilar otro.

/**
 * Ángulo del origen (sx, sz) visto desde el jugador (px, pz) que mira hacia (fx, fz) en el plano horizontal.
 * 0 = delante (arriba en pantalla), +π/2 = a la derecha, ±π = detrás. La derecha del jugador es (-fz, fx), igual que
 * en el controlador (yaw 0 mira a +Z y la derecha es -X).
 */
export function damageBearing(px, pz, fx, fz, sx, sz) {
  const dx = sx - px;
  const dz = sz - pz;
  if (Math.abs(dx) + Math.abs(dz) < 1e-6) return 0;
  const fl = Math.hypot(fx, fz) || 1;
  const nx = fx / fl;
  const nz = fz / fl;
  const right = dx * -nz + dz * nx;
  const ahead = dx * nx + dz * nz;
  return Math.atan2(right, ahead);
}

/** Diferencia angular más corta entre dos ángulos (rad, 0..π). */
function angleGap(a, b) {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
}

const STYLE_ID = 'damage-indicator-style';
const CSS = `
#damage-indicator { position: fixed; inset: 0; pointer-events: none; z-index: 13; }
#damage-indicator .dmg-arc {
  position: absolute; left: 50%; top: 50%; width: 260px; height: 260px; margin: -130px 0 0 -130px;
  border-radius: 50%; border: 10px solid transparent; border-top-color: #ff3b30;
  filter: drop-shadow(0 0 4px rgba(0, 0, 0, 0.55)); opacity: 0; will-change: transform, opacity;
}
#damage-indicator .dmg-arc.heavy { border-width: 14px; border-top-color: #ff1f1f; }
`;

/**
 * @param {{ parent?: HTMLElement, maxArcs?: number, lifeMs?: number }} [opts]
 */
export function createDamageIndicator({ parent = document.body, maxArcs = 5, lifeMs = 1800 } = {}) {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const root = document.createElement('div');
  root.id = 'damage-indicator';
  parent.appendChild(root);

  /** @type {{ el: HTMLDivElement, sx: number, sz: number, sourceId: string | null, until: number, heavy: boolean, lastBearing: number }[]} */
  const arcs = [];
  for (let i = 0; i < maxArcs; i++) {
    const el = document.createElement('div');
    el.className = 'dmg-arc';
    root.appendChild(el);
    arcs.push({ el, sx: 0, sz: 0, sourceId: null, until: 0, heavy: false, lastBearing: 0 });
  }

  let lastPx = 0;
  let lastPz = 0;
  let lastFx = 0;
  let lastFz = 1;

  return {
    /**
     * Registra un golpe recibido desde (from.x, from.z).
     * @param {{ x: number, z: number }} from
     * @param {number} damage
     * @param {string | null} sourceId id del atacante (para fundir golpes seguidos del mismo)
     * @param {number} nowMs
     */
    add(from, damage, sourceId, nowMs) {
      if (!from || !Number.isFinite(from.x) || !Number.isFinite(from.z)) return;
      const bearing = damageBearing(lastPx, lastPz, lastFx, lastFz, from.x, from.z);
      let slot = arcs.find(
        (a) => a.until > nowMs && ((sourceId && a.sourceId === sourceId) || angleGap(a.lastBearing, bearing) < 0.35)
      );
      if (!slot) slot = arcs.find((a) => a.until <= nowMs) || arcs.reduce((o, a) => (a.until < o.until ? a : o));
      slot.sx = from.x;
      slot.sz = from.z;
      slot.sourceId = sourceId || null;
      slot.until = nowMs + lifeMs;
      slot.heavy = damage >= 30;
      slot.lastBearing = bearing;
      slot.el.classList.toggle('heavy', slot.heavy);
    },
    /** Por fotograma: posición del jugador y dirección de la cámara en el plano. */
    update(px, pz, fx, fz, nowMs) {
      lastPx = px;
      lastPz = pz;
      lastFx = fx;
      lastFz = fz;
      for (const a of arcs) {
        const left = a.until - nowMs;
        if (left <= 0) {
          if (a.el.style.opacity !== '0') a.el.style.opacity = '0';
          continue;
        }
        a.lastBearing = damageBearing(px, pz, fx, fz, a.sx, a.sz);
        // Entra de golpe y se apaga en el último 60 % de su vida
        const t = left / lifeMs;
        a.el.style.opacity = String(Math.min(1, t / 0.6).toFixed(3));
        a.el.style.transform = `rotate(${a.lastBearing.toFixed(4)}rad)`;
      }
    },
    clear() {
      for (const a of arcs) {
        a.until = 0;
        a.el.style.opacity = '0';
      }
    }
  };
}
