// tools/sound/sfxSources.mjs
// Tabla de fuentes y recetas de TODO lo que no es un disparo (la lee tools/build_sfx.mjs; los nombres los usa el
// motor a través de client/js/audio/sfxRegistry.js).
//
// Cada entrada: { group, variants, len, target, rate?, loop?, layers(v, r), post? }
//   group    subcarpeta de client/assets/sounds/sfx/
//   variants cuántas variantes (archivos) se generan; v = índice de variante, r = aleatorio con semilla
//   len      largo máximo (s); target = sonoridad del archivo (LUFS momentáneo máx.) con pico <= -1 dBTP
//   rate     48000 (por defecto) o 24000 (lejanos, ecos, motores: sin agudos que perder)
//   layers   capas que se suman; cada una se normaliza (pico 1, o RMS 1 con norm: 'rms') y se pone a `db` en `at` s:
//            { src: fuente, ch, shot, t0, t1, pitch, reshape: [hold, tau] }  grabación real (un solo canal, nunca el
//              promedio del par espaciado; con `shot` se toma el k-ésimo ataque de la toma larga)
//            { synth: 'friedlander' | 'thump' | 'modal' | 'metal' | 'burst' | 'scatter' | 'tail' | 'sweep' | ... }
//            filtros por capa: hp, lp, bp: [f, q], eq: [[tipo, Hz, Q, dB]]
// Fuentes reales (todas CC0 salvo que se diga; ver client/assets/sounds/CREDITOS.md):
//   repo  archivos del banco anterior tal como estaban en el commit SOURCE_COMMIT (los originales ya no se sirven)
//   ffsl  The Free Firearm Sound Library (CC0): tomas cercanas (golpe) y a media distancia (cola real del valle)
// Lo que no existe en disco con licencia libre se sintetiza (Friedlander, modos, granos, colas por bandas).

import { LIBRARIES, libPath } from './weaponSources.mjs';

export { LIBRARIES, libPath };
/** Commit del que se leen los sonidos del banco anterior (fuente de los rehechos). */
export const SOURCE_COMMIT = '74c720a';

const repo = (file, extra = {}) => ({ src: { lib: 'repo', file }, ...extra });
const ffsl = (file, extra = {}) => ({ src: { lib: 'ffsl', file }, ...extra });
const rr = (r, lo, hi) => lo + r() * (hi - lo);
const pick = (v, list) => list[v % list.length];

// Tomas de la FFSL usadas como golpe (cercanas) y como cola del valle (media distancia)
const NEAR_CRACK = ['Mosin Nagant/M_21P.wav', 'Tikka/W_29P.wav', 'Nova/O_21P.wav', 'CD/H_21P.wav'];
const MID_TAIL = ['Mosin Nagant/M_26P.wav', 'Tikka/W_24P.wav', 'Nova/O_17P.wav', 'CD/H_16P.wav', 'Model 12/K_17P.wav'];
const EXPLOSION_BODY = ['explosions/explosion_1.wav', 'explosions/explosion_2.wav', 'explosions/explosion_4.wav', 'explosions/explosion_5.wav', 'explosions/explosion_3.wav'];

/** Cola real del valle: la reverberación de una toma a media distancia (sin su sonido directo), más grave. */
const valleyTail = (v, { pitch = 0.5, start = 0.15, len = 3, db = -18, at = 0.05, rtLow = 2.8, rtMid = 1.8, rtHigh = 0.6, diffuse = -4, lp: l = 2400 } = {}) => [
  ffsl(pick(v, MID_TAIL), { ch: v % 2, shot: v, t0: start, t1: start + len * pitch, pitch, norm: 'rms', normWin: [0.1, 0.3], db, ceil: db + 5, at, lp: l, fadeIn: 0.1, hp: 35 }),
  { synth: 'tail', sec: len, rtLow, rtMid, rtHigh, seed: 40 + v, norm: 'rms', normWin: [0.1, 0.3], db: db + diffuse, at: at + 0.01, lp: l }
];

/** Escombros: tierra y piedras que caen (granos agudos) y terrones (golpes graves), más densos al principio. */
const debris = (v, { n = 90, sec = 2.2, start = 0.12, db = -16, chunks = 14, chunkDb = -18, metal = 0 } = {}) => {
  const out = [
    { synth: 'scatter', sec, n, start, seed: 70 + v, grain: { kind: 'click', f: [700, 5200], q: 2.5, ms: [1.5, 7] },
      shape: { rise: 0.25, tau: 0.6 }, fall: 1.2, db },
    { synth: 'scatter', sec, n: chunks, start: start + 0.05, seed: 90 + v, grain: { kind: 'thud', f: [110, 380], ms: [18, 45] },
      shape: { rise: 0.3, tau: 0.5 }, fall: 1, db: chunkDb }
  ];
  if (metal) {
    out.push({ synth: 'scatter', sec, n: metal, start: start + 0.1, seed: 110 + v, grain: { kind: 'metal', f: [600, 2600], decay: [0.05, 0.18] },
      shape: { rise: 0.4, tau: 0.7 }, fall: 1, db: chunkDb + 2 });
  }
  return out;
};

/**
 * Explosión cercana por capas: onda de Friedlander (crack) + golpe real de una toma cercana grave + golpe sub + rugido
 * de la bola de fuego + cuerpo de una explosión grabada (con su compresión deshecha) + escombros + cola del valle.
 */
function explosion({ tMs, crackDb = 3, crackPitch = 0.8, sub = [62, 30, 0.12, 0.32], subDb = -6, roarDb = -10, roarLp = 750,
  roarTau = 0.38, bodyDb = -6, bodyTau = 0.3, deb = {}, tail = {}, extra = () => [] }) {
  return (v, r) => [
    { synth: 'friedlander', ms: tMs * rr(r, 0.9, 1.12), ground: rr(r, 0.55, 0.8), groundMs: rr(r, 0.7, 1.6), db: 0, hp: 25 },
    ffsl(pick(v, NEAR_CRACK), { ch: (v + 1) % 2, shot: v + 1, t1: 0.15, pitch: crackPitch, db: crackDb, hp: 300, fadeOut: 0.06 }),
    { synth: 'click', f: 2600, q: 0.5, ms: 1.6, db: crackDb - 3 },
    { synth: 'burst', sec: 0.12, seed: 60 + v, hp: 400, lp: 7000, attack: 0.0004, tau: 0.018, db: crackDb - 5 },
    { synth: 'thump', f0: sub[0] * rr(r, 0.92, 1.08), f1: sub[1], sweep: sub[2], tau: sub[3], sec: 1.6, db: subDb },
    { synth: 'burst', sec: 2.2, seed: 20 + v, pink: true, lp: roarLp, attack: 0.006, hold: 0.04, tau: roarTau, db: roarDb },
    repo(pick(v, EXPLOSION_BODY), { reshape: [0.04, bodyTau], lp: 5200, hp: 30, db: bodyDb, at: 0.002 }),
    ...debris(v, deb),
    ...valleyTail(v, tail),
    ...extra(v, r)
  ];
}

/** Explosión lejana: el crack se lo comió el aire; queda el "bum" grave, el rugido y una cola larga del valle. */
function farExplosion(v, r) {
  return [
    { synth: 'friedlander', ms: rr(r, 4, 7), ground: 0.8, groundMs: 2.5, db: -2, lp: 900, hp: 25 },
    { synth: 'thump', f0: rr(r, 48, 60), f1: 26, sweep: 0.15, tau: 0.45, sec: 2, db: 0, attack: 0.015 },
    { synth: 'burst', sec: 3, seed: 30 + v, pink: true, lp: 420, attack: 0.03, hold: 0.08, tau: 0.6, db: -5 },
    repo(pick(v, ['explosions/rumble_1.wav', 'explosions/rumble_2.wav', 'explosions/explosion_5.wav']), { reshape: [0.1, 0.8], lp: 900, db: -5, at: 0.01 }),
    ...valleyTail(v, { pitch: 0.42, db: -9, len: 4, rtLow: 3.6, rtMid: 2.4, rtHigh: 0.8, lp: 1400 })
  ];
}

