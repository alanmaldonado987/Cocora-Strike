// client/js/player/parkourClips.js
// Paquete de animaciones de Meshy (docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md; characters/soldier_parkour.anim.glb, armado
// con tools/build_parkour_anims.mjs): sprint, salto, nado, saltos de obstáculos, puertas, ventana y cobertura.
// Aquí se dejan listos para el juego ANTES de adaptarlos a cada cuerpo (clipRetarget.js), una sola vez al cargar:
//  - Recortes: de cada clip, el tramo que encaja con lo que dura la acción en la simulación (el salto de baranda dura
//    0,5 s; el clip entero, 1,17 s con preparación y recuperación que el juego no espera).
//  - Salto normal: la cadera del clip sube ~0,5 m (salta "en el sitio"); en el juego la altura la pone la simulación,
//    así que no puede pasar de su altura de pie. En los saltos de obstáculos la cadera del clip se conserva (pasa por
//    encima de un muro de ~1,3 m por sí sola) y es el avatar el que descuenta el arco de la simulación (VAULT_CLIP_CLEAR).
//  - Abrir la puerta: solo el torso y los brazos, para hacerlo también caminando (las piernas siguen con la marcha).
// Módulo puro (solo three): lo usan soldierAvatar.js, soldierClips.js y los tests.

import * as THREE from 'three';

/** Nombres de los clips tal como vienen en el paquete. */
export const PARKOUR_CLIPS = Object.freeze({
  sprint: 'anim_sprint_fluido',
  jump: 'anim_salto_inicio_aire_caida',
  swimCrawl: 'anim_nado_superficie_corriente',
  swimTread: 'anim_nado_flotacion_sitio',
  vaultWall: 'anim_saltar_muro_reja',
  vaultCar: 'anim_saltar_sobre_carro',
  vaultWindow: 'anim_saltar_ventana_cerrada',
  doorOpen: 'anim_abrir_puerta_normal',
  doorKick: 'anim_abrir_puerta_golpe_sprint',
  coverLow: 'anim_cubrirse_bajo',
  coverWall: 'anim_cubrirse_alto_asomarse'
});

/** Abrir la puerta con el torso y los brazos (las piernas, de la marcha): clip derivado. */
export const DOOR_OPEN_UPPER_CLIP = 'anim_abrir_puerta_normal_upper';

/**
 * Tramos usados (s del clip original). Medidos sobre las trayectorias (docs §3):
 * - salto: del despegue (0,45 s) al primer apoyo (1,10 s); la preparación y la amortiguación no caben en el salto del
 *   juego, que despega al pulsar.
 * - muro/reja: de las manos llegando al borde al aterrizaje del pie delantero.
 * - carro: de la mano en el capó a la recepción en carrera.
 * - ventana: de los brazos delante de la cara al aterrizaje dentro.
 * - puerta: del brazo hacia la manija a la vuelta a la guardia.
 */
export const PARKOUR_TRIM = Object.freeze({
  [PARKOUR_CLIPS.jump]: Object.freeze([0.45, 1.1]),
  [PARKOUR_CLIPS.vaultWall]: Object.freeze([0.1, 1.0]),
  [PARKOUR_CLIPS.vaultCar]: Object.freeze([0.2, 1.0]),
  [PARKOUR_CLIPS.vaultWindow]: Object.freeze([0.2, 1.3]),
  [PARKOUR_CLIPS.doorOpen]: Object.freeze([0.15, 1.35])
});

/** Clips cuya cadera no puede subir de la altura de pie (la altura la da la simulación). */
const HIPS_CAPPED = new Set([PARKOUR_CLIPS.jump]);

/**
 * Alto (m sobre el suelo de partida) que el clip de cada salto ya pasa por sí solo: el avatar baja el cuerpo lo que el
 * arco de la simulación sube hasta ese alto, así la cadera la pone el clip (medida sobre el muro de ~1,4 m de Meshy:
 * manos a 1,43-1,67 m, cadera hasta 1,28 m) y solo los obstáculos más altos (rejas trepadas) suben el cuerpo entero.
 */
