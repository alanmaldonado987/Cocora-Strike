// client/js/audio/synthBank.js
// Banco de sonidos sintetizados (módulo puro: se prueba en Node). Recetas traídas de CocoraStrikeUnity
// (Assets/Scripts/World/WorldAudio.cs): se generan UNA vez como muestras PCM mono y luego se reproducen como
// buffers (más barato que armar osciladores y filtros en cada disparo). Cada variante usa su propia semilla, así que
// suena siempre igual.

export const SYNTH_RATE = 22050;

/** Generador aleatorio con semilla (mulberry32) en [-1, 1). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** Envolvente: ataque lineal corto y caída exponencial. */
const env = (t, attack, tau) => (t < attack ? t / attack : Math.exp(-(t - attack) / tau));
const TAU = Math.PI * 2;

/** Normaliza al 92 % de escala completa (como Make() en Unity). */
function normalize(d) {
  let peak = 0.0001;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const g = 0.92 / peak;
  for (let i = 0; i < d.length; i++) d[i] *= g;
  return d;
}

function hashId(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Parámetros de disparo por arma: cuerpo, golpe grave (Hz), chasquido supersónico, eco del valle y brillo. */
const SHOT_PARAMS = {
  pistol: [0.05, 0.5, 150, 0.5, 0.35, 0.55],
  revolver: [0.08, 0.7, 120, 0.6, 0.5, 0.45],
  shotgun: [0.13, 1.0, 75, 0.3, 0.7, 0.3],
  smg: [0.045, 0.45, 140, 0.45, 0.3, 0.5],
  sniper: [0.12, 0.9, 85, 1.2, 1.0, 0.4],
  rifle: [0.08, 0.75, 105, 0.9, 0.55, 0.42]
};
export const SHOT_WEAPONS = Object.freeze(Object.keys(SHOT_PARAMS));

/** Disparo de un arma (variant 0..2). Armas sin receta propia (fusiles de asalto) usan la de fusil. */
export function synthShot(weaponId, variant = 0) {
  const [body, thump, hz, crack, tail, bright] = SHOT_PARAMS[weaponId] || SHOT_PARAMS.rifle;
  const R = rng(hashId(weaponId) + variant * 7919);
  const len = 0.25 + tail * 1.1;
  const d = new Float32Array(Math.floor(SYNTH_RATE * len));
  let lp = 0;
  let lp2 = 0;
  let tailLp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / SYNTH_RATE;
    const n = R();
    lp += (n - lp) * bright;
    lp2 += (lp - lp2) * 0.15;
    const b = (lp2 + (lp - lp2) * bright) * env(t, 0.0015, body);
    const th = Math.sin(TAU * hz * t * (1 - t * 0.8)) * thump * env(t, 0.002, 0.07);
    const cr = (n - lp) * crack * env(t, 0.0003, 0.006);
    tailLp += (n - tailLp) * 0.04;
    const tl = tailLp * tail * 0.8 * env(t, 0.03, 0.35) * (t > 0.06 ? 1 : t / 0.06);
    d[i] = b + th + cr + tl;
  }
  return normalize(d);
}

/** Explosión: estruendo grave, estallido, chasquido y golpe de 42 Hz (3 s). */
export function synthBoom(v = 0) {
  const R = rng(500 + v);
  const d = new Float32Array(SYNTH_RATE * 3);
  let lp = 0;
  let lp2 = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / SYNTH_RATE;
    const n = R();
    lp += (n - lp) * 0.08;
    lp2 += (lp - lp2) * 0.05;
    d[i] =
      lp2 * 3 * env(t, 0.004, 0.9) +
      lp * env(t, 0.001, 0.12) +
      (n - lp) * 0.6 * env(t, 0.0005, 0.015) +
      Math.sin(TAU * 42 * t) * env(t, 0.003, 0.25);
  }
  return normalize(d);
}