/** Eco del valle (montañas a cientos de metros): retumbo difuso y oscuro, sin ataque. */
function valleyEcho(v) {
  return valleyTail(v + 2, { pitch: 0.4, start: 0.04, len: 4, db: 0, at: 0.0, rtLow: 3.2, rtMid: 2, rtHigh: 0.6, diffuse: -2, lp: 800 })
    .map((l) => ({ ...l, fadeIn: 0.12 }));
}

// ==================== PIEZAS MECÁNICAS ====================

/** Golpe mecánico: chasquido + modos del metal (y de un cuerpo de polímero si se pide) + roce opcional antes. */
const clack = ({ at = 0, f0 = 2400, decay = 0.035, db = 0, body = 0, bodyF = 700, clickF = 3200, slide = 0, slideMs = 60, seed = 1 }) => {
  const out = [
    { synth: 'click', f: clickF, q: 1.2, ms: 2.5, seed, db, at },
    { synth: 'metal', f0, decay, count: 6, seed: seed + 1, sec: decay * 7, db: db - 4, at }
  ];
  if (body) out.push({ synth: 'modal', modes: [{ f: bodyF, decay: 0.018, amp: 1 }, { f: bodyF * 2.3, decay: 0.01, amp: 0.5 }], sec: 0.12, seed: seed + 2, db: db + body, at });
  if (slide) out.push({ synth: 'burst', sec: slideMs / 1000 + 0.05, seed: seed + 3, bp: [1600, 0.9], attack: slideMs / 2000, hold: slideMs / 2000, tau: 0.015, db: db + slide, at: Math.max(0, at - slideMs / 1000) });
  return out;
};

/** Vaina: rebotes con modos de un tubo de latón (o un cartucho de plástico) que pierden energía y se acercan. */
function casing({ f0, decay, soft = false, shell = false, bounces = 4 }) {
  return (v, r) => {
    const out = [];
    let t = 0, gap = rr(r, 0.09, 0.14), amp = 0;
    for (let k = 0; k < bounces; k++) {
      const f = f0 * rr(r, 0.93, 1.07);
      if (soft) {
        out.push({ synth: 'modal', modes: [{ f: f * 0.5, decay: 0.006, amp: 1 }, { f, decay: 0.004, amp: 0.4 }], sec: 0.05, seed: 200 + v * 9 + k, db: amp, at: t, lp: 2600 });
        out.push({ synth: 'burst', sec: 0.08, seed: 300 + v * 9 + k, bp: [2200, 0.8], attack: 0.002, tau: 0.02, db: amp - 8, at: t });
      } else if (shell) {
        out.push({ synth: 'modal', modes: [{ f: 950 * rr(r, 0.9, 1.1), decay: 0.014, amp: 1 }, { f: 2100, decay: 0.008, amp: 0.4 }], sec: 0.1, seed: 200 + v * 9 + k, db: amp, at: t });
        out.push({ synth: 'metal', f0: f, decay: decay * 0.5, count: 4, sec: 0.2, seed: 250 + v * 9 + k, db: amp - 6, at: t + 0.002 });
      } else {
        out.push({ synth: 'metal', f0: f, decay, count: 6, sec: decay * 7, seed: 200 + v * 9 + k, ratios: [1, 1.51, 2.32, 2.93, 3.79, 4.6], db: amp, at: t });
        out.push({ synth: 'click', f: 5200, q: 1, ms: 1.2, seed: 260 + v * 9 + k, db: amp - 6, at: t });
      }
      t += gap;
      gap *= rr(r, 0.45, 0.62);
      amp -= rr(r, 4, 7);
    }
    if (!soft) out.push({ synth: 'scatter', sec: 0.4, n: 6, start: 0.0, seed: 330 + v, grain: { kind: 'click', f: [3000, 6000], q: 3, ms: [0.8, 2] }, shape: { rise: 0.01, tau: 0.1 }, db: -24, at: t });
    return out;
  };
}

/** Impacto de bala: chasquido + carácter del material + astillas/polvo. */
const impact = {
  dirt: (v, r) => [
    { synth: 'thump', f0: rr(r, 150, 190), f1: 70, sweep: 0.02, tau: 0.03, sec: 0.2, db: 0, attack: 0.001 },
    { synth: 'burst', sec: 0.2, seed: 400 + v, lp: 1100, attack: 0.001, tau: 0.03, db: -3 },
    { synth: 'scatter', sec: 0.35, n: 50, start: 0.005, seed: 410 + v, grain: { kind: 'click', f: [900, 4500], q: 2, ms: [1, 4] }, shape: { rise: 0.02, tau: 0.08 }, fall: 1, db: -9 },
    repo(pick(v, ['steps/step_grass_7.wav', 'steps/step_grass_8.wav', 'steps/step_sand_1.wav']), { db: -8, hp: 300, trim: true })
  ],
  stone: (v, r) => [
    { synth: 'click', f: rr(r, 2800, 4200), q: 0.8, ms: 1.6, seed: 420 + v, db: 0 },
    { synth: 'metal', f0: rr(r, 1700, 2600), decay: 0.012, count: 6, spread: 1.3, sec: 0.1, seed: 425 + v, db: -5 },
    { synth: 'scatter', sec: 0.3, n: 28, start: 0.004, seed: 430 + v, grain: { kind: 'click', f: [2500, 7500], q: 3, ms: [0.6, 2.5] }, shape: { rise: 0.01, tau: 0.06 }, fall: 1, db: -10 },
    { synth: 'burst', sec: 0.4, seed: 435 + v, hp: 1500, attack: 0.004, tau: 0.08, db: -15 },
    repo(pick(v, ['steps/step_stone_3.wav', 'steps/step_stone_2.wav', 'steps/step_stone_6.wav']), { db: -8, hp: 400, trim: true })
  ],
  wood: (v, r) => [
    { synth: 'click', f: 2400, q: 1, ms: 1.5, seed: 440 + v, db: -2 },
    { synth: 'modal', modes: [{ f: rr(r, 340, 440), decay: 0.03, amp: 1 }, { f: rr(r, 780, 900), decay: 0.018, amp: 0.7 }, { f: rr(r, 1300, 1550), decay: 0.01, amp: 0.45 }, { f: 2600, decay: 0.006, amp: 0.3 }], sec: 0.25, seed: 445 + v, db: 0 },
    { synth: 'scatter', sec: 0.25, n: 14, start: 0.006, seed: 450 + v, grain: { kind: 'click', f: [1400, 4200], q: 4, ms: [1, 3] }, shape: { rise: 0.01, tau: 0.05 }, fall: 1, db: -12 },
    repo(pick(v, ['doors/door_break_1.wav', 'doors/door_break_4.wav', 'doors/door_break_2.wav']), { t1: 0.09, db: -7, fadeOut: 0.04 })
  ],
  metal: (v, r) => [
    { synth: 'click', f: 4500, q: 0.9, ms: 1.2, seed: 460 + v, db: -3 },
    { synth: 'metal', f0: rr(r, 1050, 1750), decay: rr(r, 0.18, 0.3), count: 8, spread: 1.15, sec: 1.2, seed: 465 + v, db: 0 },
    repo(pick(v, ['explosives/grenade_bounce_1.wav', 'explosives/grenade_bounce_3.wav', 'explosives/grenade_bounce_2.wav']), { db: -6, pitch: 0.85 })
  ],
  water: (v, r) => [
    repo(pick(v, ['steps/step_water_2.wav', 'steps/step_water_1.wav']), { pitch: 1.25, db: 0, trim: true }),
    { synth: 'sweep', f0: rr(r, 380, 480), f1: rr(r, 900, 1200), sec: 0.07, tau: 0.03, db: -8, at: 0.01 },
    { synth: 'burst', sec: 0.3, seed: 470 + v, hp: 2500, attack: 0.005, tau: 0.06, db: -12 }
  ],
  glass: (v) => [
    repo('glass/glass_break_1.wav', { t0: pick(v, [0, 0.36]), t1: pick(v, [0, 0.36]) + 0.5, pitch: 1.12, db: 0, trim: true, fadeOut: 0.15 }),
    { synth: 'click', f: 5200, q: 1, ms: 1, seed: 480 + v, db: -4 }
  ],
  flesh: (v, r) => [
    repo(pick(v, ['melee/hit_1.wav', 'melee/hit_2.wav', 'melee/hit_3.wav']), { t1: 0.22, db: 0, fadeOut: 0.08, pitch: rr(r, 1.05, 1.2) }),
    { synth: 'burst', sec: 0.15, seed: 490 + v, bp: [rr(r, 600, 900), 1.1], attack: 0.002, tau: 0.035, db: -5, at: 0.004 },
    { synth: 'click', f: 1800, q: 0.8, ms: 1.2, seed: 495 + v, db: -10 }
  ]
};

