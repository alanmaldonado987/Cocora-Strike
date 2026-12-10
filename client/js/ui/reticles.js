// client/js/ui/reticles.js
// Retículas de las miras como SVG en línea (nítidas a cualquier DPR). Cada una usa viewBox 0 0 100 100 y dibuja con
// `currentColor`; el color y el resplandor los pone el CSS (.scope-reticle / .reflex-reticle). Se inyectan con
// innerHTML SOLO al cambiar de mira (nunca por fotograma).
// El grosor de las líneas va en PÍXELES DE PANTALLA (vector-effect: non-scaling-stroke), no en unidades del viewBox:
// la óptica ocupa ~68 % del alto de la pantalla y en unidades del viewBox un hilo de 1 unidad salía de 7-10 px (los
// jugadores lo veían gordo). Así un hilo fino mide ~1-2 px en cualquier pantalla, como en las miras de verdad y en
// otros juegos; los postes gruesos, unos 4 px. Los puntos (círculos rellenos) sí van en unidades del viewBox.

/** Grosores en px de pantalla: hilo fino, línea media y poste grueso. */
const FINE = 1.4;
const MID = 2;
const POST = 4.5;

const L = (x1, y1, x2, y2, w = FINE) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
const C = (cx, cy, r, w = 0) =>
  w
    ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="${w}" vector-effect="non-scaling-stroke"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor"/>`;

/** Marcas milimétricas (puntos pequeños) a lo largo de un eje. */
const mils = (axis, positions) => positions.map((p) => (axis === 'h' ? C(p, 50, 0.35) : C(50, p, 0.35))).join('');

export const RETICLE_SVG = Object.freeze({
  // Punto rojo: un punto sólido (retícula pequeña de 72 px, sin máscara)
  dot: C(50, 50, 4),
  // Réflex: círculo rojo fino con punto central
  reflex: C(50, 50, 24, MID) + C(50, 50, 2.2),
  // 1.5x: cruz fina con punto rojo
  cross_thin: L(10, 50, 44, 50) + L(56, 50, 90, 50) + L(50, 10, 50, 44) + L(50, 56, 50, 90) + C(50, 50, 0.5),
  // 2x: poste con marcas de caída de bala
  post_ticks:
    L(50, 50.6, 50, 92, 2.6) + L(8, 50, 40, 50) + L(60, 50, 92, 50) + L(45, 62, 55, 62) + L(46, 72, 54, 72) + L(47, 82, 53, 82) +
    C(50, 50, 0.5),
  // Holográfica: círculo con punto central y cuatro marcas
  circle_dot: C(50, 50, 22, MID) + C(50, 50, 1.9) + L(50, 22, 50, 28, MID) + L(50, 72, 50, 78, MID) + L(22, 50, 28, 50, MID) + L(72, 50, 78, 50, MID),
  // 2.5x: de tres postes (estilo 30/30 europeo): postes gruesos a los lados y abajo (este en punta hasta el centro),
  // hilo fino horizontal y vertical superior, punto central
  cross:
    L(0, 50, 30, 50, POST) + L(70, 50, 100, 50, POST) + L(30, 50, 46, 50) + L(54, 50, 70, 50) + L(50, 0, 50, 46) +
    `<path d="M49.45 100 L50.55 100 L50.55 64 L50 57 L49.45 64 Z" fill="currentColor"/>` + C(50, 50, 0.45),
  // 4x tipo ACOG: chevron rojo iluminado cuya punta es el punto de impacto, poste fino debajo con la escalera de
  // caída de bala (barras cada vez más cortas = 3, 4, 5, 6 cientos de metros) e hilos laterales finos
  chevron:
    `<path d="M50 49.4 L55.6 57.4 L54.5 57.4 L50 51 L45.5 57.4 L44.4 57.4 Z" fill="currentColor"/>` +
    L(50, 57.4, 50, 90) +
    [[64, 7], [70, 5.6], [76, 4.4], [82, 3.3], [88, 2.4]].map(([y, w]) => L(50 - w, y, 50 + w, y)).join('') +
    L(4, 50, 34, 50) + L(66, 50, 96, 50),
  // 3x mil-dot: hilos finos con puntos cada milésima (estimar distancia y corregir caída) y postes gruesos al borde
  x_mil:
    L(18, 50, 82, 50) + L(50, 18, 50, 82) +
    L(0, 50, 18, 50, POST) + L(82, 50, 100, 50, POST) + L(50, 82, 50, 100, POST) + L(50, 0, 50, 18, POST) +
    [-4, -3, -2, -1, 1, 2, 3, 4].map((k) => C(50 + k * 7.5, 50, 0.45) + C(50, 50 + k * 7.5, 0.45)).join(''),
  // Visión nocturna: caja con esquinas y punto central
  box:
    `<rect x="36" y="36" width="28" height="28" fill="none" stroke="currentColor" stroke-width="${MID}" vector-effect="non-scaling-stroke"/>` +
    L(6, 50, 30, 50) + L(70, 50, 94, 50) + L(50, 6, 50, 30) + L(50, 70, 50, 94) + C(50, 50, 0.5),
  // Cazador 3-9x: cruz dúplex (brazos gruesos que se afinan cerca del centro), negra como en las de caza
  duplex:
    L(0, 50, 34, 50, 3.4) + L(66, 50, 100, 50, 3.4) + L(50, 66, 50, 100, 3.4) + L(50, 0, 50, 34, 3.4) +
    L(34, 50, 49.4, 50) + L(50.6, 50, 66, 50) + L(50, 34, 50, 49.4) + L(50, 50.6, 50, 66),
  // Telescópica del francotirador: cruz fina con hueco, marcas milimétricas y punto rojo
  sniper:
    L(3, 50, 47, 50) + L(53, 50, 97, 50) + L(50, 3, 50, 47) + L(50, 53, 50, 97) +
    mils('h', [38, 62, 26, 74]) + mils('v', [62, 74, 86]) +
    `<circle cx="50" cy="50" r="0.45" fill="#ef4444"/>`
});

/** Pone la retícula `id` dentro de `el` (un <svg>). */
export function setReticle(el, id) {
  if (!el) return;
  el.innerHTML = RETICLE_SVG[id] || '';
}
