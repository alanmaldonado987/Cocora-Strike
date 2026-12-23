// client/js/audio/shotMix.js
// Mezcla de los disparos (lógica pura, sin Web Audio, probada en test/shotMix.test.js):
// - qué muestra suena según la perspectiva: propia (primera persona), cerca, lejos, con silenciador cerca / lejos
// - tono (variación ±1,8 %) y volumen (±1,5 dB), filtro de distancia (desde 40 m) y cambio a la toma lejana (60 m)
// - envíos a la sala corta y a la larga del disparo propio según se esté afuera o adentro
// - ajustes del compresor del bus de armas y del limitador general, con la ganancia de compensación ("makeup") que
//   el DynamicsCompressorNode añade por su cuenta y que hay que deshacer para no subir todo lo demás
// - respuesta al impulso estéreo de la sala corta que da amplitud al disparo propio (mono) en primera persona

/** Armas con muestras de disparo propias (las demás usan el sintetizador o su sonido especial). */
export const SHOT_SAMPLE_WEAPONS = Object.freeze([
  'pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle', 'sniper', 'lmg_m60', 'hmg_m2'
]);

/** Variación aleatoria de tono de cada disparo (antes ±4 %: sonaba a otra arma). */
export const SHOT_PITCH_JITTER = 0.018;
/** Con silenciador: tono natural (1,0) y ±2 % como mucho; nada de subirlo (sonaba a "ardilla"). */
export const SUPPRESSED_PITCH_JITTER = 0.02;
/** Desde aquí la distancia empieza a apagar los agudos (m). */
export const DISTANCE_LOWPASS_START_M = 40;
/** Desde aquí suena la toma lejana en vez de la cercana (m). */
export const FAR_SAMPLE_M = 60;
/** Con silenciador, desde aquí suena la variante lejana (casi solo el chasquido de la bala o un golpe sordo). */
export const SUPPRESSED_FAR_M = 30;
/**
 * Volumen de cada disparo al entrar al bus de disparos: los archivos van a -1 dBTP y, con la ganancia de mezcla más
 * alta del manifiesto, el disparo suelto más fuerte entra en el umbral del compresor o por debajo (el compresor solo
 * actúa cuando se suman ráfagas y tiroteos; no aplasta cada tiro). El nivel se recupera después con SHOT_BUS_GAIN.
 */
export const SHOT_VOLUME = 0.4;
/**
 * Ganancia tras el compresor del bus de disparos (recupera lo que bajó SHOT_VOLUME; el limitador general vigila).
 * +10 dB (antes +9; se probó +12 y se bajó a pedido): los disparos quedan más marcados que las pisadas.
 */
export const SHOT_BUS_GAIN = 10 ** (10 / 20);

/** Nivel de la sala corta del disparo propio respecto al sonido directo (la respuesta tiene energía unitaria). */
export const OWN_ROOM_SEND = 0.32;

/**
 * Interior o exterior (camera.js measureEnclosure: 0 campo abierto, 1 interior): afuera el disparo propio suena más
 * seco (menos sala corta) y adentro se suma una sala larga (~0,8 s) que lo llena todo.
 * @param {number} enclosure 0..1
 * @returns {{ room: number, hall: number }} ganancias de los envíos a la sala corta y a la larga
 */
export function ownShotSends(enclosure) {
  const k = Math.max(0, Math.min(1, +enclosure || 0));
  return { room: OWN_ROOM_SEND * (0.7 + 0.45 * k), hall: OWN_HALL_SEND * k };
}
/** Nivel de la sala larga del disparo propio en un interior cerrado del todo. */
export const OWN_HALL_SEND = 0.3;

/** Variación de volumen de cada disparo (±dB): junto con las 2-3 tomas y el tono, ningún tiro suena igual al anterior. */
export const SHOT_VOLUME_JITTER_DB = 1.5;
/** Factor de volumen al azar de un disparo (±SHOT_VOLUME_JITTER_DB). */
export function shotVolumeJitter(rnd = Math.random) {
  return 10 ** (((rnd() * 2 - 1) * SHOT_VOLUME_JITTER_DB) / 20);
}

/** Compresor del bus de disparos: une los disparos y evita que las ráfagas y tiroteos saturen (ataque lento: el
 * transitorio del tiro pasa entero). Solo los disparos pasan por él (no recargas ni selección). */