// ==================== MOTORES ====================

/** Bucle de motor: { rpm, cylinders, knock, chain: filtros del escape, cycles }. */
const engineLoop = (o) => () => [{ synth: 'engine', ...o, db: 0 }];

/** Tabla de todos los efectos. */
export const SFX_SOUNDS = {
  // ==================== EXPLOSIONES ====================
  exp_grenade: { group: 'explosions', variants: 3, len: 3.4, target: -13,
    layers: explosion({ tMs: 2.8, sub: [66, 32, 0.1, 0.3], deb: { n: 90 }, tail: { db: -13 } }) },
  exp_heavy: { group: 'explosions', variants: 2, len: 4.2, target: -12,
    layers: explosion({ tMs: 6, crackPitch: 0.5, sub: [52, 24, 0.16, 0.5], subDb: 0, roarDb: -5, roarLp: 600, roarTau: 0.6, bodyTau: 0.8,
      deb: { n: 150, sec: 3, chunks: 26, chunkDb: -15 }, tail: { db: -10, len: 3.6, rtLow: 3.4 } }) },
  exp_rocket: { group: 'explosions', variants: 2, len: 3.6, target: -12.5,
    layers: explosion({ tMs: 3.6, sub: [60, 28, 0.12, 0.38], roarDb: -7, deb: { n: 100, metal: 10 }, tail: { db: -12 } }) },
  exp_mortar: { group: 'explosions', variants: 2, len: 3.8, target: -12.5,
    layers: explosion({ tMs: 4.2, crackPitch: 0.55, sub: [56, 26, 0.14, 0.42], subDb: -1, roarDb: -6, deb: { n: 170, sec: 2.6, chunks: 30, chunkDb: -14 }, tail: { db: -11 } }) },
  exp_claymore: { group: 'explosions', variants: 2, len: 3.2, target: -13,
    layers: explosion({ tMs: 2.4, crackDb: -4, sub: [70, 34, 0.08, 0.26], roarDb: -9, deb: { n: 60 }, tail: { db: -13 },
      // 700 bolas de acero: granizo de impactos en la vegetación y el suelo delante de la mina, y su silbido
      extra: (v) => [
        { synth: 'scatter', sec: 0.6, n: 160, start: 0.01, seed: 130 + v, grain: { kind: 'click', f: [1800, 7000], q: 3, ms: [0.5, 2.5] }, shape: { rise: 0.02, tau: 0.12 }, fall: 1, db: -9 },
        { synth: 'burst', sec: 0.5, seed: 140 + v, hp: 1800, attack: 0.004, tau: 0.09, db: -12 }
      ] }) },
  exp_stun: { group: 'explosions', variants: 2, len: 1.6, target: -12,
    // Aturdidora: estallido seco y muy agudo (la carga es pequeña y no fragmenta), casi sin grave ni escombros
    layers: (v, r) => [
      { synth: 'friedlander', ms: 1.4 * rr(r, 0.9, 1.1), ground: 0.75, groundMs: 0.8, db: 0, hp: 60 },
      ffsl(pick(v, ['Nova/O_21P.wav', 'CD/H_21P.wav']), { ch: v % 2, shot: v, t1: 0.12, pitch: 0.9, db: -3, hp: 150, fadeOut: 0.05 }),
      { synth: 'thump', f0: 120, f1: 60, sweep: 0.02, tau: 0.06, sec: 0.4, db: -6 },
      { synth: 'burst', sec: 0.6, seed: 150 + v, hp: 900, attack: 0.001, tau: 0.07, db: -9 },
      ...valleyTail(v, { pitch: 0.7, db: -15, len: 1.4, rtLow: 1.4, rtMid: 1, rtHigh: 0.5, lp: 4000 })
    ] },
  exp_stun_far: { group: 'explosions', variants: 2, len: 1.3, target: -17,
    // Aturdidora lejos: estallido seco y pequeño (el aire ya se comió el agudo) con una cola corta, sin "bum" grave
    layers: (v, r) => [
      { synth: 'friedlander', ms: 1.3 * rr(r, 0.9, 1.1), ground: 0.7, groundMs: 1.6, db: 0, lp: 2600, hp: 90 },
      { synth: 'thump', f0: 150, f1: 90, sweep: 0.015, tau: 0.035, sec: 0.25, db: -8 },
      ...valleyTail(v + 1, { pitch: 0.75, db: -17, len: 1.1, rtLow: 1, rtMid: 0.8, rtHigh: 0.35, lp: 2500 })
    ] },
  exp_far: { group: 'explosions', variants: 3, len: 4.5, target: -15, rate: 24000, layers: farExplosion },
  exp_echo: { group: 'explosions', variants: 2, len: 4.2, target: -17, rate: 24000, layers: valleyEcho },
  exp_metal: { group: 'explosions', variants: 2, len: 2.6, target: -17,
    // Chatarra del vehículo: piezas de chapa que caen y rebotan, vidrios
    layers: (v) => [
      ...debris(v + 5, { n: 30, sec: 2.4, start: 0.15, db: -10, chunks: 10, chunkDb: -8, metal: 26 }),
      repo('glass/glass_break_1.wav', { t0: 0.8, t1: 1.8, db: -10, at: 0.25, fadeOut: 0.3 }),
      repo(pick(v, ['explosives/grenade_bounce_4.wav', 'explosives/grenade_bounce_2.wav']), { pitch: 0.6, db: -6, at: 0.5 })
    ] },

  // ==================== LANZADORES ====================
  launch_rocket: { group: 'launch', variants: 1, len: 2.8, target: -13,
    // RPG-7 / M72: carga de expulsión (estallido) y el motor del cohete que se aleja
    layers: (v) => [
      { synth: 'friedlander', ms: 2.4, ground: 0.6, groundMs: 1.2, db: 0, hp: 40 },
      ffsl('Nova/O_21P.wav', { ch: 1, shot: 0, t1: 0.15, pitch: 0.75, db: -2, hp: 80, fadeOut: 0.05 }),
      { synth: 'thump', f0: 85, f1: 40, sweep: 0.05, tau: 0.12, sec: 0.6, db: -4 },
      repo('explosives/rocket_launch_1.wav', { t0: 0.12, db: -5, at: 0.06, hp: 60 }),
      ...valleyTail(v, { pitch: 0.6, db: -15, len: 2.2 })
    ] },
  launch_javelin: { group: 'launch', variants: 1, len: 2.8, target: -15,
    // Lanzamiento suave (sale del tubo con poca carga) y el motor que enciende ya fuera
    layers: (v) => [
      { synth: 'thump', f0: 140, f1: 70, sweep: 0.03, tau: 0.06, sec: 0.4, db: 0 },
      { synth: 'burst', sec: 0.25, seed: 160, lp: 2200, attack: 0.002, tau: 0.04, db: -2 },
      repo('explosives/rocket_launch_1.wav', { t0: 0.1, db: -2, at: 0.28, hp: 80 }),
      { synth: 'sweep', noise: true, f0: 700, f1: 2600, sec: 1.2, q: 1.2, attack: 0.15, tau: 0.5, db: -6, at: 0.28 },
      ...valleyTail(v + 1, { pitch: 0.6, db: -17, len: 2, at: 0.3 })
    ] },
  launch_mortar: { group: 'launch', variants: 2, len: 2.2, target: -14,
    // La granada cae por el tubo y la carga la saca: "tunc" hueco con la resonancia del tubo y su eco
    layers: (v, r) => [
      { synth: 'thump', f0: 95 * rr(r, 0.95, 1.05), f1: 55, sweep: 0.04, tau: 0.12, sec: 0.8, db: 0 },
      { synth: 'friedlander', ms: 3, ground: 0.5, groundMs: 1.5, db: -3, lp: 2600, hp: 40 },
      { synth: 'modal', modes: [{ f: 135, decay: 0.12, amp: 1 }, { f: 405, decay: 0.08, amp: 0.6 }, { f: 680, decay: 0.05, amp: 0.4 }, { f: 1650, decay: 0.03, amp: 0.25 }], sec: 0.8, seed: 170 + v, db: -5 },
      ffsl(pick(v, NEAR_CRACK), { ch: v % 2, shot: v + 2, t1: 0.1, pitch: 0.55, db: -8, lp: 2500, fadeOut: 0.04 }),
      ...valleyTail(v, { pitch: 0.55, db: -14, len: 1.9 })
    ] },

  // ==================== EXPLOSIVOS: ANILLA, CUCHARA, DETONADOR ====================
  pin_pull: { group: 'explosives', variants: 2, len: 0.55, target: -20,
    layers: (v, r) => [
      repo(pick(v, ['explosives/grenade_pin_1.wav', 'explosives/grenade_pin_2.wav']), { db: 0, trim: true }),
      { synth: 'burst', sec: 0.12, seed: 500 + v, bp: [3400, 2], attack: 0.02, tau: 0.02, db: -8 },
      { synth: 'metal', f0: rr(r, 3600, 4200), decay: 0.05, count: 5, sec: 0.3, seed: 505 + v, db: -7, at: 0.05 }
    ] },
  spoon_release: { group: 'explosives', variants: 2, len: 0.7, target: -21,
    layers: (v, r) => [
      ...clack({ f0: rr(r, 2200, 2600), decay: 0.09, db: 0, clickF: 3800, seed: 510 + v * 7 }),
      { synth: 'metal', f0: rr(r, 2600, 3100), decay: 0.06, count: 5, sec: 0.35, seed: 515 + v, db: -10, at: rr(r, 0.28, 0.36) }
    ] },
  detonator_click: { group: 'explosives', variants: 2, len: 0.4, target: -18,
    // Detonador M57 ("clacker"): la palanca aprieta el generador de mano: dos chasquidos fuertes de plástico y muelle
    layers: (v, r) => [
      ...clack({ f0: 2900, decay: 0.03, db: 0, body: -2, bodyF: 820, clickF: 2600, seed: 520 + v * 5 }),
      ...clack({ at: rr(r, 0.05, 0.07), f0: 3300, decay: 0.025, db: -3, body: -3, bodyF: 900, clickF: 3000, seed: 530 + v * 5 }),
      { synth: 'sweep', f0: 380, f1: 520, sec: 0.06, tau: 0.03, db: -14, at: 0.004 },
      repo('ui/weapon_select_1.wav', { db: -8, trim: true })
    ] },

  // ==================== IMPACTOS Y PASADAS DE BALA ====================
  imp_dirt: { group: 'impacts', variants: 3, len: 0.45, target: -17, layers: impact.dirt },
  imp_stone: { group: 'impacts', variants: 3, len: 0.45, target: -19, layers: impact.stone },
  imp_wood: { group: 'impacts', variants: 3, len: 0.35, target: -19.5, layers: impact.wood },
  imp_metal: { group: 'impacts', variants: 3, len: 1.0, target: -17, layers: impact.metal },
  imp_water: { group: 'impacts', variants: 2, len: 0.45, target: -19, layers: impact.water },
  imp_glass: { group: 'impacts', variants: 2, len: 0.6, target: -17, layers: impact.glass },
  imp_flesh: { group: 'impacts', variants: 3, len: 0.3, target: -16, layers: impact.flesh },
  ricochet: { group: 'impacts', variants: 3, len: 0.7, target: -20,
    layers: (v, r) => [
      { synth: 'click', f: 4200, q: 0.8, ms: 1.5, seed: 540 + v, db: -4 },
      { synth: 'sweep', f0: rr(r, 2600, 3600), f1: rr(r, 1300, 1800), sec: 0.6, attack: 0.008, tau: 0.22, vibrato: [rr(r, 35, 60), 0.018], db: 0, at: 0.004 },
      { synth: 'sweep', noise: true, f0: 3800, f1: 1600, sec: 0.5, q: 6, attack: 0.008, tau: 0.18, db: -8, at: 0.004 }
    ] },
  flyby_crack: { group: 'impacts', variants: 2, len: 0.35, target: -15,
    // Bala supersónica que pasa cerca: onda en N de medio milisegundo (chasquido seco) y un soplo muy corto
    layers: (v, r) => [
      { synth: 'nwave', ms: rr(r, 0.35, 0.5), db: 0 },
      { synth: 'burst', sec: 0.2, seed: 550 + v, hp: 2500, attack: 0.001, tau: 0.03, db: -14 },
      ...valleyTail(v, { pitch: 0.9, db: -26, len: 0.3, rtLow: 0.4, rtMid: 0.3, rtHigh: 0.2, lp: 6000 })
    ] },
  flyby_whiz: { group: 'impacts', variants: 2, len: 0.45, target: -19,
    layers: (v, r) => [
      { synth: 'sweep', noise: true, f0: rr(r, 1900, 2300), f1: rr(r, 800, 1000), sec: 0.4, q: 3, attack: 0.06, tau: 0.07, db: 0 },
      { synth: 'sweep', f0: rr(r, 1500, 1800), f1: 700, sec: 0.35, attack: 0.05, tau: 0.06, db: -10 }
    ] },

  // ==================== VAINAS ====================
  casing_small: { group: 'casings', variants: 3, len: 0.7, target: -22, layers: casing({ f0: 5400, decay: 0.05 }) },
  casing_small_soft: { group: 'casings', variants: 2, len: 0.35, target: -26, layers: casing({ f0: 5400, decay: 0.05, soft: true, bounces: 2 }) },
  casing_rifle: { group: 'casings', variants: 3, len: 0.8, target: -22, layers: casing({ f0: 3700, decay: 0.08 }) },
  casing_rifle_soft: { group: 'casings', variants: 2, len: 0.35, target: -26, layers: casing({ f0: 3700, decay: 0.06, soft: true, bounces: 2 }) },
  casing_heavy: { group: 'casings', variants: 2, len: 0.9, target: -21, layers: casing({ f0: 1700, decay: 0.12 }) },
  casing_heavy_soft: { group: 'casings', variants: 1, len: 0.4, target: -25, layers: casing({ f0: 1700, decay: 0.1, soft: true, bounces: 2 }) },
  casing_shell: { group: 'casings', variants: 2, len: 0.6, target: -23, layers: casing({ f0: 4200, decay: 0.05, shell: true, bounces: 3 }) },
  casing_shell_soft: { group: 'casings', variants: 1, len: 0.35, target: -27, layers: casing({ f0: 4200, decay: 0.05, soft: true, bounces: 2 }) },

  // ==================== MECANISMO Y RECARGAS ====================
  mech_shotgun_pump: { group: 'reload', variants: 1, len: 0.55, target: -18,
    layers: () => [
      repo('reload/reload_shotgun_1.wav', { db: 0 }),
      ...clack({ at: 0.075, f0: 1900, decay: 0.03, db: -6, body: -4, bodyF: 260, seed: 560 }),
      ...clack({ at: 0.18, f0: 2100, decay: 0.035, db: -5, body: -3, bodyF: 240, seed: 565 })
    ] },
  mech_sniper_bolt: { group: 'reload', variants: 1, len: 0.65, target: -19,
    // Cerrojo: levantar, atrás (roce), tope, adelante (roce), cerrar y bajar
    layers: () => [
      ...clack({ at: 0, f0: 2500, decay: 0.03, db: -2, seed: 570 }),
      ...clack({ at: 0.16, f0: 1700, decay: 0.04, db: 0, slide: -8, slideMs: 90, seed: 575 }),
      ...clack({ at: 0.36, f0: 2100, decay: 0.035, db: -1, slide: -9, slideMs: 100, body: -6, bodyF: 500, seed: 580 }),
      ...clack({ at: 0.42, f0: 2700, decay: 0.03, db: -4, seed: 585 }),
      repo('reload/reload_rifle_1.wav', { t0: 1.2, t1: 1.42, db: -6, at: 0.34, pitch: 0.9 })
    ] },
  dry_fire: { group: 'reload', variants: 1, len: 0.2, target: -24, layers: () => clack({ f0: 3200, decay: 0.02, db: 0, seed: 590 }) },
  rl_pistol_magout: { group: 'reload', variants: 1, len: 0.45, target: -20,
    layers: () => [repo('reload/reload_pistol_1.wav', { t0: 0.48, t1: 0.8, db: 0 }), ...clack({ at: 0.02, f0: 3000, decay: 0.02, db: -8, seed: 600 })] },
  rl_pistol_magin: { group: 'reload', variants: 1, len: 0.3, target: -19,
    layers: () => [repo('reload/reload_pistol_1.wav', { t0: 0.9, t1: 1.07, db: 0 }), ...clack({ at: 0.1, f0: 2300, decay: 0.03, db: -6, body: -5, bodyF: 620, seed: 605 })] },
  rl_pistol_slide: { group: 'reload', variants: 1, len: 0.3, target: -17,
    layers: () => [repo('reload/reload_pistol_1.wav', { t0: 1.07, t1: 1.26, db: 0 }), ...clack({ at: 0.015, f0: 2000, decay: 0.04, db: -4, seed: 610 })] },
  rl_smg_magout: { group: 'reload', variants: 1, len: 0.45, target: -20,
    layers: () => [repo('reload/reload_smg_1.wav', { t0: 0.03, t1: 0.42, db: 0 })] },
  rl_smg_magin: { group: 'reload', variants: 1, len: 0.45, target: -19,
    layers: () => [repo('reload/reload_smg_1.wav', { t0: 0.6, t1: 1.0, db: 0 }), ...clack({ at: 0.27, f0: 2100, decay: 0.03, db: -6, body: -5, bodyF: 560, seed: 615 })] },
  rl_smg_bolt: { group: 'reload', variants: 1, len: 0.4, target: -17,
    layers: () => [repo('reload/reload_smg_1.wav', { t0: 1.18, t1: 1.5, db: 0 }), ...clack({ at: 0.03, f0: 1800, decay: 0.04, db: -5, seed: 620 })] },
  rl_ar_magout: { group: 'reload', variants: 1, len: 0.35, target: -20,
    layers: () => [repo('reload/reload_rifle_1.wav', { t0: 0.95, t1: 1.12, db: 0 }), ...clack({ at: 0.03, f0: 2800, decay: 0.02, db: -9, seed: 625 })] },
  rl_ar_magin: { group: 'reload', variants: 1, len: 0.4, target: -18,
    layers: () => [repo('reload/reload_rifle_1.wav', { t0: 1.12, t1: 1.45, db: 0 }), ...clack({ at: 0.09, f0: 2000, decay: 0.035, db: -5, body: -6, bodyF: 520, seed: 630 })] },
  rl_ar_charge: { group: 'reload', variants: 1, len: 0.45, target: -16,
    // Retenida del cerrojo del M4: golpe seco del cerrojo que va adelante
    layers: () => [...clack({ at: 0.0, f0: 2600, decay: 0.02, db: -6, seed: 635 }), ...clack({ at: 0.06, f0: 1600, decay: 0.05, db: 0, body: -4, bodyF: 380, seed: 640 }),
      repo('reload/reload_rifle_1.wav', { t0: 1.2, t1: 1.42, db: -4, at: 0.05, pitch: 0.95 })] },
  rl_ak_magout: { group: 'reload', variants: 1, len: 0.45, target: -19,
    layers: () => [repo('reload/reload_rifle_1.wav', { t0: 0.95, t1: 1.12, db: 0, pitch: 0.88 }), ...clack({ at: 0.02, f0: 1900, decay: 0.03, db: -6, body: -6, bodyF: 400, seed: 645 })] },
  rl_ak_magin: { group: 'reload', variants: 1, len: 0.45, target: -17,
    layers: () => [repo('reload/reload_rifle_1.wav', { t0: 1.12, t1: 1.45, db: 0, pitch: 0.88 }), ...clack({ at: 0.11, f0: 1700, decay: 0.04, db: -4, body: -5, bodyF: 420, seed: 650 })] },
  rl_ak_charge: { group: 'reload', variants: 1, len: 0.5, target: -16,
    // Palanca del AK: atrás con el muelle y la suelta (golpe grande del portacerrojo)
    layers: () => [...clack({ at: 0.0, f0: 1500, decay: 0.03, db: -6, slide: -10, slideMs: 80, seed: 655 }), ...clack({ at: 0.17, f0: 1350, decay: 0.06, db: 0, body: -3, bodyF: 330, seed: 660 })] },
  rl_sniper_magout: { group: 'reload', variants: 1, len: 0.4, target: -20,
    layers: () => [repo('reload/reload_rifle_1.wav', { t0: 0.95, t1: 1.12, db: 0, pitch: 0.92 }), ...clack({ at: 0.02, f0: 2400, decay: 0.03, db: -8, seed: 665 })] },
  rl_sniper_magin: { group: 'reload', variants: 1, len: 0.45, target: -18,
    layers: () => [repo('reload/reload_rifle_1.wav', { t0: 1.12, t1: 1.45, db: 0, pitch: 0.92 }), ...clack({ at: 0.1, f0: 1900, decay: 0.04, db: -5, body: -6, bodyF: 480, seed: 670 })] },
  rl_lmg_open: { group: 'reload', variants: 1, len: 0.45, target: -18,
    layers: () => [...clack({ f0: 1400, decay: 0.05, db: 0, body: -4, bodyF: 300, seed: 675 }), { synth: 'metal', f0: 900, decay: 0.12, count: 5, sec: 0.5, seed: 676, db: -10 }] },
  rl_lmg_boxout: { group: 'reload', variants: 1, len: 0.5, target: -19,
    layers: () => [repo('reload/reload_smg_1.wav', { t0: 0.03, t1: 0.42, db: -2, pitch: 0.8 }),
      { synth: 'scatter', sec: 0.4, n: 18, start: 0.05, seed: 680, grain: { kind: 'metal', f: [1800, 3200], decay: [0.01, 0.03] }, shape: { rise: 0.05, tau: 0.15 }, db: -8 }] },
  rl_lmg_boxin: { group: 'reload', variants: 1, len: 0.6, target: -18,
    // Caja de cintas dentro y la cinta de eslabones que se acomoda (traqueteo)
    layers: () => [repo('reload/reload_smg_1.wav', { t0: 0.6, t1: 1.0, db: 0, pitch: 0.8 }),
      { synth: 'scatter', sec: 0.5, n: 24, start: 0.15, seed: 685, grain: { kind: 'metal', f: [1600, 3400], decay: [0.01, 0.04] }, shape: { rise: 0.05, tau: 0.2 }, db: -6 }] },
  rl_lmg_close: { group: 'reload', variants: 1, len: 0.45, target: -17.5,
    layers: () => [...clack({ f0: 1200, decay: 0.07, db: 0, body: -2, bodyF: 260, seed: 690 }), { synth: 'thump', f0: 200, f1: 120, sweep: 0.02, tau: 0.04, sec: 0.2, db: -6 }] },
  rl_lmg_charge: { group: 'reload', variants: 1, len: 0.55, target: -16,
    layers: () => [...clack({ f0: 1500, decay: 0.03, db: -5, slide: -9, slideMs: 110, seed: 695 }), ...clack({ at: 0.2, f0: 1250, decay: 0.06, db: 0, body: -3, bodyF: 300, seed: 700 })] },
  rl_hmg_charge: { group: 'reload', variants: 1, len: 0.9, target: -15,
    // M2: dos tirones de la manija de carga (la primera queda en el cerrojo, la segunda mete el cartucho)
    layers: () => [...clack({ f0: 1100, decay: 0.05, db: -4, slide: -8, slideMs: 140, body: -4, bodyF: 240, seed: 705 }),
      ...clack({ at: 0.22, f0: 1000, decay: 0.08, db: 0, body: -2, bodyF: 220, seed: 710 }),
      ...clack({ at: 0.48, f0: 1050, decay: 0.05, db: -4, slide: -8, slideMs: 140, seed: 715 }),
      ...clack({ at: 0.68, f0: 950, decay: 0.09, db: 0, body: -2, bodyF: 210, seed: 720 })] },
  rl_shell_insert: { group: 'reload', variants: 2, len: 0.3, target: -20,
    // Cartucho al tubo: empuje con roce y el retén que lo atrapa
    layers: (v, r) => [
      { synth: 'burst', sec: 0.12, seed: 725 + v, bp: [1400, 1], attack: 0.03, tau: 0.02, db: -8 },
      ...clack({ at: 0.06, f0: rr(r, 2200, 2600), decay: 0.025, db: 0, body: -3, bodyF: 950, seed: 730 + v * 5 })
    ] },
  rl_revolver_open: { group: 'reload', variants: 1, len: 0.35, target: -20, layers: () => clack({ f0: 2700, decay: 0.05, db: 0, body: -6, bodyF: 700, seed: 740 }) },
  rl_revolver_eject: { group: 'reload', variants: 1, len: 0.9, target: -19,
    // Varilla extractora y seis vainas que caen juntas
    layers: (v, r) => [
      ...clack({ f0: 2900, decay: 0.03, db: -4, seed: 745 }),
      ...[0, 1, 2, 3, 4, 5].map((k) => ({ synth: 'metal', f0: 5000 * rr(r, 0.9, 1.1), decay: 0.04, count: 5, sec: 0.25, seed: 750 + k, ratios: [1, 1.51, 2.32, 2.93, 3.79], db: -2 - k, at: 0.12 + k * rr(r, 0.025, 0.05) })),
      ...[0, 1, 2, 3].map((k) => ({ synth: 'metal', f0: 5200 * rr(r, 0.9, 1.1), decay: 0.035, count: 5, sec: 0.2, seed: 760 + k, ratios: [1, 1.51, 2.32, 2.93, 3.79], db: -9 - k, at: 0.36 + k * 0.06 }))
    ] },
  rl_revolver_load: { group: 'reload', variants: 1, len: 0.4, target: -20,
    layers: () => [
      { synth: 'scatter', sec: 0.12, n: 6, start: 0, seed: 770, grain: { kind: 'metal', f: [3500, 5000], decay: [0.01, 0.02] }, db: -6 },
      ...clack({ at: 0.12, f0: 2200, decay: 0.03, db: 0, seed: 775 })
    ] },
  rl_revolver_close: { group: 'reload', variants: 1, len: 0.45, target: -20,
    layers: () => [...clack({ f0: 2000, decay: 0.05, db: 0, body: -4, bodyF: 640, seed: 780 }),
      { synth: 'scatter', sec: 0.3, n: 5, start: 0.06, seed: 785, grain: { kind: 'click', f: [3500, 4500], q: 4, ms: [0.8, 1.2] }, shape: { rise: 0.01, tau: 0.1 }, db: -12 }] },
  rl_tube_unlock: { group: 'reload', variants: 1, len: 0.5, target: -21,
    layers: () => [...clack({ f0: 1300, decay: 0.05, db: 0, body: -3, bodyF: 260, seed: 790 }), { synth: 'burst', sec: 0.25, seed: 795, bp: [900, 0.8], attack: 0.05, tau: 0.05, db: -12, at: 0.05 }] },
  rl_tube_load: { group: 'reload', variants: 1, len: 0.7, target: -17,
    // Proyectil o tubo nuevo que entra: roce largo y golpe hueco
    layers: () => [{ synth: 'burst', sec: 0.35, seed: 800, bp: [700, 0.8], attack: 0.12, hold: 0.06, tau: 0.04, db: -8 },
      ...clack({ at: 0.22, f0: 900, decay: 0.08, db: 0, body: -1, bodyF: 190, seed: 805 }),
      { synth: 'modal', modes: [{ f: 160, decay: 0.08, amp: 1 }, { f: 470, decay: 0.05, amp: 0.5 }], sec: 0.4, seed: 806, db: -5, at: 0.22 }] },
  rl_tube_lock: { group: 'reload', variants: 1, len: 0.4, target: -19.5, layers: () => clack({ f0: 1500, decay: 0.06, db: 0, body: -3, bodyF: 300, seed: 810 }) },
  rl_mortar_round: { group: 'reload', variants: 1, len: 0.6, target: -19,
    // Granada de mortero: el cuerpo de acero que tintinea al sacarla de la caja
    layers: () => [{ synth: 'metal', f0: 1250, decay: 0.16, count: 6, sec: 0.6, seed: 815, db: 0 }, { synth: 'burst', sec: 0.2, seed: 816, bp: [1200, 0.8], attack: 0.03, tau: 0.04, db: -10 }] },

  // ==================== ARMAS BLANCAS ====================
  melee_swing: { group: 'melee', variants: 3, len: 0.5, target: -19,
    // Machete/cuchillo cortando el aire: el silbido grabado y el soplo grave del brazo
    layers: (v, r) => [
      repo(pick(v, ['melee/slice_1.wav', 'melee/slice_2.wav', 'melee/slice_1.wav']), { db: 0, trim: true, pitch: pick(v, [1, 1, 0.9]) }),
      { synth: 'sweep', noise: true, f0: rr(r, 500, 700), f1: rr(r, 1800, 2600), sec: 0.35, q: 1.4, attack: 0.12, tau: 0.06, db: -6 }
    ] },
  melee_hit: { group: 'melee', variants: 3, len: 0.4, target: -15,
    layers: (v, r) => [
      repo(pick(v, ['melee/hit_1.wav', 'melee/hit_2.wav', 'melee/hit_3.wav']), { t1: 0.35, db: 0, fadeOut: 0.1 }),
      { synth: 'burst', sec: 0.15, seed: 830 + v, bp: [rr(r, 2600, 3400), 2.2], attack: 0.001, tau: 0.02, db: -8 },
      { synth: 'burst', sec: 0.2, seed: 835 + v, bp: [700, 1], attack: 0.003, tau: 0.04, db: -7, at: 0.005 }
    ] },
  melee_hit_wood: { group: 'melee', variants: 2, len: 0.35, target: -19,
    layers: (v, r) => [...impact.wood(v + 1, r), { synth: 'burst', sec: 0.1, seed: 840 + v, bp: [3000, 2], attack: 0.001, tau: 0.015, db: -6 }] },
  melee_hit_metal: { group: 'melee', variants: 2, len: 1.1, target: -16,
    layers: (v, r) => [{ synth: 'metal', f0: rr(r, 850, 1100), decay: 0.32, count: 8, spread: 1.1, sec: 1.1, seed: 845 + v, db: 0 },
      { synth: 'click', f: 3800, q: 1, ms: 1.5, seed: 848 + v, db: -3 },
      { synth: 'sweep', noise: true, f0: 3800, f1: 2400, sec: 0.25, q: 3, attack: 0.01, tau: 0.08, db: -12, at: 0.01 }] },

  // ==================== VEHÍCULOS ====================
  // Bucles de motor sintetizados por pulsos de escape (no hay tomas libres en disco): V8 diésel del Hummer,
  // monocilíndrico 150 cc de la moto. Régimen de la toma en ENGINE_LOOPS (client/js/audio/sfxRegistry.js).
  veh_hummer_low: { group: 'vehicles', variants: 1, len: 2, target: -18, rate: 24000, loop: true,
    layers: engineLoop({ rpm: 900, cylinders: 8, cycles: 12, seed: 900, pulseMs: 2.6, knock: 0.6,  knockHz: 2900, intake: 0.04, valves: 0.012,
      unevenness: 0.22, res: [[68, 2.2, 0.35], [138, 3, 0.55], [290, 4, 0.7], [610, 3, 0.6], [1200, 2.5, 0.35]], lp: 2200, mechDb: -6 }) },
  veh_hummer_high: { group: 'vehicles', variants: 1, len: 2, target: -18, rate: 24000, loop: true,
    layers: engineLoop({ rpm: 2200, cylinders: 8, cycles: 30, seed: 910, pulseMs: 1.8, knock: 0.5, knockHz: 3100, intake: 0.08, valves: 0.01,
      unevenness: 0.16, res: [[85, 2, 0.4], [170, 3, 0.6], [340, 4, 0.7], [700, 3, 0.6], [1400, 2.5, 0.35]], lp: 3200, whistle: [3600, 0.012], mechDb: -8 }) },
  veh_moto_low: { group: 'vehicles', variants: 1, len: 2, target: -19, rate: 24000, loop: true,
    layers: engineLoop({ rpm: 1800, cylinders: 1, cycles: 26, seed: 920, pulseMs: 3.5, knock: 0, intake: 0.05, valves: 0.05, mechDb: -16,
      unevenness: 0, res: [[150, 2.5, 0.6], [420, 3.5, 0.7], [880, 3, 0.55], [1700, 2, 0.3]], lp: 3500 }) },
  veh_moto_high: { group: 'vehicles', variants: 1, len: 2, target: -19, rate: 24000, loop: true,
    layers: engineLoop({ rpm: 5200, cylinders: 1, cycles: 72, seed: 930, pulseMs: 2, knock: 0, intake: 0.1, valves: 0.04, mechDb: -16,
      unevenness: 0, res: [[190, 2.5, 0.5], [520, 3.5, 0.8], [1050, 3, 0.6], [2100, 2, 0.35]], lp: 5000, whistle: [1450, 0.01] }) },
  veh_heli_rotor: { group: 'vehicles', variants: 1, len: 2.2, target: -16, rate: 24000, loop: true,
    // AH-6: rotor principal de 6 palas a ~477 rpm (paso de pala ~48 Hz, el "brrrr" con el vaivén de cada vuelta),
    // golpe de cada pala (impulsivo), rotor de cola de 2 palas (~95 Hz) y el soplo del aire del rotor
    layers: () => [{ synth: 'rotor', rpm: 477, blades: 6, revs: 16, tailHz: 95, seed: 940, db: 0 }] },
  veh_heli_turbine: { group: 'vehicles', variants: 1, len: 1.5, target: -20, rate: 24000, loop: true,
    layers: () => [{ synth: 'turbine', sec: 1.5, whine: [6100, 3050, 9150], seed: 950, db: 0 }] },
  veh_skid: { group: 'vehicles', variants: 3, len: 1.1, target: -18,
    // Derrape en tierra y grava (los caminos del valle): crujido de piedras real y algo de chirrido de llanta
    layers: (v, r) => [
      repo(pick(v, ['player/slide_1.wav', 'player/slide_2.wav', 'player/slide_1.wav']), { db: 0, pitch: pick(v, [0.85, 0.8, 0.95]), trim: true }),
      { synth: 'burst', sec: 1, seed: 960 + v, pink: true, lp: 1800, attack: 0.05, hold: 0.3, tau: 0.25, db: -6 },
      { synth: 'sweep', f0: rr(r, 950, 1150), f1: rr(r, 820, 900), sec: 0.9, attack: 0.08, tau: 0.35, vibrato: [rr(r, 9, 16), 0.03], db: -16, harmonics: 3 }
    ] },
  veh_brake: { group: 'vehicles', variants: 2, len: 1, target: -19,
    // Frenos: chirrido de pastilla (tonal con vaivén) y arrastre de las llantas
    layers: (v, r) => [
      { synth: 'sweep', f0: rr(r, 2100, 2500), f1: rr(r, 1900, 2200), sec: 0.9, attack: 0.06, tau: 0.3, vibrato: [rr(r, 6, 11), 0.012], harmonics: 3, db: 0 },
      { synth: 'burst', sec: 0.9, seed: 970 + v, pink: true, lp: 1500, attack: 0.05, hold: 0.25, tau: 0.2, db: -2 },
      repo('player/slide_2.wav', { db: -8, pitch: 0.75, trim: true })
    ] },
  veh_crash: { group: 'vehicles', variants: 3, len: 1.9, target: -14,
    // Choque: golpe grave del chasis, chapa que se dobla (modos de placa), vidrios y piezas sueltas
    layers: (v, r) => [
      { synth: 'thump', f0: rr(r, 85, 110), f1: 38, sweep: 0.05, tau: 0.18, sec: 1, db: 0 },
      { synth: 'burst', sec: 0.6, seed: 980 + v, pink: true, lp: 2500, attack: 0.002, tau: 0.09, db: -3 },
      { synth: 'scatter', sec: 0.5, n: 14, start: 0, seed: 985 + v, grain: { kind: 'metal', f: [280, 1100], decay: [0.08, 0.25] }, shape: { rise: 0.01, tau: 0.12 }, fall: 1, db: -2 },
      repo('glass/glass_break_1.wav', { t0: pick(v, [0, 0.36, 0.8]), t1: pick(v, [0, 0.36, 0.8]) + 1, db: -9, at: 0.03, fadeOut: 0.3 }),
      repo(pick(v, ['explosives/grenade_bounce_4.wav', 'explosives/grenade_bounce_2.wav', 'explosives/grenade_bounce_3.wav']), { pitch: 0.55, db: -7, at: 0.12 }),
      ...debris(v + 9, { n: 25, sec: 1.6, start: 0.2, db: -14, chunks: 4, chunkDb: -12, metal: 8 })
    ] },

  // ==================== PASOS (rehechos de las tomas del banco anterior + chapa sintetizada) ====================
  step_grass: { group: 'steps', variants: 8, len: 0.5, target: -22,
    layers: (v) => [repo(`steps/step_grass_${v + 1}.wav`, { db: 0, trim: true, eq: [['lowshelf', 140, 0.7, 3], ['highshelf', 7000, 0.7, -2]] }),
      { synth: 'thump', f0: 95, f1: 60, sweep: 0.02, tau: 0.03, sec: 0.12, db: -14 }] },
  step_stone: { group: 'steps', variants: 7, len: 0.45, target: -22,
    layers: (v) => [repo(`steps/step_stone_${v + 1}.wav`, { db: 0, trim: true, eq: [['lowshelf', 150, 0.7, 2]] }),
      { synth: 'thump', f0: 120, f1: 75, sweep: 0.015, tau: 0.025, sec: 0.1, db: -15 }] },
  step_wood: { group: 'steps', variants: 7, len: 0.4, target: -25,
    layers: (v) => [repo(`steps/step_wood_${v + 1}.wav`, { db: 0, trim: true, eq: [['lowshelf', 120, 0.7, -3], ['peaking', 2500, 1, 3]] })] },
  step_sand: { group: 'steps', variants: 7, len: 0.5, target: -23,
    layers: (v) => [repo(`steps/step_sand_${v + 1}.wav`, { db: 0, trim: true, eq: [['highshelf', 3000, 0.7, 2]] })] },
  step_water: { group: 'steps', variants: 3, len: 0.45, target: -22,
    layers: (v) => [repo(`steps/step_water_${v + 1}.wav`, { db: 0, trim: true, eq: [['lowshelf', 200, 0.7, 3]] })] },
  step_metal: { group: 'steps', variants: 5, len: 0.6, target: -22,
    // Techo de zinc / chapa: la bota (pisada en piedra real) y la lámina que vibra y retumba
    layers: (v, r) => [repo(`steps/step_stone_${(v % 6) + 1}.wav`, { db: -2, trim: true, lp: 3000 }),
      { synth: 'metal', f0: rr(r, 280, 360), decay: 0.12, count: 8, spread: 1.6, sec: 0.6, seed: 1000 + v, db: -3 },
      { synth: 'scatter', sec: 0.25, n: 6, start: 0.02, seed: 1010 + v, grain: { kind: 'metal', f: [900, 1800], decay: [0.01, 0.03] }, shape: { rise: 0.01, tau: 0.08 }, db: -14 }] },

  // ==================== CURACIÓN ====================
  heal_cloth: { group: 'heal', variants: 4, len: 0.6, target: -22, layers: (v) => [repo(`cloth/cloth_${v + 1}.wav`, { db: 0, trim: true })] },
  heal_tape: { group: 'heal', variants: 2, len: 0.6, target: -22,
    // Cinta/esparadrapo que se despega: crepitar denso que acelera y su soplo
    layers: (v) => [
      { synth: 'scatter', sec: 0.5, n: 260, start: 0.0, seed: 1020 + v, grain: { kind: 'click', f: [1500, 6000], q: 2, ms: [0.3, 1.2] }, shape: { rise: 0.15, tau: 0.25 }, db: 0 },
      { synth: 'burst', sec: 0.5, seed: 1025 + v, bp: [2800, 0.7], attack: 0.1, hold: 0.15, tau: 0.08, db: -8 }
    ] },
  heal_zip: { group: 'heal', variants: 1, len: 0.7, target: -22,
    // Cremallera del botiquín: dientes que pasan cada vez más rápido
    layers: () => [{ synth: 'teeth', sec: 0.55, rate0: 35, rate1: 75, f: 2600, seed: 1030, db: 0 },
      { synth: 'burst', sec: 0.6, seed: 1035, bp: [1800, 0.8], attack: 0.08, hold: 0.3, tau: 0.06, db: -12 }] },
  heal_inject: { group: 'heal', variants: 1, len: 0.6, target: -20,
    // Autoinyector: muelle que dispara la aguja y el siseo
    layers: () => [...clack({ f0: 2800, decay: 0.03, db: 0, body: -4, bodyF: 1100, seed: 1040 }),
      { synth: 'burst', sec: 0.45, seed: 1045, hp: 4000, attack: 0.01, tau: 0.12, db: -14, at: 0.03 }] },

  // ==================== INTERFAZ ====================
  ui_hit: { group: 'ui', variants: 2, len: 0.12, target: -22,
    // Marca de impacto: un "tac" corto y seco que se oye sobre el tiroteo sin sonar a juguete
    layers: (v) => [{ synth: 'click', f: pick(v, [4200, 4600]), q: 1.2, ms: 2, seed: 1050 + v, db: 0 },
      { synth: 'modal', modes: [{ f: pick(v, [2550, 2700]), decay: 0.018, amp: 1 }, { f: 5150, decay: 0.01, amp: 0.5 }], sec: 0.1, seed: 1055 + v, db: -3 },
      { synth: 'thump', f0: 900, f1: 600, sweep: 0.005, tau: 0.008, sec: 0.04, db: -9 }] },
  ui_headshot: { group: 'ui', variants: 1, len: 0.3, target: -15,
    layers: () => [{ synth: 'click', f: 4800, q: 1.2, ms: 2, seed: 1060, db: 0 },
      { synth: 'modal', modes: [{ f: 3300, decay: 0.08, amp: 1 }, { f: 6600, decay: 0.04, amp: 0.4 }, { f: 4950, decay: 0.05, amp: 0.3 }], sec: 0.3, seed: 1065, db: -3 },
      { synth: 'burst', sec: 0.08, seed: 1068, bp: [1300, 1.2], attack: 0.001, tau: 0.02, db: -8 }] }
};

/**
 * Nombres del banco anterior que pasan a sonar con las muestras nuevas (manifest.aliases) y archivos viejos que salen
 * del juego (siguen en git en SOURCE_COMMIT, de donde los lee esta tabla).
 */
export const SFX_ALIASES = {
  explosion: 'exp_grenade',
  explosion_far: 'exp_far',
  blast_small: 'launch_mortar',
  rocket_launch: 'launch_rocket',
  grenade_pin: 'pin_pull',
  cloth: 'heal_cloth'
};
export const RETIRED_SAMPLES = ['reload_pistol', 'reload_rifle', 'reload_smg', 'reload_shotgun', ...Object.keys(SFX_ALIASES)];
