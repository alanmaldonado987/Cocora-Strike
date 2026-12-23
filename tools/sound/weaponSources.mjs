// tools/sound/weaponSources.mjs
// Tabla de fuentes y recetas de los disparos de cada arma (la lee tools/build_weapon_sounds.mjs).
//
// Cada arma lista sus tomas por perspectiva:
//   near  -> toma cercana (otros jugadores cerca, mono 3D)        own -> primera persona (si falta, se deriva de near)
//   far   -> toma a media distancia (otros jugadores lejos)        tail -> "donantes" de cola natural (reverb del lugar)
// Una toma es { lib, file, channel?, pitch?, gainDb? }:
//   lib     biblioteca (carpeta raíz, ver LIBRARIES; las grabaciones originales quedan FUERA de git)
//   file    ruta dentro de la biblioteca; puede traer varios disparos (se detectan por su ataque)
//   channel 'best' (por defecto: el mejor canal de cada disparo; los pares espaciados NUNCA se promedian) o 0/1
//   pitch   factor de tono (<1 más grave y largo), con el remuestreador antialias
//   eq      biquads propios de esa grabación ([tipo, Hz, Q, dB]) antes de la receta del arma
// FASE 2: las tomas de Sonniss GDC 2016 entran añadiendo la biblioteca 'sonniss' y cambiando near/own/far/tail de cada
// arma (p. ej. own: [{ lib: 'sonniss', file: '.../HK416 on gun.wav' }]). El resto de la receta (EQ, cola, sonoridad)
// sigue valiendo; si la grabación ya trae cuerpo y cola, bajar eq/punch/tail.

import os from 'node:os';
import path from 'node:path';

/**
 * Carpetas raíz de cada biblioteca, fuera de git. Por defecto bajo la carpeta Descargas del usuario
 * (~/Downloads/armas-cc0-analisis/... y ~/Downloads/sonidos-sonniss-gdc2016); en otra máquina, con las variables de
 * entorno FFSL_DIR, LEGACY_SOUNDS_DIR y SONNISS_DIR.
 */
const DOWNLOADS = process.env.SOUND_SOURCES_DIR || path.join(os.homedir(), 'Downloads');
export const LIBRARIES = {
  // The Free Firearm Sound Library, "Prepared SFX Library" (CC0, 96 kHz / 24 bits, pares estéreo espaciados)
  ffsl: process.env.FFSL_DIR || path.join(DOWNLOADS, 'armas-cc0-analisis', 'sonidos', 'x', 'Prepared SFX Library'),
  // Tomas heredadas del banco anterior que no vienen de la FFSL ("Light Machine Gun" de KuraiWolf, CC-BY 4.0, ya
  // recortada a 32 kHz)
  legado: process.env.LEGACY_SOUNDS_DIR || path.join(DOWNLOADS, 'armas-cc0-analisis', 'sonidos', 'legado'),
  // Fase 2: Sonniss GDC 2016 (sin redistribuir los originales: solo los recortes procesados entran al repo)
  sonniss: process.env.SONNISS_DIR || path.join(DOWNLOADS, 'sonidos-sonniss-gdc2016'),
  // Sonniss GDC 2019 (licencia propia de Sonniss: uso libre en juegos, sin atribución; los originales no entran al
  // repo). Solo lo que se usa, bajado del espejo público ftpmirror.your.org/pub/misc/sonniss2019 por rangos
  sonniss19: process.env.SONNISS19_DIR || path.join(DOWNLOADS, 'sonidos-sonniss-gdc', '2019'),
  // "Snake's Authentic Gun Sounds" 1 y 2 (F8 Studios, itch.io): grabaciones de estudio de armas reales; uso comercial
  // sin atribución obligatoria. Los zip descomprimidos en ~/Downloads/sonidos-snake
  snake: process.env.SNAKE_SOUNDS_DIR || path.join(DOWNLOADS, 'sonidos-snake')
};

export const libPath = (lib, file) => path.join(LIBRARIES[lib], file);

/**
 * Sonoridad objetivo de la toma cercana (LUFS momentáneo máximo de BS.1770, ventana de 400 ms) con el pico a -1 dBTP:
 * las grandes más fuertes. Un disparo real tiene 17-24 dB entre pico y sonoridad; no se aplasta para llegar más alto.
 */
