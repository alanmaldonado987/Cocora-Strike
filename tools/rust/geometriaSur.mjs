// tools/rust/geometriaSur.mjs
// Casos de la geometría de la Zona Sur del Gran Malecón (shared/map/maleconSouthLayout.js) para comparar con
// rust/cocora-map/src/malecon/sur/ (docs/MIGRACION_RUST.md, «Fase 1d-2b-1»). vectoresMalecon.mjs los escribe en
// rust/cocora-map/tests/data/malecon_sur_geometria.txt. Una línea por caso: `<tipo> <entradas> = <salidas>`, con los
// números como los 64 bits del double en hexadecimal, los booleanos como 0 o 1, `null` como `null` y cada caño por su id.

import { datan2, dcos, dsin } from '../../shared/detMath.js';
import { createRNG } from '../../shared/math.js';
import { MALECON_DATA } from '../../shared/map/maleconData.data.js';
import {
  ALETA,
  CALLE72_CENTER_CX,
  SOUTH_CANALS,
  SOUTH_CANAL_BRANCHES,
  SOUTH_CANAL_COURSE,
  SOUTH_CITY,
  SOUTH_END_ROADS,
  SOUTH_INDUSTRIAL,
  SOUTH_PLAZA,
  SOUTH_JOINT,
  SOUTH_ROAD_JOINT,
  SOUTH_SHORE,
  aletaCenter,
  aletaDistance,
  basculeCabin,
  basculeControlState,
  corridorToWorldXZ,
  relocateOffSouthFeatures,
  sampleRoadProfileCz,
  southCanoPlazaBlocked,
  southIndustrialBlocked,
  southIndustrialLoot,
  southParkingStallPose,
  southPlazaBlocked,
  southSandField,
  calle72Frame,
  commandBascule,
  createBasculeControl,
  isAletaRoadMouth,
  isOnCalle72Arm,
  southBranchFork,
  southCanalAt,
  southCanalBanks,
  southCanalCenterCx,
  southCanalHalfWidth,
  southCanalInland,
  southForkFillet,
  southPromenadeBands,
  southRiverEdgeShift,
  southRiverRailAt,
  southShoreEdgeOff,
  southShorePatchAt
} from '../../shared/map/maleconSouthLayout.js';
import { bits } from './huellaValle.mjs';

/** Perfil de la Avenida del Río de la Zona Sur. */
export const PERFIL_SUR = MALECON_DATA.sectors.south.roadProfile;

/**
 * Pasos `[reloj, orden]` de la secuencia `puente` sobre un mando nuevo del levadizo: subidas, bajadas, órdenes seguidas,
 * cada `toggle` en cada fase y el reloj hacia atrás.
 */
export const PASOS_PUENTE = Object.freeze([
  [0, null], [5, 'raise'], [8, null], [11, null], [14, null], [19, null], [30, null], [49, null], [55, null], [57, null],
  [60, 'raise'], [61, 'lower'], [62, 'lower'], [70, 'raise'], [72, 'lower'], [80, 'toggle'], [83, 'toggle'],
  [90, 'toggle'], [95, 'toggle'], [40, null], [200, null], [200, 'raise'], [199, null], [207, 'toggle'], [209, null],
  [210, 'toggle'], [215, null], [230, 'raise'], [240, null], [262, 'toggle'], [263, 'raise'], [264, 'lower'], [264.5, 'raise'],
  [300, null], [300, 'raise'],
  // (toggle con el puente arriba, bajar mientras baja, subir con el aviso puesto y bajar el puente arriba)
  [310, 'toggle'], [312, 'lower'], [320, 'raise'], [322, 'raise'], [340, null], [345, 'lower'], [1e9, null]
]);

const n = (/** @type {number | null} */ v) => (v === null ? 'null' : bits(v));
const b = (/** @type {boolean} */ v) => (v ? '1' : '0');
const id = (/** @type {any} */ c) => (c ? c.id : 'null');

