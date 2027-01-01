// client/js/player/victoryCinematic.js
// Cinemática 3D de extracción de ganadores al terminar la partida (estilo COD Warzone, 10.5 s):
//   1. Llegada (0.0–2.8 s): el CH-47F Chinook (ya precalentado en world.planeMesh) desciende hacia una zona despejada
//      levantando polvo mientras la cámara enfoca a los ganadores en formación;
//   2. Embarque (2.8–6.2 s): se abre la rampa trasera hidráulica y los ganadores corren dentro de la bodega;
//   3. Saludo en rampa (6.2–8.2 s): plano cercano desde popa viendo a los ganadores en la bodega mientras sube la rampa;
//   4. Despegue y resumen (8.2–10.5 s): el Chinook asciende sobre el mapa y a los 9.2 s entra gameoverScreen.
// Puramente cliente: no modifica la simulación ni los 30 s de espera del servidor (GAME_OVER_AUTO_LOBBY_MS).

import * as THREE from 'three';
import { MOVE_MODE, PLAYER_STATE } from '../../../shared/config.js';
import { pickExtractionSpot } from '../world/extractionSpots.js';

/** Suavizado cúbico (0..1) sin importar camera.js (que usa rutas absolutas /shared/ de navegador). */
function easeSmooth(u) {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

/** Duración total de la cinemática de extracción (s). */
export const VICTORY_DURATION_S = 10.5;
/** Momento en el que entra el resumen `gameoverScreen` sobre la toma de despegue (s). */
export const VICTORY_SUMMARY_AT_S = 9.2;
/** Máximo de ganadores en formación (caben cómodos en la rampa del CH-47F). */
export const VICTORY_MAX_WINNERS = 4;

/** Altura del piso de bodega local del CH-47F (ch47Transport.js `CH47_CABIN_FLOOR_LOCAL_Y`). */
const CH47_FLOOR_OFFSET_Y = 1.14;
/** Puestos de espera en tierra (marco local del punto de extracción: +Z frente del helicóptero, -Z detrás de la rampa). */
const GROUND_FORMATION = Object.freeze([
  { x: 0.0, z: -11.4 },
  { x: -1.75, z: -12.6 },
  { x: 1.75, z: -12.6 },
  { x: -3.2, z: -13.8 }
]);
/** Puestos dentro de la bodega del CH-47F (marco local de la aeronave: la rampa entra desde z = -7.3 hacia +Z). */
const CABIN_SLOTS = Object.freeze([
  { x: 0.0, z: -2.2 },
  { x: -0.95, z: -0.6 },
  { x: 0.95, z: -0.6 },
  { x: 0.0, z: 0.9 }
]);

const _spotQuat = new THREE.Quaternion();
const _heliQuat = new THREE.Quaternion();
const _heliEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _yAxis = new THREE.Vector3(0, 1, 0);
const _local = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _worldLook = new THREE.Vector3();
const _sample = {
  heliX: 0, heliY: 0, heliZ: 0,
  heliPitch: 0, heliRoll: 0,
  doorsOpen: false,
  throttle: 1.0,
  dustAmount: 0,
  camX: 0, camY: 0, camZ: 0,
  lookX: 0, lookY: 0, lookZ: 0,
  fov: 56,
  progress: 0,
  showSummary: false,
  done: false
};

const lerp = (a, b, u) => a + (b - a) * u;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * Extrae los ganadores (1 en Battle Royale/Carrera, hasta 4 del bando ganador en modos de equipos) con su apariencia
 * conocida desde `roster` (mapa alimentado en `GAME_STARTED`, `LOBBY_STATE` y `net.remotePlayers`).
 * Devuelve arreglo vacío si fue empate o derrota en Modo Zombie (en esos casos no corre la extracción).
 * @param {any} data payload de `game_over`
 * @param {Map<string, any> | null} roster
 * @param {{ selfId?: string, localInfo?: any }} [ctx]
 * @returns {Array<{ id: string, name: string, kills: number, character: string, weapon: string, weaponSkins: any, colorIdx: number }>}
 */
export function resolveWinners(data, roster, ctx = {}) {
  if (!data) return [];
  // Modo Zombie: solo hay extracción si sobrevivieron con victoria explícita (no en derrota total)
  if (data.zombies && !data.zombies.won) return [];

  const ranking = Array.isArray(data.ranking) ? data.ranking : [];
  const isTeamMode = Boolean(data.teams && data.teams.kind !== 'gungame');

  let rows = [];
  if (isTeamMode) {
    const winTeam = data.teams.winner;
    if (!winTeam) return []; // empate: sin extracción
    rows = ranking.filter((r) => r && r.team === winTeam);
  } else {
    const winId = data.winnerId || ranking[0]?.id;
    if (!winId) return [];
    const found = ranking.find((r) => r && r.id === winId);
    rows = found ? [found] : [{ id: winId, name: data.winnerName || 'Campeón', kills: 0 }];
  }

  rows.sort((a, b) => (Number(b.kills) || 0) - (Number(a.kills) || 0));
  const picked = rows.slice(0, VICTORY_MAX_WINNERS);

  return picked.map((r, i) => {
    const known = roster?.get?.(r.id) || (r.id && r.id === ctx.selfId ? ctx.localInfo : null);
    return {
      id: r.id || `winner_${i}`,
      name: r.name || known?.name || 'Cafetero',
      kills: Number(r.kills) || 0,
      character: known?.character || 'auto',
      weapon: known?.weapon && known.weapon !== 'fists' ? known.weapon : 'rifle',
      weaponSkins: known?.weaponSkins || null,
      colorIdx: known?.colorIdx ?? i
    };
  });
}

/**
 * ¿Debe correr la cinemática de extracción al llegar `game_over`?
 * @param {{ enabled: boolean, data: any, winners: any[], leftMatch?: boolean, practiceMatch?: boolean, testFieldMatch?: boolean, force?: boolean }} opts
 */
export function canStartVictoryCinematic({ enabled, data, winners, leftMatch = false, practiceMatch = false, testFieldMatch = false, force = false }) {
  if (force) return Array.isArray(winners) && winners.length > 0;
  if (!enabled || leftMatch || practiceMatch || testFieldMatch) return false;
  if (!data || !Array.isArray(winners) || winners.length === 0) return false;
  return true;
}

/**
 * Evalúa la cinemática en el marco local del punto de extracción en el instante `t` (s). Función pura sin asignaciones.
 * En este marco: origen = suelo en `spot`, `+Z` = morro del Chinook, `-Z` = lado de la rampa trasera y formación.
 * @param {number} t
 * @param {number} [hoverClearance] altura extra en escenarios con cubierta estrecha (m)
 * @param {typeof _sample} [out]
 */
export function sampleVictoryState(t, hoverClearance = 0, out = _sample) {
  const clamped = Math.max(0, Math.min(VICTORY_DURATION_S, Number(t) || 0));
  const restY = CH47_FLOOR_OFFSET_Y + 0.38 + (Number(hoverClearance) || 0);

  out.progress = clamped / VICTORY_DURATION_S;
  out.showSummary = clamped >= VICTORY_SUMMARY_AT_S;
  out.done = clamped >= VICTORY_DURATION_S;

  // 1) Trayectoria y actitud del CH-47F Chinook
  if (clamped < 2.8) {
    const u = easeSmooth(clamped / 2.8);
    out.heliX = lerp(-10, 0, u);
    out.heliY = lerp(restY + 21, restY, u);
    out.heliZ = lerp(28, 0, u);
    // Cabeceo de frenado al descender (nariz ligeramente arriba)
    out.heliPitch = lerp(-0.18, 0.02, u);
    out.heliRoll = lerp(-0.16, 0, u);
    out.doorsOpen = clamped >= 2.2;
    out.throttle = 1.0;
    out.dustAmount = clamped > 1.0 ? clamp01((clamped - 1.0) / 1.4) : 0;
  } else if (clamped < 8.2) {
    const bob = Math.sin((clamped - 2.8) * 2.1) * 0.14;
    out.heliX = Math.cos((clamped - 2.8) * 1.4) * 0.12;
    out.heliY = restY + bob;
    out.heliZ = 0;
    out.heliPitch = Math.sin((clamped - 2.8) * 1.6) * 0.015;
    out.heliRoll = Math.cos((clamped - 2.8) * 1.3) * 0.018;
    out.doorsOpen = clamped < 7.3;
    out.throttle = clamped > 7.4 ? 1.0 : 0.92;
    out.dustAmount = 0.85;
  } else {
    const u = easeSmooth((clamped - 8.2) / (VICTORY_DURATION_S - 8.2));
    const lift = u * u;
    out.heliX = lerp(0, 12, lift);
    out.heliY = restY + lerp(0, 28, lift);
    out.heliZ = lerp(0, 48, lift);
    out.heliPitch = lerp(0.02, 0.24, Math.min(1, u * 1.4));
    out.heliRoll = lerp(0, -0.14, u);
    out.doorsOpen = false;
    out.throttle = 1.0;
    out.dustAmount = Math.max(0, 1 - u * 2.2);
  }

  // 2) Planos de cámara (4 tramos cinematográficos)
  if (clamped < 2.8) {
    // Plano 1: contrapicado girando frente a los ganadores con el Chinook entrando al fondo
    const u = easeSmooth(clamped / 2.8);
    out.camX = lerp(-4.8, 3.6, u);
    out.camY = lerp(1.35, 2.2, u);
    out.camZ = lerp(-16.4, -15.2, u);
    out.lookX = lerp(0, 0, u);
    out.lookY = lerp(2.6, 1.8, u);
    out.lookZ = lerp(-6.0, -9.2, u);
    out.fov = lerp(54, 58, u);
  } else if (clamped < 6.2) {
    // Plano 2: lateral-trasero siguiendo el embarque por la rampa
    const u = easeSmooth((clamped - 2.8) / 3.4);
    out.camX = lerp(7.6, 5.2, u);
    out.camY = lerp(2.6, 2.1, u);
    out.camZ = lerp(-14.2, -9.8, u);
    out.lookX = 0;
    out.lookY = lerp(1.4, 1.9, u);
    out.lookZ = lerp(-9.5, -4.5, u);
    out.fov = lerp(56, 52, u);
  } else if (clamped < 8.2) {
    // Plano 3: plano medio desde popa mirando a los ganadores dentro de la bodega mientras sube la rampa
    const u = easeSmooth((clamped - 6.2) / 2.0);
    out.camX = lerp(0.5, -0.6, u);
    out.camY = lerp(restY + 0.55, restY + 0.75, u);
    out.camZ = lerp(-11.8, -13.4, u);
    out.lookX = 0;
    out.lookY = restY + 0.25;
    out.lookZ = -1.5;
    out.fov = lerp(48, 52, u);
  } else {
    // Plano 4: plano general desde tierra viendo despegar el Chinook sobre el paisaje
    const u = easeSmooth((clamped - 8.2) / (VICTORY_DURATION_S - 8.2));
    out.camX = lerp(-6.5, -9.0, u);
    out.camY = lerp(2.2, 3.8, u);
    out.camZ = lerp(-16.5, -19.0, u);
    out.lookX = out.heliX;
    out.lookY = out.heliY + 0.5;
    out.lookZ = out.heliZ;
    out.fov = lerp(54, 62, u);
  }

  return out;
}

/**
 * Controlador de la cinemática 3D de extracción de ganadores.
 * @param {{
 *   scene: THREE.Scene,
 *   camera: THREE.PerspectiveCamera,
 *   world: any,
 *   overlay: ReturnType<import('../ui/cinematicOverlay.js').createCinematicOverlay>,
 *   makeAvatar: (info: any) => any,
 *   hideRealAvatars?: () => Array<{ root: THREE.Object3D, visible: boolean }>
 * }} deps
 */
export function createVictoryCinematic({ scene, camera, world, overlay, makeAvatar, hideRealAvatars }) {
  let active = false;
  let elapsed = 0;
  let summaryTriggered = false;
  let onShowSummary = null;
  let spot = null;
  let group = null;
  let actors = [];
  let hiddenReal = [];
  let prevAircraftId = 'ac130';
  let prevPlaneVisible = false;
  let prevStormVisible = true;
  let prevFov = 72;
  let dustAccum = 0;

  function toSpotWorld(lx, ly, lz, out) {
    _local.set(lx, ly, lz).applyQuaternion(_spotQuat);
    return out.set(spot.x + _local.x, spot.y + ly, spot.z + _local.z);
  }

  function triggerSummaryOnce() {
    if (summaryTriggered) return;
    summaryTriggered = true;
    const cb = onShowSummary;
    onShowSummary = null;
    cb?.();
  }

  function cleanupScene() {
    for (const a of actors) {
      a.av.root.removeFromParent();
      a.av.dispose?.();
    }
    actors = [];
    if (group) {
      group.removeFromParent();
      group = null;
    }
    for (const h of hiddenReal) h.root.visible = h.visible;
    hiddenReal = [];

    if (world) {
      world.aircraftExternalControl = false;
      if (world.planeMesh) {
        world.planeMesh.visible = prevPlaneVisible;
      }
      world.setActiveAircraft?.(prevAircraftId);
      world.getActiveAircraftRig?.()?.setInteriorLight?.(false);
      if (world.stormMesh) world.stormMesh.visible = prevStormVisible;
    }
    if (Math.abs(camera.fov - prevFov) > 0.01) {
      camera.fov = prevFov;
      camera.updateProjectionMatrix();
    }
  }

  function stop({ showSummary = false } = {}) {
    if (!active) return;
    active = false;
    elapsed = 0;
    overlay.hide();
    cleanupScene();
    if (showSummary) triggerSummaryOnce();
    else onShowSummary = null;
  }

  function spawnRotorDust(dt, amount) {
    if (!world?._acquireParticle || !world?.poolMats?.smoke || amount <= 0.05) return;
    dustAccum += dt * amount;
    while (dustAccum >= 0.045) {
      dustAccum -= 0.045;
      const ang = Math.random() * Math.PI * 2;
      const rad = 2.5 + Math.random() * 5.0;
      const spd = 4.2 + Math.random() * 4.0;
      world._acquireParticle(
        spot.x + Math.cos(ang) * rad,
        spot.y + 0.35 + Math.random() * 0.4,
        spot.z + Math.sin(ang) * rad,
        Math.cos(ang) * spd,
        0.9 + Math.random() * 1.4,
        Math.sin(ang) * spd,
        world.poolMats.smoke,
        0.85 + Math.random() * 0.45,
        -0.4,
        1.4 + Math.random() * 1.1,
        2.2
      );
    }
  }

  return {
    get active() {
      return active;
    },
    /** Distancia de la cámara al Chinook de extracción para el sonido del rotor. */
    aircraftDistanceTo(pos) {
      if (!active || !world?.planeMesh?.visible) return 1e9;
      return pos.distanceTo(world.planeMesh.position);
    },
    /**
     * Arranca la extracción 3D.
     * @param {{
     *   map: any,
     *   winners: ReturnType<typeof resolveWinners>,
     *   anchor?: { x?: number, z?: number } | null,
     *   title?: string,
     *   kicker?: string,
     *   subtitle?: string,
     *   accent?: 'gold'|'cyan'|'red',
     *   onShowSummary?: () => void
     * }} opts
     */
    start(opts) {
      stop({ showSummary: false });
      if (!opts?.map || !opts?.winners?.length || !world?.planeMesh) {
        opts?.onShowSummary?.();
        return false;
      }

      spot = pickExtractionSpot(opts.map, opts.anchor);
      _spotQuat.setFromAxisAngle(_yAxis, spot.heading);
      active = true;
      elapsed = 0;
      dustAccum = 0;
      summaryTriggered = false;
      onShowSummary = opts.onShowSummary || null;
      prevFov = camera.fov;

      // Ocultar avatares de la partida y la tormenta para que no ensucien el encuadre
      hiddenReal = hideRealAvatars ? hideRealAvatars() : [];
      prevStormVisible = Boolean(world.stormMesh?.visible);
      if (world.stormMesh) world.stormMesh.visible = false;

      // Reutilizar el rig del CH-47F Chinook ya precalentado en world.planeMesh
      prevAircraftId = world.activeAircraftId || 'ac130';
      prevPlaneVisible = Boolean(world.planeMesh.visible);
      world.aircraftExternalControl = true;
      world.setActiveAircraft('ch47');
      const rig = world.getActiveAircraftRig?.();
      rig?.resetFlight?.();
      rig?.setInteriorLight?.(true);
      world.planeMesh.visible = true;

      group = new THREE.Group();
      group.name = 'victoryCinematic';
      scene.add(group);

      actors = [];
      for (let i = 0; i < opts.winners.length && i < VICTORY_MAX_WINNERS; i++) {
        const w = opts.winners[i];
        const av = makeAvatar(w);
        if (!av) continue;
        av.setAnimationStride?.(1);
        av.setWeapon?.(w.weapon);
        av.root.traverse((o) => { if (o.isSprite) o.visible = false; });
        group.add(av.root);
        actors.push({
          info: w,
          av,
          ground: GROUND_FORMATION[i],
          cabin: CABIN_SLOTS[i],
          startAt: 2.9 + i * 0.38,
          phase: i * 1.1,
          inCabin: false
        });
      }

      const namesLine = opts.winners.map((w) => (w.kills > 0 ? `${w.name} (${w.kills})` : w.name)).join(' · ');
      overlay.show({
        kicker: opts.kicker || `EXTRACCIÓN · ${spot.label}`,
        title: opts.title || (opts.winners.length > 1 ? '¡ESCUADRA GANADORA!' : '¡CAMPEÓN DEL COCORA!'),
        subtitle: opts.subtitle || namesLine,
        skipLabel: 'VER RESUMEN',
        accent: opts.accent || 'gold',
        onSkip: () => stop({ showSummary: true })
      });
      return true;
    },
    /** Avanza un fotograma de la extracción 3D. */
    update(dt) {
      if (!active || !spot || !world?.planeMesh) return;
      const step = Math.min(0.1, Math.max(0, dt || 0));
      elapsed += step;

      const s = sampleVictoryState(elapsed, spot.hoverClearance, _sample);
      toSpotWorld(s.heliX, s.heliY, s.heliZ, _worldPos);
      world.planeMesh.position.copy(_worldPos);
      _heliEuler.set(s.heliPitch, spot.heading, s.heliRoll, 'YXZ');
      _heliQuat.setFromEuler(_heliEuler);
      world.planeMesh.quaternion.copy(_heliQuat);
      world.planeMesh.updateMatrixWorld(true);

      const rig = world.getActiveAircraftRig?.();
      rig?.setThrottle?.(s.throttle);
      rig?.setDoorsOpen?.(s.doorsOpen);
      rig?.setFiring?.(false);
      rig?.update?.(step, { pitch: s.heliPitch, roll: s.heliRoll });
      world.aircraftCrews?.ch47?.update?.(step, camera.position);
      spawnRotorDust(step, s.dustAmount);

      // Animar a cada ganador: espera en tierra -> carrera subiendo la rampa -> en bodega acompañando al Chinook
      const cabinGroup = world.getActiveCabinBayGroup?.();
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        const runDur = 2.0;
        const tRun = elapsed - a.startAt;
        if (tRun <= 0) {
          toSpotWorld(a.ground.x, 0, a.ground.z, _worldPos);
          a.av.root.position.copy(_worldPos);
          a.av.root.rotation.set(0, spot.heading + Math.PI, 0); // mirando hacia la cámara antes de embarcar
          a.av.animate(a.phase, PLAYER_STATE.GROUND, a.info.weapon, 0, MOVE_MODE.IDLE, step, false, false, false, 0, -1);
        } else if (tRun < runDur) {
          const u = clamp01(tRun / runDur);
          const rampFloorY = (s.heliY - CH47_FLOOR_OFFSET_Y) * clamp01((u - 0.35) / 0.65);
          const lx = lerp(a.ground.x, a.cabin.x, u);
          const lz = lerp(a.ground.z, a.cabin.z, u);
          toSpotWorld(lx, rampFloorY, lz, _worldPos);
          a.av.root.position.copy(_worldPos);
          a.av.root.rotation.set(0, spot.heading, 0); // corriendo hacia la bodega (+Z)
          a.phase += step * 9.5;
          a.av.animate(a.phase, PLAYER_STATE.GROUND, a.info.weapon, 0, MOVE_MODE.RUN, step, false, false, false, 5.8, -1);
        } else {
          if (!a.inCabin && cabinGroup) {
            a.inCabin = true;
            cabinGroup.add(a.av.root);
          }
          a.av.root.position.set(a.cabin.x, -CH47_FLOOR_OFFSET_Y, a.cabin.z);
          a.av.root.rotation.set(0, Math.PI, 0); // mirando hacia la rampa trasera / cámara
          a.av.animate(a.phase, PLAYER_STATE.GROUND, a.info.weapon, 0, MOVE_MODE.IDLE, step, false, false, false, 0, -1);
        }
      }

      toSpotWorld(s.camX, s.camY, s.camZ, _worldPos);
      toSpotWorld(s.lookX, s.lookY, s.lookZ, _worldLook);
      camera.position.copy(_worldPos);
      camera.lookAt(_worldLook);
      if (Math.abs(camera.fov - s.fov) > 0.02) {
        camera.fov = s.fov;
        camera.updateProjectionMatrix();
      }

      overlay.setProgress(s.progress);
      if (s.showSummary) triggerSummaryOnce();
      if (s.done) stop({ showSummary: true });
    },
    stop
  };
}