export const LOUDNESS_TIER = {
  handgun: -27, // pistola, subfusil
  magnum: -25.5,
  rifle: -25,
  heavy: -23.5 // francotirador .338, escopeta, M2 .50
};

/** Desfases de cada perspectiva respecto a la cercana (dB). */
// Medidos a la salida del motor (compare_weapon_sounds.mjs): lejos y silenciado lejano al nivel de la toma cercana en el
// punto de cambio (60 m / 30 m), sin salto; el propio (mono, sin paneo) suena además +3 dB por la ley de paneo.
// Silenciado +5 dB (antes -11 y -11.5): se perdía frente a pasos y ambiente.
export const PERSPECTIVE_OFFSET_DB = { own: 1.5, far: 1, sup: -6, supFar: -6.5 };

/** Pico verdadero máximo de cualquier archivo (dBTP) y reducción máxima del limitador suave (sin "ladrillo"). */
export const TRUE_PEAK_CEILING = -1;
export const MAX_LIMIT_DB = 7;

const ffsl = (file, extra = {}) => ({ lib: 'ffsl', file, ...extra });
// Snake: la toma completa (con la reverberación natural del lugar) de cada calibre
const SNAKE1 = "Snake's Authentic Gun Sounds And More/Snake's Authentic Gun Sounds/Full Sound";
const SNAKE2 = "Snake's SECOND Authentic Gun Sounds/Snake's SECOND Authentic Gun Sounds/Full Sounds";
// Las tomas que no son "Single" traen 2 a 10 tiros: `last` hace que se use solo el último (ver extractShots)
const snake = (file, extra = {}) => ({ lib: 'snake', file, ...(/ Single/.test(file) ? {} : { last: true }), ...extra });
const snakeCal = {
  '9mm': (k, x) => snake(`${SNAKE2}/9mm/WAV/9mm ${k}.wav`, x),
  '308': (k, x) => snake(`${SNAKE2}/.308 (7.62x51)/WAV/308 ${k}.wav`, x),
  '20ga': (k, x) => snake(`${SNAKE2}/20 Gauge/WAV/20 Gauge ${k}.wav`, x),
  '556': (k, x) => snake(`${SNAKE1}/5.56/WAV/556 ${k} WAV.wav`, x),
  '762x39': (k, x) => snake(`${SNAKE1}/7.62x39/WAV/762x39 ${k} WAV.wav`, x),
  '762x54r': (k, x) => snake(`${SNAKE1}/7.62x54R/WAV/762x54r ${k} WAV.wav`, x)
};
/** Toma "Isolated" del 9 mm (sin la reverberación del sitio): base del disparo con silenciador. */
const snake9Iso = (k, x) => snake(`Snake's SECOND Authentic Gun Sounds/Snake's SECOND Authentic Gun Sounds/Isolated/9mm/WAV/9mm ${k} Isolated.wav`, x);
/** Grabaciones de mecanismo de Snake para el disparo con silenciador (ver supMech). */
const SNAKE_MECH = {
  pistolSlide: { lib: 'snake', file: "Snake's SECOND Authentic Gun Sounds/Snake's SECOND Authentic Gun Sounds/& More/Pistol/WAV/9mm Pistol Slide Release.wav" },
  boltRelease: { lib: 'snake', file: "Snake's Authentic Gun Sounds And More/Snake's Authentic Gun Sounds/Reloads, Cycling & More/WAV/AR Bolt Release WAV.wav" }
};
/** Tomas de un calibre: el disparo suelto, el doble y la ráfaga (de las dos últimas solo cuenta el último tiro). */
const snakeTakes = (cal, extra) => ['Single', 'Double Tap', 'Burst'].map((k) => snakeCal[cal](k, extra));

/**
 * Equilibrio espectral buscado por tipo de arma: parte de la energía en las bandas de análisis (ANALYSIS_BANDS de
 * dsp.mjs: <150 grave, 150-500 cuerpo, 500-2000 medios, 2-6 kHz chasquido, >6 kHz aire). La receta corrige cada toma
 * hacia él con EQ suave en las dos direcciones (como mucho BALANCE_MAX_DB por banda): donde la grabación no tiene nada,
 * no se inventa. Cada tipo suena distinto: pistolas secas y chasqueantes, fusiles con más chasquido supersónico,
 * pesadas (AWM, escopeta, .50) con mucho grave y cuerpo.
 */