/** Cristal roto: chasquido agudo y 26 tintineos repartidos en el primer medio segundo. */
export function synthGlass(v = 0) {
  const R = rng(900 + v);
  const d = new Float32Array(Math.floor(SYNTH_RATE * 0.9));
  let lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / SYNTH_RATE;
    const n = R();
    lp += (n - lp) * 0.5;
    d[i] = (n - lp) * 0.9 * env(t, 0.0005, 0.05);
  }
  for (let k = 0; k < 26; k++) {
    const start = Math.floor(SYNTH_RATE * (0.01 + ((R() + 1) * 0.5) ** 2 * 0.55));
    const f = 2200 + (R() + 1) * 2600;
    const a = 0.15 + (R() + 1) * 0.15;
    for (let i = 0; i < SYNTH_RATE * 0.12 && start + i < d.length; i++) {
      const t = i / SYNTH_RATE;
      d[start + i] += Math.sin(TAU * f * t) * a * env(t, 0.0005, 0.025);
    }
  }
  return normalize(d);
}

/** Puerta: crujido de bisagra con vibración de "pega y suelta". */
export function synthCreak(v = 0) {
  const R = rng(300 + v);
  const len = 0.75;
  const d = new Float32Array(Math.floor(SYNTH_RATE * len));
  let phase = 0;
  let lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / SYNTH_RATE;
    const f = 150 + 90 * Math.sin(t * 5.5 + v) + 30 * Math.sin(t * 37);
    phase += f / SYNTH_RATE;
    const saw = (phase % 1) * 2 - 1;
    const stick = 0.6 + 0.4 * Math.sin(t * 60 + R() * 0.3);
    lp += (saw * stick - lp) * 0.25;
    d[i] = lp * Math.sin((Math.PI * t) / len) * 0.6;
  }
  return normalize(d);
}

/** Madera rota (puerta derribada): tres golpes y cuerpo de 95 Hz. */
export function synthWoodCrash(v = 0) {
  const R = rng(700 + v);
  const d = new Float32Array(Math.floor(SYNTH_RATE * 1.1));
  let lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / SYNTH_RATE;
    const n = R();
    lp += (n - lp) * 0.18;
    const hits =
      env(t, 0.001, 0.08) +
      (t > 0.32 ? 0.6 * env(t - 0.32, 0.001, 0.1) : 0) +
      (t > 0.55 ? 0.4 * env(t - 0.55, 0.001, 0.08) : 0);
    const body = Math.sin(TAU * 95 * t) * env(t, 0.002, 0.1);
    d[i] = lp * hits + body * 0.6 + (n - lp) * 0.3 * env(t, 0.0005, 0.02);
  }
  return normalize(d);
}

/** Golpe sordo (puñetazo, impacto cuerpo a cuerpo). */
export function synthThud(v = 0) {
  const R = rng(100 + v);
  const d = new Float32Array(Math.floor(SYNTH_RATE * 0.18));
  let lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / SYNTH_RATE;
    lp += (R() - lp) * 0.12;
    d[i] = lp * env(t, 0.001, 0.03) + Math.sin(TAU * (95 + v * 12) * t) * env(t, 0.002, 0.045);
  }
  return normalize(d);
}

/** Silbido de movimiento rápido (golpe al aire, lanzar una granada). */
export function synthSwoosh(v = 0) {
  const R = rng(200 + v);
  const len = 0.26;
  const d = new Float32Array(Math.floor(SYNTH_RATE * len));
  let lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / SYNTH_RATE;
    const k = 0.05 + 0.35 * Math.sin((Math.PI * t) / len);
    lp += (R() - lp) * k;
    d[i] = lp * Math.sin((Math.PI * t) / len) * 0.5;
  }
  return normalize(d);
}

/** Paso sobre tierra o pasto. */
export function synthStep(v = 0) {
  const R = rng(50 + v);
  const d = new Float32Array(Math.floor(SYNTH_RATE * 0.12));
  let lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / SYNTH_RATE;
    const n = R();
    lp += (n - lp) * 0.2;
    d[i] = lp * env(t, 0.002, 0.025) + (n - lp) * 0.15 * env(t, 0.001, 0.01);
  }
  return normalize(d);
}

