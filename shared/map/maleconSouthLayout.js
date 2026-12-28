// @ts-check
// shared/map/maleconSouthLayout.js
// Trazado compartido (cliente y servidor) de la Zona Sur del Gran Malecón del Río. El cliente dibuja con estas mismas
// medidas y el servidor pone aquí el suelo, el agua y las colisiones: lo que se ve y lo que choca no se separan.
//
// Coordenadas del corredor: cx a lo largo del río, cz transversal (negativo = hacia el Río Magdalena, positivo = lado
// ciudad / La Loma). Todas las franjas se miden desde el eje de la Avenida del Río (roadProfile).
//
// Recorrido a lo largo de la avenida (cx de mayor a menor), como el tramo real comprimido a 560 m:
//   Glorieta de la Calle 72 (cx 155) → Puente del Caño La Campiña (cx 90, marco rojo, fijo, 33 m)
//   → malecón paisajístico → Puente levadizo / batiente (cx -45, se levanta a ratos, caseta de control roja)
//   → Rotonda de la Aleta del Tiburón (cx -232, plaza peatonal con el arco de vidrio)
//
// Corte transversal del malecón (todo el sector):
//   calzada | separador | Franja 1: andén de adoquín + farolas | ciclorruta gris | Franja 3: paseo de adoquín +
//   franja verde con bancas y árboles bajos | Franja 4: sendero junto a la baranda con pendones de Barranquilla | río

import { dacos, datan2, dcos, dpow, dsin, dtan } from '../detMath.js';

const SQRT1_2 = Math.SQRT1_2;

/** Desde aquí el malecón tiene el ancho completo (todo el sector sur). Se conserva por compatibilidad. */
export const SOUTH_WIDEN_START = -1e9;
export const SOUTH_WIDEN_FULL = -1e9 + 1;

/** Anchos (m) de cada franja del corte transversal. */
export const SOUTH_BANDS = Object.freeze({
  roadHalf: 7.1,
  separatorCenter: -7.2,
  separatorWidth: 0.56,
  walkWidth: 4.0, // Franja 1: andén de adoquín junto a la vía
  curbWidth: 0.34,
  cycleWidth: 3.4, // Franja 2: ciclorruta gris
  paverWidth: 3.8, // Franja 3: paseo de adoquín
  greenWidth: 5.0, // Franja 3: césped con bancas y árboles bajos
  trailWidth: 3.0, // Franja 4: sendero junto a la baranda
  railWidth: 0.44,
  westWalkOuter: 10.3 // borde exterior del andén oeste (lado ciudad), donde va la cerca
});

/**
 * Unión con el final del Sector Norte en el mapa completo (shared/map/maleconUnified.js): en sus últimos 30 m antes del corte
 * (cx 580) el malecón Sur se abre hacia el río con una franja verde más ancha, hasta el borde del río del Norte, que
 * es 22 m más ancho. Lejos de la unión no cambia nada.
 */
export const SOUTH_JOINT = Object.freeze({ from: 548, to: 578, extra: 21.95 });

/**
 * Medio ancho de la calzada de la Avenida del Río en cx: 7.1 m (4 carriles de 3.55) y, en los últimos metros antes de la
 * unión con el Norte del mapa unido, se angosta suave a la del modelo del Norte (5.5 m, carriles de 2.75), para que el
 * asfalto, los bordes y las líneas empalmen.
 */
// (empieza donde termina la losa de la glorieta de la Calle 72, que tapa la avenida hasta cx 569)
// half: medio ancho de la calzada del Norte entre bordillos (6.05: medido en el modelo); con la textura entera a lo ancho
// sus líneas caen donde las del Norte (bordes ±5.84, carriles ±3.03, doble amarilla ±0.14). shift: el eje del asfalto
// del Norte en la unión queda 0.18 m hacia el río del de roadProfile. curb: ancho del bordillo del Norte (1.05 m).
export const SOUTH_ROAD_JOINT = Object.freeze({ from: 569, to: 580, half: 6.05, shift: -0.18, curb: 1.05 });
/** 0 antes del angostamiento de la unión con el Norte, 1 en la unión (suave). */
export function southRoadJointT(cx) {
  const J = SOUTH_ROAD_JOINT;
  if (cx <= J.from) return 0;
  const t = Math.min(1, (cx - J.from) / (J.to - J.from));
  return t * t * (3 - 2 * t);
}
export function southRoadHalfAt(cx) {
  return SOUTH_BANDS.roadHalf + (SOUTH_ROAD_JOINT.half - SOUTH_BANDS.roadHalf) * southRoadJointT(cx);
}
/** Corrimiento del eje de la calzada (cz desde roadProfile) en cx: 0 lejos de la unión con el Norte. */
export function southRoadShiftAt(cx) {
  return SOUTH_ROAD_JOINT.shift * southRoadJointT(cx);
}

/** Ensanche de la franja verde hacia la unión con el Central (0 antes de la glorieta de la Calle 72). */
export function southJointBump(cx) {
  if (cx <= SOUTH_JOINT.from) return 0;
  const t = Math.min(1, (cx - SOUTH_JOINT.from) / (SOUTH_JOINT.to - SOUTH_JOINT.from));
  return SOUTH_JOINT.extra * t * t * (3 - 2 * t);
}

/** Ancho que gana el malecón hacia el río respecto al borde del agua del GLB (Franja 1 + bordillo + verde + Franja 4). */
export const SOUTH_WIDEN_EXTRA = SOUTH_BANDS.walkWidth + SOUTH_BANDS.curbWidth + SOUTH_BANDS.greenWidth + SOUTH_BANDS.trailWidth;

/** Cuánto se abre la ciclorruta hacia el río a la altura de la glorieta de la Calle 72 (curva amplia del borde). */
const CYCLE_BULGE = 2.2;
const CYCLE_BULGE_HALF = 46;

/** Centro de la glorieta de la Calle 72 a lo largo del corredor (pegada al Puente del Caño La Campiña). */
export const CALLE72_CENTER_CX = 535.0;
/** Medidas del ramal oeste de la Calle 72 en el marco local de la intersección (lx a lo largo de la avenida, lz hacia el oeste). */
export const CALLE72_ARM = Object.freeze({
  roadHalf: 8.35,
  walkWidth: 3.0,
  cornerRadius: 9.5,
  roadStartLz: 7.15,
  roadEndLz: 60,
  fenceEndLz: 56,
  /** Losa de la intersección a lo largo de la avenida (lx) */
  slabMinLx: -46,
  slabMaxLx: 34
});

/**
 * Caños que cruzan bajo la Avenida del Río hacia el Magdalena. Cada uno lleva su puente: el de La Campiña es fijo; el
 * batiente se levanta desde su caseta (commandBascule / basculeControlState). halfWater: medio ancho del agua; deckHalf: medio largo del tablero
 * (de estribo a estribo, a lo largo de la avenida); frame: ancho del marco rojo en cada extremo.
 */
export const SOUTH_CANALS = Object.freeze([
  // ~50 m de orilla a orilla, como los reales
  Object.freeze({ id: 'campina', name: 'Puente del Caño La Campiña', cx: 77, halfWater: 25, deckHalf: 28, frame: 2.6, bascule: false }),
  // Junto a la rotonda de la Aleta; el tablero que se levanta cubre justo el agua (deckHalf - frame)
  Object.freeze({ id: 'batiente', name: 'Puente levadizo (batiente)', cx: -145, halfWater: 25.4, deckHalf: 28, frame: 2.6, bascule: true })
]);

/**
 * Brazos de un caño que se separan tierra adentro (como en el plano): el de la Campiña se abre en dos al fondo, uno
 * sigue bajando y el otro sube hacia la Calle 72. from: desde dónde (off) hay agua del brazo.
 */
export const SOUTH_CANAL_BRANCHES = Object.freeze([
  Object.freeze({ id: 'campina_norte', name: 'Brazo norte del Caño La Campiña', cx: 77, halfWater: 12, from: 205, bascule: false })
]);

/** Radio (m) del redondeo de la punta de tierra donde el brazo se separa de la Campiña. */
const FORK_FILLET_R = 12;

/**
 * Redondeo de la punta de tierra entre la Campiña y su brazo (el río no tiene puntas): arco tangente a las dos orillas.
 * tip: la punta; center/r: el círculo; p1 (orilla de la Campiña) y p2 (orilla del brazo): donde el arco toca las
 * orillas; dir: bisectriz hacia tierra adentro. Todo en (cx, off) del corredor.
 * @returns {{ tip: number[], center: number[], r: number, p1: number[], p2: number[], dir: number[] }}
 */
export function southForkFillet() {
  if (_fillet) return _fillet;
  const branch = SOUTH_CANAL_BRANCHES[0];
  const main = SOUTH_CANALS.find((c) => c.id === 'campina');
  const fork = southBranchFork(branch);
  const mainHi = (o) => southCanalCenterCx(main, o) + southCanalHalfWidth(main, o);
  const brLo = (o) => southCanalCenterCx(branch, o) - southCanalHalfWidth(branch, o);
  const tip = [mainHi(fork.off2), fork.off2];
  const unit = (x, y) => {
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  const d1 = unit(mainHi(fork.off2 + 10) - tip[0], 10);
  const d2 = unit(brLo(fork.off2 + 10) - tip[0], 10);
  const dir = unit(d1[0] + d2[0], d1[1] + d2[1]);
  const half = dacos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1]))) / 2;
  const r = FORK_FILLET_R;
  const dc = r / dsin(half);
  const dt = r / dtan(half);
  _fillet = {
    tip,
    center: [tip[0] + dir[0] * dc, tip[1] + dir[1] * dc],
    r,
    p1: [tip[0] + d1[0] * dt, tip[1] + d1[1] * dt],
    p2: [tip[0] + d2[0] * dt, tip[1] + d2[1] * dt],
    dir
  };
  return _fillet;
}
/** @type {any} */
let _fillet = null;

/** ¿(cx, off) es agua del redondeo de la punta (entre la punta y el arco)? */
function inForkFilletWater(cx, off) {
  const F = southForkFillet();
  // Entre las dos orillas (que van en curva: con rectas desde la punta quedaba una astilla de piso dentro del agua) y
  // solo hasta donde el arco toca cada una
  if (off < F.tip[1] - 0.5 || off > (cx > F.center[0] ? F.p2[1] : F.p1[1])) return false;
  if (cx < southCanalBanks(SOUTH_CANALS[0], off)[1] - 0.1 || cx > southCanalBanks(SOUTH_CANAL_BRANCHES[0], off)[0] + 0.1) return false;
  return Math.hypot(cx - F.center[0], off - F.center[1]) > F.r;
}

/** Puentes: solo pasa el puente (avenida, andenes y pretiles); el malecón del lado río se corta en cada caño. */
export const SOUTH_BRIDGE = Object.freeze({
  /** Borde del andén del puente del lado río (off) */
  walkEdge: -9.4,
  /** Borde exterior del pretil rojo del lado río (off) */
  parapetOuter: -10.3
});

/**
 * Orilla trabajada por el agua: parte cada tramo recto en pedazos de ~6 m corridos un poco hacia un lado u otro (los
 * puntos del plano se quedan). offOnly: corre solo en off (la orilla que se consulta por cx no puede devolverse).
 * @param {number[][]} pts
 * @param {{ amp?: number, maxCx?: number, offOnly?: boolean }} [opts] maxCx: de ahí en adelante queda como está (construida)
 */
function wornShore(pts, { amp = 2.4, maxCx = Infinity, offOnly = false } = {}) {
  const out = [];
  let s = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    out.push(a);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    // el borde junto al malecón y los puentes es de obra
    const worn = Math.max(a[1], b[1]) < -35 && Math.max(a[0], b[0]) <= maxCx && !(offOnly && Math.abs(dx) < 8);
    const n = worn ? Math.round(len / 6) : 0;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const u = s + len * t;
      const d = amp * Math.min(1, 3 * dsin(Math.PI * t)) * (0.62 * dsin(u / 5.3 + 1.1) + 0.38 * dsin(u / 2.9 + 4.2));
      const nx = offOnly ? 0 : -dy / len;
      const ny = offOnly ? 1 : dx / len;
      out.push([Number((a[0] + dx * t + nx * d).toFixed(2)), Number((a[1] + dy * t + ny * d).toFixed(2))]);
    }
    s += len;
  }
  out.push(pts[pts.length - 1]);
  return Object.freeze(out);
}

/**
 * Orillas reales del río del lado río (como el plano, sin líneas rectas): (cx, off) del borde del agua.
 * - mid: tierra con césped entre la boca de la Campiña y la del levadizo (de norte a sur)
 * - south: al sur del levadizo, la franja de tierra junto a la avenida (con la vía del lado río); más allá, río
 * - patch: el parche de césped del fondo, rodeado de río
 */
export const SOUTH_SHORE = Object.freeze({
  // Polígono: empieza al sur de la boca de la Campiña (que sigue abierta al río) y se abre hacia el norte mar adentro.
  // Por la orilla norte entra el río en una ensenada angosta en forma de gancho
  mid: wornShore([
    [50, -8], [50, -36], [57, -56], [67, -78], [79, -98], [82, -116],
    [80, -122], [70, -106], [58, -99], [42, -100], [28, -106], [17, -119], [16, -131], [22, -136], [30, -126], [44, -114],
    [58, -113], [68, -121], [74, -137],
    [69, -150], [61, -172], [52, -196],
    [38, -214], [24, -233], [4, -238], [-18, -246], [-36, -242], [-49, -226], [-62, -205], [-66, -180], [-71, -152],
    [-82, -124], [-92, -98], [-101, -70], [-109, -38], [-109, -8]
  ]),
  south: wornShore([
    [-178.2, -37.5], [-180.5, -88], [-186, -108], [-202, -124], [-224, -138], [-252, -150], [-280, -162], [-306, -174],
    [-326, -184], [-345, -196]
  ], { offOnly: true }),
  patch: wornShore([
    [-345, -206], [-318, -207], [-292, -214], [-266, -222], [-242, -220], [-216, -212], [-192, -208], [-168, -219],
    [-149, -234], [-137, -258], [-146, -279], [-170, -292], [-210, -297], [-262, -301], [-345, -305]
  ]),
  // Tierra ganada al río desde la Campiña hacia el norte: primero el bosque (orilla irregular, como el plano) hasta
  // cerca de la Calle 72; desde ahí, las construcciones del malecón una detrás de otra hacia el norte
  plaza: wornShore([
    [104, -8], [104, -36], [110, -62], [121, -92], [137, -115], [151, -133], [162, -128], [174, -122], [188, -128],
    [201, -133], [213, -115], [230, -100], [248, -88], [262, -80], [280, -78], [300, -74], [322, -70], [346, -72],
    [370, -70], [395, -78], [420, -80], [446, -79], [470, -76], [486, -64], [495, -48], [500, -30], [502, -8]
  ], { maxCx: 262 }),
  /** Bosque de árboles muy juntos entre la Campiña y las construcciones (cx hasta) */
  forestTo: 262,
  /** Franja de tierra oscura y fértil (con brotes de pasto) junto al malecón, en la tierra del medio */
  soil: Object.freeze({ cx0: -104, cx1: 47, width: 14 })
});

/** El malecón recto del lado río termina pasando el estribo sur del Puente Levadizo (de ahí al sur se abre la plazoleta curva). */
export const SOUTH_PROMENADE_END = -178.2;

/**
 * Interpola una polilínea de puntos de control [[cx, off, w?], ...] mediante spline suave Catmull-Rom cada `step` metros,
 * evitando tramos poligonales rectos o quiebres artificiales en vías, senderos y bordillos.
 * @param {ReadonlyArray<ReadonlyArray<number>>} ctrl
 * @param {number} [step]
 * @returns {ReadonlyArray<ReadonlyArray<number>>}
 */
export function smoothPolyline(ctrl, step = 1.6) {
  if (!ctrl || ctrl.length < 2) return ctrl || [];
  const out = [];
  const at = (i) => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  const cr = (p0, p1, p2, p3, t) => {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  };
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.ceil(segLen / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const pt = [Number(cr(p0[0], p1[0], p2[0], p3[0], t).toFixed(2)), Number(cr(p0[1], p1[1], p2[1], p3[1], t).toFixed(2))];
      if (p1.length > 2) {
        const w1 = p1[2] ?? 7;
        const w2 = p2[2] ?? w1;
        pt.push(Number((w1 + (w2 - w1) * (t * t * (3 - 2 * t))).toFixed(2)));
      }
      out.push(Object.freeze(pt));
    }
  }
  out.push(Object.freeze([...ctrl[ctrl.length - 1]]));
  return Object.freeze(out);
}

/** Caja [cx0, cx1, off0, off1] de cada polígono (para descartar rápido: se consulta cientos de miles de veces). */
const _polyBox = new WeakMap();