/** Estado del mando como lo escriben las líneas `puente`. */
export function lineaEstado(/** @type {any} */ st) {
  return `${st.phase} ${n(st.angle)} ${n(st.since)} ${n(st.endsAt)} ${b(st.barriersDown)} ${b(st.passable)}`;
}

/**
 * Casos del trazado común (Tarea 2 de la 1d-2b-1): franjas, orilla, caños, Aleta, Calle 72, filete de la bifurcación y
 * la secuencia del levadizo.
 * @param {() => number} rng
 * @returns {string[]}
 */
export function casosTrazadoSur(rng) {
  const u = (a, c) => a + (c - a) * rng();
  /** @type {string[]} */
  const out = [];

  const franjas = (cx) => {
    const f = southPromenadeBands(cx);
    const v = [...f.separator, ...f.walk, ...f.curb1, ...f.cycle, ...f.curb2, ...f.paver, ...f.green, ...f.trail, f.railCenter, ...f.rail];
    out.push(`franjas ${n(cx)} = ${v.map(n).join(' ')} ${n(southRiverEdgeShift(cx))} ${b(southRiverRailAt(cx))} ${b(southRiverRailAt(cx, 2))}`);
  };
  const bordes = [SOUTH_JOINT.from, SOUTH_JOINT.to, SOUTH_ROAD_JOINT.from, SOUTH_ROAD_JOINT.to, CALLE72_CENTER_CX - 46,
    CALLE72_CENTER_CX + 46, CALLE72_CENTER_CX, ALETA.cx - ALETA.bumpHalf, ALETA.cx + ALETA.bumpHalf, ALETA.cx,
    SOUTH_SHORE.south[0][0], SOUTH_SHORE.mid[0][0]];
  for (const cx of bordes) franjas(cx);
  for (let i = 0; i < 400; i++) franjas(u(-300, 600));

  const orilla = (cx, off) => out.push(`orilla ${n(cx)} ${n(off)} = ${n(southShoreEdgeOff(cx))} ${b(southShorePatchAt(cx, off))}`);
  for (const k of ['mid', 'south', 'patch', 'plaza']) for (const [cx, off] of SOUTH_SHORE[k]) orilla(cx, off);
  for (let i = 0; i < 600; i++) orilla(u(-360, 520), u(-320, 10));

  for (let i = 0; i < 300; i++) {
    const cx = i < 100 ? u(-200, 130) : u(-300, 600);
    out.push(`cano ${n(cx)} = ${id(southCanalAt(cx, 0))} ${id(southCanalAt(cx, 2))} ${id(southCanalAt(cx, 3))}`);
  }

  const adentro = (cx, off) => {
    const r = [0, 1, 2, 3].map((m) => southCanalInland(cx, off, m));
    const c = r[0];
    const extra = c ? ` ${southCanalBanks(c, off).map(n).join(' ')} ${n(southCanalCenterCx(c, off))} ${n(southCanalHalfWidth(c, off))}` : '';
    out.push(`adentro ${n(cx)} ${n(off)} = ${r.map(id).join(' ')}${extra}`);
  };
  const cauces = [...SOUTH_CANALS, ...SOUTH_CANAL_BRANCHES];
  for (const c of cauces) for (const [off, dcx] of SOUTH_CANAL_COURSE[c.id]) adentro(c.cx + dcx, off);
  for (let i = 0; i < 1000; i++) {
    const c = cauces[Math.floor(rng() * cauces.length)];
    adentro(c.cx + u(-110, 110), u(-20, 520));
  }

  const F = southForkFillet();
  const fork = southBranchFork(SOUTH_CANAL_BRANCHES[0]);
  out.push(`filete = ${[...F.tip, ...F.center, F.r, ...F.p1, ...F.p2, ...F.dir, fork.off1, fork.off2].map(n).join(' ')}`);
  // (alrededor del redondeo de la punta, donde southCanalInland mira inForkFilletWater)
  for (let i = 0; i < 200; i++) adentro(F.center[0] + u(-2 * F.r, 2 * F.r), F.center[1] + u(-2 * F.r, 2 * F.r));
  // (sobre el arco, a ±0,6 m del radio: ahí cambia el agua si cambia el redondeo)
  for (let i = 0; i < 200; i++) {
    const ang = u(0, 2 * Math.PI);
    const d = F.r + u(-0.6, 0.6);
    adentro(F.center[0] + d * dcos(ang), F.center[1] + d * dsin(ang));
  }

  const [acx, acz] = aletaCenter(PERFIL_SUR);
  for (let i = 0; i < 300; i++) {
    const cx = acx + u(-45, 45);
    const cz = acz + u(-45, 45);
    const ang = datan2(cz - acz, cx - acx);
    out.push(`aleta ${n(cx)} ${n(cz)} ${n(ang)} = ${n(aletaDistance(PERFIL_SUR, cx, cz))} ${b(isAletaRoadMouth(ang))} ${b(isAletaRoadMouth(ang, 0.1))}`);
  }

  const marco = calle72Frame(PERFIL_SUR);
  out.push(`marco72 = ${[marco.cx0, marco.cz0, marco.slope].map(n).join(' ')}`);
  for (let i = 0; i < 300; i++) {
    const cx = marco.cx0 + u(-70, 70);
    const cz = marco.cz0 + u(-20, 80);
    const loc = marco.toLocal(cx, cz);
    const cor = marco.toCorridor(cx - marco.cx0, cz - marco.cz0);
    out.push(`calle72 ${n(cx)} ${n(cz)} = ${[...loc, ...cor].map(n).join(' ')} ${b(isOnCalle72Arm(marco, cx, cz))} ${b(isOnCalle72Arm(marco, cx, cz, 1.5))}`);
  }

  const mando = createBasculeControl();
  for (const [t, orden] of PASOS_PUENTE) {
    const hizo = orden ? b(commandBascule(mando, t, orden)) : '-';
    out.push(`puente ${n(t)} ${orden ?? '-'} = ${hizo} ${lineaEstado(basculeControlState(mando, t))}`);
  }
  // Mandos hechos a mano que commandBascule nunca deja: since y from no finitos o fuera de [0, maxAngle], y relojes
  // negativos o NaN (`Number.isFinite(since)`, `from || 0` y el tope de 6 vueltas). Todo NaN se escribe `nan`
  const nn = (/** @type {number} */ v) => (Number.isNaN(v) ? 'nan' : n(v));
  for (const phase of ['closed', 'warning', 'raising', 'open', 'lowering']) {
    for (const since of [0, NaN, Infinity, -Infinity, 7]) {
      for (const from of [0, -0, NaN, -1, 0.5, 99]) {
        for (const t of [-3, 3, 50, 1e9, NaN]) {
          const st = basculeControlState({ phase, since, from }, t);
          out.push(`mando ${phase} ${[since, from, t].map(nn).join(' ')} = ${st.phase} ` +
            `${[st.angle, st.since, st.endsAt].map(nn).join(' ')} ${b(st.barriersDown)} ${b(st.passable)}`);
        }
      }
    }
  }
  return out;
}

