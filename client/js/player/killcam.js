// client/js/player/killcam.js
// Repetición al morir (killcam): los últimos segundos antes de la muerte, con quien te eliminó y tú como dobles
// (avatares aparte, animados con lo grabado en replayRecorder.js), en cámara lenta alrededor del disparo y con una
// cámara de cine:
//   1. 'lead': detrás del hombro de quien dispara, mirando hacia ti (velocidad normal);
//   2. 'slow': corte a un plano bajo que gira alrededor de la víctima, en cámara lenta, con un destello al impacto;
//   3. 'tail': la cámara sube y se aleja mostrando a los dos mientras caes.
// Mientras dura: barras de cine, viñeta, «REPETICIÓN», quién te eliminó con qué arma y a qué distancia. Espacio, clic
// o Escape la saltan. Al acabar se vuelve al espectador que ya seguía a quien te eliminó.

import * as THREE from 'three';
import { killcamTimeline } from './replayRecorder.js';
import { PLAYER_STATE } from '/shared/mapData.js';
import { VEHICLE_TYPES } from '/shared/vehicles.js';
import { createVehicleModel } from '../world/vehicleModels.js';

/** Vehículos que salen en la repetición: los que ocupan los dos y los que pasan a esta distancia de ellos (m). */
const VEHICLE_NEAR_M = 45;
const MAIN_ROTOR_RAD_S = 42;
const TAIL_ROTOR_RAD_S = 95;

const _cam = new THREE.Vector3();
const _look = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _lookGoal = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pivot = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

/** Interfaz de la repetición (DOM; los nombres van como texto, nunca como HTML). */
function createKillcamUi() {
  const style = document.createElement('style');
  style.textContent = `
    #killcam { position: fixed; inset: 0; pointer-events: none; z-index: 45; opacity: 0; transition: opacity .25s; }
    #killcam.on { opacity: 1; }
    body.killcam-on #hud-screen, body.killcam-on #damage-indicator, body.killcam-on #damage-flash,
    body.killcam-on #storm-vignette { visibility: hidden; }
    #killcam .kc-bar { position: absolute; left: 0; right: 0; height: 0; background: #000; transition: height .45s cubic-bezier(.2,.8,.2,1); }
    #killcam.on .kc-bar { height: 10.5vh; }
    #killcam .kc-top { top: 0; } #killcam .kc-bot { bottom: 0; }
    #killcam .kc-vig { position: absolute; inset: 0;
      background: radial-gradient(ellipse at center, rgba(0,0,0,0) 52%, rgba(10,0,0,.55) 100%); }
    #killcam .kc-flash { position: absolute; inset: 0; background: #fff; opacity: 0; }
    #killcam .kc-flash.go { animation: kcFlash .5s ease-out; }
    @keyframes kcFlash { 0% { opacity: .75 } 100% { opacity: 0 } }
    #killcam .kc-tag { position: absolute; top: calc(10.5vh + 18px); left: 28px; display: flex; gap: 10px; align-items: center;
      font: 800 15px/1 system-ui, sans-serif; letter-spacing: .32em; color: #fff; text-shadow: 0 2px 6px #000; }
    #killcam .kc-dot { width: 11px; height: 11px; border-radius: 50%; background: #ef4444; box-shadow: 0 0 12px #ef4444;
      animation: kcBlink 1s steps(2) infinite; }
    @keyframes kcBlink { 50% { opacity: .2 } }
    #killcam .kc-slow { position: absolute; top: calc(10.5vh + 18px); right: 28px; font: 800 13px/1 system-ui, sans-serif;
      letter-spacing: .28em; color: #fcd116; text-shadow: 0 2px 6px #000; opacity: 0; transition: opacity .2s; }
    #killcam .kc-slow.on { opacity: 1; }
    #killcam .kc-card { position: absolute; left: 50%; bottom: calc(10.5vh + 22px); transform: translate(-50%, 16px);
      min-width: 340px; padding: 12px 22px 12px 18px; display: flex; gap: 14px; align-items: center; opacity: 0;
      background: linear-gradient(90deg, rgba(185,28,28,.92), rgba(20,20,24,.88) 55%); border-left: 4px solid #fcd116;
      clip-path: polygon(0 0, 100% 0, calc(100% - 14px) 100%, 0 100%); transition: opacity .35s .15s, transform .35s .15s; }
    #killcam.on .kc-card { opacity: 1; transform: translate(-50%, 0); }
    #killcam .kc-skull { font-size: 30px; }
    #killcam .kc-k { font: 700 11px/1 system-ui, sans-serif; letter-spacing: .3em; color: #fecaca; }
    #killcam .kc-name { font: 900 24px/1.15 system-ui, sans-serif; color: #fff; text-transform: uppercase; }
    #killcam .kc-meta { font: 600 13px/1.2 system-ui, sans-serif; color: #e5e7eb; margin-top: 2px; }
    #killcam .kc-skip { position: absolute; right: 26px; bottom: calc(10.5vh + 22px); font: 600 12px/1 system-ui, sans-serif;
      color: rgba(255,255,255,.75); text-shadow: 0 1px 3px #000; }
    #killcam .kc-skip b { padding: 2px 7px; border: 1px solid rgba(255,255,255,.5); border-radius: 5px; margin-right: 6px; }
    #killcam .kc-prog { position: absolute; left: 0; bottom: 10.5vh; height: 3px; width: 0; background: #fcd116; }
  `;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'killcam';
  const el = (cls, parent = root, tag = 'div') => {
    const e = document.createElement(tag);
    e.className = cls;
    parent.appendChild(e);
    return e;
  };
  el('kc-vig');
  const flash = el('kc-flash');
  el('kc-bar kc-top');
  el('kc-bar kc-bot');
  const tag = el('kc-tag');
  el('kc-dot', tag);
  tag.appendChild(document.createTextNode('REPETICIÓN'));
  const slow = el('kc-slow');
  slow.textContent = 'CÁMARA LENTA';
  const card = el('kc-card');
  const skull = el('kc-skull', card);
  skull.textContent = '💀';
  const txt = el('kc-txt', card);
  const k = el('kc-k', txt);
  k.textContent = 'ELIMINADO POR';
  const name = el('kc-name', txt);
  const meta = el('kc-meta', txt);
  const skip = el('kc-skip');
  const kb = document.createElement('b');
  kb.textContent = 'Espacio';
  skip.append(kb, document.createTextNode('Saltar repetición'));
  const prog = el('kc-prog');
  document.body.appendChild(root);
  return {
    show(killerName, metaText) {
      name.textContent = killerName || 'Desconocido';
      meta.textContent = metaText || '';
      root.classList.add('on');
      document.body.classList.add('killcam-on');
    },
    hide() {
      root.classList.remove('on');
      document.body.classList.remove('killcam-on');
      slow.classList.remove('on');
    },
    setSlow(on) {
      slow.classList.toggle('on', on);
    },
    setProgress(k) {
      prog.style.width = `${Math.round(Math.max(0, Math.min(1, k)) * 1000) / 10}%`;
    },
    flash() {
      flash.classList.remove('go');
      void flash.offsetWidth; // reinicia la animación
      flash.classList.add('go');
    }
  };
}

