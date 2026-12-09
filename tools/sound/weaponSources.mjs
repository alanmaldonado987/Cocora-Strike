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
  sonniss: process.env.SONNISS_DIR || path.join(DOWNLOADS, 'sonidos-sonniss-gdc2016')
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
export const PERSPECTIVE_OFFSET_DB = { own: 1.5, far: 1, sup: -11, supFar: -11.5 };

/** Pico verdadero máximo de cualquier archivo (dBTP) y reducción máxima del limitador suave (sin "ladrillo"). */
export const TRUE_PEAK_CEILING = -1;
export const MAX_LIMIT_DB = 7;

const ffsl = (file, extra = {}) => ({ lib: 'ffsl', file, ...extra });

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
    label: 'Makarov PM (toma: Walther PPQ 9 mm)',
    tier: 'handgun',
    near: [ffsl('Walther PPQ/X_39P.wav')],
    far: [ffsl('Walther PPQ/X_31P.wav')],
    tail: { donors: [ffsl('Walther PPQ/X_31P.wav')], db: -33, fadeIn: 0.17, rt60: 0.8, rumble: 0.12 },
    punch: { hz0: 140, hz1: 70, ms: 45, share: 0.02 },
    len: 1.15, fade: 0.25, farLen: 1.4,
    counts: { near: 2, own: 2, far: 1, sup: 1, supFar: 1 },
    supersonic: false, action: 'slide', supLowpass: 1700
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
    label: 'Escopeta 870 (toma: Benelli Nova 12G)',
    tier: 'heavy',
    near: [ffsl('Nova/O_21P.wav')],
    far: [ffsl('Nova/O_17P.wav')],
    tail: { donors: [ffsl('Nova/O_17P.wav')], db: -29, fadeIn: 0.18, rt60: 1.3, rumble: 0.35 },
    punch: { hz0: 110, hz1: 48, ms: 90, share: 0.12 },
    len: 1.7, fade: 0.3, farLen: 2.0,
    counts: { near: 2, own: 2, far: 1, sup: 0, supFar: 0 },
    supersonic: false, action: 'none'
  },
  smg: {
    label: 'HK MP5 (toma: Carl Gustav M45 9 mm)',
    tier: 'handgun',
    near: [ffsl('Carl Gustav M45/G_31P.wav')],
    far: [ffsl('Carl Gustav M45/G_20P.wav')],
    tail: { donors: [ffsl('Carl Gustav M45/G_20P.wav')], db: -34, fadeIn: 0.16, rt60: 0.8, rumble: 0.12 },
    punch: { hz0: 130, hz1: 65, ms: 40, share: 0.02 },
    len: 1.0, fade: 0.22, farLen: 1.4,
    counts: { near: 3, own: 2, far: 2, sup: 2, supFar: 1 },
    supersonic: false, action: 'bolt', supLowpass: 1600
  },
  assault_rifle: {
    label: 'M4A1 (toma: AR-15 5.56)',
    tier: 'rifle',
    near: [ffsl('AR-15/D_32P.wav')],
    far: [ffsl('AR-15/D_24P.wav')],
    tail: { donors: [ffsl('AR-15/D_24P.wav')], db: -32, fadeIn: 0.17, rt60: 1.1, rumble: 0.18 },
    punch: { hz0: 120, hz1: 60, ms: 55, share: 0.04 },
    len: 1.5, fade: 0.28, farLen: 1.8,
    counts: { near: 3, own: 2, far: 2, sup: 2, supFar: 1 },
    supersonic: true, action: 'bolt', supLowpass: 2000
  },
  rifle: {
    label: 'AK-47 (toma: AK-47 7.62x39)',
    tier: 'rifle',
    near: [ffsl('AK-47/C_28P.wav')],
    far: [ffsl('AK-47/C_31P.wav')],
    tail: { donors: [ffsl('AK-47/C_31P.wav')], db: -31, fadeIn: 0.17, rt60: 1.1, rumble: 0.2 },
    punch: { hz0: 115, hz1: 55, ms: 60, share: 0.05 },
    len: 1.5, fade: 0.28, farLen: 1.8,
    counts: { near: 3, own: 2, far: 2, sup: 2, supFar: 1 },
    supersonic: true, action: 'bolt', supLowpass: 1900
  },
  sniper: {
    label: 'AWM .338 (tomas: Tikka T3 .30-06 y Mosin Nagant 7.62x54R)',
    tier: 'heavy',
    near: [ffsl('Tikka/W_29P.wav'), ffsl('Mosin Nagant/M_21P.wav', { pitch: 0.94 })],
    far: [ffsl('Tikka/W_24P.wav'), ffsl('Mosin Nagant/M_26P.wav')],
    tail: { donors: [ffsl('Tikka/W_24P.wav'), ffsl('Mosin Nagant/M_26P.wav')], db: -28, fadeIn: 0.19, rt60: 1.6, rumble: 0.35 },
    punch: { hz0: 100, hz1: 45, ms: 110, share: 0.14 },
    len: 2.0, fade: 0.3, farLen: 2.2,
    counts: { near: 2, own: 2, far: 1, sup: 1, supFar: 1 },
    supersonic: true, action: 'none', supLowpass: 2100
  },
  lmg_m60: {
    label: 'M249 (tomas: "Light Machine Gun" de KuraiWolf y AR-15 5.56 algo más grave)',
    tier: 'rifle',
    near: [{ lib: 'legado', file: 'kuraiwolf_light_machine_gun.wav', channel: 0, eq: [['lowshelf', 110, 0.7, -4]] }, ffsl('AR-15/D_32P.wav', { pitch: 0.96 })],
    far: [ffsl('AR-15/D_24P.wav', { pitch: 0.96 })],
    tail: { donors: [ffsl('AK-47/C_31P.wav'), ffsl('AR-15/D_24P.wav')], db: -30, fadeIn: 0.17, rt60: 1.1, rumble: 0.2 },
    punch: { hz0: 115, hz1: 55, ms: 60, share: 0.05 },
    len: 1.5, fade: 0.28, farLen: 1.8,
    counts: { near: 3, own: 2, far: 2, sup: 0, supFar: 0 },
    supersonic: true, action: 'bolt'
  },
  hmg_m2: {
    label: 'M2 .50 (tomas: Mosin Nagant 7.62x54R y "Light Machine Gun" de KuraiWolf, ambas más graves)',
    tier: 'heavy',
    near: [ffsl('Mosin Nagant/M_21P.wav', { pitch: 0.82 }), { lib: 'legado', file: 'kuraiwolf_light_machine_gun.wav', channel: 0, pitch: 0.8, eq: [['lowshelf', 90, 0.7, -2]] }],
    far: [ffsl('Mosin Nagant/M_26P.wav', { pitch: 0.85 })],
    tail: { donors: [ffsl('Mosin Nagant/M_26P.wav', { pitch: 0.85 })], db: -27, fadeIn: 0.2, rt60: 1.5, rumble: 0.4 },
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
