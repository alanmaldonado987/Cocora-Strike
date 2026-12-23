// client/js/audio/weaponFoley.js
// Realismo del sonido de las armas sobre las muestras grabadas (lógica pura, sin Web Audio; probada en
// test/weaponFoley.test.js). Lo agenda el SoundEngine (audio.js y sfxEngine.js):
// - el disparo ajeno llega tarde según la distancia (velocidad del sonido): primero se ve el fogonazo y después se oye
// - el disparo propio lleva dos capas que la toma sola no tiene: el golpe grave en el pecho y el ciclo del mecanismo
//   (cerrojo o corredera que va y vuelve), distintos en cada familia de arma
// - al aire libre, el valle devuelve un eco apagado del disparo propio; en un interior no (allí suena la sala larga)
// - la recarga lleva manos y ropa entre las piezas, y en la recarga en vacío el cargador cae al suelo y suena según lo
//   que se pisa
// - el arma blanca varía el silbido de cada tajo y el golpe en carne suma un golpe sordo

/** Velocidad del sonido (m/s). */
export const SPEED_OF_SOUND_MPS = 343;
/** Hasta aquí (m) el retraso no se nota y no se aplica. */
export const SHOT_DELAY_MIN_M = 8;
/** Tope del retraso (s): más lejos el disparo ya casi no se oye. */
export const SHOT_DELAY_MAX_S = 1.2;

/** Cuánto tarda en llegar el sonido de un disparo a `distance` metros (s). */
export function shotArrivalDelay(distance) {
  const d = +distance || 0;
  if (!(d > SHOT_DELAY_MIN_M)) return 0;
  return Math.min(SHOT_DELAY_MAX_S, d / SPEED_OF_SOUND_MPS);
}

// ==================== CAPAS DEL DISPARO PROPIO ====================

/**
 * Capas sintetizadas del disparo propio, por familia:
 *   punch: golpe grave (Hz de inicio y final, duración s, volumen) — la presión en el pecho que el micrófono no recoge
 *   mech: ciclo del mecanismo (Hz del clic metálico, retraso s, volumen; `back` = el regreso, un segundo clic)
 * Las de cerrojo manual o bombeo ya tienen su muestra grabada (sfxRegistry.mechanismAfterShot): solo llevan golpe.
 */
const FAMILY = Object.freeze({
  handgun: { punch: [110, 48, 0.07, 0.22], mech: { hz: 3400, delay: 0.012, vol: 0.06, back: 0.035 } },
  magnum: { punch: [90, 40, 0.1, 0.32], mech: null },
  smg: { punch: [120, 52, 0.06, 0.18], mech: { hz: 2900, delay: 0.01, vol: 0.05, back: 0.03 } },
  rifle: { punch: [95, 42, 0.08, 0.26], mech: { hz: 2500, delay: 0.014, vol: 0.06, back: 0.04 } },
  heavy: { punch: [70, 34, 0.13, 0.36], mech: { hz: 1900, delay: 0.018, vol: 0.06, back: 0.05 } },
  manual: { punch: [75, 34, 0.14, 0.38], mech: null }
});
const WEAPON_FAMILY = Object.freeze({
  pistol: 'handgun',
  revolver: 'magnum',
  smg: 'smg',
  assault_rifle: 'rifle',
  rifle: 'rifle',
  lmg_m60: 'heavy',
  hmg_m2: 'heavy',
  shotgun: 'manual',
  sniper: 'manual',
  sawed_off: 'manual',
  burst_pistol: 'handgun',
  rapid_pistol: 'handgun',
  burst_rifle: 'rifle',
  battle_rifle: 'rifle',
  drum_shotgun: 'heavy',
  heavy_sniper: 'manual'
});

/**
 * Capas del disparo propio de un arma (null = ninguna: puños, lanzadores, explosivos).
 * Con silenciador el golpe grave baja a la mitad. El mecanismo no se refuerza: la muestra _sup ya trae la corredera o
 * el cerrojo grabados (supMech en tools/sound/weaponSources.mjs).
 * @returns {{ punch: number[], mech: { hz: number, delay: number, vol: number, back: number } | null } | null}
 */
export function ownShotLayers(weaponId, suppressed = false) {
  const fam = FAMILY[WEAPON_FAMILY[weaponId]];
  if (!fam) return null;
  const [f0, f1, dur, vol] = fam.punch;
  return {
    punch: [f0, f1, dur, suppressed ? vol * 0.5 : vol],
    mech: fam.mech ? { ...fam.mech } : null
  };
}

// ==================== ECO DEL VALLE ====================

/** Ecos del disparo propio al aire libre: retraso (s), nivel (dB respecto al disparo) y filtro (Hz). */
export const OUTDOOR_ECHO = Object.freeze({ delayMin: 0.32, delayMax: 0.62, gainDb: -17, lowpassHz: 1100, minGapS: 0.22 });

/**
 * Eco apagado del disparo propio (null si no hay: interior, silenciador, arma sin toma grabada).
 * @param {number} enclosure 0 campo abierto .. 1 interior (camera.js measureEnclosure)
 * @param {() => number} [rnd]
 * @returns {{ delay: number, gain: number, lowpass: number } | null}
 */