/**
 * @param {{
 *   scene: THREE.Scene, camera: THREE.PerspectiveCamera, recorder: ReturnType<import('./replayRecorder.js').createReplayRecorder>,
 *   makeAvatar: (info: object) => any, groundAt: (x: number, z: number) => number,
 *   emitShot: (shot: object, muzzle: THREE.Vector3 | null) => void,
 *   rayDist?: (from: THREE.Vector3, dir: THREE.Vector3, max: number) => number | null,
 *   realVehicleRoot?: (id: string) => THREE.Object3D | null
 * }} deps  realVehicleRoot: el vehículo de verdad (se oculta mientras su doble sale en la repetición)  rayDist: distancia a la primera pared en esa dirección (o null), para que la cámara no la atraviese
 */
export function createKillcam({ scene, camera, recorder, makeAvatar, groundAt, emitShot, rayDist = null, realVehicleRoot = null }) {
  let ui = null;
  let st = null; // repetición en curso
  const fA = recorder.makeFrame();
  const fB = recorder.makeFrame();
  const shotsBuf = [];

  function makeGhost(id) {
    const info = recorder.info(id);
    if (!info) return null;
    const av = makeAvatar(info);
    if (!av) return null;
    av.setAnimationStride?.(1);
    av.root.traverse((o) => { if (o.isSprite) o.visible = false; }); // sin la placa del nombre
    scene.add(av.root);
    return av;
  }

  function poseGhost(av, f, dt, dead) {
    if (!av) return;
    av.root.position.set(f.x, f.y, f.z);
    av.root.rotation.set(0, f.yaw, 0);
    av.setWeapon?.(f.equipped);
    av.animate(f.phase, dead ? PLAYER_STATE.DEAD : f.state, f.equipped, f.pitch, f.mode, dt, f.sliding, f.crouch, f.healing, f.speed, -1);
  }

  const fV = recorder.makeFrame();

  /** Dobles de los vehículos de la escena: los que llevan a alguno de los dos o pasan cerca de ellos. */
  function makeVehicleGhosts(killerId, victimId, t0, t1) {
    const out = [];
    const step = 250;
    for (const vid of recorder.idsWithPrefix('veh:')) {
      const range = recorder.range(vid);
      const info = recorder.info(vid);
      if (!range || !info || range[1] < t0 || range[0] > t1 || !VEHICLE_TYPES[info.vehicleType]) continue;
      let used = false;
      for (let t = t0; t <= t1 && !used; t += step) {
        recorder.sample(vid, t, fV);
        for (const pid of [killerId, victimId]) {
          if (!recorder.sample(pid, t, fA)) continue;
          if (fA.veh === info.vehicleId || Math.hypot(fA.x - fV.x, fA.y - fV.y, fA.z - fV.z) < VEHICLE_NEAR_M) {
            used = true;
            break;
          }
        }
      }
      if (!used) continue;
      const root = createVehicleModel(info.vehicleType);
      scene.add(root);
      const real = realVehicleRoot?.(info.vehicleId) ?? null;
      if (real) real.visible = false;
      out.push({ vid, vehicleId: info.vehicleId, type: info.vehicleType, root, real });
    }
    return out;
  }

  /** Coloca un vehículo doble con su pose grabada en rt (ruedas, dirección y rotores como vehicles.js). */
  function poseVehicle(g, rt, rdt) {
    if (!recorder.sample(g.vid, rt, fV)) return;
    const r = g.root;
    r.position.set(fV.x, fV.y, fV.z);
    r.rotation.order = 'YXZ';
    r.rotation.set(-fV.pitch, fV.yaw, fV.roll);
    const parts = r.userData.parts;
    if (!parts) return;
    const wr = VEHICLE_TYPES[g.type].wheels[0]?.r || 0.4;
    for (const w of parts.wheels) w.rotation.x += (fV.speed * rdt) / wr;
    for (const p of parts.steerPivots) p.rotation.y = -fV.steer;
    if (parts.mainRotor) {
      parts.mainRotor.rotation.y += fV.rotor * MAIN_ROTOR_RAD_S * rdt;
      if (parts.tailRotor) parts.tailRotor.rotation.x += fV.rotor * TAIL_ROTOR_RAD_S * rdt;
      if (parts.rotorBlur) parts.rotorBlur.visible = fV.rotor > 0.7;
    }
    r.updateMatrixWorld(true);
  }

  /** El doble sentado: manos a los mandos de su vehículo doble (o se sueltan al bajar). */
  function seatGhost(av, f, vehicles) {
    const g = f?.veh ? vehicles.find((v) => v.vehicleId === f.veh) : null;
    av?.setVehicleSeat?.(g ? g.root : null, g?.type, f?.seat ?? -1);
  }

  function finish() {
    if (!st) return;
    for (const g of [st.killer, st.victim]) {
      if (!g) continue;
      g.root.removeFromParent();
      g.dispose?.();
    }
    for (const v of st.vehicles) {
      v.root.removeFromParent(); // el modelo comparte geometría y materiales con los de verdad: no se liberan
      if (v.real) v.real.visible = true;
    }
    camera.fov = st.savedFov;
    camera.updateProjectionMatrix();
    ui?.hide();
    window.removeEventListener('keydown', st.onKey, true);
    window.removeEventListener('mousedown', st.onKey, true);
    st = null;
  }

  return {
    /** Si hay una repetición en marcha. */
    get active() {
      return st !== null;
    },
    /** Para depurar: tramo, tiempo de la repetición y dónde están los dobles. */
    get debug() {
      return st
        ? { phase: st.phase, rt: st.rt - st.tl.tDeath, killer: st.killer.root.position.toArray(), victim: st.victim.root.position.toArray() }
        : null;
    },
    /** Ids de los jugadores reales que tapa la repetición (sus avatares vivos se ocultan mientras dura). */
    get hiddenIds() {
      return st ? st.ids : null;
    },

    /**
     * Empieza la repetición de tu muerte. false si no hay grabación suficiente (sin asesino, tormenta, caída...).
     * @param {{ victimId: string, killerId: string | null, killerName: string, weaponLabel?: string, tDeath: number }} o
     */
    start({ victimId, killerId, killerName, weaponLabel, tDeath }) {
      finish();
      if (!killerId || killerId === victimId) return false;
      const rk = recorder.range(killerId);
      const rv = recorder.range(victimId);
      if (!rk || !rv) return false;
      // El asesino tiene que estar grabado hasta la muerte y los dos al menos un segundo antes
      if (rk[1] < tDeath - 1500 || rv[1] < tDeath - 1500) return false;
      const first = Math.max(rk[0], rv[0]);
      if (tDeath - first < 1000) return false;
      const killer = makeGhost(killerId);
      const victim = makeGhost(victimId);
      if (!killer || !victim) {
        killer?.dispose?.();
        victim?.dispose?.();
        return false;
      }
      ui ??= createKillcamUi();
      const tl = killcamTimeline(tDeath, first);
      const vehicles = makeVehicleGhosts(killerId, victimId, tl.start, tl.end);
      recorder.sample(killerId, tDeath, fA);
      recorder.sample(victimId, tDeath, fB);
      const dist = Math.hypot(fA.x - fB.x, fA.y - fB.y, fA.z - fB.z);
      ui.show(killerName, [weaponLabel, `${Math.round(dist)} m`].filter(Boolean).join(' · '));
      st = {
        tl,
        rt: tl.start,
        killerId,
        victimId,
        killer,
        victim,
        vehicles,
        ids: new Set([killerId, victimId]),
        savedFov: camera.fov,
        fov: null,
        startedAt: performance.now(),
        phase: '',
        flashed: false,
        orbitA0: Math.atan2(fA.x - fB.x, fA.z - fB.z) + 1.15,
        dist,
        onKey: null
      };
      // Saltar: Espacio, Escape o clic (se consume para que no dispare ni abra menús)
      st.onKey = (e) => {
        if (e.type === 'keydown' && e.code !== 'Space' && e.code !== 'Escape' && e.code !== 'Enter') return;
        e.preventDefault();
        e.stopPropagation();
        finish();
      };
      window.addEventListener('keydown', st.onKey, true);
      window.addEventListener('mousedown', st.onKey, true);
      // Pose inicial sin saltos (unos pasos de animación para no empezar en pose T)
      recorder.sample(killerId, tl.start, fA);
      recorder.sample(victimId, tl.start, fB);
      for (const v of vehicles) poseVehicle(v, tl.start, 0);
      seatGhost(killer, fA, vehicles);
      seatGhost(victim, fB, vehicles);
      for (let i = 0; i < 6; i++) {
        poseGhost(killer, fA, 0.05, false);
        poseGhost(victim, fB, 0.05, false);
      }
      return true;
    },

    /** Para la repetición (p. ej. al volver a la sala). */
    stop: finish,

    /**
     * Avanza la repetición y coloca la cámara (después de la cámara del espectador, que queda tapada).
     * @param {number} dt s reales del fotograma
     * @returns {boolean} si sigue activa
     */
    update(dt) {
      if (!st) return false;
      const { tl } = st;
      // Tope de tiempo real (a muy pocos FPS la repetición se haría eterna)
      if (performance.now() - st.startedAt > 12000) {
        finish();
        return false;
      }
      const speed = tl.speedAt(st.rt);
      const prevRt = st.rt;
      st.rt = Math.min(tl.end, st.rt + dt * 1000 * speed);
      const rdt = (st.rt - prevRt) / 1000; // segundos de la repetición (cámara lenta = pasos pequeños)
      const dead = st.rt >= tl.tDeath;

      // Primero los vehículos: los conductores se agarran a los mandos ya colocados
      for (const v of st.vehicles) poseVehicle(v, st.rt, rdt);
      recorder.sample(st.killerId, st.rt, fA);
      recorder.sample(st.victimId, Math.min(st.rt, tl.tDeath), fB);
      seatGhost(st.killer, fA, st.vehicles);
      seatGhost(st.victim, dead ? null : fB, st.vehicles);
      poseGhost(st.killer, fA, rdt, false);
      poseGhost(st.victim, fB, rdt, dead);

      // Disparos de los dos en este tramo: trazadora y fogonazo desde la boca del arma del doble
      for (const s of recorder.shotsBetween(prevRt, st.rt, shotsBuf)) {
        const ghost = s.shooterId === st.killerId ? st.killer : s.shooterId === st.victimId ? st.victim : null;
        if (!ghost) continue;
        let muzzle = null;
        if (ghost.getMuzzleWorldPosition && s.origin) {
          _muzzle.set(s.origin.x, s.origin.y, s.origin.z);
          ghost.root.updateMatrixWorld(true);
          muzzle = ghost.getMuzzleWorldPosition(_muzzle, _muzzle, true) || _muzzle;
        }
        emitShot(s, muzzle);
      }
      if (dead && !st.flashed) {
        st.flashed = true;
        ui.flash();
      }

      // ---- Cámara ----
      const phase = tl.phaseAt(st.rt);
      const cut = phase !== st.phase;
      st.phase = phase;
      ui.setSlow(phase === 'slow');
      ui.setProgress((st.rt - tl.start) / (tl.end - tl.start));
      const kx = fA.x, ky = fA.y, kz = fA.z;
      const vx = fB.x, vy = fB.y, vz = fB.z;
      let fov = 55;
      if (phase === 'lead') {
        // Sobre el hombro derecho de quien dispara, en la línea hacia la víctima (salen los dos en el plano)
        let sy = vx - kx, cy = vz - kz;
        const hl = Math.hypot(sy, cy);
        if (hl > 0.5) { sy /= hl; cy /= hl; } else { sy = Math.sin(fA.yaw); cy = Math.cos(fA.yaw); }
        // En un vehículo, más atrás y más alto (que se vea el vehículo entero)
        const back = fA.veh ? 6.5 : 2.3;
        const side = fA.veh ? 1.6 : 0.8;
        _camGoal.set(kx - sy * back - cy * side, ky + (fA.veh ? 2.9 : 1.75), kz - cy * back + sy * side);
        _pivot.set(kx, ky + 1.6, kz);
        _lookGoal.set(vx, vy + 1.15, vz);
        fov = st.dist > 60 ? 38 : 52; // de lejos, un poco de zoom
      } else if (phase === 'slow') {
        // Plano bajo girando alrededor de la víctima (barrido de ~80° durante la cámara lenta)
        const u = (st.rt - tl.slowFrom) / (tl.slowTo - tl.slowFrom);
        const a = st.orbitA0 + u * 1.4;
        _camGoal.set(vx + Math.sin(a) * 3.1, vy + 0.95 + u * 0.25, vz + Math.cos(a) * 3.1);
        _pivot.set(vx, vy + 1.0, vz);
        _lookGoal.set(vx, vy + 1.05, vz);
        fov = 40 - u * 6;
      } else {
        // Grúa: sube y se aleja; si el que disparó está cerca, encuadra a los dos
        const u = Math.min(1, (st.rt - tl.slowTo) / (tl.end - tl.slowTo));
        const a = st.orbitA0 + 1.4 + u * 0.35;
        const r = 3.1 + u * 4.5;
        _camGoal.set(vx + Math.sin(a) * r, vy + 1.2 + u * 4.2, vz + Math.cos(a) * r);
        _pivot.set(vx, vy + 1.0, vz);
        const near = st.dist < 30 ? 0.35 : 0;
        _lookGoal.set(vx + (kx - vx) * near, vy + 0.6 + (ky - vy) * near, vz + (kz - vz) * near);
        fov = 48;
      }
      // Las paredes no se atraviesan: si hay una entre el protagonista y la cámara, la cámara se acerca
      if (rayDist) {
        _rayDir.subVectors(_camGoal, _pivot);
        const len = _rayDir.length();
        if (len > 1e-3) {
          _rayDir.divideScalar(len);
          const hit = rayDist(_pivot, _rayDir, len + 0.3);
          if (hit != null && hit < len + 0.3) _camGoal.copy(_pivot).addScaledVector(_rayDir, Math.max(0.6, hit - 0.35));
        }
      }
      // El suelo no se atraviesa
      const g = groundAt(_camGoal.x, _camGoal.z);
      if (Number.isFinite(g)) _camGoal.y = Math.max(_camGoal.y, g + 0.45);
      if (cut) {
        _cam.copy(_camGoal);
        _look.copy(_lookGoal);
      } else {
        const k = 1 - Math.exp(-7 * dt);
        _cam.lerp(_camGoal, k);
        _look.lerp(_lookGoal, k);
      }
      camera.position.copy(_cam);
      camera.lookAt(_look);
      // Un temblor corto al impacto
      if (dead && st.rt - tl.tDeath < 160) {
        _q.setFromAxisAngle(_fwd.set(0, 0, 1), (Math.random() - 0.5) * 0.035);
        camera.quaternion.multiply(_q);
      }
      // FOV propio (el espectador pone el suyo antes en cada fotograma)
      st.fov = st.fov == null || cut ? fov : st.fov + (fov - st.fov) * (1 - Math.exp(-6 * dt));
      if (camera.fov !== st.fov) {
        camera.fov = st.fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();

      if (st.rt >= tl.end) {
        finish();
        return false;
      }
      return true;
    }
  };
}
