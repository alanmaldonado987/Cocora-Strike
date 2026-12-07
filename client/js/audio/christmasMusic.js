// client/js/audio/christmasMusic.js
// Música navideña alrededor del árbol gigante de la Plaza de Salento (map.christmasTree). Sintetizada en tiempo real
// con Web Audio (sin archivos): caja de música para la melodía, un bajo suave con la quinta y cascabeles de trineo.
// Villancicos de dominio público: «Jingle Bells» (J. Pierpont, 1857), «Noche de paz» (F. X. Gruber, 1818),
// «We Wish You a Merry Christmas» y «Deck the Halls» (tradicionales).
// - Suena a todo volumen cerca del árbol y se apaga con la distancia; lejos no programa notas (cero costo).
// - Va por el bus de ambiente (su volumen en Ajustes) y con paneo estéreo hacia el árbol.
// - Planificador con anticipación sobre el reloj del AudioContext: las notas no tiemblan con los fotogramas.

import { computeStereoPan } from './audio.js';

/** Distancias (m): volumen pleno hasta NEAR, nada desde FAR. */
const NEAR = 30;
const FAR = 175;
/** Volumen general de la música (antes del bus de ambiente). */
const LEVEL = 0.65;
/** Cuánto se programa por adelantado (s). */
const AHEAD = 0.3;

// Notas MIDI: C4 = 60
const N = { B3: 59, C4: 60, D4: 62, E4: 64, F4: 65, Fs4: 66, G4: 67, A4: 69, B4: 71, C5: 72, D5: 74, E5: 76, F5: 77, G5: 79 };
const R = { C: 48, D: 50, E: 52, F: 53, G: 43, A: 45, B: 47 };

/**
 * Canciones: melodía [nota, tiempos], acordes [raíz, tiempos], pulso (s por tiempo) y cascabeles.
 * @type {Array<{ name: string, beat: number, bells: boolean, melody: Array<[number, number]>, chords: Array<[number, number]> }>}
 */
