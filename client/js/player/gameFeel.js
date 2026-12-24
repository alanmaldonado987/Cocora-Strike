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
  sawed_off: 0.55,
  burst_pistol: 0.13,
  rapid_pistol: 0.1,
  burst_rifle: 0.16,
  battle_rifle: 0.28,
  drum_shotgun: 0.32,
  heavy_sniper: 0.6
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

/**
 * Cargador: ámbar desde la mitad y rojo, con el aviso «RECARGA», cuando queda el 30 % o menos (por abajo: en la
 * recortada, de 2 cartuchos, solo al vaciarla; antes las últimas 2 balas avisaban siempre y ella nunca dejaba de avisar).
 */
export const LOW_AMMO = Object.freeze({ low: 0.5, critical: 0.3 });

/**
 * @returns {'ok' | 'low' | 'critical' | 'empty'}
 */
export function ammoLevel(mag, magSize) {
  if (!(magSize > 0)) return 'ok';
  const m = Math.max(0, mag | 0);
  if (m === 0) return 'empty';
  if (m <= Math.floor(magSize * LOW_AMMO.critical)) return 'critical';
  if (m <= Math.floor(magSize * LOW_AMMO.low)) return 'low';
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

// ==================== TERCERA PERSONA ====================

/**
 * Cámara de tercera persona a pie, pegada al hombro: gira y sigue al personaje sin retraso (sin el resorte de
 * seguimiento de antes) y sin balanceo al caminar. Solo se suaviza lo que daría saltos (resortes críticos, rad/s):
 *   stepYOmega / stepJumpM: escalones y bordillos. Un salto de la altura de más de stepJumpM respecto al fotograma
 *     anterior (una cuesta no lo da) se absorbe y vuelve con este resorte; lo demás va pegado
 *   frameOmega: distancia y hombro al apuntar y al entrar a un interior (unos 60 ms)
 *   shoulderOmega: cambio de hombro (tecla B, unos 150 ms)
 *   shakePitchShare: la sacudida no mueve la cámara de sitio; va solo en el giro (alabeo y esta parte del cabeceo)
 *   fireKickM / fireKickOmega: empujón hacia atrás de cada disparo propio (solo en profundidad: no mueve la mira)
 *   dist/distAds, shoulder/shoulderAds: encuadre en cadera y apuntando (m)
 */
/**
 * Armas de mano que, en tercera persona y con el modo «por la mira» (Ajustes tpAimMode, clic de la rueda), se apuntan
 * pasando a primera persona por la mira. Con el modo «zoom» se quedan detrás del hombro y la cámara se acerca.
 */
export const TP_ADS_FIRST_WEAPONS = new Set(['pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'lmg_m60', 'sawed_off', 'burst_pistol', 'burst_rifle', 'battle_rifle', 'drum_shotgun']);

/** Modos de apuntar en tercera persona y su texto (el aviso al cambiarlo y Ajustes). */
export const TP_AIM_MODES = Object.freeze({ sight: 'Por la mira (primera persona)', zoom: 'Zoom de cámara (tercera persona)' });

/** ¿Este arma, en tercera persona, se apunta por la mira con este modo? */
export const tpAimsThroughSight = (weaponId, mode) => mode !== 'zoom' && TP_ADS_FIRST_WEAPONS.has(weaponId);

export const TP_CAMERA = Object.freeze({
  followOnFoot: 0,
  stepYOmega: 22,
  stepJumpM: 0.05,
  frameOmega: 34,
  shoulderOmega: 24,
  shakePitchShare: 0.55,
  fireKickM: 0.02,
  fireKickOmega: 26,
  dist: 3.35,
  distAds: 1.85,
  shoulder: 0.54,
  shoulderAds: 0.78
});

/** Lado del hombro (+1 derecha, -1 izquierda) a partir de cualquier valor guardado. */
export const shoulderSign = (side) => (Number(side) < 0 ? -1 : 1);

/**
 * Lado al que se asoma en cobertura (coverPose: desplazamiento de la cabeza dx, dz) respecto a la derecha de la vista
 * (rx, rz): +1, -1 o 0 si no se asoma de lado (por encima o sin cobertura).
 */
export function coverPeekSide(dx, dz, rx, rz, minM = 0.08) {
  const s = (dx || 0) * rx + (dz || 0) * rz;
  return Math.abs(s) < minM ? 0 : Math.sign(s);
}

/**
 * Posición de la cámara de tercera persona: pivote (hombro) más `dist` hacia atrás. Sin estado: con la cámara pegada
 * el resultado de un fotograma no depende de los anteriores (un giro de 90° la deja ya en su sitio).
 * @param {{x:number,y:number,z:number}} pivot
 * @param {{x:number,y:number,z:number}} back dirección hacia atrás (normalizada)
 * @param {number} dist
 * @param {{x:number,y:number,z:number}} out
 */
export function tpCameraPosition(pivot, back, dist, out) {
  out.x = pivot.x + back.x * dist;
  out.y = pivot.y + back.y * dist;
  out.z = pivot.z + back.z * dist;
  return out;
}

/**
 * Giro en el sitio: con el personaje quieto, el cuerpo se queda donde estaba y solo gira el torso. Cuando el giro
 * acumulado pasa de `stepRad`, los pies dan un paso para realinearse (en lugar de patinar), en `stepSec`.
 */
export const TP_TURN = Object.freeze({ stepRad: 0.96, stepSec: 0.32, maxTwistRad: 1.1 });

/** ¿Toca un paso para realinear los pies? */
export const needsTurnStep = (twist) => Math.abs(twist || 0) >= TP_TURN.stepRad;

/**
 * Retroceso visible en el cuerpo (tercera persona), por arma: hombros hacia atrás (rad), muñeca hacia arriba (rad)
 * y empujón de la espalda (rad). Lo de las pesadas se ve; la pistola, poco y en la muñeca.
 */
export const TP_RECOIL = Object.freeze({
  pistol: { shoulder: 0.03, wrist: 0.16, spine: 0.015 },
  revolver: { shoulder: 0.05, wrist: 0.24, spine: 0.025 },
  smg: { shoulder: 0.04, wrist: 0.06, spine: 0.02 },
  shotgun: { shoulder: 0.11, wrist: 0.1, spine: 0.06 },
  assault_rifle: { shoulder: 0.06, wrist: 0.05, spine: 0.03 },
  rifle: { shoulder: 0.075, wrist: 0.06, spine: 0.04 },
  sniper: { shoulder: 0.12, wrist: 0.08, spine: 0.07 },
  lmg_m60: { shoulder: 0.07, wrist: 0.04, spine: 0.045 },
  hmg_m2: { shoulder: 0.08, wrist: 0.03, spine: 0.05 },
  rocket_launcher: { shoulder: 0.1, wrist: 0.02, spine: 0.06 },
  javelin: { shoulder: 0.1, wrist: 0.02, spine: 0.06 },
  sawed_off: { shoulder: 0.06, wrist: 0.3, spine: 0.03 },
  burst_pistol: { shoulder: 0.03, wrist: 0.15, spine: 0.015 },
  rapid_pistol: { shoulder: 0.025, wrist: 0.1, spine: 0.012 },
  burst_rifle: { shoulder: 0.06, wrist: 0.05, spine: 0.03 },
  battle_rifle: { shoulder: 0.09, wrist: 0.06, spine: 0.05 },
  drum_shotgun: { shoulder: 0.09, wrist: 0.08, spine: 0.05 },
  heavy_sniper: { shoulder: 0.15, wrist: 0.09, spine: 0.09 }
});
const TP_RECOIL_DEFAULT = Object.freeze({ shoulder: 0.026, wrist: 0, spine: 0.02 });
/** Retroceso del cuerpo de un arma (el de antes para las que no están en la tabla). */
export const tpRecoilFor = (weaponId) => TP_RECOIL[weaponId] || TP_RECOIL_DEFAULT;

/**
 * Inclinación del cuerpo al esprintar: hacia dentro de la curva según la velocidad de giro, y hacia atrás al frenar.
 * Solo se dibuja; no cambia la física. rollMax/pitchMax en rad.
 */
export const TP_LEAN = Object.freeze({ rollMax: 0.105, rollPerRadS: 0.045, pitchMax: 0.09, pitchPerMps2: 0.012, omega: 8 });

/**
 * @param {number} yawRate giro del cuerpo (rad/s, positivo a la izquierda)
 * @param {number} speed velocidad horizontal (m/s)
 * @param {number} accel aceleración hacia adelante (m/s², negativa al frenar)
 * @param {number} sprintSpeed velocidad de esprint (m/s)
 * @returns {{ roll: number, pitch: number }}
 */
export function bodyLeanTarget(yawRate, speed, accel, sprintSpeed) {
  const k = Math.max(0, Math.min(1, (speed || 0) / Math.max(0.1, sprintSpeed || 1)));
  const roll = Math.max(-TP_LEAN.rollMax, Math.min(TP_LEAN.rollMax, -(yawRate || 0) * speed * TP_LEAN.rollPerRadS)) * k;
  const brake = Math.max(0, -(accel || 0));
  const pitch = Math.min(TP_LEAN.pitchMax, brake * TP_LEAN.pitchPerMps2) * k;
  return { roll, pitch };
}

/**
 * Cuerpo propio en tercera persona cuando la cámara se le acerca (pegado a una pared): transparente desde nearM + spanM
 * y del todo invisible a nearM (m, de la cámara a la cabeza). Antes iba de 0,72 a 1,77 m: a media distancia se veía
 * medio cuerpo tapando la mira; ahora se mantiene entero más tiempo y se va más rápido al pegarse.
 */
export const BODY_FADE = Object.freeze({ nearM: 0.55, spanM: 0.9 });
