// client/js/audio/sfxEngine.js
// Efectos grabados/procesados de todo lo que no es un disparo, sobre el SoundEngine (se mezcla en su prototipo como
// sampleBank.js; usa this.ctx, this.playSample, this._acquireVoiceSlot...). Qué suena y a qué nivel lo decide el
// registro puro sfxRegistry.js; aquí solo se agenda en Web Audio:
// - explosiones por su bus con compresor suave, con el retardo del sonido, fundido cercana/lejana y eco del valle
// - impactos de bala por material (y rebote), pasadas de bala cerca del oyente
// - vaina y mecanismo (bombeo, cerrojo) del disparo propio; recarga por fases que se corta al disparar o cambiar de arma
// - motores en bucle (dos fuentes por vehículo creadas una vez; cada fotograma solo mueve parámetros), frenadas,
//   derrapes y choques; curación en secuencia; anilla, cuchara y detonador; lanzadores
// Cada método devuelve false si sus muestras no cargaron (el llamador usa el sintetizador de siempre).

import { VOICE_PRIORITY, computeStereoPan } from './audio.js';
import {
  explosionProfile, explosionLayers, distanceGainDb, impactMaterial, impactSample, IMPACT_HEAR_M, IMPACT_CURVE,
  RICOCHET_CHANCE, FLYBY_M, flybySample, closestApproach, mechanismAfterShot,
  reloadEvents, ENGINE_LOOPS, engineLoopMix, newEngineMix, brakeTrigger, BRAKE_SMOOTH_TAU, healEvents, HEAL_HEAR_M, EXPLOSION_BUS_COMPRESSOR,
  EXPLOSION_BUS_GAIN, SFX_MIX, NO_PIN_EXPLOSIVES
} from './sfxRegistry.js';
import { planReload, MAG_RELOAD_PHASES } from '../../../shared/reloadPlan.js';
import { reloadFoley, MELEE_FLESH_THUD } from './weaponFoley.js';

/** Golpe del arma blanca según el material. */
const MELEE_HIT = { flesh: 'melee_hit', wood: 'melee_hit_wood', metal: 'melee_hit_metal', stone: 'melee_hit_metal' };
const LAUNCH = { rocket_launcher: ['launch_rocket', 1], javelin: ['launch_javelin', 1], mortar_60mm: ['launch_mortar', 1], tatuco: ['launch_mortar', 1.1] };
/** Como mucho tantos impactos del mismo arma en el mismo instante (perdigones de la escopeta). */
const MAX_IMPACTS_PER_TICK = 3;

