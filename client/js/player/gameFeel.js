// client/js/player/gameFeel.js
// Sensación en primera persona: sacudida de cámara por "trauma", sacudida al disparar según el arma, golpe de cámara al
// recibir balas, hit-stop del cuerpo a cuerpo, inclinación al moverse de lado y avisos de poca munición o poca vida.
// Lógica pura (sin THREE ni DOM), probada en test/gameFeel.test.js. La usan camera.js, controller.js, weapons.js,
// main.js y ui/hud.js. Todo lo que mueve la cámara se multiplica por el ajuste «Intensidad de sacudida» (settings.js).

// ==================== SACUDIDA (TRAUMA) ====================

/**
 * Sacudida de cámara. El trauma (0..1) se suma con cada golpe y baja solo; lo que se mueve es trauma² (los golpes
 * pequeños casi no se notan y los grandes sí) con ruido suave (senos), no ruido blanco que salta cada fotograma.
 */
export const SHAKE_CONFIG = Object.freeze({
  /** Trauma que se pierde por segundo (con 1 dura ~0,65 s). */
  decayPerSec: 1.55,
  /** Desplazamiento máximo de la cámara con trauma 1 (m). */
  maxOffsetM: 0.085,
  /** Giro máximo con trauma 1 (rad): alabeo (no cambia hacia dónde apunta), cabeceo y guiñada (sí, por eso pequeños). */
  maxRollRad: 0.05,
  maxPitchRad: 0.008,
  maxYawRad: 0.008,
  /** Rapidez del ruido (rad/s del seno base). */
  frequency: 26
});

/** @returns {{ trauma: number, t: number, seed: number }} */
export function createShake(seed = 0) {
  return { trauma: 0, t: 0, seed };
}

/** Suma trauma (sin pasar de 1). */
export function addTrauma(shake, amount) {
  if (!(amount > 0)) return;
  shake.trauma = Math.min(1, shake.trauma + amount);
}

/**
 * La llamada de siempre `triggerCameraShake(intensity, durationSec)` (intensidad 0,1..0,6 en metros del sistema viejo)
 * convertida a trauma: más intensidad y más duración, más trauma.
 */
export function legacyShakeToTrauma(intensity, durationSec = 0.36) {
  const i = Math.max(0, +intensity || 0);
  const d = Math.max(0.05, +durationSec || 0.36);
  return Math.min(1, i * 1.5 * Math.sqrt(d / 0.36));
}

const smoothNoise = (t, a) => (Math.sin(t + a) + Math.sin(t * 2.31 + a * 1.7) * 0.5 + Math.sin(t * 4.17 + a * 2.9) * 0.25) / 1.75;

/**
 * Avanza la sacudida y escribe sus desplazamientos.
 * @param {{ trauma: number, t: number, seed: number }} shake
 * @param {number} dt
 * @param {number} scale ajuste de intensidad (0..1)
 * @param {{ x: number, y: number, roll: number, pitch: number, yaw: number }} out
 */
export function stepShake(shake, dt, scale, out) {
  shake.t += Math.max(0, dt);
  shake.trauma = Math.max(0, shake.trauma - Math.max(0, dt) * SHAKE_CONFIG.decayPerSec);
  const k = shake.trauma * shake.trauma * Math.max(0, scale);
  if (k <= 1e-6) {
    out.x = out.y = out.roll = out.pitch = out.yaw = 0;
    return out;
  }
  const t = shake.t * SHAKE_CONFIG.frequency;
  const s = shake.seed;
  out.x = k * SHAKE_CONFIG.maxOffsetM * smoothNoise(t, s + 1.1);
  out.y = k * SHAKE_CONFIG.maxOffsetM * smoothNoise(t, s + 7.3);
  out.roll = k * SHAKE_CONFIG.maxRollRad * smoothNoise(t * 0.8, s + 3.7);
  out.pitch = k * SHAKE_CONFIG.maxPitchRad * smoothNoise(t, s + 5.9);
  out.yaw = k * SHAKE_CONFIG.maxYawRad * smoothNoise(t, s + 9.2);
  return out;
}