/** ¿(cx, off) dentro del polígono [[cx, off], ...]? */
function inPolygon(P, cx, off) {
  let b = _polyBox.get(P);
  if (!b) {
    b = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of P) {
      if (x < b[0]) b[0] = x;
      if (x > b[1]) b[1] = x;
      if (y < b[2]) b[2] = y;
      if (y > b[3]) b[3] = y;
    }
    _polyBox.set(P, b);
  }
  if (cx < b[0] || cx > b[1] || off < b[2] || off > b[3]) return false;
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i];
    const [xj, yj] = P[j];
    if (yi > off !== yj > off && cx < ((xj - xi) * (off - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Interpola una orilla [cx, off] (cx decreciente) en cx; null fuera de su tramo. */
function sampleShore(pts, cx) {
  if (cx > pts[0][0] || cx < pts[pts.length - 1][0]) return null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [a0, b0] = pts[i];
    const [a1, b1] = pts[i + 1];
    if (cx <= a0 && cx >= a1) return b0 + ((b1 - b0) * (a0 - cx)) / Math.max(1e-6, a0 - a1);
  }
  return null;
}

/**
 * Borde del agua (off desde el eje de la avenida) donde la orilla real reemplaza la del GLB, o null: la tierra al sur
 * del levadizo (de ahí hacia el río es agua, salvo el parche).
 */
export function southShoreEdgeOff(cx) {
  if (cx <= SOUTH_SHORE.south[0][0]) return sampleShore(SOUTH_SHORE.south, Math.max(cx, SOUTH_SHORE.south[SOUTH_SHORE.south.length - 1][0]));
  return null;
}

/** ¿(cx, off) está en tierra rodeada de río: el césped entre los puentes o el parche del fondo? */
export function southShorePatchAt(cx, off) {
  return inPolygon(SOUTH_SHORE.mid, cx, off) || inPolygon(SOUTH_SHORE.patch, cx, off) || inPolygon(SOUTH_SHORE.plaza, cx, off);
}

/**
 * Plaza del malecón entre la Campiña y la Calle 72 (como el real). Lo que se trae del Sector Central tal cual (mismas
 * piezas del GLB, sin reflejar): from = centro en el corredor del Central, to = centro (cx, off) aquí; half = medio
 * largo a lo largo de cx y medio fondo. Los 4 locales son kioscos pequeños con mesas afuera.
 */
export const SOUTH_PLAZA = Object.freeze({
  moved: Object.freeze([
    Object.freeze({ id: 'shakira', nodes: Object.freeze(['destructible_estatua_de_shakira_plaza', 'destructible_shakira_statue', 'Shakira_plaza_shaped_perimeter_hedges']), from: Object.freeze([25, -15.65]), to: Object.freeze([320, -45]), half: Object.freeze([10.2, 10.2]), name: 'Estatua de Shakira' }),
    Object.freeze({ id: 'skatepark', nodes: Object.freeze(['destructible_skatepark_malecon_del_rio']), from: Object.freeze([69, -12.5]), to: Object.freeze([363, -47]), half: Object.freeze([24, 13.5]), name: 'Skatepark Malecón del Río' }),
    Object.freeze({ id: 'deportes', nodes: Object.freeze(['03_Recreation_and_sports_precinct']), from: Object.freeze([-21.65, -20.2]), to: Object.freeze([434, -52]), half: Object.freeze([37.8, 15.8]), name: 'Canchas, juegos y gimnasio' })
  ]),
  /** Estatua (colisión de su pedestal): medio tamaño en el marco del sector */
  statue: Object.freeze({ hx: 1.6, hz: 1.6, h: 7.3 }),
  /** Kioscos: cx0..cx1, fondo hacia el río desde off0 (la cara abierta mira al malecón) */
  kiosks: Object.freeze([
    Object.freeze({ id: 'local_1', label: 'COMIDAS', cx0: 268, cx1: 274.5, color: '#d64534' }),
    Object.freeze({ id: 'local_2', label: 'JUGOS', cx0: 277, cx1: 283.5, color: '#f2b705' }),
    Object.freeze({ id: 'local_3', label: 'CAFÉ', cx0: 286, cx1: 292.5, color: '#2f6fa8' }),
    Object.freeze({ id: 'local_4', label: 'ARTESANÍAS', cx0: 295, cx1: 301.5, color: '#3f9a4c' })
  ]),
  kioskOff: Object.freeze([-50, -44]), // fondo (lado río) y frente (lado malecón)
  kioskH: 3.1,
  /** Mesas con sillas y sombrilla entre los kioscos y el malecón: [cx, off] */
  tables: Object.freeze([
    [269.5, -37], [273.5, -40.5], [278.5, -37], [282.5, -40.5], [287.5, -37], [291.5, -40.5], [296.5, -37], [300.5, -40.5]
  ]),
  /** Parquecito de césped con bancas y árboles (y más césped con árboles hacia el río) */
  parkBenches: Object.freeze([[307, -40, 0], [337, -40, 0], [391, -40, 0], [478, -40, 0], [484, -52, Math.PI]]),
  parkTrees: Object.freeze([[306, -60], [336, -58], [391, -58], [476, -60], [488, -44], [462, -72], [404, -72], [300, -66]]),
  /** Cabaña de madera en el bosque (se entra por la puerta del lado de la avenida) y su caminito de tierra */
  cabin: Object.freeze({ cx0: 117.5, cx1: 124.5, off0: -52, off1: -46, h: 3.2, door: 1.2 }),
  cabinPath: Object.freeze([[121, -8.5, 2.2], [123, -18, 2.2], [119.5, -30, 2.2], [121.5, -40, 2.2], [121, -45.6, 2.2]])
});

/** ¿(cx, off) cae en una pieza de la plaza (skatepark, Shakira, deportes, kioscos o sus mesas)? */
export function southPlazaBlocked(cx, off, margin = 0) {
  const P = SOUTH_PLAZA;
  for (const m of P.moved) {
    if (Math.abs(cx - m.to[0]) <= m.half[0] + margin && Math.abs(off - m.to[1]) <= m.half[1] + margin) return true;
  }
  const k0 = P.kiosks[0].cx0;
  const k1 = P.kiosks[P.kiosks.length - 1].cx1;
  return cx >= k0 - margin && cx <= k1 + margin && off >= P.kioskOff[0] - margin && off <= -33 + margin;
}

/** Tramo en cx donde el malecón del lado río se corta por el caño (el agua llega abierta al río). */
export function southCanalCutSpan(c) {
  return [c.cx - c.halfWater, c.cx + c.halfWater];
}

/**
 * Bordillo bajo de concreto alrededor de la franja verde del malecón (Franja 3): separa el césped del adoquín y del
 * sendero. Se pisa (sube 12 cm sobre el adoquín): el cliente lo dibuja y el servidor le pone suelo con las mismas
 * medidas. half: medio ancho; top: alto de arriba.
 */
export const SOUTH_LAWN_CURB = Object.freeze({ half: 0.1, top: 0.45 });
/** Tramos [cx0, cx1] del malecón ribereño (sin las bocas de los caños ni la tierra al sur del empalme). */
export function southPromenadeSpans(from = -280, to = 581) {
  const cuts = [...SOUTH_CANALS.map((c) => southCanalCutSpan(c)), [-400, SOUTH_PROMENADE_END]].sort((a, b) => a[0] - b[0]);
  const out = [];
  let cur = from;
  for (const [a, b] of cuts) {
    if (b <= cur || a >= to) continue;
    if (a > cur) out.push([cur, Math.min(a, to)]);
    cur = Math.max(cur, b);
  }
  if (cur < to) out.push([cur, to]);
  return out;
}

/**
 * Puntos (mundo del sector Sur) del bordillo del césped del malecón, cada `step` m: sus dos bordes largos y las cabeceras
 * de cada tramo. El servidor pone ahí cuadros de suelo de 2·half (las cajas de colisión no giran y el bordillo va en
 * diagonal en el mundo).
 */
export function southLawnCurbPoints(profile, step = 0.3) {
  const H = SOUTH_LAWN_CURB.half;
  const out = [];
  const at = (cx, off) => {
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    out.push({ x, z });
  };
  for (const [a, b] of southPromenadeSpans()) {
    for (let cx = a; cx <= b + 1e-6; cx += step) {
      const g = southPromenadeBands(cx).green;
      at(cx, g[0]);
      at(cx, g[1]);
    }
    for (const cx of [a + H, b - H]) {
      const g = southPromenadeBands(cx).green;
      for (let off = g[1]; off <= g[0] + 1e-6; off += step) at(cx, off);
    }
  }
  return out;
}

/** ¿Hay río junto a la baranda en cx? (no en los caños, ni donde hay tierra más allá del malecón, ni al sur) */
export function southRiverRailAt(cx, margin = 0) {
  if (cx < SOUTH_SHORE.south[0][0] + margin) return false;
  if (cx < SOUTH_SHORE.mid[0][0] + margin && cx > SOUTH_SHORE.mid[SOUTH_SHORE.mid.length - 1][0] - margin) return false;
  const pz = SOUTH_SHORE.plaza;
  if (cx > pz[0][0] - margin && cx < pz[pz.length - 1][0] + margin) return false;
  for (const c of SOUTH_CANALS) {
    const [a, b] = southCanalCutSpan(c);
    if (cx > a - margin && cx < b + margin) return false;
  }
  return true;
}
/**
 * Hasta dónde llega el agua de los caños tierra adentro (cz desde el eje de la avenida): pasa el límite del mapa unido
 * (UNIFIED_CITY_LIMIT_CZ, off ~420-435 según el punto de la avenida) y se pierde en el monte de afuera.
 */
export const SOUTH_CANAL_WEST_END = 500;
/** Las hileras de árboles de las orillas, hasta cerca del límite. */
const SOUTH_CANAL_TREES_END = 410;

/**
 * Recorrido de cada caño tierra adentro, como el real (no va recto): corrimiento en cx de su eje según la distancia
 * `off` (m) desde el eje de la avenida. Recto bajo el puente y en sus primeros metros; luego serpentea. La Campiña se
 * va hacia el batiente; el del batiente primero se abre hacia la Campiña y después vuelve.
 */
export const SOUTH_CANAL_COURSE = Object.freeze({
  campina: Object.freeze([[0, 0], [30, 0], [80, -12], [140, -28], [200, -44], [240, -52], [330, -60], [420, -72], [500, -58]]),
  batiente: Object.freeze([[0, 0], [30, 0], [90, -4], [150, -14], [200, -28], [240, -40], [330, -55], [420, -63], [500, -82]]),
  campina_norte: Object.freeze([[205, -46], [230, -38], [260, -15], [300, 20], [330, 42], [420, 76], [500, 84]])
});

/** Curva suave (Hermite con pendientes por diferencias) por los puntos [off, dcx]. */
function sampleCourse(pts, off) {
  if (off <= pts[0][0]) return pts[0][1];
  const n = pts.length;
  if (off >= pts[n - 1][0]) return pts[n - 1][1];
  let i = 0;
  while (i < n - 2 && off > pts[i + 1][0]) i++;
  const [t0, p0] = pts[i];
  const [t1, p1] = pts[i + 1];
  const slopeAt = (k) => {
    if (k <= 1 || k >= n - 1) return 0; // recto en el puente y al final
    return (pts[k + 1][1] - pts[k - 1][1]) / (pts[k + 1][0] - pts[k - 1][0]);
  };
  const h = t1 - t0;
  const t = (off - t0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * h * slopeAt(i) + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * h * slopeAt(i + 1);
}

function courseCx(c, off) {
  const pts = SOUTH_CANAL_COURSE[c.id];
  return c.cx + (pts ? sampleCourse(pts, off) : 0);
}

/** Donde la Campiña se abre en dos (off): ahí las orillas van limpias para que el redondeo de la punta empate. */
const FORK_CALM = Object.freeze([276, 40]);
const smoothStep = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Cuánto (m) se aparta cada orilla de su línea (+ = más agua): el caño se come la tierra en unas partes y la deja en
 * otras. Distinto en cada orilla; nada bajo el puente ni en sus primeros metros (muros de obra).
 * @param {{ id: string, halfWater: number }} c
 * @param {-1 | 1} side
 */
function bankWear(c, side, off) {
  const calm = smoothStep(26, 55, off);
  if (!calm) return 0;
  const fork = c.id === 'batiente' ? 1 : smoothStep(FORK_CALM[1] * 0.5, FORK_CALM[1] * 1.4, Math.abs(off - FORK_CALM[0]));
  const p = (c.id.length * 1.7 + (side > 0 ? 2.4 : 0)) % 6.28;
  const k = c.halfWater / 25;
  return calm * fork * k * (2.5 * dsin(off / 10.3 + p) + 1.5 * dsin(off / 4.7 + p * 2.3) + 0.5 * dsin(off / 2.6 + p * 3.1));
}

/**
 * Orillas [menor cx, mayor cx] del agua del caño a `off` m del eje de la avenida. El medio ancho va medido a lo largo
 * de cx (el corte del corredor): donde el caño va en diagonal el corte es más ancho, para que el cauce no cambie.
 * @returns {[number, number]}
 */
export function southCanalBanks(c, off) {
  const x = courseCx(c, off);
  const d = courseCx(c, off + 0.5) - courseCx(c, off - 0.5);
  const h = c.halfWater * Math.sqrt(1 + d * d);
  return [x - h - bankWear(c, -1, off), x + h + bankWear(c, 1, off)];
}

/** cx del medio del agua del caño a `off` m del eje de la avenida. */
export function southCanalCenterCx(c, off) {
  const [a, b] = southCanalBanks(c, off);
  return off <= 26 ? c.cx : (a + b) / 2;
}

/** Medio ancho del agua a lo largo de cx. */
export function southCanalHalfWidth(c, off) {
  const [a, b] = southCanalBanks(c, off);
  return (b - a) / 2;
}

/** Hasta dónde (en cx, desde c.cx) puede llegar el agua de un caño: lo más que se aparta su cauce más su ancho. */
const _canalReach = new Map();
function canalReach(c) {
  let r = _canalReach.get(c.id);
  if (r === undefined) {
    const pts = SOUTH_CANAL_COURSE[c.id] || [];
    let dev = 0;
    for (const [, d] of pts) dev = Math.max(dev, Math.abs(d));
    r = dev + c.halfWater * 3 + 4;
    _canalReach.set(c.id, r);
  }
  return r;
}

/** Caño cuya agua (más `margin` m de orilla) pasa por (cx, off) tierra adentro, o null. */
export function southCanalInland(cx, off, margin = 0) {
  for (const c of SOUTH_CANALS) {
    if (Math.abs(cx - c.cx) > canalReach(c) + margin) continue;
    const [a, b] = southCanalBanks(c, off);
    if (cx >= a - margin && cx <= b + margin) return c;
  }
  if (off > 200 && off < 330 && inForkFilletWater(cx, off)) return SOUTH_CANAL_BRANCHES[0];
  for (const b of SOUTH_CANAL_BRANCHES) {
    if (off < b.from - margin || off > SOUTH_CANAL_WEST_END) continue;
    if (Math.abs(cx - b.cx) > canalReach(b) + margin) continue;
    const [lo, hi] = southCanalBanks(b, off);
    if (cx >= lo - margin && cx <= hi + margin) return b;
  }
  return null;
}

/**
 * Dónde se separa el brazo del caño principal: off1, donde su orilla de mayor cx sale del agua del principal, y off2,
 * donde su orilla de menor cx sale (entre las dos el brazo se abre al principal).
 */
export function southBranchFork(branch) {
  const main = SOUTH_CANALS.find((c) => c.id === 'campina');
  const mainHi = (o) => southCanalCenterCx(main, o) + southCanalHalfWidth(main, o);
  let off1 = branch.from;
  let off2 = branch.from;
  for (let o = branch.from; o <= SOUTH_CANAL_WEST_END; o += 0.5) {
    if (southCanalCenterCx(branch, o) + southCanalHalfWidth(branch, o) <= mainHi(o)) off1 = o;
    if (southCanalCenterCx(branch, o) - southCanalHalfWidth(branch, o) <= mainHi(o)) off2 = o;
  }
  return { off1, off2 };
}

/** Rotonda de la Aleta del Tiburón (Ventana de Campeones): plaza central de 12 pétalos, anillo vial a cota unificada y andenes abiertos en bocas. */
export const ALETA = Object.freeze({
  cx: -232,
  czOff: 4, // corrida hacia el lado ciudad respecto al eje de la avenida
  plazaR: 21,
  ringOuterR: 30,
  walkOuterR: 33,
  plazaTop: 0.48,
  ringTop: 0.3,
  walkTop: 0.36,
  /** Bocas viales [angMin, angMax] en rad (atan2(cz - acz, cx - acx)) donde el andén y la línea exterior se abren sin cortar la vía */
  mouths: Object.freeze([
    Object.freeze([-0.54, 0.64]),   // Bifurcación norte (llegada/salida Puente Levadizo + isleta amarilla)
    Object.freeze([-2.16, -1.66]),  // Salida sureste hacia bahía de parqueadero en espina de pescado
    Object.freeze([2.18, 2.64]),    // Salida curva suroeste hacia Isla La Loma
    Object.freeze([2.80, 3.48])     // Salida sur hacia Isla La Loma (cruza +π)
  ]),
  /** El malecón se abre hacia el río alrededor de la rotonda */
  bump: 18.5,
  bumpHalf: 60,
  /** Arco: patas (desplazamiento desde el centro de la plaza: lx a lo largo de la avenida, lz transversal). El arco
   * mira hacia la avenida: la pata alta queda del lado ciudad y la otra del lado río. */
  legs: Object.freeze([
    Object.freeze({ lx: 0, lz: 11.5, hx: 1.7, hz: 3.0, top: 40 }),
    Object.freeze({ lx: 0, lz: -10.5, hx: 1.7, hz: 2.3, top: 31 })
  ])
});

/** ¿El ángulo polar `ang` (atan2(cz - acz, cx - acx)) cae dentro de alguna boca vial abierta de la rotonda de la Aleta? */
export function isAletaRoadMouth(ang, extraRad = 0) {
  const twoPi = Math.PI * 2;
  const a = ((ang % twoPi) + twoPi) % twoPi;
  for (const [m0, m1] of ALETA.mouths) {
    const s0 = (((m0 - extraRad) % twoPi) + twoPi) % twoPi;
    const s1 = (((m1 + extraRad) % twoPi) + twoPi) % twoPi;
    if (s0 <= s1 ? a >= s0 && a <= s1 : a >= s0 || a <= s1) return true;
  }
  return false;
}

/** Fases del puente levadizo. */
export const BASCULE_PHASE = Object.freeze({ CLOSED: 'closed', WARNING: 'warning', RAISING: 'raising', OPEN: 'open', LOWERING: 'lowering' });

/** Ciclo del puente levadizo (s): abajo, aviso (plumas bajan), sube, arriba, baja. */
export const BASCULE_CYCLE = Object.freeze({ period: 150, closed: 116, warning: 8, raising: 8, open: 12, lowering: 6, maxAngle: 1.2 });

/** Interpola el cz del eje de la Avenida del Río. */
export function sampleRoadProfileCz(profile, cx) {
  if (!profile?.length) return (cx / 280) * 11.8;
  if (cx <= profile[0][0]) return profile[0][1];
  const last = profile[profile.length - 1];
  if (cx >= last[0]) return last[1];
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if (cx >= a[0] && cx <= b[0]) {
      const t = (cx - a[0]) / Math.max(1e-4, b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return 0;
}

/** Corredor → mundo. */
export function corridorToWorldXZ(cx, cz) {
  return [(cx - cz) * SQRT1_2, (cx + cz) * SQRT1_2];
}

/** Mundo → corredor. */
export function worldToCorridorXZ(wx, wz) {
  return [(wx + wz) * SQRT1_2, (-wx + wz) * SQRT1_2];
}

function smooth01(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** 1 en todo el sector (el malecón ensanchado va de punta a punta). Se conserva por compatibilidad. */
export function southWidenFactor() {
  return 1;
}

/** Apertura de la ciclorruta hacia el río alrededor de la glorieta de la Calle 72 (0 lejos de ella). */
export function southCycleBulge(cx) {
  const d = Math.abs(cx - CALLE72_CENTER_CX);
  if (d >= CYCLE_BULGE_HALF) return 0;
  return CYCLE_BULGE * 0.5 * (1 + dcos((Math.PI * d) / CYCLE_BULGE_HALF));
}

/** Cuánto se abre el malecón hacia el río alrededor de la rotonda de la Aleta del Tiburón (0 lejos de ella). */
export function southAletaBump(cx) {
  const d = Math.abs(cx - ALETA.cx);
  if (d >= ALETA.bumpHalf) return 0;
  return ALETA.bump * 0.5 * (1 + dcos((Math.PI * d) / ALETA.bumpHalf));
}

/**
 * Bordes (desplazamiento cz desde el eje de la avenida, de mayor a menor) de cada franja del malecón en `cx`.
 * Cada par [a, b] cumple a >= b.
 */
export function southPromenadeBands(cx) {
  const B = SOUTH_BANDS;
  const bulge = southCycleBulge(cx);
  const aleta = southAletaBump(cx);
  const sepOuter = B.separatorCenter - B.separatorWidth * 0.5;
  const walk = [sepOuter, sepOuter - (B.walkWidth + bulge + aleta)];
  const curb1 = [walk[1], walk[1] - B.curbWidth];
  const cycle = [curb1[1], curb1[1] - B.cycleWidth];
  const curb2 = [cycle[1], cycle[1] - B.curbWidth];
  const paver = [curb2[1], curb2[1] - B.paverWidth];
  const green = [paver[1], paver[1] - (B.greenWidth - bulge + southJointBump(cx))];
  const trail = [green[1], green[1] - B.trailWidth];
  const railCenter = trail[1] - 0.03;
  return {
    k: 1,
    separator: [B.separatorCenter + B.separatorWidth * 0.5, sepOuter],
    walk,
    curb1,
    cycle,
    curb2,
    paver,
    green,
    trail,
    railCenter,
    rail: [railCenter + B.railWidth * 0.5, railCenter - B.railWidth * 0.5]
  };
}

/** Cuánto se corre hacia el río el borde del agua en `cx` (el malecón ensanchado le gana espacio al cauce). */
export function southRiverEdgeShift(cx) {
  return SOUTH_WIDEN_EXTRA + southAletaBump(cx) + southJointBump(cx);
}

/** Caño que pasa por `cx` (sobre el agua o el tablero de su puente), o null. */
export function southCanalAt(cx, margin = 0) {
  for (const c of SOUTH_CANALS) {
    if (Math.abs(cx - c.cx) <= c.deckHalf + margin) return c;
  }
  return null;
}

/**
 * Estado del puente levadizo en el reloj de atracciones (s): fase, ángulo del tablero (rad), plumas abajo y si se puede
 * pasar. Mismo cálculo en el servidor (suelo y caída al caño) y en el cliente (animación).
 */
export function southBasculeState(clockSec) {
  const C = BASCULE_CYCLE;
  const t = ((clockSec % C.period) + C.period) % C.period;
  /** @type {string} */
  let phase = BASCULE_PHASE.CLOSED;
  let angle = 0;
  let u = t - C.closed;
  if (u < 0) phase = BASCULE_PHASE.CLOSED;
  else if (u < C.warning) phase = BASCULE_PHASE.WARNING;
  else if ((u -= C.warning) < C.raising) {
    phase = BASCULE_PHASE.RAISING;
    angle = C.maxAngle * smooth01(u / C.raising);
  } else if ((u -= C.raising) < C.open) {
    phase = BASCULE_PHASE.OPEN;
    angle = C.maxAngle;
  } else {
    u -= C.open;
    phase = BASCULE_PHASE.LOWERING;
    angle = C.maxAngle * (1 - smooth01(u / C.lowering));
  }
  return { phase, angle, barriersDown: phase !== BASCULE_PHASE.CLOSED, passable: angle < 0.02 };
}

/**
 * Puente levadizo manejado desde su caseta: aviso con las plumas antes de subir, subida, arriba hasta que alguien lo
 * baja (o solo tras autoLowerSec), y bajada. Tiempos en s del reloj de atracciones.
 */
export const BASCULE_CONTROL = Object.freeze({ warning: 6, raising: 8, lowering: 6, autoLowerSec: 30, maxAngle: BASCULE_CYCLE.maxAngle });

/** Distancia (m) a la caseta (borde de su caja en planta) desde la que se maneja el puente. */
export const BASCULE_OPERATE_REACH = 2.6;

/**
 * Mando del puente: fase en que quedó la última orden, reloj en que empezó (since) y ángulo de partida (from). El estado
 * en cualquier momento sale de basculeControlState (el servidor lo decide y lo manda; el cliente lo anima igual).
 */
export function createBasculeControl() {
  return { phase: BASCULE_PHASE.CLOSED, since: 0, from: 0 };
}

/**
 * Estado del puente manejado en el reloj `clockSec`: recorre las fases que ya pasaron desde la última orden (aviso →
 * sube → arriba → baja solo → abajo). Mismo resultado en servidor y cliente.
 * @param {{ phase: string, since: number, from?: number } | null | undefined} ctrl
 */
export function basculeControlState(ctrl, clockSec) {
  const C = BASCULE_CONTROL;
  const M = C.maxAngle;
  let phase = ctrl?.phase || BASCULE_PHASE.CLOSED;
  let since = Number.isFinite(ctrl?.since) ? ctrl.since : 0;
  let from = Math.max(0, Math.min(M, ctrl?.from || 0));
  let angle = 0;
  let endsAt = Infinity;
  for (let guard = 0; guard < 6; guard++) {
    const u = clockSec - since;
    if (phase === BASCULE_PHASE.WARNING) {
      if (u < C.warning) {
        angle = 0;
        endsAt = since + C.warning;
        break;
      }
      phase = BASCULE_PHASE.RAISING;
      since += C.warning;
      from = 0;
    } else if (phase === BASCULE_PHASE.RAISING) {
      const dur = Math.max(0.2, (C.raising * (M - from)) / M);
      if (u < dur) {
        angle = from + (M - from) * smooth01(u / dur);
        endsAt = since + dur;
        break;
      }
      phase = BASCULE_PHASE.OPEN;
      since += dur;
    } else if (phase === BASCULE_PHASE.OPEN) {
      if (u < C.autoLowerSec) {
        angle = M;
        endsAt = since + C.autoLowerSec;
        break;
      }
      phase = BASCULE_PHASE.LOWERING;
      since += C.autoLowerSec;
      from = M;
    } else if (phase === BASCULE_PHASE.LOWERING) {
      const dur = Math.max(0.2, (C.lowering * from) / M);
      if (u < dur) {
        angle = from * (1 - smooth01(u / dur));
        endsAt = since + dur;
        break;
      }
      phase = BASCULE_PHASE.CLOSED;
      since += dur;
    } else {
      phase = BASCULE_PHASE.CLOSED;
      angle = 0;
      break;
    }
  }
  return { phase, angle, since, endsAt, barriersDown: phase !== BASCULE_PHASE.CLOSED, passable: angle < 0.02 };
}

/**
 * Orden desde la caseta ('raise' | 'lower' | 'toggle'): cambia `ctrl` y devuelve true si hizo algo. Subir con el puente
 * abajo arranca el aviso (plumas); bajar durante el aviso lo cancela; bajar o subir a medio camino parte del ángulo actual.
 */
export function commandBascule(ctrl, clockSec, action) {
  if (!ctrl) return false;
  const st = basculeControlState(ctrl, clockSec);
  const P = BASCULE_PHASE;
  const goingUp = st.phase === P.WARNING || st.phase === P.RAISING || st.phase === P.OPEN;
  const want = action === 'toggle' ? (goingUp ? 'lower' : 'raise') : action;
  if (want === 'raise') {
    if (st.phase === P.CLOSED) Object.assign(ctrl, { phase: P.WARNING, since: clockSec, from: 0 });
    else if (st.phase === P.LOWERING) Object.assign(ctrl, { phase: P.RAISING, since: clockSec, from: st.angle });
    else if (st.phase === P.OPEN) Object.assign(ctrl, { phase: P.OPEN, since: clockSec, from: st.angle }); // reinicia la espera
    else return false;
    return true;
  }
  if (want === 'lower') {
    if (st.phase === P.WARNING) Object.assign(ctrl, { phase: P.CLOSED, since: clockSec, from: 0 });
    else if (st.phase === P.RAISING || st.phase === P.OPEN) Object.assign(ctrl, { phase: P.LOWERING, since: clockSec, from: st.angle });
    else return false;
    return true;
  }
  return false;
}

/** ¿(x, z) en mundo está a `reach` m o menos de la caja en planta de la caseta `cab` (con x, z y medidas en mundo)? */
export function nearBasculeCabin(cab, x, z, reach = BASCULE_OPERATE_REACH) {
  if (!cab) return false;
  // La caseta va a lo largo de la avenida (giro de 45° del corredor): medir en el marco del corredor
  const [cx, cz] = worldToCorridorXZ(x - cab.x, z - cab.z);
  const dx = Math.max(0, Math.abs(cx) - cab.hl);
  const dz = Math.max(0, Math.abs(cz) - cab.hw);
  return Math.hypot(dx, dz) <= reach;
}

/**
 * Marco local de la intersección de la Calle 72: centro en el eje de la avenida y giro según su pendiente (el mismo con
 * que el cliente coloca la glorieta y el ramal oeste).
 */
export function calle72Frame(profile) {
  const cx0 = CALLE72_CENTER_CX;
  const cz0 = sampleRoadProfileCz(profile, cx0);
  const slope = datan2(sampleRoadProfileCz(profile, cx0 + 20) - sampleRoadProfileCz(profile, cx0 - 20), 40);
  const cos = dcos(slope);
  const sin = dsin(slope);
  return {
    cx0,
    cz0,
    slope,
    /** Corredor → local (lx a lo largo de la avenida, lz hacia el oeste por la Calle 72). */
    toLocal(cx, cz) {
      const dx = cx - cx0;
      const dz = cz - cz0;
      return [dx * cos + dz * sin, -dx * sin + dz * cos];
    },
    /** Local → corredor. */
    toCorridor(lx, lz) {
      return [cx0 + lx * cos - lz * sin, cz0 + lx * sin + lz * cos];
    }
  };
}

/** ¿Está (cx, cz) sobre el ramal oeste de la Calle 72 (calzada, andenes y esquinas), con `margin` metros de holgura? */
export function isOnCalle72Arm(frame, cx, cz, margin = 0) {
  const [lx, lz] = frame.toLocal(cx, cz);
  const A = CALLE72_ARM;
  const half = A.roadHalf + A.walkWidth + margin;
  return Math.abs(lx) <= half && lz >= A.roadStartLz - 0.5 - margin && lz <= A.roadEndLz + margin;
}

/** Centro de la rotonda de la Aleta en el corredor. */
export function aletaCenter(profile) {
  return [ALETA.cx, sampleRoadProfileCz(profile, ALETA.cx) + ALETA.czOff];
}

/** Distancia (m) de (cx, cz) al centro de la rotonda de la Aleta. */
export function aletaDistance(profile, cx, cz) {
  const [ax, az] = aletaCenter(profile);
  return Math.hypot(cx - ax, cz - az);
}

/**
 * Contexto precalculado de la Zona Sur para consultas rápidas por punto (suelo, agua, árboles).
 * @param {number[][]} profile
 */
export function createSouthContext(profile) {
  const frame = calle72Frame(profile);
  const [acx, acz] = aletaCenter(profile);
  const ctx = {
    profile,
    frame,
    aleta: { cx: acx, cz: acz },
    /** Reloj de atracciones (s): lo actualiza el servidor cada tick y el cliente al animar. */
    clock: 0,
    /** Mando del puente levadizo: lo maneja el servidor desde la caseta y lo manda a todos (commandBascule) */
    bascule: createBasculeControl(),
    /** Estado del puente levadizo en el reloj actual (fase, ángulo, plumas, paso). */
    basculeState() {
      return basculeControlState(ctx.bascule, ctx.clock);
    },
    basculePassable() {
      return basculeControlState(ctx.bascule, ctx.clock).passable;
    },
    /** 'plaza' | 'ring' | 'walk' | null según la rotonda de la Aleta (las bocas viales quedan a nivel de calzada 'ring'). */
    aletaZone(cx, cz) {
      const d = Math.hypot(cx - acx, cz - acz);
      if (d <= ALETA.plazaR) return 'plaza';
      if (d <= ALETA.ringOuterR) return 'ring';
      if (d <= ALETA.walkOuterR) {
        return isAletaRoadMouth(datan2(cz - acz, cx - acx)) ? 'ring' : 'walk';
      }
      return null;
    },
    /**
     * Agua del caño bajo (cx, cz): el caño (si lo hay) cuando el punto está sobre su agua y no sobre un tablero
     * transitable (el batiente levantado deja el hueco abierto).
     */
    canalWaterAt(cx, cz) {
      const rCz = sampleRoadProfileCz(profile, cx);
      const off = cz - rCz;
      if (off > SOUTH_CANAL_WEST_END) return null;
      const c = southCanalAt(cx, 0);
      const onDeck = off <= SOUTH_BANDS.westWalkOuter + 0.3 && off >= SOUTH_BRIDGE.parapetOuter - 0.3;
      if (c && onDeck) {
        if (c.bascule && !ctx.basculePassable() && Math.abs(cx - c.cx) <= c.deckHalf - c.frame) return c;
        return null;
      }
      // Fuera del tablero: agua en el cauce, de la boca en el río (el malecón se corta) hasta tierra adentro, donde
      // serpentea; más allá de la baranda es el río (getRiverEdgeCz)
      if (off < southPromenadeBands(cx).railCenter - 0.5) return null;
      return southCanalInland(cx, off);
    },
    /**
     * Caño que pasa por debajo del tablero de un puente en (cx, cz) (el batiente, solo si está abajo): ahí abajo hay agua
     * y fondo de caño; el tablero es una losa transitable (colisiones 'bridge_deck' de maleconMap.js), no tierra maciza.
     */
    canalUnderDeck(cx, cz) {
      const off = cz - sampleRoadProfileCz(profile, cx);
      if (off > SOUTH_BANDS.westWalkOuter + 0.3 || off < SOUTH_BRIDGE.parapetOuter - 0.3) return null;
      const c = southCanalAt(cx, 0);
      if (!c) return null;
      if (c.bascule && !ctx.basculePassable() && Math.abs(cx - c.cx) <= c.deckHalf - c.frame) return null; // levantado: agua
      return c;
    }
  };
  return ctx;
}

/**
 * Árboles del GLB que no se plantan en la Zona Sur: en el cauce o el malecón ensanchado, sobre la Calle 72, en los caños
 * o en la rotonda de la Aleta. El cliente no los dibuja y el servidor no les pone colisión.
 * @param {'palm' | 'mangrove'} kind
 */
export function isSouthTreeHidden(kind, wx, wz, profile, frame = calle72Frame(profile)) {
  const [cx, cz] = worldToCorridorXZ(wx, wz);
  const rCz = sampleRoadProfileCz(profile, cx);
  if (isOnCalle72Arm(frame, cx, cz, 1.5)) return true;
  if (cz < rCz - 7.0) return true; // calzada del lado río, malecón y cauce
  if (cz < rCz + SOUTH_BANDS.westWalkOuter + 1) return true; // calzada y andén oeste
  if (aletaDistance(profile, cx, cz) <= ALETA.walkOuterR + 2) return true;
  if (southCanalInland(cx, cz - rCz, 3)) return true;
  // Los árboles grandes (manglares) con su copa: más holgura alrededor de bodegas, patios y vías
  if (southIndustrialBlocked(profile, cx, cz - rCz, kind === 'mangrove' ? 3.5 : 2)) return true;
  return false;
}

/** Generador determinista pequeño (mismo resultado en cliente y servidor). */
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Mobiliario y vegetación de la Zona Sur (posiciones en mundo):
 * - bancas de concreto y árboles jóvenes en la franja verde del malecón, farolas en la Franja 1, pendones en la baranda
 * - árboles en los lotes del lado ciudad y en las orillas de los caños
 */
export function southPromenadeFurniture(profile) {
  /** @type {Array<{ x: number, z: number, yaw: number }>} */
  const benches = [];
  /** @type {Array<{ x: number, z: number, scale: number }>} */
  const trees = [];
  /** @type {Array<{ x: number, z: number, scale: number, kind: number }>} */
  const lotTrees = [];
  /** @type {Array<{ x: number, z: number }>} */
  const lamps = [];
  /** @type {Array<{ x: number, z: number, yaw: number }>} */
  const banners = [];
  const frame = calle72Frame(profile);
  const yawAt = (cx) => {
    const [x0, z0] = corridorToWorldXZ(cx - 1, sampleRoadProfileCz(profile, cx - 1));
    const [x1, z1] = corridorToWorldXZ(cx + 1, sampleRoadProfileCz(profile, cx + 1));
    return datan2(x1 - x0, z1 - z0);
  };
  // Sin mobiliario sobre los caños ni al sur del final del malecón
  // (ni sobre el caminito de la cabaña)
  const blocked = (cx, margin) =>
    Boolean(southCanalAt(cx, margin)) || cx < SOUTH_PROMENADE_END + margin || Math.abs(cx - SOUTH_PLAZA.cabinPath[0][0]) < 3 + margin;

  // Franja verde: un árbol joven cada 9 m y una banca cada 18 m (entre árboles), mirando al río
  let n = 0;
  for (let cx = -274; cx <= 578; cx += 9) {
    n++;
    if (blocked(cx, 4)) continue;
    const bands = southPromenadeBands(cx);
    const greenW = bands.green[0] - bands.green[1];
    if (greenW < 2.6) continue;
    const mid = (bands.green[0] + bands.green[1]) * 0.5;
    // En zigzag a lo ancho de la franja y algo corridos a lo largo: no una fila recta
    const across = (n % 2 ? 1 : -1) * Math.min(0.9, greenW * 0.5 - 1.1);
    const along = (((n * 37) % 11) - 5) * 0.28;
    const [tx, tz] = corridorToWorldXZ(cx + along, sampleRoadProfileCz(profile, cx + along) + mid - 0.4 + across);
    trees.push({ x: tx, z: tz, scale: 0.8 + ((n * 7) % 5) * 0.08 });
    if (n % 2 === 0 && !blocked(cx + 4.5, 4)) {
      const [x, z] = corridorToWorldXZ(cx + 4.5, sampleRoadProfileCz(profile, cx + 4.5) + bands.green[0] - 0.9);
      benches.push({ x, z, yaw: yawAt(cx + 4.5) });
    }
  }
  for (let cx = -276; cx <= 578; cx += 24) {
    if (blocked(cx, 2)) continue;
    const bands = southPromenadeBands(cx);
    const rCz = sampleRoadProfileCz(profile, cx);
    if (aletaDistance(profile, cx, rCz + bands.walk[0] - 0.75) <= ALETA.walkOuterR + 1) continue;
    const [x, z] = corridorToWorldXZ(cx, rCz + bands.walk[0] - 0.75);
    lamps.push({ x, z });
  }
  for (let cx = -276; cx <= 578; cx += 10) {
    // Pendones solo sobre la baranda del río (no en las bocas de los caños ni en la tierra nueva)
    if (!southRiverRailAt(cx, 1)) continue;
    const bands = southPromenadeBands(cx);
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + bands.railCenter);
    banners.push({ x, z, yaw: yawAt(cx) });
  }

  // Dónde no va ningún árbol de los lotes: agua, vías, bodegas, la Calle 72, la Aleta y la caseta del levadizo
  const cab = basculeCabin(profile);
  const treeBlocked = (cx, off, margin) => {
    const cz = sampleRoadProfileCz(profile, cx) + off;
    if (off >= 0 && off < SOUTH_BANDS.westWalkOuter + 2) return true; // calzada, andén y cerca
    if (off < 0) {
      // Lado río: solo en tierra (orillas reales), lejos del agua, del malecón, de la plazoleta del caño y de la bahía de parqueadero
      const near = [[margin, 0], [-margin, 0], [0, margin], [0, -margin]];
      const onLand = southShorePatchAt(cx, off)
        ? near.every(([dx, dy]) => southShorePatchAt(cx + dx, off + dy))
        : (() => {
            const edge = southShoreEdgeOff(cx);
            return edge !== null && off >= edge + margin + 2;
          })();
      if (!onLand) return true;
      if (cx > SOUTH_PROMENADE_END - 4 && off > southPromenadeBands(cx).railCenter - SOUTH_SHORE.soil.width - 3) return true;
      if (cx <= SOUTH_PROMENADE_END - 4 && off > -14) return true;
      if (southCanoPlazaBlocked(cx, off, margin + 2.5)) return true;
    }
    if (isOnCalle72Arm(frame, cx, cz, 4)) return true;
    if (aletaDistance(profile, cx, cz) <= ALETA.walkOuterR + 5) return true;
    if (southCanalInland(cx, off, margin)) return true;
    if (southIndustrialBlocked(profile, cx, off, margin)) return true;
    if (off > 0 && southCityBlocked(profile, cx, off, margin)) return true;
    if (cab && Math.abs(cx - cab.cx) < 7 && Math.abs(off - (SOUTH_BANDS.westWalkOuter + 3.4)) < 6) return true;
    return false;
  };
  const rnd = lcg(0x4c6f6d61);
  for (let i = 0; i < 1300 && lotTrees.length < 240; i++) {
    const cx = -275 + rnd() * 850;
    const off = 14 + dpow(rnd(), 1.4) * 160;
    const rCz = sampleRoadProfileCz(profile, cx);
    const cz = rCz + off;
    if (treeBlocked(cx, off, 4)) continue;
    const [x, z] = corridorToWorldXZ(cx, cz);
    lotTrees.push({ x, z, scale: 1.8 + rnd() * 1.0, kind: Math.floor(rnd() * 3) });
  }
  // Orillas de los caños: dos hileras de árboles muy juntos a cada lado (las copas se tocan), tierra adentro
  for (const c of [...SOUTH_CANALS, ...SOUTH_CANAL_BRANCHES]) {
    const from = Math.max(SOUTH_BANDS.westWalkOuter + 5, 'from' in c ? c.from : 0);
    for (const side of [1, -1]) {
      for (const [row, gap] of [[0, 3.6], [1, 9.6]]) {
        for (let off = from + row * 3.3; off <= SOUTH_CANAL_TREES_END; off += 6.6) {
          const jit = ((off * 13 + row * 7) % 5) * 0.3;
          const offJ = off + ((((off * 29 + row * 11 + side * 5) % 9) + 9) % 9 - 4) * 0.45;
          const cx = southCanalCenterCx(c, offJ) + side * (southCanalHalfWidth(c, offJ) + gap + jit);
          if (treeBlocked(cx, offJ, 1.6)) continue;
          const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + offJ);
          lotTrees.push({ x, z, scale: 3.2 + ((off * 7) % 6) * 0.1, kind: (Math.round(off) + row) % 3 });
        }
      }
    }
  }
  // Bosques: árboles a ~7 m (malla con desorden), copas de ~7 m tocándose
  let g = 0;
  for (const grove of SOUTH_GROVES) {
    const step = 'shrubs' in grove && grove.shrubs ? 4.6 : 6.8;
    let gc = 0;
    for (let a = -grove.rx; a <= grove.rx; a += step, gc++) {
      // Tresbolillo: cada columna corrida media celda, y desorden de ±30 % de la celda
      for (let b = -grove.ro + (gc % 2) * step * 0.5; b <= grove.ro; b += step) {
        g++;
        if ((a / grove.rx) * (a / grove.rx) + (b / grove.ro) * (b / grove.ro) > 1) continue;
        const cx = grove.cx + a + (((g * 37) % 11) - 5) * step * 0.06;
        const off = grove.off + b + (((g * 53) % 11) - 5) * step * 0.06;
        if (treeBlocked(cx, off, 1.4)) continue;
        const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
        // Con arbustos: uno de cada dos es un arbusto bajo (árbol a escala chica)
        const shrub = 'shrubs' in grove && grove.shrubs && g % 2 === 0;
        lotTrees.push({ x, z, scale: shrub ? 0.9 + ((g * 7) % 5) * 0.12 : 3.3 + ((g * 7) % 6) * 0.1, kind: g % 3 });
      }
    }
  }
  // Bosque entre la Campiña y las construcciones: árboles muy juntos hasta la orilla, con la cabaña y su caminito
  {
    const pz = SOUTH_SHORE.plaza;
    const c = SOUTH_PLAZA.cabin;
    let q = 0;
    let qc = 0;
    for (let cx = 106; cx <= SOUTH_SHORE.forestTo; cx += 6.8, qc++) {
      for (let off = -36 - (qc % 2) * 3.4; off >= -135; off -= 6.8) {
        q++;
        const jx = cx + (((q * 37) % 11) - 5) * 0.4;
        const jo = off + (((q * 53) % 11) - 5) * 0.4;
        if (!inPolygon(pz, jx, jo) || !inPolygon(pz, jx, jo - 2.5) || !inPolygon(pz, jx + 2.5, jo) || !inPolygon(pz, jx - 2.5, jo)) continue;
        if (jo > southPromenadeBands(jx).railCenter - 4) continue;
        if (jx > c.cx0 - 5 && jx < c.cx1 + 5 && jo > c.off0 - 5 && jo < c.off1 + 4) continue;
        if (southRoadDistance(SOUTH_PLAZA.cabinPath, jx, jo).dist < 3) continue;
        if (southCanalInland(jx, jo, 2)) continue;
        const [x, z] = corridorToWorldXZ(jx, sampleRoadProfileCz(profile, jx) + jo);
        lotTrees.push({ x, z, scale: 3.3 + ((q * 7) % 6) * 0.1, kind: q % 3 });
      }
    }
  }
  // Plaza: bancas y árboles del parquecito y del césped hacia el río
  for (const [cx, off, yaw] of SOUTH_PLAZA.parkBenches) {
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    benches.push({ x, z, yaw: yawAt(cx) + yaw });
  }
  for (const [cx, off] of SOUTH_PLAZA.parkTrees) {
    if (southPlazaBlocked(cx, off, 2)) continue;
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    lotTrees.push({ x, z, scale: 2.8 + ((cx * 7) % 5) * 0.15, kind: Math.round(cx) % 3 });
  }
  // Parche del fondo: unos pocos árboles sueltos
  const rl = lcg(0x6c61776e);
  let placed = 0;
  for (let i = 0; i < 400 && placed < 9; i++) {
    const cx = -330 + rl() * 190;
    const off = -300 + rl() * 95;
    if (!inPolygon(SOUTH_SHORE.patch, cx, off) || treeBlocked(cx, off, 4)) continue;
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    lotTrees.push({ x, z, scale: 2.6 + rl() * 0.9, kind: Math.floor(rl() * 3) });
    placed++;
  }
  // Césped entre los puentes: el centro es pasto abierto; árboles muy juntos (copas tocándose) en una franja junto a la
  // tierra fértil, a lo largo de la orilla norte y este (alrededor de la ensenada) y de la orilla sur
  const mid = SOUTH_SHORE.mid;
  const shoreDist = (cx, off) => {
    let best = Infinity;
    for (let k = 0; k < mid.length; k++) {
      const [ax, ay] = mid[k];
      const [bx, by] = mid[(k + 1) % mid.length];
      if (ay > -12 && by > -12) continue; // el lado bajo el malecón no es orilla
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (off - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(cx - (ax + dx * t), off - (ay + dy * t)));
    }
    return best;
  };
  let m = 0;
  let mc = 0;
  for (let cx = 84; cx >= -110; cx -= 6.8, mc++) {
    for (let off = -40 - (mc % 2) * 3.4; off >= -250; off -= 6.8) {
      m++;
      const jx = cx + (((m * 37) % 11) - 5) * 0.4;
      const jo = off + (((m * 53) % 11) - 5) * 0.4;
      if (!inPolygon(mid, jx, jo)) continue;
      const besideSoil = jo >= -63 && jo <= -46 && jx > -95 && jx < 48;
      const d = shoreDist(jx, jo);
      const northEast = d < 14 && jx > -12 && jo < -92;
      const south = d < 14 && jx < -44;
      if (!besideSoil && !northEast && !south) continue;
      if (treeBlocked(jx, jo, 2.5)) continue;
      const [x, z] = corridorToWorldXZ(jx, sampleRoadProfileCz(profile, jx) + jo);
      lotTrees.push({ x, z, scale: 3.3 + ((m * 7) % 6) * 0.1, kind: m % 3 });
    }
  }
  // Extremo Sur lado río (Foto 2 y Foto 3):
  // 1) Árboles alrededor de la caseta blanca junto al parqueadero y a lo largo del paseo curvo al mirador del caño
  for (const [cx, off, sc, kd] of SOUTH_CANO_PLAZA.trees) {
    if (southCanalInland(cx, off, 1.5)) continue;
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    lotTrees.push({ x, z, scale: sc, kind: kd });
  }
  // 2) Bosque denso de ribera detrás del sendero diagonal (E.riverRoad) hasta la orilla curva del Magdalena, dejando
  //    despejada la pradera/talud abierto entre la bahía del parqueadero y el sendero (tal como en la Foto 2)
  {
    let rs = 0;
    let rc = 0;
    for (let cx = -182; cx >= -340; cx -= 6.4, rc++) {
      const edge = southShoreEdgeOff(cx);
      if (edge === null) continue;
      // Borde interior orgánico del bosque: siempre al este (más negativo en off) del sendero diagonal riverRoad
      const trailOff = -12.5 - ((cx + 181) / (-342 + 181)) * 95.5;
      const forestStart = trailOff - 8.5 + dsin(cx * 0.11) * 3.2;
      for (let off = forestStart - (rc % 2) * 3.2; off >= edge + 5.5; off -= 6.4) {
        rs++;
        const jx = cx + (((rs * 37) % 11) - 5) * 0.36;
        const jo = off + (((rs * 53) % 11) - 5) * 0.36;
        if (treeBlocked(jx, jo, 1.8)) continue;
        const [x, z] = corridorToWorldXZ(jx, sampleRoadProfileCz(profile, jx) + jo);
        const shrub = rs % 5 === 0;
        lotTrees.push({ x, z, scale: shrub ? 1.25 + (rs % 3) * 0.15 : 3.0 + ((rs * 7) % 6) * 0.12, kind: rs % 3 });
      }
    }
  }
  // Lado ciudad entre la Calle 69 y la 72: árboles con arbustos en las franjas del plano y unos pocos en el parque
  {
    let h = 0;
    for (const r of SOUTH_CITY.groves) {
      for (let cx = r.cx0 + 2; cx <= r.cx1 - 1; cx += 5.4) {
        for (let off = r.off0 + 2; off <= r.off1 - 1; off += 5.4) {
          h++;
          const jx = cx + (((h * 37) % 11) - 5) * 0.2;
          const jo = off + (((h * 53) % 11) - 5) * 0.2;
          if (treeBlocked(jx, jo, 1.2) || isOnCalle72Arm(frame, jx, sampleRoadProfileCz(profile, jx) + jo, 3)) continue;
          const [x, z] = corridorToWorldXZ(jx, sampleRoadProfileCz(profile, jx) + jo);
          const shrub = h % 3 === 0;
          lotTrees.push({ x, z, scale: shrub ? 1 + (h % 4) * 0.12 : 2.6 + (h % 5) * 0.15, kind: h % 3 });
        }
      }
    }
    for (const [cx, off] of [[500, 30], [500, 140], [500, 190], [440, 290], [460, 345], [415, 375], [505, 240], [430, 230]]) {
      const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
      lotTrees.push({ x, z, scale: 2.2, kind: 0 });
    }
  }
  // Arbolitos de decoración junto a las vías de la zona de bodegas
  for (const [cx, o0, o1] of SOUTH_INDUSTRIAL.decorRows) {
    for (let off = o0; off <= o1; off += 8) {
      if (southCanalInland(cx, off, 1.5)) continue;
      const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
      lotTrees.push({ x, z, scale: 1.3, kind: 2 });
    }
  }
  return { benches, trees, lotTrees, lamps, banners };
}

/**
 * Radio del tronco a la altura del cuerpo (m por unidad de escala) de los árboles nuevos: 0 roble morado, 1 mangle de
 * ribera (se abre con sus raíces aéreas), 2 uva de playa. Medido sobre los modelos con el alto de los lotes (2.6 m).
 */
export const GROVE_TREE_TRUNK = Object.freeze([0.137, 0.285, 0.243]);

/**
 * Radio de colisión de un árbol de lotes, bosque o manglar: el de su modelo a su escala (antes todos 0.4 m, y el mangle
 * se atravesaba hasta el tronco). modelH: alto con que se cargó el modelo (2.6 lotes, 5.4 manglares del GLB).
 * @param {number} kind
 * @param {number} scale
 * @param {number} [modelH]
 */
export function groveTreeRadius(kind, scale, modelH = 2.6) {
  const k = GROVE_TREE_TRUNK[kind];
  if (k === undefined) return 0.4;
  return Math.max(0.3, Math.min(1.5, (k * scale * modelH) / 2.6));
}

/** Medidas de colisión del mobiliario (las mismas que dibuja el cliente). */
export const SOUTH_FURNITURE_SIZE = Object.freeze({
  benchHalf: 0.62, // caja AABB de la banca girada 45°
  benchTop: 0.46,
  treeRadius: 0.24,
  treeTop: 3.6,
  lotTreeRadius: 0.4,
  lotTreeTop: 1.9, // por unidad de escala (el árbol mide 2 m por unidad)
  lampRadius: 0.14,
  lampTop: 6.6,
  railTop: 1.42
});

/**
 * Lleva un punto de aparición (vehículo, botín) fuera del agua de los caños, del tablero del batiente y de la plaza de
 * la Aleta, corriéndolo a lo largo de la avenida.
 */
export function relocateOffSouthFeatures(profile, wx, wz) {
  const [cx0, cz] = worldToCorridorXZ(wx, wz);
  let cx = cx0;
  const off = cz - sampleRoadProfileCz(profile, cx);
  for (let tries = 0; tries < 6; tries++) {
    const c = southCanalAt(cx, 3);
    if (c && (c.bascule || Math.abs(cx - c.cx) <= c.halfWater + 1)) {
      cx = c.cx + (cx >= c.cx ? 1 : -1) * (c.deckHalf + 6);
      continue;
    }
    const ci = southCanalInland(cx, off, 1);
    if (ci) {
      const center = southCanalCenterCx(ci, off);
      cx = center + (cx >= center ? 1 : -1) * (southCanalHalfWidth(ci, off) + 6);
      continue;
    }
    if (southIndustrialBlocked(profile, cx, off, 1, false)) {
      cx += 30;
      continue;
    }
    const cz2 = sampleRoadProfileCz(profile, cx) + off;
    if (aletaDistance(profile, cx, cz2) <= ALETA.walkOuterR + 2) {
      cx = ALETA.cx + ALETA.walkOuterR + 8;
      continue;
    }
    break;
  }
  return corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
}

/** Tramos donde se corta lo que va a lo largo del andén oeste (cerca, farolas): ramal de la Calle 72, caños y la Aleta. */
function westEdgeBlocked(profile, cx, margin = 0) {
  if (cx < SOUTH_PROMENADE_END + margin) return true;
  const lo = CALLE72_CENTER_CX - (CALLE72_ARM.roadHalf + CALLE72_ARM.walkWidth + CALLE72_ARM.cornerRadius) + 2;
  const hi = CALLE72_CENTER_CX + (CALLE72_ARM.roadHalf + CALLE72_ARM.walkWidth + CALLE72_ARM.cornerRadius) - 2;
  if (cx > lo - margin && cx < hi + margin) return true;
  const c = southCanalAt(cx, margin);
  if (c) return true;
  // Entrada a la zona industrial, boca de la Calle 69 y entrada del parque de diversiones
  const g = SOUTH_INDUSTRIAL.gate;
  if (cx > g.cx0 - margin && cx < g.cx1 + margin) return true;
  const c69 = SOUTH_CITY.calle69;
  if (Math.abs(cx - c69.cx) < c69.half + 3 + margin) return true;
  const pe = SOUTH_CITY.park.entrance;
  if (cx > pe.cx0 - margin && cx < pe.cx1 + margin) return true;
  const off = SOUTH_BANDS.westWalkOuter;
  return aletaDistance(profile, cx, sampleRoadProfileCz(profile, cx) + off) <= ALETA.walkOuterR + 1 + margin;
}

/** Tramos de la cerca de malla y púas del lado ciudad (detrás del andén oeste): [{ x0, z0, x1, z1, yaw, wx, wz }]. */
export function southWestFenceSegments(profile) {
  const span = 3.2;
  const out = [];
  for (let cx = -250; cx < 577; cx += span) {
    if (westEdgeBlocked(profile, cx, 0) || westEdgeBlocked(profile, cx + span, 0)) continue;
    const off = SOUTH_BANDS.westWalkOuter;
    const [x0, z0] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    const [x1, z1] = corridorToWorldXZ(cx + span, sampleRoadProfileCz(profile, cx + span) + off);
    out.push({ x0, z0, x1, z1, wx: (x0 + x1) * 0.5, wz: (z0 + z1) * 0.5, yaw: datan2(x1 - x0, z1 - z0) + Math.PI * 0.5 });
  }
  return out;
}

/** Postes de alumbrado público del andén oeste: [{ x, z }]. */
export function southWestLamps(profile) {
  const out = [];
  for (let cx = -255; cx <= 578; cx += 30) {
    if (westEdgeBlocked(profile, cx, 3)) continue;
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + 9.8);
    out.push({ x, z });
  }
  return out;
}

/**
 * Caseta roja de control del puente levadizo (la del modelo puente-levadizo.glb: lado ciudad, junto a la bisagra, larga a
 * lo largo de la avenida): centro (cx, off desde el eje de la vía; x, z en mundo), medio largo (hl, a lo largo de la
 * avenida), medio ancho (hw) y alto.
 */
export function basculeCabin(profile) {
  const c = SOUTH_CANALS.find((k) => k.bascule);
  if (!c) return null;
  const cx = c.cx + c.deckHalf - c.frame + 8.36;
  const off = SOUTH_BANDS.westWalkOuter + 3.4;
  const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
  return { cx, off, x, z, hl: 4.36, hw: 1.77, h: 4.15, hx: 3.0, hz: 1.7 };
}

/**
 * Patas del pórtico rojo del puente levadizo (modelo puente-levadizo.glb, con el vano estirado al caño): a cada lado del
 * tablero, sobre las pilas de los dos estribos. Huella a lo largo de la avenida (dcx desde el centro del caño) y fuera del
 * pretil (off), en postes de colisión (mundo). top: alto del pórtico.
 */
export const BASCULE_PORTAL = Object.freeze({ dcx: Object.freeze([24.3, 27.2]), off: Object.freeze([10.8, 12.3]), top: 14.4 });

/** Postes que rellenan las 4 patas del pórtico del puente levadizo (mundo). */
export function basculePortalLegPosts(profile) {
  const c = SOUTH_CANALS.find((k) => k.bascule);
  if (!c) return [];
  const P = BASCULE_PORTAL;
  const half = 0.4;
  /** @type {Array<{ x: number, z: number, half: number, top: number }>} */
  const posts = [];
  const steps = (a, b) => {
    const n = Math.max(1, Math.ceil((b - a - 2 * half) / 0.5));
    return Array.from({ length: n + 1 }, (_, i) => a + half + ((b - a - 2 * half) * i) / n);
  };
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) {
      for (const d of steps(P.dcx[0], P.dcx[1])) {
        const cx = c.cx + end * d;
        for (const o of steps(P.off[0], P.off[1])) {
          const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + side * o);
          posts.push({ x, z, half, top: P.top });
        }
      }
    }
  }
  return posts;
}

