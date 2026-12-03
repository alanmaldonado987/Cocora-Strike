// client/js/ui/reticles.js
// Retículas de las miras como SVG en línea (nítidas a cualquier DPR). Cada una usa viewBox 0 0 100 100 y dibuja con
// `currentColor`; el color y el resplandor los pone el CSS (.scope-reticle / .reflex-reticle). Se inyectan con
// innerHTML SOLO al cambiar de mira (nunca por fotograma).

const L = (x1, y1, x2, y2, w = 1.4) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="${w}" stroke-linecap="round"/>`;
const C = (cx, cy, r, w = 0) =>
  w ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="${w}"/>` : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor"/>`;

/** Marcas milimétricas (puntos) a lo largo de un eje. */
const mils = (axis, positions) => positions.map((p) => (axis === 'h' ? C(p, 50, 0.9) : C(50, p, 0.9))).join('');

export const RETICLE_SVG = Object.freeze({
  // Punto rojo: un punto sólido
  dot: C(50, 50, 4),
  // Réflex: círculo rojo fino con punto central
  reflex: C(50, 50, 24, 1.6) + C(50, 50, 2.2),
  // 1.5x: cruz fina con punto rojo
  cross_thin: L(10, 50, 44, 50, 1) + L(56, 50, 90, 50, 1) + L(50, 10, 50, 44, 1) + L(50, 56, 50, 90, 1) + C(50, 50, 2),
  // 2x: poste con marcas de caída de bala
  post_ticks: L(50, 50, 50, 92, 1.6) + L(8, 50, 40, 50, 1.4) + L(60, 50, 92, 50, 1.4) + L(44, 62, 56, 62, 1.2) + L(45, 72, 55, 72, 1.2) + L(46, 82, 54, 82, 1.2) + C(50, 50, 1.8),
  // Holográfica: círculo con punto central y cuatro marcas
  circle_dot: C(50, 50, 22, 1.8) + C(50, 50, 1.9) + L(50, 22, 50, 28, 1.6) + L(50, 72, 50, 78, 1.6) + L(22, 50, 28, 50, 1.6) + L(72, 50, 78, 50, 1.6),
  // 2.5x: cruz grande con hueco central
  cross: L(8, 50, 42, 50, 1.8) + L(58, 50, 92, 50, 1.8) + L(50, 8, 50, 42, 1.8) + L(50, 58, 50, 92, 1.8) + C(50, 50, 1.2),
  // 3x: chevron invertido con punto
  chevron: `<path d="M30 66 L50 44 L70 66" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` + L(50, 8, 50, 36, 1.2) + L(8, 50, 36, 50, 1.2) + L(64, 50, 92, 50, 1.2) + C(50, 50, 1.2),
  // 4x: aspa (X) con marcas milimétricas en los brazos
  x_mil:
    L(12, 12, 44, 44, 1.6) + L(56, 56, 88, 88, 1.6) + L(88, 12, 56, 44, 1.6) + L(12, 88, 44, 56, 1.6) +
    [20, 28, 36].map((p) => C(p, p, 0.9) + C(100 - p, p, 0.9) + C(p, 100 - p, 0.9) + C(100 - p, 100 - p, 0.9)).join('') + C(50, 50, 1.2),
  // Visión nocturna: caja con esquinas y punto central
  box:
    `<rect x="36" y="36" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6"/>` +
    L(6, 50, 30, 50, 1.2) + L(70, 50, 94, 50, 1.2) + L(50, 6, 50, 30, 1.2) + L(50, 70, 50, 94, 1.2) + C(50, 50, 1.6),
  // Cazador 3-9x: cruz dúplex (brazos gruesos que se afinan cerca del centro), negra como en las de caza
  duplex:
    L(0, 50, 34, 50, 2.4) + L(66, 50, 100, 50, 2.4) + L(50, 66, 50, 100, 2.4) + L(50, 0, 50, 34, 2.4) +
    L(34, 50, 49, 50, 0.7) + L(51, 50, 66, 50, 0.7) + L(50, 34, 50, 49, 0.7) + L(50, 51, 50, 66, 0.7),
  // Telescópica del francotirador: cruz fina con hueco, marcas milimétricas y punto rojo
  sniper:
    L(3, 50, 46, 50, 1) + L(54, 50, 97, 50, 1) + L(50, 3, 50, 46, 1) + L(50, 54, 50, 97, 1) +
    mils('h', [38, 62, 26, 74]) + mils('v', [62, 74, 86]) +
    `<circle cx="50" cy="50" r="0.9" fill="#ef4444"/>`
});

/** Pone la retícula `id` dentro de `el` (un <svg>). */
export function setReticle(el, id) {
  if (!el) return;
  el.innerHTML = RETICLE_SVG[id] || '';
}