// ==================== SACUDIDA AL DISPARAR ====================

/**
 * Trauma de cada disparo propio por arma (antes de elevar al cuadrado): escopeta, francotirador y lanzadores se notan;
 * rifles poco; pistola casi nada. Apuntando se reduce (FIRE_SHAKE_ADS_MULT).
 */
export const FIRE_SHAKE = Object.freeze({
  pistol: 0.14,
  revolver: 0.26,
  smg: 0.12,
  assault_rifle: 0.17,
  rifle: 0.22,
  lmg_m60: 0.18,
  hmg_m2: 0.16,
  shotgun: 0.45,
  sniper: 0.42,
  rocket_launcher: 0.6,
  javelin: 0.5,
  mortar_60mm: 0.3,
  tatuco: 0.3
});
export const FIRE_SHAKE_ADS_MULT = 0.55;
/** El trauma de los disparos seguidos no pasa de aquí (una ráfaga larga no debe marear). */
export const FIRE_SHAKE_CAP = 0.42;

/** Trauma que suma un disparo propio. */
export function fireShakeTrauma(weaponId, ads = false) {
  const base = FIRE_SHAKE[weaponId] ?? 0;
  return base * (ads ? FIRE_SHAKE_ADS_MULT : 1);
}

/** Suma el trauma de un disparo sin pasar del tope de las ráfagas. */
export function addFireTrauma(shake, weaponId, ads = false) {
  const add = fireShakeTrauma(weaponId, ads);
  if (!(add > 0) || shake.trauma >= FIRE_SHAKE_CAP) return;
  shake.trauma = Math.min(FIRE_SHAKE_CAP, shake.trauma + add);
}

// ==================== GOLPE AL RECIBIR BALAS ====================

/**
 * Recibir una bala: la vista se ladea hacia el lado contrario al tirador (alabeo, no cambia la puntería) y tiembla un
 * poco. Crece con el daño hasta un tope.
 */
export const HIT_PUNCH = Object.freeze({ rollPerDamage: 0.0016, maxRoll: 0.06, traumaPerDamage: 0.007, maxTrauma: 0.45 });

/**
 * @param {number} damage
 * @param {number} side -1..1: lado del que llegó (1 = derecha de la vista)
 * @returns {{ roll: number, trauma: number }}
 */
export function hitPunch(damage, side = 0) {
  const d = Math.max(0, +damage || 0);
  const roll = Math.min(HIT_PUNCH.maxRoll, d * HIT_PUNCH.rollPerDamage) * (side >= 0 ? 1 : -1) * (0.4 + 0.6 * Math.min(1, Math.abs(side)));
  return { roll, trauma: Math.min(HIT_PUNCH.maxTrauma, d * HIT_PUNCH.traumaPerDamage) };
}

// ==================== HIT-STOP ====================

/** Golpe cuerpo a cuerpo que acierta: el arma en pantalla casi se congela este tiempo (ms) y a esta fracción de velocidad. */
export const HIT_STOP_MS = 55;
export const HIT_STOP_TIME_SCALE = 0.06;

// ==================== INCLINACIÓN AL MOVERSE DE LADO ====================

/** Alabeo de la cámara al moverse de lado (rad a la velocidad de caminar) y del arma (fracción extra en viewmodel). */
export const STRAFE_TILT = Object.freeze({ cameraRad: 0.026, weaponRad: 0.07, omega: 9 });

/**
 * Alabeo buscado al moverse de lado (rad; positivo = hacia la izquierda, como rotateZ de three).
 * @param {number} lateralSpeed m/s hacia la derecha de la vista
 * @param {number} walkSpeed
 */