export const SPECTRAL_TARGET = {
  handgun: [0.05, 0.22, 0.4, 0.27, 0.06],
  magnum: [0.1, 0.3, 0.38, 0.18, 0.04],
  rifle: [0.08, 0.24, 0.36, 0.27, 0.05],
  heavy: [0.2, 0.33, 0.31, 0.13, 0.03],
  far: [0.14, 0.32, 0.41, 0.1, 0.03],
  tail: [0.16, 0.36, 0.38, 0.08, 0.02] // cola donante
};
/** Corrección máxima por banda (dB): grave, cuerpo, medios, chasquido, aire. */
export const BALANCE_MAX_DB = [4.5, 4.5, 5, 4.5, 4];

/**
 * Recetas. tier: sonoridad y equilibrio espectral. eq: biquads extra [tipo, Hz, Q, dB] tras el equilibrio. punch: capa
 * grave sintética { hz0, hz1, ms, share } (share = parte mínima de la energía por debajo de 150 Hz en los primeros
 * 300 ms; la biblioteca trae 1-5 %). tail: { donors, db, fadeIn } cola natural: la reverberación de las tomas lejanas
 * (sin su sonido directo) más un retumbo grave sintético (rumble = su parte de la energía de la cola) que se apaga en rt60 s, con nivel RMS entre 150 y 350 ms de
 * db sobre el pico de la toma. len / farLen: duración (s)
 * con fundido final de fade s. counts: variantes por perspectiva. supersonic: el silenciador no quita el chasquido de
 * la bala (fusiles, ametralladoras, .338). action: mecanismo que se oye con silenciador ('slide' corredera de pistola,
 * 'bolt' cerrojo de arma automática, 'none' cerrojo manual). supLowpass: corte del cuerpo con silenciador (Hz).
 */