const SONGS = [
  {
    name: 'Jingle Bells',
    beat: 0.36,
    bells: true,
    melody: (() => {
      const a = [
        [N.E5, 1], [N.E5, 1], [N.E5, 2], [N.E5, 1], [N.E5, 1], [N.E5, 2],
        [N.E5, 1], [N.G5, 1], [N.C5, 1.5], [N.D5, 0.5], [N.E5, 4],
        [N.F5, 1], [N.F5, 1], [N.F5, 1.5], [N.F5, 0.5], [N.F5, 1], [N.E5, 1], [N.E5, 1], [N.E5, 0.5], [N.E5, 0.5]
      ];
      return [
        ...a, [N.E5, 1], [N.D5, 1], [N.D5, 1], [N.E5, 1], [N.D5, 2], [N.G5, 2],
        ...a, [N.G5, 1], [N.G5, 1], [N.F5, 1], [N.D5, 1], [N.C5, 4]
      ];
    })(),
    chords: [
      [R.C, 16], [R.F, 4], [R.C, 4], [R.D, 4], [R.G, 4],
      [R.C, 16], [R.F, 4], [R.C, 4], [R.G, 4], [R.C, 4]
    ]
  },
  {
    name: 'Noche de paz',
    beat: 0.42,
    bells: false,
    melody: [
      [N.G4, 1.5], [N.A4, 0.5], [N.G4, 1], [N.E4, 3], [N.G4, 1.5], [N.A4, 0.5], [N.G4, 1], [N.E4, 3],
      [N.D5, 2], [N.D5, 1], [N.B4, 3], [N.C5, 2], [N.C5, 1], [N.G4, 3],
      [N.A4, 2], [N.A4, 1], [N.C5, 1.5], [N.B4, 0.5], [N.A4, 1], [N.G4, 1.5], [N.A4, 0.5], [N.G4, 1], [N.E4, 3],
      [N.A4, 2], [N.A4, 1], [N.C5, 1.5], [N.B4, 0.5], [N.A4, 1], [N.G4, 1.5], [N.A4, 0.5], [N.G4, 1], [N.E4, 3],
      [N.D5, 2], [N.D5, 1], [N.F5, 1.5], [N.D5, 0.5], [N.B4, 1], [N.C5, 3], [N.E5, 3],
      [N.C5, 1.5], [N.G4, 0.5], [N.E4, 1], [N.G4, 1.5], [N.F4, 0.5], [N.D4, 1], [N.C4, 6]
    ],
    chords: [
      [R.C, 12], [R.G, 6], [R.C, 6], [R.F, 6], [R.C, 6], [R.F, 6], [R.C, 6], [R.G, 6], [R.C, 9], [R.G, 3], [R.C, 6]
    ]
  },
  {
    name: 'We Wish You a Merry Christmas',
    beat: 0.4,
    bells: true,
    melody: [
      [N.D4, 1],
      [N.G4, 1], [N.G4, 0.5], [N.A4, 0.5], [N.G4, 0.5], [N.Fs4, 0.5], [N.E4, 1], [N.E4, 1], [N.E4, 1],
      [N.A4, 1], [N.A4, 0.5], [N.B4, 0.5], [N.A4, 0.5], [N.G4, 0.5], [N.Fs4, 1], [N.D4, 1], [N.D4, 1],
      [N.B4, 1], [N.B4, 0.5], [N.C5, 0.5], [N.B4, 0.5], [N.A4, 0.5], [N.G4, 1], [N.E4, 1], [N.D4, 0.5], [N.D4, 0.5],
      [N.E4, 1], [N.A4, 1], [N.Fs4, 1], [N.G4, 3]
    ],
    chords: [[R.G, 1], [R.G, 3], [R.C, 3], [R.A, 3], [R.D, 3], [R.B, 3], [R.E, 3], [R.C, 1.5], [R.D, 1.5], [R.G, 3]]
  },
  {
    name: 'Deck the Halls',
    beat: 0.34,
    bells: false,
    melody: (() => {
      const line = [
        [N.G4, 1.5], [N.F4, 0.5], [N.E4, 1], [N.D4, 1], [N.C4, 1], [N.D4, 1], [N.E4, 1], [N.C4, 1],
        [N.D4, 0.5], [N.E4, 0.5], [N.F4, 0.5], [N.D4, 0.5], [N.E4, 1.5], [N.D4, 0.5], [N.C4, 1], [N.B3, 1], [N.C4, 2]
      ];
      return [...line, ...line].map(([n, b]) => [n + 12, b]);
    })(),
    chords: [[R.C, 8], [R.G, 4], [R.C, 4], [R.C, 8], [R.G, 4], [R.C, 4]]
  }
];

/** Silencio entre canciones (tiempos). */
const GAP_BEATS = 4;

const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

/** Convierte una canción en eventos con tiempo absoluto (en tiempos desde el inicio). */
function songEvents(song) {
  const ev = [];
  let t = 0;
  for (const [n, b] of song.melody) {
    ev.push({ t, kind: 'note', midi: n, dur: b });
    t += b;
  }
  const len = t;
  t = 0;
  for (const [root, b] of song.chords) {
    ev.push({ t, kind: 'bass', midi: root, dur: b });
    t += b;
  }
  if (song.bells) for (let b = 0; b < len; b += 0.5) ev.push({ t: b, kind: 'bell', accent: b % 1 === 0 });
  ev.sort((a, b) => a.t - b.t);
  return { ev, len };
}

const SCORES = SONGS.map((s) => ({ ...s, ...songEvents(s) }));

export class ChristmasMusic {
  /** @param {import('./audio.js').SoundEngine} audio */
  constructor(audio) {
    this.audio = audio;
    this.bus = null;
    this.pan = null;
    this.song = 0;
    this.index = 0;
    this.songStart = 0;
    this.playing = false;
    this.level = 0;
  }

  _ensureNodes() {
    const ctx = this.audio.ctx;
    if (!ctx || !this.audio.ambienceGain) return false;
    if (this.bus) return true;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (this.pan) {
      this.bus.connect(this.pan);
      this.pan.connect(this.audio.ambienceGain);
    } else this.bus.connect(this.audio.ambienceGain);
    return true;
  }