/**
 * Árboles y bancas de la plaza de la Aleta del Tiburón (en mundo), alrededor del arco como en la foto: un anillo de
 * árboles junto al borde y bancas de concreto mirando al monumento.
 */
export function aletaPlazaProps(profile) {
  const [acx, acz] = aletaCenter(profile);
  /** @type {Array<{ x: number, z: number, scale: number }>} */
  const trees = [];
  /** @type {Array<{ x: number, z: number, yaw: number }>} */
  const benches = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    // Sin árboles pegados a las patas del arco (transversales a la avenida)
    if (Math.abs(dsin(a)) > 0.92) continue;
    // Ubicados sobre la franja verde perimetral (r = 16.4 m) para dejar despejados los 12 pétalos rojo/blanco exteriores
    const [x, z] = corridorToWorldXZ(acx + dcos(a) * 16.4, acz + dsin(a) * 16.4);
    trees.push({ x, z, scale: 0.85 + (i % 3) * 0.08 });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const [x, z] = corridorToWorldXZ(acx + dcos(a) * 13.2, acz + dsin(a) * 13.2);
    const [cx0, cz0] = corridorToWorldXZ(acx, acz);
    benches.push({ x, z, yaw: datan2(cx0 - x, cz0 - z) + Math.PI * 0.5 });
  }
  return { trees, benches };
}