export function outdoorEcho(weaponId, enclosure, suppressed = false, rnd = Math.random) {
  if (suppressed || !WEAPON_FAMILY[weaponId]) return null;
  const k = Math.max(0, Math.min(1, +enclosure || 0));
  if (k >= 0.5) return null;
  const open = 1 - k * 2; // se apaga al acercarse al interior
  const loud = WEAPON_FAMILY[weaponId] === 'heavy' || WEAPON_FAMILY[weaponId] === 'manual' ? 3 : 0;
  return {
    delay: OUTDOOR_ECHO.delayMin + rnd() * (OUTDOOR_ECHO.delayMax - OUTDOOR_ECHO.delayMin),
    gain: 10 ** ((OUTDOOR_ECHO.gainDb + loud) / 20) * open,
    lowpass: OUTDOOR_ECHO.lowpassHz
  };
}

// ==================== FOLEY DE LA RECARGA ====================

/** Lo que se pisa (sampleBank / footsteps) -> golpe del cargador contra el suelo (muestra de impacto). */
const GROUND_IMPACT = Object.freeze({ grass: 'imp_dirt', sand: 'imp_dirt', stone: 'imp_stone', wood: 'imp_wood', metal: 'imp_metal', water: 'imp_water' });
/** Armas con cargador que se suelta (no tambor, cartuchos, cinta ni tubo). */
const DROPS_MAG = new Set(['pistol', 'smg', 'assault_rifle', 'rifle', 'sniper', 'burst_pistol', 'rapid_pistol', 'burst_rifle', 'battle_rifle', 'drum_shotgun', 'heavy_sniper']);

/**
 * Manos, ropa y cargador que cae, en los momentos del plan (shared/reloadPlan.js) y sus fases.
 *   - al empezar: la mano suelta el guardamanos (roce de ropa)
 *   - recarga táctica: el cargador gastado va al portacargador (ropa) y la mano saca otro
 *   - recarga en vacío: el cargador gastado cae al suelo (latón grave + golpe en el material) y la mano saca otro
 *   - al terminar: el arma vuelve al hombro (roce)
 * @param {string} weaponId
 * @param {{ kind: string, durationMs: number } | null} plan
 * @param {{ magOut: number, toMag: number } | null} phases MAG_RELOAD_PHASES del tipo de recarga
 * @param {string} [ground] superficie que se pisa
 * @returns {{ t: number, name: string, volume: number, pitch?: number }[]} ordenados por t (s desde el inicio)
 */
export function reloadFoley(weaponId, plan, phases, ground = 'grass') {
  const dur = (plan?.durationMs || 0) / 1000;
  if (!plan || dur <= 0) return [];
  const out = [{ t: 0.02, name: 'heal_cloth', volume: 0.16, pitch: 1.15 }];
  if (phases && DROPS_MAG.has(weaponId) && (plan.kind === 'tactical' || plan.kind === 'empty')) {
    const outT = phases.magOut * dur;
    if (plan.kind === 'empty') {
      const fall = outT + 0.32 + (weaponId === 'pistol' ? 0 : 0.05);
      out.push({ t: fall, name: 'casing_heavy', volume: 0.42, pitch: weaponId === 'pistol' ? 0.62 : 0.5 });
      out.push({ t: fall + 0.004, name: GROUND_IMPACT[ground] || 'imp_dirt', volume: 0.2, pitch: 1.25 });
    } else {
      out.push({ t: outT + 0.12, name: 'heal_cloth', volume: 0.2, pitch: 0.95 });
    }
    // La mano saca el cargador nuevo del portacargador, entre sacar y meter
    out.push({ t: (phases.toMag + phases.magOut) * 0.5 * dur, name: 'heal_cloth', volume: 0.14, pitch: 1.3 });
  }
  out.push({ t: Math.max(0.05, dur - 0.12), name: 'heal_cloth', volume: 0.13, pitch: 1.2 });
  return out.sort((a, b) => a.t - b.t);
}

// ==================== ARMA BLANCA ====================

/**
 * Tajo: cada uno con su tono y fuerza (uno igual al anterior sonaba a bucle).
 * @returns {{ pitch: number, volume: number }}
 */
export function meleeSwingVariation(rnd = Math.random) {
  return { pitch: 0.86 + rnd() * 0.26, volume: 0.42 + rnd() * 0.16 };
}

/** Golpe del arma blanca en carne: además del corte grabado, un golpe sordo (Hz, duración s, volumen). */
export const MELEE_FLESH_THUD = Object.freeze([150, 60, 0.09, 0.3]);

// ==================== CUERPO: PASOS, CAÍDAS Y DAÑO ====================

/**
 * Pisada grabada: al correr, la toma de carrera de esa superficie si existe (`step_<sup>_run`, pasos más pesados y con
 * roce de equipo); si no, la de caminar.
 * @param {string} surface grass | stone | wood | sand | water | metal
 * @param {boolean} sprinting
 * @param {(name: string) => boolean} has
 */
export function stepSampleName(surface, sprinting, has) {
  const base = `step_${surface}`;
  return sprinting && has(`${base}_run`) ? `${base}_run` : base;
}

/** Lo que se pisa -> caída del cuerpo grabada sobre ese material. */
const FALL_SURFACE = Object.freeze({ grass: 'dirt', sand: 'dirt', stone: 'stone', wood: 'wood', metal: 'metal' });

/** Caída del cuerpo según el suelo (`body_fall_<material>`); en agua o sin toma, la de siempre. */
export function fallSampleName(surface, has) {
  const m = FALL_SURFACE[surface];
  return m && has(`body_fall_${m}`) ? `body_fall_${m}` : 'body_fall';
}

/** Golpe de la bala en el cuerpo (sordo y carnoso) antes del quejido: volumen según el daño (0..1). */
export function bodyHitVolume(damage) {
  const d = Math.max(0, +damage || 0);
  return Math.min(0.55, 0.22 + d / 120);
}