export function strafeTiltTarget(lateralSpeed, walkSpeed, maxRad = STRAFE_TILT.cameraRad) {
  const k = Math.max(-1.2, Math.min(1.2, (+lateralSpeed || 0) / Math.max(0.5, walkSpeed)));
  return -k * maxRad;
}

// ==================== POCA MUNICIÓN Y POCA VIDA ====================

/** Cargador: ámbar desde el 25 % y rojo desde el 10 % (o las últimas 2 balas en cargadores chicos). */
export const LOW_AMMO = Object.freeze({ low: 0.25, critical: 0.1, criticalMinRounds: 2 });

/**
 * @returns {'ok' | 'low' | 'critical' | 'empty'}
 */
export function ammoLevel(mag, magSize) {
  if (!(magSize > 0)) return 'ok';
  const m = Math.max(0, mag | 0);
  if (m === 0) return 'empty';
  if (m <= Math.max(LOW_AMMO.criticalMinRounds, Math.floor(magSize * LOW_AMMO.critical))) return 'critical';
  if (m <= Math.ceil(magSize * LOW_AMMO.low)) return 'low';
  return 'ok';
}

/** Últimas balas: el disparo propio lleva un clic mecánico (las armas de cargador grande lo dan en sus 4 últimas). */
export function lowAmmoTickRounds(magSize) {
  if (!(magSize >= 6)) return 0;
  return magSize >= 20 ? 4 : 3;
}

/** Poca vida: desde aquí aparece la viñeta y el latido (fracción de la vida máxima). */
export const LOW_HEALTH = Object.freeze({ threshold: 0.3, bpmMin: 70, bpmMax: 130 });

/**
 * Cuánto se nota la poca vida (0 = nada, 1 = casi muerto).
 */
export function lowHealthAmount(hp, maxHp = 100) {
  const f = Math.max(0, +hp || 0) / Math.max(1, +maxHp || 100);
  if (!(hp > 0) || f >= LOW_HEALTH.threshold) return 0;
  return Math.min(1, 1 - f / LOW_HEALTH.threshold);
}

/** Pulsaciones del latido según cuánto se nota la poca vida. */
export function heartbeatBpm(amount) {
  const a = Math.max(0, Math.min(1, amount));
  return LOW_HEALTH.bpmMin + (LOW_HEALTH.bpmMax - LOW_HEALTH.bpmMin) * a;
}

// ==================== RETROCESO DEL ARMA EN PANTALLA ====================

/**
 * Retroceso del arma en mano con un resorte poco amortiguado: vuelve pasándose un poco (un rebote corto) en vez de
 * apagarse en línea recta. Además del golpe hacia atrás y hacia arriba, cada disparo la ladea y la corre de lado al azar.
 */
export const VIEW_RECOIL = Object.freeze({
  omegaZ: 17,
  omegaPitch: 15,
  omegaRoll: 13,
  omegaX: 14,
  /** Amortiguamiento (1 = sin rebote; 0,6 ≈ se pasa un ~10 %). */
  zeta: 0.6,
  /** Ladeo y desplazamiento lateral por disparo, como fracción del golpe del arma. */
  rollPerKick: 0.9,
  sidePerKick: 0.12
});

/**
 * Avanza un resorte amortiguado { x, v } hacia 0 (Euler semiimplícito en pasos de 1/240 s: estable a pocos FPS).
 * @param {{ x: number, v: number }} s
 */
export function stepBounce(s, dt, omega, zeta = VIEW_RECOIL.zeta) {
  let left = Math.max(0, Math.min(0.1, dt));
  while (left > 1e-6) {
    const h = Math.min(left, 1 / 240);
    s.v += (-omega * omega * s.x - 2 * zeta * omega * s.v) * h;
    s.x += s.v * h;
    left -= h;
  }
  if (Math.abs(s.x) < 1e-6 && Math.abs(s.v) < 1e-5) s.x = s.v = 0;
  return s.x;
}

// ==================== PULSO DE LA RECARGA ====================

