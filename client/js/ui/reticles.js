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
  // 2.5x: de tres postes (estilo 30/30 europeo): postes gruesos a los lados y abajo (este en punta hasta el centro),
  // hilo fino horizontal y vertical superior, punto central
  cross:
    L(0, 50, 30, 50, 3.4) + L(70, 50, 100, 50, 3.4) + L(30, 50, 46, 50, 0.7) + L(54, 50, 70, 50, 0.7) + L(50, 0, 50, 46, 0.7) +
    `<path d="M47 100 L53 100 L53 62 L50 54 L47 62 Z" fill="currentColor"/>` + C(50, 50, 1.1),
  // 4x tipo ACOG: chevron rojo iluminado cuya punta es el punto de impacto, poste fino debajo con la escalera de
  // caída de bala (barras cada vez más cortas = 3, 4, 5, 6 cientos de metros) e hilos laterales finos
  chevron:
    `<path d="M50 49 L57.5 59 L54.6 59 L50 53 L45.4 59 L42.5 59 Z" fill="currentColor"/>` +
    L(50, 59, 50, 90, 0.8) +
    [[64, 7], [70, 5.6], [76, 4.4], [82, 3.3], [88, 2.4]].map(([y, w]) => L(50 - w, y, 50 + w, y, 0.9)).join('') +
    L(4, 50, 34, 50, 0.7) + L(66, 50, 96, 50, 0.7),
  // 3x mil-dot: hilos finos con puntos cada milésima (estimar distancia y corregir caída) y postes gruesos al borde
  x_mil:
    L(18, 50, 82, 50, 0.7) + L(50, 18, 50, 82, 0.7) +
    L(0, 50, 18, 50, 3) + L(82, 50, 100, 50, 3) + L(50, 82, 50, 100, 3) + L(50, 0, 50, 18, 3) +
    [-4, -3, -2, -1, 1, 2, 3, 4].map((k) => C(50 + k * 7.5, 50, 1.15) + C(50, 50 + k * 7.5, 1.15)).join(''),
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