/**
 * Zona de bodegas (franja amarilla del plano), entre el Caño La Campiña y el del levadizo: 3 bodegas grandes en fila
 * hacia tierra adentro, a las que se puede entrar, con su vía interna escalonada y arbolitos. Más al sur, entre las
 * bodegas y el caño del levadizo, la planta con sus tanques, un patio de contenedores y el patio de arena.
 * Rectángulos alineados con el corredor: cx0..cx1 a lo largo de la avenida y off0..off1 desde el eje de la avenida
 * (medido en el centro del rectángulo). Todo queda lejos de las orillas de los caños.
 */
export const SOUTH_INDUSTRIAL = Object.freeze({
  /** Entrada desde la avenida (se abre la cerca del andén oeste) */
  gate: Object.freeze({ cx0: -0.5, cx1: 7.5 }),
  roads: Object.freeze([
    Object.freeze({ cx0: 0, cx1: 7, off0: 9.6, off1: 99.5 }),
    Object.freeze({ cx0: -12, cx1: 7, off0: 92.5, off1: 99.5 }),
    Object.freeze({ cx0: -12, cx1: -5, off0: 92.5, off1: 154.5 }),
    Object.freeze({ cx0: -24, cx1: -5, off0: 147.5, off1: 154.5 }),
    Object.freeze({ cx0: -24, cx1: -17, off0: 147.5, off1: 205 }),
    // Hacia la planta y el patio de arena
    Object.freeze({ cx0: -68, cx1: -17, off0: 198, off1: 205 }),
    Object.freeze({ cx0: -68, cx1: -61, off0: 136, off1: 205 }),
    Object.freeze({ cx0: -100, cx1: -61, off0: 136, off1: 143 })
  ]),
  yards: Object.freeze([
    Object.freeze({ kind: 'concrete', cx0: -100, cx1: -75, off0: 100, off1: 135 }),
    Object.freeze({ kind: 'dirt', cx0: -58, cx1: -43, off0: 100, off1: 126 }),
    Object.freeze({ kind: 'sand', cx0: -110, cx1: -71, off0: 150, off1: 190 })
  ]),
  /** doors: side 'off0' | 'off1' | 'cx0' | 'cx1', at: centro en fracción del lado, w y h en m */
  warehouses: Object.freeze([
    Object.freeze({ id: 'bodega_1', label: 'BODEGA 1', cx0: -27, cx1: -3, off0: 40, off1: 88, h: 9, doors: Object.freeze([{ side: 'cx1', at: 0.5, w: 7, h: 5.5 }, { side: 'off0', at: 0.5, w: 1.6, h: 2.4 }]) }),
    Object.freeze({ id: 'bodega_2', label: 'BODEGA 2', cx0: -39, cx1: -15, off0: 101, off1: 145, h: 9, doors: Object.freeze([{ side: 'cx1', at: 0.5, w: 7, h: 5.5 }, { side: 'off1', at: 0.5, w: 1.6, h: 2.4 }]) }),
    Object.freeze({ id: 'bodega_3', label: 'BODEGA 3', cx0: -51, cx1: -27, off0: 157, off1: 195, h: 9, doors: Object.freeze([{ side: 'cx1', at: 0.5, w: 7, h: 5.5 }, { side: 'off0', at: 0.5, w: 1.6, h: 2.4 }]) }),
    // Franja de bodegas entre la Calle 69 y la Calle 72 (la forma del plano): hacia adentro y junto a la construcción
    Object.freeze({ id: 'bodega_4', label: 'BODEGA 4', cx0: 382, cx1: 402, off0: 208, off1: 246, h: 8, doors: Object.freeze([{ side: 'cx0', at: 0.5, w: 6, h: 5 }, { side: 'off1', at: 0.5, w: 1.6, h: 2.4 }]) }),
    Object.freeze({ id: 'bodega_5', label: 'BODEGA 5', cx0: 382, cx1: 402, off0: 252, off1: 290, h: 8, doors: Object.freeze([{ side: 'cx0', at: 0.3, w: 6, h: 5 }, { side: 'off0', at: 0.5, w: 1.6, h: 2.4 }]) }),
    Object.freeze({ id: 'bodega_6', label: 'BODEGA 6', cx0: 382, cx1: 402, off0: 296, off1: 334, h: 8, doors: Object.freeze([{ side: 'cx0', at: 0.5, w: 6, h: 5 }, { side: 'off1', at: 0.5, w: 1.6, h: 2.4 }]) }),
    Object.freeze({ id: 'bodega_7', label: 'BODEGA 7', cx0: 382, cx1: 402, off0: 340, off1: 378, h: 8, doors: Object.freeze([{ side: 'cx0', at: 0.5, w: 6, h: 5 }, { side: 'off0', at: 0.5, w: 1.6, h: 2.4 }]) }),
    Object.freeze({ id: 'bodega_8', label: 'BODEGA 8', cx0: 461, cx1: 476, off0: 30, off1: 100, h: 8, doors: Object.freeze([{ side: 'off0', at: 0.5, w: 6, h: 5 }, { side: 'cx1', at: 0.5, w: 1.6, h: 2.4 }]) }),
    Object.freeze({ id: 'bodega_9', label: 'BODEGA 9', cx0: 461, cx1: 476, off0: 110, off1: 180, h: 8, doors: Object.freeze([{ side: 'off0', at: 0.5, w: 6, h: 5 }, { side: 'cx1', at: 0.5, w: 1.6, h: 2.4 }]) }),
    // Las 2 oficinas entre las calles de acceso
    Object.freeze({ id: 'oficina_1', label: 'OFICINA', cx0: 322, cx1: 338, off0: 237, off1: 253, h: 3.6, doors: Object.freeze([{ side: 'off0', at: 0.5, w: 1.6, h: 2.4 }, { side: 'off1', at: 0.3, w: 1.6, h: 2.4 }]) }),
    Object.freeze({ id: 'oficina_2', label: 'OFICINA', cx0: 348, cx1: 364, off0: 237, off1: 253, h: 3.6, doors: Object.freeze([{ side: 'off0', at: 0.5, w: 1.6, h: 2.4 }, { side: 'off1', at: 0.7, w: 1.6, h: 2.4 }]) })
  ]),
  plant: Object.freeze({
    building: Object.freeze({ cx0: -98, cx1: -84, off0: 120, off1: 133, h: 5.5 }),
    tanks: Object.freeze([
      Object.freeze({ cx: -95, off: 106, r: 3, h: 7.5 }),
      Object.freeze({ cx: -86, off: 106, r: 3, h: 7.5 }),
      Object.freeze({ cx: -79.5, off: 114, r: 2.2, h: 5 })
    ])
  }),
  piles: Object.freeze([
    Object.freeze({ cx: -98, off: 161, r: 6, h: 3.2 }),
    Object.freeze({ cx: -82, off: 172, r: 5, h: 2.6 }),
    Object.freeze({ cx: -99, off: 181, r: 4, h: 2 })
  ]),
  /** Contenedores en el patio de tierra (giro en mundo 0: sus colisiones son cajas exactas) */
  containers: Object.freeze([
    Object.freeze({ cx: -53, off: 106, len: 6.1, wid: 2.44, color: '#b4472f' }),
    Object.freeze({ cx: -47, off: 113, len: 6.1, wid: 2.44, color: '#2f6fa8' }),
    Object.freeze({ cx: -53, off: 120, len: 6.1, wid: 2.44, color: '#3f7f4c' })
  ]),
  /** Arbolitos de decoración junto a las vías internas: filas [cx, off0, off1] */
  decorRows: Object.freeze([
    Object.freeze([9.6, 18, 92]),
    Object.freeze([-2.6, 104, 146]),
    Object.freeze([-14.6, 160, 196]),
    Object.freeze([-30, 44, 84]),
    Object.freeze([-42, 104, 142])
  ])
});