/** Bucle sin costura: genera len + 0.5 s y funde lo que sobra con el principio. */
function loop(seconds, R, sample) {
  const n = Math.floor(SYNTH_RATE * seconds);
  const fade = Math.floor(SYNTH_RATE / 2);
  const raw = new Float32Array(n + fade);
  for (let i = 0; i < raw.length; i++) raw[i] = sample(i / SYNTH_RATE, R());
  const d = raw.slice(0, n);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    d[i] = raw[i] * k + raw[n + i] * (1 - k);
  }
  return normalize(d);
}

/** Viento con ráfagas (12 s en bucle). */
export function synthWindLoop() {
  let lp = 0;
  let lp2 = 0;
  return loop(12, rng(11), (t, n) => {
    const gust = 0.55 + 0.45 * Math.sin(t * 0.7) * Math.sin(t * 0.23 + 1);
    lp += (n - lp) * (0.02 + 0.03 * gust);
    lp2 += (lp - lp2) * 0.3;
    return lp2 * gust;
  });
}

/** Río Quindío: rumor de agua con burbujeo (8 s en bucle). */
export function synthRiverLoop() {
  let lp = 0;
  return loop(8, rng(12), (t, n) => {
    lp += (n - lp) * 0.35;
    const bub = Math.sin(t * (900 + 300 * Math.sin(t * 13))) * Math.max(0, Math.sin(t * 23 + Math.sin(t * 3) * 4)) * 0.08;
    return (n - lp) * 0.5 + lp * 0.4 + bub;
  });
}

/** Grillos en el pasto (6 s en bucle). */
export function synthCricketLoop() {
  return loop(6, rng(13), (t, n) => {
    const chirp = Math.max(0, Math.sin(t * TAU * 2.2));
    const pulse = Math.max(0, Math.sin(t * TAU * 32));
    const a = Math.sin(TAU * 4300 * t) * chirp * pulse;
    const b = Math.sin(TAU * 4900 * t) * Math.max(0, Math.sin(t * TAU * 1.7 + 2)) * pulse * 0.6;
    return (a + b) * 0.25 + n * 0.01;
  });
}

/** Canto de pájaro: unos silbidos que suben o bajan y a veces un trino. */
export function synthBirdCall(v = 0) {
  const R = rng(40 + v);
  const notes = 3 + Math.floor((R() + 1) * 2);
  const len = notes * 0.16 + 0.2;
  const d = new Float32Array(Math.floor(SYNTH_RATE * len));
  let phase = 0;
  for (let k = 0; k < notes; k++) {
    const f0 = 2400 + (R() + 1) * 1500;
    const f1 = f0 + R() * 1400;
    const trill = R() > 0.4;
    const start = Math.floor(SYNTH_RATE * k * 0.16);
    const dur = Math.floor(SYNTH_RATE * (0.08 + (R() + 1) * 0.03));
    for (let i = 0; i < dur && start + i < d.length; i++) {
      const t = i / dur;
      const f = (f0 + (f1 - f0) * t) * (trill ? 1 + 0.08 * Math.sin(i * 0.05) : 1);
      phase += f / SYNTH_RATE;
      d[start + i] += Math.sin(TAU * phase) * Math.sin(Math.PI * t);
    }
  }
  return normalize(d);
}

/** Recetas por nombre de banco: nombre -> [generador, número de variantes]. */
export const SYNTH_RECIPES = Object.freeze({
  boom: [synthBoom, 2],
  glass: [synthGlass, 3],
  creak: [synthCreak, 2],
  woodCrash: [synthWoodCrash, 2],
  thud: [synthThud, 3],
  swoosh: [synthSwoosh, 3],
  step: [synthStep, 4],
  bird: [synthBirdCall, 5]
});