export const WEAPON_BUS_COMPRESSOR = Object.freeze({ threshold: -6, knee: 6, ratio: 4, attack: 0.006, release: 0.12 });
/** Limitador suave al final de la mezcla (nada pasa de ~-1 dBFS aunque coincidan explosiones y ráfagas). */
export const MASTER_LIMITER = Object.freeze({ threshold: -2, knee: 2, ratio: 20, attack: 0.002, release: 0.15 });

/**
 * Curva estática del DynamicsCompressorNode (la del motor de Chromium/WebKit que sigue la especificación):
 * lineal hasta el umbral, rodilla exponencial y pendiente 1/ratio por encima. Entrada y salida en dB.
 */
export function compressorCurveDb(xDb, { threshold, knee, ratio }) {
  const linThr = 10 ** (threshold / 20);
  const kneeThrDb = threshold + knee;
  const kneeThr = 10 ** (kneeThrDb / 20);
  const slope = 1 / ratio;
  const kneeCurve = (x, k) => (x < linThr ? x : linThr + (1 - Math.exp(-k * (x - linThr))) / k);
  const slopeAt = (x, k) => {
    if (x < linThr) return 1;
    const x2 = x * 1.001;
    const xDb1 = 20 * Math.log10(x), xDb2 = 20 * Math.log10(x2);
    return (20 * Math.log10(kneeCurve(x2, k)) - 20 * Math.log10(kneeCurve(x, k))) / (xDb2 - xDb1);
  };
  // k tal que la pendiente al final de la rodilla sea 1/ratio (búsqueda geométrica, como el motor)
  let lo = 0.1, hi = 10000, k = 5;
  for (let i = 0; i < 15; i++) {
    if (slopeAt(kneeThr, k) < slope) hi = k;
    else lo = k;
    k = Math.sqrt(lo * hi);
  }
  const x = 10 ** (xDb / 20);
  if (x < kneeThr || knee <= 0) return 20 * Math.log10(Math.max(1e-12, kneeCurve(x, k)));
  const yKneeDb = 20 * Math.log10(kneeCurve(kneeThr, k));
  return yKneeDb + slope * (xDb - kneeThrDb);
}

/**
 * Ganancia de compensación que el DynamicsCompressorNode aplica siempre (especificación Web Audio: la inversa de la
 * curva en 0 dBFS, elevada a 0,6). Se deshace con una ganancia de 1/makeup detrás del nodo.
 */
export function compressorMakeupGain(settings) {
  const fullRange = 10 ** (compressorCurveDb(0, settings) / 20);
  return (1 / fullRange) ** 0.6;
}

/**
 * Filtro de distancia: nada hasta DISTANCE_LOWPASS_START_M y después un corte que baja con la distancia (el aire se
 * come los agudos); 0 = sin filtro.
 */
export function distanceLowpassHz(distance, maxHear) {
  if (!(distance > DISTANCE_LOWPASS_START_M)) return 0;
  const span = Math.max(1, maxHear - DISTANCE_LOWPASS_START_M);
  const f = Math.max(0, 1 - (distance - DISTANCE_LOWPASS_START_M) / span);
  return Math.max(1000, Math.round(18000 * f ** 1.6));
}

/**
 * Qué muestra de disparo suena y cómo.
 * @param {string} weaponId
 * @param {{ distance?: number, own?: boolean, suppressed?: boolean, maxHear?: number }} opts
 * @param {(name: string) => boolean} has si el banco tiene esa muestra
 * @returns {{ name: string, pitch: number, jitter: number, lowpass: number, own: boolean } | null} null = sin muestra
 */
export function chooseShotSample(weaponId, { distance = 0, own = false, suppressed = false, maxHear = 220 } = {}, has) {
  const base = `shot_${weaponId}`;
  const lowpass = own ? 0 : distanceLowpassHz(distance, maxHear);
  if (suppressed) {
    const far = `${base}_sup_far`;
    const name = !own && distance > SUPPRESSED_FAR_M && has(far) ? far : `${base}_sup`;
    if (!has(name)) return null;
    return { name, pitch: 1, jitter: SUPPRESSED_PITCH_JITTER, lowpass, own };
  }
  let name = base;
  if (own && has(`${base}_own`)) name = `${base}_own`;
  else if (!own && distance > FAR_SAMPLE_M && has(`${base}_far`)) name = `${base}_far`;
  if (!has(name)) return null;
  return { name, pitch: 1, jitter: SHOT_PITCH_JITTER, lowpass, own };
}