export const WEAPON_SOUNDS = {
  pistol: {
    label: 'Makarov PM (cerca: 9 mm de Snake; lejos: Walther PPQ de la FFSL)',
    tier: 'handgun',
    // Cerca y propia: 9 mm de Snake (con su reverberación natural); lejos: la FFSL ya construida (keep)
    // Ritmo de pistola: el tiro suelto, el doble y la ráfaga lenta (el último tiro de cada una). La ráfaga rápida y el
    // "spray" quedan para el subfusil, así las dos armas no comparten toma.
    near: [snakeCal['9mm']('Single'), snakeCal['9mm']('Double Tap'), snakeCal['9mm']('Slow Burst')],
    far: [ffsl('Walther PPQ/X_31P.wav')],
    keep: ['far'],
    tail: { donors: [snakeCal['9mm']('Single')], db: -36, fadeIn: 0.17, rt60: 0.8, rumble: 0.12 },
    punch: { hz0: 140, hz1: 70, ms: 45, share: 0.02 },
    len: 1.15, fade: 0.25, farLen: 1.4,
    counts: { near: 3, own: 2, far: 1, sup: 2, supFar: 1 },
    supersonic: false, action: 'slide', supLowpass: 5200,
    // Silenciador (22 de diciembre de 2026: timbre nuevo): toma sin reverberación subida de tono (más seca y chica, el
    // "pfft" de un 9 mm silenciado), corte más alto y estante más suave (antes 3 kHz y -9 dB: se perdía en la mezcla) y
    // la corredera real más presente
    supNear: [snake9Iso('Single', { pitch: 1.22 }), snake9Iso('Double Tap', { pitch: 1.18 })],
    supShelf: { hz: 1800, db: -5 },
    supMech: [{ ...SNAKE_MECH.pistolSlide, len: 0.12, at: 0.012, db: -2.5 }, { ...SNAKE_MECH.pistolSlide, len: 0.12, pitch: 1.06, at: 0.01, db: -3.5 }],
    supTailDb: 4, supLen: 0.65
  },
  revolver: {
    label: 'Revólver .357 (toma: S&W 642 .38, más grave)',
    tier: 'magnum',
    near: [ffsl('Smith & Wesson 642/V_27P.wav', { pitch: 0.94 })], // .357 de cañón largo: más grave que el .38 corto
    far: [ffsl('Smith & Wesson 642/V_22P.wav', { pitch: 0.94 })],
    tail: { donors: [ffsl('Smith & Wesson 642/V_22P.wav')], db: -31, fadeIn: 0.17, rt60: 1, rumble: 0.2 },
    punch: { hz0: 120, hz1: 55, ms: 70, share: 0.06 },
    len: 1.3, fade: 0.28, farLen: 1.6,
    counts: { near: 2, own: 2, far: 1, sup: 0, supFar: 0 },
    supersonic: false, action: 'none'
  },
  shotgun: {
    label: 'Escopeta 870 (cerca: calibre 20 de Snake, más grave; lejos: Benelli Nova de la FFSL)',
    tier: 'heavy',
    // Calibre 20 de Snake, más grave para sonar a 12
    near: snakeTakes('20ga', { pitch: 0.92 }),
    far: [ffsl('Nova/O_17P.wav')],
    keep: ['far'],
    tail: { donors: [snakeCal['20ga']('Single', { pitch: 0.92 })], db: -32, fadeIn: 0.18, rt60: 1.3, rumble: 0.35 },
    punch: { hz0: 110, hz1: 48, ms: 90, share: 0.12 },
    len: 1.7, fade: 0.3, farLen: 2.0,
    counts: { near: 2, own: 2, far: 1, sup: 0, supFar: 0 },
    supersonic: false, action: 'none'
  },
  smg: {
    label: 'HK MP5 (cerca: 9 mm automático de Snake, más seco y agudo; lejos: Carl Gustav M45 de la FFSL)',
    tier: 'handgun',
    // 9 mm en automático ("Spray" y "Burst"; de cada archivo, el último tiro, el único con la cola libre). Antes cada
    // disparo sonaba como una ráfaga entera porque no se separaban los tiros. Algo más agudo y con más "chasquido"
    // (peaking 2,6 kHz) y menos cuerpo grave que la pistola: el MP5 suena seco y metálico.
    near: [
      snakeCal['9mm']('Spray', { pitch: 1.06, eq: [['peaking', 2600, 1, 2.5], ['lowshelf', 160, 0.7, -2]] }),
      snakeCal['9mm']('Burst', { pitch: 1.06, eq: [['peaking', 2600, 1, 2.5], ['lowshelf', 160, 0.7, -2]] }),
      snake9Iso('Spray', { pitch: 1.08, eq: [['peaking', 2600, 1, 2], ['lowshelf', 160, 0.7, -1]] })
    ],
    far: [ffsl('Carl Gustav M45/G_20P.wav')],
    keep: ['far'],
    tail: { donors: [snakeCal['9mm']('Spray')], db: -38, fadeIn: 0.14, rt60: 0.7, rumble: 0.1 },
    punch: { hz0: 140, hz1: 70, ms: 30, share: 0.015 },
    len: 0.8, fade: 0.2, farLen: 1.4,
    counts: { near: 3, own: 3, far: 2, sup: 3, supFar: 1 },
    supersonic: false, action: 'bolt', supLowpass: 4800,
    // Silenciador (22 de diciembre de 2026: timbre nuevo): toma sin reverberación subida de tono, corte más alto y estante
    // más suave (antes 2,8 kHz y -10 dB) y el cerrojo real golpeando más fuerte (lo que más se oye de un MP5SD)
    supNear: [snake9Iso('Spray', { pitch: 1.26 }), snake9Iso('Burst', { pitch: 1.24 }), snake9Iso('Slow Burst', { pitch: 1.28 })],
    supShelf: { hz: 1600, db: -5 },
    supMech: [{ ...SNAKE_MECH.boltRelease, len: 0.12, pitch: 1.15, at: 0.014, db: -4 }, { ...SNAKE_MECH.boltRelease, len: 0.12, pitch: 1.22, at: 0.012, db: -5 }],
    supTailDb: 6, supLen: 0.5
  },
  assault_rifle: {
    label: 'M4A1 (cerca: 5.56 de Snake; lejos: AR-15 de la FFSL)',
    tier: 'rifle',
    near: snakeTakes('556'),
    far: [ffsl('AR-15/D_24P.wav')],
    keep: ['far'], // sin silenciador (shared/suppressor.js): sin tomas _sup
    tail: { donors: [snakeCal['556']('Single')], db: -34, fadeIn: 0.17, rt60: 1.1, rumble: 0.18 },
    punch: { hz0: 120, hz1: 60, ms: 55, share: 0.04 },
    len: 1.5, fade: 0.28, farLen: 1.8,
    counts: { near: 3, own: 2, far: 2, sup: 0, supFar: 0 },
    supersonic: true, action: 'bolt'
  },
  rifle: {
    label: 'AK-47 (cerca: 7.62x39 de Snake; lejos: AK-47 de la FFSL)',
    tier: 'rifle',
    near: snakeTakes('762x39'),
    far: [ffsl('AK-47/C_31P.wav')],
    keep: ['far'], // sin silenciador (shared/suppressor.js): sin tomas _sup
    tail: { donors: [snakeCal['762x39']('Single')], db: -33, fadeIn: 0.17, rt60: 1.1, rumble: 0.2 },
    punch: { hz0: 115, hz1: 55, ms: 60, share: 0.05 },
    len: 1.5, fade: 0.28, farLen: 1.8,
    counts: { near: 3, own: 2, far: 2, sup: 0, supFar: 0 },
    supersonic: true, action: 'bolt'
  },
  sniper: {
    label: 'AWM .338 (cerca: 7.62x54R y .308 de Snake, más graves; lejos: Tikka T3 y Mosin Nagant de la FFSL)',
    tier: 'heavy',
    // 7.62x54R y .308 de Snake, más graves para el .338
    near: [snakeCal['762x54r']('Single', { pitch: 0.94 }), snakeCal['308']('Single', { pitch: 0.92 }), snakeCal['762x54r']('Double Tap', { pitch: 0.94 })],
    far: [ffsl('Tikka/W_24P.wav'), ffsl('Mosin Nagant/M_26P.wav')],
    keep: ['far'], // sin silenciador (shared/suppressor.js): sin tomas _sup
    tail: { donors: [snakeCal['762x54r']('Single', { pitch: 0.94 }), snakeCal['308']('Single', { pitch: 0.92 })], db: -31, fadeIn: 0.19, rt60: 1.6, rumble: 0.35 },
    punch: { hz0: 100, hz1: 45, ms: 110, share: 0.14 },
    len: 2.0, fade: 0.3, farLen: 2.2,
    counts: { near: 2, own: 2, far: 1, sup: 0, supFar: 0 },
    supersonic: true, action: 'none'
  },
  lmg_m60: {
    label: 'M60 (cerca: .308 de Snake en ráfaga; lejos: AR-15 de la FFSL, más grave)',
    tier: 'rifle',
    // .308 (7.62x51, el calibre de la M60) de Snake en ráfaga
    near: [snakeCal['308']('Burst'), snakeCal['308']('Slow Burst'), snakeCal['308']('Double Tap')],
    far: [ffsl('AR-15/D_24P.wav', { pitch: 0.96 })],
    keep: ['far'],
    tail: { donors: [snakeCal['308']('Single')], db: -32, fadeIn: 0.17, rt60: 1.1, rumble: 0.2 },
    punch: { hz0: 115, hz1: 55, ms: 60, share: 0.05 },
    len: 1.5, fade: 0.28, farLen: 1.8,
    counts: { near: 3, own: 2, far: 2, sup: 0, supFar: 0 },
    supersonic: true, action: 'bolt'
  },
  hmg_m2: {
    label: 'M2 .50 (cerca: .308 y 7.62x54R de Snake, mucho más graves; lejos: Mosin Nagant de la FFSL)',
    tier: 'heavy',
    // .50: .308 y 7.62x54R de Snake mucho más graves
    near: [snakeCal['308']('Single', { pitch: 0.8 }), snakeCal['762x54r']('Single', { pitch: 0.8 }), snakeCal['308']('Double Tap', { pitch: 0.8 })],
    far: [ffsl('Mosin Nagant/M_26P.wav', { pitch: 0.85 })],
    keep: ['far'],
    tail: { donors: [snakeCal['308']('Single', { pitch: 0.8 })], db: -30, fadeIn: 0.2, rt60: 1.5, rumble: 0.4 },
    punch: { hz0: 90, hz1: 40, ms: 130, share: 0.18 },
    len: 1.9, fade: 0.3, farLen: 2.1,
    counts: { near: 3, own: 2, far: 1, sup: 0, supFar: 0 },
    supersonic: true, action: 'bolt'
  }
};

/** Nombre lógico de cada perspectiva en el manifiesto y prefijo de archivo. */
export const PERSPECTIVES = [
  ['near', ''],
  ['own', '_own'],
  ['far', '_far'],
  ['sup', '_sup'],
  ['supFar', '_sup_far']
];