export const VAULT_CLIP_CLEAR = Object.freeze({
  [PARKOUR_CLIPS.vaultWall]: 1.3,
  [PARKOUR_CLIPS.vaultCar]: 1.15,
  [PARKOUR_CLIPS.vaultWindow]: 1.3
});

/** Duración (s) de cada clip ya recortado: con ella se ajusta el ritmo a lo que dura la acción en el juego. */
export const PARKOUR_CLIP_DURATION = Object.freeze({
  [PARKOUR_CLIPS.vaultWall]: PARKOUR_TRIM[PARKOUR_CLIPS.vaultWall][1] - PARKOUR_TRIM[PARKOUR_CLIPS.vaultWall][0],
  [PARKOUR_CLIPS.vaultCar]: PARKOUR_TRIM[PARKOUR_CLIPS.vaultCar][1] - PARKOUR_TRIM[PARKOUR_CLIPS.vaultCar][0],
  [PARKOUR_CLIPS.vaultWindow]: PARKOUR_TRIM[PARKOUR_CLIPS.vaultWindow][1] - PARKOUR_TRIM[PARKOUR_CLIPS.vaultWindow][0],
  [PARKOUR_CLIPS.doorOpen]: PARKOUR_TRIM[PARKOUR_CLIPS.doorOpen][1] - PARKOUR_TRIM[PARKOUR_CLIPS.doorOpen][0]
});

/** Huesos del gesto de la puerta (de la cintura para arriba, sin la cadera). */
const UPPER_BONES = new Set([
  'Spine01',
  'Spine',
  'neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand'
]);

const PACK_FPS = 30;

/**
 * Tramo [from, to] (s) de un clip, empezando en 0: cada pista se remuestrea a 30 fps (el paquete quita claves
 * redundantes, así que un corte por claves dejaría pistas que empiezan o acaban antes que el tramo).
 */
function trimClip(clip, from, to) {
  const t0 = Math.max(0, from);
  const t1 = Math.min(clip.duration, to);
  if (!(t1 > t0)) return clip;
  const n = Math.max(2, Math.round((t1 - t0) * PACK_FPS) + 1);
  const tracks = clip.tracks.map((track) => {
    const stride = track.getValueSize();
    const interp = track.createInterpolant();
    const times = new Float32Array(n);
    const values = new Float32Array(n * stride);
    for (let i = 0; i < n; i++) {
      const t = t0 + ((t1 - t0) * i) / (n - 1);
      times[i] = t - t0;
      values.set(interp.evaluate(t), i * stride);
    }
    return new track.constructor(track.name, times, values);
  });
  return new THREE.AnimationClip(clip.name, t1 - t0, tracks);
}

/** La cadera no sube por encima de `capY` (unidades de la armadura del paquete). */
function capHipsHeight(clip, capY) {
  for (const track of clip.tracks) {
    if (track.name !== 'Hips.position') continue;
    const v = track.values;
    for (let i = 1; i < v.length; i += 3) if (v[i] > capY) v[i] = capY;
  }
  return clip;
}

/**
 * Clips del paquete listos para adaptar a cada cuerpo (no modifica los originales).
 * @param {THREE.AnimationClip[]} animations clips tal como vienen en soldier_parkour.anim.glb
 * @param {number} standHipsY altura de la cadera de pie en el reposo del paquete (readRestPose(...).hipsY)
 * @returns {Map<string, THREE.AnimationClip>}
 */
export function prepareParkourClips(animations, standHipsY) {
  const out = new Map();
  for (const src of animations) {
    let clip = src.clone();
    const trim = PARKOUR_TRIM[clip.name];
    if (trim) clip = trimClip(clip, trim[0], trim[1]);
    if (HIPS_CAPPED.has(clip.name) && standHipsY > 0) capHipsHeight(clip, standHipsY);
    out.set(clip.name, clip);
  }
  const door = out.get(PARKOUR_CLIPS.doorOpen);
  if (door) {
    const tracks = door.tracks.filter((t) => t.name.endsWith('.quaternion') && UPPER_BONES.has(t.name.slice(0, t.name.lastIndexOf('.'))));
    out.set(DOOR_OPEN_UPPER_CLIP, new THREE.AnimationClip(DOOR_OPEN_UPPER_CLIP, door.duration, tracks.map((t) => t.clone())));
  }
  return out;
}
