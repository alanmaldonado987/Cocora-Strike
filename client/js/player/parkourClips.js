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

/**
 * Ciclos en el sitio: su cadera se centra en el reposo del paquete (la media de x/z queda en el reposo, el vaivén se
 * conserva). Sin esto el sprint empezaba ~4 cm por detrás de correr y el cuerpo daba un tirón al cambiar.
 */
const CENTERED = new Set([PARKOUR_CLIPS.sprint, PARKOUR_CLIPS.swimCrawl, PARKOUR_CLIPS.swimTread, PARKOUR_CLIPS.coverLow, PARKOUR_CLIPS.coverWall]);

/** Abrir la puerta de golpe: el empujón no lleva al cuerpo hacia delante (lo mueve la simulación). */
const PINNED = new Set([PARKOUR_CLIPS.doorKick]);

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
  [PARKOUR_CLIPS.jump]: PARKOUR_TRIM[PARKOUR_CLIPS.jump][1] - PARKOUR_TRIM[PARKOUR_CLIPS.jump][0],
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

/** La x/z de la cadera: con su media en (x0, z0) (`mean`) o fija ahí. */
function placeHipsXZ(clip, x0, z0, mean) {
  for (const track of clip.tracks) {
    if (track.name !== 'Hips.position') continue;
    const v = track.values;
    let mx = 0;
    let mz = 0;
    const n = v.length / 3;
    for (let i = 0; i < v.length; i += 3) {
      mx += v[i] / n;
      mz += v[i + 2] / n;
    }
    for (let i = 0; i < v.length; i += 3) {
      v[i] = mean ? v[i] - mx + x0 : x0;
      v[i + 2] = mean ? v[i + 2] - mz + z0 : z0;
    }
  }
  return clip;
}

/** Aterrizaje tras una caída: el final del salto de Meshy (rodillas que amortiguan), como clip propio. */
export const LANDING_CLIP = 'anim_salto_aterrizaje';
export const LANDING_TRIM = Object.freeze([1.1, 1.65]);

/**
 * Clips del paquete listos para adaptar a cada cuerpo (no modifica los originales).
 * @param {THREE.AnimationClip[]} animations clips tal como vienen en soldier_parkour.anim.glb
 * @param {number} standHipsY altura de la cadera de pie en el reposo del paquete (readRestPose(...).hipsY)
 * @param {{ x: number, z: number } | null} [standHips] cadera en reposo del paquete (para centrar los ciclos)
 * @returns {Map<string, THREE.AnimationClip>}
 */
export function prepareParkourClips(animations, standHipsY, standHips = null) {
  const out = new Map();
  for (const src of animations) {
    if (src.name === PARKOUR_CLIPS.jump) {
      const land = trimClip(src.clone(), LANDING_TRIM[0], LANDING_TRIM[1]);
      land.name = LANDING_CLIP;
      if (standHipsY > 0) capHipsHeight(land, standHipsY);
      out.set(LANDING_CLIP, land);
    }
    let clip = src.clone();
    if (standHips && CENTERED.has(clip.name)) placeHipsXZ(clip, standHips.x, standHips.z, true);
    if (standHips && PINNED.has(clip.name)) placeHipsXZ(clip, standHips.x, standHips.z, false);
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

/** Copia en espejo de la cobertura alta (se asoma por el otro lado): COVER_WALL_MIRROR_CLIP. */
export const COVER_WALL_MIRROR_CLIP = `${PARKOUR_CLIPS.coverWall}_espejo`;

/**
 * Clip en espejo (izquierda ↔ derecha) sobre el plano medio del esqueleto (x = 0 del espacio de la escena, el modelo
 * mirando a +Z): se reproduce el clip en `scene`, se reflejan los giros de cada hueso en ese espacio y se pasan al hueso
 * del otro lado. Vale para cualquier esqueleto simétrico en reposo (lo es el de Meshy). Una vez al cargar.
 * @param {THREE.AnimationClip} clip
 * @param {THREE.Object3D} scene esqueleto del paquete (nodos con los nombres de las pistas)
 * @param {string} name
 */
export function mirrorClip(clip, scene, name) {
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.play();
  const rootInv = new THREE.Quaternion();
  const other = (n) => (n.startsWith('Left') ? `Right${n.slice(4)}` : n.startsWith('Right') ? `Left${n.slice(5)}` : n);
  const rotNodes = clip.tracks.filter((t) => t.name.endsWith('.quaternion')).map((t) => t.name.slice(0, t.name.lastIndexOf('.')));
  const n = Math.max(2, Math.round(clip.duration * PACK_FPS) + 1);
  const times = new Float32Array(n);
  const rot = new Map(rotNodes.map((b) => [b, new Float32Array(n * 4)]));
  const hips = new Float32Array(n * 3);
  const hasHipsPos = clip.tracks.some((t) => t.name === 'Hips.position');
  const world = new Map();
  const q = new THREE.Quaternion();
  const p = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const t = (clip.duration * i) / (n - 1);
    times[i] = t;
    // (un pelo antes del final: en la duración exacta el mezclador vuelve al principio, y un clip de una sola pasada, como
    // una muerte, acababa otra vez de pie)
    mixer.setTime(Math.min(t, clip.duration - 1e-4));
    scene.updateMatrixWorld(true);
    scene.getWorldQuaternion(rootInv).invert();
    world.clear();
    scene.traverse((o) => {
      if (o.name) world.set(o.name, rootInv.clone().multiply(o.getWorldQuaternion(q)));
    });
    // Reflejo x → -x de un giro: (x, -y, -z, w)
    const mirrored = (b) => {
      const w = world.get(other(b));
      return w ? new THREE.Quaternion(w.x, -w.y, -w.z, w.w) : null;
    };
    for (const b of rotNodes) {
      const node = scene.getObjectByName(b);
      const mw = mirrored(b);
      if (!node || !mw) continue;
      const parent = node.parent?.name && world.has(node.parent.name) ? node.parent.name : null;
      const pw = parent ? mirrored(parent) ?? world.get(parent) : new THREE.Quaternion();
      p.copy(pw).invert().multiply(mw).toArray(rot.get(b), i * 4);
    }
    if (hasHipsPos) {
      const h = scene.getObjectByName('Hips');
      hips[i * 3] = -h.position.x;
      hips[i * 3 + 1] = h.position.y;
      hips[i * 3 + 2] = h.position.z;
    }
  }
  action.stop();
  mixer.uncacheRoot(scene);
  const tracks = [...rot].map(([b, v]) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, v));
  if (hasHipsPos) tracks.push(new THREE.VectorKeyframeTrack('Hips.position', times, hips));
  return new THREE.AnimationClip(name, clip.duration, tracks);
}
