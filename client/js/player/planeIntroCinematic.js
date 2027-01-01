// client/js/player/planeIntroCinematic.js
// Cinemática 3D en tiempo real al entrar al avión (estilo Warzone, 4.2 s):
//   1. Acercamiento exterior tres cuartos viendo la aeronave (AC-130J o CH-47F) sobre el mapa real;
//   2. Recorrido entrando por la rampa trasera hacia la bodega con los jugadores reales sentados;
//   3. Empalme suave hacia la cámara interactiva `cabin_third`.
// No bloquea la carga ni cambia la simulación: es puramente visual y se salta al instante con Espacio o Escape.

import * as THREE from 'three';
import { PLAYER_STATE } from '../../../shared/config.js';

/** Suavizado cúbico (0..1) equivalente a `viewBlendEase` (camera.js) sin arrastrar imports de navegador. */
function easeSmooth(u) {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

/** Duración total de la intro del avión (s). */
export const PLANE_INTRO_DURATION_S = 4.2;
/** Si el jugador entró a la partida más tarde de esto en el vuelo, la intro se omite (s). */
export const PLANE_INTRO_MAX_ELAPSED_S = 2.0;

/** Fin de cada tramo (s). */
const SHOT_EXTERIOR_END_S = 1.65;
const SHOT_RAMP_END_S = 3.2;

/**
 * Coordenadas en el marco local de cada aeronave: el morro apunta a +Z y la rampa trasera queda hacia -Z.
 * Las posiciones están calibradas con `ac130Transport.js` y `ch47Transport.js` para no atravesar el casco.
 */
export const PLANE_INTRO_SHOTS = Object.freeze({
  ac130: Object.freeze({
    extFrom: Object.freeze([19.5, 4.8, 17.5]),
    extTo: Object.freeze([13.0, 2.0, -9.5]),
    extLookFrom: Object.freeze([0, 0.5, 2.5]),
    extLookTo: Object.freeze([0, 0.2, -1.5]),
    rampFrom: Object.freeze([0.55, 0.55, -14.8]),
    rampTo: Object.freeze([0.15, 0.62, -3.4]),
    rampLookFrom: Object.freeze([0, 0.25, 2.0]),
    rampLookTo: Object.freeze([0, 0.42, 4.0]),
    cabinDefault: Object.freeze([0, 0.48, 1.85]),
    cabinLookZ: -12
  }),
  ch47: Object.freeze({
    extFrom: Object.freeze([16.5, 4.2, 15.0]),
    extTo: Object.freeze([10.5, 1.8, -8.5]),
    extLookFrom: Object.freeze([0, 0.6, 2.0]),
    extLookTo: Object.freeze([0, 0.2, -1.2]),
    rampFrom: Object.freeze([0.4, 0.45, -13.2]),
    rampTo: Object.freeze([0.1, 0.55, -2.8]),
    rampLookFrom: Object.freeze([0, 0.2, 2.0]),
    rampLookTo: Object.freeze([0, 0.35, 3.8]),
    cabinDefault: Object.freeze([0, 0.45, 1.65]),
    cabinLookZ: -12
  })
});

const _camWorld = new THREE.Vector3();
const _lookWorld = new THREE.Vector3();
const _sample = {
  posX: 0, posY: 0, posZ: 0,
  lookX: 0, lookY: 0, lookZ: 0,
  fov: 62,
  view: 'open',
  progress: 0,
  done: false
};

const lerp = (a, b, u) => a + (b - a) * u;

/**
 * Evalúa la pose local de cámara en el instante `t` (s) dentro del marco del avión (función pura, sin asignaciones).
 * @param {'ac130' | 'ch47' | string} aircraftType
 * @param {number} t segundos transcurridos desde el inicio de la intro
 * @param {{ x: number, y: number, z: number } | null} [cabinAnchor] `rig.cameraInteriorAnchor`
 * @param {typeof _sample} [out]
 */
export function samplePlaneIntroPose(aircraftType, t, cabinAnchor = null, out = _sample) {
  const key = aircraftType === 'ch47' ? 'ch47' : 'ac130';
  const s = PLANE_INTRO_SHOTS[key];
  const clamped = Math.max(0, Math.min(PLANE_INTRO_DURATION_S, Number(t) || 0));
  const cx = cabinAnchor ? cabinAnchor.x : s.cabinDefault[0];
  const cy = cabinAnchor ? cabinAnchor.y : s.cabinDefault[1];
  const cz = cabinAnchor ? cabinAnchor.z : s.cabinDefault[2];

  out.progress = clamped / PLANE_INTRO_DURATION_S;
  out.done = clamped >= PLANE_INTRO_DURATION_S;

  if (clamped < SHOT_EXTERIOR_END_S) {
    const u = easeSmooth(clamped / SHOT_EXTERIOR_END_S);
    out.posX = lerp(s.extFrom[0], s.extTo[0], u);
    out.posY = lerp(s.extFrom[1], s.extTo[1], u);
    out.posZ = lerp(s.extFrom[2], s.extTo[2], u);
    out.lookX = lerp(s.extLookFrom[0], s.extLookTo[0], u);
    out.lookY = lerp(s.extLookFrom[1], s.extLookTo[1], u);
    out.lookZ = lerp(s.extLookFrom[2], s.extLookTo[2], u);
    out.fov = lerp(54, 62, u);
    out.view = 'open';
    return out;
  }

  if (clamped < SHOT_RAMP_END_S) {
    const u = easeSmooth((clamped - SHOT_EXTERIOR_END_S) / (SHOT_RAMP_END_S - SHOT_EXTERIOR_END_S));
    out.posX = lerp(s.rampFrom[0], s.rampTo[0], u);
    out.posY = lerp(s.rampFrom[1], s.rampTo[1], u);
    out.posZ = lerp(s.rampFrom[2], s.rampTo[2], u);
    out.lookX = lerp(s.rampLookFrom[0], s.rampLookTo[0], u);
    out.lookY = lerp(s.rampLookFrom[1], s.rampLookTo[1], u);
    out.lookZ = lerp(s.rampLookFrom[2], s.rampLookTo[2], u);
    out.fov = lerp(64, 70, u);
    out.view = 'cabin';
    return out;
  }

  const u = easeSmooth((clamped - SHOT_RAMP_END_S) / (PLANE_INTRO_DURATION_S - SHOT_RAMP_END_S));
  out.posX = lerp(s.rampTo[0], cx, u);
  out.posY = lerp(s.rampTo[1], cy, u);
  out.posZ = lerp(s.rampTo[2], cz, u);
  // Al acercarse a cabin_third gira la mirada hacia la rampa trasera (-Z), igual que la vista de espera del jugador
  out.lookX = lerp(s.rampLookTo[0], cx, u);
  out.lookY = lerp(s.rampLookTo[1], cy - 0.12, u);
  out.lookZ = lerp(s.rampLookTo[2], s.cabinLookZ, u);
  out.fov = lerp(70, 76, u);
  out.view = 'cabin';
  return out;
}

/**
 * Decide si la intro del avión debe dispararse en este inicio de partida.
 * @param {{ enabled: boolean, planeState: any, localPlayer: any, practiceMatch?: boolean, testFieldMatch?: boolean, force?: boolean }} ctx
 */
export function canStartPlaneIntro({ enabled, planeState, localPlayer, practiceMatch = false, testFieldMatch = false, force = false }) {
  if (!force && !enabled) return false;
  if (!force && (practiceMatch || testFieldMatch)) return false;
  if (!planeState?.active) return false;
  if (!localPlayer?.alive || localPlayer.state !== PLAYER_STATE.PLANE) return false;
  if (!force && (planeState.elapsed || 0) >= PLANE_INTRO_MAX_ELAPSED_S) return false;
  return true;
}

/**
 * Controlador de la cinemática 3D de entrada en el avión.
 * @param {{ camera: THREE.PerspectiveCamera, overlay: ReturnType<import('../ui/cinematicOverlay.js').createCinematicOverlay> }} deps
 */
export function createPlaneIntroCinematic({ camera, overlay }) {
  let active = false;
  let elapsed = 0;
  let aircraftType = 'ac130';
  let nearView = 'open';
  let prevFov = 76;

  function stop() {
    if (!active) return;
    active = false;
    elapsed = 0;
    nearView = 'open';
    if (Math.abs(camera.fov - prevFov) > 0.01) {
      camera.fov = prevFov;
      camera.updateProjectionMatrix();
    }
    overlay.hide();
  }

  return {
    get active() {
      return active;
    },
    /** Vista sugerida para `nearPlaneFor` ('open' exterior, 'cabin' interior). */
    get nearView() {
      return nearView;
    },
    /**
     * Arranca la intro si cumple las condiciones (o siempre con `force: true` desde consola).
     * @param {{ enabled: boolean, planeState: any, localPlayer: any, mapName?: string, modeLabel?: string, timeLabel?: string, practiceMatch?: boolean, testFieldMatch?: boolean, force?: boolean }} opts
     */
    tryStart(opts) {
      if (!canStartPlaneIntro(opts)) return false;
      stop();
      active = true;
      elapsed = 0;
      aircraftType = opts.planeState?.aircraftType === 'ch47' ? 'ch47' : 'ac130';
      prevFov = camera.fov;
      const shipLabel = opts.planeState?.label || (aircraftType === 'ch47' ? 'CH-47F Chinook' : 'AC-130J Ghostrider');
      const subParts = [opts.modeLabel || 'Battle Royale', opts.timeLabel].filter(Boolean);
      overlay.show({
        kicker: `DESPLIEGUE AÉREO · ${shipLabel}`,
        title: opts.mapName || 'Valle del Cocora',
        subtitle: subParts.join(' · '),
        skipLabel: 'SALTAR',
        accent: 'gold',
        onSkip: stop
      });
      return true;
    },
    /**
     * Avanza un fotograma de la cinemática y coloca `camera` en el marco del avión.
     * @param {number} dt
     * @param {{ planeState: any, localPlayer: any, world: any }} ctx
     */
    update(dt, { planeState, localPlayer, world }) {
      if (!active) return;
      if (!planeState?.active || !localPlayer?.alive || localPlayer.state !== PLAYER_STATE.PLANE || !world?.planeMesh?.visible) {
        stop();
        return;
      }
      elapsed += Math.min(0.1, Math.max(0, dt || 0));
      const rig = world.getActiveAircraftRig?.();
      const pose = samplePlaneIntroPose(planeState.aircraftType || aircraftType, elapsed, rig?.cameraInteriorAnchor || null, _sample);
      nearView = pose.view;

      world.getPlaneSmoothAnchor(pose.posX, pose.posY, pose.posZ, _camWorld);
      world.getPlaneSmoothAnchor(pose.lookX, pose.lookY, pose.lookZ, _lookWorld);
      camera.position.copy(_camWorld);
      camera.lookAt(_lookWorld);
      if (Math.abs(camera.fov - pose.fov) > 0.02) {
        camera.fov = pose.fov;
        camera.updateProjectionMatrix();
      }
      overlay.setProgress(pose.progress);
      if (pose.done) stop();
    },
    stop
  };
}