/**
 * Golpes de la recarga que se notan en la vista (un poco de trauma), en las mismas fracciones del plan que usan el
 * sonido (audio/sfxRegistry.js reloadEvents) y el arma (reloadMotion.js): meter el cargador, soltar el cerrojo, cada
 * cartucho y el bombeo de la escopeta, cerrar el tambor.
 * @param {{ kind: string, inserts?: { at: number }[], pump?: boolean, endFrac?: number } | null} plan
 * @param {{ magIn: number, charge: number }} phases MAG_RELOAD_PHASES del tipo de recarga
 * @returns {{ at: number, trauma: number }[]} ordenados por `at` (fracción de la recarga)
 */
export function reloadPulses(plan, phases) {
  if (!plan || !phases) return [];
  const out = [];
  if (plan.kind === 'shells') {
    for (const ins of plan.inserts || []) out.push({ at: ins.at, trauma: 0.15 });
    if (plan.pump) out.push({ at: Math.min(1, (plan.endFrac ?? 0.9) + 0.05), trauma: 0.3 });
  } else {
    out.push({ at: phases.magIn, trauma: 0.24 });
    if (plan.kind === 'empty' || plan.kind === 'revolver') out.push({ at: phases.charge, trauma: 0.28 });
  }
  return out.sort((a, b) => a.at - b.at);
}

// ==================== TAMAÑO DEL ARMA EN PANTALLA ====================

/**
 * Tamaño del arma y los brazos en pantalla (ajuste "Tamaño del arma en pantalla"). El arma se dibuja con su propia
 * cámara, aparte del campo de visión del mundo: achicarla abre el campo de visión de esa cámara en cadera y la corre
 * hacia la esquina de abajo a la derecha. Al apuntar se vuelve al encuadre de siempre (la mira queda igual).
 *   min/max/def: fracción del tamaño de fábrica (1 = el de antes)
 *   shiftX/shiftY: corrimiento (m, espacio de la cámara del arma) con el arma al mínimo; proporcional a lo que se achica
 */
export const VIEWMODEL_SIZE = Object.freeze({ min: 0.7, max: 1.1, def: 0.85, shiftX: 0.012, shiftY: -0.035 });
/**
 * Encuadres de fábrica más cerrados que el resto (el del AKM, 39.4°, lo dejaba el doble de grande que las otras armas):
 * su tamaño en cadera se multiplica por esto, además del ajuste.
 */
export const VIEWMODEL_PACK_SIZE = Object.freeze({ rifle: 0.78 });

const clampSize = (size) => Math.max(VIEWMODEL_SIZE.min, Math.min(VIEWMODEL_SIZE.max, Number.isFinite(+size) ? +size : VIEWMODEL_SIZE.def));

/**
 * Campo de visión vertical (°) de la cámara del arma: el del encuadre (`baseFov`) dividido en tangente por el tamaño en
 * cadera y el mismo al apuntar del todo.
 */
export function viewmodelFov(baseFov, size, adsBlend = 0, packFactor = 1) {
  const s = clampSize(size) * (packFactor > 0 ? packFactor : 1);
  const hip = (2 * Math.atan(Math.tan((baseFov * Math.PI) / 360) / s) * 180) / Math.PI;
  const a = Math.max(0, Math.min(1, adsBlend || 0));
  return hip + (baseFov - hip) * a;
}

/** Corrimiento del arma (m, espacio de la cámara) hacia abajo a la derecha: más cuanto más pequeña, nada al apuntar. */
export function viewmodelShift(size, adsBlend = 0, out = { x: 0, y: 0 }) {
  const s = clampSize(size);
  const k = Math.max(0, Math.min(1, (1 - s) / (1 - VIEWMODEL_SIZE.min))) * (1 - Math.max(0, Math.min(1, adsBlend || 0)));
  out.x = VIEWMODEL_SIZE.shiftX * k;
  out.y = VIEWMODEL_SIZE.shiftY * k;
  return out;
}