/**
 * Casos de las zonas (Tarea 3 de la 1d-2b-1): bloqueos (bodegas, patios, vías, plaza y plazoleta del caño), reubicación
 * fuera de caños y bodegas, arena, puestos del parqueadero, botín de las bodegas y caseta del levadizo.
 * @param {() => number} rng
 * @returns {string[]}
 */
export function casosZonasSur(rng) {
  const u = (a, c) => a + (c - a) * rng();
  const elegir = (/** @type {any[]} */ l) => l[Math.floor(rng() * l.length)];
  /** @type {string[]} */
  const out = [];
  const P = PERFIL_SUR;
  const I = SOUTH_INDUSTRIAL;
  const rects = [...I.warehouses, ...I.yards, ...I.roads, I.plant.building, SOUTH_END_ROADS.parking];
  const plazas = [...SOUTH_PLAZA.moved.map((m) => ({ cx0: m.to[0] - m.half[0], cx1: m.to[0] + m.half[0], off0: m.to[1] - m.half[1], off1: m.to[1] + m.half[1] })),
    { cx0: SOUTH_PLAZA.kiosks[0].cx0, cx1: SOUTH_PLAZA.kiosks[3].cx1, off0: -50, off1: -33 },
    { cx0: -345, cx1: -165, off0: -100, off1: 0 }];
  for (let i = 0; i < 1500; i++) {
    const t = rng();
    let cx;
    let off;
    if (t < 0.34 || t >= 0.67) {
      const q = t < 0.34 ? elegir(rects) : elegir(plazas);
      cx = u(q.cx0 - 5, q.cx1 + 5);
      off = u(q.off0 - 5, q.off1 + 5);
    } else {
      cx = u(-350, 600);
      off = u(-100, 400);
    }
    const ind = [[0, true], [1, true], [3.5, true], [1, false]].map(([m, r]) => b(southIndustrialBlocked(P, cx, off, m, r)));
    out.push(`bloqueo ${n(cx)} ${n(off)} = ${ind.join(' ')} ${b(southPlazaBlocked(cx, off))} ${b(southPlazaBlocked(cx, off, 1))} ` +
      `${b(southCanoPlazaBlocked(cx, off))} ${b(southCanoPlazaBlocked(cx, off, 1))}`);
  }
  for (let i = 0; i < 500; i++) {
    const cx = i < 250 ? elegir(SOUTH_CANALS).cx + u(-40, 40) : u(-300, 600);
    const [wx, wz] = corridorToWorldXZ(cx, sampleRoadProfileCz(P, cx) + u(-30, 300));
    out.push(`reubicar ${n(wx)} ${n(wz)} = ${relocateOffSouthFeatures(P, wx, wz).map(n).join(' ')}`);
  }
  const arena = southSandField(P);
  const K = SOUTH_CITY.construction;
  for (let i = 0; i < 800; i++) {
    const t = rng();
    let wx;
    let wz;
    if (t < 0.5) {
      const p = elegir(arena.piles);
      wx = p.x + u(-p.r - 3, p.r + 3);
      wz = p.z + u(-p.r - 3, p.r + 3);
    } else {
      const q = t < 0.75 ? I.yards[2] : K.sand;
      const cx = u(q.cx0 - 6, q.cx1 + 6);
      [wx, wz] = corridorToWorldXZ(cx, sampleRoadProfileCz(P, cx) + u(q.off0 - 6, q.off1 + 6));
    }
    out.push(`arena ${n(wx)} ${n(wz)} = ${n(arena.pileTop(wx, wz))} ${b(arena.isSand(wx, wz))}`);
  }
  for (let k = 0; k < SOUTH_END_ROADS.parking.stalls + 2; k++) {
    const p = southParkingStallPose(P, k);
    out.push(`parqueo ${k} = ${[p.cx, p.off, p.x, p.z, p.heading].map(n).join(' ')}`);
  }
  southIndustrialLoot(P).forEach((p, k) => out.push(`bodegas ${k} = ${n(p.x)} ${n(p.z)}`));
  const c = basculeCabin(P);
  out.push(`caseta = ${[c.cx, c.off, c.x, c.z, c.hl, c.hw, c.h, c.hx, c.hz].map(n).join(' ')}`);
  return out;
}

/**
 * Todos los casos de la geometría del Sur, en el orden de malecon_sur_geometria.txt.
 * @returns {string[]}
 */
export function casosGeometriaSur() {
  const rng = createRNG(20261228);
  return [...casosTrazadoSur(rng), ...casosZonasSur(rng)];
}