/** Velocidad del sonido (m/s): el disparo ajeno llega después que su bala si es supersónica. */
export const SHOT_SPEED_OF_SOUND = 343;
/** Retardo máximo del sonido de un disparo (s). */
export const MAX_SHOT_DELAY_S = 1.2;
/**
 * Cuánto tarda en llegar el sonido de un disparo ajeno a `distance` m (s). El propio suena ya.
 * @param {number} distance
 * @param {boolean} [own]
 */
export function shotSoundDelay(distance, own = false) {
  if (own || !(distance > 0)) return 0;
  return Math.min(MAX_SHOT_DELAY_S, distance / SHOT_SPEED_OF_SOUND);
}
/** Eco exterior de los disparos lejanos: desde minM metros, una repetición grave y baja que llega delay + d·perMeter s después. */
export const SHOT_ECHO = Object.freeze({ minM: 65, delay: 0.32, perMeter: 1 / 600, maxExtra: 0.7, gain: 0.3, lowpass: 1100 });
/**
 * Retardo del eco de un disparo ajeno a `distance` m respecto al disparo (s); 0 = sin eco (cerca, o propio).
 * @param {number} distance
 * @param {boolean} [own]
 */
export function shotEchoDelay(distance, own = false) {
  if (own || !(distance > SHOT_ECHO.minM)) return 0;
  return SHOT_ECHO.delay + Math.min(SHOT_ECHO.maxExtra, distance * SHOT_ECHO.perMeter);
}

/** Ventana para cortar la cola del disparo anterior del mismo tirador (ráfagas): más allá, cada cola suena entera. */
export const TAIL_CHOKE_WINDOW_S = 0.35;
/** Constante de tiempo del fundido de la cola anterior (s): ~90 ms hasta -30 dB. */
export const TAIL_CHOKE_TAU_S = 0.03;
/** Dos disparos son del mismo tirador si salen a menos de esta distancia (m) entre sí. */
export const SAME_SHOOTER_M = 3;

/**
 * ¿Corta el disparo nuevo la cola de una voz anterior? Solo la del mismo arma y tirador, si empezó hace poco.
 * @param {{ shotWeapon?: string, shotOwn?: boolean, shotX?: number, shotZ?: number, startTime: number, choked?: boolean, ended?: boolean }} voice
 */
export function shouldChokeTail(voice, weaponId, own, x, z, now) {
  if (!voice || voice.ended || voice.choked || voice.shotWeapon !== weaponId) return false;
  if (now - voice.startTime > TAIL_CHOKE_WINDOW_S || now < voice.startTime) return false;
  if (own || voice.shotOwn) return Boolean(own && voice.shotOwn);
  if (!Number.isFinite(x) || !Number.isFinite(voice.shotX)) return false;
  return Math.hypot(x - voice.shotX, z - voice.shotZ) < SAME_SHOOTER_M;
}

/**
 * Respuesta al impulso estéreo de una sala corta (reflexiones tempranas distintas a cada lado y una cola difusa que se
 * oscurece): con un ConvolverNode compartido abre el disparo propio, que es mono, sin el peine de mezclar retardos.
 * @returns {[Float32Array, Float32Array]}
 */
export function buildRoomImpulse(rate, seconds = 0.4, seed = 1, rt60 = 0.35) {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = Math.max(1, Math.round(rate * seconds));
  const out = [new Float32Array(n), new Float32Array(n)];
  for (const ch of out) {
    // Reflexiones tempranas: 10 ecos entre 4 y 45 ms, cada vez más débiles
    for (let k = 0; k < 10; k++) {
      const t = 0.004 + rnd() * 0.041;
      const i = Math.min(n - 1, Math.round(t * rate));
      ch[i] += (rnd() < 0.5 ? -1 : 1) * 0.55 * Math.exp(-t / 0.03);
    }
    // Cola difusa: ruido con caída de ~0,35 s (RT60) que pierde agudos con el tiempo
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const k = 0.08 + 0.7 * Math.exp(-t / 0.08);
      lp += k * (rnd() * 2 - 1 - lp);
      const onset = Math.min(1, t / 0.012);
      ch[i] += lp * 0.35 * onset * Math.exp((-6.9 * t) / rt60);
    }
  }
  // Energía total unitaria: el nivel de la sala lo pone la ganancia del envío
  let e = 0;
  for (const ch of out) for (let i = 0; i < n; i++) e += ch[i] * ch[i];
  const g = 1 / Math.sqrt(e / 2 || 1);
  for (const ch of out) for (let i = 0; i < n; i++) ch[i] *= g;
  return out;
}