/**
 * Plazoleta curva adoquinada entre el Puente Levadizo, la boca del caño y la Rotonda de la Aleta (Foto 1, 2 y 3):
 * - Polígono curvo orgánico de adoquín claro junto a la vía y paseo curvo hacia el mirador sobre la boca del caño.
 * - 2 módulos/pérgolas comerciales alargados en V abierta con cubierta acanalada gris-azulada (transitables por debajo).
 * - Jardineras verdes centrales redondeadas divididas por senderos en cruz, caseta blanca junto al parqueadero e isleta verde.
 */
export const SOUTH_CANO_PLAZA = Object.freeze({
  /** Contorno orgánico de la plazoleta principal (cx, off) */
  outline: smoothPolyline([
    [-171.0, -7.8],
    [-171.2, -23.0],
    [-173.5, -36.8],
    [-182.5, -49.5],
    [-193.5, -58.5],
    [-206.0, -56.0],
    [-218.0, -47.5],
    [-227.5, -36.5],
    [-222.0, -24.5],
    [-212.5, -16.5],
    [-200.5, -10.2],
    [-186.0, -7.8],
    [-171.0, -7.8]
  ], 2.2),
  /** Paseo adoquinado curvo que sale hacia el noreste bordeando la boca del caño hasta el mirador junto al agua (Foto 3) */
  lookoutWalk: smoothPolyline([
    [-190.5, -48.0, 6.0],
    [-185.5, -60.5, 5.6],
    [-182.5, -72.5, 5.6],
    [-181.2, -83.0, 7.2]
  ], 1.8),
  lookoutDeck: Object.freeze({ cx: -181.0, off: -86.0, r: 5.8 }),
  /** 2 pérgolas/pabellones comerciales con cubierta gris-azulada dispuestas en V abierta (Foto 3) */
  pergolas: Object.freeze([
    Object.freeze({ id: 'pergola_norte', cx: -187.0, off: -25.0, len: 14.8, wid: 5.0, h: 3.55, yaw: 0.24 }),
    Object.freeze({ id: 'pergola_este', cx: -195.5, off: -42.0, len: 16.0, wid: 5.0, h: 3.55, yaw: -0.72 })
  ]),
  /** Centro del óvalo de 4 jardineras verdes orgánicas partidas por senderos en cruz (Foto 3) */
  gardenCenter: Object.freeze({ cx: -205.0, off: -31.5, rx: 10.2, ro: 8.4, pathHalf: 1.15 }),
  /** Caseta blanca cuadrada entre la rotonda y el inicio de la bahía de parqueadero (Foto 1 y Foto 2) */
  guardBooth: Object.freeze({ cx: -241.0, off: -39.5, hx: 2.3, hz: 2.3, h: 3.1 }),
  /** Isleta jardín ovalada al sur de la cebra de salida hacia el parqueadero (Foto 1 y Foto 2) */
  throatGarden: Object.freeze({ cx: -259.5, off: -16.5, rx: 9.5, ro: 5.2, yaw: -0.45 }),
  /** Árboles ornamentales exactos de las Fotos 1, 2 y 3: [cx, off, scale, kind] */
  trees: Object.freeze([
    // Paseo curvo al mirador del caño (Foto 3 arriba-derecha)
    [-188.0, -54.0, 1.85, 0],
    [-185.0, -64.5, 1.95, 2],
    [-183.0, -75.0, 1.80, 0],
    [-193.0, -56.5, 1.70, 2],
    // Bosquecillo junto a la caseta blanca y entrada de la bahía de parqueadero (Foto 1 y Foto 2)
    [-235.5, -36.5, 2.15, 0],
    [-238.0, -44.5, 2.25, 2],
    [-245.5, -44.8, 2.10, 0],
    [-248.5, -39.5, 1.95, 2],
    // Isleta jardín al suroeste de la vía del parqueadero (Foto 1 y Foto 2)
    [-258.0, -15.5, 1.80, 0],
    [-263.5, -18.5, 1.65, 2]
  ])
});