  /**
   * Llamar cada fotograma.
   * @param {boolean} inGame
   * @param {{ x: number, y: number, z: number } | null | undefined} tree
   */
  update(inGame, tree) {
    const a = this.audio;
    if (!a.ctx || !tree) return;
    const dist = Math.hypot((a.listenerX ?? 0) - tree.x, (a.listenerZ ?? 0) - tree.z);
    const t = Math.max(0, Math.min(1, (FAR - dist) / (FAR - NEAR)));
    const target = inGame ? LEVEL * t * t : 0;
    if (!this.playing && target <= 0.001) return;
    if (!this._ensureNodes()) return;
    const now = a.ctx.currentTime;
    if (Math.abs(target - this.level) > 0.002) {
      this.bus.gain.setTargetAtTime(target, now, 0.25);
      this.level = target;
    }
    if (this.pan) {
      const p = computeStereoPan(a.listenerX, a.listenerZ, a.listenerYaw, tree.x, tree.z, 40) * 0.55;
      this.pan.pan.setTargetAtTime(p, now, 0.1);
    }
    if (!this.playing) {
      if (target <= 0.001) return;
      this.playing = true;
      this.index = 0;
      this.songStart = now + 0.1;
    } else if (target <= 0.001) {
      // Lejos: deja de programar (lo ya programado se apaga con el fundido del bus); al volver, empieza otra canción
      this.playing = false;
      this.song = (this.song + 1) % SCORES.length;
      return;
    }
    this._schedule(now);
  }

  _schedule(now) {
    for (let guard = 0; guard < 256; guard++) {
      const score = SCORES[this.song];
      if (this.index >= score.ev.length) {
        // Siguiente canción tras una pausa
        this.songStart += (score.len + GAP_BEATS) * score.beat;
        this.song = (this.song + 1) % SCORES.length;
        this.index = 0;
        continue;
      }
      const e = score.ev[this.index];
      const when = this.songStart + e.t * score.beat;
      if (when > now + AHEAD) return;
      this.index++;
      if (when < now - 0.05) continue; // atrasado (pestaña en segundo plano): se salta
      const at = Math.max(now, when);
      if (e.kind === 'note') this._musicBox(at, hz(e.midi), e.dur * score.beat);
      else if (e.kind === 'bass') this._bass(at, hz(e.midi), e.dur * score.beat);
      else this._sleighBell(at, e.accent);
    }
  }

  /** Caja de música / celesta: fundamental con un parcial agudo que se apaga rápido. */
  _musicBox(t, f, dur) {
    const ctx = this.audio.ctx;
    const g = ctx.createGain();
    const len = Math.min(2.4, 0.6 + dur * 1.8);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.connect(this.bus);
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = f;
    o1.connect(g);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.35, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    g2.connect(g);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f * 4.01;
    o2.connect(g2);
    // Un poco de campana (parcial inarmónico)
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.12, t);
    g3.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    g3.connect(g);
    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.value = f * 2.76;
    o3.connect(g3);
    for (const o of [o1, o2, o3]) {
      o.start(t);
      o.stop(t + len + 0.05);
    }
    o1.onended = () => g.disconnect();
  }

  /** Bajo suave (triángulo) con la quinta, sostenido el largo del acorde. */
  _bass(t, f, dur) {
    const ctx = this.audio.ctx;
    const g = ctx.createGain();
    const len = Math.max(0.3, dur * 0.95);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.11, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.03, t + len * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    g.connect(lp);
    lp.connect(this.bus);
    const oscs = [];
    for (const [ratio, vol] of [[1, 1], [1.5, 0.45], [2, 0.3]]) {
      const og = ctx.createGain();
      og.gain.value = vol;
      og.connect(g);
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f * ratio;
      o.connect(og);
      o.start(t);
      o.stop(t + len + 0.05);
      oscs.push(o);
    }
    oscs[0].onended = () => lp.disconnect();
  }

  /** Cascabeles de trineo: un golpe de ruido agudo y brillante. */
  _sleighBell(t, accent) {
    const a = this.audio;
    if (!a.noiseBuffer) return;
    const ctx = a.ctx;
    const src = ctx.createBufferSource();
    src.buffer = a.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const bp = ctx.createBiquadFilter();
    bp.type = 'peaking';
    bp.frequency.value = 9000;
    bp.gain.value = 8;
    const g = ctx.createGain();
    const peak = accent ? 0.09 : 0.05;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    src.connect(hp);
    hp.connect(bp);
    bp.connect(g);
    g.connect(this.bus);
    const off = Math.random() * Math.max(0, a.noiseBuffer.duration - 0.3);
    src.start(t, off, 0.2);
    src.onended = () => g.disconnect();
  }
}