export const sfxMethods = {
  /** Bus de explosiones: compresor suave -> ganancia de recuperación -> volumen de explosiones del menú. */
  _initSfxBuses() {
    if (!this.ctx || this._expBus) return;
    this._expBus = this.ctx.createGain();
    this._expComp = this._dynamics(EXPLOSION_BUS_COMPRESSOR, this.catGains.explosions || this.sfxGain, EXPLOSION_BUS_GAIN);
    this._expBus.connect(this._expComp);
  },

  /** Muestra con el nivel ya calculado por el registro (sin la atenuación por distancia de playSample). */
  _sfx(name, opts) {
    return this.playSample(name, { jitter: 0.04, lowpass: 0, ...opts, flat: true });
  },

  // ==================== EXPLOSIONES ====================

  _sfxExplosion(distance, data) {
    if (!this.samples) return false;
    const prof = explosionProfile(data);
    if (!this.hasSample(prof.near) && !this.hasSample(prof.far)) return false;
    const L = explosionLayers(distance, prof);
    if (!L) return true;
    // Una capa que hace falta aún no está decodificada (diferida: cohete, mortero, Claymore...): la explosión entera
    // por el camino de antes, nunca solo la lejana y el eco
    if ((L.near > 0 && !this.hasSample(prof.near)) || (L.far > 0 && !this.hasSample(prof.far))) return false;
    const now = this.ctx.currentTime;
    const pos = distance > 0.25 && data && Number.isFinite(data.x) ? data : null;
    const vol = SFX_MIX.explosion;
    const common = { distance, maxHear: prof.maxHear + 1, sourcePos: pos, pitch: prof.pitch, jitter: 0.03 };
    this._busOverride = this._expBus || null;
    const track = () => this._trackPending(this._lastSampleVoice);
    try {
      if (L.near > 0) {
        if (this._sfx(prof.near, { ...common, volume: vol * L.near, when: now + L.delay, lowpass: L.nearLowpass })) track();
        if (prof.extra && this._sfx(prof.extra, { ...common, volume: vol * L.near * 0.8, when: now + L.delay + 0.06, lowpass: L.nearLowpass })) track();
      }
      if (L.far > 0 && this._sfx(prof.far, { ...common, volume: vol * L.far, when: now + L.delay, lowpass: L.farLowpass })) track();
      // Eco del valle: llega de las laderas (sin dirección clara) y oscuro
      if (this._sfx(prof.echo, { ...common, sourcePos: null, volume: vol * L.echo.gain, when: now + L.echo.delay, lowpass: L.echo.lowpass, priority: VOICE_PRIORITY.FAR })) track();
    } finally {
      this._busOverride = null;
    }
    return true;
  },

  _sfxLaunch(weaponId, distance, sourcePos, when = 0) {
    const l = LAUNCH[weaponId];
    if (!l || !this.hasSample(l[0])) return false;
    return this.playSample(l[0], { volume: SFX_MIX.launch, pitch: l[1], distance, maxHear: 320, sourcePos, jitter: 0.03, when });
  },

  // ==================== IMPACTOS Y PASADAS DE BALA ====================

  /**
   * Bala (o arma blanca) que pega en `point`. hit: { flesh, water, tag, terrain } (ver sfxRegistry.impactMaterial).
   */
  playBulletImpact(weaponId, point, hit = null) {
    if (!this.ctx || this.muted || !point || !this.samples) return;
    const mat = impactMaterial(hit);
    const melee = weaponId === 'fists';
    const name = melee ? MELEE_HIT[mat] || impactSample(mat) : impactSample(mat);
    const d = Math.hypot(point.x - this.listenerX, (point.y ?? this.listenerY) - this.listenerY, point.z - this.listenerZ);
    if (d > IMPACT_HEAR_M || !this.hasSample(name)) return;
    const now = this.ctx.currentTime;
    if (this._impTick === now && this._impWeapon === weaponId) {
      if (++this._impCount > MAX_IMPACTS_PER_TICK) return;
    } else {
      this._impTick = now;
      this._impWeapon = weaponId;
      this._impCount = 1;
    }
    const g = 10 ** (distanceGainDb(d, IMPACT_CURVE) / 20);
    const lowpass = d > 15 ? Math.max(1500, Math.round((18000 * 15) / d)) : 0;
    const opts = { distance: d, maxHear: IMPACT_HEAR_M, sourcePos: point, lowpass, jitter: 0.06, priority: d < 8 ? VOICE_PRIORITY.LOCAL : null };
    this._sfx(name, { ...opts, volume: (melee ? SFX_MIX.melee : SFX_MIX.impact) * g });
    // Arma blanca en carne: además del corte, el golpe sordo del cuerpo
    if (melee && mat === 'flesh') {
      const [f0, f1, dur, vol] = MELEE_FLESH_THUD;
      this._playPunchOsc('sine', f0, f1, dur, vol * g, { when: now, attack: 0.003, distance: d, sourcePos: d > 0.25 ? point : null, priority: opts.priority });
    }
    const chance = RICOCHET_CHANCE[mat] || 0;
    if (!melee && chance && Math.random() < chance) this._sfx('ricochet', { ...opts, volume: SFX_MIX.ricochet * g, when: now + 0.006, jitter: 0.1 });
  },

  /**
   * Bala ajena que pasa cerca del oyente: chasquido (supersónica) o zumbido (subsónica) desde el punto de paso, en el
   * instante en que pasa: `flightTime` (s) es lo que tarda la bala de origin a end (la trazadora va igual, effects.js).
   */
  playBulletFlyby(weaponId, origin, end, flightTime = 0) {
    if (!this.ctx || this.muted || !origin || !end || !this.samples || weaponId === 'fists') return;
    const ca = closestApproach(origin, end, { x: this.listenerX, y: this.listenerY, z: this.listenerZ });
    if (ca.dist > FLYBY_M || ca.t <= 0.001 || ca.t >= 0.999) return;
    const name = flybySample(weaponId);
    const p = { x: origin.x + (end.x - origin.x) * ca.t, y: origin.y + (end.y - origin.y) * ca.t, z: origin.z + (end.z - origin.z) * ca.t };
    const g = 10 ** (distanceGainDb(ca.dist, { ref: 0.6, k: 1 }) / 20);
    const when = flightTime > 0 ? this.ctx.currentTime + ca.t * flightTime : 0;
    this._sfx(name, { volume: SFX_MIX.flyby * g, distance: ca.dist + 0.3, maxHear: FLYBY_M + 1, sourcePos: p, jitter: 0.05, priority: VOICE_PRIORITY.LOCAL, when });
  },

  // ==================== DISPARO PROPIO: VAINA, MECANISMO, RECARGA ====================

  /**
   * Disparo propio (suena en el fotograma del clic, main.js -> onShotFx): el mecanismo (bombeo, cerrojo), sin vaina. NO corta la recarga:
   * puede haber empezado ya una recarga nueva (mortero, recarga automática al vaciar); la corta el
   * juego con cancelReload() donde deja de recargar (client/js/player/weapons.js).
   */
  _sfxOwnShot(weaponId) {
    if (!this.samples) return;
    const now = this.ctx.currentTime;
    const mech = mechanismAfterShot(weaponId);
    if (mech) this._sfx(mech.name, { volume: SFX_MIX.mech, when: now + mech.delay, jitter: 0.02, priority: VOICE_PRIORITY.LOCAL });
    // Sin vaina cayendo al suelo tras cada disparo: no aportaba y ensuciaba la mezcla (casingSample queda para quien la quiera)
  },

  /**
   * Recarga por fases (shared/reloadPlan.js): cada pieza cuando la mano la hace. Sin arma = fin de la recarga: si la
   * secuencia ya sonó, no se repite el clic. Devuelve false si no hay muestras.
   */
  _sfxReload(weaponId, plan) {
    if (!this.samples) return false;
    const now = this.ctx.currentTime;
    if (!weaponId) return now < (this._reloadSeqEnd || 0) + 0.8;
    const p = plan || planReload(weaponId, 1, 30);
    const events = reloadEvents(weaponId, p);
    if (!events.length || !events.every((e) => this.hasSample(e.name))) return false;
    this._sfxCancelReload();
    this._reloadVoices ??= [];
    for (const e of events) {
      this._lastSampleVoice = null;
      this._sfx(e.name, { volume: SFX_MIX.reload, when: now + e.t, jitter: 0.03, priority: VOICE_PRIORITY.LOCAL });
      if (this._lastSampleVoice) this._reloadVoices.push(this._lastSampleVoice);
    }
    // Manos y ropa entre las piezas, y el cargador gastado al suelo en la recarga en vacío (weaponFoley.reloadFoley)
    const foley = reloadFoley(weaponId, p, MAG_RELOAD_PHASES[p.kind] || null, this._groundSurface || 'grass');
    for (const f of foley) {
      if (!this.hasSample(f.name)) continue;
      this._lastSampleVoice = null;
      this._sfx(f.name, { volume: f.volume, pitch: f.pitch || 1, when: now + f.t, jitter: 0.06 });
      if (this._lastSampleVoice) this._reloadVoices.push(this._lastSampleVoice);
    }
    this._reloadSeqEnd = now + p.durationMs / 1000;
    return true;
  },

  /**
   * Corta la recarga en curso: el juego la llama donde deja de recargar (cambio de arma, escopeta que dispara, curarse,
   * soltar el arma, morir, subir a un vehículo, empezar partida).
   */
  cancelReload() {
    if (this.ctx) this._sfxCancelReload();
  },

  /** Voz agendada a futuro (explosión retardada, eco): se guarda para pararla al salir o empezar partida. */
  _trackPending(v) {
    if (!v || v.ended) return;
    const list = (this._pendingVoices ??= []);
    const now = this.ctx.currentTime;
    // Fuera las que ya terminaron (lista corta: unas pocas explosiones a la vez)
    let w = 0;
    for (let i = 0; i < list.length; i++) if (!list[i].ended && list[i].endTime > now) list[w++] = list[i];
    list.length = w;
    list.push(v);
  },

  /** Salir de la partida o empezar otra: calla explosiones y ecos pendientes, curación (la propia y la de los demás) y recarga. */
  stopPendingSfx() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const v of this._pendingVoices || []) this._silenceVoice(v, now);
    if (this._pendingVoices) this._pendingVoices.length = 0;
    this._sfxCancelReload();
    this.stopBandaging();
    for (const id of [...(this._remoteHeal?.keys() || [])]) this.endHealAt(id, false);
  },

  _sfxCancelReload() {
    const list = this._reloadVoices;
    if (!list || !list.length) return;
    const now = this.ctx.currentTime;
    for (const v of list) this._silenceVoice(v, now);
    list.length = 0;
    this._reloadSeqEnd = 0;
  },

  // ==================== EXPLOSIVOS ====================

  /** Anilla fuera y, enseguida, la cuchara que salta (true también si el explosivo no tiene anilla: no suena nada). */
  _sfxPin(type = null) {
    if (type && NO_PIN_EXPLOSIVES.includes(type)) return true;
    if (!this.samples) return false;
    const name = this.hasSample('pin_pull') ? 'pin_pull' : 'grenade_pin';
    if (!this.playSample(name, { volume: SFX_MIX.pin, jitter: 0.05, priority: VOICE_PRIORITY.LOCAL })) return false;
    this.playSample('spoon_release', { volume: SFX_MIX.pin, when: this.ctx.currentTime + 0.28, jitter: 0.05, priority: VOICE_PRIORITY.LOCAL });
    return true;
  },

  /** Detonador del C4 (el propio, o el de otro jugador cerca con distancia y posición). */
  playDetonatorClick(distance = 0, sourcePos = null) {
    if (!this.ctx || this.muted) return;
    if (this.playSample('detonator_click', { volume: SFX_MIX.detonator, distance, maxHear: 25, sourcePos, jitter: 0.04, priority: distance < 1 ? VOICE_PRIORITY.LOCAL : null })) return;
    this.playGrenadePin();
  },

  // ==================== VEHÍCULOS ====================

  /**
   * Motor en bucle (ver ENGINE_LOOPS). dt: paso del fotograma del juego (s); sin él, el del reloj de audio. Devuelve
   * false si no hay bucles para ese tipo.
   */
  _sfxEngine(id, type, speed, load, pos, dt = null) {
    const cfg = ENGINE_LOOPS[type];
    if (!this.samples || !cfg || !this.hasSample(cfg.names.low) || !this.hasSample(cfg.names.high)) return false;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dist = Math.hypot(pos.x - this.listenerX, (pos.y || 0) - this.listenerY, pos.z - this.listenerZ);
    const near = Math.max(0, 1 - dist / cfg.hearM);
    this._engineLoops ??= new Map();
    let v = this._engineLoops.get(id);
    if (!v) {
      if (near <= 0) return true;
      const mk = (name) => {
        const s = ctx.createBufferSource();
        s.buffer = this.samples.get(name)[0];
        s.loop = true;
        const g = ctx.createGain();
        g.gain.value = 0;
        s.connect(g);
        return { s, g, trim: this.sampleGains?.get(name) ?? 1 };
      };
      const low = mk(cfg.names.low);
      const high = mk(cfg.names.high);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.7;
      const out = ctx.createGain();
      out.gain.value = 0;
      low.g.connect(filter);
      high.g.connect(filter);
      filter.connect(out);
      const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      const bus = this.catGains.world || this.sfxGain;
      if (pan) {
        out.connect(pan);
        pan.connect(bus);
      } else out.connect(bus);
      for (const l of [low, high]) l.s.start(now, Math.random() * (l.s.buffer.duration || 0));
      v = { low, high, filter, out, pan, seen: now, lastT: now, brakeAt: 0, mix: newEngineMix(), smooth: Math.abs(speed || 0), prevSmooth: Math.abs(speed || 0) };
      this._engineLoops.set(id, v);
    }
    v.seen = now;
    const m = engineLoopMix(type, speed, load, v.mix);
    v.low.s.playbackRate.setTargetAtTime(m.low.rate, now, 0.06);
    v.high.s.playbackRate.setTargetAtTime(m.high.rate, now, 0.06);
    v.low.g.gain.setTargetAtTime(m.low.gain * v.low.trim, now, 0.08);
    v.high.g.gain.setTargetAtTime(m.high.gain * v.high.trim, now, 0.08);
    v.filter.frequency.setTargetAtTime(m.cutoff * (0.45 + 0.55 * near), now, 0.08);
    v.out.gain.setTargetAtTime(this.muted ? 0 : SFX_MIX.engine * m.level * near * near, now, 0.08);
    if (v.pan) {
      v.pan.pan.setTargetAtTime(computeStereoPan(this.listenerX, this.listenerZ, this.listenerYaw, pos.x, pos.z, this.cfg.spatialNearRefDist, this.cfg.maxPanAbs), now, 0.05);
    }
    // Frenazo: chirrido y arrastre de las llantas (no en el helicóptero), sobre la velocidad suavizada (la de los
    // remotos llega a escalones con cada snapshot) y con el paso del fotograma del juego
    const step = dt > 0 ? dt : now - v.lastT;
    v.lastT = now;
    // Un choque (caída brusca de un fotograma) no es una frenada
    if (Math.abs(v.lastSpeed ?? speed) - Math.abs(speed || 0) >= 5) v.brakeAt = now + 0.9;
    v.lastSpeed = speed;
    if (type !== 'helicopter' && step > 0) {
      v.prevSmooth = v.smooth;
      v.smooth += (Math.abs(speed || 0) - v.smooth) * Math.min(1, step / BRAKE_SMOOTH_TAU);
      if (now >= v.brakeAt && brakeTrigger(v.prevSmooth, v.smooth, step)) {
        v.brakeAt = now + 0.9;
        this.playSample('veh_brake', { volume: SFX_MIX.brake * near, distance: dist, maxHear: cfg.hearM, sourcePos: pos, jitter: 0.05 });
      }
    }
    return true;
  },

  /** Apaga los bucles de motor que no se actualizaron hace maxAgeSec. */
  _sfxPruneEngines(maxAgeSec = 0.25) {
    if (!this.ctx || !this._engineLoops) return;
    const now = this.ctx.currentTime;
    for (const [id, v] of this._engineLoops) {
      if (now - v.seen <= maxAgeSec) continue;
      v.out.gain.setTargetAtTime(0, now, 0.05);
      for (const l of [v.low, v.high]) {
        try {
          l.s.stop(now + 0.3);
        } catch {
          // ya detenida
        }
      }
      this._engineLoops.delete(id);
    }
  },

  _sfxSkid(intensity, distance, sourcePos) {
    if (!this.hasSample('veh_skid')) return false;
    const now = this.ctx.currentTime;
    if (now - (this._lastSkidAt ?? -9) < 0.45) return true;
    this._lastSkidAt = now;
    return this.playSample('veh_skid', { volume: SFX_MIX.skid * Math.min(1, 0.4 + 0.6 * intensity), distance, maxHear: 120, sourcePos, jitter: 0.06 });
  },

  _sfxCrash(strength, distance, sourcePos) {
    if (!this.hasSample('veh_crash')) return false;
    return this.playSample('veh_crash', { volume: SFX_MIX.crash * Math.min(1, 0.35 + strength / 20), distance, maxHear: 170, sourcePos, jitter: 0.05 });
  },

  // ==================== CURACIÓN ====================

  /**
   * Secuencia de curarse (sfxRegistry.healEvents = la de la animación). Sin `sourcePos`, la propia; con ella, la de
   * otro jugador a `distance` m (sus voces van a `voices`).
   */
  _sfxHeal(itemType, durationMs, distance = 0, sourcePos = null, voices = this.activeBandageVoices) {
    const events = healEvents(itemType === 'bandage' ? 'bandage' : 'medkit', durationMs);
    if (!this.samples || !events.every((e) => this.hasSample(e.name))) return false;
    const now = this.ctx.currentTime;
    const at = sourcePos ? { distance, maxHear: HEAL_HEAR_M, sourcePos } : { priority: VOICE_PRIORITY.LOCAL };
    for (const e of events) {
      this._lastSampleVoice = null;
      this.playSample(e.name, { volume: SFX_MIX.heal, when: now + e.t, jitter: 0.08, ...at });
      if (this._lastSampleVoice) voices.push(this._lastSampleVoice);
    }
    return true;
  },

  /**
   * Otro jugador se cura (o deja de curarse: playHealAt(id, null)) cerca: su secuencia desde su posición, al empezar
   * su animación (network.js), así suena sincronizada con lo que se ve.
   * @param {string} id
   * @param {string | null} itemType
   * @param {number} [durationMs]
   * @param {number} [distance]
   * @param {{ x: number, y: number, z: number }} [sourcePos]
   */
  playHealAt(id, itemType, durationMs = 2000, distance = 0, sourcePos = null) {
    this._remoteHeal ??= new Map();
    const prev = this._remoteHeal.get(id);
    if (prev) {
      const now = this.ctx ? this.ctx.currentTime : 0;
      for (const v of prev) this._silenceVoice(v, now);
      this._remoteHeal.delete(id);
    }
    if (!itemType || !this.ctx || this.muted || !(distance <= HEAL_HEAR_M)) return;
    const voices = [];
    if (this._sfxHeal(itemType, durationMs, distance, sourcePos, voices)) this._remoteHeal.set(id, voices);
  },

  /**
   * Otro jugador deja de curarse: si curó (done), lo que ya suena acaba solo (la tela de guardar no se corta); si la
   * cortó, muere o se va, se calla. En los dos casos se olvida su entrada.
   * @param {string} id
   * @param {boolean} [done]
   */
  endHealAt(id, done = false) {
    const prev = this._remoteHeal?.get(id);
    if (!prev) return;
    this._remoteHeal.delete(id);
    if (done) return;
    const now = this.ctx ? this.ctx.currentTime : 0;
    for (const v of prev) this._silenceVoice(v, now);
  }
};