/**
 * Vías curvas uniformes y bahía de parqueadero en espina de pescado al sur del Puente Levadizo y alrededor de la Aleta:
 * - northIn / northOut: bifurcación curva tangencial entre el Puente Levadizo y la rotonda, a cota unificada Y = 0.30 m,
 *   separada por la isleta triangular de achurado amarillo (`northSplitter`, Fotos 1 y 3).
 * - parkingRoad + parkingBay: calzada recta-curva hacia el sureste con bahía diagonal en espina de pescado adosada al
 *   costado río (Fotos 1 y 2).
 * - cityExits: dos salidas curvas suaves hacia Isla La Loma a nivel del anillo vial (Foto 1 abajo-izquierda).
 * - riverRoad: sendero peatonal diagonal de adoquines bicolor/tricolor entre la pradera y el bosque de ribera (Foto 2).
 */
export const SOUTH_END_ROADS = Object.freeze({
  northIn: smoothPolyline([
    [-170.5, 3.55, 7.1],
    [-175.0, 3.62, 7.12],
    [-182.5, 4.85, 7.3],
    [-192.5, 9.1, 7.6],
    [-202.5, 15.5, 8.0],
    [-210.0, 20.5, 8.4]
  ], 1.4),
  northOut: smoothPolyline([
    [-207.5, -6.4, 8.2],
    [-199.5, -5.9, 7.8],
    [-189.5, -4.55, 7.4],
    [-180.0, -3.72, 7.18],
    [-174.5, -3.57, 7.12],
    [-170.5, -3.55, 7.1]
  ], 1.4),
  /** Isleta canalizadora curva con achurado amarillo entre northIn y northOut (Fotos 1 y 3) */
  northSplitter: Object.freeze([
    [-182.5, 0.15],
    [-190.5, 1.9],
    [-199.0, 6.3],
    [-203.2, 9.8],
    [-203.8, 3.8],
    [-202.5, -0.8],
    [-193.5, -0.75],
    [-182.5, 0.15]
  ]),
  parkingRoad: smoothPolyline([
    [-243.3, -27.0, 10.2],
    [-254.0, -32.8, 8.2],
    [-272.0, -41.5, 7.6],
    [-298.0, -54.0, 7.6],
    [-328.0, -68.5, 7.6]
  ], 1.8),
  /** Bahía diagonal en espina de pescado adosada al borde río de parkingRoad (mantiene contrato stalls: 12) */
  parking: Object.freeze({
    cx0: -324,
    cx1: -256,
    off0: -79,
    off1: -34,
    stalls: 12,
    stallW: 3.3,
    stallDepth: 5.4,
    /** Eje longitudinal de la bahía adosada a parkingRoad: de (startCx, startOff) a (endCx, endOff) */
    startCx: -258.0,
    startOff: -34.7,
    endCx: -320.0,
    endOff: -64.6,
    roadHalf: 3.8,
    bayWidth: 11.8,
    angleRad: 0.78 // ~45° en espina de pescado
  }),
  /** Las dos salidas curvas de la rotonda hacia Isla La Loma (salen del anillo a cota Y = 0.30 m) */
  cityExits: Object.freeze([
    smoothPolyline([[-256.8, 25.8, 10.0], [-268.0, 36.8, 8.2], [-284.0, 55.5, 7.4], [-303.0, 81.0, 7.4], [-320.0, 107.0, 7.4], [-336.0, 132.0, 7.4]], 1.8),
    smoothPolyline([[-264.7, 8.0, 9.8], [-277.0, 9.8, 8.0], [-295.0, 11.4, 7.4], [-315.0, 11.6, 7.4], [-336.0, 10.4, 7.4]], 1.8)
  ]),
  /** Sendero diagonal continuo de adoquines bicolor/tricolor entre el talud abierto y el bosque de ribera (Foto 2) */
  riverRoad: smoothPolyline([
    [-342.0, -108.0, 4.8],
    [-306.0, -95.0, 4.8],
    [-270.0, -80.0, 4.8],
    [-236.0, -63.0, 4.8],
    [-208.0, -47.0, 5.0],
    [-191.0, -29.5, 5.2],
    [-181.0, -13.0, 5.4]
  ], 2.0)
});

/**
 * Posición y orientación en mundo de un puesto diagonal (`espina de pescado`) dentro de la bahía de parqueadero sur.
 * @param {number[][]} profile
 * @param {number} stallIdx índice 0..stalls-1
 */
export function southParkingStallPose(profile, stallIdx) {
  const P = SOUTH_END_ROADS.parking;
  const dx = P.endCx - P.startCx;
  const dy = P.endOff - P.startOff;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  // Normal hacia el río (-off): giro horario de (ux, uy) cuando ux < 0, uy < 0 -> (-uy, ux) tiene componente off negativa
  const nx = -uy;
  const ny = ux;
  const s = 9.5 + stallIdx * 3.9;
  const d = P.roadHalf + P.bayWidth * 0.54;
  const cx = P.startCx + ux * s + nx * d;
  const off = P.startOff + uy * s + ny * d;
  const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
  const [x2, z2] = corridorToWorldXZ(
    cx + (ux * dcos(P.angleRad) + nx * dsin(P.angleRad)),
    sampleRoadProfileCz(profile, cx) + off + (uy * dcos(P.angleRad) + ny * dsin(P.angleRad))
  );
  return { cx, off, x, z, heading: datan2(x2 - x, z2 - z) };
}

/** ¿(cx, off) cae sobre la plazoleta del caño, sus pérgolas, mirador o caseta blanca? (para despejar árboles de monte) */
export function southCanoPlazaBlocked(cx, off, margin = 0) {
  const P = SOUTH_CANO_PLAZA;
  if (inPolygon(/** @type {any} */ (P.outline), cx, off)) return true;
  if (Math.hypot(cx - P.lookoutDeck.cx, off - P.lookoutDeck.off) <= P.lookoutDeck.r + margin) return true;
  const lw = southRoadDistance(/** @type {any} */ (P.lookoutWalk), cx, off);
  if (lw.dist <= lw.half + margin) return true;
  if (Math.abs(cx - P.guardBooth.cx) <= P.guardBooth.hx + margin + 1.5 && Math.abs(off - P.guardBooth.off) <= P.guardBooth.hz + margin + 1.5) return true;
  // Despejar también la pradera abierta entre parkingRoad/bahía y el sendero riverRoad (talud limpio de la Foto 2)
  if (cx < -226 && cx > -338) {
    const pr = southRoadDistance(/** @type {any} */ (SOUTH_END_ROADS.parkingRoad), cx, off);
    const rr = southRoadDistance(/** @type {any} */ (SOUTH_END_ROADS.riverRoad), cx, off);
    const trailOff = -12.5 - ((cx + 181) / (-342 + 181)) * 95.5;
    if (off < -24 && off > trailOff - 4 && pr.dist < 42 && rr.dist > rr.half) return true;
  }
  return false;
}

/** Distancia de (cx, off) al eje de una vía (polilínea) y su medio ancho ahí. */
export function southRoadDistance(pts, cx, off) {
  let best = Infinity;
  let half = 3.5;
  for (let k = 0; k < pts.length - 1; k++) {
    const [ax, ay, aw] = pts[k];
    const [bx, by, bw] = pts[k + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (off - ay) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(cx - (ax + dx * t), off - (ay + dy * t));
    if (d < best) {
      best = d;
      half = (aw + (bw - aw) * t) / 2;
    }
  }
  return { dist: best, half };
}

/**
 * Bosques de árboles muy juntos (sus copas se tocan vistas desde arriba, pero se camina entre los troncos): elipses
 * { cx, off, rx, ro } en el corredor.
 */
export const SOUTH_GROVES = Object.freeze([
  // Junto a la avenida, entre las bodegas y el puente levadizo
  Object.freeze({ cx: -88, off: 24, rx: 28, ro: 9 }),
  // Al oeste de la rotonda de la Aleta
  Object.freeze({ cx: -232, off: 72, rx: 26, ro: 18 }),
  Object.freeze({ cx: -262, off: 140, rx: 30, ro: 38 }),
  Object.freeze({ cx: -212, off: 190, rx: 18, ro: 22 }),
  Object.freeze({ cx: -300, off: 220, rx: 16, ro: 18 }),
  // Donde se abre el Caño La Campiña al fondo
  Object.freeze({ cx: 52, off: 262, rx: 20, ro: 24 }),
  // Entre las dos salidas de la rotonda hacia la ciudad: árboles con arbustos
  Object.freeze({ cx: -292, off: 36, rx: 15, ro: 13, shrubs: true })
]);

/** cz de referencia de un rectángulo de la zona industrial (eje de la avenida en su centro). */
export function southRectRefCz(profile, rect) {
  return sampleRoadProfileCz(profile, (rect.cx0 + rect.cx1) * 0.5);
}

/** Punto (u a lo largo de cx desde cx0, v desde off0) de un rectángulo industrial → mundo. */
export function southRectPoint(profile, rect, u, v) {
  return corridorToWorldXZ(rect.cx0 + u, southRectRefCz(profile, rect) + rect.off0 + v);
}

/** ¿(cx, off) cae en una bodega, la planta, un patio o (si roads) una vía de la zona industrial, con holgura? */
export function southIndustrialBlocked(profile, cx, off, margin = 0, roads = true) {
  const I = SOUTH_INDUSTRIAL;
  const cz = sampleRoadProfileCz(profile, cx) + off;
  const inRect = (r) => {
    const o = cz - southRectRefCz(profile, r);
    return cx >= r.cx0 - margin && cx <= r.cx1 + margin && o >= r.off0 - margin && o <= r.off1 + margin;
  };
  if (I.warehouses.some(inRect) || I.yards.some(inRect) || inRect(I.plant.building)) return true;
  // Tanques de la planta, montañas de arena y contenedores
  const near = (c, r) => Math.hypot(cx - c.cx, cz - southRectRefCz(profile, { cx0: c.cx, cx1: c.cx }) - c.off) <= r + margin;
  if (I.plant.tanks.some((t) => near(t, t.r)) || I.piles.some((p) => near(p, p.r))) return true;
  if (I.containers.some((c) => near(c, c.len * 0.5))) return true;
  if (!roads) return false;
  // Vías internas de la zona industrial
  if (I.roads.some(inRect)) return true;
  const E = SOUTH_END_ROADS;
  if (inRect(E.parking)) return true;
  if (southCanoPlazaBlocked(cx, off, margin)) return true;
  return [E.northIn, E.northOut, E.parkingRoad, E.riverRoad, ...E.cityExits].some((pts) => {
    const r = southRoadDistance(/** @type {any} */ (pts), cx, off);
    return r.dist <= r.half + margin;
  });
}

/**
 * Paredes de una bodega sin las puertas: tramos [u0, v0, u1, v1] en el marco del rectángulo (u a lo largo de cx, v a lo
 * largo de off). Las mismas para dibujar y para chocar.
 */
export function warehouseWallPieces(w) {
  const L = w.cx1 - w.cx0;
  const D = w.off1 - w.off0;
  const sides = { off0: [0, 0, L, 0], off1: [0, D, L, D], cx0: [0, 0, 0, D], cx1: [L, 0, L, D] };
  const out = [];
  for (const [name, [u0, v0, u1, v1]] of Object.entries(sides)) {
    const len = Math.hypot(u1 - u0, v1 - v0);
    const gaps = w.doors.filter((d) => d.side === name).map((d) => [d.at * len - d.w / 2, d.at * len + d.w / 2]).sort((a, b) => a[0] - b[0]);
    let t = 0;
    for (const [g0, g1] of [...gaps, [len, len]]) {
      if (g0 > t + 0.05) {
        const a = t / len;
        const b = g0 / len;
        out.push({ side: name, u0: u0 + (u1 - u0) * a, v0: v0 + (v1 - v0) * a, u1: u0 + (u1 - u0) * b, v1: v0 + (v1 - v0) * b });
      }
      t = Math.max(t, g1);
    }
  }
  return out;
}

/**
 * Estanterías (racks) de una bodega: filas a lo largo de cx contra la pared del fondo y una al medio, abiertas frente a
 * las puertas. [{ u0, u1, v }] en el marco del rectángulo; fondo 1.1 m, alto 3.4 m.
 */
export function warehouseRacks(w) {
  if (w.h < 5) return []; // las oficinas no llevan estanterías
  const L = w.cx1 - w.cx0;
  const D = w.off1 - w.off0;
  const back = w.doors.some((d) => d.side === 'off1') ? null : D - 1.4;
  const rows = [];
  const doorU = (d) => d.at * L;
  const front = w.doors.find((d) => d.side === 'off0');
  const aisle = front ? [doorU(front) - front.w / 2 - 1.5, doorU(front) + front.w / 2 + 1.5] : [L / 2 - 3, L / 2 + 3];
  if (back !== null) rows.push({ u0: 2.2, u1: L - 2.2, v: back });
  const mid = D * 0.58;
  if (aisle[0] - 2.5 > 3) rows.push({ u0: 2.5, u1: aisle[0], v: mid });
  if (L - 2.5 - aisle[1] > 3) rows.push({ u0: aisle[1], u1: L - 2.5, v: mid });
  return rows;
}

/** Cajas de carga apiladas dentro de una bodega (giro en mundo 0): [{ u, v, s, levels }]. */
export function warehouseCrates(w) {
  if (w.h < 5) return [];
  const L = w.cx1 - w.cx0;
  const D = w.off1 - w.off0;
  return [
    { u: 2.4, v: 2.4, s: 1.2, levels: 2 },
    { u: 4.0, v: 2.5, s: 1.2, levels: 1 },
    { u: L - 2.6, v: 2.6, s: 1.3, levels: 2 },
    { u: L - 2.6, v: D * 0.3, s: 1.1, levels: 1 },
    { u: 2.6, v: D * 0.36, s: 1.1, levels: 3 }
  ];
}

/** Fondo (m) de las franjas con que se rellena un edificio en diagonal. */
const FILL_STRIP = 0.5;
/** Lo que el techo de la planta sobresale de sus paredes (m): el cliente lo dibuja de 0.15 m, desde 5 mm por debajo. */
const PLANT_ROOF_RISE = 0.145;

/**
 * Relleno macizo de un rectángulo que va en diagonal en el mundo: franjas a lo largo de z, cada una con el ancho que
 * tiene el rectángulo en su mitad. Se pisa por arriba.
 */
function solidRectStrips(profile, rect, top) {
  const L = rect.cx1 - rect.cx0;
  const D = rect.off1 - rect.off0;
  const corners = [[0, 0], [L, 0], [L, D], [0, D]].map(([u, v]) => southRectPoint(profile, rect, u, v));
  const z0 = Math.min(...corners.map((c) => c[1]));
  const z1 = Math.max(...corners.map((c) => c[1]));
  const n = Math.ceil((z1 - z0) / FILL_STRIP);
  const step = (z1 - z0) / n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const minZ = z0 + i * step;
    const mid = minZ + step * 0.5;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 4];
      if (mid < Math.min(az, bz) || mid > Math.max(az, bz)) continue;
      const x = ax + ((bx - ax) * (mid - az)) / (bz - az);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    out.push({ minX, maxX, minY: 0.08, maxY: top, minZ, maxZ: minZ + step, walkable: true });
  }
  return out;
}

/**
 * Colisiones de la zona industrial (en mundo, marco del sector): postes encadenados para las paredes y estanterías (van
 * en diagonal en el mundo y las cajas de colisión no giran), cajas para las cargas y contenedores, cilindros para
 * tanques y montañas de arena.
 * @param {any} profile
 * @param {any} [I]
 */
export function southIndustrialColliders(profile, I = SOUTH_INDUSTRIAL) {
  /** @type {Array<{ x: number, z: number, half: number, top: number, tag: string }>} */
  const posts = [];
  /** @type {Array<{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number, walkable: boolean }>} */
  const boxes = [];
  /** @type {Array<{ x: number, z: number, r: number, top: number }>} */
  const cylinders = [];
  const chain = (rect, u0, v0, u1, v1, half, top, tag) => {
    const len = Math.hypot(u1 - u0, v1 - v0);
    const n = Math.max(1, Math.ceil(len / 0.6));
    for (let i = 0; i <= n; i++) {
      const [x, z] = southRectPoint(profile, rect, u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * i) / n);
      posts.push({ x, z, half, top, tag });
    }
  };
  for (const w of I.warehouses) {
    for (const p of warehouseWallPieces(w)) chain(w, p.u0, p.v0, p.u1, p.v1, 0.3, w.h, 'malecon_wall');
    for (const r of warehouseRacks(w)) chain(w, r.u0, r.v, r.u1, r.v, 0.5, 3.4, 'malecon_static');
    for (const c of warehouseCrates(w)) {
      const [x, z] = southRectPoint(profile, w, c.u, c.v);
      const h = c.s / 2;
      boxes.push({ minX: x - h, maxX: x + h, minY: 0.1, maxY: 0.1 + c.s * c.levels, minZ: z - h, maxZ: z + h, walkable: true });
    }
  }
  if (!I.plant) return { posts, boxes, cylinders }; // (solo bodegas: el Norte del mapa unido)
  const b = I.plant.building;
  const L = b.cx1 - b.cx0;
  const D = b.off1 - b.off0;
  for (const [u0, v0, u1, v1] of [[0, 0, L, 0], [L, 0, L, D], [L, D, 0, D], [0, D, 0, 0]]) chain(b, u0, v0, u1, v1, 0.3, b.h, 'malecon_wall');
  // Se ve cerrada: va maciza, para que quien caiga encima quede en el techo y no encerrado entre las paredes
  boxes.push(...solidRectStrips(profile, b, b.h + PLANT_ROOF_RISE));
  const yardOf = (cx, off) => I.yards.find((y) => cx >= y.cx0 && cx <= y.cx1 && off >= y.off0 && off <= y.off1) || I.yards[0];
  const at = (cx, off) => {
    const y = yardOf(cx, off);
    return southRectPoint(profile, y, cx - y.cx0, off - y.off0);
  };
  for (const t of I.plant.tanks) {
    const [x, z] = at(t.cx, t.off);
    cylinders.push({ x, z, r: t.r, top: t.h });
  }
  // (las montañas de arena no chocan: son terreno que se sube caminando, southSandField)
  for (const c of I.containers) {
    const [x, z] = at(c.cx, c.off);
    boxes.push({ minX: x - c.len / 2, maxX: x + c.len / 2, minY: 0.1, maxY: 2.69, minZ: z - c.wid / 2, maxZ: z + c.wid / 2, walkable: true });
  }
  return { posts, boxes, cylinders };
}

/**
 * Arena de la Zona Sur (marco del sector): las montañas de arena de la zona industrial y de la construcción son lomas que
 * se suben caminando (cono como el dibujo: base a 0.09 m, punta a h), y la arena de los patios. pileTop: alto de la loma
 * en (wx, wz) o null; isSand: si ahí el piso es arena (para huellas y pasos).
 * @param {any} profile
 */
export function southSandField(profile) {
  const I = SOUTH_INDUSTRIAL;
  const K = SOUTH_CITY.construction;
  const yardOf = (cx, off) => I.yards.find((y) => cx >= y.cx0 && cx <= y.cx1 && off >= y.off0 && off <= y.off1) || I.yards[0];
  const at = (cx, off) => {
    const y = yardOf(cx, off);
    return southRectPoint(profile, y, cx - y.cx0, off - y.off0);
  };
  const P = (cx, off) => corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
  const piles = [
    ...I.piles.map((p) => {
      const [x, z] = at(p.cx, p.off);
      return { x, z, r: p.r, h: p.h };
    }),
    ...K.piles.map(([cx, off, r, h]) => {
      const [x, z] = P(cx, off);
      return { x, z, r, h };
    })
  ];
  const sandYards = I.yards.filter((y) => y.kind === 'sand');
  // Tramos de cx con arena (lomas, patio de arena, construcción): fuera de ellos ni se busca
  /** @type {number[][]} */
  const spans = [[K.sand.cx0, K.sand.cx1], ...sandYards.map((y) => [y.cx0, y.cx1])];
  for (const p of piles) {
    const pc = worldToCorridorXZ(p.x, p.z)[0];
    spans.push([pc - p.r - 1, pc + p.r + 1]);
  }
  const maybe = (cx) => spans.some(([a, b]) => cx >= a - 2 && cx <= b + 2);
  const pileBoxes = piles.map((p) => [p.x - p.r, p.x + p.r, p.z - p.r, p.z + p.r]);
  return {
    piles,
    /** Alto de la loma de arena en (wx, wz), o null si no hay. */
    pileTop(wx, wz) {
      let best = null;
      for (let i = 0; i < piles.length; i++) {
        const b = pileBoxes[i];
        if (wx < b[0] || wx > b[1] || wz < b[2] || wz > b[3]) continue;
        const p = piles[i];
        const d = Math.hypot(wx - p.x, wz - p.z);
        if (d >= p.r) continue;
        const y = 0.09 + p.h * (1 - d / p.r);
        if (best === null || y > best) best = y;
      }
      return best;
    },
    /** ¿Piso de arena en (wx, wz)? */
    isSand(wx, wz) {
      const [cx, cz] = worldToCorridorXZ(wx, wz);
      if (!maybe(cx)) return false;
      if (this.pileTop(wx, wz) !== null) return true;
      for (const y of sandYards) {
        const o = cz - southRectRefCz(profile, y);
        if (cx >= y.cx0 && cx <= y.cx1 && o >= y.off0 && o <= y.off1) return true;
      }
      const off = cz - sampleRoadProfileCz(profile, cx);
      return cx >= K.sand.cx0 && cx <= K.sand.cx1 && off >= K.sand.off0 && off <= K.sand.off1;
    }
  };
}

/**
 * Puntos de botín dentro de las bodegas (en mundo, marco del sector).
 * @param {any} profile
 * @param {ReadonlyArray<any>} [warehouses]
 */
export function southIndustrialLoot(profile, warehouses = SOUTH_INDUSTRIAL.warehouses) {
  const out = [];
  for (const w of warehouses) {
    if ('loot' in w && w.loot === false) continue;
    const L = w.cx1 - w.cx0;
    const D = w.off1 - w.off0;
    for (const [u, v] of [[L * 0.5, D * 0.3], [L * 0.75, D * 0.8]]) {
      const [x, z] = southRectPoint(profile, w, u, v);
      out.push({ x, z });
    }
  }
  return out;
}

/** Medio lado (m) de los postes de las paredes de la cabaña. */
const CABIN_POST = 0.25;

/**
 * Colisiones de la plaza (en mundo, marco del sector): kioscos (pared del fondo y de los lados, mostrador bajo al frente
 * con la puerta en un extremo), mesas, el pedestal de la estatua de Shakira y la baranda de la orilla nueva.
 */
export function southPlazaColliders(profile) {
  const P = SOUTH_PLAZA;
  /** @type {Array<{ x: number, z: number, half: number, top: number, tag: string }>} */
  const posts = [];
  /** @type {Array<{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number, walkable: boolean }>} */
  const boxes = [];
  const [o0, o1] = P.kioskOff;
  for (const k of P.kiosks) {
    const r = { cx0: k.cx0, cx1: k.cx1, off0: o0, off1: o1 };
    const L = k.cx1 - k.cx0;
    const D = o1 - o0;
    const chain = (u0, v0, u1, v1, top) => {
      const n = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 0.6));
      for (let i = 0; i <= n; i++) {
        const [x, z] = southRectPoint(profile, r, u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * i) / n);
        posts.push({ x, z, half: 0.25, top, tag: 'malecon_static' });
      }
    };
    chain(0, 0, L, 0, P.kioskH); // fondo
    chain(0, 0, 0, D, P.kioskH); // lados
    chain(L, 0, L, D, P.kioskH);
    chain(0, D, L - 1.6, D, 1.1); // mostrador; la puerta queda en el extremo
  }
  for (const [cx, off] of P.tables) {
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    boxes.push({ minX: x - 0.45, maxX: x + 0.45, minY: 0.08, maxY: 0.8, minZ: z - 0.45, maxZ: z + 0.45, walkable: true });
  }
  // Cabaña: paredes con la puerta del lado de la avenida
  {
    const c = P.cabin;
    const r = { cx0: c.cx0, cx1: c.cx1, off0: c.off0, off1: c.off1 };
    const L = c.cx1 - c.cx0;
    const D = c.off1 - c.off0;
    const wall = (u0, v0, u1, v1) => {
      const n = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 0.6));
      for (let i = 0; i <= n; i++) {
        const [x, z] = southRectPoint(profile, r, u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * i) / n);
        posts.push({ x, z, half: CABIN_POST, top: c.h, tag: 'malecon_static' });
      }
    };
    wall(0, 0, L, 0);
    wall(0, 0, 0, D);
    wall(L, 0, L, D);
    // Los postes no giran con la pared: su esquina se mete media diagonal en el hueco, así que paran antes del marco
    const jamb = c.door / 2 + CABIN_POST * Math.SQRT2;
    wall(0, D, L / 2 - jamb, D);
    wall(L / 2 + jamb, D, L, D);
  }
  const sh = P.moved.find((m) => m.id === 'shakira');
  if (sh) {
    const [x, z] = corridorToWorldXZ(sh.to[0], sampleRoadProfileCz(profile, sh.to[0]) + sh.to[1]);
    const S = P.statue;
    boxes.push({ minX: x - S.hx, maxX: x + S.hx, minY: 0.1, maxY: S.h, minZ: z - S.hz, maxZ: z + S.hz, walkable: false });
  }
  // Baranda de la orilla nueva de la plaza (el lado bajo el malecón no lleva)
  const pz = SOUTH_SHORE.plaza;
  for (let k = 0; k < pz.length - 1; k++) {
    const [a0, b0] = pz[k];
    const [a1, b1] = pz[k + 1];
    if (b0 > -12 && b1 > -12) continue;
    if (a0 < SOUTH_SHORE.forestTo && a1 < SOUTH_SHORE.forestTo) continue; // el bosque llega al agua sin baranda
    const n = Math.max(1, Math.ceil(Math.hypot(a1 - a0, b1 - b0) / 0.7));
    for (let i = 0; i < n; i++) {
      const cx = a0 + ((a1 - a0) * i) / n;
      const off = b0 + ((b1 - b0) * i) / n + 1.2; // un poco tierra adentro del borde
      const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
      posts.push({ x, z, half: 0.26, top: SOUTH_FURNITURE_SIZE.railTop, tag: 'railing' });
    }
  }
  // Columnas metálicas de las 2 pérgolas en V y caseta blanca junto al parqueadero de la Aleta (SOUTH_CANO_PLAZA)
  for (const pg of SOUTH_CANO_PLAZA.pergolas) {
    const ca = dcos(pg.yaw);
    const sa = dsin(pg.yaw);
    const hl = pg.len * 0.5 - 0.5;
    const hw = pg.wid * 0.5 - 0.35;
    for (const u of [-hl, 0, hl]) {
      for (const v of [-hw, hw]) {
        const cx = pg.cx + u * ca - v * sa;
        const off = pg.off + u * sa + v * ca;
        const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
        posts.push({ x, z, half: 0.22, top: pg.h, tag: 'malecon_static' });
      }
    }
  }
  {
    const gb = SOUTH_CANO_PLAZA.guardBooth;
    const corners = [[-gb.hx, -gb.hz], [gb.hx, -gb.hz], [gb.hx, gb.hz], [-gb.hx, gb.hz]];
    for (let k = 0; k < 4; k++) {
      const a = corners[k];
      const b = corners[(k + 1) % 4];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.7));
      for (let i = 0; i <= n; i++) {
        const cx = gb.cx + a[0] + ((b[0] - a[0]) * i) / n;
        const off = gb.off + a[1] + ((b[1] - a[1]) * i) / n;
        const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
        posts.push({ x, z, half: 0.24, top: gb.h, tag: 'malecon_static' });
      }
    }
  }
  return { posts, boxes };
}

/**
 * Lado ciudad entre la Calle 69 (donde antes estaba la Calle 72) y la Calle 72 (subió junto al Sector Norte), como el
 * plano: zona de construcción junto a la avenida, bodegas en franja, 2 oficinas con sus calles de acceso desde la Calle
 * 69, un muro y el patio de contenedores; y el parque de diversiones desde la Calle 72 hacia el sur. Rectángulos
 * alineados con el corredor (cx a lo largo de la avenida, off desde su eje hacia la ciudad).
 */
export const SOUTH_CITY = Object.freeze({
  /**
   * Resto del brazo de la Calle 72 hacia la ciudad (sigue al tramo recto junto a la glorieta): 4 carriles, sube un poco
   * hacia el norte y ondula como el plano. [cx, off, ancho]
   */
  calle72Road: Object.freeze([
    [535, 58, 16.4], [536.5, 90, 16.4], [539.5, 125, 16.4], [544, 160, 16.4], [547.5, 200, 16.4], [548.5, 240, 16.4],
    [547, 280, 16.4], [548.5, 320, 16.4], [551.5, 355, 16.4], [553, 388, 16.4]
  ]),
  /** Calle 69: un carril de subida y uno de bajada, en T con la avenida */
  calle69: Object.freeze({ cx: 305, half: 3.7, off0: 10.3, off1: 386 }),
  /** Calles de acceso desde la Calle 69 a las bodegas, rodeando las 2 oficinas */
  access: Object.freeze([
    Object.freeze({ cx0: 308.7, cx1: 381, off0: 225, off1: 231 }),
    Object.freeze({ cx0: 308.7, cx1: 381, off0: 259, off1: 265 }),
    Object.freeze({ cx0: 375, cx1: 381, off0: 225, off1: 265 })
  ]),
  /** Zona de construcción: cerca de láminas de zinc en palos (portón hacia la Calle 69), arena removida adentro */
  construction: Object.freeze({
    cx0: 320, cx1: 458, off0: 16, off1: 192,
    gate: Object.freeze({ off0: 96, off1: 112 }),
    sand: Object.freeze({ cx0: 345, cx1: 440, off0: 42, off1: 176 }),
    trucks: Object.freeze([[338, 36], [444, 174]]),
    toilets: Object.freeze([[327, 182], [330.5, 182]]),
    piles: Object.freeze([[365, 70, 5, 2.4], [392, 120, 6, 2.8], [420, 80, 4, 2], [372, 150, 4.5, 2.2], [430, 150, 3.5, 1.8]]),
    bags: Object.freeze([[350, 30], [356, 30], [400, 184], [406, 184], [440, 30]])
  }),
  /** Muro de concreto que separa las oficinas del patio de contenedores */
  wall: Object.freeze({ cx0: 308.7, cx1: 381, off: 271.5, h: 2.8 }),
  /** Patio de contenedores: tierra seca, camino de las mulas por el medio y portón grande hacia la Calle 69 */
  containers: Object.freeze({
    cx0: 310, cx1: 378, off0: 276, off1: 385,
    gate: Object.freeze({ off0: 321, off1: 339 }),
    path: Object.freeze({ off0: 323, off1: 337 })
  }),
  /** Parque de diversiones: polígono (cx, off) desde la Calle 72 hasta la franja de bodegas; entrada por la avenida */
  park: Object.freeze({
    poly: Object.freeze([[508, 14], [508, 385], [404, 385], [404, 268], [473, 209], [487, 14]]),
    entrance: Object.freeze({ cx0: 490, cx1: 505 }),
    coasterMed: Object.freeze({ cx: 482, off: 305, hx: 16, ho: 34, top: 14 }),
    coasterSmall: Object.freeze({ cx: 486, off: 365, hx: 12, ho: 15, top: 6.5 }),
    swings: Object.freeze({ cx: 452, off: 263, r: 11, top: 10 }),
    ship: Object.freeze({ cx: 444, off: 318, len: 16, w: 5.5, top: 11 }),
    bumper: Object.freeze({ cx0: 406, cx1: 428, off0: 336, off1: 356 }),
    booth: Object.freeze({ cx: 411, off: 326 }),
    food: Object.freeze([[497, 50], [497, 82], [497, 114]])
  }),
  /** Árboles y arbustos (rectángulos): a los lados del brazo de la Calle 72, entre zonas y junto a las bodegas */
  groves: Object.freeze([
    Object.freeze({ cx0: 552, cx1: 577, off0: 16, off1: 380 }),
    Object.freeze({ cx0: 523, cx1: 548, off0: 16, off1: 380 }),
    Object.freeze({ cx0: 510, cx1: 521, off0: 16, off1: 380 }),
    Object.freeze({ cx0: 322, cx1: 456, off0: 197, off1: 221 }),
    Object.freeze({ cx0: 478, cx1: 485, off0: 20, off1: 200 }),
    Object.freeze({ cx0: 405, cx1: 428, off0: 214, off1: 262 })
  ])
});

/** Puntos (cx, off) de la vía de las montañas rusas: una vuelta cerrada con lomas. [cx, off, y][] */
export function southCoasterPath(c, n = 96) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    // Óvalo redondeado (superelipse) con dos lomas y una caída
    const ct = dcos(t);
    const st = dsin(t);
    const x = Math.sign(ct) * dpow(Math.abs(ct), 0.6) * c.hx;
    const z = Math.sign(st) * dpow(Math.abs(st), 0.6) * c.ho;
    const hill = 0.5 + 0.5 * dcos(2 * t) * dcos(t * 1 + 0.6);
    const y = 1.6 + (c.top - 1.6) * Math.max(0, Math.min(1, hill)) * (st > -0.85 ? 1 : 0.25);
    pts.push([c.cx + x, c.off + z, y]);
  }
  return pts;
}

/** Columnas de una montaña rusa, [cx, off, y][]: las mismas para el dibujo y para el choque. */
export function southCoasterSupports(c) {
  return southCoasterPath(c, 30);
}

/** ¿(cx, off) cae en algo del lado ciudad entre la Calle 69 y la Calle 72 (vías, construcción, muro, patio, parque)? */
export function southCityBlocked(profile, cx, off, margin = 0) {
  const C = SOUTH_CITY;
  const inR = (r) => cx >= r.cx0 - margin && cx <= r.cx1 + margin && off >= r.off0 - margin && off <= r.off1 + margin;
  if (Math.abs(cx - C.calle69.cx) <= C.calle69.half + margin && off >= C.calle69.off0 - margin && off <= C.calle69.off1) return true;
  const r72 = southRoadDistance(C.calle72Road, cx, off);
  if (r72.dist <= r72.half + 2 + margin) return true;
  if (C.access.some(inR) || inR(C.construction) || inR(C.containers)) return true;
  if (cx >= C.wall.cx0 - margin && cx <= C.wall.cx1 + margin && Math.abs(off - C.wall.off) <= 0.5 + margin) return true;
  return inPolygon(C.park.poly, cx, off);
}

/**
 * Colisiones del lado ciudad nuevo (en mundo, marco del sector): cerca de zinc de la construcción (con su portón),
 * volquetas, letrinas, montañas de arena y bultos; el muro; los contenedores (apilados, alineados con el corredor:
 * cajas encadenadas a lo largo); y el parque (cerca, soportes de las montañas rusas, estación, sillas voladoras, barco,
 * carros chocones, taquilla y puestos de comida).
 */
export function southCityColliders(profile) {
  const C = SOUTH_CITY;
  /** @type {Array<{ x: number, z: number, half: number, top: number, minY?: number, walkable?: boolean, tag?: string }>} */
  const posts = [];
  /** @type {Array<{ x: number, z: number, r: number, top: number }>} */
  const cylinders = [];
  const P = (cx, off) => corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
  const line = (a, b, half, top, step = 0.6, extra = {}) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let i = 0; i <= n; i++) {
      const [x, z] = P(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
      posts.push({ x, z, half, top, ...extra });
    }
  };
  // Construcción: cerca de zinc (2.4 m) con portón en el lado de la Calle 69
  const K = C.construction;
  line([K.cx0, K.off0], [K.cx1, K.off0], 0.22, 2.4);
  line([K.cx1, K.off0], [K.cx1, K.off1], 0.22, 2.4);
  line([K.cx0, K.off1], [K.cx1, K.off1], 0.22, 2.4);
  line([K.cx0, K.off0], [K.cx0, K.gate.off0], 0.22, 2.4);
  line([K.cx0, K.gate.off1], [K.cx0, K.off1], 0.22, 2.4);
  for (const [cx, off] of K.trucks) {
    const [x, z] = P(cx, off);
    posts.push({ x, z, half: 3.2, top: 3.2 }); // volqueta de ~7.5 m girada 45° en el mundo
  }
  for (const [cx, off] of K.toilets) {
    const [x, z] = P(cx, off);
    posts.push({ x, z, half: 0.6, top: 2.3 });
  }
  for (const [cx, off] of K.bags) {
    const [x, z] = P(cx, off);
    posts.push({ x, z, half: 1.1, top: 0.7, walkable: true });
  }
  // Muro
  line([C.wall.cx0, C.wall.off], [C.wall.cx1, C.wall.off], 0.25, C.wall.h);
  // Patio de contenedores: muro perimetral bajo de malla con el portón hacia la Calle 69, y los contenedores
  const Y = C.containers;
  line([Y.cx0, Y.off1], [Y.cx1, Y.off1], 0.22, 2.6);
  line([Y.cx1, Y.off0], [Y.cx1, Y.off1], 0.22, 2.6);
  line([Y.cx0, Y.off0], [Y.cx0, Y.gate.off0], 0.22, 2.6);
  line([Y.cx0, Y.gate.off1], [Y.cx0, Y.off1], 0.22, 2.6);
  for (const c of southContainerSlots()) {
    // Contenedor de 12.2 m alineado con el corredor: cajas a lo largo (las de colisión no giran)
    line([c.cx - 5.6, c.off], [c.cx + 5.6, c.off], 1.0, 2.6 * c.levels, 1.4, { walkable: true });
  }
  // Parque: cerca con la entrada por la avenida
  const pk = C.park;
  const PARK_FENCE = { tag: 'tall_fence' }; // reja del parque: se trepa (shared/physics/vault.js)
  for (let k = 0; k < pk.poly.length; k++) {
    const a = pk.poly[k];
    const b = pk.poly[(k + 1) % pk.poly.length];
    if (a[1] < 15 && b[1] < 15) {
      // lado de la avenida: abierta en la entrada
      line([pk.entrance.cx1, a[1]], [a[0], a[1]], 0.1, 1.8, 0.6, PARK_FENCE);
      line([b[0], b[1]], [pk.entrance.cx0, b[1]], 0.1, 1.8, 0.6, PARK_FENCE);
      continue;
    }
    line(a, b, 0.1, 1.8, 0.6, PARK_FENCE);
  }
  for (const c of [pk.coasterMed, pk.coasterSmall]) {
    for (const [cx, off, y] of southCoasterSupports(c)) {
      const [x, z] = P(cx, off);
      cylinders.push({ x, z, r: 0.25, top: y });
    }
    // Estación de abordaje
    const [sx, sz] = P(c.cx + c.hx, c.off);
    posts.push({ x: sx, z: sz, half: 1.6, top: 0.9, walkable: true });
  }
  {
    const [x, z] = P(pk.swings.cx, pk.swings.off);
    cylinders.push({ x, z, r: 1.3, top: pk.swings.top });
  }
  {
    const s = pk.ship;
    for (const d of [-1, 1]) line([s.cx - 2, s.off + d * (s.w / 2 + 0.8)], [s.cx + 2, s.off + d * (s.w / 2 + 0.8)], 0.3, s.top, 0.6);
  }
  {
    const b = pk.bumper;
    // El piso es bajo y se camina; chocan los postes del techo
    for (const [cx, off] of [[b.cx0, b.off0], [b.cx1, b.off0], [b.cx0, b.off1], [b.cx1, b.off1]]) {
      const [px, pz] = P(cx, off);
      cylinders.push({ x: px, z: pz, r: 0.2, top: 4.2 });
    }
  }
  {
    const [x, z] = P(pk.booth.cx, pk.booth.off);
    posts.push({ x, z, half: 1.3, top: 2.6 });
  }
  for (const [cx, off] of pk.food) {
    const [x, z] = P(cx, off);
    posts.push({ x, z, half: 1.8, top: 2.8 });
  }
  return { posts, cylinders };
}

/** Contenedores del patio: filas a lado y lado del camino de las mulas, apilados de 1 a 3. */
export function southContainerSlots() {
  const Y = SOUTH_CITY.containers;
  const out = [];
  let k = 0;
  for (let cx = Y.cx0 + 9; cx <= Y.cx1 - 7; cx += 14) {
    for (let off = Y.off0 + 5; off <= Y.off1 - 4; off += 3.4) {
      if (off > Y.path.off0 - 2 && off < Y.path.off1 + 2) continue;
      k++;
      if (k % 7 === 3) continue; // algunos huecos
      out.push({ cx, off, levels: 1 + ((k * 5) % 3), color: ['#b4472f', '#2f6fa8', '#3f7f4c', '#c58b2a', '#6b7280'][k % 5] });
    }
  }
  return out;
}

/**
 * Corriente del agua en (cx, cz) del corredor: en el río, suave junto a la orilla (se puede nadar hasta ella) y fuerte en
 * el canal principal, lejos del malecón; en los caños, apenas un hilo hacia la boca (se sale nadando). Velocidad en m/s
 * (dirección: la del río, o hacia el río en los caños: -cz).
 * @param {number} distFromBank metros desde la orilla hacia el centro del río (negativo o NaN: caño)
 */
export function waterCurrentSpeed(distFromBank) {
  if (!(distFromBank >= 0)) return 0.45;
  const t = Math.min(1, distFromBank / 55);
  const s = t * t * (3 - 2 * t);
  return 0.7 + (3.9 - 0.7) * s;
}

const _staggerCache = new WeakMap();
/**
 * Palmas y mangles del GLB (x, y, z, escala de 4 en 4): vienen en filas rectas a lo largo del malecón. Se corren en
 * zigzag a lo ancho (± ~1 m, del corredor) y un poco a lo largo, siempre igual (servidor y cliente usan esta copia).
 * @param {ArrayLike<number> | null | undefined} flat
 * @returns {number[]}
 */
export function staggeredTreeFlat(flat) {
  if (!flat || !flat.length) return [];
  const hit = _staggerCache.get(/** @type {object} */ (flat));
  if (hit) return hit;
  const out = Array.from(flat);
  const S = Math.SQRT1_2;
  for (let i = 0; i * 4 + 3 < out.length; i++) {
    const h = dsin(i * 12.9898 + out[i * 4] * 0.071 + out[i * 4 + 2] * 0.113) * 43758.5453;
    const r = h - Math.floor(h);
    const across = (i % 2 ? 1 : -1) * (0.7 + r * 0.6); // a lo ancho: (-1, 0, 1)/√2
    const along = (r - 0.5) * 1.6; // a lo largo: (1, 0, 1)/√2
    out[i * 4] += (-across + along) * S;
    out[i * 4 + 2] += (across + along) * S;
  }
  _staggerCache.set(/** @type {object} */ (flat), out);
  return out;
}

/**
 * Postes de colisión de las patas del arco de la Aleta: rellenan la base de cada pata del vidrio (en x local del arco,
 * transversal a la avenida: pata alta de -14.5 a -8.4 y pata baja de 8.2 a 12.3; 3.2 m de espesor a lo largo de la vía),
 * con el mismo giro que el dibujo (dirección de la avenida en ALETA.cx). Lado local +x = lado río (-lz).
 * @param {number[][]} profile
 * @returns {Array<{ x: number, z: number, half: number, top: number }>}
 */
export function aletaLegPosts(profile) {
  const [acx, acz] = aletaCenter(profile);
  const d0 = sampleRoadProfileCz(profile, acx - 2);
  const d1 = sampleRoadProfileCz(profile, acx + 2);
  const ang = datan2(d1 - d0, 4); // giro de la avenida respecto al corredor
  const ca = dcos(ang);
  const sa = dsin(ang);
  const out = [];
  const legs = [
    { x0: -14.5, x1: -8.4, top: 40 },
    { x0: 8.2, x1: 12.3, top: 31 }
  ];
  for (const leg of legs) {
    // Postes parejos de borde a borde (la cara del poste coincide con el borde del vidrio)
    const half = 0.42;
    const nx = Math.max(2, Math.ceil((leg.x1 - leg.x0 - 2 * half) / 0.6) + 1);
    const na = Math.max(2, Math.ceil((3.2 - 2 * half) / 0.6) + 1);
    for (let ix = 0; ix < nx; ix++) {
      const lxArch = leg.x0 + half + ((leg.x1 - leg.x0 - 2 * half) * ix) / (nx - 1);
      for (let ia = 0; ia < na; ia++) {
        const along = -1.6 + half + ((3.2 - 2 * half) * ia) / (na - 1);
        // marco del arco: a lo largo de la vía = along; transversal = -lxArch (lado ciudad = +lz)
        const lz = -lxArch;
        const cx = acx + along * ca - lz * sa;
        const cz = acz + along * sa + lz * ca;
        const [x, z] = corridorToWorldXZ(cx, cz);
        out.push({ x, z, half, top: leg.top });
      }
    }
  }
  return out;
}
